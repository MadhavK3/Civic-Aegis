"""Serial, MQTT and simulated telemetry must never leak into one another."""
import asyncio
from unittest.mock import AsyncMock, patch

import pytest
from fastapi.testclient import TestClient

import main
from app.db.alerts_repo import _stream_condition
from app.db.telemetry_repo import _add_stream_filter
from app.protocols.stream_source import STREAMS, StreamSelector, stream_of

SOURCES = {"serial": "SERIAL:COM3", "mqtt": "MQTT:telemetry/pole1", "simulated": "simulated"}

client = TestClient(main.app)


def _packet(source, **fields):
    return {"pole_id": 1, "source": source, "voltage": 0.0, "water_depth": 3.0, "is_upright": True, **fields}


@pytest.fixture
def pipeline():
    """Replaces every outward side effect of the ingestion pipeline with a recorder."""
    with (
        patch("main.buffer_insert_telemetry", new=AsyncMock()) as store,
        patch("main.ws_manager.broadcast", new=AsyncMock()) as broadcast,
        patch("main.record_alert_if_new", new=AsyncMock(return_value={"id": 1})) as alert,
        patch("main.record_forecast", new=AsyncMock()) as forecast,
        patch("main.mqtt_mgr.publish_alert", new=AsyncMock()) as publish,
        patch("main.get_recent_telemetry", new=AsyncMock(return_value=[])),
    ):
        yield {"store": store, "broadcast": broadcast, "alert": alert, "forecast": forecast, "publish": publish}


@pytest.mark.parametrize("source,stream", [(v, k) for k, v in SOURCES.items()])
def test_stream_of_source_tags(source, stream):
    assert stream_of(source) == stream


@pytest.mark.parametrize("source", [None, "", "unknown", "SERIALX:COM1"])
def test_untagged_packets_belong_to_no_stream(source):
    assert stream_of(source) is None


@pytest.mark.parametrize("selected", STREAMS)
def test_only_the_selected_stream_is_ingested(pipeline, isolated_stream_selection, selected):
    isolated_stream_selection.select(selected)

    for stream, source in SOURCES.items():
        if stream != selected:
            asyncio.run(main.ingest_packet(_packet(source, voltage=230.0)))
    for recorder in pipeline.values():
        recorder.assert_not_awaited()

    asyncio.run(main.ingest_packet(_packet(SOURCES[selected])))
    pipeline["store"].assert_awaited_once()


def test_simulated_alerts_stay_off_the_live_broker(pipeline, isolated_stream_selection):
    isolated_stream_selection.select("simulated")
    asyncio.run(main.ingest_packet(_packet("simulated", voltage=230.0)))

    assert pipeline["alert"].await_args.kwargs["source"] == "simulated"
    pipeline["publish"].assert_not_awaited()
    pipeline["forecast"].assert_not_awaited()


def test_hardware_alerts_are_published(pipeline):
    asyncio.run(main.ingest_packet(_packet("SERIAL:COM3", voltage=230.0)))

    assert pipeline["alert"].await_args.kwargs["source"] == "serial"
    pipeline["publish"].assert_awaited_once()


def test_switching_streams_resets_learned_state_and_notifies_clients(pipeline):
    before = (main.kalman_bank, main.anomaly_bank, main.isolation_forest_bank, main.fusion_engine)

    response = client.post("/api/stream", json={"stream": "simulated"})

    assert response.json()["stream"] == "simulated"
    after = (main.kalman_bank, main.anomaly_bank, main.isolation_forest_bank, main.fusion_engine)
    assert all(old is not new for old, new in zip(before, after))
    pipeline["broadcast"].assert_awaited_once_with({"type": "STREAM_CHANGED", "stream": "simulated"})
    assert main.simulator_mgr.is_enabled


def test_unknown_stream_is_rejected(isolated_stream_selection):
    assert client.post("/api/stream", json={"stream": "carrier-pigeon"}).status_code == 400
    assert client.get("/api/stream").json()["stream"] == "serial"


def test_selection_survives_a_restart(tmp_path):
    path = tmp_path / "choice.json"
    StreamSelector(path).select("mqtt")
    assert StreamSelector(path).active == "mqtt"


@pytest.mark.parametrize("stream,pattern", [("serial", "SERIAL%"), ("mqtt", "MQTT%"), ("simulated", "simulated%")])
def test_history_queries_filter_by_stream(stream, pattern):
    conditions, args = [], [1]
    _add_stream_filter(stream, conditions, args)
    assert conditions == ["source LIKE $2"]
    assert args == [1, pattern]


def test_simulated_alert_views_exclude_untagged_history():
    assert _stream_condition("simulated", []) == "source = $1"
    assert _stream_condition("serial", []) == "(source = $1 OR source IS NULL)"


@pytest.mark.parametrize("scenario", ["normal", "flood"])
def test_simulator_reports_no_voltage_outside_the_electrical_scenarios(scenario):
    main.simulator_mgr.scenario = scenario
    try:
        packets = [main.simulator_mgr._build_raw_packet(pole) for pole in (1, 2, 3)]
    finally:
        main.simulator_mgr.scenario = "normal"

    assert all(p.get("voltage", 0.0) == 0.0 for p in packets)
    assert "voltage" not in packets[2] and "water_depth" not in packets[2]

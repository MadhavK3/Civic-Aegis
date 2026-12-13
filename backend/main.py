import os
import sys
import asyncio
import logging
import time
from contextlib import asynccontextmanager
from typing import Dict, Any

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from app.core.config import settings
from app.db import (
    init_db,
    close_db,
    buffer_insert_telemetry,
    batch_flush_worker,
    record_alert_if_new,
    ensure_forecasts_table,
    record_forecast,
    get_recent_telemetry,
)
from app.ai.tools import AssistantToolbox
from app.core.wire import to_wire
from app.db.connection import get_db_config
from app.db.nodes_repo import load_layout, save_layout
from app.nodes import node_registry
from app.nodes.geocoder import AddressBook
from app.protocols import SerialManager, MqttManager
from app.protocols.normalizer import apply_capabilities
from app.protocols.serial_pool import SerialGatewayPool
from app.protocols.stream_source import stream_of, stream_selector
from app.analytics import (
    PoleKalmanBank,
    AnomalyDetectorBank,
    PoleIsolationForestBank,
    MultiSensorFusionEngine,
)
from app.forecasting.flood_predictor import FloodCastService
from app.connection_manager import ws_manager
from app.routers import (
    create_ports_router,
    create_mqtt_router,
    create_stream_router,
    create_telemetry_router,
    create_alerts_router,
    create_ws_router,
    create_ai_assistant_router,
    create_forecast_router,
    create_nodes_router,
)

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(name)s: %(message)s")
logger = logging.getLogger("main")

kalman_bank = PoleKalmanBank()
anomaly_bank = AnomalyDetectorBank()
isolation_forest_bank = PoleIsolationForestBank()
fusion_engine = MultiSensorFusionEngine()
floodcast_service = FloodCastService()

DUPLICATE_WINDOW_SEC = 1.0
_recent_messages: Dict[Any, tuple] = {}


def _smooth_readings(node_uid: int, packet: Dict[str, Any]):
    """Kalman smoothing for the raw analog and ultrasonic readings."""
    for key in ("water_depth", "voltage", "current_a"):
        packet[key] = kalman_bank.filter_value(node_uid, key, packet.get(key))


def _is_duplicate(packet: Dict[str, Any]) -> bool:
    """Two gateways in radio range of the same board forward the same message twice."""
    hardware_id = packet.get("mesh_node_id")
    if hardware_id is None:
        return False
    fingerprint = tuple(
        packet.get(k) for k in ("water_depth", "voltage", "current_a", "is_upright", "accel_x", "accel_y", "accel_z")
    )
    now = time.monotonic()
    previous = _recent_messages.get(hardware_id)
    _recent_messages[hardware_id] = (now, fingerprint, packet.get("network"))
    return bool(
        previous
        and now - previous[0] < DUPLICATE_WINDOW_SEC
        and previous[1] == fingerprint
        and previous[2] != packet.get("network")
    )


async def publish_layout():
    """Persists the site layout and tells every dashboard it changed."""
    await save_layout(node_registry)
    # Without a database the change stays in memory; do not republish it on every packet
    node_registry.dirty = False
    serial_pool.sync(node_registry.networks())
    await ws_manager.broadcast({"type": "NODES_CHANGED", **node_registry.as_dict()})


async def ingest_packet(packet: Dict[str, Any]):
    """Kalman, anomaly detection and hazard fusion, then storage and the dashboard."""
    # Only the selected stream reaches analytics, alerts, storage and the dashboard
    if not stream_selector.accepts(packet.get("source")):
        return

    try:
        if _is_duplicate(packet):
            return
        node = node_registry.resolve(packet)
        if node is None:
            return
        if node_registry.dirty:
            await publish_layout()

        pole_id = node.uid
        packet["pole_id"] = pole_id
        stream = stream_of(packet.get("source"))
        apply_capabilities(packet, node.sensors)

        # 1. Signal smoothing
        _smooth_readings(pole_id, packet)

        # 2. Streaming statistical anomaly evaluation (EWMA & CUSUM)
        v_diag = anomaly_bank.analyze_sensor(pole_id, "voltage", packet.get("voltage"))
        if v_diag["is_anomaly"]:
            packet["voltage_anomaly"] = v_diag

        # 3. Unsupervised multivariate anomaly scoring (scikit-learn IsolationForest)
        ml_diag = isolation_forest_bank.score_packet(pole_id, packet)
        packet["anomaly_score"] = ml_diag["anomaly_score"]
        packet["is_ml_anomaly"] = ml_diag["is_anomaly"]

        # 4. Multi-sensor hazard fusion (Electrocution Risk, Tilt debounce) - independent of FloodCast
        hazards = fusion_engine.evaluate_hazards(packet, floodcast_service.limit_for(pole_id))
        for h in hazards:
            new_alert = await record_alert_if_new(
                pole_id=h["pole_id"],
                alert_type=h["alert_type"],
                severity=h["severity"],
                title=h["title"],
                description=h["description"],
                trigger_value=h.get("trigger_value"),
                unit=h.get("unit", ""),
                source=stream,
            )
            if new_alert:
                await ws_manager.broadcast({"type": "NEW_ALERT", "alert": new_alert})
                await mqtt_mgr.publish_alert(new_alert)

        # 5. NIRIKSHA FloodCast 5/10/15-min predictive water-level inference (fault-isolated)
        try:
            fc_resp, fc_ws = floodcast_service.process_packet(packet)
            packet["flood_forecast"] = fc_ws.model_dump()
            if fc_resp.forecast_status == "MODEL_READY":
                await record_forecast(fc_resp.model_dump(by_alias=True))
        except Exception as fc_err:
            logger.warning(f"FloodCast inference skipped (non-fatal): {fc_err}")
            packet["flood_forecast"] = {
                "status": "MODEL_UNAVAILABLE",
                "horizons": {"5": None, "10": None, "15": None},
            }

        # 6. Asynchronous database buffering and WebSocket broadcast
        await buffer_insert_telemetry(packet)
        await ws_manager.broadcast(to_wire(packet))

    except Exception as e:
        logger.error(f"Error processing telemetry packet: {e}")


serial_mgr = SerialManager(broadcast_callback=ingest_packet)
serial_pool = SerialGatewayPool(serial_mgr, ingest_packet)
mqtt_mgr = MqttManager(broadcast_callback=ingest_packet)


async def _hydrate_forecaster():
    """Refills the FloodCast lookback from the selected stream's stored history."""
    try:
        rows = await get_recent_telemetry(
            limit=10000, since_timestamp=time.time() - 3900, stream=stream_selector.active
        )
        if rows:
            floodcast_service.hydrate_from_recent_telemetry(rows)
    except Exception as exc:
        logger.warning(f"FloodCast history hydration skipped: {exc}")


async def on_stream_change(stream: str):
    """Filters and forecasters learn from their input, so none of it may carry across streams."""
    global kalman_bank, anomaly_bank, isolation_forest_bank, fusion_engine
    kalman_bank = PoleKalmanBank()
    anomaly_bank = AnomalyDetectorBank()
    isolation_forest_bank = PoleIsolationForestBank()
    fusion_engine = MultiSensorFusionEngine()
    floodcast_service.reset_history()
    await _hydrate_forecaster()
    logger.info(f"Telemetry stream switched to '{stream}'.")
    await ws_manager.broadcast({"type": "STREAM_CHANGED", "stream": stream})

flush_task: asyncio.Task = None
serial_task: asyncio.Task = None
mqtt_task: asyncio.Task = None
backend_started_at: float = time.time()
address_book = AddressBook(settings.GEOCODER_URL, settings.BIGDATACLOUD_API_KEY)


@asynccontextmanager
async def lifespan(app: FastAPI):
    global flush_task, serial_task, mqtt_task, backend_started_at
    backend_started_at = time.time()
    logger.info("Initializing PostgreSQL pool and tables...")
    await init_db()
    await ensure_forecasts_table()
    await load_layout(node_registry)

    logger.info("Loading NIRIKSHA FloodCast model once at startup...")
    floodcast_service.load_model()
    await _hydrate_forecaster()

    logger.info("Starting background flusher, serial ingestion, and MQTT client...")
    flush_task = asyncio.create_task(batch_flush_worker())
    serial_task = asyncio.create_task(serial_mgr.run_loop())
    mqtt_task = asyncio.create_task(mqtt_mgr.run_loop())
    serial_pool.sync(node_registry.networks())

    yield

    logger.info("Shutting down ingestion loops and flushing pending buffers...")
    serial_mgr.stop()
    serial_pool.stop()
    mqtt_mgr.stop()
    for task in (flush_task, serial_task, mqtt_task):
        if task:
            task.cancel()
    await address_book.close()
    await close_db()


app = FastAPI(title="CIVIC-AEGIS Industrial IoT Platform", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(create_ports_router(serial_mgr))
app.include_router(create_mqtt_router(mqtt_mgr))
app.include_router(create_stream_router(on_stream_change))
app.include_router(create_telemetry_router(serial_mgr))
app.include_router(create_alerts_router())
app.include_router(create_ws_router(serial_mgr, mqtt_mgr, serial_pool))


def system_health() -> Dict[str, Any]:
    """What the assistant may know about the running system. No credentials."""
    return {
        "stream": stream_selector.active,
        "database_connected": get_db_config()["connected"],
        "serial": {"port": serial_mgr.port, "connected": serial_mgr.is_connected, "last_error": serial_mgr.last_error},
        "network_gateways": serial_pool.status(),
        "mqtt": {"connected": mqtt_mgr.is_connected, "broker": mqtt_mgr.host, "topic": mqtt_mgr.topic},
        "forecast_model_loaded": floodcast_service.model is not None,
        "uptime_seconds": round(time.time() - backend_started_at),
    }


app.include_router(create_ai_assistant_router(AssistantToolbox(node_registry, floodcast_service, system_health)))
app.include_router(create_forecast_router(floodcast_service))
app.include_router(create_nodes_router(node_registry, publish_layout, address_book))


@app.get("/api/health", tags=["system"])
async def get_health() -> Dict[str, Any]:
    """Liveness probe with backend process uptime and FloodCast model availability."""
    now = time.time()
    return {
        "status": "ok",
        "started_at": backend_started_at,
        "uptime_seconds": round(now - backend_started_at, 1),
        "forecast_model_loaded": floodcast_service.model is not None,
    }


if __name__ == "__main__":
    import uvicorn
    loop_mode = "asyncio:SelectorEventLoop" if sys.platform == "win32" else "auto"
    uvicorn.run("main:app", host=settings.SERVER_HOST, port=settings.SERVER_PORT, reload=False, loop=loop_mode)

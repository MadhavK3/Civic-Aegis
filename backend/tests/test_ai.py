"""The assistant: what it can read, what it may only propose, and the model loop."""
import asyncio
import json
import time

import httpx
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app import db as repo
from app.ai import ollama
from app.ai.diagnostics import build_offline_ai_response
from app.ai.schemas import ChatMessage
from app.ai.tools import TOOL_DEFINITIONS, AssistantToolbox
from app.core.config import settings
from app.routers import ai_assistant
from tests.support.layouts import site


class Forecast:
    def model_dump(self, by_alias=True):
        return {"status": "WARMING_UP"}


class Forecaster:
    def get_pole_forecast(self, _uid):
        return Forecast()

    def limit_for(self, uid):
        return self.get_site_thresholds().get(uid)

    def get_site_thresholds(self):
        return {1: 12.0}


def toolbox(registry=None):
    return AssistantToolbox(registry or site(), Forecaster(), lambda: {"database_connected": True})


async def seed():
    now = time.time()
    await repo.buffer_insert_telemetry({"pole_id": 1, "timestamp": now - 5, "source": "SERIAL:x",
                                        "water_depth": 7.0, "voltage": 0.0, "is_upright": True})
    await repo.buffer_insert_telemetry({"pole_id": 2, "timestamp": now, "source": "MQTT:poles", "water_depth": 99.0})
    await repo.flush_buffer_now()
    return await repo.record_alert_if_new(1, "flood_level", "warning", "Water high", "d", 20, "cm", "serial")


def test_reads_come_from_the_active_stream_only(db):
    async def body():
        alert = await seed()
        box, actions = toolbox(), []
        def run(name, args=None):
            return box.run(name, args, actions)

        results = {
            "live": await run("get_live_readings"),
            "one": await run("get_live_readings", {"node": 2}),
            "none": await run("get_live_readings", {"node": 3}),
            "history": await run("get_history", {"node": 2, "minutes": 5}),
            "stats": await run("get_statistics", {"node": 2, "minutes": 5}),
            "all_stats": await run("get_statistics"),
            "alerts": await run("get_alerts", {"node": 2, "status": "ALL"}),
            "forecast": await run("get_forecast", {"node": 2}),
            "limits": await run("get_water_limits"),
            "layout": await run("get_site_layout"),
            "health": await run("get_system_health"),
        }
        assert actions == []
        return alert, results

    alert, r = db(body)
    assert [x["node"] for x in r["live"]] == [2], "rows from another stream stay out"
    assert r["one"]["readings"]["water_depth"] == "7.0 cm" and "tilt_angle" not in r["one"]["readings"]
    assert r["none"] == {"error": "No data from that node."}
    assert r["history"][0]["water_depth"] == 7.0
    assert r["stats"]["sample_count"] == 1 and list(r["all_stats"]["nodes"]) == [2]
    assert r["alerts"][0]["id"] == alert["id"] and r["alerts"][0]["node"] == 2
    assert r["forecast"] == {"status": "WARMING_UP"}
    assert r["limits"] == {1: None, 2: 12.0, 3: None}
    assert len(r["layout"]["nodes"]) == 3 and r["health"]["database_connected"]


def test_proposals_change_nothing_until_confirmed(db):
    async def body():
        alert = await seed()
        box, actions = toolbox(), []
        await box.run("propose_assign_alert", {"alert_id": alert["id"], "assigned_to": "Crew"}, actions)
        await box.run("propose_resolve_alert", {"alert_id": str(alert["id"])}, actions)
        await box.run("propose_water_limit", {"node": 2, "limit_cm": 18}, actions)
        return alert, actions, await repo.get_alerts()

    alert, actions, alerts = db(body)
    assert [a["path"] for a in actions] == [
        f"/api/alerts/{alert['id']}/assign", f"/api/alerts/{alert['id']}/resolve", "/api/forecast/thresholds",
    ]
    assert actions[2]["body"] == {"pole_id": 1, "warning_threshold_cm": 18.0}
    assert len({a["id"] for a in actions}) == 3
    assert alerts[0]["status"] == "UNRESOLVED"


@pytest.mark.parametrize("name, args", [
    ("delete_everything", {}),
    ("get_history", {"node": 99}),
    ("get_history", {}),
    ("propose_resolve_alert", {"alert_id": 404}),
    ("propose_water_limit", {"node": 2, "limit_cm": -1}),
])
def test_model_mistakes_come_back_as_errors(name, args):
    actions = []
    assert "error" in asyncio.run(toolbox().run(name, args, actions))
    assert actions == []


def test_a_blank_assignee_is_refused(db):
    async def body():
        alert = await seed()
        return await toolbox().run("propose_assign_alert", {"alert_id": alert["id"], "assigned_to": " "}, [])

    assert "assigned to" in db(body)["error"]


def test_every_declared_tool_exists():
    for tool in TOOL_DEFINITIONS:
        assert hasattr(AssistantToolbox, f"_tool_{tool['function']['name']}")


def lines(*messages):
    return "".join(json.dumps({"message": m}) + "\n\n" for m in messages).encode()


def chat(handler, messages=None):
    async def body():
        events = []
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
            async for event in ollama.chat_with_tools(messages or [], toolbox(), client):
                events.append(event)
        return events

    return asyncio.run(body())


def call(name, args):
    return {"content": "", "tool_calls": [{"function": {"name": name, "arguments": args}}]}


def test_the_model_can_call_tools_then_answer():
    requests = []

    def handler(request):
        requests.append(json.loads(request.content))
        if len(requests) == 1:
            return httpx.Response(200, content=lines(call("get_site_layout", {})))
        return httpx.Response(200, content=lines({"content": "Three nodes \u2014 all fine."}))

    events = chat(handler)
    assert [e["type"] for e in events] == ["tool", "token"]
    assert events[1]["text"] == "Three nodes, all fine."
    assert requests[1]["messages"][-1]["role"] == "tool"


def test_the_last_round_gets_no_tools():
    offered = []

    def handler(request):
        payload = json.loads(request.content)
        offered.append("tools" in payload)
        return httpx.Response(200, content=lines(call("get_system_health", {})))

    chat(handler)
    assert offered == [True] * (ollama.MAX_TOOL_ROUNDS - 1) + [False]


def test_a_proposal_reaches_the_caller_as_an_action(db):
    async def body():
        await seed()
        replies = iter([lines(call("propose_water_limit", {"node": 2, "limit_cm": 9})), lines({"content": "Ready."})])
        transport = httpx.MockTransport(lambda _r: httpx.Response(200, content=next(replies)))
        async with httpx.AsyncClient(transport=transport) as client:
            return [e async for e in ollama.chat_with_tools([], toolbox(), client)]

    assert [e["type"] for e in db(body)] == ["tool", "action", "token"]


def test_an_absent_model_is_reported_before_anything_is_written():
    def refused(_request):
        raise httpx.ConnectError("no server")

    for handler in (refused, lambda _r: httpx.Response(404)):
        with pytest.raises(ollama.ModelUnavailable):
            chat(handler)
    with pytest.raises(ollama.ModelUnavailable):
        asyncio.run(_drain(ollama.chat_with_tools([], toolbox())))


async def _drain(generator):
    return [event async for event in generator]


def test_a_reply_cut_off_midway_says_so():
    def handler(_request):
        return httpx.Response(200, content=lines({"content": "Node 2 "}) + b"garbage\n")

    events = chat(handler)
    assert "stopped before finishing" in events[-1]["text"]


@pytest.mark.parametrize("names, expected", [
    (["qwen2.5:7b"], True), (["llama"], False), (None, False),
])
def test_model_availability(monkeypatch, names, expected):
    real = httpx.AsyncClient

    def handler(_request):
        if names is None:
            return httpx.Response(200, content=b"<html>")
        return httpx.Response(200, json={"models": [{"name": n} for n in names]})

    monkeypatch.setattr(ollama.httpx, "AsyncClient",
                        lambda **kw: real(transport=httpx.MockTransport(handler), **kw))
    assert asyncio.run(ollama.is_model_available()) is expected


def test_prompt_carries_focus_and_recent_history(monkeypatch, tmp_path):
    history = [ChatMessage(role="user", content=str(i)) for i in range(12)]
    messages = ollama.build_messages("now?", history, "node 2")
    assert len(messages) == 10 and messages[1]["content"] == "4" and messages[-1]["content"] == "now?"
    assert "currently looking at: node 2" in messages[0]["content"]
    monkeypatch.setattr(ollama, "_PROMPT_PATH", tmp_path / "gone.md")
    assert "tool results" in ollama.build_messages("x", [], "")[0]["content"]


def test_conversations_are_logged_when_enabled(monkeypatch, tmp_path):
    ollama.save_chat_to_markdown("q", "a", "Rule engine")
    assert not list(tmp_path.glob("ai_*"))
    monkeypatch.setattr(settings, "SAVE_AI_MARKDOWN", True)
    monkeypatch.setattr(settings, "AI_MARKDOWN_DIR", tmp_path)
    ollama.save_chat_to_markdown("why?", "because", "Rule engine")
    assert "why?" in next(tmp_path.glob("ai_dialog_*.md")).read_text(encoding="utf-8")
    monkeypatch.setattr(settings, "AI_MARKDOWN_DIR", next(tmp_path.glob("ai_dialog_*.md")))
    ollama.save_chat_to_markdown("q", "a", "Rule engine")


ALERT = {"node": 2, "title": "Water high", "status": "UNRESOLVED"}


def answer(query, latest=None, alerts=(), focus=None):
    return build_offline_ai_response(query, latest or {}, list(alerts), site(), focus)


def test_rule_engine_answers_for_any_number_of_nodes():
    live = {
        1: {"voltage": 9.0, "current_a": 0.2, "water_depth": 3.0, "is_upright": False},
        2: {"tilt_angle": 30.0, "is_ml_anomaly": True},
    }
    assert "Critical" in answer("is there voltage?", live)
    assert "Node 2: 3.0 cm" in answer("water depth", live)
    assert "angle 30.0 deg" in answer("any tilt?", live)
    assert "Open alerts: 1" in answer("show alerts", live, [ALERT])
    summary = answer("status", live)
    assert "hazards active" in summary and "tilt on node 2, 3" in summary and "Unusual" in summary
    assert "No data from node 1." in summary
    assert "Condition: normal" in answer("status", {1: {"voltage": 0.0}})
    assert "no data" in answer("status")
    focused = answer("how is this node", live, focus=2)
    assert "1 of 1 nodes" in focused


def assistant_client(registry=None):
    app = FastAPI()
    app.include_router(ai_assistant.create_ai_assistant_router(toolbox(registry)))
    return TestClient(app)


def events(response):
    return [json.loads(line) for line in response.text.splitlines()]


def test_chat_streams_from_the_model(monkeypatch):
    async def fake(messages, _box):
        assert "the alerts page, node 2" in messages[0]["content"]
        yield {"type": "token", "text": "Hi"}

    monkeypatch.setattr(ai_assistant, "chat_with_tools", fake)
    result = events(assistant_client().post("/api/ai/chat", json={"message": "hi", "page": "alerts", "active_pole": 1}))
    assert result == [{"type": "token", "text": "Hi"}, {"type": "done", "engine": "Ollama (qwen2.5:7b)"}]


def test_chat_falls_back_to_rules_and_reports_failures(monkeypatch):
    result = events(assistant_client().post("/api/ai/chat", json={"message": "status"}))
    assert result[-1] == {"type": "done", "engine": "Rule engine"}

    async def broken(*_args):
        raise RuntimeError("boom")
        yield

    monkeypatch.setattr(ai_assistant, "chat_with_tools", broken)
    result = events(assistant_client().post("/api/ai/chat", json={"message": "status"}))
    assert result == [{"type": "error", "message": "The assistant could not finish that request."}]


def test_model_status_and_configuration(monkeypatch):
    monkeypatch.setattr(settings, "OLLAMA_HOST", settings.OLLAMA_HOST)
    monkeypatch.setattr(settings, "OLLAMA_MODEL", settings.OLLAMA_MODEL)
    client = assistant_client()
    assert client.get("/api/ai/status").json()["online"] is False
    assert client.post("/api/ai/config", json={"host": " ", "model": "m"}).status_code == 400
    saved = client.post("/api/ai/config", json={"host": "http://h", "model": "m"}).json()
    assert saved["model"] == "m" and client.get("/api/ai/config").json() == {"host": "http://h", "model": "m"}

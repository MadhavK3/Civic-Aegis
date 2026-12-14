import json
import logging
from typing import AsyncIterator, Dict, Any

from fastapi import APIRouter
from fastapi.responses import StreamingResponse

from app.ai.bedrock import bedrock_engine_name, chat_with_bedrock, is_configured
from app.ai.common import ModelUnavailable, save_chat_to_markdown
from app.ai.diagnostics import build_offline_ai_response
from app.ai.schemas import ChatRequest
from app.ai.tools import AssistantToolbox
from app.aws.settings import aws_settings

logger = logging.getLogger("routers.ai")

RULE_ENGINE = "Rule engine"


def create_ai_assistant_router(toolbox: AssistantToolbox):
    router = APIRouter(prefix="/api/ai", tags=["ai-assistant"])

    def focus_text(req: ChatRequest) -> str:
        parts = []
        if req.page:
            parts.append(f"the {req.page} page")
        node = toolbox.registry.get(req.active_pole) if req.active_pole else None
        if node:
            parts.append(f"node {node.number}")
        return ", ".join(parts)

    async def events(req: ChatRequest) -> AsyncIterator[Dict[str, Any]]:
        reply, engine = "", bedrock_engine_name()
        try:
            stream = chat_with_bedrock(req.message, req.history or [], focus_text(req), toolbox)
            async for event in stream:
                reply += event.get("text", "")
                yield event
        except ModelUnavailable as exc:
            logger.info(f"Model unavailable, answering from rules: {exc}")
            engine = RULE_ENGINE
            reply = build_offline_ai_response(
                req.message,
                await toolbox.latest_by_uid(),
                await toolbox.open_alerts(),
                toolbox.registry,
                req.active_pole,
            )
            yield {"type": "token", "text": reply}
        except Exception as exc:
            logger.error(f"Assistant failed: {exc}")
            yield {"type": "error", "message": "The assistant could not finish that request."}
            return
        save_chat_to_markdown(req.message, reply, engine)
        yield {"type": "done", "engine": engine}

    @router.post("/chat")
    async def chat(req: ChatRequest):
        """Newline delimited JSON events, so the answer appears as it is written."""
        async def body():
            async for event in events(req):
                yield json.dumps(event) + "\n"

        return StreamingResponse(body(), media_type="application/x-ndjson")

    @router.get("/status")
    async def status():
        # Whether it is set up, not a live call: every call to the model is billed
        return {"model": aws_settings.bedrock_model_id, "online": is_configured()}

    return router

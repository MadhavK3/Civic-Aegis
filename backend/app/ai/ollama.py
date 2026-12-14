import datetime
import json
import logging
from pathlib import Path
from typing import Any, AsyncIterator, Dict, List, Optional

import httpx

from app.ai.schemas import ChatMessage
from app.ai.tools import TOOL_DEFINITIONS, AssistantToolbox
from app.core.config import settings
from app.core.runtime_settings import runtime_settings
from app.core.text import plain_text

logger = logging.getLogger("ai.ollama")

_PROMPT_PATH = Path(__file__).resolve().parent.parent / "prompts" / "ollama_system_prompt.md"
MAX_TOOL_ROUNDS = 5


class ModelUnavailable(Exception):
    """Ollama is not running, or the configured model has not been downloaded."""


def _load_system_prompt() -> str:
    try:
        return _PROMPT_PATH.read_text(encoding="utf-8").strip()
    except OSError as e:
        logger.warning(f"Could not read the system prompt file: {e}")
        return "You are the CIVIC-AEGIS assistant. Answer only from tool results."


def get_ollama_host() -> str:
    return settings.OLLAMA_HOST


def get_ollama_model() -> str:
    return settings.OLLAMA_MODEL


def save_ollama_config(host: str, model: str) -> bool:
    """Applies the new host and model now and keeps them for the next start."""
    settings.OLLAMA_HOST = host
    settings.OLLAMA_MODEL = model
    return runtime_settings.save("ollama", {"host": host, "model": model})


def restore_ollama_config():
    """Puts back the host and model last saved in Settings, over the .env defaults."""
    saved = runtime_settings.load("ollama")
    if isinstance(saved.get("host"), str) and saved["host"].strip():
        settings.OLLAMA_HOST = saved["host"].strip()
    if isinstance(saved.get("model"), str) and saved["model"].strip():
        settings.OLLAMA_MODEL = saved["model"].strip()


async def is_model_available() -> bool:
    try:
        async with httpx.AsyncClient(timeout=2.0) as client:
            resp = await client.get(f"{settings.OLLAMA_HOST.rstrip('/')}/api/tags")
            names = {m.get("name", "") for m in resp.json().get("models", [])}
        wanted = settings.OLLAMA_MODEL
        return wanted in names or f"{wanted}:latest" in names
    except (httpx.HTTPError, ValueError):
        return False


def save_chat_to_markdown(user_message: str, ai_reply: str, source: str):
    """Keeps a dated log of what was asked and answered."""
    if not settings.SAVE_AI_MARKDOWN:
        return
    try:
        now = datetime.datetime.now()
        settings.AI_MARKDOWN_DIR.mkdir(parents=True, exist_ok=True)
        with open(settings.AI_MARKDOWN_DIR / f"ai_dialog_{now:%Y-%m-%d}.md", "a", encoding="utf-8") as f:
            f.write(f"\n## [{now:%Y-%m-%d %H:%M:%S}] {source}\n\n")
            f.write(f"**Operator:** {user_message}\n\n**Assistant:**\n\n{ai_reply}\n\n---\n")
    except OSError as e:
        logger.warning(f"Failed to log the conversation: {e}")


def build_messages(prompt: str, history: List[ChatMessage], focus: str) -> List[Dict[str, Any]]:
    system = _load_system_prompt()
    if focus:
        system += f"\n\nThe operator is currently looking at: {focus}."
    system += f"\nCurrent time: {datetime.datetime.now():%Y-%m-%d %H:%M}."
    messages = [{"role": "system", "content": system}]
    messages += [{"role": h.role, "content": h.content} for h in history[-8:]]
    messages.append({"role": "user", "content": prompt})
    return messages


async def chat_with_tools(
    messages: List[Dict[str, Any]],
    toolbox: AssistantToolbox,
    client: Optional[httpx.AsyncClient] = None,
) -> AsyncIterator[Dict[str, Any]]:
    """
    Streams the model's answer, running any tools it asks for along the way.
    Yields `token`, `tool` and `action` events. Raises ModelUnavailable only
    before anything has been yielded, so the caller can still fall back.
    """
    url = f"{settings.OLLAMA_HOST.rstrip('/')}/api/chat"
    owned = client is None
    client = client or httpx.AsyncClient(timeout=httpx.Timeout(settings.OLLAMA_TIMEOUT_SEC, connect=3.0))
    actions: List[Dict[str, Any]] = []
    produced = False
    try:
        for round_number in range(MAX_TOOL_ROUNDS):
            payload = {"model": settings.OLLAMA_MODEL, "messages": messages, "stream": True}
            # The last round gets no tools, so the model has to answer
            if round_number < MAX_TOOL_ROUNDS - 1:
                payload["tools"] = TOOL_DEFINITIONS
            content, calls = "", []
            async with client.stream("POST", url, json=payload) as response:
                if response.status_code != 200:
                    raise ModelUnavailable(f"Ollama answered HTTP {response.status_code}.")
                async for line in response.aiter_lines():
                    if not line.strip():
                        continue
                    message = json.loads(line).get("message", {})
                    if message.get("tool_calls"):
                        calls.extend(message["tool_calls"])
                    if message.get("content"):
                        content += message["content"]
                        produced = True
                        yield {"type": "token", "text": plain_text(message["content"])}
            if not calls:
                return
            messages.append({"role": "assistant", "content": content, "tool_calls": calls})
            for call in calls:
                function = call.get("function", {})
                name = function.get("name", "")
                produced = True
                yield {"type": "tool", "name": name}
                before = len(actions)
                result = await toolbox.run(name, function.get("arguments"), actions)
                for action in actions[before:]:
                    yield {"type": "action", "action": action}
                messages.append({"role": "tool", "tool_name": name, "content": json.dumps(result, default=str)})
    except (httpx.HTTPError, ValueError) as exc:
        if not produced:
            raise ModelUnavailable(str(exc)) from exc
        logger.warning(f"The model stopped mid answer: {exc}")
        yield {"type": "token", "text": "\n\nThe model stopped before finishing this answer."}
    finally:
        if owned:
            await client.aclose()

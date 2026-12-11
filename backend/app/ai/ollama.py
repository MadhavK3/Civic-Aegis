import logging
import datetime
from pathlib import Path
from typing import Optional, List, Dict, Any
import httpx
from app.core.config import settings
from app.ai.schemas import ChatMessage

logger = logging.getLogger("ai.ollama")

_PROMPT_PATH = Path(__file__).resolve().parent.parent / "prompts" / "ollama_system_prompt.md"


def _load_system_prompt() -> str:
    try:
        if _PROMPT_PATH.exists():
            return _PROMPT_PATH.read_text(encoding="utf-8").strip()
    except Exception as e:
        logger.warning(f"Could not read Ollama system prompt file: {e}")
    return (
        "You are CIVIC-AEGIS AI, an industrial safety and infrastructure intelligence assistant. "
        "Provide direct, concise, factual diagnostic replies based strictly on the telemetry context."
    )


def get_ollama_host() -> str:
    return settings.OLLAMA_HOST


def get_ollama_model() -> str:
    return settings.OLLAMA_MODEL


def save_ollama_config(host: str, model: str):
    settings.OLLAMA_HOST = host
    settings.OLLAMA_MODEL = model


def save_chat_to_markdown(
    user_message: str,
    ai_reply: str,
    source: str,
    latest_by_pole: Dict[int, Dict[str, Any]],
    active_alerts_count: int
):
    """Persists chat prompt, AI response, and telemetry snapshot to Markdown."""
    if not settings.SAVE_AI_MARKDOWN:
        return

    try:
        log_dir = settings.AI_MARKDOWN_DIR
        log_dir.mkdir(parents=True, exist_ok=True)
        date_str = datetime.datetime.now().strftime("%Y-%m-%d")
        log_path = log_dir / f"ai_dialog_{date_str}.md"

        now_str = datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        with open(log_path, "a", encoding="utf-8") as f:
            f.write(f"\n## [{now_str}] Query via {source}\n\n")
            f.write(f"**Operator:** {user_message}\n\n")
            f.write(f"**CIVIC-AEGIS AI:**\n\n{ai_reply}\n\n")
            f.write(f"*Context: {len(latest_by_pole)} poles online, {active_alerts_count} open alerts.*\n")
            f.write("---\n")
    except Exception as e:
        logger.warning(f"Failed to log chat interaction to Markdown: {e}")


async def query_ollama(
    prompt: str,
    history: List[ChatMessage],
    latest_by_pole: Dict[int, Dict[str, Any]],
    active_alerts: List[Dict[str, Any]],
    active_pole: Optional[int] = None,
) -> Optional[str]:
    """Asynchronously sends prompt with live telemetry context to local Ollama."""
    host = settings.OLLAMA_HOST.rstrip("/")
    model = settings.OLLAMA_MODEL

    context_lines = ["LIVE TELEMETRY SNAPSHOT:"]
    if active_pole is not None:
        context_lines.append(f"Operator Focused Pole: Pole {active_pole}")

    for p in sorted(set([1, 2, 3]) | set(latest_by_pole.keys())):
        d = latest_by_pole.get(p)
        if d:
            context_lines.append(
                f"Pole {p}: Upright={d.get('is_upright')}, Tilt={d.get('tilt_angle')}deg, "
                f"Volt={d.get('voltage')}V, Current={d.get('current_ma')}A, Power={d.get('power')}W, "
                f"Depth={d.get('water_depth')}cm, Temp={d.get('temperature')}C, "
                f"Humidity={d.get('humidity')}%, MLAnomaly={d.get('is_ml_anomaly')} "
                f"(score={d.get('anomaly_score')})"
            )

    context_lines.append(f"\nACTIVE INCIDENT ALERTS ({len(active_alerts)}):")
    for alert in active_alerts[:8]:
        context_lines.append(
            f"- Pole {alert.get('pole_id')}: [{alert.get('status')}] "
            f"{alert.get('title')} (Assignee: {alert.get('assigned_to') or 'Unassigned'})"
        )

    system_prompt = f"{_load_system_prompt()}\n\n" + "\n".join(context_lines)
    messages = [{"role": "system", "content": system_prompt}]

    for h in history[-4:]:
        messages.append({"role": h.role, "content": h.content})
    messages.append({"role": "user", "content": prompt})

    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            resp = await client.post(
                f"{host}/api/chat",
                json={"model": model, "messages": messages, "stream": False},
            )
            if resp.status_code == 200:
                data = resp.json()
                return data.get("message", {}).get("content", "").strip()
    except Exception as e:
        logger.debug(f"Ollama inference unavailable ({e}), falling back to heuristic engine.")

    return None

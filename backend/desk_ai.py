"""Free AI try-out for the civic desk (frontend/public/agents).

The desk's agents run in the visitor's browser. When a visitor turns the try-out on, their model
calls come here, and this passes them to Gemini with the server's key. The key never leaves the
server. Only the desk's own five agents are answered, and every limit below keeps the shared
free allowance from running out. See docs/CIVIC_DESK.md.
"""
import json
import logging
import os
import time
from collections import defaultdict, deque
from datetime import datetime, timedelta, timezone
from functools import lru_cache
from pathlib import Path

import httpx
from fastapi import APIRouter, Request
from fastapi.responses import PlainTextResponse, Response

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/desk-ai")

NETWORK_FILE = Path(__file__).parent.parent / "frontend/public/agents/vishwaguru_civic_desk.network.json"
# Any OpenAI-compatible server works. The tests use a local one.
BASE_URL = os.environ.get("DESK_AI_URL", "https://generativelanguage.googleapis.com/v1beta/openai").rstrip("/")
API_KEY = os.environ.get("DESK_AI_KEY") or os.environ.get("GEMINI_API_KEY", "")
# The lite models come first: their free allowance is the largest.
MODELS = [m.strip() for m in os.environ.get("DESK_AI_MODELS", "gemini-3.5-flash-lite,gemini-3.1-flash-lite").split(",") if m.strip()]
# Model calls, not questions: one question takes about five. 0 switches the try-out off.
CALLS_PER_DAY = int(os.environ.get("DESK_AI_CALLS_PER_DAY", "400"))
CALLS_PER_VISITOR = 60
VISITOR_WINDOW_SECONDS = 600
MAX_BODY_BYTES = 60_000
MAX_SYSTEM_CHARS = 8_000
MAX_ANSWER_TOKENS = 4_096
TIMEOUT_SECONDS = float(os.environ.get("DESK_AI_TIMEOUT", "25"))

# Google's terms do not allow apps on its free allowance to serve these places:
# the European Economic Area, Switzerland and the United Kingdom.
EXCLUDED_COUNTRIES = set(
    "AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE IS LI NO CH GB".split()
)


class Allowance:
    """Counts model calls in memory. A restart clears it; the provider's own limit still holds."""

    def __init__(self):
        self.day = None
        self.used = 0
        self.visitors = defaultdict(deque)

    def left_today(self) -> int:
        # Google counts its days in Pacific time.
        today = (datetime.now(timezone.utc) - timedelta(hours=8)).date()
        if today != self.day:
            self.day, self.used = today, 0
            self.visitors.clear()
        return max(0, CALLS_PER_DAY - self.used)

    def take(self, visitor: str) -> str:
        """Count one call. Returns why it is refused, or "" when it may go ahead."""
        if not self.left_today():
            return "used-up"
        calls, now = self.visitors[visitor], time.monotonic()
        while calls and now - calls[0] > VISITOR_WINDOW_SECONDS:
            calls.popleft()
        if len(calls) >= CALLS_PER_VISITOR:
            return "busy"
        calls.append(now)
        self.used += 1
        return ""


allowance = Allowance()


@lru_cache(maxsize=1)
def desk_agents() -> dict:
    """How each agent's instructions start -> the tools that agent has."""
    tools = json.loads(NETWORK_FILE.read_text(encoding="utf-8"))["tools"]
    return {
        agent["instructions"].split("{", 1)[0].strip(): {*agent["tools"], "render_cruse"}
        for agent in tools
        if "instructions" in agent
    }


def is_desk_request(body) -> bool:
    """True for a request from one of the desk's own agents, so this is not an open AI proxy."""
    if not isinstance(body, dict) or not isinstance(body.get("messages"), list):
        return False
    messages, tools = body["messages"], body.get("tools") or []
    if not messages or not all(isinstance(m, dict) for m in messages) or not isinstance(tools, list):
        return False
    systems = [m.get("content") for m in messages if m.get("role") == "system"]
    if len(systems) != 1 or messages[0].get("role") != "system" or not isinstance(systems[0], str):
        return False
    if len(systems[0]) > MAX_SYSTEM_CHARS:
        return False
    start = systems[0].strip()
    allowed = next((names for opening, names in desk_agents().items() if start.startswith(opening)), None)
    if allowed is None:
        return False
    try:
        return {tool["function"]["name"] for tool in tools} <= allowed
    except (KeyError, TypeError):
        return False


def refusal(reason: str, status: int) -> PlainTextResponse:
    """The page turns the reason into a sentence in the visitor's language."""
    return PlainTextResponse(reason, status_code=status, headers={"Cache-Control": "no-store"})


def blocked_reason(request: Request) -> str:
    if not API_KEY or CALLS_PER_DAY <= 0:
        return "off"
    if request.headers.get("cf-ipcountry", "").upper() in EXCLUDED_COUNTRIES:
        return "place"
    return ""


def visitor_of(request: Request) -> str:
    forwarded = request.headers.get("cf-connecting-ip") or request.headers.get("x-forwarded-for", "").split(",")[0]
    return forwarded.strip() or (request.client.host if request.client else "unknown")


async def ask_model(body: dict) -> dict:
    """Return the first answer any model gives. Raises httpx.HTTPError when none does."""
    payload = {"messages": body["messages"], "max_tokens": MAX_ANSWER_TOKENS, "stream": False}
    if body.get("tools"):
        payload.update(tools=body["tools"], tool_choice="auto")
    error = None
    async with httpx.AsyncClient(timeout=TIMEOUT_SECONDS) as client:
        for model in MODELS:
            try:
                response = await client.post(
                    f"{BASE_URL}/chat/completions",
                    headers={"Authorization": f"Bearer {API_KEY}"},
                    json={**payload, "model": model},
                )
                response.raise_for_status()
                answer = response.json()
                if answer["choices"][0]["message"]:
                    return {**answer, "model": answer.get("model") or model}
            except (httpx.HTTPError, ValueError, KeyError, IndexError, TypeError) as e:
                # Never log the visitor's words or the key: the status is enough.
                status = getattr(getattr(e, "response", None), "status_code", None)
                logger.warning("Desk AI: %s did not answer (%s)", model, status or type(e).__name__)
                error = e
    raise httpx.HTTPError("No model answered") from error


def as_stream(answer: dict) -> str:
    """The browser runtime reads a stream, so send the whole answer as one."""
    choice = answer["choices"][0]
    message = choice["message"]
    delta = {"role": "assistant", "content": message.get("content") or ""}
    if message.get("tool_calls"):
        # Everything in a call goes back as it came: Gemini needs its extra_content again.
        delta["tool_calls"] = [{**call, "index": i} for i, call in enumerate(message["tool_calls"])]
    chunks = [
        {"model": answer["model"], "choices": [{"index": 0, "delta": delta}]},
        {"model": answer["model"], "usage": answer.get("usage"),
         "choices": [{"index": 0, "delta": {}, "finish_reason": choice.get("finish_reason") or "stop"}]},
    ]
    return "".join(f"data: {json.dumps(chunk)}\n\n" for chunk in chunks) + "data: [DONE]\n\n"


@router.get("")
async def desk_ai_status(request: Request):
    """Whether the try-out can answer now. The page asks this first, which also wakes the server."""
    reason = blocked_reason(request) or ("" if allowance.left_today() else "used-up")
    return {"available": not reason, "reason": reason}


@router.post("/v1/chat/completions")
async def desk_ai_chat(request: Request):
    if reason := blocked_reason(request):
        return refusal(reason, 403)
    raw = b""
    async for part in request.stream():
        raw += part
        if len(raw) > MAX_BODY_BYTES:
            return refusal("too-long", 413)
    try:
        body = json.loads(raw)
    except ValueError:
        return refusal("not-allowed", 400)
    if not is_desk_request(body):
        return refusal("not-allowed", 403)
    if reason := allowance.take(visitor_of(request)):
        return refusal(reason, 429)
    try:
        answer = await ask_model(body)
    except httpx.HTTPError:
        return refusal("busy", 503)
    return Response(as_stream(answer), media_type="text/event-stream", headers={"Cache-Control": "no-store"})

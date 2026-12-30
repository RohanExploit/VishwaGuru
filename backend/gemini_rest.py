"""Minimal Gemini client over REST.

The google-generativeai SDK is deprecated and retries failed calls internally
for minutes, which left requests hanging with nothing in the response. A plain
HTTP call fails fast and tells us why.
"""
import base64
import io
import logging
import os
import time
from typing import Optional

import httpx

logger = logging.getLogger(__name__)

GEMINI_API_KEY = os.environ.get("GEMINI_API_KEY")
GEMINI_MODEL = os.environ.get("GEMINI_MODEL", "gemini-3.8-flash")
# Tried in order when the main model is overloaded, retired or too slow.
GEMINI_FALLBACK_MODELS = [
    m.strip()
    for m in os.environ.get(
        "GEMINI_FALLBACK_MODELS", "gemini-3.5-flash-lite,gemini-3.1-flash-lite"
    ).split(",")
    if m.strip()
]
_ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
_TIMEOUT_SECONDS = 12.0
_MAX_IMAGE_DIM = 1024
# A model that just failed is tried last for this long, so users don't wait for it.
_COOLDOWN_SECONDS = 300.0
_failed_at: dict[str, float] = {}


# A bad request or a bad key fails the same way on every model.
_SAME_ON_EVERY_MODEL = {400, 401, 403}


class GeminiError(RuntimeError):
    def __init__(self, message: str, status_code: Optional[int] = None, give_up: bool = False):
        super().__init__(message)
        self.status_code = status_code
        # True once every model has failed, so callers fall back instead of retrying.
        self.give_up = give_up


def _image_part(image_path: str) -> dict:
    from PIL import Image

    with Image.open(image_path) as img:
        img = img.convert("RGB")
        img.thumbnail((_MAX_IMAGE_DIM, _MAX_IMAGE_DIM))
        buf = io.BytesIO()
        img.save(buf, format="JPEG", quality=85)
    return {"inline_data": {"mime_type": "image/jpeg", "data": base64.b64encode(buf.getvalue()).decode()}}


async def _call_model(client: httpx.AsyncClient, model: str, parts: list) -> str:
    try:
        response = await client.post(
            _ENDPOINT.format(model=model),
            headers={"x-goog-api-key": GEMINI_API_KEY, "Content-Type": "application/json"},
            json={"contents": [{"role": "user", "parts": parts}]},
        )
    except httpx.HTTPError as e:
        raise GeminiError(f"Gemini request failed: {type(e).__name__}") from e

    if response.status_code != 200:
        try:
            detail = response.json().get("error", {}).get("message", "")
        except ValueError:
            detail = response.text
        detail = detail.replace(GEMINI_API_KEY, "***")[:300]
        raise GeminiError(f"Gemini API returned {response.status_code}: {detail}", response.status_code)

    try:
        candidate = response.json()["candidates"][0]
        return "".join(p.get("text", "") for p in candidate["content"]["parts"]).strip()
    except (KeyError, IndexError, TypeError, ValueError) as e:
        raise GeminiError("Gemini returned no text (response may have been blocked)") from e


async def gemini_generate_with_model(prompt: str, image_path: Optional[str] = None) -> tuple[str, str]:
    """Return (text, model that answered). Raises GeminiError if no model answers."""
    if not GEMINI_API_KEY:
        raise GeminiError("GEMINI_API_KEY is not set", give_up=True)

    parts = [{"text": prompt}]
    if image_path:
        parts.append(_image_part(image_path))

    now = time.monotonic()
    models = sorted(
        dict.fromkeys([GEMINI_MODEL, *GEMINI_FALLBACK_MODELS]),
        key=lambda m: now - _failed_at.get(m, float("-inf")) < _COOLDOWN_SECONDS,
    )
    last_error: Optional[GeminiError] = None
    async with httpx.AsyncClient(timeout=_TIMEOUT_SECONDS) as client:
        for model in models:
            try:
                text = await _call_model(client, model, parts)
            except GeminiError as e:
                logger.error(f"Gemini model {model} failed: {e}")
                last_error = e
                if e.status_code in _SAME_ON_EVERY_MODEL:
                    break
                _failed_at[model] = time.monotonic()
                continue
            _failed_at.pop(model, None)
            if model != GEMINI_MODEL:
                logger.warning(f"Gemini answered with fallback model {model}")
            return text, model

    last_error.give_up = True
    raise last_error


async def gemini_generate(prompt: str, image_path: Optional[str] = None) -> str:
    """Return the text for a prompt (and optional image). Raises GeminiError."""
    text, _ = await gemini_generate_with_model(prompt, image_path)
    return text

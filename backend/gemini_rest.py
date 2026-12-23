"""Minimal Gemini client over REST.

The google-generativeai SDK is deprecated and retries failed calls internally
for minutes, which left requests hanging with nothing in the response. A plain
HTTP call fails fast and tells us why.
"""
import base64
import io
import logging
import os
from typing import Optional

import httpx

logger = logging.getLogger(__name__)

GEMINI_API_KEY = os.environ.get("GEMINI_API_KEY")
GEMINI_MODEL = os.environ.get("GEMINI_MODEL", "gemini-3.8-flash")
_ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
_TIMEOUT_SECONDS = 20.0
_MAX_IMAGE_DIM = 1024


class GeminiError(RuntimeError):
    def __init__(self, message: str, status_code: Optional[int] = None):
        super().__init__(message)
        self.status_code = status_code


def _image_part(image_path: str) -> dict:
    from PIL import Image

    with Image.open(image_path) as img:
        img = img.convert("RGB")
        img.thumbnail((_MAX_IMAGE_DIM, _MAX_IMAGE_DIM))
        buf = io.BytesIO()
        img.save(buf, format="JPEG", quality=85)
    return {"inline_data": {"mime_type": "image/jpeg", "data": base64.b64encode(buf.getvalue()).decode()}}


async def gemini_generate(prompt: str, image_path: Optional[str] = None) -> str:
    """Return the model's text for a prompt (and optional image). Raises GeminiError."""
    if not GEMINI_API_KEY:
        raise GeminiError("GEMINI_API_KEY is not set")

    parts = [{"text": prompt}]
    if image_path:
        parts.append(_image_part(image_path))

    try:
        async with httpx.AsyncClient(timeout=_TIMEOUT_SECONDS) as client:
            response = await client.post(
                _ENDPOINT.format(model=GEMINI_MODEL),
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
        logger.error(f"Gemini API {response.status_code} for model {GEMINI_MODEL}: {detail}")
        raise GeminiError(f"Gemini API returned {response.status_code}: {detail}", response.status_code)

    try:
        candidate = response.json()["candidates"][0]
        return "".join(p.get("text", "") for p in candidate["content"]["parts"]).strip()
    except (KeyError, IndexError, TypeError, ValueError) as e:
        raise GeminiError("Gemini returned no text (response may have been blocked)") from e

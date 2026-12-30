"""Gemini calls move to another model when the main one is down."""
import asyncio

import httpx
import pytest

from backend import gemini_rest
from backend.gemini_rest import GeminiError, gemini_generate_with_model
from backend.retry_utils import exponential_backoff_retry


def _use_replies(monkeypatch, replies):
    """replies: model name -> status code, or an exception to raise. Returns the call log."""
    calls = []

    def handler(request):
        model = request.url.path.split("/models/")[1].split(":")[0]
        calls.append(model)
        reply = replies[model]
        if isinstance(reply, Exception):
            raise reply
        if reply != 200:
            return httpx.Response(reply, json={"error": {"message": "nope"}})
        return httpx.Response(200, json={"candidates": [{"content": {"parts": [{"text": f"hi from {model}"}]}}]})

    real_client = httpx.AsyncClient
    monkeypatch.setattr(
        gemini_rest.httpx, "AsyncClient",
        lambda **kw: real_client(transport=httpx.MockTransport(handler), **kw),
    )
    monkeypatch.setattr(gemini_rest, "_failed_at", {})
    monkeypatch.setattr(gemini_rest, "GEMINI_API_KEY", "test-key")
    monkeypatch.setattr(gemini_rest, "GEMINI_MODEL", "main")
    monkeypatch.setattr(gemini_rest, "GEMINI_FALLBACK_MODELS", ["second", "third"])
    return calls


def test_main_model_is_used_when_it_works(monkeypatch):
    calls = _use_replies(monkeypatch, {"main": 200})
    assert asyncio.run(gemini_generate_with_model("x")) == ("hi from main", "main")
    assert calls == ["main"]


@pytest.mark.parametrize("failure", [503, 429, 404, httpx.ReadTimeout("slow")])
def test_moves_to_the_next_model(monkeypatch, failure):
    calls = _use_replies(monkeypatch, {"main": failure, "second": 200})
    assert asyncio.run(gemini_generate_with_model("x")) == ("hi from second", "second")
    assert calls == ["main", "second"]


def test_bad_key_does_not_try_other_models(monkeypatch):
    calls = _use_replies(monkeypatch, {"main": 403})
    with pytest.raises(GeminiError):
        asyncio.run(gemini_generate_with_model("x"))
    assert calls == ["main"]


def test_no_retries_once_every_model_has_failed(monkeypatch):
    calls = _use_replies(monkeypatch, {"main": 503, "second": 503, "third": 503})
    wrapped = exponential_backoff_retry(max_retries=3, base_delay=0.01)(gemini_generate_with_model)
    with pytest.raises(GeminiError):
        asyncio.run(wrapped("x"))
    assert calls == ["main", "second", "third"]


def test_a_failed_model_is_skipped_then_tried_again(monkeypatch):
    calls = _use_replies(monkeypatch, {"main": 503, "second": 200})
    asyncio.run(gemini_generate_with_model("x"))
    asyncio.run(gemini_generate_with_model("x"))
    assert calls == ["main", "second", "second"]

    gemini_rest._failed_at["main"] -= gemini_rest._COOLDOWN_SECONDS + 1
    asyncio.run(gemini_generate_with_model("x"))
    assert calls[3:] == ["main", "second"]

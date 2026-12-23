import asyncio

import pytest

from backend.retry_utils import exponential_backoff_retry


class StatusError(Exception):
    def __init__(self, status_code):
        super().__init__(f"status {status_code}")
        self.status_code = status_code


def _run(status_code, max_retries=3):
    calls = []

    @exponential_backoff_retry(max_retries=max_retries, base_delay=0.01, max_delay=0.01)
    async def flaky():
        calls.append(1)
        raise StatusError(status_code)

    with pytest.raises(StatusError):
        asyncio.run(flaky())
    return len(calls)


def test_quota_error_is_not_retried():
    assert _run(429) == 1


def test_bad_key_is_not_retried():
    assert _run(403) == 1


def test_server_error_is_retried():
    assert _run(503, max_retries=2) == 3


def test_plain_exception_is_retried():
    calls = []

    @exponential_backoff_retry(max_retries=1, base_delay=0.01, max_delay=0.01)
    async def flaky():
        calls.append(1)
        raise ValueError("boom")

    with pytest.raises(ValueError):
        asyncio.run(flaky())
    assert len(calls) == 2

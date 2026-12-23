"""Smoke tests for the routes the web app depends on. No network, no API keys."""
import io
import os
import sys
from pathlib import Path

import pytest
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
os.environ["DATABASE_URL"] = "sqlite:///./data/test_smoke.db"
Path("data").mkdir(exist_ok=True)

from fastapi.testclient import TestClient  # noqa: E402
from backend.main import app, normalize_issue_category  # noqa: E402


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as c:
        yield c


def _jpeg() -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (64, 64), (120, 90, 60)).save(buf, format="JPEG")
    return buf.getvalue()


def test_health_reports_database(client):
    r = client.get("/health")
    assert r.status_code == 200
    assert r.json()["services"]["database"] == "connected"


@pytest.mark.parametrize("path", ["/api", "/api/stats", "/api/leaderboard", "/api/issues/recent", "/api/responsibility-map"])
def test_read_routes_ok(client, path):
    assert client.get(path).status_code == 200


@pytest.mark.parametrize("raw,expected", [
    ("road", "Road"), ("Road", "Road"), ("college_infra", "College Infra"),
    ("women_safety", "Women Safety"), ("Streetlight", "Streetlight"),
])
def test_category_values_sent_by_web_form_are_accepted(raw, expected):
    assert normalize_issue_category(raw) == expected


def test_report_issue_then_plan_vote_and_stats(client):
    r = client.post(
        "/api/issues",
        data={"description": "Large pothole near the school gate", "category": "road", "user_email": "a@example.com"},
        files={"image": ("../../evil.jpg", _jpeg(), "image/jpeg")},
    )
    assert r.status_code == 201, r.text
    issue_id = r.json()["id"]

    recent = client.get("/api/issues/recent").json()
    issue = next(i for i in recent if i["id"] == issue_id)
    assert issue["category"] == "Road"
    # Client file name must never reach the stored path
    assert "evil" not in issue["image_path"] and ".." not in issue["image_path"]
    # Background task ran inside TestClient: plan is a dict with the drafts
    assert issue["action_plan"]["whatsapp"]
    assert issue["action_plan"]["email_body"]

    assert client.post(f"/api/issues/{issue_id}/vote").json()["upvotes"] == 1
    assert client.get("/api/stats").json()["total_issues"] >= 1
    board = client.get("/api/leaderboard").json()["leaderboard"]
    assert board and "@" in board[0]["user_email"] and "a@example.com" != board[0]["user_email"]


def test_unknown_category_rejected(client):
    r = client.post("/api/issues", data={"description": "Something is broken here", "category": "bogus"})
    assert r.status_code == 422


def test_non_image_upload_rejected(client):
    r = client.post("/api/detect-waste", files={"image": ("x.jpg", b"not an image at all", "image/jpeg")})
    assert r.status_code == 400


def test_urgency_without_category(client):
    r = client.post("/api/analyze-urgency", json={"description": "Open drain overflowing near bus stand"})
    assert r.status_code == 200

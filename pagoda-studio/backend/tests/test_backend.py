from pathlib import Path

import pytest

from pagoda_backend import workspace
from pagoda_backend.app import create_app
from pagoda_backend.settings import SettingsStore

REPO = Path(__file__).resolve().parents[3]  # te_task_tomtomo


@pytest.fixture()
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("PAGODA_DISABLE_KEYRING", "1")
    app = create_app(SettingsStore(tmp_path / "data"), token="t0k")
    c = app.test_client()
    c.environ_base["HTTP_X_PAGODA_TOKEN"] = "t0k"
    return c


def test_scan_reference_repo_counts_and_areas():
    data = workspace.scan(REPO)
    assert data["counts"] == {"api": 12, "web": 20, "mobile": 20, "other": 0}
    ids = [t["id"] for s in data["suites"] for t in s["tests"]]
    assert "TC-API-007" in ids and "TC-MOB-001" in ids
    assert not data["errors"]


def test_token_required(tmp_path):
    app = create_app(SettingsStore(tmp_path), token="secret")
    assert app.test_client().get("/api/health").status_code == 401


def test_health(client):
    body = client.get("/api/health").get_json()
    assert body["status"] == "ok" and body["robotframework"].startswith("7.")


def test_open_workspace_and_read_file(client):
    body = client.post("/api/workspace", json={"path": str(REPO)}).get_json()
    assert body["workspace"]["counts"]["api"] == 12
    again = client.get("/api/workspace").get_json()
    assert again["workspace"]["root"] == str(REPO)
    f = client.get("/api/workspace/file", query_string={"path": "api-automation/tests/users/get_user.robot"}).get_json()
    assert "TC-API-007" in f["content"]
    bad = client.get("/api/workspace/file", query_string={"path": "../../etc/passwd"})
    assert bad.status_code == 400


def test_ai_settings_store_key_without_echoing_it(client):
    body = client.put("/api/settings/ai", json={
        "active_provider": "openai_compatible",
        "providers": {"openai_compatible": {"model": "gpt-x", "api_key": "sk-123"}},
    }).get_json()
    assert body["ai"]["active_provider"] == "openai_compatible"
    prov = body["ai"]["providers"]["openai_compatible"]
    assert prov["has_key"] is True and "api_key" not in prov and prov["model"] == "gpt-x"
    assert "sk-123" not in str(body)


def test_ai_test_reports_missing_model(client):
    client.put("/api/settings/ai", json={"active_provider": "openai_compatible"})
    body = client.post("/api/ai/test", json={}).get_json()
    assert body["ok"] is False and "model" in body["error"]


def test_kla6_embed_page_and_api(tmp_path):
    from pagoda_backend import kla6_bridge

    kapp = kla6_bridge.load(tmp_path)
    c = kapp.test_client()
    html = c.get("/?embed=pagoda").get_data(as_text=True)
    assert "/pagoda/embed.css" in html and "/pagoda/embed.js" in html
    assert "/pagoda/embed.css" not in c.get("/").get_data(as_text=True)
    assert c.get("/pagoda/embed.js").status_code == 200
    assert c.get("/api/collections").status_code == 200


def test_save_file_requires_absolute_path(client, tmp_path):
    assert client.post("/api/files/save", json={"path": "rel.txt", "content": "x"}).status_code == 400
    target = tmp_path / "out.js"
    assert client.post("/api/files/save", json={"path": str(target), "content": "x"}).status_code == 200
    assert target.read_text() == "x"

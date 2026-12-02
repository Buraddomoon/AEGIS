"""Opt-in real Chromium, loopback HTTP, isolated PostgreSQL and Demo worker."""

import json
import socket
import subprocess
import threading
from pathlib import Path

import httpx
import uvicorn
from aegis.config import settings
from aegis.main import create_app
from aegis.models import LEGACY_WORKSPACE_ID
from aegis.worker import claim_next, process_run
from test_workspace_isolation import HEADER, PREFIX, login, queued
from test_workspace_isolation import workspaces as workspace_fixture

workspaces = workspace_fixture
ROOT = Path(__file__).resolve().parents[1]


def test_two_workspace_ui(workspaces, monkeypatch, tmp_path):
    browser_path = ROOT / "apps/web"
    assert (browser_path / "dist/index.html").exists(), "Run npm --prefix apps/web run build first"
    monkeypatch.setattr(settings(), "web_dist", browser_path / "dist")
    names = ("Campanha privativa Alfa", "Campanha privativa Beta")
    runs = []
    with login("administrator") as admin:
        for workspace, name in zip((LEGACY_WORKSPACE_ID, workspaces), names, strict=True):
            admin.headers[HEADER] = workspace
            lab = admin.get(f"{PREFIX}/labs").json()["items"][0]["id"]
            run = queued(admin, lab, name=name)
            assert claim_next() == run["id"]
            process_run(run["id"])
            runs.append(run["id"])
    with socket.socket() as listener:
        listener.bind(("127.0.0.1", 0))
        origin = f"http://127.0.0.1:{listener.getsockname()[1]}"
        monkeypatch.setattr(settings(), "public_origin", origin)
        server = uvicorn.Server(uvicorn.Config(create_app(), log_level="warning"))
        thread = threading.Thread(target=server.run, kwargs={"sockets": [listener]}, daemon=True)
        thread.start()
        try:
            with httpx.Client(base_url=origin, trust_env=False, timeout=2) as client:
                for _ in range(50):
                    try:
                        if client.get("/api/v1/health/ready").status_code == 200:
                            break
                    except httpx.HTTPError:
                        pass
                    thread.join(0.1)
                else:
                    raise RuntimeError("Disposable workspace API did not become ready")
            result = subprocess.run(
                ["node", "workspaces-isolation-e2e.mjs"],
                cwd=browser_path,
                input=json.dumps(
                    {
                        "origin": origin,
                        "password": "Test-only-randomized-scope-23!",
                        "legacy": LEGACY_WORKSPACE_ID,
                        "other": workspaces,
                        "names": names,
                        "runs": runs,
                        "output": str(tmp_path),
                    }
                ),
                capture_output=True,
                text=True,
                timeout=90,
            )
            assert result.returncode == 0, result.stderr
            proof = json.loads(result.stdout)
            assert proof["status"] == "VERIFIED" and proof["pageErrors"] == []
            print(proof)
        finally:
            server.should_exit = True
            thread.join(10)
            assert not thread.is_alive()

"""Node-RED integration against a FAKE Node-RED HTTP endpoint (a tiny ASGI app, not Node-RED itself)."""

from __future__ import annotations

import json
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import httpx2
import pytest
from fastapi.testclient import TestClient
from starlette.applications import Starlette
from starlette.requests import Request
from starlette.responses import JSONResponse, RedirectResponse
from starlette.routing import Route

from se7enx_bridge.api import create_app

from .accounts import Api, account_settings, owner_api, user_api
from .conftest import LiveServer

SECRET = "nodered-admin-token-0123456789"


class FakeNodeRed:
    def __init__(self) -> None:
        self.calls: list[dict[str, Any]] = []
        self.app = Starlette(
            routes=[
                Route("/", self.root),
                Route("/se7enx/movie", self.flow, methods=["POST"]),
                Route("/se7enx/fails", self.fails, methods=["POST"]),
                Route("/se7enx/redirect", self.redirect, methods=["POST"]),
            ]
        )

    async def root(self, _r: Request) -> JSONResponse:
        return JSONResponse({"node-red": True})

    async def flow(self, r: Request) -> JSONResponse:
        self.calls.append({"auth": r.headers.get("authorization"), "body": await r.json()})
        return JSONResponse({"ok": True})

    async def fails(self, _r: Request) -> JSONResponse:
        return JSONResponse({"error": "boom"}, status_code=500)

    async def redirect(self, _r: Request) -> RedirectResponse:
        return RedirectResponse("http://169.254.169.254/latest/meta-data", status_code=307)

    async def __call__(self, scope: Any, receive: Any, send: Any) -> None:
        await self.app(scope, receive, send)


@pytest.fixture
def setup(tmp_path: Path) -> Iterator[tuple[TestClient, Api, FakeNodeRed, str]]:
    fake = FakeNodeRed()
    server = LiveServer(fake)
    try:
        with TestClient(create_app(account_settings(tmp_path, sample_devices=False))) as c:
            yield c, owner_api(c), fake, f"http://127.0.0.1:{server.port}"
    finally:
        server.close()


def configure(owner: Api, url: str) -> None:
    flows = [
        {"id": "movie", "name": "Movie mode", "path": "/se7enx/movie"},
        {"id": "fails", "name": "Broken", "path": "/se7enx/fails"},
        {"id": "redir", "name": "Redirect", "path": "/se7enx/redirect"},
    ]
    r = owner.put("/integrations/nodered", {"url": url, "auth": "bearer", "secret": SECRET, "flows": flows})
    assert r.status_code == 200, r.text
    assert SECRET not in r.text and r.json()["config"]["secretStored"] is True


def test_outbound_flows_only_to_configured_paths(setup: Any) -> None:
    c, owner, fake, url = setup
    configure(owner, url)
    assert owner.post("/integrations/nodered/test").json()["ok"] is True
    r = owner.post("/integrations/nodered/flows/movie/trigger", {"payload": {"scene": "movie"}})
    assert r.status_code == 200 and r.json()["ok"], r.text
    assert fake.calls[-1]["auth"] == f"Bearer {SECRET}"
    assert fake.calls[-1]["body"]["payload"] == {"scene": "movie"} and fake.calls[-1]["body"]["source"] == "se7enx"
    # a failing flow is reported as failed, and not retried
    before = len(fake.calls)
    r = owner.post("/integrations/nodered/flows/fails/trigger", {})
    assert r.status_code == 502 and r.json()["error"]["code"] == "NODERED_FLOW_FAILED"
    # redirects are never followed (they could point anywhere, e.g. a metadata service)
    r = owner.post("/integrations/nodered/flows/redir/trigger", {})
    assert r.status_code == 502
    assert len(fake.calls) == before
    assert owner.post("/integrations/nodered/flows/nope/trigger", {}).status_code == 404
    # full URLs or traversal are not valid flow paths
    for bad in ("http://evil/x", "//evil/x", "/a/../../etc", "se7enx/movie"):
        body = {"url": url, "flows": [{"id": "x", "name": "x", "path": bad}]}
        assert owner.put("/integrations/nodered", body).status_code == 422, bad
    hist = owner.get("/integrations/nodered/history").json()["entries"]
    assert [h["ok"] for h in hist[:3]] == [False, False, True]
    # who may trigger: automation.run (a regular user may not by default)
    user = user_api(c, owner, "user")
    assert user.post("/integrations/nodered/flows/movie/trigger", {}).status_code == 403
    assert SECRET not in json.dumps(owner.get("/config/export").json())


def test_inbound_webhooks_need_their_token_and_never_command_devices(setup: Any) -> None:
    c, owner, _fake, url = setup
    configure(owner, url)
    r = owner.post("/integrations/nodered/hooks", {"id": "doorbell", "name": "Doorbell pressed"})
    assert r.status_code == 201
    token, path = r.json()["token"], r.json()["path"]
    assert token not in owner.get("/integrations/nodered").text  # shown once, only the hash is stored
    data_dir = Path(c.app.state.settings.data_dir) if hasattr(c.app.state, "settings") else None
    if data_dir and (data_dir / "config.json").exists():
        assert token not in (data_dir / "config.json").read_text()

    def hook(auth: str | None, body: bytes = b'{"button":"front"}') -> httpx2.Response:
        headers = {"Content-Type": "application/json", **({"Authorization": auth} if auth else {})}
        return c.post(path, content=body, headers=headers)

    assert hook(None).status_code == 401
    assert hook("Bearer wrong").status_code == 401
    assert (
        c.post("/api/v1/hooks/nodered/unknown", content=b"{}", headers={"Authorization": f"Bearer {token}"}).status_code
        == 401
    )
    assert hook(f"Bearer {token}", b"x" * (17 * 1024)).status_code == 413
    assert hook(f"Bearer {token}", b"not json").status_code == 422
    r = hook(f"Bearer {token}", json.dumps({"button": "front", "password": "p4ss"}).encode())
    assert r.status_code == 202 and r.json() == {"received": True, "hook": "doorbell"}
    entry = owner.get("/integrations/nodered/history").json()["entries"][0]
    assert entry["direction"] == "in" and "p4ss" not in json.dumps(entry)
    # the webhook created an event only: no device command was issued
    audit = owner.get("/audit", params={"limit": 50}).json()
    assert not any(e["action"] == "device.command" for e in audit["entries"])
    assert owner.delete("/integrations/nodered/hooks/doorbell").status_code == 204
    assert hook(f"Bearer {token}").status_code == 401

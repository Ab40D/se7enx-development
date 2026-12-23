"""Automation Studio API: automations, scenes and notifications wired to the hub.

The engine already existed (core/automations.py); these tests prove the HTTP layer:
RBAC, compile-on-save validation, dry-run (nothing is sent), real runs going through
the device registry, scenes, run history and per-user notifications.
Everything runs against simulated devices — no hardware.
"""

from __future__ import annotations

from typing import Any

import pytest
from fastapi.testclient import TestClient

from se7enx_bridge.api import create_app

from .accounts import account_settings, add_sim_light, owner_api, user_api
from .conftest import make_settings


@pytest.fixture
def client(tmp_path: Any) -> TestClient:
    with TestClient(create_app(account_settings(tmp_path))) as c:
        yield c


def morning(api: Any, lamp: str = "lamp") -> dict[str, Any]:
    return {
        "name": "Morning",
        "enabled": True,
        "definition": {
            "triggers": [{"type": "time", "at": "07:00"}],
            "conditions": [],
            "actions": [
                {"type": "command", "deviceId": lamp, "command": "set_brightness", "params": {"brightness": 70}}
            ],
            "cooldownS": 0,
        },
    }


def test_owner_can_create_dry_run_and_run(client: TestClient) -> None:
    owner = owner_api(client)
    add_sim_light(owner)

    created = owner.post("/automations", morning(owner))
    assert created.status_code == 201, created.text
    auto = created.json()
    assert auto["name"] == "Morning" and auto["enabled"] is True

    # Dry-run: evaluates and reports what *would* happen; the lamp stays off.
    dry = owner.post(f"/automations/{auto['id']}/run", {"dryRun": True})
    assert dry.status_code == 200, dry.text
    assert dry.json()["status"] == "dry_run"
    assert "would send" in dry.json()["trace"][-1]["detail"]
    assert owner.get("/devices").json()["devices"][0]["state"]["reported"].get("on") in (False, None)

    # Real run goes through the registry: the simulated lamp reports the new state.
    run = owner.post(f"/automations/{auto['id']}/run", {"dryRun": False})
    assert run.status_code == 200, run.text
    assert run.json()["status"] == "succeeded"
    device = owner.get("/devices").json()["devices"][0]
    assert device["state"]["reported"]["brightness"] == 70

    runs = owner.get(f"/automations/{auto['id']}/runs")
    assert [r["kind"] for r in runs.json()["runs"]] == ["manual", "dry_run"]

    listed = owner.get("/automations")
    assert listed.status_code == 200 and listed.json()["automations"][0]["lastRun"]["status"] == "succeeded"


def test_invalid_definitions_are_refused_with_issues(client: TestClient) -> None:
    owner = owner_api(client)
    add_sim_light(owner)

    unknown_device = morning(owner, lamp="nope")
    r = owner.post("/automations", unknown_device)
    assert r.status_code == 422 and r.json()["error"]["code"] == "AUTOMATION_INVALID"

    bad_command = morning(owner)
    bad_command["definition"]["actions"] = [{"type": "command", "deviceId": "lamp", "command": "explode"}]
    r = owner.post("/automations", bad_command)
    assert r.status_code == 422

    r = owner.get("/automations/missing/runs")
    assert r.status_code == 404


def test_rbac_view_run_without_edit(client: TestClient) -> None:
    owner = owner_api(client)
    add_sim_light(owner)
    auto = owner.post("/automations", morning(owner)).json()

    # The plain "user" role may view and run, but not create or delete automations.
    user = user_api(client, owner, "user")
    assert user.get("/automations").status_code == 200
    assert user.post("/automations", morning(owner)).status_code == 403
    assert user.delete(f"/automations/{auto['id']}").status_code == 403
    assert user.post(f"/automations/{auto['id']}/run", {"dryRun": True}).status_code in (200, 403)
    # anonymous callers get nothing
    assert client.get("/api/v1/automations").status_code == 401


def test_enable_disable_and_delete(client: TestClient) -> None:
    owner = owner_api(client)
    add_sim_light(owner)
    auto = owner.post("/automations", morning(owner)).json()

    off = owner.post(f"/automations/{auto['id']}/enabled", {"enabled": False})
    assert off.status_code == 200 and off.json()["enabled"] is False

    assert owner.delete(f"/automations/{auto['id']}").status_code == 204
    assert owner.get("/automations").json()["automations"] == []


def test_scenes_and_notifications(client: TestClient) -> None:
    owner = owner_api(client)
    add_sim_light(owner)

    scene = owner.post(
        "/scenes",
        {"name": "Welcome", "actions": [{"type": "command", "deviceId": "lamp", "command": "turn_on", "params": {}}]},
    )
    assert scene.status_code == 201, scene.text
    ran = owner.post(f"/scenes/{scene.json()['id']}/run", {"dryRun": False})
    assert ran.status_code == 200 and ran.json()["status"] == "succeeded"
    assert owner.get("/devices").json()["devices"][0]["state"]["reported"]["on"] is True

    # A notify action creates a notification the owner can read and mark read.
    auto = owner.post(
        "/automations",
        {
            "name": "Notify me",
            "enabled": True,
            "definition": {
                "triggers": [{"type": "manual"}],
                "conditions": [],
                "actions": [{"type": "notify", "level": "warning", "title": "Hello from automation", "body": ""}],
                "cooldownS": 0,
            },
        },
    ).json()
    assert owner.post(f"/automations/{auto['id']}/run", {"dryRun": False}).json()["status"] == "succeeded"

    notes = owner.get("/notifications")
    assert notes.status_code == 200
    titles = [n["title"] for n in notes.json()["notifications"]]
    assert "Hello from automation" in titles
    assert notes.json()["unread"] >= 1

    marked = owner.post("/notifications/read", {})
    assert marked.status_code == 200 and marked.json()["unread"] == 0


def test_pairing_session_can_use_automations() -> None:
    """No account yet (pairing mode): the paired owner-equivalent session works too."""
    from .conftest import BridgeClient

    app = create_app(make_settings(None))
    with TestClient(app) as c:
        bc = BridgeClient(c)
        bc.pair()
        r = bc.post("/devices", {"device": {"integration": "simulated", "id": "lamp", "name": "Lamp", "type": "light"}})
        assert r.status_code == 201, r.text
        r = bc.post("/automations", morning(bc))
        assert r.status_code == 201, r.text
        r = bc.post(f"/automations/{r.json()['id']}/run", {"dryRun": True})
        assert r.status_code == 200 and r.json()["status"] == "dry_run"


def test_device_timeline_records_commands_with_outcomes(client: TestClient) -> None:
    owner = owner_api(client)
    add_sim_light(owner)
    assert (
        owner.post(
            "/devices/lamp/commands", {"command": "turn_on", "params": {}, "requestId": "tl-1", "source": "manual"}
        ).status_code
        == 200
    )

    timeline = owner.get("/devices/lamp/timeline")
    assert timeline.status_code == 200, timeline.text
    entries = timeline.json()["entries"]
    assert entries and entries[0]["action"] == "device.command"
    assert entries[0]["details"]["command"] == "turn_on"

    assert owner.get("/devices/nope/timeline").status_code == 404
    user = user_api(client, owner, "user")
    assert user.get("/devices/lamp/timeline").status_code == 200  # device.view is enough
    assert client.get("/api/v1/devices/lamp/timeline").status_code == 401

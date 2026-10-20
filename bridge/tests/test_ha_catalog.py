"""Home Assistant catalog: every domain, registries, live changes, validated commands.

Runs the hub against tools/fake_homeassistant.py (a FAKE HA served by a real uvicorn instance, so
the WebSocket protocol goes over a real socket). This proves the hub's behaviour against HA's
documented message shapes; it is not a validation against a real Home Assistant installation.
"""

from __future__ import annotations

import http.client
import json
import time
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import httpx2
import pytest
from fake_homeassistant import FakeHomeAssistant, default_entities, rich_entities
from fastapi.testclient import TestClient

from se7enx_bridge.api import create_app

from .accounts import Api, account_settings, owner_api, user_api
from .conftest import LiveServer, wait_for

TOKEN = "fake-ha-long-lived-token-catalog-0123"


@pytest.fixture
def fake_ha() -> Iterator[tuple[FakeHomeAssistant, str]]:
    ha = FakeHomeAssistant(token=TOKEN, entities=rich_entities())
    server = LiveServer(ha)
    try:
        yield ha, f"http://127.0.0.1:{server.port}"
    finally:
        server.close()


def ctl(url: str, path: str, body: dict[str, Any] | None = None) -> Any:
    if body is None:
        return httpx2.get(f"{url}/_fake/{path}").json()
    return httpx2.post(f"{url}/_fake/{path}", json=body).json()


def connect(owner: Api, url: str) -> None:
    r = owner.put("/integrations/homeassistant", {"url": url, "token": TOKEN, "verifyTls": True})
    assert r.status_code == 200, r.text
    assert wait_for(lambda: owner.get("/integrations/homeassistant").json()["status"]["state"] == "connected")
    assert wait_for(lambda: owner.get("/integrations/homeassistant/catalog").json()["registries"].get("floor") == "ok")


def catalog(api: Api, **params: Any) -> dict[str, Any]:
    r = api.get("/integrations/homeassistant/catalog", params=params)
    assert r.status_code == 200, r.text
    return r.json()


def by_id(cat: dict[str, Any]) -> dict[str, dict[str, Any]]:
    return {e["entityId"]: e for e in cat["entities"]}


def entity(api: Api, entity_id: str) -> dict[str, Any] | None:
    r = api.get(f"/integrations/homeassistant/catalog/{entity_id}")
    assert r.status_code in (200, 404), r.text
    return r.json() if r.status_code == 200 else None


@pytest.fixture
def hub(tmp_path: Path) -> Iterator[tuple[TestClient, Api]]:
    settings = account_settings(tmp_path, device_min_interval_ms=0, sample_devices=False)
    with TestClient(create_app(settings)) as c:
        yield c, owner_api(c)


def adopt(owner: Api, *entity_ids: str) -> dict[str, Any]:
    r = owner.post("/integrations/homeassistant/adopt", {"entityIds": list(entity_ids)})
    assert r.status_code == 200, r.text
    return r.json()


def enable(owner: Api, device_id: str) -> None:
    r = owner.patch(f"/devices/{device_id}", {"controlEnabled": True, "acknowledgeRealControl": True})
    assert r.status_code == 200, r.text


def command(api: Api, device_id: str, name: str, params: dict[str, Any] | None = None, **extra: Any) -> Any:
    body = {"command": name, "params": params or {}, "requestId": f"t-{time.monotonic_ns()}", **extra}
    return api.post(f"/devices/{device_id}/commands", body)


# ---------------------------------------------------------------------------------- discovery


def test_every_domain_is_discovered_with_rooms_floors_and_capabilities(hub: Any, fake_ha: Any) -> None:
    _c, owner = hub
    ha, url = fake_ha
    connect(owner, url)
    cat = catalog(owner)
    e = by_id(cat)
    # nothing filtered: every state entity plus the disabled registry-only one
    assert cat["total"] == len(ha.entities) + 1 == len(cat["entities"])
    assert {x["domain"] for x in cat["entities"]} >= {
        "light", "switch", "cover", "fan", "climate", "sensor", "binary_sensor", "button", "lock",
        "media_player", "scene", "script", "number", "select", "vacuum", "valve", "alarm_control_panel",
        "weather", "person",
    }  # fmt: skip
    assert cat["registries"] == {"entity": "ok", "device": "ok", "area": "ok", "floor": "ok"}

    # switches are first-class: the original bug (only a light showed) cannot recur
    assert e["switch.fan"]["commands"] == ["turn_on", "turn_off", "toggle"]
    assert e["switch.kitchen_outlet"]["type"] == "outlet"
    # rooms and floors: device area (kitchen) and entity override (bedroom, first floor)
    assert e["switch.fan"]["area"] == {"id": "kitchen", "name": "FAKE Kitchen"}
    assert e["switch.fan"]["floor"]["name"] == "FAKE Ground floor"
    assert e["switch.fan"]["device"]["model"] == "S3SW-002P16EU" and e["switch.fan"]["integration"] == "shelly"
    assert e["light.studio"]["area"]["id"] == "bedroom" and e["light.studio"]["floor"]["level"] == 1
    assert [f["id"] for f in cat["floors"]] == ["ground", "first"]

    # capability-driven: a relay is never a dimmer; colour temperature range from the entity
    assert "set_brightness" not in e["switch.fan"]["commands"]
    assert e["light.porch"]["commands"] == ["turn_on", "turn_off", "toggle"]
    assert e["light.studio"]["constraints"]["colorTemp"] == {"min": 2200, "max": 6500, "unit": "K"}
    assert {"set_color_temp", "set_color", "set_brightness"} <= set(e["light.studio"]["commands"])
    assert e["light.studio"]["reported"]["colorTempK"] == 3000
    climate = e["climate.living"]
    assert climate["constraints"]["targetTemperature"] == {"min": 7, "max": 30, "step": 0.5, "unit": "°C"}
    assert climate["constraints"]["hvacModes"] == ["off", "heat", "cool", "auto"]
    assert climate["reported"]["targetTemperature"] == 21 and climate["unit"] == "°C"
    assert e["fan.ceiling"]["constraints"]["fanSpeed"]["step"] == 33.33
    assert set(e["media_player.living_tv"]["commands"]) >= {"media_play", "media_pause", "set_volume", "select_source"}
    assert "media_next" not in e["media_player.living_tv"]["commands"]  # feature bit not set
    assert e["cover.garage_door"]["commands"] == ["open", "close"]
    assert e["cover.garage_door"]["sensitiveCommands"] == ["close", "open"]
    assert e["cover.garage"]["sensitiveCommands"] == []  # no garage device class
    assert e["valve.water_main"]["sensitiveCommands"] == ["close", "open"]
    assert e["alarm_control_panel.home"]["constraints"]["armModes"] == ["home", "away"]
    assert e["vacuum.robo"]["commands"] == ["start", "pause", "stop", "return_home"]
    assert e["select.boiler_mode"]["constraints"]["options"] == ["eco", "normal", "boost"]
    assert e["number.boiler_target"]["constraints"]["number"]["max"] == 70

    # unknown domains are kept (read-only), never dropped
    assert e["weather.home"]["type"] == "generic" and e["weather.home"]["known"] is False
    assert e["weather.home"]["commands"] == [] and e["weather.home"]["reported"] == {"value": "sunny"}
    # disabled entities are listed as disabled
    assert e["sensor.disabled_signal"]["availability"] == "disabled" and e["sensor.disabled_signal"]["state"] is None
    # privacy: location and tokens never leave the hub
    person = json.dumps(e["person.amina"])
    assert "latitude" not in person and "SECRET-PICTURE-TOKEN" not in person and "entity_picture" not in person

    # server-side filters
    assert {x["entityId"] for x in catalog(owner, domain="switch")["entities"]} == {
        "switch.fan",
        "switch.kitchen_outlet",
    }
    assert {x["entityId"] for x in catalog(owner, area="bedroom")["entities"]} == {"light.studio", "fan.ceiling"}
    assert catalog(owner, availability="disabled")["matching"] == 1
    assert catalog(owner, q="boiler")["matching"] == 2
    assert catalog(owner)["countsByDomain"]["switch"] == 2


def test_switches_are_never_cut_off_by_many_sensors(tmp_path: Path) -> None:
    """Regression: the old picker sorted lights first and kept 200 rows, losing switch.* after sensor.*."""
    entities = default_entities()
    for n in range(450):
        entities[f"sensor.power_{n:03d}"] = {"state": str(n), "attributes": {"unit_of_measurement": "W"}}
    for n in range(3):
        entities[f"switch.relay_{n}"] = {"state": "off", "attributes": {"friendly_name": f"Relay {n}"}}
    ha = FakeHomeAssistant(token=TOKEN, entities=entities)
    server = LiveServer(ha)
    try:
        settings = account_settings(tmp_path, device_min_interval_ms=0, sample_devices=False)
        with TestClient(create_app(settings)) as c:
            owner = owner_api(c)
            connect(owner, f"http://127.0.0.1:{server.port}")
            cat = catalog(owner)
            assert cat["total"] == len(entities) + 1 and not cat["truncated"]
            switches = {x["entityId"] for x in cat["entities"] if x["domain"] == "switch"}
            assert switches == {"switch.fan", "switch.relay_0", "switch.relay_1", "switch.relay_2"}
            legacy = owner.get("/integrations/homeassistant/entities").json()["entities"]
            assert {x["entityId"] for x in legacy if x["domain"] == "switch"} == switches
    finally:
        server.close()


# ---------------------------------------------------------------------------------- control


def test_adopt_and_control_with_validation_and_honest_outcomes(hub: Any, fake_ha: Any) -> None:
    _c, owner = hub
    _ha, url = fake_ha
    connect(owner, url)
    res = adopt(owner, "switch.fan", "climate.living", "scene.movie", "weather.home", "select.boiler_mode",
                "number.boiler_target", "fan.ceiling", "light.studio", "media_player.living_tv")  # fmt: skip
    ids = {d["config"]["entityId"]: d for d in res["added"]}
    assert ids["switch.fan"]["id"] == "switch-fan" and ids["switch.fan"]["type"] == "switch"
    assert ids["weather.home"]["type"] == "generic" and ids["weather.home"]["commands"] == []
    assert ids["switch.fan"]["controlEnabled"] is False  # real devices start read-only
    assert ids["switch.fan"]["config"]["registryId"]
    assert ids["switch.fan"]["meta"]["area"]["name"] == "FAKE Kitchen"
    assert ids["climate.living"]["constraints"]["targetTemperature"]["max"] == 30
    assert adopt(owner, "switch.fan")["skipped"] == [{"entityId": "switch.fan", "error": "ALREADY_ADDED"}]
    assert by_id(catalog(owner))["switch.fan"]["adopted"] == ["switch-fan"]

    r = command(owner, "switch-fan", "turn_on")
    assert r.status_code == 403 and r.json()["error"]["code"] == "CONTROL_NOT_ENABLED"
    for d in ("switch-fan", "climate-living", "scene-movie", "select-boiler-mode", "number-boiler-target",
              "fan-ceiling", "light-studio", "media-player-living-tv", "weather-home"):  # fmt: skip
        enable(owner, d)

    r = command(owner, "switch-fan", "turn_on")
    assert r.status_code == 200 and r.json()["outcome"] == "confirmed"
    assert r.json()["device"]["state"]["reported"] == {"on": True}

    # out-of-range and unknown options are refused by the hub before anything is sent
    calls_before = len(ctl(url, "info")["calls"])
    for dev, name, params in (
        ("climate-living", "set_temperature", {"temperature": 35}),
        ("climate-living", "set_hvac_mode", {"mode": "dry"}),
        ("select-boiler-mode", "select_option", {"option": "turbo"}),
        ("number-boiler-target", "set_value", {"value": 80}),
        ("light-studio", "set_color_temp", {"kelvin": 9000}),
    ):
        r = command(owner, dev, name, params)
        assert r.status_code == 422 and r.json()["error"]["code"] == "COMMAND_OUT_OF_RANGE", (name, r.text)
    assert len(ctl(url, "info")["calls"]) == calls_before

    # unsupported operations: 400, never sent
    for dev, name, params in (
        ("switch-fan", "set_brightness", {"brightness": 50}),
        ("weather-home", "turn_on", {}),
        ("scene-movie", "turn_off", {}),
    ):
        r = command(owner, dev, name, params)
        assert r.status_code == 400 and r.json()["error"]["code"] == "UNSUPPORTED_COMMAND", (name, r.text)
    assert len(ctl(url, "info")["calls"]) == calls_before

    confirmed = [
        ("climate-living", "set_temperature", {"temperature": 22.5}, {"targetTemperature": 22.5}),
        ("climate-living", "set_hvac_mode", {"mode": "cool"}, {"hvacMode": "cool"}),
        ("select-boiler-mode", "select_option", {"option": "boost"}, {"option": "boost"}),
        ("number-boiler-target", "set_value", {"value": 60}, {"value": 60.0}),
        ("fan-ceiling", "set_fan_speed", {"percentage": 66}, {"percentage": 67}),  # rounded to the fan's steps
        ("light-studio", "set_color_temp", {"kelvin": 4000}, {"colorTempK": 4000}),
        ("media-player-living-tv", "set_volume", {"volume": 35}, {"volume": 35}),
        ("media-player-living-tv", "select_source", {"source": "TV"}, {"source": "TV"}),
    ]
    for dev, name, params, want in confirmed:
        r = command(owner, dev, name, params)
        assert r.status_code == 200 and r.json()["outcome"] == "confirmed", (name, r.text)
        reported = r.json()["device"]["state"]["reported"]
        assert all(reported.get(k) == v for k, v in want.items()), (name, reported)
    calls = ctl(url, "info")["calls"]
    assert ["climate", "set_temperature", {"temperature": 22.5}, {"entity_id": "climate.living"}] in calls
    assert ["media_player", "volume_set", {"volume_level": 0.35}, {"entity_id": "media_player.living_tv"}] in calls

    # stateless entities: confirmed when HA reports a new "last activated" timestamp
    r = command(owner, "scene-movie", "activate")
    assert r.status_code == 200 and r.json()["outcome"] == "confirmed"
    first = r.json()["device"]["state"]["reported"]["lastActivated"]
    r = command(owner, "scene-movie", "activate")
    assert r.json()["outcome"] == "confirmed" and r.json()["device"]["state"]["reported"]["lastActivated"] != first

    # no feedback from HA: accepted, never "confirmed"
    ctl(url, "options", {"emit_feedback": False})
    r = command(owner, "switch-fan", "turn_off")
    assert r.status_code == 200 and r.json()["outcome"] == "accepted" and r.json()["device"]["state"]["pending"]
    ctl(url, "options", {"emit_feedback": True, "fail_services": True})
    r = command(owner, "climate-living", "set_temperature", {"temperature": 20})
    assert r.status_code == 502 and r.json()["error"]["code"] == "HA_SERVICE_FAILED"


def test_security_sensitive_commands(hub: Any, fake_ha: Any) -> None:
    c, owner = hub
    _ha, url = fake_ha
    connect(owner, url)
    adopt(owner, "lock.front_door", "cover.garage_door", "alarm_control_panel.home", "cover.garage")
    for d in ("lock-front-door", "cover-garage-door", "alarm-control-panel-home", "cover-garage"):
        enable(owner, d)
    dev = owner.get("/devices/lock-front-door").json()
    assert dev["sensitiveCommands"] == ["unlock"]

    r = command(owner, "lock-front-door", "lock")  # locking is not sensitive
    assert r.status_code == 200
    r = command(owner, "lock-front-door", "unlock")
    assert r.status_code == 428 and r.json()["error"]["code"] == "CONFIRMATION_REQUIRED"
    for source in ("voice", "gesture", "assistant"):
        r = command(owner, "lock-front-door", "unlock", source=source, confirmed=True)
        assert r.status_code == 403 and r.json()["error"]["code"] == "SENSITIVE_SOURCE_REFUSED", source
    r = command(owner, "lock-front-door", "unlock", confirmed=True)
    assert r.status_code == 200 and r.json()["outcome"] == "confirmed"
    assert r.json()["device"]["state"]["reported"] == {"lockState": "unlocked"}

    assert command(owner, "cover-garage-door", "open").status_code == 428
    r = command(owner, "cover-garage-door", "open", confirmed=True)
    assert r.json()["outcome"] == "confirmed" and r.json()["device"]["state"]["reported"]["coverState"] == "open"
    assert command(owner, "cover-garage", "open").status_code == 200  # a plain cover needs no confirmation

    # alarm: code forwarded to HA, never stored in the ledger
    r = command(owner, "alarm-control-panel-home", "alarm_arm", {"mode": "away", "pin": "XK47"}, confirmed=True)
    assert r.status_code == 200 and r.json()["outcome"] == "confirmed", r.text
    assert r.json()["device"]["state"]["reported"] == {"alarmState": "armed_away"}
    r = command(owner, "alarm-control-panel-home", "alarm_arm", {"mode": "night", "pin": "XK47"}, confirmed=True)
    assert r.status_code == 422  # night is not offered by this panel
    r = command(owner, "alarm-control-panel-home", "alarm_disarm", {"pin": "QQ99"}, confirmed=True)
    assert r.status_code == 502  # HA refused the wrong code; nothing is reported as done
    audit = owner.get("/audit", params={"limit": 200}).json()
    text = json.dumps(audit)
    assert "XK47" not in text and "QQ99" not in text and "pinProvided" in text

    # a technician may control devices but not security-sensitive ones (default matrix)
    tech = user_api(c, owner, "technician")
    r = command(tech, "lock-front-door", "unlock", confirmed=True)
    assert r.status_code == 403 and r.json()["error"]["code"] == "SENSITIVE_PERMISSION_REQUIRED"
    assert command(tech, "lock-front-door", "lock").status_code == 200


def test_catalog_needs_integration_view(hub: Any, fake_ha: Any) -> None:
    c, owner = hub
    _ha, url = fake_ha
    connect(owner, url)
    user = user_api(c, owner, "user")
    assert user.get("/integrations/homeassistant/catalog").status_code == 403
    assert user.get("/integrations/homeassistant/diagnostics").status_code == 403
    assert user.post("/integrations/homeassistant/adopt", {"entityIds": ["switch.fan"]}).status_code == 403
    tech = user_api(c, owner, "technician")
    assert tech.get("/integrations/homeassistant/catalog").status_code == 200
    assert tech.post("/integrations/homeassistant/adopt", {"entityIds": ["switch.fan"]}).status_code == 403


# ---------------------------------------------------------------------------------- live sync


def test_live_changes_new_removed_renamed_disabled_unavailable(hub: Any, fake_ha: Any) -> None:
    _c, owner = hub
    _ha, url = fake_ha
    connect(owner, url)
    adopt(owner, "switch.fan", "light.kitchen", "light.porch")

    # value changes of non-adopted entities update the catalog
    ctl(url, "state", {"entity_id": "sensor.hall_temperature", "state": "23.1"})
    assert wait_for(lambda: entity(owner, "sensor.hall_temperature")["reported"]["value"] == 23.1)

    # a new entity appears
    ctl(
        url,
        "add",
        {"entity_id": "switch.new_relay", "state": "off", "attributes": {"friendly_name": "New"}, "area_id": "kitchen"},
    )
    assert wait_for(lambda: entity(owner, "switch.new_relay") is not None)
    assert wait_for(lambda: entity(owner, "switch.new_relay")["area"] == {"id": "kitchen", "name": "FAKE Kitchen"})

    # removed: the device stays (configuration is not lost) but reports the entity as missing
    ctl(url, "remove", {"entity_id": "switch.fan"})
    assert wait_for(
        lambda: owner.get("/devices/switch-fan").json()["connection"]["lastError"]["code"] == "HA_ENTITY_NOT_FOUND"
    )
    assert wait_for(lambda: entity(owner, "switch.fan") is None)
    assert owner.get("/integrations/homeassistant/diagnostics").json()["addedMissing"] == ["switch.fan"]

    # renamed in HA: the device follows the new entity_id and keeps working
    ctl(url, "rename", {"old": "light.kitchen", "new": "light.kitchen_main"})
    assert wait_for(lambda: owner.get("/devices/light-kitchen").json()["config"]["entityId"] == "light.kitchen_main")
    assert wait_for(lambda: owner.get("/devices/light-kitchen").json()["connection"]["status"] == "online")
    assert entity(owner, "light.kitchen") is None

    # disabled in HA
    ctl(url, "disable", {"entity_id": "light.porch"})
    assert wait_for(
        lambda: owner.get("/devices/light-porch").json()["connection"]["lastError"]["code"] == "HA_ENTITY_DISABLED"
    )
    assert wait_for(lambda: entity(owner, "light.porch")["availability"] == "disabled")

    # unavailable
    ctl(url, "state", {"entity_id": "switch.new_relay", "state": "unavailable"})
    assert wait_for(lambda: entity(owner, "switch.new_relay")["availability"] == "unavailable")
    assert entity(owner, "switch.new_relay")["reported"] == {}

    # area renamed in HA
    ctl(url, "area", {"area_id": "kitchen", "name": "FAKE Cuisine"})
    assert wait_for(lambda: entity(owner, "switch.new_relay")["area"]["name"] == "FAKE Cuisine")
    assert ctl(url, "info")["subscriptions"] == sorted(
        [
            "area_registry_updated",
            "device_registry_updated",
            "entity_registry_updated",
            "floor_registry_updated",
            "state_changed",
        ]
    )


def test_restricted_token_and_reconnect(hub: Any, fake_ha: Any) -> None:
    _c, owner = hub
    _ha, url = fake_ha
    connect(owner, url)
    adopt(owner, "switch.fan")
    ctl(url, "options", {"registry_denied": ["entity", "device", "area"], "floor_registry": False})
    ctl(url, "drop", {})
    assert wait_for(
        lambda: owner.get("/integrations/homeassistant/diagnostics").json()["registries"]["floor"] == "unknown_command",
        timeout=12,
    )
    diag = owner.get("/integrations/homeassistant/diagnostics").json()
    assert diag["state"] == "connected"
    assert diag["registries"] == {
        "entity": "unauthorized",
        "device": "unauthorized",
        "area": "unauthorized",
        "floor": "unknown_command",
    }
    codes = {i["code"] for i in diag["issues"]}
    assert {"HA_REGISTRY_ENTITY", "HA_REGISTRY_DEVICE", "HA_REGISTRY_AREA", "HA_REGISTRY_FLOOR"} <= codes
    assert any("may not read" in i["message"] for i in diag["issues"])
    cat = catalog(owner)
    assert by_id(cat)["switch.fan"]["area"] is None  # no rooms without the registries, but entities stay
    assert "sensor.disabled_signal" not in by_id(cat)  # only the registry knows disabled entities
    assert wait_for(lambda: owner.get("/devices/switch-fan").json()["connection"]["status"] == "online")
    r = owner.post("/integrations/homeassistant/sync")
    assert r.status_code == 200 and r.json()["registries"]["entity"] == "unauthorized"


def test_catalog_changes_stream_live_over_sse(tmp_path: Path, fake_ha: Any) -> None:
    _ha, url = fake_ha
    settings = account_settings(tmp_path, device_min_interval_ms=0, sample_devices=False, allowed_hosts=("127.0.0.1",))
    live = LiveServer(create_app(settings))
    try:
        c = httpx2.Client(base_url=f"http://127.0.0.1:{live.port}", headers={"Origin": f"http://127.0.0.1:{live.port}"})
        from .accounts import OWNER_PW, PAIRING_CODE

        r = c.post("/api/v1/auth/setup", json={"setupCode": PAIRING_CODE, "username": "amina", "displayName": "A",
                                                "password": OWNER_PW, "transport": "bearer"})  # fmt: skip
        assert r.status_code == 201, r.text
        token = r.json()["token"]
        h = {"Authorization": f"Bearer {token}"}
        assert (
            c.put(
                "/api/v1/integrations/homeassistant", json={"url": url, "token": TOKEN, "verifyTls": True}, headers=h
            ).status_code
            == 200
        )
        assert wait_for(
            lambda: c.get("/api/v1/integrations/homeassistant", headers=h).json()["status"]["state"] == "connected"
        )

        conn = http.client.HTTPConnection("127.0.0.1", live.port, timeout=10)
        conn.request(
            "GET",
            "/api/v1/events",
            headers={**h, "Accept": "text/event-stream", "Origin": f"http://127.0.0.1:{live.port}"},
        )
        resp = conn.getresponse()
        assert resp.status == 200
        seen: list[dict[str, Any]] = []
        current = None
        triggered = False
        for _ in range(400):
            line = resp.fp.readline().decode().rstrip("\r\n")
            if line.startswith("event: "):
                current = line[7:]
            elif line.startswith("data: ") and current:
                data = json.loads(line[6:])
                if current == "hello" and not triggered:
                    triggered = True
                    ctl(url, "state", {"entity_id": "sensor.hall_temperature", "state": "19.5"})
                if current == "catalog.changed":
                    seen.append(data)
                    if any(x["entityId"] == "sensor.hall_temperature" for x in data["changed"]):
                        break
                    if data["resync"]:  # a reload hint (e.g. right after connecting) folds changes in
                        ctl(url, "state", {"entity_id": "sensor.hall_temperature", "state": "19.5"})
        conn.close()
        assert seen and seen[-1]["integration"] == "homeassistant"
        changed = next(x for x in seen[-1]["changed"] if x["entityId"] == "sensor.hall_temperature")
        assert changed["reported"]["value"] == 19.5
    finally:
        live.close()


def test_favorites_are_per_user_preferences(hub: Any) -> None:
    _c, owner = hub
    r = owner.patch("/auth/me", {"preferences": {"language": "fr", "favorites": ["ha:switch.fan", "dev:lamp-1"]}})
    assert r.status_code == 200, r.text
    assert owner.get("/auth/me").json()["preferences"]["favorites"] == ["ha:switch.fan", "dev:lamp-1"]
    for bad in (["switch.fan"], ["ha:"], ["ha:x y"], [f"ha:{'a' * 300}"]):
        assert owner.patch("/auth/me", {"preferences": {"favorites": bad}}).status_code == 422, bad

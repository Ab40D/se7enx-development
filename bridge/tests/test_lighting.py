"""Advanced lighting: light kinds from real capabilities, colour/CT/effects/white, honest confirmation.

* Home Assistant: pure normalisation + the FAKE HA server (real WebSocket protocol, not a real HA).
* MQTT: JSON (Zigbee2MQTT-style) colour lights against a REAL Mosquitto broker with a scripted peer.
* Simulated: the explicitly labelled demo RGB+CCT light.
"""

from __future__ import annotations

import json
import time
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from se7enx_bridge.api import create_app
from se7enx_bridge.devices.adapters.mqtt import constraints_for, parse_discovery, parse_state, publishes_for, xy_to_rgb
from se7enx_bridge.devices.ha_entities import describe, expected, light_kind, service_for, validate_constraints
from se7enx_bridge.devices.model import DeviceCommand, DeviceError, MqttDevice, RgbNear, state_matches

from .accounts import account_settings, owner_api
from .conftest import wait_for
from .test_ha_catalog import adopt, command, connect, ctl, enable, fake_ha, hub  # noqa: F401  (fixtures)
from .test_mqtt import Peer, broker, needs_broker  # noqa: F401  (fixtures)
from .test_mqtt import connect as mqtt_connect


def st(state: str, **attrs: Any) -> dict[str, Any]:
    return {"state": state, "attributes": attrs}


def cmd(name: str, **params: Any) -> DeviceCommand:
    return DeviceCommand(command=name, params=params, request_id="t")  # type: ignore[arg-type]


# ------------------------------------------------------------------------------------- HA (pure)


@pytest.mark.parametrize(
    ("modes", "dimmable", "kind"),
    [
        (["onoff"], False, "onoff"),
        (["brightness"], True, "dimmable"),
        (["color_temp"], True, "ct"),
        (["hs"], True, "rgb"),
        (["xy"], True, "rgb"),
        (["rgbw"], True, "rgbw"),
        (["rgbw", "white"], True, "rgbw"),
        (["color_temp", "hs"], True, "rgbcct"),
        (["rgbww"], True, "rgbcct"),
        (["color_temp", "xy", "white"], True, "rgbcct"),
    ],
)
def test_light_kind_comes_from_supported_color_modes(modes: list[str], dimmable: bool, kind: str) -> None:
    assert light_kind(modes, dimmable) == kind


def test_ha_light_never_assumes_rgb_and_exposes_only_supported_features() -> None:
    # a relay-like light: on/off only, no brightness, no colour, no effects even if a list is present
    relay = describe("light.r", st("on", supported_color_modes=["onoff"], effect_list=["Rainbow"]))
    assert relay.commands == ["turn_on", "turn_off", "toggle"]
    assert relay.constraints["lightKind"] == "onoff" and "effects" not in relay.constraints

    # effects need BOTH the EFFECT feature bit and a list
    no_bit = describe("light.a", st("on", supported_color_modes=["hs"], effect_list=["Rainbow"]))
    assert "set_effect" not in no_bit.commands
    with_bit = describe(
        "light.b",
        st(
            "on",
            supported_color_modes=["rgbw", "white"],
            supported_features=4,
            effect_list=["off", "Rainbow"],
            effect="Rainbow",
            color_mode="rgbw",
            rgbw_color=[255, 0, 0, 40],
            brightness=255,
        ),
    )
    assert {"set_color", "set_effect", "set_white"} <= set(with_bit.commands)
    assert "set_color_temp" not in with_bit.commands  # RGBW without CT: no CT slider
    assert with_bit.constraints["effects"] == ["off", "Rainbow"]
    assert with_bit.constraints["lightKind"] == "rgbw"
    assert with_bit.reported["effect"] == "Rainbow" and with_bit.reported["rgbw"] == [255, 0, 0, 40]

    # an off light reports no current colour/effect (unknown, not stale)
    off = describe(
        "light.c", st("off", supported_color_modes=["hs"], supported_features=4, effect_list=["x"], effect="x")
    )
    assert "effect" not in off.reported and "rgb" not in off.reported


def test_ha_effect_and_white_services_validation_and_expectations() -> None:
    spec = describe(
        "light.b", st("on", supported_color_modes=["hs", "white"], supported_features=4, effect_list=["off", "Candle"])
    )
    assert service_for("light.b", cmd("set_effect", effect="Candle")) == ("light", "turn_on", {"effect": "Candle"})
    assert service_for("light.b", cmd("set_white")) == ("light", "turn_on", {"white": True})
    with pytest.raises(DeviceError) as err:
        validate_constraints("light.b", spec, cmd("set_effect", effect="Strobe"))
    assert err.value.code == "COMMAND_OUT_OF_RANGE"
    assert expected("light.b", spec, cmd("set_effect", effect="Candle"), spec.reported) == {"effect": "Candle"}
    assert expected("light.b", spec, cmd("set_white"), spec.reported) == {"colorMode": "white"}
    want = expected("light.b", spec, cmd("set_color", rgb=[0, 200, 255]), spec.reported)
    assert isinstance(want["rgb"], RgbNear)


def test_rgb_confirmation_tolerates_brightness_scaling_but_not_a_different_colour() -> None:
    want = {"rgb": RgbNear((0, 200, 255))}
    assert state_matches(want, {"rgb": [0, 100, 128]})  # same colour, half brightness folded in
    assert state_matches(want, {"rgb": [10, 205, 255]})
    assert not state_matches(want, {"rgb": [255, 0, 0]})
    assert not state_matches(want, {"rgb": None})
    assert not state_matches(want, {})


def test_ha_studio_light_end_to_end_effect_white_and_colour(hub: Any, fake_ha: Any) -> None:  # noqa: F811
    _c, owner = hub
    _ha, url = fake_ha
    connect(owner, url)
    dev = adopt(owner, "light.studio")["added"][0]
    assert dev["constraints"]["lightKind"] == "rgbcct"
    assert dev["constraints"]["effects"] == ["off", "Rainbow", "Candle"]
    assert {"set_color", "set_color_temp", "set_effect", "set_white"} <= set(dev["commands"])
    enable(owner, "light-studio")

    before = len(ctl(url, "info")["calls"])
    r = command(owner, "light-studio", "set_effect", {"effect": "Strobe"})
    assert r.status_code == 422 and r.json()["error"]["code"] == "COMMAND_OUT_OF_RANGE"
    assert len(ctl(url, "info")["calls"]) == before  # refused before anything is sent

    for name, params, key, value in (
        ("set_effect", {"effect": "Candle"}, "effect", "Candle"),
        ("set_white", {}, "colorMode", "white"),
        ("set_color", {"rgb": [0, 200, 255]}, "rgb", [0, 200, 255]),
    ):
        r = command(owner, "light-studio", name, params)
        assert r.status_code == 200 and r.json()["outcome"] == "confirmed", (name, r.text)
        assert r.json()["device"]["state"]["reported"][key] == value
    calls = ctl(url, "info")["calls"]
    assert ["light", "turn_on", {"effect": "Candle"}, {"entity_id": "light.studio"}] in calls
    assert ["light", "turn_on", {"white": True}, {"entity_id": "light.studio"}] in calls

    # HA accepts the call but never reports the change: "accepted", the colour is NOT claimed
    ctl(url, "options", {"emit_feedback": False})
    r = command(owner, "light-studio", "set_color", {"rgb": [255, 0, 0]})
    assert r.status_code == 200 and r.json()["outcome"] == "accepted"
    assert r.json()["device"]["state"]["reported"]["rgb"] == [0, 200, 255]


# ------------------------------------------------------------------------------------ MQTT (pure)


def z2m_light(**extra: Any) -> MqttDevice:
    return MqttDevice.model_validate(
        {
            "integration": "mqtt",
            "id": "strip",
            "name": "Strip",
            "type": "light",
            "commandTopic": "zigbee2mqtt/strip/set",
            "stateTopic": "zigbee2mqtt/strip",
            "jsonCommands": True,
            "stateJsonKey": "state",
            "brightnessJsonKey": "brightness",
            "brightnessScale": 254,
            **extra,
        }
    )


def test_xy_to_rgb_primaries() -> None:
    assert xy_to_rgb(0.64, 0.33) == [255, 0, 0]
    r, g, b = xy_to_rgb(0.3127, 0.3290) or [0, 0, 0]  # D65 white
    assert min(r, g, b) > 245
    assert xy_to_rgb(0.3, 0.0) is None and xy_to_rgb(0.8, 0.5) is None


def test_mqtt_colour_light_payloads_parsing_and_constraints() -> None:
    d = z2m_light(jsonColor=True, jsonColorTemp=True, minMireds=150, maxMireds=500, effects=["blink", "breathe"])
    assert constraints_for(d) == {
        "colorTemp": {"min": 2000, "max": 6667, "unit": "K"},
        "effects": ["blink", "breathe"],
        "lightKind": "rgbcct",
    }
    assert publishes_for(d, cmd("set_color", rgb=[0, 128, 255]), {}) == [
        ("zigbee2mqtt/strip/set", json.dumps({"state": "ON", "color": {"r": 0, "g": 128, "b": 255}}))
    ]
    assert json.loads(publishes_for(d, cmd("set_color_temp", kelvin=4000), {})[0][1]) == {
        "state": "ON",
        "color_temp": 250,
    }
    assert json.loads(publishes_for(d, cmd("set_effect", effect="blink"), {})[0][1]) == {"effect": "blink"}
    # state reported as xy (Zigbee) -> approximate rgb; mireds -> kelvin
    got = parse_state(d, "zigbee2mqtt/strip", json.dumps({"state": "ON", "color": {"x": 0.64, "y": 0.33}}).encode())
    assert got is not None and got["rgb"] == [255, 0, 0]
    got = parse_state(d, "zigbee2mqtt/strip", json.dumps({"color_temp": 250, "color_mode": "color_temp"}).encode())
    assert got is not None and got["colorTempK"] == 4000 and got["colorMode"] == "color_temp"
    # a plain JSON light without colour flags never reports or offers colour
    plain = z2m_light()
    assert constraints_for(plain)["lightKind"] == "dimmable"
    got = parse_state(
        plain, "zigbee2mqtt/strip", json.dumps({"state": "ON", "color": {"r": 1, "g": 2, "b": 3}}).encode()
    )
    assert got is not None and "rgb" not in got
    # colour on a non-JSON light is a configuration error, not silently ignored
    with pytest.raises(ValueError, match="JSON light"):
        MqttDevice.model_validate(
            {"integration": "mqtt", "id": "x", "name": "X", "type": "light", "commandTopic": "a/b", "jsonColor": True}
        )


def test_mqtt_kelvin_mode_lights_are_not_misread_as_mireds() -> None:
    # HA MQTT "color_temp_kelvin": true -> state and commands use kelvin; the range comes from min/max_kelvin
    payload = {
        "name": "K",
        "schema": "json",
        "stat_t": "k/state",
        "cmd_t": "k/set",
        "sup_clrm": ["color_temp"],
        "clr_temp_k": True,
        "min_k": 2700,
        "max_k": 6500,
    }
    p = parse_discovery("homeassistant/light/k/light/config", json.dumps(payload).encode(), "homeassistant")
    assert p is not None and p["colorTempKelvin"] is True and p["jsonColorTemp"] is True
    assert (p["minMireds"], p["maxMireds"]) == (154, 370)
    d = z2m_light(jsonColorTemp=True, colorTempKelvin=True, minMireds=154, maxMireds=370)
    assert constraints_for(d)["colorTemp"] == {"min": 2703, "max": 6494, "unit": "K"}
    assert json.loads(publishes_for(d, cmd("set_color_temp", kelvin=4000), {})[0][1]) == {
        "state": "ON",
        "color_temp": 4000,
    }
    got = parse_state(d, "zigbee2mqtt/strip", json.dumps({"state": "ON", "color_temp": 4000}).encode())
    assert got["colorTempK"] == 4000  # not 1e6/4000 = 250 K


def test_mqtt_discovery_maps_color_modes_mireds_and_effects() -> None:
    payload = {
        "~": "zigbee2mqtt/bulb",
        "name": "Bulb",
        "uniq_id": "0xbulb_light",
        "schema": "json",
        "stat_t": "~",
        "cmd_t": "~/set",
        "brightness": True,
        "sup_clrm": ["xy", "color_temp"],
        "min_mirs": 153,
        "max_mirs": 454,
        "effect": True,
        "fx_list": ["blink", "okay"],
    }
    p = parse_discovery("homeassistant/light/0xbulb/light/config", json.dumps(payload).encode(), "homeassistant")
    assert p is not None and p["supported"]
    assert p["jsonColor"] is True and p["jsonColorTemp"] is True
    assert (p["minMireds"], p["maxMireds"]) == (153, 454)
    assert p["effects"] == ["blink", "okay"]
    onoff = parse_discovery(
        "homeassistant/light/0xb2/light/config",
        json.dumps({"name": "B2", "schema": "json", "stat_t": "s", "cmd_t": "s/set", "sup_clrm": ["onoff"]}).encode(),
        "homeassistant",
    )
    assert onoff is not None and onoff["jsonColor"] is False and onoff["jsonColorTemp"] is False


# ------------------------------------------------------------------------------- MQTT (broker)


@needs_broker
def test_mqtt_colour_light_is_confirmed_only_by_reported_state(tmp_path: Path, broker: Any) -> None:  # noqa: F811
    settings = account_settings(tmp_path, device_min_interval_ms=0, sample_devices=False)
    with TestClient(create_app(settings)) as c:
        owner = owner_api(c)
        peer = Peer(broker.port)
        try:
            state: dict[str, Any] = {"state": "OFF", "brightness": 0, "color_mode": "color_temp", "color_temp": 370}
            reply = {"on": True}

            def bulb(payload: bytes) -> None:
                body = json.loads(payload)
                if "color" in body:  # Zigbee bulbs report colour back as CIE xy, not the requested rgb
                    rgb = (body["color"]["r"], body["color"]["g"], body["color"]["b"])
                    state.update(color={"x": 0.1532, "y": 0.0475} if rgb == (0, 0, 255) else {"x": 0.64, "y": 0.33})
                    state["color_mode"] = "xy"
                if "color_temp" in body:
                    state.update(color_temp=body["color_temp"], color_mode="color_temp")
                if "state" in body:
                    state["state"] = body["state"]
                if reply["on"]:
                    peer.pub("zigbee2mqtt/bulb", json.dumps(state), wait=False)

            peer.on("zigbee2mqtt/bulb/set", bulb)
            discovery = {
                "~": "zigbee2mqtt/bulb",
                "name": "Bulb",
                "uniq_id": "0xbulb_light",
                "schema": "json",
                "stat_t": "~",
                "cmd_t": "~/set",
                "brightness": True,
                "bri_scl": 254,
                "sup_clrm": ["xy", "color_temp"],
                "min_mirs": 153,
                "max_mirs": 500,
                "effect": True,
                "fx_list": ["blink", "breathe"],
            }
            peer.pub("homeassistant/light/0xbulb/light/config", json.dumps(discovery), retain=True)
            mqtt_connect(owner, broker.port)
            assert wait_for(lambda: len(owner.get("/integrations/mqtt/discovered").json()["proposals"]) == 1)
            r = owner.post("/integrations/mqtt/adopt", {"keys": ["homeassistant/light/0xbulb/light/config"]})
            assert r.status_code == 200, r.text
            dev_id = r.json()["added"][0]["id"]
            # constraints are published by the adapter once it has synced the new device
            assert wait_for(lambda: owner.get(f"/devices/{dev_id}").json()["constraints"].get("lightKind"))
            dev = owner.get(f"/devices/{dev_id}").json()
            assert dev["constraints"]["lightKind"] == "rgbcct"
            assert dev["constraints"]["colorTemp"] == {"min": 2000, "max": 6536, "unit": "K"}
            assert {"set_color", "set_color_temp", "set_effect"} <= set(dev["commands"])
            owner.patch(f"/devices/{dev_id}", {"controlEnabled": True, "acknowledgeRealControl": True})

            def run(name: str, params: dict[str, Any]) -> Any:
                body = {"command": name, "params": params, "requestId": f"t-{time.monotonic_ns()}"}
                return owner.post(f"/devices/{dev_id}/commands", body)

            # validated before publishing
            n_before = len(peer.seen("zigbee2mqtt/bulb/set"))
            assert run("set_color_temp", {"kelvin": 9000}).status_code == 422
            assert run("set_effect", {"effect": "disco"}).status_code == 422
            assert len(peer.seen("zigbee2mqtt/bulb/set")) == n_before

            r = run("set_color_temp", {"kelvin": 4000})
            assert r.json()["outcome"] == "confirmed", r.text
            assert json.loads(peer.seen("zigbee2mqtt/bulb/set")[-1][0]) == {"state": "ON", "color_temp": 250}
            assert r.json()["device"]["state"]["reported"]["colorTempK"] == 4000

            r = run("set_color", {"rgb": [0, 0, 255]})
            assert r.json()["outcome"] == "confirmed", r.text  # xy echo matched within tolerance
            assert r.json()["device"]["state"]["reported"]["rgb"][2] == 255

            # the bulb reports a DIFFERENT colour than requested -> never "confirmed"
            r = run("set_color", {"rgb": [0, 255, 0]})
            assert r.json()["outcome"] != "confirmed", r.text
            # the bulb stops answering -> delivered (PUBACK) but not confirmed
            reply["on"] = False
            r = run("set_color", {"rgb": [255, 0, 0]})
            assert r.json()["outcome"] == "accepted", r.text
        finally:
            peer.close()


# ------------------------------------------------------------------------------------- simulated


def test_simulated_rgbcct_light_is_labelled_and_validated(tmp_path: Path) -> None:
    settings = account_settings(tmp_path, device_min_interval_ms=0, sample_devices=True)
    with TestClient(create_app(settings)) as c:
        owner = owner_api(c)
        light = owner.get("/devices/sim-living-light").json()
        assert light["integration"] == "simulated"
        assert light["constraints"]["lightKind"] == "rgbcct"
        assert {"set_color", "set_color_temp", "set_effect", "set_white"} <= set(light["commands"])

        def run(name: str, params: dict[str, Any]) -> Any:
            body = {"command": name, "params": params, "requestId": f"s-{time.monotonic_ns()}"}
            return owner.post("/devices/sim-living-light/commands", body)

        r = run("set_color", {"rgb": [255, 80, 0]})
        assert r.status_code == 200 and r.json()["outcome"] == "simulated"
        rep = r.json()["device"]["state"]["reported"]
        assert rep["rgb"] == [255, 80, 0] and rep["on"] is True and rep["colorMode"] == "hs"
        assert run("set_color_temp", {"kelvin": 1800}).status_code == 422
        assert run("set_effect", {"effect": "disco"}).status_code == 422
        r = run("set_effect", {"effect": "candle"})
        assert r.json()["device"]["state"]["reported"]["effect"] == "candle"
        r = run("set_white", {})
        assert r.json()["device"]["state"]["reported"]["colorMode"] == "white"

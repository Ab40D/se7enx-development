"""Pure unit tests of the Home Assistant entity normalization (no network)."""

from __future__ import annotations

from typing import Any

import pytest

from se7enx_bridge.devices.ha_entities import describe, expected, sanitize_attributes, service_for, validate_constraints
from se7enx_bridge.devices.model import Changed, DeviceCommand, DeviceError, Near, OneOf, state_matches


def st(state: str, **attrs: Any) -> dict[str, Any]:
    return {"state": state, "attributes": attrs}


def cmd(name: str, **params: Any) -> DeviceCommand:
    return DeviceCommand(command=name, params=params, request_id="t")  # type: ignore[arg-type]


def test_unknown_and_unavailable_states_report_nothing_current() -> None:
    assert describe("light.a", st("unavailable", supported_color_modes=["brightness"])).reported == {}
    spec = describe("sensor.t", st("unknown", unit_of_measurement="°C"))
    assert spec.reported == {"unit": "°C"}
    # stateless entities keep their meaning: "unknown" = never pressed
    assert describe("button.b", st("unknown")).commands == ["press"]


def test_fan_without_turn_bits_is_still_switchable_and_respects_bits_when_present() -> None:
    assert describe("fan.old", st("on", supported_features=1)).commands[:3] == ["turn_on", "turn_off", "toggle"]
    only_off = describe("fan.new", st("on", supported_features=16))
    assert only_off.commands == ["turn_off"]


def test_climate_on_off_only_with_both_bits() -> None:
    assert "turn_on" not in describe("climate.a", st("heat", supported_features=1, hvac_modes=["heat"])).commands
    both = describe("climate.b", st("off", supported_features=1 | 128 | 256, hvac_modes=["off", "heat"]))
    assert {"turn_on", "turn_off", "set_hvac_mode", "set_temperature"} <= set(both.commands)
    assert both.reported["on"] is False


def test_fahrenheit_defaults_and_entity_ranges() -> None:
    spec = describe("climate.f", st("heat", supported_features=1, hvac_modes=["heat"]), {"temperature_unit": "°F"})
    assert spec.constraints["targetTemperature"] == {"min": 45, "max": 95, "step": 1.0, "unit": "°F"}


def test_sensitive_flags() -> None:
    assert describe("siren.s", st("off", supported_features=3)).sensitive == {"turn_on", "toggle"}
    assert describe("cover.g", st("closed", supported_features=11, device_class="gate")).sensitive == {"open", "close"}
    assert describe("lock.l", st("locked", supported_features=1)).sensitive == {"unlock", "open_latch"}
    assert describe("update.fw", st("on", installed_version="1", latest_version="2")).commands == []


def test_media_player_without_features_has_no_commands() -> None:
    spec = describe("media_player.m", st("playing", volume_level=0.5))
    assert spec.commands == [] and spec.reported["volume"] == 50 and spec.reported["playback"] == "playing"


def test_sanitize_attributes_bounds_and_secrets() -> None:
    attrs = {f"k{n}": n for n in range(60)}
    attrs.update(access_token="x", api_key="y", entity_picture="/x?token=z", nested={"a": 1}, longitude=1.0)
    out = sanitize_attributes(attrs)
    assert len(out) == 40
    assert not {"access_token", "api_key", "entity_picture", "nested", "longitude"} & set(out)
    assert sanitize_attributes({"long": "x" * 500})["long"] == "x" * 200


@pytest.mark.parametrize(
    ("entity_id", "command", "service", "data"),
    [
        ("cover.c", cmd("set_tilt", tilt=30), "set_cover_tilt_position", {"tilt_position": 30}),
        ("valve.v", cmd("set_position", position=40), "set_valve_position", {"position": 40}),
        ("water_heater.w", cmd("set_mode", mode="eco"), "set_operation_mode", {"operation_mode": "eco"}),
        ("humidifier.h", cmd("set_mode", mode="sleep"), "set_mode", {"mode": "sleep"}),
        ("lawn_mower.m", cmd("return_home"), "dock", {}),
        ("vacuum.v", cmd("return_home"), "return_to_base", {}),
        ("lock.l", cmd("open_latch", pin="12"), "open", {"code": "12"}),
        ("alarm_control_panel.a", cmd("alarm_arm", mode="night"), "alarm_arm_night", {}),
        ("automation.a", cmd("trigger"), "trigger", {}),
        ("light.l", cmd("set_brightness", brightness=0), "turn_off", {}),
        ("input_select.i", cmd("select_option", option="x"), "select_option", {"option": "x"}),
    ],
)
def test_service_mapping(entity_id: str, command: DeviceCommand, service: str, data: dict[str, Any]) -> None:
    domain, svc, payload = service_for(entity_id, command)
    assert (domain, svc, payload) == (entity_id.split(".")[0], service, data)


def test_constraints_and_pin_rules() -> None:
    lock = describe("lock.l", st("locked"))
    with pytest.raises(DeviceError) as err:
        validate_constraints("lock.l", lock, cmd("unlock", pin="1"))  # lock without a code format
    assert err.value.code == "COMMAND_OUT_OF_RANGE"
    fan = describe("fan.f", st("on", supported_features=8, preset_modes=["a"]))
    with pytest.raises(DeviceError):
        validate_constraints("fan.f", fan, cmd("set_preset", preset="b"))
    validate_constraints("fan.f", fan, cmd("set_preset", preset="a"))


def test_expected_states_use_markers() -> None:
    fan = describe("fan.f", st("on", supported_features=1, percentage=33, percentage_step=33.33))
    want = expected("fan.f", fan, cmd("set_fan_speed", percentage=66), fan.reported)
    assert isinstance(want["percentage"], Near) and state_matches(want, {"percentage": 67})
    assert expected("fan.f", fan, cmd("set_fan_speed", percentage=0), fan.reported) == {"on": False}
    vac = describe("vacuum.v", st("docked", supported_features=8192))
    assert expected("vacuum.v", vac, cmd("start"), {}) == {"activity": OneOf(("cleaning",))}
    btn = describe("button.b", st("2026-10-20T10:00:00+00:00"))
    want = expected("button.b", btn, cmd("press"), btn.reported)
    assert want == {"lastPressed": Changed("2026-10-20T10:00:00+00:00")}
    assert not state_matches(want, btn.reported) and state_matches(want, {"lastPressed": "later"})
    garage = describe("cover.g", st("closed", supported_features=3, device_class="garage"))
    assert expected("cover.g", garage, cmd("open"), garage.reported) == {"coverState": "open"}

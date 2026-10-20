"""Home Assistant entities normalized to the SE7ENX capability model. Pure functions, no I/O.

Rules:

* **Nothing is dropped.** Known domains get capabilities, an explicit command list and constraints
  derived from the domain *and* its ``supported_features`` bits, colour modes and attributes (never
  from the domain name alone: a relay is never offered as a dimmer). An entity whose domain has no
  mapping is kept as a read-only ``generic`` entity showing its raw state.
* **Constraints come from the entity itself** (ranges, steps, option lists), so commands are
  validated against what the real entity accepts before anything is sent.
* **Security-sensitive commands** (unlock, garage/gate/door covers, valves, alarm arm/disarm,
  sirens) are flagged so the hub can demand an explicit confirmation and a dedicated permission.

Feature bit values were checked against home-assistant/core (``dev`` branch, 2026-10-20),
``homeassistant/components/<domain>/const.py`` / ``__init__.py`` ``<Domain>EntityFeature``.
"""

from __future__ import annotations

import math
import re
from dataclasses import dataclass, field
from typing import Any

from .model import Capability as C
from .model import Changed, DeviceCommand, DeviceError, Near, OneOf, RgbNear, expected_state, ha_types_for

# --------------------------------------------------------------------------- feature bits (HA core)
COVER_OPEN, COVER_CLOSE, COVER_SET_POSITION, COVER_STOP = 1, 2, 4, 8
COVER_OPEN_TILT, COVER_CLOSE_TILT, COVER_SET_TILT_POSITION = 16, 32, 128
CLIMATE_TARGET_TEMPERATURE, CLIMATE_TARGET_HUMIDITY, CLIMATE_PRESET_MODE = 1, 4, 16
CLIMATE_TURN_OFF, CLIMATE_TURN_ON = 128, 256
FAN_SET_SPEED, FAN_OSCILLATE, FAN_PRESET_MODE, FAN_TURN_OFF, FAN_TURN_ON = 1, 2, 8, 16, 32
LOCK_OPEN = 1
MEDIA_PAUSE, MEDIA_VOLUME_SET, MEDIA_VOLUME_MUTE, MEDIA_PREVIOUS, MEDIA_NEXT = 1, 4, 8, 16, 32
MEDIA_TURN_ON, MEDIA_TURN_OFF, MEDIA_SELECT_SOURCE, MEDIA_STOP, MEDIA_PLAY = 128, 256, 2048, 4096, 16384
VACUUM_PAUSE, VACUUM_STOP, VACUUM_RETURN_HOME, VACUUM_START = 4, 8, 16, 8192
ALARM_ARM_BITS = {"home": 1, "away": 2, "night": 4, "custom_bypass": 16, "vacation": 32}
WATER_HEATER_TARGET_TEMPERATURE, WATER_HEATER_OPERATION_MODE, WATER_HEATER_ON_OFF = 1, 2, 8
HUMIDIFIER_MODES = 1
VALVE_OPEN, VALVE_CLOSE, VALVE_SET_POSITION, VALVE_STOP = 1, 2, 4, 8
MOWER_START, MOWER_PAUSE, MOWER_DOCK = 1, 2, 4
SIREN_TURN_ON, SIREN_TURN_OFF = 1, 2

COLOR_MODES_RGB = ("hs", "xy", "rgb", "rgbw", "rgbww")
LIGHT_EFFECT = 4  # LightEntityFeature.EFFECT


def light_kind(modes: list[str], dimmable: bool) -> str:
    """onoff | dimmable | ct | rgb | rgbw | rgbcct, from the light's supported colour modes."""
    rgb = any(m in modes for m in COLOR_MODES_RGB)
    if rgb and ("color_temp" in modes or "rgbww" in modes):
        return "rgbcct"
    if "rgbw" in modes:
        return "rgbw"
    if rgb:
        return "rgb"
    if "color_temp" in modes:
        return "ct"
    return "dimmable" if dimmable else "onoff"


SENSITIVE_COVER_CLASSES = ("garage", "gate", "door")
_SENSOR_CLASSES = {
    "temperature": C.TEMPERATURE,
    "humidity": C.HUMIDITY,
    "illuminance": C.ILLUMINANCE,
    "power": C.POWER,
    "energy": C.ENERGY,
}
# Attributes never forwarded to browsers: credentials (camera entity_picture carries an access
# token), precise location, network identifiers.
_DROP_ATTRS = frozenset(
    {
        "entity_picture",
        "entity_picture_local",
        "media_image_url",
        "media_image_remotely_accessible",
        "stream_source",
        "latitude",
        "longitude",
        "gps_accuracy",
        "altitude",
        "ip",
        "ip_address",
        "host_name",
        "mac",
        "mac_address",
        "friendly_name",
    }
)
_SECRET_ATTR = re.compile(r"token|passw|secret|api_?key|access_?key|credential|auth", re.IGNORECASE)
MAX_ATTRS = 40


@dataclass
class EntitySpec:
    """What SE7ENX knows about one entity right now."""

    type: str
    known: bool
    capabilities: set[C] = field(default_factory=set)
    commands: list[str] = field(default_factory=list)
    constraints: dict[str, Any] = field(default_factory=dict)
    reported: dict[str, Any] = field(default_factory=dict)
    sensitive: set[str] = field(default_factory=set)
    unit: str | None = None


def domain_of(entity_id: str) -> str:
    return entity_id.split(".", 1)[0]


def _features(attrs: dict[str, Any]) -> int:
    try:
        return int(attrs.get("supported_features") or 0)
    except (TypeError, ValueError):
        return 0


def _num(v: Any) -> float | None:
    if isinstance(v, bool) or v is None:
        return None
    try:
        f = float(v)
    except (TypeError, ValueError):
        return None
    return f if math.isfinite(f) else None


def _int(v: Any) -> int | None:
    f = _num(v)
    return round(f) if f is not None else None


def _str_list(v: Any, limit: int = 100) -> list[str]:
    if not isinstance(v, list | tuple):
        return []
    return [str(x)[:255] for x in v[:limit] if isinstance(x, str | int | float) and not isinstance(x, bool)]


def _on_off(spec: EntitySpec, turn_on: bool = True, turn_off: bool = True) -> None:
    if turn_on or turn_off:
        spec.capabilities.add(C.ON_OFF)
    if turn_on:
        spec.commands.append("turn_on")
    if turn_off:
        spec.commands.append("turn_off")
    if turn_on and turn_off:
        spec.commands.append("toggle")


# ------------------------------------------------------------------------------- domain handlers


def _light(spec: EntitySpec, state: str, a: dict[str, Any], _ctx: dict[str, Any]) -> None:
    _on_off(spec)
    modes = _str_list(a.get("supported_color_modes"))
    on = state == "on"
    spec.reported["on"] = on
    dimmable = any(m != "onoff" for m in modes) or (not modes and _num(a.get("brightness")) is not None)
    if dimmable:
        spec.capabilities.add(C.BRIGHTNESS)
        spec.commands += ["set_brightness", "adjust_brightness"]
        b = _num(a.get("brightness"))
        spec.reported["brightness"] = round(b * 100 / 255) if on and b is not None else 0
    if "color_temp" in modes:
        spec.capabilities.add(C.COLOR_TEMP)
        spec.commands.append("set_color_temp")
        lo = _int(a.get("min_color_temp_kelvin")) or 2000
        hi = _int(a.get("max_color_temp_kelvin")) or 6500
        spec.constraints["colorTemp"] = {"min": min(lo, hi), "max": max(lo, hi), "unit": "K"}
        if on and _int(a.get("color_temp_kelvin")):
            spec.reported["colorTempK"] = _int(a.get("color_temp_kelvin"))
    if any(m in modes for m in COLOR_MODES_RGB):
        spec.capabilities.add(C.COLOR)
        spec.commands.append("set_color")
        rgb = a.get("rgb_color")
        if on and isinstance(rgb, list | tuple) and len(rgb) == 3 and all(_int(x) is not None for x in rgb):
            spec.reported["rgb"] = [_int(x) for x in rgb]
    if on and isinstance(a.get("color_mode"), str):
        spec.reported["colorMode"] = a["color_mode"][:32]
    if "white" in modes:
        spec.capabilities.add(C.WHITE)
        spec.commands.append("set_white")
    effects = _str_list(a.get("effect_list"))
    if _features(a) & LIGHT_EFFECT and effects:
        spec.capabilities.add(C.EFFECT)
        spec.commands.append("set_effect")
        spec.constraints["effects"] = effects
        if on and isinstance(a.get("effect"), str):
            spec.reported["effect"] = a["effect"][:64]
    for key, attr, n in (("rgbw", "rgbw_color", 4), ("rgbww", "rgbww_color", 5)):
        v = a.get(attr)
        if on and isinstance(v, list | tuple) and len(v) == n and all(_int(x) is not None for x in v):
            spec.reported[key] = [_int(x) for x in v]
    spec.constraints["lightKind"] = light_kind(modes, dimmable)
    spec.constraints["colorModes"] = modes


def _switch(spec: EntitySpec, state: str, a: dict[str, Any], _ctx: dict[str, Any]) -> None:
    _on_off(spec)
    spec.reported["on"] = state == "on"
    if a.get("device_class") == "outlet":
        spec.type = "outlet"


def _siren(spec: EntitySpec, state: str, a: dict[str, Any], _ctx: dict[str, Any]) -> None:
    sf = _features(a)
    _on_off(spec, bool(sf & SIREN_TURN_ON), bool(sf & SIREN_TURN_OFF))
    spec.reported["on"] = state == "on"
    spec.sensitive |= {"turn_on", "toggle"} & set(spec.commands)


def _cover(spec: EntitySpec, state: str, a: dict[str, Any], _ctx: dict[str, Any]) -> None:
    sf = _features(a)
    for bit, cmd, cap in (
        (COVER_OPEN, "open", C.OPEN_CLOSE),
        (COVER_CLOSE, "close", C.OPEN_CLOSE),
        (COVER_STOP, "stop", C.STOP),
        (COVER_SET_POSITION, "set_position", C.POSITION),
        (COVER_OPEN_TILT, "open_tilt", C.TILT),
        (COVER_CLOSE_TILT, "close_tilt", C.TILT),
        (COVER_SET_TILT_POSITION, "set_tilt", C.TILT_POSITION),
    ):
        if sf & bit:
            spec.commands.append(cmd)
            spec.capabilities.add(cap)
    spec.reported["coverState"] = state
    spec.reported["moving"] = state if state in ("opening", "closing") else "stopped"
    pos = _int(a.get("current_position"))
    if pos is not None:
        spec.reported["position"] = pos  # HA: 100 = open, same convention as SE7ENX
    tilt = _int(a.get("current_tilt_position"))
    if tilt is not None:
        spec.reported["tilt"] = tilt
    if a.get("device_class") in SENSITIVE_COVER_CLASSES:
        spec.sensitive |= {"open", "close", "set_position"} & set(spec.commands)


def _fan(spec: EntitySpec, state: str, a: dict[str, Any], _ctx: dict[str, Any]) -> None:
    sf = _features(a)
    if not sf & (FAN_TURN_ON | FAN_TURN_OFF):  # integrations predating the TURN_ON/TURN_OFF bits
        _on_off(spec)
    else:
        _on_off(spec, bool(sf & FAN_TURN_ON), bool(sf & FAN_TURN_OFF))
    spec.reported["on"] = state == "on"
    if sf & FAN_SET_SPEED:
        spec.capabilities.add(C.FAN_SPEED)
        spec.commands.append("set_fan_speed")
        step = _num(a.get("percentage_step")) or 1.0
        spec.constraints["fanSpeed"] = {"min": 0, "max": 100, "step": round(step, 2), "unit": "%"}
        pct = _num(a.get("percentage"))
        if pct is not None:
            spec.reported["percentage"] = round(pct)
    if sf & FAN_OSCILLATE:
        spec.capabilities.add(C.OSCILLATE)
        spec.commands.append("set_oscillation")
        if isinstance(a.get("oscillating"), bool):
            spec.reported["oscillating"] = a["oscillating"]
    if sf & FAN_PRESET_MODE and _str_list(a.get("preset_modes")):
        spec.capabilities.add(C.PRESET)
        spec.commands.append("set_preset")
        spec.constraints["presetModes"] = _str_list(a.get("preset_modes"))
        if a.get("preset_mode"):
            spec.reported["presetMode"] = str(a["preset_mode"])[:255]


def _temperature_constraints(a: dict[str, Any], unit: str, lo: float, hi: float) -> dict[str, Any]:
    step = _num(a.get("target_temp_step")) or (0.5 if unit == "°C" else 1.0)
    mn, mx = _num(a.get("min_temp")), _num(a.get("max_temp"))
    return {"min": mn if mn is not None else lo, "max": mx if mx is not None else hi, "step": step, "unit": unit}


def _climate(spec: EntitySpec, state: str, a: dict[str, Any], ctx: dict[str, Any]) -> None:
    sf = _features(a)
    unit = ctx.get("temperature_unit") or "°C"
    spec.unit = unit
    if sf & CLIMATE_TURN_ON and sf & CLIMATE_TURN_OFF:
        _on_off(spec)
    spec.reported["on"] = state not in ("off", "unknown")
    spec.reported["hvacMode"] = state
    modes = _str_list(a.get("hvac_modes"))
    if modes:
        spec.capabilities.add(C.HVAC_MODE)
        spec.commands.append("set_hvac_mode")
        spec.constraints["hvacModes"] = modes
    if sf & CLIMATE_TARGET_TEMPERATURE:
        spec.capabilities.add(C.TARGET_TEMPERATURE)
        spec.commands.append("set_temperature")
        spec.constraints["targetTemperature"] = _temperature_constraints(
            a, unit, 7 if unit == "°C" else 45, 35 if unit == "°C" else 95
        )
    if sf & CLIMATE_TARGET_HUMIDITY:
        spec.capabilities.add(C.TARGET_HUMIDITY)
        spec.commands.append("set_humidity")
        spec.constraints["targetHumidity"] = {
            "min": _int(a.get("min_humidity")) or 30,
            "max": _int(a.get("max_humidity")) or 99,
            "step": 1,
            "unit": "%",
        }
    if sf & CLIMATE_PRESET_MODE and _str_list(a.get("preset_modes")):
        spec.capabilities.add(C.PRESET)
        spec.commands.append("set_preset")
        spec.constraints["presetModes"] = _str_list(a.get("preset_modes"))
    for key, attr in (
        ("currentTemperature", "current_temperature"),
        ("targetTemperature", "temperature"),
        ("currentHumidity", "current_humidity"),
        ("targetHumidity", "humidity"),
    ):
        v = _num(a.get(attr))
        if v is not None:
            spec.reported[key] = v
    for key, attr in (("hvacAction", "hvac_action"), ("presetMode", "preset_mode"), ("fanMode", "fan_mode")):
        if isinstance(a.get(attr), str):
            spec.reported[key] = a[attr][:64]


def _water_heater(spec: EntitySpec, state: str, a: dict[str, Any], ctx: dict[str, Any]) -> None:
    sf = _features(a)
    unit = ctx.get("temperature_unit") or "°C"
    spec.unit = unit
    if sf & WATER_HEATER_ON_OFF:
        _on_off(spec, True, True)
        spec.commands.remove("toggle")  # water_heater has no toggle service
    spec.reported["on"] = state != "off"
    spec.reported["mode"] = state
    if sf & WATER_HEATER_TARGET_TEMPERATURE:
        spec.capabilities.add(C.TARGET_TEMPERATURE)
        spec.commands.append("set_temperature")
        spec.constraints["targetTemperature"] = _temperature_constraints(
            a, unit, 30 if unit == "°C" else 86, 70 if unit == "°C" else 158
        )
    if sf & WATER_HEATER_OPERATION_MODE and _str_list(a.get("operation_list")):
        spec.capabilities.add(C.MODE)
        spec.commands.append("set_mode")
        spec.constraints["modes"] = _str_list(a.get("operation_list"))
    for key, attr in (("targetTemperature", "temperature"), ("currentTemperature", "current_temperature")):
        v = _num(a.get(attr))
        if v is not None:
            spec.reported[key] = v


def _humidifier(spec: EntitySpec, state: str, a: dict[str, Any], _ctx: dict[str, Any]) -> None:
    _on_off(spec)
    spec.reported["on"] = state == "on"
    spec.capabilities.add(C.TARGET_HUMIDITY)
    spec.commands.append("set_humidity")
    spec.constraints["targetHumidity"] = {
        "min": _int(a.get("min_humidity")) or 0,
        "max": _int(a.get("max_humidity")) or 100,
        "step": 1,
        "unit": "%",
    }
    if _features(a) & HUMIDIFIER_MODES and _str_list(a.get("available_modes")):
        spec.capabilities.add(C.MODE)
        spec.commands.append("set_mode")
        spec.constraints["modes"] = _str_list(a.get("available_modes"))
    for key, attr in (("targetHumidity", "humidity"), ("currentHumidity", "current_humidity")):
        v = _num(a.get(attr))
        if v is not None:
            spec.reported[key] = v
    if isinstance(a.get("mode"), str):
        spec.reported["mode"] = a["mode"][:64]


def _lock(spec: EntitySpec, state: str, a: dict[str, Any], _ctx: dict[str, Any]) -> None:
    spec.capabilities.add(C.LOCK)
    spec.commands += ["lock", "unlock"]
    if _features(a) & LOCK_OPEN:
        spec.capabilities.add(C.LOCK_OPEN)
        spec.commands.append("open_latch")
    spec.reported["lockState"] = state
    spec.sensitive |= {"unlock", "open_latch"} & set(spec.commands)
    if a.get("code_format"):
        spec.constraints["pin"] = {"required": True}


def _media_player(spec: EntitySpec, state: str, a: dict[str, Any], _ctx: dict[str, Any]) -> None:
    sf = _features(a)
    _on_off(spec, bool(sf & MEDIA_TURN_ON), bool(sf & MEDIA_TURN_OFF))
    for bit, cmd, cap in (
        (MEDIA_PLAY, "media_play", C.MEDIA_PLAYBACK),
        (MEDIA_PAUSE, "media_pause", C.MEDIA_PLAYBACK),
        (MEDIA_STOP, "media_stop", C.MEDIA_STOP),
        (MEDIA_NEXT, "media_next", C.MEDIA_TRACK),
        (MEDIA_PREVIOUS, "media_previous", C.MEDIA_TRACK),
        (MEDIA_VOLUME_SET, "set_volume", C.VOLUME),
        (MEDIA_VOLUME_MUTE, "set_mute", C.MUTE),
    ):
        if sf & bit:
            spec.commands.append(cmd)
            spec.capabilities.add(cap)
    if sf & MEDIA_SELECT_SOURCE and _str_list(a.get("source_list")):
        spec.capabilities.add(C.SOURCE)
        spec.commands.append("select_source")
        spec.constraints["sources"] = _str_list(a.get("source_list"))
    spec.reported["playback"] = state
    spec.reported["on"] = state not in ("off", "standby", "unknown")
    vol = _num(a.get("volume_level"))
    if vol is not None:
        spec.reported["volume"] = round(vol * 100)
    if isinstance(a.get("is_volume_muted"), bool):
        spec.reported["muted"] = a["is_volume_muted"]
    for key, attr in (("source", "source"), ("title", "media_title"), ("artist", "media_artist")):
        if isinstance(a.get(attr), str):
            spec.reported[key] = a[attr][:255]


def _stateless(cmd: str, cap: C, key: str) -> Any:
    def handler(spec: EntitySpec, state: str, a: dict[str, Any], _ctx: dict[str, Any]) -> None:
        spec.capabilities.add(cap)
        spec.commands.append(cmd)
        if state not in ("unknown", ""):
            spec.reported[key] = state  # HA keeps the time of the last press/activation as the state

    return handler


def _script(spec: EntitySpec, state: str, a: dict[str, Any], _ctx: dict[str, Any]) -> None:
    spec.capabilities.add(C.ACTIVATE)
    spec.commands.append("activate")
    spec.reported["running"] = state == "on"
    if a.get("last_triggered"):
        spec.reported["lastTriggered"] = str(a["last_triggered"])[:40]


def _automation(spec: EntitySpec, state: str, a: dict[str, Any], _ctx: dict[str, Any]) -> None:
    _on_off(spec)  # enable / disable the automation
    spec.capabilities.add(C.TRIGGER)
    spec.commands.append("trigger")
    spec.reported["on"] = state == "on"
    if a.get("last_triggered"):
        spec.reported["lastTriggered"] = str(a["last_triggered"])[:40]


def _number(spec: EntitySpec, state: str, a: dict[str, Any], _ctx: dict[str, Any]) -> None:
    spec.capabilities.add(C.NUMBER)
    spec.commands.append("set_value")
    mn, mx = _num(a.get("min")), _num(a.get("max"))
    step = _num(a.get("step")) or 1.0
    unit = str(a["unit_of_measurement"])[:12] if a.get("unit_of_measurement") else None
    spec.constraints["number"] = {
        "min": mn if mn is not None else 0,
        "max": mx if mx is not None else 100,
        "step": step,
        "unit": unit,
        "mode": str(a.get("mode") or "auto")[:12],
    }
    spec.unit = unit
    v = _num(state)
    if v is not None:
        spec.reported["value"] = v


def _select(spec: EntitySpec, state: str, a: dict[str, Any], _ctx: dict[str, Any]) -> None:
    options = _str_list(a.get("options"), 500)
    if options:
        spec.capabilities.add(C.SELECT)
        spec.commands.append("select_option")
        spec.constraints["options"] = options
    if state not in ("unknown", ""):
        spec.reported["option"] = state[:255]


def _robot(start_bit: int, pause_bit: int, home_bit: int, stop_bit: int | None) -> Any:
    def handler(spec: EntitySpec, state: str, a: dict[str, Any], _ctx: dict[str, Any]) -> None:
        sf = _features(a)
        for bit, cmd, cap in (
            (start_bit, "start", C.START),
            (pause_bit, "pause", C.PAUSE),
            (stop_bit, "stop", C.STOP),
            (home_bit, "return_home", C.RETURN_HOME),
        ):
            if bit is not None and sf & bit:
                spec.commands.append(cmd)
                spec.capabilities.add(cap)
        spec.reported["activity"] = state
        battery = _int(a.get("battery_level"))
        if battery is not None:
            spec.reported["battery"] = battery

    return handler


def _valve(spec: EntitySpec, state: str, a: dict[str, Any], _ctx: dict[str, Any]) -> None:
    sf = _features(a)
    for bit, cmd, cap in (
        (VALVE_OPEN, "open", C.OPEN_CLOSE),
        (VALVE_CLOSE, "close", C.OPEN_CLOSE),
        (VALVE_STOP, "stop", C.STOP),
        (VALVE_SET_POSITION, "set_position", C.POSITION),
    ):
        if sf & bit:
            spec.commands.append(cmd)
            spec.capabilities.add(cap)
    spec.reported["valveState"] = state
    spec.reported["moving"] = state if state in ("opening", "closing") else "stopped"
    pos = _int(a.get("current_position"))
    if pos is not None:
        spec.reported["position"] = pos
    spec.sensitive |= {"open", "close", "set_position"} & set(spec.commands)


def _alarm(spec: EntitySpec, state: str, a: dict[str, Any], _ctx: dict[str, Any]) -> None:
    sf = _features(a)
    modes = [m for m, bit in ALARM_ARM_BITS.items() if sf & bit]
    if modes:
        spec.capabilities.add(C.ALARM_ARM)
        spec.commands.append("alarm_arm")
        spec.constraints["armModes"] = modes
    spec.capabilities.add(C.ALARM_DISARM)
    spec.commands.append("alarm_disarm")
    spec.reported["alarmState"] = state
    spec.sensitive |= {"alarm_arm", "alarm_disarm"}
    if a.get("code_format"):
        spec.constraints["pin"] = {"required": True, "forArm": bool(a.get("code_arm_required", True))}


def _sensor(spec: EntitySpec, state: str, a: dict[str, Any], _ctx: dict[str, Any]) -> None:
    v = _num(state)
    if v is not None:
        spec.capabilities.add(_SENSOR_CLASSES.get(str(a.get("device_class")), C.VALUE))
        spec.reported["value"] = v
    else:
        spec.capabilities.add(C.TEXT)
        if state not in ("unknown", ""):
            spec.reported["value"] = state[:255]
    if a.get("unit_of_measurement"):
        spec.unit = str(a["unit_of_measurement"])[:12]
        spec.reported["unit"] = spec.unit


def _binary_sensor(spec: EntitySpec, state: str, _a: dict[str, Any], _ctx: dict[str, Any]) -> None:
    spec.capabilities.add(C.BINARY)
    if state in ("on", "off"):
        spec.reported["on"] = state == "on"


def _update(spec: EntitySpec, state: str, a: dict[str, Any], _ctx: dict[str, Any]) -> None:
    # Read-only on purpose: installing firmware/software is not offered from SE7ENX.
    spec.capabilities.add(C.BINARY)
    spec.reported["updateAvailable"] = state == "on"
    for key, attr in (("installedVersion", "installed_version"), ("latestVersion", "latest_version")):
        if a.get(attr):
            spec.reported[key] = str(a[attr])[:64]


def _camera(spec: EntitySpec, state: str, _a: dict[str, Any], _ctx: dict[str, Any]) -> None:
    # Read-only state; images/streams are never proxied to browsers by this integration (yet).
    spec.capabilities.add(C.TEXT)
    spec.reported["cameraState"] = state


def _generic(spec: EntitySpec, state: str, _a: dict[str, Any], _ctx: dict[str, Any]) -> None:
    spec.capabilities.add(C.TEXT)
    if state not in ("unknown", ""):
        spec.reported["value"] = state[:255]


HANDLERS: dict[str, Any] = {
    "light": _light,
    "switch": _switch,
    "input_boolean": _switch,
    "siren": _siren,
    "cover": _cover,
    "fan": _fan,
    "climate": _climate,
    "water_heater": _water_heater,
    "humidifier": _humidifier,
    "lock": _lock,
    "media_player": _media_player,
    "scene": _stateless("activate", C.ACTIVATE, "lastActivated"),
    "button": _stateless("press", C.PRESS, "lastPressed"),
    "input_button": _stateless("press", C.PRESS, "lastPressed"),
    "script": _script,
    "automation": _automation,
    "number": _number,
    "input_number": _number,
    "select": _select,
    "input_select": _select,
    "vacuum": _robot(VACUUM_START, VACUUM_PAUSE, VACUUM_RETURN_HOME, VACUUM_STOP),
    "lawn_mower": _robot(MOWER_START, MOWER_PAUSE, MOWER_DOCK, None),
    "valve": _valve,
    "alarm_control_panel": _alarm,
    "sensor": _sensor,
    "binary_sensor": _binary_sensor,
    "update": _update,
    "camera": _camera,
}


def describe(entity_id: str, st: dict[str, Any] | None, ctx: dict[str, Any] | None = None) -> EntitySpec:
    """Capabilities, commands, constraints and normalized state of one entity (``st`` = HA state object)."""
    domain = domain_of(entity_id)
    handler = HANDLERS.get(domain)
    spec = EntitySpec(type=ha_types_for(domain)[0], known=handler is not None)
    if st is None:
        return spec
    state = str(st.get("state") if st.get("state") is not None else "unknown")[:255]
    attrs = st.get("attributes") or {}
    (handler or _generic)(spec, state, attrs if isinstance(attrs, dict) else {}, ctx or {})
    if state == "unavailable":
        spec.reported = {}  # nothing reported by an unavailable entity is current
    elif state == "unknown" and domain not in ("scene", "button", "input_button", "script", "automation"):
        # an unknown state is not a state: keep only what does not depend on it
        spec.reported = {k: v for k, v in spec.reported.items() if k in ("unit",)}
    return spec


def sanitize_attributes(attrs: dict[str, Any]) -> dict[str, Any]:
    """A bounded, credential-free subset of HA attributes that is safe to show in the UI."""
    out: dict[str, Any] = {}
    for key, value in attrs.items():
        if len(out) >= MAX_ATTRS:
            break
        if not isinstance(key, str) or key in _DROP_ATTRS or _SECRET_ATTR.search(key):
            continue
        if value is None or isinstance(value, bool | int):
            out[key] = value
        elif isinstance(value, float):
            out[key] = value if math.isfinite(value) else None
        elif isinstance(value, str):
            out[key] = value[:200]
        elif isinstance(value, list | tuple) and all(
            v is None or isinstance(v, str | int | float | bool) for v in value[:50]
        ):
            out[key] = [v[:100] if isinstance(v, str) else v for v in value[:50]]
    return out


# ------------------------------------------------------------------------------- commands


def validate_constraints(entity_id: str, spec: EntitySpec, cmd: DeviceCommand) -> None:
    """Refuse values the real entity does not accept (422) before anything is sent."""
    p, k = cmd.params, spec.constraints

    def bad(message: str) -> DeviceError:
        return DeviceError("COMMAND_OUT_OF_RANGE", message, status=422)

    def in_range(value: float, rng: dict[str, Any], what: str) -> None:
        if not rng["min"] <= value <= rng["max"]:
            unit = rng.get("unit") or ""
            raise bad(f"{what} must be between {rng['min']:g}{unit} and {rng['max']:g}{unit} for {entity_id}.")

    def one_of(value: str, options: list[str], what: str) -> None:
        if value not in options:
            raise bad(f"{what} {value!r} is not offered by {entity_id} (available: {', '.join(options[:20])}).")

    c = cmd.command
    if c == "set_color_temp":
        in_range(p["kelvin"], k["colorTemp"], "The colour temperature")
    elif c == "set_temperature":
        in_range(p["temperature"], k["targetTemperature"], "The target temperature")
    elif c == "set_humidity":
        in_range(p["humidity"], k["targetHumidity"], "The target humidity")
    elif c == "set_value":
        in_range(p["value"], k["number"], "The value")
    elif c == "set_hvac_mode":
        one_of(p["mode"], k.get("hvacModes", []), "HVAC mode")
    elif c == "set_mode":
        one_of(p["mode"], k.get("modes", []), "Mode")
    elif c == "set_preset":
        one_of(p["preset"], k.get("presetModes", []), "Preset")
    elif c == "select_source":
        one_of(p["source"], k.get("sources", []), "Source")
    elif c == "select_option":
        one_of(p["option"], k.get("options", []), "Option")
    elif c == "set_effect":
        one_of(p["effect"], k.get("effects", []), "Effect")
    elif c == "alarm_arm":
        one_of(p["mode"], k.get("armModes", []), "Arming mode")
    if "pin" in p and "pin" not in k:
        raise bad(f"{entity_id} does not use a code.")


_ACTIVITY_EXPECT = {
    ("vacuum", "start"): ("cleaning",),
    ("vacuum", "pause"): ("paused",),
    ("vacuum", "stop"): ("idle", "docked", "returning"),
    ("vacuum", "return_home"): ("returning", "docked"),
    ("lawn_mower", "start"): ("mowing",),
    ("lawn_mower", "pause"): ("paused",),
    ("lawn_mower", "return_home"): ("returning", "docked"),
}


def expected(entity_id: str, spec: EntitySpec, cmd: DeviceCommand, current: dict[str, Any]) -> dict[str, Any]:
    """The *reported* state that proves a command took effect ({} = cannot be confirmed by state)."""
    domain, c, p = domain_of(entity_id), cmd.command, cmd.params
    if (domain, c) in _ACTIVITY_EXPECT:
        return {"activity": OneOf(_ACTIVITY_EXPECT[(domain, c)])}
    if domain == "lock":
        return {"lockState": {"lock": "locked", "unlock": "unlocked", "open_latch": "open"}[c]}
    if domain == "alarm_control_panel":
        return {"alarmState": f"armed_{p['mode']}" if c == "alarm_arm" else "disarmed"}
    if domain in ("cover", "valve") and c in ("open", "close"):
        if "position" in current:
            return {"position": 100 if c == "open" else 0}
        key = "coverState" if domain == "cover" else "valveState"
        return {key: "open" if c == "open" else "closed"}
    if domain == "climate" and c in ("turn_on", "turn_off"):
        return {"on": c == "turn_on"}
    if c == "set_color_temp":
        return {"colorTempK": Near(p["kelvin"], max(50.0, p["kelvin"] * 0.02))}
    if c == "set_color":
        return {"rgb": RgbNear(tuple(p["rgb"]))}
    if c == "set_effect":
        return {"effect": p["effect"]}
    if c == "set_white":
        return {"colorMode": "white"}
    if c == "set_tilt":
        return {"tilt": p["tilt"]}
    if c == "set_temperature":
        return {"targetTemperature": Near(p["temperature"], 0.05)}
    if c == "set_hvac_mode":
        return {"hvacMode": p["mode"]}
    if c == "set_mode":
        return {"mode": p["mode"]}
    if c == "set_preset":
        return {"presetMode": p["preset"]}
    if c == "set_fan_speed":
        if p["percentage"] == 0:
            return {"on": False}
        step = float((spec.constraints.get("fanSpeed") or {}).get("step") or 1)
        return {"percentage": Near(p["percentage"], max(1.0, step / 2 + 0.5))}
    if c == "set_oscillation":
        return {"oscillating": p["oscillating"]}
    if c == "set_humidity":
        return {"targetHumidity": Near(p["humidity"], 0.5)}
    if c == "set_volume":
        return {"volume": Near(p["volume"], 1)}
    if c == "set_mute":
        return {"muted": p["muted"]}
    if c == "select_source":
        return {"source": p["source"]}
    if c == "select_option":
        return {"option": p["option"]}
    if c == "set_value":
        step = float((spec.constraints.get("number") or {}).get("step") or 1)
        return {"value": Near(p["value"], max(1e-6, step / 2))}
    if c == "media_play":
        return {"playback": "playing"}
    if c == "media_pause":
        return {"playback": "paused"}
    if c == "media_stop":
        return {"playback": OneOf(("idle", "on", "off", "standby"))}
    if c in ("media_next", "media_previous"):
        return {"title": Changed(current.get("title"))} if current.get("title") else {}
    if c == "press":
        return {"lastPressed": Changed(current.get("lastPressed"))}
    if c == "activate":
        key = "lastTriggered" if domain == "script" else "lastActivated"
        return {key: Changed(current.get(key))}
    if c == "trigger":
        return {"lastTriggered": Changed(current.get("lastTriggered"))}
    return expected_state(cmd, current)


def service_for(entity_id: str, cmd: DeviceCommand) -> tuple[str, str, dict[str, Any]]:
    """(domain, service, service_data) of the official HA service that performs ``cmd``."""
    domain, c, p = domain_of(entity_id), cmd.command, cmd.params
    code = {"code": p["pin"]} if "pin" in p else {}
    simple: dict[tuple[str, str], str] = {
        ("cover", "open"): "open_cover",
        ("cover", "close"): "close_cover",
        ("cover", "stop"): "stop_cover",
        ("cover", "open_tilt"): "open_cover_tilt",
        ("cover", "close_tilt"): "close_cover_tilt",
        ("valve", "open"): "open_valve",
        ("valve", "close"): "close_valve",
        ("valve", "stop"): "stop_valve",
        ("media_player", "media_play"): "media_play",
        ("media_player", "media_pause"): "media_pause",
        ("media_player", "media_stop"): "media_stop",
        ("media_player", "media_next"): "media_next_track",
        ("media_player", "media_previous"): "media_previous_track",
        ("vacuum", "start"): "start",
        ("vacuum", "pause"): "pause",
        ("vacuum", "stop"): "stop",
        ("vacuum", "return_home"): "return_to_base",
        ("lawn_mower", "start"): "start_mowing",
        ("lawn_mower", "pause"): "pause",
        ("lawn_mower", "return_home"): "dock",
        ("button", "press"): "press",
        ("input_button", "press"): "press",
        ("scene", "activate"): "turn_on",
        ("script", "activate"): "turn_on",
        ("automation", "trigger"): "trigger",
        ("lock", "lock"): "lock",
    }
    if (domain, c) in simple:
        return domain, simple[(domain, c)], {}
    if c in ("turn_on", "turn_off", "toggle"):
        return domain, c, {}
    if c == "set_brightness":
        return (
            (domain, "turn_off", {})
            if p["brightness"] == 0
            else (domain, "turn_on", {"brightness_pct": p["brightness"]})
        )
    if c == "set_color_temp":
        return domain, "turn_on", {"color_temp_kelvin": p["kelvin"]}
    if c == "set_color":
        return domain, "turn_on", {"rgb_color": p["rgb"]}
    if c == "set_effect":
        return domain, "turn_on", {"effect": p["effect"]}
    if c == "set_white":
        return domain, "turn_on", {"white": True}
    if c == "set_position":
        service = "set_valve_position" if domain == "valve" else "set_cover_position"
        return domain, service, {"position": p["position"]}
    if c == "set_tilt":
        return domain, "set_cover_tilt_position", {"tilt_position": p["tilt"]}
    if c == "set_temperature":
        return domain, "set_temperature", {"temperature": p["temperature"]}
    if c == "set_hvac_mode":
        return domain, "set_hvac_mode", {"hvac_mode": p["mode"]}
    if c == "set_mode":
        return (
            (domain, "set_operation_mode", {"operation_mode": p["mode"]})
            if domain == "water_heater"
            else (domain, "set_mode", {"mode": p["mode"]})
        )
    if c == "set_preset":
        return domain, "set_preset_mode", {"preset_mode": p["preset"]}
    if c == "set_fan_speed":
        return domain, "set_percentage", {"percentage": p["percentage"]}
    if c == "set_oscillation":
        return domain, "oscillate", {"oscillating": p["oscillating"]}
    if c == "set_humidity":
        return domain, "set_humidity", {"humidity": p["humidity"]}
    if c == "set_volume":
        return domain, "volume_set", {"volume_level": round(p["volume"] / 100, 2)}
    if c == "set_mute":
        return domain, "volume_mute", {"is_volume_muted": p["muted"]}
    if c == "select_source":
        return domain, "select_source", {"source": p["source"]}
    if c == "select_option":
        return domain, "select_option", {"option": p["option"]}
    if c == "set_value":
        return domain, "set_value", {"value": p["value"]}
    if c == "unlock":
        return domain, "unlock", code
    if c == "open_latch":
        return domain, "open", code
    if c == "alarm_arm":
        return domain, f"alarm_arm_{p['mode']}", code
    if c == "alarm_disarm":
        return domain, "alarm_disarm", code
    raise DeviceError("UNSUPPORTED_COMMAND", f"{c} has no Home Assistant service for {domain}.", status=400)

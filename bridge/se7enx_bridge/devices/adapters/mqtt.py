"""MQTT integration (aiomqtt), server-side. Broker credentials never reach the browser.

Safety rules, enforced here and covered by tests against a real Mosquitto broker:

* SE7ENX publishes **only** to the command topics of configured devices, and to its own
  availability topic (``<base>/<client_id>/availability``, retained, with an LWT "offline").
* Incoming messages are parsed as **state** and are never turned into commands.
* Home Assistant MQTT discovery configs become **proposals**; an administrator must add them.
  Templates are never executed: only ``{{ value_json.key }}`` / ``{{ value }}`` are understood,
  anything else is reported as unsupported.
* Commands are not retained by default (a retained "ON" fires again on every reconnect). A QoS 1
  PUBACK is reported as *delivery*; only a state message from the device confirms a command.
* The topic inspector keeps a bounded, redacted history of messages on subscribed topics.
"""

from __future__ import annotations

import asyncio
import contextlib
import json
import logging
import re
import ssl
import time
from collections import deque
from typing import Any

import aiomqtt

from ...config import Settings
from ...hosts import DeviceHostError, normalize_device_host
from ..model import (
    Capability,
    CommandResult,
    DeviceCommand,
    DeviceConfig,
    DeviceError,
    MqttDevice,
    Near,
    RgbNear,
    expected_state,
    mqtt_filter_valid,
    state_matches,
)
from ..store import ConfigStore, MqttSettings
from .base import DeviceAdapter, IntegrationState, IntegrationStatus, error_info

log = logging.getLogger("se7enx.mqtt")

RECONNECT_DELAYS_S = (1, 2, 5, 10, 30, 60)
CONFIRM_TIMEOUT_S = 5.0
PUBLISH_TIMEOUT_S = 5.0
MAX_PAYLOAD_BYTES = 64 * 1024
INSPECTOR_SIZE = 300
INSPECTOR_PREVIEW = 512
MAX_DISCOVERED = 5000
_SECRET_KEY = re.compile(r"passw|token|secret|key|auth|credential|psk|pin\b", re.IGNORECASE)
_SECRET_TEXT = re.compile(r"(passw\w*|token|secret|api_?key|network_?key)(\s*[=:]\s*)(\S+)", re.IGNORECASE)
_SIMPLE_TEMPLATE = re.compile(
    r"^\{\{\s*value_json(?:\.([A-Za-z0-9_]+)|\[\s*['\"]([^'\"]+)['\"]\s*\])\s*(?:\|\s*(?:int|float|round(?:\(\d\))?|string|lower|upper)\s*)?\}\}$"
)
_RAW_TEMPLATE = re.compile(r"^\{\{\s*value\s*\}\}$")

# Home Assistant MQTT discovery abbreviations used by common firmwares (Zigbee2MQTT, Tasmota, ESPHome).
ABBREVIATIONS = {
    "clrm": "color_mode",
    "sup_clrm": "supported_color_modes",
    "fx_list": "effect_list",
    "min_mirs": "min_mireds",
    "clr_temp_k": "color_temp_kelvin",
    "min_k": "min_kelvin",
    "max_k": "max_kelvin",
    "max_mirs": "max_mireds",
    "avty": "availability",
    "avty_t": "availability_topic",
    "bri_cmd_t": "brightness_command_topic",
    "bri_scl": "brightness_scale",
    "bri_stat_t": "brightness_state_topic",
    "bri_val_tpl": "brightness_value_template",
    "cmd_t": "command_topic",
    "cmd_tpl": "command_template",
    "dev": "device",
    "dev_cla": "device_class",
    "json_attr_t": "json_attributes_topic",
    "name": "name",
    "obj_id": "object_id",
    "pl_avail": "payload_available",
    "pl_cls": "payload_close",
    "pl_not_avail": "payload_not_available",
    "pl_off": "payload_off",
    "pl_on": "payload_on",
    "pl_open": "payload_open",
    "pl_stop": "payload_stop",
    "pos_t": "position_topic",
    "pos_tpl": "position_template",
    "set_pos_t": "set_position_topic",
    "stat_off": "state_off",
    "stat_on": "state_on",
    "stat_t": "state_topic",
    "stat_val_tpl": "state_value_template",
    "t": "topic",
    "uniq_id": "unique_id",
    "unit_of_meas": "unit_of_measurement",
    "val_tpl": "value_template",
}
DEVICE_ABBREVIATIONS = {
    "ids": "identifiers",
    "mf": "manufacturer",
    "mdl": "model",
    "sw": "sw_version",
    "sa": "suggested_area",
}
DISCOVERY_TYPES = {
    "light": "light",
    "switch": "switch",
    "sensor": "sensor",
    "binary_sensor": "sensor",
    "cover": "cover",
}


# =============================================================================== pure helpers


def topic_matches(topic_filter: str, topic: str) -> bool:
    """MQTT filter matching (+ = one level, # = the rest); $-topics never match wildcards at level 0."""
    if topic.startswith("$") and topic_filter[:1] in ("+", "#"):
        return False
    f_levels, t_levels = topic_filter.split("/"), topic.split("/")
    for i, f in enumerate(f_levels):
        if f == "#":
            return True
        if i >= len(t_levels):
            return False
        if f not in ("+", t_levels[i]):
            return False
    return len(f_levels) == len(t_levels)


def template_key(template: Any) -> tuple[str | None, bool]:
    """(json key, supported) for a value template. Templates are never executed."""
    if template in (None, ""):
        return None, True
    if not isinstance(template, str):
        return None, False
    t = template.strip()
    if _RAW_TEMPLATE.match(t):
        return None, True
    m = _SIMPLE_TEMPLATE.match(t)
    if m:
        return m.group(1) or m.group(2), True
    return None, False


def expand_discovery(raw: dict[str, Any]) -> dict[str, Any]:
    """Expand HA discovery abbreviations and the '~' base topic."""
    out: dict[str, Any] = {ABBREVIATIONS.get(k, k): v for k, v in raw.items()}
    if isinstance(out.get("device"), dict):
        out["device"] = {DEVICE_ABBREVIATIONS.get(k, k): v for k, v in out["device"].items()}
    if isinstance(out.get("availability"), list):
        out["availability"] = [
            {ABBREVIATIONS.get(k, k): v for k, v in a.items()} for a in out["availability"] if isinstance(a, dict)
        ]
    base = out.get("~")
    if isinstance(base, str):
        for k, v in list(out.items()):
            if k.endswith("_topic") and isinstance(v, str):
                if v.startswith("~"):
                    out[k] = base + v[1:]
                elif v.endswith("~"):
                    out[k] = v[:-1] + base
        for a in out.get("availability") or []:
            t = a.get("topic")
            if isinstance(t, str) and t.startswith("~"):
                a["topic"] = base + t[1:]
    return out


def _s(v: Any, n: int = 64) -> str | None:
    return str(v)[:n] if isinstance(v, str | int | float) and not isinstance(v, bool) and str(v) else None


def _mireds_range(d: dict[str, Any]) -> tuple[int, int]:
    """Colour temperature range in mireds from min/max_mireds or (kelvin mode) min/max_kelvin."""
    lo, hi = d.get("min_mireds"), d.get("max_mireds")
    if isinstance(d.get("max_kelvin"), int | float) and d["max_kelvin"] > 0:
        lo = round(1e6 / d["max_kelvin"])
    if isinstance(d.get("min_kelvin"), int | float) and d["min_kelvin"] > 0:
        hi = round(1e6 / d["min_kelvin"])
    lo = int(lo) if isinstance(lo, int | float) and 50 <= lo <= 1000 else 153
    hi = int(hi) if isinstance(hi, int | float) and 50 <= hi <= 1000 else 500
    return (lo, hi) if lo < hi else (153, 500)


def _str_modes(d: dict[str, Any]) -> list[str]:
    modes = d.get("supported_color_modes")
    return [m for m in modes if isinstance(m, str)] if isinstance(modes, list) else []


def parse_discovery(topic: str, payload: bytes, prefix: str) -> dict[str, Any] | None:
    """A proposal from one discovery message; {"removed": key} for an empty payload; None if not discovery."""
    rest = topic[len(prefix) + 1 :] if topic.startswith(prefix + "/") else None
    if rest is None or not rest.endswith("/config"):
        return None
    parts = rest.split("/")
    if len(parts) not in (3, 4):
        return None
    component = parts[0]
    if not payload:
        return {"removed": topic}
    try:
        raw = json.loads(payload.decode("utf-8"))
    except (UnicodeDecodeError, ValueError):
        return {"key": topic, "component": component, "supported": False, "reason": "invalid JSON"}
    if not isinstance(raw, dict):
        return {"key": topic, "component": component, "supported": False, "reason": "not an object"}
    d = expand_discovery(raw)
    availability = d.get("availability_topic")
    avail_on, avail_off = d.get("payload_available", "online"), d.get("payload_not_available", "offline")
    if not availability and d.get("availability"):
        first = d["availability"][0]
        availability = first.get("topic")
        avail_on = first.get("payload_available", avail_on)
        avail_off = first.get("payload_not_available", avail_off)
    json_schema = d.get("schema") == "json"
    key, ok = template_key(d.get("state_value_template") or d.get("value_template"))
    if json_schema and key is None:
        key = "state"  # JSON-schema lights report {"state": "ON", "brightness": ...}
    reasons = []
    if component not in DISCOVERY_TYPES:
        reasons.append(f"component '{component}' is not supported yet")
    if not ok:
        reasons.append("value template is not a simple value_json key (templates are never executed)")
    if d.get("command_template"):
        reasons.append("command templates are not supported (read-only)")
    on, off = _s(d.get("payload_on")) or "ON", _s(d.get("payload_off")) or "OFF"
    mismatch = bool(
        (d.get("state_on") and _s(d.get("state_on")) != on) or (d.get("state_off") and _s(d.get("state_off")) != off)
    )
    if mismatch:
        reasons.append("state payloads differ from command payloads (not supported yet)")
    supported = component in DISCOVERY_TYPES and ok and not mismatch
    dev = d.get("device") if isinstance(d.get("device"), dict) else {}
    proposal = {
        "key": topic,
        "component": component,
        "uniqueId": _s(d.get("unique_id"), 128),
        "name": _s(d.get("name"), 64) or _s(dev.get("name"), 64) or parts[-2],
        "deviceClass": _s(d.get("device_class")),
        "unit": _s(d.get("unit_of_measurement"), 12),
        "stateTopic": _s(d.get("state_topic"), 256),
        "commandTopic": None if d.get("command_template") else _s(d.get("command_topic"), 256),
        "availabilityTopic": _s(availability, 256),
        "payloadAvailable": _s(avail_on) or "online",
        "payloadNotAvailable": _s(avail_off) or "offline",
        "payloadOn": on,
        "payloadOff": off,
        "stateJsonKey": key,
        "jsonCommands": json_schema,
        "brightness": bool(d.get("brightness")) if json_schema else bool(d.get("brightness_command_topic")),
        "jsonColor": json_schema
        and (
            any(m in _str_modes(d) for m in ("xy", "hs", "rgb", "rgbw", "rgbww"))
            or bool(d.get("xy") or d.get("hs") or d.get("rgb"))
        ),
        "jsonColorTemp": json_schema and ("color_temp" in _str_modes(d) or bool(d.get("color_temp") is True)),
        "colorTempKelvin": json_schema and d.get("color_temp_kelvin") is True,
        "minMireds": _mireds_range(d)[0],
        "maxMireds": _mireds_range(d)[1],
        "effects": [str(e)[:64] for e in d.get("effect_list", [])[:50] if isinstance(e, str)]
        if d.get("effect")
        else [],
        "brightnessCommandTopic": _s(d.get("brightness_command_topic"), 256),
        "brightnessStateTopic": _s(d.get("brightness_state_topic"), 256),
        "brightnessScale": int(d["brightness_scale"]) if isinstance(d.get("brightness_scale"), int) else 255,
        "positionStateTopic": _s(d.get("position_topic"), 256),
        "positionCommandTopic": _s(d.get("set_position_topic"), 256),
        "payloadOpen": _s(d.get("payload_open")) or "OPEN",
        "payloadClose": _s(d.get("payload_close")) or "CLOSE",
        "payloadStop": _s(d.get("payload_stop")),
        "binary": component == "binary_sensor",
        "suggestedType": DISCOVERY_TYPES.get(component),
        "device": {
            "name": _s(dev.get("name")),
            "manufacturer": _s(dev.get("manufacturer")),
            "model": _s(dev.get("model")),
        },
        "supported": supported,
        "reason": "; ".join(reasons) or None,
    }
    return proposal


def xy_to_rgb(x: float, y: float) -> list[int] | None:
    """CIE 1931 xy -> sRGB (full brightness), for lights that only report xy (e.g. Zigbee2MQTT)."""
    if y <= 0 or x < 0 or x + y > 1.0001:
        return None
    big_x, big_y, big_z = x / y, 1.0, (1.0 - x - y) / y
    lin = (
        big_x * 3.2406 - big_y * 1.5372 - big_z * 0.4986,
        -big_x * 0.9689 + big_y * 1.8758 + big_z * 0.0415,
        big_x * 0.0557 - big_y * 0.2040 + big_z * 1.0570,
    )
    m = max(max(lin), 1e-9)

    def gamma(c: float) -> float:
        c = max(0.0, c / m)
        return 12.92 * c if c <= 0.0031308 else 1.055 * c ** (1 / 2.4) - 0.055

    return [round(min(1.0, gamma(c)) * 255) for c in lin]


def constraints_for(d: MqttDevice) -> dict[str, Any]:
    out: dict[str, Any] = {}
    if d.type != "light":
        return out
    if d.json_color_temp:
        out["colorTemp"] = {"min": round(1e6 / d.max_mireds), "max": round(1e6 / d.min_mireds), "unit": "K"}
    if d.effects:
        out["effects"] = list(d.effects)
    dimmable = bool(d.brightness_command_topic or (d.json_commands and d.brightness_json_key))
    out["lightKind"] = (
        "rgbcct"
        if d.json_color and d.json_color_temp
        else "rgb"
        if d.json_color
        else "ct"
        if d.json_color_temp
        else "dimmable"
        if dimmable
        else "onoff"
    )
    return out


def _json_path(data: Any, path: str) -> Any:
    for part in path.split("."):
        if not isinstance(data, dict) or part not in data:
            return None
        data = data[part]
    return data


def _decode(payload: bytes) -> str:
    return payload[:MAX_PAYLOAD_BYTES].decode("utf-8", errors="replace").strip()


def _number(v: Any) -> float | None:
    if isinstance(v, bool):
        return None
    if isinstance(v, int | float):
        return float(v)
    try:
        return float(str(v).strip())
    except (TypeError, ValueError):
        return None


def _parse_colour(device: MqttDevice, data: dict[str, Any]) -> dict[str, Any]:
    """Colour fragment of a JSON light state: rgb (or xy -> approximate rgb), colour temperature, mode."""
    out: dict[str, Any] = {}
    color = data.get("color")
    if device.json_color and isinstance(color, dict):
        if all(isinstance(color.get(k), int | float) and not isinstance(color.get(k), bool) for k in "rgb"):
            out["rgb"] = [max(0, min(255, round(color[k]))) for k in "rgb"]
        elif isinstance(color.get("x"), int | float) and isinstance(color.get("y"), int | float):
            rgb = xy_to_rgb(float(color["x"]), float(color["y"]))
            if rgb:
                out["rgb"] = rgb
    ct = _number(data.get("color_temp"))
    if device.json_color_temp and ct and ct > 0:
        out["colorTempK"] = round(ct) if device.color_temp_kelvin else round(1e6 / ct)
    if (device.json_color or device.json_color_temp) and isinstance(data.get("color_mode"), str):
        out["colorMode"] = data["color_mode"][:32]
    if device.effects and isinstance(data.get("effect"), str):
        out["effect"] = data["effect"][:64]
    return out


def parse_state(device: MqttDevice, topic: str, payload: bytes) -> dict[str, Any]:
    """Reported-state fragment from one message on one of the device's state topics."""
    text = _decode(payload)
    data: Any = None
    if (
        device.state_json_key
        or device.brightness_json_key
        or device.position_json_key
        or device.json_color
        or device.json_color_temp
    ):
        with contextlib.suppress(ValueError):
            data = json.loads(text)
    out: dict[str, Any] = {}

    def onoff(value: Any) -> bool | None:
        v = str(value).strip() if value is not None else None
        if v is None:
            return None
        if v in (device.payload_on,) or v.lower() == device.payload_on.lower():
            return True
        if v in (device.payload_off,) or v.lower() == device.payload_off.lower():
            return False
        return None

    if topic == device.state_topic:
        value: Any = _json_path(data, device.state_json_key) if device.state_json_key else text
        if device.type in ("switch", "outlet", "light"):
            on = onoff(value)
            if on is not None:
                out["on"] = on
        elif device.type == "sensor":
            if device.binary:
                on = onoff(value)
                if on is not None:
                    out["on"] = on
            elif value is not None:
                n = _number(value)
                out["value"] = n if n is not None else str(value)[:255]
                if device.unit:
                    out["unit"] = device.unit
        elif device.type == "cover" and value is not None:
            v = str(value).strip().lower()
            if v in ("open", "opening", "closed", "closing", "stopped"):
                out["coverState"] = v
                out["moving"] = v if v in ("opening", "closing") else "stopped"
        if device.brightness_json_key and isinstance(data, dict):
            b = _number(_json_path(data, device.brightness_json_key))
            if b is not None:
                out["brightness"] = max(0, min(100, round(b * 100 / device.brightness_scale)))
        if device.position_json_key and isinstance(data, dict):
            p = _number(_json_path(data, device.position_json_key))
            if p is not None:
                out["position"] = max(0, min(100, round(p)))
        if (
            out.get("on") is False
            and device.type == "light"
            and (device.brightness_json_key or device.brightness_state_topic)
        ):
            out["brightness"] = 0
        if device.type == "light" and isinstance(data, dict):
            out.update(_parse_colour(device, data))
    if topic == device.brightness_state_topic:
        b = _number(text)
        if b is not None:
            out["brightness"] = max(0, min(100, round(b * 100 / device.brightness_scale)))
    if topic == device.position_state_topic:
        p = _number(text)
        if p is not None:
            out["position"] = max(0, min(100, round(p)))
    return out


def redact(payload: bytes) -> str:
    text = _decode(payload)
    try:
        data = json.loads(text)
    except ValueError:
        return _SECRET_TEXT.sub(lambda m: f"{m.group(1)}{m.group(2)}***", text)[:INSPECTOR_PREVIEW]

    def clean(v: Any, depth: int = 0) -> Any:
        if depth > 6:
            return "…"
        if isinstance(v, dict):
            return {k: ("***" if _SECRET_KEY.search(str(k)) else clean(x, depth + 1)) for k, x in v.items()}
        if isinstance(v, list):
            return [clean(x, depth + 1) for x in v[:50]]
        return v

    return json.dumps(clean(data), ensure_ascii=False, separators=(",", ":"))[:INSPECTOR_PREVIEW]


def capabilities_for(d: MqttDevice) -> frozenset[Capability]:
    caps: set[Capability] = set()
    if d.type in ("switch", "outlet", "light") and d.command_topic:
        caps.add(Capability.ON_OFF)
        if d.type == "light" and (d.brightness_command_topic or (d.json_commands and d.brightness_json_key)):
            caps.add(Capability.BRIGHTNESS)
        if d.type == "light" and d.json_commands:
            if d.json_color:
                caps.add(Capability.COLOR)
            if d.json_color_temp:
                caps.add(Capability.COLOR_TEMP)
            if d.effects:
                caps.add(Capability.EFFECT)
    elif d.type == "cover":
        if d.command_topic:
            caps.add(Capability.OPEN_CLOSE)
            if d.payload_stop:
                caps.add(Capability.STOP)
        if d.position_command_topic:
            caps.add(Capability.POSITION)
    elif d.type == "sensor":
        caps.add(Capability.BINARY if d.binary else Capability.VALUE)
    return frozenset(caps)


def publishes_for(d: MqttDevice, cmd: DeviceCommand, reported: dict[str, Any]) -> list[tuple[str, str]]:
    """(topic, payload) pairs for a command; only the device's own command topics are ever used."""
    c, p = cmd.command, cmd.params

    def onoff(on: bool) -> tuple[str, str]:
        assert d.command_topic
        value = d.payload_on if on else d.payload_off
        return (d.command_topic, json.dumps({"state": value}) if d.json_commands else value)

    if c in ("turn_on", "turn_off"):
        return [onoff(c == "turn_on")]
    if c == "toggle":
        if not isinstance(reported.get("on"), bool):
            raise DeviceError(
                "STATE_UNKNOWN",
                f"The current state of {d.name} is not known, so it cannot be toggled.",
                hint="Use on or off, or wait for the device to publish its state.",
                status=409,
            )
        return [onoff(not reported["on"])]
    if c == "set_brightness":
        b = p["brightness"]
        if b == 0:
            return [onoff(False)]
        level = max(1, round(b * d.brightness_scale / 100))
        if d.json_commands:
            assert d.command_topic
            return [(d.command_topic, json.dumps({"state": d.payload_on, "brightness": level}))]
        assert d.brightness_command_topic
        return [(d.brightness_command_topic, str(level))]
    if c in ("set_color", "set_color_temp", "set_effect"):
        assert d.command_topic and d.json_commands
        if c == "set_color":
            r, g, b = p["rgb"]
            body: dict[str, Any] = {"state": d.payload_on, "color": {"r": r, "g": g, "b": b}}
        elif c == "set_color_temp":
            mireds = max(d.min_mireds, min(d.max_mireds, round(1e6 / p["kelvin"])))
            value = round(1e6 / mireds) if d.color_temp_kelvin else mireds
            body = {"state": d.payload_on, "color_temp": value}
        else:
            body = {"effect": p["effect"]}
        return [(d.command_topic, json.dumps(body))]
    if c in ("open", "close", "stop"):
        assert d.command_topic
        payload = {"open": d.payload_open, "close": d.payload_close, "stop": d.payload_stop}[c]
        assert payload is not None
        return [(d.command_topic, payload)]
    if c == "set_position":
        assert d.position_command_topic
        return [(d.position_command_topic, str(p["position"]))]
    raise DeviceError("UNSUPPORTED_COMMAND", f"{c} is not supported by MQTT devices.", status=400)


# =============================================================================== adapter


class MqttAdapter(DeviceAdapter):
    integration = "mqtt"

    def __init__(self, callbacks: Any, settings: Settings, store: ConfigStore) -> None:
        super().__init__(callbacks)
        self.settings = settings
        self.store = store
        self._task: asyncio.Task[None] | None = None
        self._client: aiomqtt.Client | None = None
        self._devices: dict[str, MqttDevice] = {}
        self._by_topic: dict[str, list[str]] = {}
        self._subscribed: set[str] = set()
        self._waiters: dict[str, list[tuple[dict[str, Any], asyncio.Future[bool]]]] = {}
        self._reported: dict[str, dict[str, Any]] = {}
        self._discovered: dict[str, dict[str, Any]] = {}
        self._inspector: deque[dict[str, Any]] = deque(maxlen=INSPECTOR_SIZE)
        self._reconfigured = asyncio.Event()
        self._state: IntegrationState = "not_configured"
        self._detail = "MQTT is not configured"
        self._last_success: float | None = None
        self._last_error: dict[str, str] | None = None
        self._messages = 0

    # ------------------------------------------------------------------ configuration

    @property
    def cfg(self) -> MqttSettings:
        return self.store.config.mqtt

    def availability_topic(self) -> str:
        return f"{self.cfg.base_topic}/{self.cfg.client_id}/availability"

    def config_json(self) -> dict[str, Any]:
        c = self.cfg
        return {
            "host": c.host,
            "port": c.port,
            "tls": c.tls,
            "tlsInsecure": c.tls_insecure,
            "username": c.username,
            "passwordStored": self.store.mqtt_password() is not None,
            "clientId": c.client_id,
            "keepaliveS": c.keepalive_s,
            "discovery": c.discovery,
            "discoveryPrefix": c.discovery_prefix,
            "baseTopic": c.base_topic,
            "inspectorFilters": list(c.inspector_filters),
            "availabilityTopic": self.availability_topic(),
        }

    @staticmethod
    def validate_settings(new: MqttSettings) -> MqttSettings:
        if new.host:
            try:
                new = new.model_copy(update={"host": normalize_device_host(new.host)})
            except DeviceHostError as err:
                raise DeviceError("VALIDATION_ERROR", f"MQTT broker host: {err.message}", status=422) from err
        bad = [f for f in new.inspector_filters if not mqtt_filter_valid(f)]
        if bad:
            raise DeviceError("VALIDATION_ERROR", f"Invalid MQTT topic filter(s): {', '.join(bad)}", status=422)
        return new

    async def configure(self, new: MqttSettings, password: str | None, clear_password: bool = False) -> None:
        self.store.config.mqtt = self.validate_settings(new)
        if clear_password:
            self.store.set_mqtt_password(None)
        elif password:
            self.store.set_mqtt_password(password)
        self.store.save()
        await self._restart()

    async def unconfigure(self) -> None:
        self.store.config.mqtt = MqttSettings()
        self.store.set_mqtt_password(None)
        self.store.save()
        self._discovered.clear()
        await self._restart()

    async def _restart(self) -> None:
        self._reconfigured.set()

    # ------------------------------------------------------------------ lifecycle

    async def start(self) -> None:
        self._task = asyncio.create_task(self._supervise(), name="mqtt-supervisor")

    async def stop(self) -> None:
        if self._task is not None:
            self._task.cancel()
            with contextlib.suppress(asyncio.CancelledError, Exception):
                await self._task

    def _set(self, state: IntegrationState, detail: str, error: dict[str, str] | None = None) -> None:
        self._state, self._detail = state, detail
        if error is not None:
            self._last_error = error
        elif state == "connected":
            self._last_error = None
        self.cb.integration_changed(self.integration)

    def _mark_devices(self, status: str, error: dict[str, str] | None) -> None:
        for dev_id in self._devices:
            self.cb.device_connection(dev_id, status, error)  # type: ignore[arg-type]

    def _client_kwargs(self, c: MqttSettings, password: str | None) -> dict[str, Any]:
        kwargs: dict[str, Any] = {
            "hostname": c.host,
            "port": c.port,
            "identifier": c.client_id,
            "keepalive": c.keepalive_s,
            "timeout": 10,
            "will": aiomqtt.Will(self.availability_topic(), "offline", qos=1, retain=True),
        }
        if c.username:
            kwargs["username"] = c.username
            kwargs["password"] = password
        if c.tls:
            ctx = ssl.create_default_context()
            if c.tls_insecure:  # explicitly allowed by the operator (self-signed LAN broker)
                ctx.check_hostname = False
                ctx.verify_mode = ssl.CERT_NONE
            kwargs["tls_context"] = ctx
        return kwargs

    async def _supervise(self) -> None:
        attempt = 0
        while True:
            c = self.cfg
            if not c.host:
                self._set("not_configured", "MQTT broker is not configured")
                self._mark_devices("error", error_info("MQTT_NOT_CONFIGURED", "MQTT broker is not configured"))
                await self._wait_reconfigured(None)
                attempt = 0
                continue
            self._set("connecting", f"Connecting to {c.host}:{c.port}")
            started = time.monotonic()
            try:
                await self._session(c, self.store.mqtt_password())
            except aiomqtt.MqttCodeError as err:
                auth = getattr(err, "rc", None) in (4, 5, 134, 135)
                code = "MQTT_AUTH_FAILED" if auth else "MQTT_ERROR"
                e = error_info(code, f"MQTT broker refused the connection: {err}")
                self._set("auth_failed" if auth else "disconnected", e["message"], e)
                self._mark_devices("unauthorized" if auth else "offline", e)
                if auth:
                    await self._wait_reconfigured(None)  # never hammer a broker with bad credentials
                    attempt = 0
                    continue
            except (aiomqtt.MqttError, OSError, TimeoutError, ssl.SSLError) as err:
                e = error_info("MQTT_UNREACHABLE", f"Cannot reach the MQTT broker at {c.host}:{c.port}: {err}"[:240])
                self._set("disconnected", e["message"], e)
                self._mark_devices("offline", e)
            except _Reconfigure:
                attempt = 0
                continue
            if time.monotonic() - started > 60:
                attempt = 0
            delay = RECONNECT_DELAYS_S[min(attempt, len(RECONNECT_DELAYS_S) - 1)]
            attempt += 1
            await self._wait_reconfigured(delay)

    async def _wait_reconfigured(self, wait_s: float | None) -> None:
        with contextlib.suppress(TimeoutError):
            await asyncio.wait_for(self._reconfigured.wait(), timeout=wait_s)
        self._reconfigured.clear()

    async def _session(self, c: MqttSettings, password: str | None) -> None:
        async with aiomqtt.Client(**self._client_kwargs(c, password)) as client:
            self._client = client
            self._subscribed = set()
            try:
                await client.publish(self.availability_topic(), "online", qos=1, retain=True)
                await self._sync_subscriptions()
                self._last_success = time.time()
                self._set("connected", f"Connected to MQTT broker {c.host}:{c.port}")
                for dev_id, d in self._devices.items():
                    self.cb.device_connection(
                        dev_id,
                        "online" if not d.availability_topic else "unknown",
                        capabilities=capabilities_for(d),
                        constraints=constraints_for(d),
                    )
                reader = asyncio.create_task(self._read(client))
                reconf = asyncio.create_task(self._reconfigured.wait())
                try:
                    done, _pending = await asyncio.wait({reader, reconf}, return_when=asyncio.FIRST_COMPLETED)
                finally:
                    # also when this session is cancelled (hub shutdown): stop and observe both tasks
                    # BEFORE the client disconnects, so no reader error is left unretrieved
                    for t in (reader, reconf):
                        if not t.done():
                            t.cancel()
                    for t in (reader, reconf):
                        with contextlib.suppress(asyncio.CancelledError, Exception):
                            await t
                if reconf in done:
                    self._reconfigured.clear()
                    with contextlib.suppress(Exception):
                        await client.publish(self.availability_topic(), "offline", qos=1, retain=True)
                    raise _Reconfigure
                reader.result()  # re-raise the reader's error
            finally:
                self._client = None
                self._subscribed = set()

    async def _read(self, client: aiomqtt.Client) -> None:
        async for message in client.messages:
            payload = message.payload if isinstance(message.payload, bytes) else str(message.payload or "").encode()
            self._on_message(message.topic.value, payload, bool(message.retain))

    def _desired_filters(self) -> set[str]:
        want = set(self._by_topic)
        if self.cfg.discovery:
            want |= {f"{self.cfg.discovery_prefix}/+/+/config", f"{self.cfg.discovery_prefix}/+/+/+/config"}
        want |= {f for f in self.cfg.inspector_filters if mqtt_filter_valid(f)}
        return want

    async def _sync_subscriptions(self) -> None:
        client = self._client
        if client is None:
            return
        want = self._desired_filters()
        for f in sorted(want - self._subscribed):
            await client.subscribe(f, qos=1)
            self._subscribed.add(f)
        for f in sorted(self._subscribed - want):
            with contextlib.suppress(aiomqtt.MqttError):
                await client.unsubscribe(f)
            self._subscribed.discard(f)

    # ------------------------------------------------------------------ messages (state only)

    def _on_message(self, topic: str, payload: bytes, retained: bool) -> None:
        self._messages += 1
        self._last_success = time.time()
        kind = "device" if topic in self._by_topic else "inspect"
        prefix = self.cfg.discovery_prefix
        if self.cfg.discovery and topic.startswith(prefix + "/") and topic.endswith("/config"):
            kind = "discovery"
            proposal = parse_discovery(topic, payload, prefix)
            if proposal is not None:
                if "removed" in proposal:
                    self._discovered.pop(proposal["removed"], None)
                elif len(self._discovered) < MAX_DISCOVERED or topic in self._discovered:
                    self._discovered[topic] = proposal
        self._inspector.append(
            {
                "at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                "topic": topic[:256],
                "retained": retained,
                "bytes": len(payload),
                "kind": kind,
                "payload": redact(payload),
            }
        )
        for dev_id in self._by_topic.get(topic, []):
            d = self._devices.get(dev_id)
            if d is None:
                continue
            if topic == d.availability_topic:
                text = _decode(payload)
                if text == d.payload_available:
                    self.cb.device_connection(dev_id, "online", capabilities=capabilities_for(d))
                elif text == d.payload_not_available:
                    self.cb.device_connection(
                        dev_id, "unavailable", error_info("MQTT_DEVICE_OFFLINE", f"{d.name} reports '{text}'")
                    )
                continue
            reported = parse_state(d, topic, payload)
            if not reported:
                continue
            if not d.availability_topic:
                self.cb.device_connection(dev_id, "online", capabilities=capabilities_for(d))
            merged = {**self._reported.get(dev_id, {}), **reported}
            self._reported[dev_id] = merged
            self.cb.device_state(dev_id, reported, "event")
            for want, fut in self._waiters.get(dev_id, []):
                if not fut.done() and state_matches(want, merged):
                    fut.set_result(True)

    # ------------------------------------------------------------------ devices

    def capabilities(self, device: DeviceConfig) -> frozenset[Capability]:
        assert isinstance(device, MqttDevice)
        return capabilities_for(device)

    def validate_command(self, device: DeviceConfig, cmd: DeviceCommand) -> None:
        assert isinstance(device, MqttDevice)
        k = constraints_for(device)
        if cmd.command == "set_color_temp" and "colorTemp" in k:
            lo, hi = k["colorTemp"]["min"], k["colorTemp"]["max"]
            if not lo <= cmd.params["kelvin"] <= hi:
                raise DeviceError("COMMAND_OUT_OF_RANGE", f"{device.name} accepts {lo}-{hi} K.", status=422)
        if cmd.command == "set_effect" and cmd.params["effect"] not in device.effects:
            raise DeviceError(
                "COMMAND_OUT_OF_RANGE", f"Effect {cmd.params['effect']!r} is not offered by {device.name}.", status=422
            )

    def expected(self, device: DeviceConfig, cmd: DeviceCommand, current: dict[str, Any]) -> dict[str, Any]:
        if cmd.command == "set_color":
            return {"rgb": RgbNear(tuple(cmd.params["rgb"]))}
        if cmd.command == "set_color_temp":
            return {"colorTempK": Near(cmd.params["kelvin"], max(60.0, cmd.params["kelvin"] * 0.03))}
        return expected_state(cmd, current)

    async def sync(self, devices: list[DeviceConfig]) -> None:
        self._devices = {d.id: d for d in devices if isinstance(d, MqttDevice)}
        self._by_topic = {}
        for d in self._devices.values():
            for t in d.subscribe_topics():
                self._by_topic.setdefault(t, []).append(d.id)
        for dev_id in list(self._reported):
            if dev_id not in self._devices:
                self._reported.pop(dev_id, None)
        if self._client is not None:
            with contextlib.suppress(aiomqtt.MqttError):
                await self._sync_subscriptions()
            for dev_id, d in self._devices.items():
                self.cb.device_connection(
                    dev_id,
                    "online" if not d.availability_topic else "unknown",
                    capabilities=capabilities_for(d),
                    constraints=constraints_for(d),
                )
        else:
            status = {"auth_failed": "unauthorized", "not_configured": "error"}.get(self._state, "offline")
            self._mark_devices(status, self._last_error)

    async def execute(self, device: DeviceConfig, cmd: DeviceCommand) -> CommandResult:
        assert isinstance(device, MqttDevice)
        client = self._client
        if client is None:
            raise DeviceError("MQTT_NOT_CONNECTED", "The MQTT broker is not connected.", hint=self._detail, status=503)
        current = self._reported.get(device.id, {})
        pubs = publishes_for(device, cmd, current)
        allowed = device.publish_topics()
        if any(t not in allowed for t, _ in pubs):  # defence in depth: never publish elsewhere
            raise DeviceError(
                "MQTT_TOPIC_REFUSED", "Refused to publish outside the device's command topics.", status=500
            )
        want = self.expected(device, cmd, current) if device.state_topic or device.brightness_state_topic else {}
        fut: asyncio.Future[bool] | None = None
        if want:
            fut = asyncio.get_running_loop().create_future()
            self._waiters.setdefault(device.id, []).append((want, fut))
        try:
            for topic, payload in pubs:
                try:
                    await asyncio.wait_for(
                        client.publish(topic, payload, qos=device.qos, retain=device.retain_commands),
                        timeout=PUBLISH_TIMEOUT_S,
                    )
                except (aiomqtt.MqttError, TimeoutError) as err:
                    raise DeviceError(
                        "MQTT_PUBLISH_FAILED", f"Publishing to {topic} failed: {err}"[:200], status=502
                    ) from err
            delivery = "mqtt_puback" if device.qos else "mqtt_sent"
            if fut is None:
                return CommandResult(
                    "accepted",
                    delivery,
                    "Published; this device has no state topic, so the result cannot be confirmed.",
                )
            try:
                await asyncio.wait_for(asyncio.shield(fut), timeout=CONFIRM_TIMEOUT_S)
                return CommandResult("confirmed", delivery, "The device published the new state.")
            except TimeoutError:
                return CommandResult(
                    "accepted", delivery, "Published, but the device has not reported the new state yet."
                )
        finally:
            if fut is not None:
                self._waiters[device.id] = [w for w in self._waiters.get(device.id, []) if w[1] is not fut]
                if not fut.done():
                    fut.cancel()

    # ------------------------------------------------------------------ API helpers

    def discovered(self) -> list[dict[str, Any]]:
        adopted = {d.discovery_id for d in self._devices.values() if d.discovery_id}
        out = []
        for p in sorted(self._discovered.values(), key=lambda x: (x.get("component") or "", x.get("name") or "")):
            out.append({**p, "added": bool(p.get("uniqueId")) and p.get("uniqueId") in adopted})
        return out

    def proposal(self, key: str) -> dict[str, Any] | None:
        return self._discovered.get(key)

    def inspector(self, limit: int = 100) -> list[dict[str, Any]]:
        return list(self._inspector)[-limit:][::-1]

    async def test(self, c: MqttSettings, password: str | None) -> dict[str, Any]:
        c = self.validate_settings(c)
        if not c.host:
            raise DeviceError("MQTT_NOT_CONFIGURED", "Enter the broker host.", status=400)
        kwargs = self._client_kwargs(c, password)
        kwargs["identifier"] = f"{c.client_id}-test"
        kwargs.pop("will", None)
        try:
            async with asyncio.timeout(12), aiomqtt.Client(**kwargs):
                pass
        except aiomqtt.MqttCodeError as err:
            raise DeviceError(
                "MQTT_AUTH_FAILED" if getattr(err, "rc", None) in (4, 5, 134, 135) else "MQTT_ERROR",
                f"The broker refused the connection: {err}",
                status=400,
            ) from err
        except (aiomqtt.MqttError, OSError, TimeoutError, ssl.SSLError) as err:
            raise DeviceError(
                "MQTT_UNREACHABLE", f"Cannot reach the MQTT broker at {c.host}:{c.port}: {err}"[:240], status=502
            ) from err
        return {"ok": True, "detail": f"Connected to {c.host}:{c.port}" + (" over TLS" if c.tls else "")}

    def status(self) -> IntegrationStatus:
        return IntegrationStatus(
            "mqtt",
            self._state,
            self._detail,
            self._last_success,
            self._last_error,
            {
                "host": self.cfg.host,
                "port": self.cfg.port,
                "tls": self.cfg.tls,
                "messages": self._messages,
                "discovered": len(self._discovered),
                "subscriptions": len(self._subscribed),
            },
        )


class _Reconfigure(Exception):
    """Internal: the configuration changed; reconnect immediately."""

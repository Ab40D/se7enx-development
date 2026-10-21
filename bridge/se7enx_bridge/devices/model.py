"""Unified device model shared by every integration (simulated, Shelly, Home Assistant, KNX).

A device is described by a validated *configuration* (persisted, contains no secrets) and a
*runtime* record (connection status, reported vs requested state, detected capabilities).
Commands are derived from capabilities, so a device only offers what it actually supports.

Conventions (identical for every integration):
* ``brightness`` and ``position`` are integers 0-100 (percent).
* ``position``: 0 = fully closed, 100 = fully open. Adapters convert where a protocol differs
  (KNX usually uses 0 % = open).
* ``power`` is in W and ``energy`` in Wh.
"""

from __future__ import annotations

import math
import re
from dataclasses import dataclass, field
from enum import StrEnum
from typing import Annotated, Any, Literal

from pydantic import AfterValidator, BaseModel, ConfigDict, Field, field_validator, model_validator
from pydantic.alias_generators import to_camel

from ..group_address import GroupAddressError, parse_group_address
from ..hosts import DeviceHostError, normalize_device_host

DEVICE_ID_PATTERN = r"^[a-z0-9][a-z0-9-]{0,47}$"
ENTITY_ID_PATTERN = r"^[a-z_]+\.[a-z0-9_]+$"
_CONTROL_CHARS = re.compile(r"[\x00-\x1f\x7f]")


class Capability(StrEnum):
    # --- control
    ON_OFF = "on_off"
    BRIGHTNESS = "brightness"  # absolute level 0-100 %
    DIM_RELATIVE = "dim_relative"  # start/stop dimming up or down
    COLOR_TEMP = "color_temp"  # white colour temperature in kelvin (range in constraints)
    COLOR = "color"  # RGB colour
    EFFECT = "effect"  # one of constraints.effects
    WHITE = "white"  # dedicated white mode (RGBW/RGB+CCT lights)
    OPEN_CLOSE = "open_close"
    POSITION = "position"  # absolute position 0 (closed) - 100 (open)
    STOP = "stop"
    TILT = "tilt"  # open/close the slats of a blind
    TILT_POSITION = "tilt_position"  # absolute slat position 0-100
    TARGET_TEMPERATURE = "target_temperature"  # setpoint (range/step/unit in constraints)
    HVAC_MODE = "hvac_mode"  # one of constraints.hvacModes
    PRESET = "preset"  # one of constraints.presetModes
    FAN_SPEED = "fan_speed"  # 0-100 %, constraints.speedStep
    OSCILLATE = "oscillate"
    TARGET_HUMIDITY = "target_humidity"
    MODE = "mode"  # one of constraints.modes (humidifier mode, water-heater operation mode)
    LOCK = "lock"  # lock / unlock (unlock is security-sensitive)
    LOCK_OPEN = "lock_open"  # open the latch (security-sensitive)
    PRESS = "press"  # stateless button
    ACTIVATE = "activate"  # scene or script
    TRIGGER = "trigger"  # run an automation's actions
    MEDIA_PLAYBACK = "media_playback"  # play / pause
    MEDIA_STOP = "media_stop"
    MEDIA_TRACK = "media_track"  # next / previous
    VOLUME = "volume"  # 0-100 %
    MUTE = "mute"
    SOURCE = "source"  # one of constraints.sources
    SELECT = "select"  # one of constraints.options
    NUMBER = "number"  # value within constraints.min/max/step
    START = "start"  # vacuum / lawn mower
    PAUSE = "pause"
    RETURN_HOME = "return_home"
    ALARM_ARM = "alarm_arm"  # security-sensitive
    ALARM_DISARM = "alarm_disarm"  # security-sensitive
    # --- readings (read-only)
    POWER = "power"
    ENERGY = "energy"
    TEMPERATURE = "temperature"
    HUMIDITY = "humidity"
    ILLUMINANCE = "illuminance"
    VALUE = "value"  # generic numeric reading with a unit
    BINARY = "binary"  # generic on/off reading (read-only)
    TEXT = "text"  # textual state (read-only)


COMMAND_CAPABILITY: dict[str, Capability] = {
    "turn_on": Capability.ON_OFF,
    "turn_off": Capability.ON_OFF,
    "toggle": Capability.ON_OFF,
    "set_brightness": Capability.BRIGHTNESS,
    "adjust_brightness": Capability.BRIGHTNESS,  # relative change, resolved by the hub against reported brightness
    "dim": Capability.DIM_RELATIVE,
    "set_color_temp": Capability.COLOR_TEMP,
    "set_color": Capability.COLOR,
    "set_effect": Capability.EFFECT,
    "set_white": Capability.WHITE,
    "open": Capability.OPEN_CLOSE,
    "close": Capability.OPEN_CLOSE,
    "stop": Capability.STOP,
    "set_position": Capability.POSITION,
    "open_tilt": Capability.TILT,
    "close_tilt": Capability.TILT,
    "set_tilt": Capability.TILT_POSITION,
    "set_temperature": Capability.TARGET_TEMPERATURE,
    "set_hvac_mode": Capability.HVAC_MODE,
    "set_preset": Capability.PRESET,
    "set_fan_speed": Capability.FAN_SPEED,
    "set_oscillation": Capability.OSCILLATE,
    "set_humidity": Capability.TARGET_HUMIDITY,
    "set_mode": Capability.MODE,
    "lock": Capability.LOCK,
    "unlock": Capability.LOCK,
    "open_latch": Capability.LOCK_OPEN,
    "press": Capability.PRESS,
    "activate": Capability.ACTIVATE,
    "trigger": Capability.TRIGGER,
    "media_play": Capability.MEDIA_PLAYBACK,
    "media_pause": Capability.MEDIA_PLAYBACK,
    "media_stop": Capability.MEDIA_STOP,
    "media_next": Capability.MEDIA_TRACK,
    "media_previous": Capability.MEDIA_TRACK,
    "set_volume": Capability.VOLUME,
    "set_mute": Capability.MUTE,
    "select_source": Capability.SOURCE,
    "select_option": Capability.SELECT,
    "set_value": Capability.NUMBER,
    "start": Capability.START,
    "pause": Capability.PAUSE,
    "return_home": Capability.RETURN_HOME,
    "alarm_arm": Capability.ALARM_ARM,
    "alarm_disarm": Capability.ALARM_DISARM,
}

READ_ONLY_TYPES = ("sensor", "camera", "update", "generic")


def commands_for(capabilities: frozenset[Capability] | set[Capability]) -> list[str]:
    return [cmd for cmd, cap in COMMAND_CAPABILITY.items() if cap in capabilities]


DeviceType = Literal[
    "light",
    "switch",
    "outlet",
    "cover",
    "sensor",
    "fan",
    "climate",
    "lock",
    "media_player",
    "scene",
    "script",
    "automation",
    "button",
    "number",
    "select",
    "vacuum",
    "lawn_mower",
    "valve",
    "alarm",
    "water_heater",
    "humidifier",
    "siren",
    "camera",
    "update",
    "generic",  # an entity whose domain has no capability mapping yet: shown read-only, never dropped
]
CommandName = Literal[
    "turn_on",
    "turn_off",
    "toggle",
    "set_brightness",
    "adjust_brightness",
    "dim",
    "set_color_temp",
    "set_color",
    "set_effect",
    "set_white",
    "open",
    "close",
    "stop",
    "set_position",
    "open_tilt",
    "close_tilt",
    "set_tilt",
    "set_temperature",
    "set_hvac_mode",
    "set_preset",
    "set_fan_speed",
    "set_oscillation",
    "set_humidity",
    "set_mode",
    "lock",
    "unlock",
    "open_latch",
    "press",
    "activate",
    "trigger",
    "media_play",
    "media_pause",
    "media_stop",
    "media_next",
    "media_previous",
    "set_volume",
    "set_mute",
    "select_source",
    "select_option",
    "set_value",
    "start",
    "pause",
    "return_home",
    "alarm_arm",
    "alarm_disarm",
]
CommandSource = Literal["manual", "lamp", "keyboard", "gesture", "voice", "test", "assistant", "automation", "scene"]


class ApiModel(BaseModel):
    """camelCase on the wire, snake_case in Python, unknown fields refused."""

    model_config = ConfigDict(extra="forbid", alias_generator=to_camel, populate_by_name=True)


def _clean_text(value: str) -> str:
    v = value.strip()
    if _CONTROL_CHARS.search(v):
        raise ValueError("must not contain control characters")
    if not v:
        raise ValueError("must not be empty")
    return v


def _canonical_ga(value: str) -> str:
    try:
        return parse_group_address(value).canonical
    except GroupAddressError as err:
        raise ValueError(err.message) from err


GroupAddressStr = Annotated[str, Field(max_length=16), AfterValidator(_canonical_ga)]
Tag = Annotated[str, Field(min_length=1, max_length=24), AfterValidator(_clean_text)]


class DeviceMetadata(ApiModel):
    # Free-text room label (legacy, kept for display). New: roomId references the building model.
    room: Annotated[str, AfterValidator(_clean_text)] | None = Field(default=None, max_length=48)
    room_id: str | None = Field(default=None, pattern=r"^room-[0-9a-f]{8}$")
    tags: list[Tag] = Field(default_factory=list, max_length=10)
    # The same physical device exposed through another integration (e.g. a Shelly that is also an
    # HA entity). Linked devices are flagged in the UI instead of being merged silently.
    linked_to: str | None = Field(default=None, pattern=DEVICE_ID_PATTERN)


class _DeviceBase(ApiModel):
    id: str = Field(pattern=DEVICE_ID_PATTERN)
    name: Annotated[str, AfterValidator(_clean_text)] = Field(min_length=1, max_length=64)
    type: DeviceType
    # Real devices start with control disabled; enabling requires an explicit acknowledgement.
    control_enabled: bool = False
    hidden: bool = False
    metadata: DeviceMetadata = Field(default_factory=DeviceMetadata)


class SimulatedDevice(_DeviceBase):
    integration: Literal["simulated"]
    sensor_kind: Literal["temperature", "humidity", "illuminance"] | None = None


class ShellyDevice(_DeviceBase):
    integration: Literal["shelly"]
    host: str = Field(min_length=1, max_length=253)
    gen: int = Field(ge=1, le=9)
    component: Literal["switch", "light", "cover"]
    channel: int = Field(default=0, ge=0, le=15)
    model: str | None = Field(default=None, max_length=64)
    shelly_id: str | None = Field(default=None, max_length=64)  # Shelly device id / MAC from /shelly
    username: str | None = Field(default=None, max_length=64)  # Gen1 only; Gen2+ always uses "admin"
    poll_interval_s: int | None = Field(default=None, ge=2, le=300)

    @field_validator("host")
    @classmethod
    def _host(cls, v: str) -> str:
        try:
            return normalize_device_host(v)
        except DeviceHostError as err:
            raise ValueError(err.message) from err

    @model_validator(mode="after")
    def _type_matches_component(self) -> ShellyDevice:
        allowed = {"switch": ("switch", "outlet", "light"), "light": ("light",), "cover": ("cover",)}
        if self.type not in allowed[self.component]:
            raise ValueError(f"a Shelly {self.component} channel cannot be a {self.type} device")
        return self


HA_DOMAIN_TYPES: dict[str, tuple[str, ...]] = {
    "light": ("light",),
    "switch": ("switch", "outlet", "light"),  # a relay can drive a lamp: on/off only, never a dimmer
    "input_boolean": ("switch",),
    "cover": ("cover",),
    "sensor": ("sensor",),
    "binary_sensor": ("sensor",),
    "fan": ("fan",),
    "climate": ("climate",),
    "lock": ("lock",),
    "media_player": ("media_player",),
    "scene": ("scene",),
    "script": ("script",),
    "automation": ("automation",),
    "button": ("button",),
    "input_button": ("button",),
    "number": ("number",),
    "input_number": ("number",),
    "select": ("select",),
    "input_select": ("select",),
    "vacuum": ("vacuum",),
    "lawn_mower": ("lawn_mower",),
    "valve": ("valve",),
    "alarm_control_panel": ("alarm",),
    "water_heater": ("water_heater",),
    "humidifier": ("humidifier",),
    "siren": ("siren",),
    "camera": ("camera",),
    "update": ("update",),
}


def ha_types_for(domain: str) -> tuple[str, ...]:
    """SE7ENX device types an entity of this HA domain may be added as (unknown domain: generic)."""
    return HA_DOMAIN_TYPES.get(domain, ("generic",))


class HomeAssistantDevice(_DeviceBase):
    integration: Literal["homeassistant"]
    entity_id: str = Field(pattern=ENTITY_ID_PATTERN, max_length=255)
    # HA entity-registry entry id: stable across entity_id renames, used to re-link renamed entities.
    registry_id: str | None = Field(default=None, max_length=64, pattern=r"^[A-Za-z0-9_-]+$")

    @model_validator(mode="after")
    def _domain_matches_type(self) -> HomeAssistantDevice:
        domain = self.entity_id.split(".", 1)[0]
        allowed = ha_types_for(domain)
        if self.type not in allowed:
            raise ValueError(f"a {domain} entity cannot be a {self.type} device (allowed: {', '.join(allowed)})")
        return self


_KNX_FIELDS_BY_TYPE: dict[str, set[str]] = {
    "switch": {"switch", "switch_status"},
    "outlet": {"switch", "switch_status"},
    "light": {"switch", "switch_status", "brightness", "brightness_status", "dim"},
    "cover": {"up_down", "stop", "position", "position_status", "invert_position"},
    "sensor": {"value", "value_dpt", "unit"},
}
_KNX_ALL_FIELDS = set().union(*_KNX_FIELDS_BY_TYPE.values())


class KnxDevice(_DeviceBase):
    """Explicit group-address mapping. Only these addresses are ever written for this device."""

    integration: Literal["knx"]
    switch: GroupAddressStr | None = None  # DPT 1.001 on/off
    switch_status: GroupAddressStr | None = None  # DPT 1.001 feedback
    brightness: GroupAddressStr | None = None  # DPT 5.001 absolute level
    brightness_status: GroupAddressStr | None = None  # DPT 5.001 feedback
    dim: GroupAddressStr | None = None  # DPT 3.007 relative dimming (start/stop)
    up_down: GroupAddressStr | None = None  # DPT 1.008 (0 = up/open, 1 = down/close)
    stop: GroupAddressStr | None = None  # stop movement: writes 1 (DPT 1.007/1.010 style trigger)
    position: GroupAddressStr | None = None  # DPT 5.001 absolute position
    position_status: GroupAddressStr | None = None  # DPT 5.001 feedback
    invert_position: bool = True  # KNX convention: 0 % = open; SE7ENX: 100 = open
    value: GroupAddressStr | None = None  # sensor value
    value_dpt: str | None = Field(default=None, pattern=r"^\d{1,3}\.\d{3}$")
    unit: Annotated[str, AfterValidator(_clean_text)] | None = Field(default=None, max_length=12)

    @model_validator(mode="after")
    def _mapping_matches_type(self) -> KnxDevice:
        allowed = _KNX_FIELDS_BY_TYPE[self.type]
        defaults = {"invert_position": True}
        stray = sorted(f for f in _KNX_ALL_FIELDS - allowed if getattr(self, f) not in (None, defaults.get(f)))
        if stray:
            raise ValueError(f"{', '.join(stray)} cannot be used for a KNX {self.type}")
        if self.type in ("switch", "outlet") and not self.switch:
            raise ValueError("a KNX switch needs a 'switch' group address (DPT 1.001)")
        if self.type == "light" and not (self.switch or self.brightness):
            raise ValueError("a KNX light needs a 'switch' (DPT 1.001) or 'brightness' (DPT 5.001) group address")
        if self.type == "cover" and not (self.up_down or self.position):
            raise ValueError("a KNX cover needs an 'upDown' (DPT 1.008) or 'position' (DPT 5.001) group address")
        if self.type == "sensor":
            if not (self.value and self.value_dpt):
                raise ValueError("a KNX sensor needs 'value' and 'valueDpt'")
            from xknx.dpt import DPTBase  # local import keeps the model importable without side effects

            if DPTBase.parse_transcoder(self.value_dpt) is None:
                raise ValueError(f"DPT {self.value_dpt} is not supported by xknx")
        return self

    def writable_addresses(self) -> set[str]:
        return {a for a in (self.switch, self.brightness, self.dim, self.up_down, self.stop, self.position) if a}

    def all_addresses(self) -> set[str]:
        return self.writable_addresses() | {
            a for a in (self.switch_status, self.brightness_status, self.position_status, self.value) if a
        }


_MQTT_TOPIC = re.compile(r"^[^\x00-\x1f\x7f+#]{1,256}$")


def _mqtt_topic(value: str) -> str:
    """A concrete topic (no wildcards): only these are ever published to or read as device state."""
    v = value.strip()
    if not _MQTT_TOPIC.match(v) or v.startswith("$"):
        raise ValueError("must be an MQTT topic without wildcards (+, #), control characters or a leading $")
    return v


def mqtt_filter_valid(value: str) -> bool:
    """A subscription filter: wildcards only as whole levels ('+'), '#' only last."""
    if not value or len(value) > 256 or value.startswith("$") or _CONTROL_CHARS.search(value):
        return False
    levels = value.split("/")
    for i, level in enumerate(levels):
        if ("+" in level and level != "+") or ("#" in level and (level != "#" or i != len(levels) - 1)):
            return False
    return True


MqttTopic = Annotated[str, Field(max_length=256), AfterValidator(_mqtt_topic)]
Payload = Annotated[str, Field(max_length=64), AfterValidator(_clean_text)]
JsonKey = Annotated[str, Field(pattern=r"^[A-Za-z0-9_-]{1,64}(\.[A-Za-z0-9_-]{1,64}){0,3}$")]
_MQTT_FIELDS_BY_TYPE: dict[str, set[str]] = {
    "switch": {"command_topic", "state_topic", "state_json_key"},
    "outlet": {"command_topic", "state_topic", "state_json_key"},
    "light": {
        "command_topic",
        "state_topic",
        "state_json_key",
        "brightness_command_topic",
        "brightness_state_topic",
        "brightness_json_key",
    },
    "cover": {
        "command_topic",
        "state_topic",
        "state_json_key",
        "position_command_topic",
        "position_state_topic",
        "position_json_key",
    },
    "sensor": {"state_topic", "state_json_key"},
}


class MqttDevice(_DeviceBase):
    """Explicit topic mapping. SE7ENX only ever publishes to this device's command topics."""

    integration: Literal["mqtt"]
    state_topic: MqttTopic | None = None
    command_topic: MqttTopic | None = None  # absent: read-only
    availability_topic: MqttTopic | None = None
    # JSON state ({"state": "ON", "brightness": 254}); None = the payload itself is the value
    state_json_key: JsonKey | None = None
    # JSON commands as Zigbee2MQTT / HA "json schema" lights: {"state": "ON", "brightness": 128}
    json_commands: bool = False
    payload_on: Payload = "ON"
    payload_off: Payload = "OFF"
    payload_open: Payload = "OPEN"
    payload_close: Payload = "CLOSE"
    payload_stop: Payload | None = "STOP"
    payload_available: Payload = "online"
    payload_not_available: Payload = "offline"
    brightness_command_topic: MqttTopic | None = None
    brightness_state_topic: MqttTopic | None = None
    brightness_json_key: JsonKey | None = None
    brightness_scale: int = Field(default=255, ge=1, le=65535)  # device range 0..scale
    # JSON lights (Zigbee2MQTT / HA json schema): {"color": {"r":..,"g":..,"b":..}}, {"color_temp": mireds}
    json_color: bool = False
    json_color_temp: bool = False
    # HA MQTT "color_temp_kelvin": true -> color_temp values are kelvin, not mireds (range kept in mireds)
    color_temp_kelvin: bool = False
    min_mireds: int = Field(default=153, ge=50, le=1000)
    max_mireds: int = Field(default=500, ge=50, le=1000)
    effects: list[Annotated[str, Field(min_length=1, max_length=64), AfterValidator(_clean_text)]] = Field(
        default_factory=list, max_length=50
    )
    position_command_topic: MqttTopic | None = None
    position_state_topic: MqttTopic | None = None
    position_json_key: JsonKey | None = None
    binary: bool = False  # sensor: payload_on/payload_off are a binary state
    unit: Annotated[str, AfterValidator(_clean_text)] | None = Field(default=None, max_length=12)
    qos: int = Field(default=1, ge=0, le=1)
    retain_commands: bool = False  # a retained command would fire again on every reconnect
    discovery_id: str | None = Field(default=None, max_length=128, pattern=r"^[A-Za-z0-9_.:/-]+$")

    @model_validator(mode="after")
    def _mapping_matches_type(self) -> MqttDevice:
        allowed = _MQTT_FIELDS_BY_TYPE.get(self.type)
        if allowed is None:
            raise ValueError(f"an MQTT device cannot be a {self.type} (switch, outlet, light, cover or sensor)")
        topic_fields = set().union(*_MQTT_FIELDS_BY_TYPE.values())
        stray = sorted(f for f in topic_fields - allowed if getattr(self, f) is not None)
        if stray:
            raise ValueError(f"{', '.join(stray)} cannot be used for an MQTT {self.type}")
        if not (self.state_topic or self.command_topic):
            raise ValueError("an MQTT device needs a state topic, a command topic or both")
        if self.type == "sensor" and not self.state_topic:
            raise ValueError("an MQTT sensor needs a state topic")
        if self.json_commands and self.type not in ("light", "switch", "outlet"):
            raise ValueError("JSON commands are supported for lights, switches and outlets")
        if (self.json_color or self.json_color_temp or self.effects) and not (
            self.type == "light" and self.json_commands
        ):
            raise ValueError("colour, colour temperature and effects need a JSON light (jsonCommands)")
        if self.min_mireds >= self.max_mireds:
            raise ValueError("minMireds must be lower than maxMireds")
        commands = {t for t in (self.command_topic, self.brightness_command_topic, self.position_command_topic) if t}
        if self.state_topic in commands and not self.json_commands:
            raise ValueError("the state topic must differ from the command topics (state is never a command)")
        return self

    def publish_topics(self) -> set[str]:
        return {t for t in (self.command_topic, self.brightness_command_topic, self.position_command_topic) if t}

    def subscribe_topics(self) -> set[str]:
        return {
            t
            for t in (self.state_topic, self.availability_topic, self.brightness_state_topic, self.position_state_topic)
            if t
        }


DeviceConfig = Annotated[
    SimulatedDevice | ShellyDevice | HomeAssistantDevice | KnxDevice | MqttDevice,
    Field(discriminator="integration"),
]


class DevicePatch(ApiModel):
    name: Annotated[str, AfterValidator(_clean_text)] | None = Field(default=None, max_length=64)
    hidden: bool | None = None
    metadata: DeviceMetadata | None = None
    control_enabled: bool | None = None
    # Required (true) when enabling control of a real device: the user confirmed the warning.
    acknowledge_real_control: bool = False


_OPTION_TEXT = re.compile(r"^[^\x00-\x1f\x7f]{1,255}$")
_MODE_TEXT = re.compile(r"^[A-Za-z0-9_ .:-]{1,64}$")
ALARM_ARM_MODES = ("home", "away", "night", "vacation", "custom_bypass")


class DeviceCommand(ApiModel):
    command: CommandName
    params: dict[str, Any] = Field(default_factory=dict)
    request_id: str = Field(min_length=1, max_length=64, pattern=r"^[A-Za-z0-9._:-]+$")
    source: CommandSource = "manual"
    # The user explicitly confirmed a security-sensitive action (unlock, garage/gate, valve, alarm).
    # Required by the hub for such commands, together with the device.control_sensitive permission.
    confirmed: bool = False

    @model_validator(mode="after")
    def _validate_params(self) -> DeviceCommand:
        """Shape validation only. Ranges and option lists of the real device are checked by its adapter."""
        p = self.params

        def int_param(name: str, lo: int, hi: int) -> int:
            v = p.get(name)
            if isinstance(v, bool) or not isinstance(v, int) or not lo <= v <= hi:
                raise ValueError(f"'{name}' must be an integer between {lo} and {hi}")
            return v

        def num_param(name: str, lo: float, hi: float) -> float | int:
            v = p.get(name)
            if isinstance(v, bool) or not isinstance(v, int | float) or not math.isfinite(v) or not lo <= v <= hi:
                raise ValueError(f"'{name}' must be a number between {lo:g} and {hi:g}")
            return v

        def bool_param(name: str) -> bool:
            v = p.get(name)
            if not isinstance(v, bool):
                raise ValueError(f"'{name}' must be true or false")
            return v

        def text_param(name: str, pattern: re.Pattern[str]) -> str:
            v = p.get(name)
            if not isinstance(v, str) or not pattern.match(v):
                raise ValueError(f"'{name}' must be a non-empty string without control characters")
            return v

        c = self.command
        allowed: set[str] = set()
        clean: dict[str, Any] = {}
        if c == "set_brightness":
            clean, allowed = {"brightness": int_param("brightness", 0, 100)}, {"brightness"}
        elif c == "adjust_brightness":
            delta = int_param("delta", -100, 100)
            if delta == 0:
                raise ValueError("'delta' must not be 0")
            clean, allowed = {"delta": delta}, {"delta"}
        elif c == "set_position":
            clean, allowed = {"position": int_param("position", 0, 100)}, {"position"}
        elif c == "set_tilt":
            clean, allowed = {"tilt": int_param("tilt", 0, 100)}, {"tilt"}
        elif c == "dim":
            if p.get("direction") not in ("up", "down", "stop"):
                raise ValueError("'direction' must be 'up', 'down' or 'stop'")
            clean, allowed = {"direction": p["direction"]}, {"direction", "step"}
            if "step" in p:
                clean["step"] = int_param("step", 1, 100)
        elif c == "set_color_temp":
            clean, allowed = {"kelvin": int_param("kelvin", 1000, 20000)}, {"kelvin"}
        elif c == "set_color":
            rgb = p.get("rgb")
            if (
                not isinstance(rgb, list)
                or len(rgb) != 3
                or any(isinstance(x, bool) or not isinstance(x, int) or not 0 <= x <= 255 for x in rgb)
            ):
                raise ValueError("'rgb' must be a list of three integers between 0 and 255")
            clean, allowed = {"rgb": list(rgb)}, {"rgb"}
        elif c == "set_effect":
            clean, allowed = {"effect": text_param("effect", _OPTION_TEXT)}, {"effect"}
        elif c == "set_temperature":
            clean, allowed = {"temperature": num_param("temperature", -100, 1000)}, {"temperature"}
        elif c in ("set_hvac_mode", "set_mode"):
            clean, allowed = {"mode": text_param("mode", _MODE_TEXT)}, {"mode"}
        elif c == "set_preset":
            clean, allowed = {"preset": text_param("preset", _OPTION_TEXT)}, {"preset"}
        elif c == "set_fan_speed":
            clean, allowed = {"percentage": int_param("percentage", 0, 100)}, {"percentage"}
        elif c == "set_oscillation":
            clean, allowed = {"oscillating": bool_param("oscillating")}, {"oscillating"}
        elif c == "set_humidity":
            clean, allowed = {"humidity": int_param("humidity", 0, 100)}, {"humidity"}
        elif c == "set_volume":
            clean, allowed = {"volume": int_param("volume", 0, 100)}, {"volume"}
        elif c == "set_mute":
            clean, allowed = {"muted": bool_param("muted")}, {"muted"}
        elif c == "select_source":
            clean, allowed = {"source": text_param("source", _OPTION_TEXT)}, {"source"}
        elif c == "select_option":
            clean, allowed = {"option": text_param("option", _OPTION_TEXT)}, {"option"}
        elif c == "set_value":
            clean, allowed = {"value": num_param("value", -1e9, 1e9)}, {"value"}
        elif c == "alarm_arm":
            if p.get("mode") not in ALARM_ARM_MODES:
                raise ValueError(f"'mode' must be one of {', '.join(ALARM_ARM_MODES)}")
            clean, allowed = {"mode": p["mode"]}, {"mode", "pin"}
        elif c in ("alarm_disarm", "unlock", "open_latch"):
            allowed = {"pin"}
        if "pin" in allowed and "pin" in p:
            # Alarm/lock code typed by the user: forwarded to Home Assistant, never stored or logged.
            pin = p["pin"]
            if not isinstance(pin, str) or not re.fullmatch(r"[A-Za-z0-9*#]{1,32}", pin):
                raise ValueError("'pin' must be 1-32 letters, digits, * or #")
            clean["pin"] = pin
        extra = set(p) - allowed
        if extra:
            raise ValueError(f"unexpected parameter(s) for {c}: {', '.join(sorted(extra))}")
        self.params = clean
        return self


# ------------------------------------------------------------------------------------------------
# Expected-state markers. A command's expected state is compared with what the device *reports*;
# only a matching report makes a command "confirmed". These markers express what a plain value
# cannot (a press confirms when the "last pressed" timestamp changes, a fan rounds to its steps).


@dataclass(frozen=True)
class Changed:
    """Confirmed when the reported value is present and differs from ``before``."""

    before: Any


@dataclass(frozen=True)
class OneOf:
    """Confirmed when the reported value is one of ``values``."""

    values: tuple[Any, ...]


@dataclass(frozen=True)
class Near:
    """Confirmed when the reported number is within ``tolerance`` of ``value``."""

    value: float
    tolerance: float


@dataclass(frozen=True)
class RgbNear:
    """Confirmed when the reported colour is close to ``value`` after normalising both to full brightness.

    Devices that report CIE xy (Zigbee) or fold brightness into rgb never echo the exact triple."""

    value: tuple[int, int, int]
    tolerance: float = 48.0


def _rgb_close(want: tuple[int, int, int], have: Any, tolerance: float) -> bool:
    if not isinstance(have, list | tuple) or len(have) != 3 or not all(isinstance(h, int | float) for h in have):
        return False
    wm, hm = max(want) or 1, max(have) or 1
    return all(abs(w * 255 / wm - h * 255 / hm) <= tolerance for w, h in zip(want, have, strict=True))


def expected_state(cmd: DeviceCommand, current: dict[str, Any]) -> dict[str, Any]:
    """The reported state a successful command should eventually produce (used for confirmation)."""
    c, p = cmd.command, cmd.params
    if c == "turn_on":
        return {"on": True}
    if c == "turn_off":
        return {"on": False}
    if c == "toggle":
        return {"on": not bool(current.get("on"))} if "on" in current else {}
    if c == "set_brightness":
        return {"brightness": p["brightness"]} if p["brightness"] > 0 else {"on": False}
    if c == "set_position":
        return {"position": p["position"]}
    if c == "open":
        return {"position": 100} if "position" in current else {}
    if c == "close":
        return {"position": 0} if "position" in current else {}
    return {}


def state_matches(expected: dict[str, Any], reported: dict[str, Any], tolerance: int = 1) -> bool:
    if not expected:
        return False
    for key, want in expected.items():
        have = reported.get(key)
        if have is None:
            return False
        if isinstance(want, Changed):
            if have == want.before:
                return False
        elif isinstance(want, OneOf):
            if have not in want.values:
                return False
        elif isinstance(want, Near):
            if isinstance(have, bool) or not isinstance(have, int | float) or abs(have - want.value) > want.tolerance:
                return False
        elif isinstance(want, RgbNear):
            if not _rgb_close(want.value, have, want.tolerance):
                return False
        elif isinstance(want, bool) or isinstance(have, bool):
            if bool(have) is not bool(want):
                return False
        elif isinstance(want, int | float) and isinstance(have, int | float):
            if abs(have - want) > tolerance:
                return False
        elif isinstance(want, list) and isinstance(have, list | tuple):
            if len(want) != len(have) or any(
                not isinstance(h, int | float) or abs(h - w) > max(tolerance, 8)
                for w, h in zip(want, have, strict=True)
            ):
                return False
        elif have != want:
            return False
    return True


def expected_json(expected: dict[str, Any] | None) -> dict[str, Any] | None:
    """JSON view of an expected state (markers become plain values; 'changed' markers are omitted)."""
    if expected is None:
        return None
    out: dict[str, Any] = {}
    for key, want in expected.items():
        if isinstance(want, Changed):
            continue
        out[key] = (
            want.values[0]
            if isinstance(want, OneOf)
            else list(want.value)
            if isinstance(want, RgbNear)
            else want.value
            if isinstance(want, Near)
            else want
        )
    return out


class DeviceError(Exception):
    """An integration-level failure, mapped to an API error by the router."""

    def __init__(self, code: str, message: str, *, hint: str | None = None, status: int = 502) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.hint = hint
        self.status = status


@dataclass
class CommandResult:
    # confirmed: the device reported the requested state afterwards
    # accepted: the device/controller accepted the request but has not confirmed the new state (yet)
    # simulated: simulated device, nothing physical happened
    # already_satisfied: the device reliably reported the requested state already; nothing was sent
    outcome: Literal["confirmed", "accepted", "simulated", "already_satisfied"]
    delivery: str  # protocol-level acknowledgement, e.g. "http_ok", "bus_confirmed", "service_call_ok"
    detail: str


ConnectionState = Literal["online", "offline", "unauthorized", "unavailable", "error", "unknown"]


@dataclass
class DeviceRuntime:
    connection: ConnectionState = "unknown"
    last_seen: float | None = None
    last_error: dict[str, str] | None = None
    reported: dict[str, Any] = field(default_factory=dict)
    reported_at: float | None = None
    reported_source: str | None = None
    requested: dict[str, Any] | None = None
    requested_at: float | None = None
    capabilities: frozenset[Capability] = frozenset()
    model: str | None = None
    diagnostics: dict[str, Any] = field(default_factory=dict)
    # Ranges and option lists of the real device (e.g. colour-temperature range, HVAC modes).
    constraints: dict[str, Any] = field(default_factory=dict)
    # Descriptive metadata from the integration (HA domain, device class, area, floor, unit ...).
    meta: dict[str, Any] = field(default_factory=dict)
    # Commands that need an explicit confirmation and the device.control_sensitive permission.
    sensitive_commands: frozenset[str] = frozenset()
    # Explicit command list from the adapter (precise per-feature support); None = derive from capabilities.
    commands: tuple[str, ...] | None = None
    last_command_at: float = 0.0

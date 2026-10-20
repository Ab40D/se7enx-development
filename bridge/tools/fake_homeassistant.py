"""FAKE Home Assistant (WebSocket API subset + REST ping) for tests and demos. NOT a real HA.

Implements the official messages SE7ENX uses: ``auth_required`` / ``auth`` / ``auth_ok`` /
``auth_invalid``, ``get_states``, ``get_config``, ``subscribe_events`` (per event type),
``config/{entity,device,area,floor}_registry/list``, ``call_service`` and ``ping``. Service calls
change the fake entity states and emit ``state_changed`` events like HA does; registry changes
emit ``*_registry_updated`` events with HA's payload shapes. Controls let tests drop connections,
suppress feedback, fail services, deny registries (a restricted user), simulate an HA without
floors, and add, remove, rename or disable entities.

    python tools/fake_homeassistant.py --port 8123 --token dev-token [--rich]
"""

from __future__ import annotations

import argparse
import asyncio
import contextlib
import copy
import itertools
from typing import Any

from starlette.applications import Starlette
from starlette.requests import Request
from starlette.responses import JSONResponse
from starlette.routing import Route, WebSocketRoute
from starlette.websockets import WebSocket, WebSocketDisconnect

HA_VERSION = "2026.10.0-fake"
_clock = itertools.count(1)


def _now() -> str:
    n = next(_clock)
    return f"2026-10-20T10:{n // 60 % 60:02d}:{n % 60:02d}+00:00"


def default_entities() -> dict[str, dict[str, Any]]:
    return {
        "light.kitchen": {
            "state": "off",
            "attributes": {
                "friendly_name": "FAKE Kitchen",
                "supported_color_modes": ["brightness"],
                "brightness": None,
            },
        },
        "light.porch": {
            "state": "on",
            "attributes": {"friendly_name": "FAKE Porch", "supported_color_modes": ["onoff"]},
        },
        "switch.fan": {"state": "off", "attributes": {"friendly_name": "FAKE Fan"}},
        "cover.garage": {
            "state": "closed",
            "attributes": {"friendly_name": "FAKE Garage", "current_position": 0, "supported_features": 15},
        },
        "sensor.hall_temperature": {
            "state": "21.4",
            "attributes": {
                "friendly_name": "FAKE Hall temperature",
                "unit_of_measurement": "°C",
                "device_class": "temperature",
            },
        },
        "lock.front_door": {"state": "locked", "attributes": {"friendly_name": "FAKE Front door"}},
    }


def rich_entities() -> dict[str, dict[str, Any]]:
    """The default set plus one entity of most domains (and an unknown one) for catalog tests/demos."""
    extra: dict[str, dict[str, Any]] = {
        "switch.kitchen_outlet": {
            "state": "on",
            "attributes": {"friendly_name": "FAKE Kitchen outlet", "device_class": "outlet"},
        },
        "light.studio": {
            "state": "on",
            "attributes": {
                "friendly_name": "FAKE Studio",
                "supported_color_modes": ["color_temp", "hs", "white"],
                "supported_features": 4,  # LightEntityFeature.EFFECT
                "effect_list": ["off", "Rainbow", "Candle"],
                "effect": "off",
                "color_mode": "color_temp",
                "brightness": 128,
                "color_temp_kelvin": 3000,
                "min_color_temp_kelvin": 2200,
                "max_color_temp_kelvin": 6500,
            },
        },
        "fan.ceiling": {
            "state": "off",
            "attributes": {
                "friendly_name": "FAKE Ceiling fan",
                "supported_features": 1 | 2 | 8 | 16 | 32,
                "percentage": 0,
                "percentage_step": 33.33,
                "oscillating": False,
                "preset_modes": ["breeze"],
                "preset_mode": None,
            },
        },
        "climate.living": {
            "state": "heat",
            "attributes": {
                "friendly_name": "FAKE Living thermostat",
                "supported_features": 1 | 16 | 128 | 256,
                "hvac_modes": ["off", "heat", "cool", "auto"],
                "min_temp": 7,
                "max_temp": 30,
                "target_temp_step": 0.5,
                "temperature": 21,
                "current_temperature": 20.5,
                "preset_modes": ["eco", "comfort"],
                "preset_mode": "comfort",
                "hvac_action": "heating",
            },
        },
        "scene.movie": {"state": "unknown", "attributes": {"friendly_name": "FAKE Movie scene"}},
        "script.goodnight": {"state": "off", "attributes": {"friendly_name": "FAKE Goodnight", "last_triggered": None}},
        "button.restart_router": {"state": "unknown", "attributes": {"friendly_name": "FAKE Restart router"}},
        "select.boiler_mode": {
            "state": "normal",
            "attributes": {"friendly_name": "FAKE Boiler mode", "options": ["eco", "normal", "boost"]},
        },
        "number.boiler_target": {
            "state": "55.0",
            "attributes": {
                "friendly_name": "FAKE Boiler target",
                "min": 30,
                "max": 70,
                "step": 1,
                "unit_of_measurement": "°C",
                "mode": "slider",
            },
        },
        "media_player.living_tv": {
            "state": "off",
            "attributes": {
                "friendly_name": "FAKE Living TV",
                "supported_features": 16384 | 1 | 4096 | 4 | 8 | 128 | 256 | 2048,
                "source_list": ["HDMI 1", "TV"],
                "volume_level": 0.2,
                "is_volume_muted": False,
            },
        },
        "cover.garage_door": {
            "state": "closed",
            "attributes": {"friendly_name": "FAKE Garage door", "device_class": "garage", "supported_features": 3},
        },
        "binary_sensor.front_door": {
            "state": "off",
            "attributes": {"friendly_name": "FAKE Front door contact", "device_class": "door"},
        },
        "vacuum.robo": {
            "state": "docked",
            "attributes": {"friendly_name": "FAKE Robot vacuum", "supported_features": 8192 | 4 | 8 | 16 | 4096},
        },
        "valve.water_main": {
            "state": "open",
            "attributes": {"friendly_name": "FAKE Water main", "supported_features": 3},
        },
        "alarm_control_panel.home": {
            "state": "disarmed",
            "attributes": {
                "friendly_name": "FAKE Alarm",
                "supported_features": 1 | 2,
                "code_format": "number",
                "code_arm_required": True,
            },
        },
        "weather.home": {
            "state": "sunny",
            "attributes": {"friendly_name": "FAKE Weather", "temperature": 24, "humidity": 40},
        },
        "person.amina": {
            "state": "home",
            "attributes": {
                "friendly_name": "FAKE Amina",
                "latitude": 36.47,
                "longitude": 2.83,
                "gps_accuracy": 12,
                "entity_picture": "/api/image/serve/abc?token=SECRET-PICTURE-TOKEN",
            },
        },
    }
    return {**default_entities(), **extra}


def default_registries() -> tuple[dict[str, Any], dict[str, Any], dict[str, Any]]:
    floors = {
        "ground": {"floor_id": "ground", "name": "FAKE Ground floor", "level": 0, "aliases": [], "icon": None},
        "first": {"floor_id": "first", "name": "FAKE First floor", "level": 1, "aliases": [], "icon": None},
    }
    areas = {
        "kitchen": {"area_id": "kitchen", "name": "FAKE Kitchen", "floor_id": "ground", "aliases": [], "icon": None},
        "living_room": {"area_id": "living_room", "name": "FAKE Living room", "floor_id": "ground", "aliases": []},
        "bedroom": {"area_id": "bedroom", "name": "FAKE Bedroom", "floor_id": "first", "aliases": []},
    }
    devices = {
        "dev-shelly": {
            "id": "dev-shelly",
            "name": "Shelly 2PM Gen3",
            "name_by_user": None,
            "manufacturer": "Shelly",
            "model": "S3SW-002P16EU",
            "area_id": "kitchen",
            "disabled_by": None,
        },
        "dev-tv": {
            "id": "dev-tv",
            "name": "TV",
            "name_by_user": "FAKE Living TV",
            "manufacturer": "FAKE",
            "model": "Screen",
            "area_id": "living_room",
            "disabled_by": None,
        },
    }
    return floors, areas, devices


_DEVICE_OF = {
    "switch.fan": "dev-shelly",
    "switch.kitchen_outlet": "dev-shelly",
    "light.kitchen": "dev-shelly",
    "media_player.living_tv": "dev-tv",
}
_AREA_OVERRIDE = {"light.studio": "bedroom", "climate.living": "living_room", "fan.ceiling": "bedroom"}


class FakeHomeAssistant:
    def __init__(
        self,
        token: str = "fake-token",
        entities: dict[str, dict[str, Any]] | None = None,
        *,
        registries: bool = True,
    ) -> None:
        self.token = token
        self.entities = entities or default_entities()
        self.emit_feedback = True  # set False: services succeed but no state_changed arrives
        self.fail_services = False
        self.brightness_override: int | None = None  # a light that clamps/limits brightness
        self.registries = registries  # False: an HA that does not answer registry commands at all
        self.registry_denied: set[str] = set()  # kinds answered with 'unauthorized' (restricted user)
        self.floor_registry = True  # False: an HA older than 2024.4 (no floors)
        self.calls: list[tuple[str, str, dict[str, Any], dict[str, Any]]] = []
        self.auth_attempts = 0
        self._clients: set[WebSocket] = set()
        self._subs: dict[WebSocket, dict[str, int]] = {}
        self.floors, self.areas, self.devices = default_registries()
        self.entity_registry: dict[str, dict[str, Any]] = {}
        for n, entity_id in enumerate(self.entities):
            self.entity_registry[entity_id] = self._registry_entry(entity_id, n)
        # a disabled entity: registered, but HA has no state for it
        self.entity_registry["sensor.disabled_signal"] = {
            **self._registry_entry("sensor.disabled_signal", 999),
            "disabled_by": "user",
        }
        self.app = Starlette(
            routes=[
                WebSocketRoute("/api/websocket", self._ws),
                Route("/api/", self._rest_root),
                # test controls (FAKE only, not part of Home Assistant)
                Route("/_fake/drop", self._ctl_drop, methods=["POST"]),
                Route("/_fake/state", self._ctl_state, methods=["POST"]),
                Route("/_fake/options", self._ctl_options, methods=["POST"]),
                Route("/_fake/info", self._ctl_info),
                Route("/_fake/add", self._ctl_add, methods=["POST"]),
                Route("/_fake/remove", self._ctl_remove, methods=["POST"]),
                Route("/_fake/rename", self._ctl_rename, methods=["POST"]),
                Route("/_fake/disable", self._ctl_disable, methods=["POST"]),
                Route("/_fake/area", self._ctl_area, methods=["POST"]),
            ]
        )

    @staticmethod
    def _registry_entry(entity_id: str, n: int) -> dict[str, Any]:
        return {
            "entity_id": entity_id,
            "id": f"reg{n:04d}{abs(hash(entity_id)) % 10**8:08d}",
            "unique_id": f"fake-{entity_id}",
            "platform": "shelly" if _DEVICE_OF.get(entity_id) == "dev-shelly" else "fake",
            "device_id": _DEVICE_OF.get(entity_id),
            "area_id": _AREA_OVERRIDE.get(entity_id),
            "disabled_by": None,
            "hidden_by": None,
            "entity_category": None,
            "name": None,
            "original_name": entity_id.split(".", 1)[1].replace("_", " "),
            "icon": None,
            "config_entry_id": "fake-entry",
            "labels": [],
            "categories": {},
        }

    # ------------------------------------------------------------------ test controls

    async def _ctl_drop(self, _r: Request) -> JSONResponse:
        await self.drop_connections()
        return JSONResponse({"dropped": True})

    async def _ctl_state(self, r: Request) -> JSONResponse:
        body = await r.json()
        await self.set_state(body["entity_id"], body["state"], **(body.get("attributes") or {}))
        return JSONResponse({"ok": True})

    async def _ctl_options(self, r: Request) -> JSONResponse:
        body = await r.json()
        self.emit_feedback = bool(body.get("emit_feedback", self.emit_feedback))
        self.fail_services = bool(body.get("fail_services", self.fail_services))
        if "brightness_override" in body:
            self.brightness_override = body["brightness_override"]
        if "registry_denied" in body:
            self.registry_denied = set(body["registry_denied"])
        if "floor_registry" in body:
            self.floor_registry = bool(body["floor_registry"])
        return JSONResponse({"ok": True})

    async def _ctl_info(self, _r: Request) -> JSONResponse:
        return JSONResponse(
            {
                "calls": self.calls,
                "auth_attempts": self.auth_attempts,
                "clients": len(self._clients),
                "subscriptions": sorted({t for subs in self._subs.values() for t in subs}),
            }
        )

    async def _ctl_add(self, r: Request) -> JSONResponse:
        b = await r.json()
        entity_id = b["entity_id"]
        self.entities[entity_id] = {"state": b["state"], "attributes": b.get("attributes") or {}}
        self.entity_registry[entity_id] = {
            **self._registry_entry(entity_id, len(self.entity_registry)),
            "area_id": b.get("area_id"),
        }
        await self._emit("entity_registry_updated", {"action": "create", "entity_id": entity_id})
        await self._emit(
            "state_changed", {"entity_id": entity_id, "old_state": None, "new_state": self.state(entity_id)}
        )
        return JSONResponse({"ok": True})

    async def _ctl_remove(self, r: Request) -> JSONResponse:
        entity_id = (await r.json())["entity_id"]
        old = self.state(entity_id)
        self.entities.pop(entity_id, None)
        self.entity_registry.pop(entity_id, None)
        await self._emit("state_changed", {"entity_id": entity_id, "old_state": old, "new_state": None})
        await self._emit("entity_registry_updated", {"action": "remove", "entity_id": entity_id})
        return JSONResponse({"ok": True})

    async def _ctl_rename(self, r: Request) -> JSONResponse:
        b = await r.json()
        old_id, new_id = b["old"], b["new"]
        old_state = self.state(old_id)
        self.entities[new_id] = self.entities.pop(old_id)
        entry = self.entity_registry.pop(old_id)
        self.entity_registry[new_id] = {**entry, "entity_id": new_id}
        await self._emit("state_changed", {"entity_id": old_id, "old_state": old_state, "new_state": None})
        await self._emit("state_changed", {"entity_id": new_id, "old_state": None, "new_state": self.state(new_id)})
        await self._emit(
            "entity_registry_updated",
            {"action": "update", "entity_id": new_id, "old_entity_id": old_id, "changes": {"entity_id": old_id}},
        )
        return JSONResponse({"ok": True})

    async def _ctl_disable(self, r: Request) -> JSONResponse:
        entity_id = (await r.json())["entity_id"]
        old = self.state(entity_id)
        self.entities.pop(entity_id, None)
        self.entity_registry[entity_id]["disabled_by"] = "user"
        await self._emit("state_changed", {"entity_id": entity_id, "old_state": old, "new_state": None})
        await self._emit(
            "entity_registry_updated",
            {"action": "update", "entity_id": entity_id, "changes": {"disabled_by": None}},
        )
        return JSONResponse({"ok": True})

    async def _ctl_area(self, r: Request) -> JSONResponse:
        b = await r.json()
        self.areas[b["area_id"]]["name"] = b["name"]
        await self._emit("area_registry_updated", {"action": "update", "area_id": b["area_id"]})
        return JSONResponse({"ok": True})

    async def __call__(self, scope: Any, receive: Any, send: Any) -> None:
        await self.app(scope, receive, send)

    # ------------------------------------------------------------------ state

    def state(self, entity_id: str) -> dict[str, Any] | None:
        e = self.entities.get(entity_id)
        if e is None:
            return None
        return {
            "entity_id": entity_id,
            "state": e["state"],
            "attributes": copy.deepcopy(e["attributes"]),
            "last_changed": "2026-10-17T10:00:00+00:00",
            "last_updated": "2026-10-17T10:00:00+00:00",
            "context": {"id": "fake"},
        }

    async def drop_connections(self) -> None:
        """Simulate a Home Assistant restart: close every WebSocket."""
        for ws in list(self._clients):
            with contextlib.suppress(Exception):
                await ws.close(code=1012)

    async def _emit(self, event_type: str, data: dict[str, Any]) -> None:
        for ws, subs in list(self._subs.items()):
            sub_id = subs.get(event_type)
            if sub_id is None:
                continue
            with contextlib.suppress(Exception):
                await ws.send_json({"id": sub_id, "type": "event", "event": {"event_type": event_type, "data": data}})

    async def set_state(self, entity_id: str, state: str, **attributes: Any) -> None:
        old = self.state(entity_id)
        self.entities[entity_id]["state"] = state
        self.entities[entity_id]["attributes"].update(attributes)
        await self._emit(
            "state_changed", {"entity_id": entity_id, "old_state": old, "new_state": self.state(entity_id)}
        )

    # ------------------------------------------------------------------ protocol

    async def _rest_root(self, request: Request) -> JSONResponse:
        if request.headers.get("authorization") != f"Bearer {self.token}":
            return JSONResponse({"message": "Unauthorized"}, status_code=401)
        return JSONResponse({"message": "API running."})

    async def _ws(self, ws: WebSocket) -> None:
        await ws.accept()
        await ws.send_json({"type": "auth_required", "ha_version": HA_VERSION})
        try:
            msg = await ws.receive_json()
            self.auth_attempts += 1
            if msg.get("type") != "auth" or msg.get("access_token") != self.token:
                await ws.send_json({"type": "auth_invalid", "message": "Invalid access token or password"})
                await ws.close()
                return
            await ws.send_json({"type": "auth_ok", "ha_version": HA_VERSION})
            self._clients.add(ws)
            while True:
                msg = await ws.receive_json()
                await self._handle(ws, msg)
        except WebSocketDisconnect:
            pass
        finally:
            self._clients.discard(ws)
            self._subs.pop(ws, None)

    @staticmethod
    async def _error(ws: WebSocket, mid: Any, code: str, message: str) -> None:
        await ws.send_json({"id": mid, "type": "result", "success": False, "error": {"code": code, "message": message}})

    async def _result(self, ws: WebSocket, mid: Any, result: Any) -> None:
        await ws.send_json({"id": mid, "type": "result", "success": True, "result": result})

    async def _handle(self, ws: WebSocket, msg: dict[str, Any]) -> None:
        mid, typ = msg.get("id"), msg.get("type")
        registry_lists = {
            "config/entity_registry/list": ("entity", lambda: list(self.entity_registry.values())),
            "config/device_registry/list": ("device", lambda: list(self.devices.values())),
            "config/area_registry/list": ("area", lambda: list(self.areas.values())),
            "config/floor_registry/list": ("floor", lambda: list(self.floors.values())),
        }
        if typ == "ping":
            await ws.send_json({"id": mid, "type": "pong"})
        elif typ == "get_states":
            await self._result(ws, mid, [self.state(e) for e in self.entities])
        elif typ == "get_config":
            await self._result(
                ws,
                mid,
                {"version": HA_VERSION, "location_name": "FAKE Home", "unit_system": {"temperature": "°C"}},
            )
        elif typ == "subscribe_events":
            self._subs.setdefault(ws, {})[str(msg.get("event_type") or "*")] = mid
            await self._result(ws, mid, None)
        elif typ in registry_lists and self.registries:
            kind, items = registry_lists[typ]
            if kind in self.registry_denied:
                await self._error(ws, mid, "unauthorized", "Unauthorized")
            elif kind == "floor" and not self.floor_registry:
                await self._error(ws, mid, "unknown_command", f"Unknown command {typ}")
            else:
                await self._result(ws, mid, copy.deepcopy(items()))
        elif typ == "call_service":
            await self._call_service(ws, mid, msg)
        else:
            await self._error(ws, mid, "unknown_command", f"Unknown command {typ}")

    async def _call_service(self, ws: WebSocket, mid: int, msg: dict[str, Any]) -> None:
        domain, service = msg.get("domain", ""), msg.get("service", "")
        data, target = msg.get("service_data") or {}, msg.get("target") or {}
        self.calls.append((domain, service, data, target))
        entity_id = target.get("entity_id")
        if self.fail_services:
            await self._error(ws, mid, "home_assistant_error", "FAKE failure")
            return
        if entity_id not in self.entities or not entity_id.startswith(f"{domain}."):
            await self._error(ws, mid, "not_found", f"Entity {entity_id} not found")
            return
        e = self.entities[entity_id]
        a = e["attributes"]
        # validation HA itself performs
        if service == "select_option" and data.get("option") not in a.get("options", []):
            await self._error(ws, mid, "invalid_format", "invalid option")
            return
        if service == "set_value" and not a.get("min", 0) <= data.get("value", 0) <= a.get("max", 100):
            await self._error(ws, mid, "invalid_format", "value out of range")
            return
        if domain == "alarm_control_panel" and a.get("code_format") and data.get("code") != "XK47":
            await self._error(ws, mid, "home_assistant_error", "Invalid alarm code")
            return
        await self._result(ws, mid, {"context": {"id": "fake"}, "response": None})
        if not self.emit_feedback:
            return
        await asyncio.sleep(0.05)
        await self._apply_service(entity_id, domain, service, data, e)

    async def _apply_service(
        self, entity_id: str, domain: str, service: str, data: dict[str, Any], e: dict[str, Any]
    ) -> None:
        a = e["attributes"]
        if domain in ("light", "switch", "input_boolean"):
            on = {"turn_on": True, "turn_off": False}.get(service, e["state"] != "on")
            attrs: dict[str, Any] = {}
            if domain == "light" and "brightness" in a:
                pct = data.get("brightness_pct", 100 if on else None)
                if on and self.brightness_override is not None:
                    pct = self.brightness_override
                attrs["brightness"] = round(pct * 255 / 100) if on and pct is not None else None
            if domain == "light" and "color_temp_kelvin" in data:
                attrs.update(color_temp_kelvin=data["color_temp_kelvin"], color_mode="color_temp")
            if domain == "light" and "rgb_color" in data:
                attrs.update(rgb_color=data["rgb_color"], color_mode="hs")
            if domain == "light" and "effect" in data and data["effect"] in a.get("effect_list", []):
                attrs["effect"] = data["effect"]
            if domain == "light" and data.get("white") and "white" in a.get("supported_color_modes", []):
                attrs["color_mode"] = "white"
            await self.set_state(entity_id, "on" if on else "off", **attrs)
        elif domain == "cover":
            if "current_position" not in a:  # open/close-only cover (e.g. a garage door)
                await self.set_state(
                    entity_id, {"open_cover": "open", "close_cover": "closed"}.get(service, e["state"])
                )
                return
            pos = {"open_cover": 100, "close_cover": 0}.get(service, data.get("position", a.get("current_position")))
            if service == "stop_cover":
                pos = a.get("current_position")
            await self.set_state(entity_id, "open" if pos and pos > 0 else "closed", current_position=pos)
        elif domain == "fan":
            if service == "set_percentage":
                step = a.get("percentage_step") or 1
                pct = round(round(data["percentage"] / step) * step)
                await self.set_state(entity_id, "on" if pct else "off", percentage=pct)
            elif service == "oscillate":
                await self.set_state(entity_id, e["state"], oscillating=data["oscillating"])
            elif service == "set_preset_mode":
                await self.set_state(entity_id, "on", preset_mode=data["preset_mode"])
            else:
                on = {"turn_on": True, "turn_off": False}.get(service, e["state"] != "on")
                await self.set_state(entity_id, "on" if on else "off", percentage=33 if on else 0)
        elif domain == "climate":
            if service == "set_temperature":
                await self.set_state(entity_id, e["state"], temperature=data["temperature"])
            elif service == "set_hvac_mode":
                await self.set_state(entity_id, data["hvac_mode"])
            elif service == "set_preset_mode":
                await self.set_state(entity_id, e["state"], preset_mode=data["preset_mode"])
            elif service in ("turn_on", "turn_off"):
                await self.set_state(entity_id, "heat" if service == "turn_on" else "off")
        elif domain in ("scene", "button"):
            await self.set_state(entity_id, _now())
        elif domain == "script":
            await self.set_state(entity_id, "on", last_triggered=_now())
            await asyncio.sleep(0.05)
            await self.set_state(entity_id, "off")
        elif domain == "select":
            await self.set_state(entity_id, data["option"])
        elif domain == "number":
            await self.set_state(entity_id, str(float(data["value"])))
        elif domain == "media_player":
            new_state = {
                "media_play": "playing",
                "media_pause": "paused",
                "media_stop": "idle",
                "turn_on": "idle",
                "turn_off": "off",
            }.get(service, e["state"])
            extra: dict[str, Any] = {}
            if service == "volume_set":
                extra["volume_level"] = data["volume_level"]
            if service == "volume_mute":
                extra["is_volume_muted"] = data["is_volume_muted"]
            if service == "select_source":
                extra["source"] = data["source"]
            await self.set_state(entity_id, new_state, **extra)
        elif domain == "lock":
            await self.set_state(entity_id, {"lock": "locked", "unlock": "unlocked", "open": "open"}[service])
        elif domain == "vacuum":
            new_state = {"start": "cleaning", "pause": "paused", "stop": "idle", "return_to_base": "returning"}
            await self.set_state(entity_id, new_state[service])
        elif domain == "valve":
            await self.set_state(entity_id, {"open_valve": "open", "close_valve": "closed"}.get(service, e["state"]))
        elif domain == "alarm_control_panel":
            armed = "disarmed" if service == "alarm_disarm" else "armed_" + service.removeprefix("alarm_arm_")
            await self.set_state(entity_id, armed)


def main() -> None:  # pragma: no cover - manual demo helper
    import uvicorn

    parser = argparse.ArgumentParser(description="Run a FAKE Home Assistant (not a real HA)")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8123)
    parser.add_argument("--token", required=True)
    parser.add_argument("--rich", action="store_true", help="one entity of most domains (catalog demo)")
    args = parser.parse_args()
    ha = FakeHomeAssistant(token=args.token, entities=rich_entities() if args.rich else None)
    uvicorn.run(ha, host=args.host, port=args.port, log_level="info")


if __name__ == "__main__":  # pragma: no cover
    main()

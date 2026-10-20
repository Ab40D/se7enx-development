"""Home Assistant integration, server-side. The access token never reaches the browser.

The hub opens HA's WebSocket API (``/api/websocket``) with a long-lived access token taken from
``SE7ENX_HA_TOKEN`` / ``SE7ENX_HA_TOKEN_FILE`` or from ``secrets.json`` (set through the hub UI).
It then, using only official WebSocket commands:

* authenticates (``auth_required`` -> ``auth`` -> ``auth_ok`` / ``auth_invalid``);
* loads ``get_config``, ``get_states`` and the entity, device, area and floor registries
  (``config/<kind>_registry/list``; none of these needs an admin user; a refusal or an older HA
  without floors is reported in the diagnostics instead of failing the connection);
* follows ``state_changed`` and the registry update events (all on HA's non-admin allowlist), so
  new, renamed, disabled, removed and unavailable entities show up live;
* keeps a **catalog of every entity** (no domain is filtered out; unknown domains are read-only
  ``generic`` entities) and publishes changes in batches;
* calls services (``call_service``) **only for entities explicitly added as devices** (server-side
  allowlist), after validating the command against the entity's capabilities and constraints;
* reports a command as *confirmed* only when HA reports the new entity state.

Reconnects use back-off. A rejected token is **not** retried until the configuration changes:
HA can ban IPs after repeated failed logins, and an expired or revoked token will not start
working by itself.
"""

from __future__ import annotations

import asyncio
import contextlib
import itertools
import json
import logging
import ssl
import time
from typing import Any

from websockets.asyncio.client import ClientConnection, connect
from websockets.exceptions import ConnectionClosed, InvalidHandshake, InvalidURI

from ...config import Settings
from ..ha_entities import (
    EntitySpec,
    describe,
    domain_of,
    expected,
    sanitize_attributes,
    service_for,
    validate_constraints,
)
from ..model import (
    Capability,
    CommandResult,
    DeviceCommand,
    DeviceConfig,
    DeviceError,
    HomeAssistantDevice,
    ha_types_for,
    state_matches,
)
from ..store import ConfigStore, HomeAssistantSettings
from .base import DeviceAdapter, IntegrationState, IntegrationStatus, error_info

log = logging.getLogger("se7enx.homeassistant")

RECONNECT_DELAYS_S = (1, 2, 5, 10, 30, 60)
CALL_TIMEOUT_S = 10.0
CONFIRM_TIMEOUT_S = 5.0
MAX_MESSAGE_BYTES = 32 * 2**20  # get_states / registries of a large installation can be several MB
REGISTRY_KINDS = ("entity", "device", "area", "floor")
REGISTRY_KEYS = {"entity": "entity_id", "device": "id", "area": "area_id", "floor": "floor_id"}
EVENT_TYPES = (
    "state_changed",
    "entity_registry_updated",
    "device_registry_updated",
    "area_registry_updated",
    "floor_registry_updated",
)
REFETCH_DEBOUNCE_S = 0.5
CATALOG_FLUSH_S = 0.5
MAX_FLUSH = 400  # more changes than this in one batch: clients reload the catalog instead
MAX_CATALOG = 20000
_CONSEQUENCE = {
    "entity": "disabled entities, source integrations and stable entity IDs are not shown",
    "device": "device names, manufacturers and models are not shown",
    "area": "rooms (areas) are not shown",
    "floor": "floors are not shown",
}


class _AuthFailed(Exception):
    pass


class HomeAssistantAdapter(DeviceAdapter):
    integration = "homeassistant"

    def __init__(self, callbacks: Any, settings: Settings, store: ConfigStore) -> None:
        super().__init__(callbacks)
        self.settings = settings
        self.store = store
        self._task: asyncio.Task[None] | None = None
        self._ws: ClientConnection | None = None
        self._ids = itertools.count(1)
        self._pending: dict[int, asyncio.Future[dict[str, Any]]] = {}
        self._states: dict[str, dict[str, Any]] = {}
        self._devices: dict[str, HomeAssistantDevice] = {}
        self._by_entity: dict[str, list[str]] = {}
        self._waiters: dict[str, list[tuple[dict[str, Any], asyncio.Future[bool]]]] = {}
        self._reconfigured = asyncio.Event()
        self._state: IntegrationState = "not_configured"
        self._detail = "Home Assistant is not configured"
        self._last_success: float | None = None
        self._last_error: dict[str, str] | None = None
        self._ha_version: str | None = None
        self._ctx: dict[str, Any] = {"temperature_unit": "°C"}
        self._location: str | None = None
        self._registry: dict[str, dict[str, dict[str, Any]]] = {k: {} for k in REGISTRY_KINDS}
        self._registry_status: dict[str, str] = {}
        self._subscriptions: dict[str, str] = {}
        self._dirty: set[str] = set()
        self._removed: set[str] = set()
        self._resync = False
        self._flush_task: asyncio.Task[None] | None = None
        self._refetch: set[str] = set()
        self._refetch_task: asyncio.Task[None] | None = None
        self._revision = 0
        self._stats: dict[str, Any] = {"sessions": 0, "events": 0, "lastEventAt": None, "connectedAt": None}

    # ------------------------------------------------------------------ configuration

    def config(self) -> tuple[str | None, str | None, bool, str]:
        if self.settings.ha_url:
            return self.settings.ha_url, self.settings.ha_token, self.settings.ha_verify_tls, "environment"
        ha = self.store.config.homeassistant
        return ha.url, self.store.ha_token(), ha.verify_tls, "stored"

    def config_json(self) -> dict[str, Any]:
        url, token, verify, source = self.config()
        return {
            "url": url,
            "verifyTls": verify,
            "tokenStored": bool(token),
            "source": source,
            "readOnly": source == "environment",
        }

    async def configure(self, url: str, token: str | None, verify_tls: bool) -> None:
        if self.settings.ha_url:
            raise DeviceError(
                "HA_CONFIGURED_BY_ENV", "Home Assistant is configured through environment variables.", status=409
            )
        if not token and not self.store.ha_token():
            raise DeviceError(
                "HA_TOKEN_REQUIRED",
                "A long-lived access token is required.",
                hint="Create one in Home Assistant: Profile -> Security.",
                status=400,
            )
        self.store.config.homeassistant = HomeAssistantSettings(url=url, verify_tls=verify_tls)
        if token:
            self.store.set_ha_token(token)
        self.store.save()
        await self._restart_session()

    async def unconfigure(self) -> None:
        if self.settings.ha_url:
            raise DeviceError(
                "HA_CONFIGURED_BY_ENV", "Home Assistant is configured through environment variables.", status=409
            )
        self.store.config.homeassistant = HomeAssistantSettings()
        self.store.set_ha_token(None)
        self.store.save()
        await self._restart_session()

    async def _restart_session(self) -> None:
        self._reconfigured.set()
        if self._ws is not None:
            with contextlib.suppress(Exception):
                await self._ws.close()

    # ------------------------------------------------------------------ lifecycle

    async def start(self) -> None:
        self._task = asyncio.create_task(self._supervise(), name="homeassistant-supervisor")

    async def stop(self) -> None:
        for helper in (self._flush_task, self._refetch_task):
            if helper is not None:
                helper.cancel()
        if self._task is not None:
            self._task.cancel()
            with contextlib.suppress(asyncio.CancelledError, Exception):
                await self._task
        if self._ws is not None:
            with contextlib.suppress(Exception):
                await self._ws.close()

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

    async def _wait_reconfigured(self, wait_s: float | None) -> None:
        with contextlib.suppress(TimeoutError):
            await asyncio.wait_for(self._reconfigured.wait(), timeout=wait_s)
        self._reconfigured.clear()

    async def _supervise(self) -> None:
        attempt = 0
        while True:
            url, token, verify, _source = self.config()
            if not url or not token:
                self._set("not_configured", "Home Assistant URL and access token are not configured")
                self._mark_devices("error", error_info("HA_NOT_CONFIGURED", "Home Assistant is not configured"))
                await self._wait_reconfigured(None)
                attempt = 0
                continue
            self._set("connecting", f"Connecting to {url}")
            connected_at = time.monotonic()
            try:
                await self._session(url, token, verify)
                err = error_info("HA_DISCONNECTED", "Connection to Home Assistant closed")
                self._set("disconnected", "Connection to Home Assistant closed; reconnecting", err)
                self._mark_devices("offline", err)
            except _AuthFailed as auth_err:
                err = error_info("HA_AUTH_FAILED", f"Home Assistant rejected the access token ({auth_err})")
                self._set("auth_failed", "Access token rejected: update it in the hub settings", err)
                self._mark_devices("unauthorized", err)
                await self._wait_reconfigured(None)  # never hammer HA with a bad token
                attempt = 0
                continue
            except (OSError, TimeoutError, InvalidHandshake, InvalidURI, ConnectionClosed, ValueError) as conn_err:
                err = error_info("HA_UNREACHABLE", f"Cannot reach Home Assistant at {url}: {self._describe(conn_err)}")
                self._set("disconnected", f"Cannot reach Home Assistant at {url}", err)
                self._mark_devices("offline", err)
            if time.monotonic() - connected_at > 60:
                attempt = 0  # it was a long-lived session: start the back-off again
            delay = RECONNECT_DELAYS_S[min(attempt, len(RECONNECT_DELAYS_S) - 1)]
            attempt += 1
            await self._wait_reconfigured(delay)

    @staticmethod
    def _describe(err: BaseException) -> str:
        if isinstance(err, TimeoutError):
            return "timed out"
        if isinstance(err, ssl.SSLError):
            return f"TLS error ({err.reason or err.__class__.__name__})"
        return (str(err) or err.__class__.__name__)[:160]

    async def _open(self, url: str, verify: bool) -> ClientConnection:
        ws_url = url.replace("https://", "wss://", 1).replace("http://", "ws://", 1) + "/api/websocket"
        kwargs: dict[str, Any] = {}
        if ws_url.startswith("wss://"):
            ctx = ssl.create_default_context()
            if not verify:  # self-signed certificate on the LAN, explicitly allowed by the operator
                ctx.check_hostname = False
                ctx.verify_mode = ssl.CERT_NONE
            kwargs["ssl"] = ctx
        return await connect(
            ws_url,
            open_timeout=10,
            ping_interval=20,
            ping_timeout=20,
            close_timeout=5,
            max_size=MAX_MESSAGE_BYTES,
            proxy=None,  # never route LAN traffic (and the token) through an environment proxy
            **kwargs,
        )

    @staticmethod
    async def _handshake(ws: ClientConnection, token: str) -> str | None:
        first = json.loads(await asyncio.wait_for(ws.recv(), timeout=10))
        if first.get("type") != "auth_required":
            raise ValueError("not a Home Assistant WebSocket endpoint")
        await ws.send(json.dumps({"type": "auth", "access_token": token}))
        result = json.loads(await asyncio.wait_for(ws.recv(), timeout=10))
        if result.get("type") == "auth_invalid":
            raise _AuthFailed(str(result.get("message") or "invalid token")[:160])
        if result.get("type") != "auth_ok":
            raise ValueError("unexpected authentication response from Home Assistant")
        return result.get("ha_version")

    async def _session(self, url: str, token: str, verify: bool) -> None:
        ws = await self._open(url, verify)
        try:
            self._ha_version = await self._handshake(ws, token)
            self._last_success = time.time()
            self._ws = ws
            reader = asyncio.create_task(self._reader(ws))
            try:
                await self._load_all()
                await self._subscribe()
                self._stats["sessions"] += 1
                self._stats["connectedAt"] = time.time()
                if self._subscriptions.get("state_changed") != "ok":
                    self._set("degraded", "Connected, but live state updates were refused by Home Assistant")
                else:
                    self._set("connected", f"Connected to Home Assistant {self._ha_version or ''}".strip())
                self._relink_renamed()
                for entity_id in list(self._by_entity):
                    self._apply(entity_id)
                self._resync = True
                self._ensure_flush()
                await reader
            finally:
                reader.cancel()
                with contextlib.suppress(asyncio.CancelledError):
                    await reader
        finally:
            self._ws = None
            for fut in self._pending.values():
                if not fut.done():
                    fut.set_exception(DeviceError("HA_NOT_CONNECTED", "Home Assistant connection closed.", status=503))
            self._pending.clear()
            with contextlib.suppress(Exception):
                await ws.close()

    async def _load_all(self) -> None:
        cfg = await self._call({"type": "get_config"})
        if isinstance(cfg, dict):
            unit = ((cfg.get("unit_system") or {}).get("temperature")) or "°C"
            self._ctx = {"temperature_unit": str(unit)[:4]}
            self._location = str(cfg.get("location_name") or "")[:64] or None
        states = await self._call({"type": "get_states"})
        self._states = {s["entity_id"]: s for s in states or [] if isinstance(s, dict) and "entity_id" in s}
        for kind in REGISTRY_KINDS:
            await self._load_registry(kind)

    async def _load_registry(self, kind: str) -> None:
        """Read one registry. Refusals (permissions, older HA) are diagnostics, not failures."""
        try:
            result = await self._call({"type": f"config/{kind}_registry/list"})
        except DeviceError as err:
            if err.code == "HA_NOT_CONNECTED":
                raise
            self._registry[kind] = {}
            self._registry_status[kind] = getattr(err, "upstream", None) or err.code
            log.info("Home Assistant %s registry unavailable: %s", kind, self._registry_status[kind])
            return
        key = REGISTRY_KEYS[kind]
        self._registry[kind] = {
            str(e[key]): e for e in result or [] if isinstance(e, dict) and isinstance(e.get(key), str)
        }
        self._registry_status[kind] = "ok"

    async def _subscribe(self) -> None:
        self._subscriptions = {}
        for event_type in EVENT_TYPES:
            try:
                await self._call({"type": "subscribe_events", "event_type": event_type})
                self._subscriptions[event_type] = "ok"
            except DeviceError as err:
                if err.code == "HA_NOT_CONNECTED":
                    raise
                self._subscriptions[event_type] = getattr(err, "upstream", None) or err.code

    async def _reader(self, ws: ClientConnection) -> None:
        try:
            async for raw in ws:
                try:
                    msg = json.loads(raw)
                except (TypeError, ValueError):
                    continue
                self._last_success = time.time()
                if msg.get("type") in ("result", "pong"):
                    fut = self._pending.pop(msg.get("id"), None)
                    if fut is not None and not fut.done():
                        fut.set_result(msg)
                elif msg.get("type") == "event":
                    self._on_event(msg.get("event") or {})
        except ConnectionClosed:
            return

    def _on_event(self, ev: dict[str, Any]) -> None:
        event_type = ev.get("event_type")
        data = ev.get("data") or {}
        self._stats["events"] += 1
        self._stats["lastEventAt"] = time.time()
        if event_type == "state_changed":
            entity_id = data.get("entity_id")
            if not isinstance(entity_id, str):
                return
            new = data.get("new_state")
            if isinstance(new, dict):
                self._states[entity_id] = new
                self._mark_dirty(entity_id)
            else:
                self._states.pop(entity_id, None)
                if entity_id in self._registry["entity"]:
                    self._mark_dirty(entity_id)  # still registered (e.g. just disabled)
                else:
                    self._mark_removed(entity_id)
            if entity_id in self._by_entity:
                self._apply(entity_id)
        elif event_type == "entity_registry_updated":
            old, new_id = data.get("old_entity_id"), data.get("entity_id")
            entries = self._registry["entity"]
            if data.get("action") == "update" and isinstance(old, str) and isinstance(new_id, str) and old != new_id:
                if old in entries:  # apply now; the debounced re-fetch reconciles the details
                    entries[new_id] = {**entries.pop(old), "entity_id": new_id}
                self._mark_removed(old)
                self._mark_dirty(new_id)
                self.cb.entity_renamed(self.integration, old, new_id)
            if data.get("action") == "remove" and isinstance(new_id, str):
                entries.pop(new_id, None)
                if new_id not in self._states:
                    self._mark_removed(new_id)
            self._schedule_refetch("entity")
        elif event_type in ("device_registry_updated", "area_registry_updated", "floor_registry_updated"):
            self._schedule_refetch(str(event_type).split("_", 1)[0])

    # ------------------------------------------------------------------ catalog bookkeeping

    def _schedule_refetch(self, kind: str) -> None:
        self._refetch.add(kind)
        if self._refetch_task is None or self._refetch_task.done():
            self._refetch_task = asyncio.get_running_loop().create_task(self._refetch_soon())

    async def _refetch_soon(self) -> None:
        await asyncio.sleep(REFETCH_DEBOUNCE_S)
        kinds, self._refetch = self._refetch, set()
        try:
            for kind in REGISTRY_KINDS:
                if kind in kinds:
                    await self._load_registry(kind)
        except DeviceError:
            return  # disconnected: everything is reloaded on reconnect
        self._revision += 1
        self._resync = True  # names, rooms or floors of many entities may have changed
        self._ensure_flush()
        for entity_id in list(self._by_entity):
            self._apply(entity_id)

    def _mark_dirty(self, entity_id: str) -> None:
        self._dirty.add(entity_id)
        self._removed.discard(entity_id)
        self._ensure_flush()

    def _mark_removed(self, entity_id: str) -> None:
        self._removed.add(entity_id)
        self._dirty.discard(entity_id)
        self._ensure_flush()

    def _ensure_flush(self) -> None:
        if self._flush_task is None or self._flush_task.done():
            with contextlib.suppress(RuntimeError):  # no running loop (synchronous tests)
                self._flush_task = asyncio.get_running_loop().create_task(self._flush_soon())

    async def _flush_soon(self) -> None:
        await asyncio.sleep(CATALOG_FLUSH_S)
        dirty, removed, resync = self._dirty, self._removed, self._resync
        self._dirty, self._removed, self._resync = set(), set(), False
        self._revision += 1
        if resync or len(dirty) > MAX_FLUSH:
            self.cb.catalog_changed(self.integration, [], sorted(removed), True)
            return
        changed = [e for e in (self.entity_json(x) for x in sorted(dirty)) if e is not None]
        if changed or removed:
            self.cb.catalog_changed(self.integration, changed, sorted(removed), False)

    async def _call(self, payload: dict[str, Any], wait_s: float = CALL_TIMEOUT_S) -> Any:
        ws = self._ws
        if ws is None:
            raise DeviceError("HA_NOT_CONNECTED", "Home Assistant is not connected.", hint=self._detail, status=503)
        mid = next(self._ids)
        fut: asyncio.Future[dict[str, Any]] = asyncio.get_running_loop().create_future()
        self._pending[mid] = fut
        try:
            await ws.send(json.dumps({**payload, "id": mid}))
            msg = await asyncio.wait_for(fut, timeout=wait_s)
        except TimeoutError as err:
            raise DeviceError("HA_TIMEOUT", "Home Assistant did not answer in time.", status=504) from err
        except ConnectionClosed as err:
            raise DeviceError("HA_NOT_CONNECTED", "Home Assistant connection closed.", status=503) from err
        finally:
            self._pending.pop(mid, None)
        if msg.get("type") == "result" and not msg.get("success", False):
            error = msg.get("error") or {}
            failure = DeviceError(
                "HA_SERVICE_FAILED",
                f"Home Assistant refused the request: {str(error.get('message') or error.get('code') or 'error')[:200]}",
                status=502,
            )
            failure.upstream = str(error.get("code") or "error")[:64]  # type: ignore[attr-defined]
            raise failure
        return msg.get("result")

    # ------------------------------------------------------------------ device mapping

    def _spec(self, entity_id: str) -> EntitySpec:
        return describe(entity_id, self._states.get(entity_id), self._ctx)

    def _location_of(
        self, entity_id: str
    ) -> tuple[dict[str, Any] | None, dict[str, Any] | None, dict[str, Any] | None]:
        """(device, area, floor) registry entries of an entity (area: entity override, else device)."""
        reg = self._registry["entity"].get(entity_id) or {}
        dev = self._registry["device"].get(str(reg.get("device_id"))) if reg.get("device_id") else None
        area_id = reg.get("area_id") or (dev or {}).get("area_id")
        area = self._registry["area"].get(str(area_id)) if area_id else None
        floor = self._registry["floor"].get(str(area.get("floor_id"))) if area and area.get("floor_id") else None
        return dev, area, floor

    def _meta(self, entity_id: str, spec: EntitySpec) -> dict[str, Any]:
        st = self._states.get(entity_id) or {}
        attrs = st.get("attributes") or {}
        reg = self._registry["entity"].get(entity_id) or {}
        dev, area, floor = self._location_of(entity_id)
        return {
            "entityId": entity_id,
            "domain": domain_of(entity_id),
            "deviceClass": attrs.get("device_class") if isinstance(attrs.get("device_class"), str) else None,
            "unit": spec.unit,
            "area": {"id": area.get("area_id"), "name": str(area.get("name") or "")[:64]} if area else None,
            "floor": (
                {"id": floor.get("floor_id"), "name": str(floor.get("name") or "")[:64], "level": floor.get("level")}
                if floor
                else None
            ),
            "device": (
                {
                    "id": dev.get("id"),
                    "name": str(dev.get("name_by_user") or dev.get("name") or "")[:64] or None,
                    "manufacturer": str(dev.get("manufacturer") or "")[:64] or None,
                    "model": str(dev.get("model") or "")[:64] or None,
                }
                if dev
                else None
            ),
            "integration": reg.get("platform"),
            "known": spec.known,
            "attributes": sanitize_attributes(attrs),
            "lastChanged": st.get("last_changed"),
        }

    def _apply(self, entity_id: str) -> None:
        st = self._states.get(entity_id)
        for dev_id in self._by_entity.get(entity_id, []):
            if st is None:
                reg = self._registry["entity"].get(entity_id)
                if reg is not None and reg.get("disabled_by"):
                    self.cb.device_connection(
                        dev_id,
                        "unavailable",
                        error_info("HA_ENTITY_DISABLED", f"{entity_id} is disabled in Home Assistant"),
                    )
                else:
                    self.cb.device_connection(
                        dev_id,
                        "error",
                        error_info("HA_ENTITY_NOT_FOUND", f"{entity_id} does not exist in Home Assistant"),
                    )
                continue
            spec = self._spec(entity_id)
            attrs = st.get("attributes") or {}
            diag = {"entityId": entity_id, "friendlyName": attrs.get("friendly_name"), "haVersion": self._ha_version}
            details: dict[str, Any] = {
                "capabilities": frozenset(spec.capabilities),
                "commands": tuple(spec.commands),
                "constraints": spec.constraints,
                "sensitive": frozenset(spec.sensitive),
                "meta": self._meta(entity_id, spec),
                "diagnostics": diag,
            }
            if st.get("state") == "unavailable":
                self.cb.device_connection(
                    dev_id,
                    "unavailable",
                    error_info("HA_ENTITY_UNAVAILABLE", f"{entity_id} is unavailable in Home Assistant"),
                    **details,
                )
                continue
            self.cb.device_connection(dev_id, "online", model=f"Home Assistant {domain_of(entity_id)}", **details)
            self.cb.device_state(dev_id, spec.reported, "event", replace=True)
            for want, fut in self._waiters.get(entity_id, []):
                if not fut.done() and state_matches(want, spec.reported):
                    fut.set_result(True)

    def capabilities(self, device: DeviceConfig) -> frozenset[Capability]:
        assert isinstance(device, HomeAssistantDevice)
        return frozenset(self._spec(device.entity_id).capabilities) if device.entity_id in self._states else frozenset()

    async def sync(self, devices: list[DeviceConfig]) -> None:
        self._devices = {d.id: d for d in devices if isinstance(d, HomeAssistantDevice)}
        before = set(self._by_entity)
        self._by_entity = {}
        for d in self._devices.values():
            self._by_entity.setdefault(d.entity_id, []).append(d.id)
        for entity_id in before ^ set(self._by_entity):
            self._mark_dirty(entity_id)  # the catalog shows which entities are added
        if self._ws is not None:
            for entity_id in self._by_entity:
                self._apply(entity_id)
        else:
            status = {"auth_failed": "unauthorized", "not_configured": "error"}.get(
                self._state, "offline" if self._state == "disconnected" else "unknown"
            )
            self._mark_devices(status, self._last_error)

    async def validate_new(self, device: DeviceConfig, credentials: dict[str, str] | None) -> DeviceConfig:
        assert isinstance(device, HomeAssistantDevice)
        if self._ws is None:
            raise DeviceError(
                "HA_NOT_CONNECTED", "Connect Home Assistant before adding its entities.", hint=self._detail, status=409
            )
        reg = self._registry["entity"].get(device.entity_id)
        if device.entity_id not in self._states and reg is None:
            raise DeviceError(
                "HA_ENTITY_NOT_FOUND", f"{device.entity_id} does not exist in Home Assistant.", status=404
            )
        if reg is not None and isinstance(reg.get("id"), str) and not device.registry_id:
            device = device.model_copy(update={"registry_id": reg["id"][:64]})
        return device

    def _relink_renamed(self) -> None:
        """Devices whose entity_id vanished while the hub was offline follow their registry id."""
        by_registry_id = {
            str(e["id"]): entity_id for entity_id, e in self._registry["entity"].items() if isinstance(e.get("id"), str)
        }
        for d in list(self._devices.values()):
            if d.entity_id in self._states or d.entity_id in self._registry["entity"] or not d.registry_id:
                continue
            new = by_registry_id.get(d.registry_id)
            if new and new != d.entity_id:
                self.cb.entity_renamed(self.integration, d.entity_id, new)

    # ------------------------------------------------------------------ catalog

    def entity_json(self, entity_id: str) -> dict[str, Any] | None:
        """One catalog entry: what the entity is, where it is, what it can do and its state."""
        st = self._states.get(entity_id)
        reg = self._registry["entity"].get(entity_id)
        if st is None and reg is None:
            return None
        spec = self._spec(entity_id)
        attrs = (st or {}).get("attributes") or {}
        meta = self._meta(entity_id, spec)
        if st is None:
            availability = "disabled" if reg and reg.get("disabled_by") else "not_loaded"
        else:
            availability = "unavailable" if st.get("state") == "unavailable" else "available"
        name = attrs.get("friendly_name") or (reg or {}).get("name") or (reg or {}).get("original_name") or entity_id
        return {
            "entityId": entity_id,
            "name": str(name)[:128],
            "domain": meta["domain"],
            "deviceClass": meta["deviceClass"],
            "type": spec.type,
            "types": list(ha_types_for(meta["domain"])),
            "known": spec.known,
            "state": str(st.get("state"))[:255] if st and st.get("state") is not None else None,
            "reported": spec.reported,
            "capabilities": sorted(c.value for c in spec.capabilities),
            "commands": spec.commands,
            "constraints": spec.constraints,
            "sensitiveCommands": sorted(spec.sensitive),
            "unit": spec.unit,
            "availability": availability,
            "attributes": meta["attributes"],
            "area": meta["area"],
            "floor": meta["floor"],
            "device": meta["device"],
            "integration": meta["integration"],
            "registryId": (reg or {}).get("id"),
            "entityCategory": (reg or {}).get("entity_category"),
            "hiddenInHa": bool(reg and reg.get("hidden_by")),
            "disabledInHa": bool(reg and reg.get("disabled_by")),
            "icon": (reg or {}).get("icon") or (attrs.get("icon") if isinstance(attrs.get("icon"), str) else None),
            "lastChanged": (st or {}).get("last_changed"),
            "lastUpdated": (st or {}).get("last_updated"),
            "adopted": list(self._by_entity.get(entity_id, [])),
        }

    def catalog(self) -> dict[str, Any]:
        """Every entity HA exposes to this token: states plus registry-only (disabled/not loaded) ones."""
        ids = sorted(set(self._states) | set(self._registry["entity"]))
        truncated = len(ids) > MAX_CATALOG
        entities = [e for e in (self.entity_json(x) for x in ids[:MAX_CATALOG]) if e is not None]
        areas = [
            {"id": a.get("area_id"), "name": str(a.get("name") or "")[:64], "floorId": a.get("floor_id")}
            for a in self._registry["area"].values()
        ]
        floors = [
            {"id": f.get("floor_id"), "name": str(f.get("name") or "")[:64], "level": f.get("level")}
            for f in self._registry["floor"].values()
        ]
        return {
            "connected": self._ws is not None,
            "revision": self._revision,
            "total": len(ids),
            "truncated": truncated,
            "entities": entities,
            "areas": sorted(areas, key=lambda a: a["name"].lower()),
            "floors": sorted(floors, key=lambda f: (f["level"] if isinstance(f["level"], int) else 999, f["name"])),
            "registries": dict(self._registry_status),
        }

    def entities(self) -> list[dict[str, Any]]:
        """Legacy list (bridge <= 2.0 UI): now every domain, with the old field names kept."""
        out = []
        for e in self.catalog()["entities"]:
            out.append({**e, "suggestedType": e["type"], "added": bool(e["adopted"])})
        return out

    def diagnostics(self) -> dict[str, Any]:
        url, _token, _verify, source = self.config()
        ids = set(self._states) | set(self._registry["entity"])
        by_domain: dict[str, int] = {}
        for entity_id in ids:
            by_domain[domain_of(entity_id)] = by_domain.get(domain_of(entity_id), 0) + 1
        issues: list[dict[str, str]] = []
        if self._ws is not None:
            for kind in REGISTRY_KINDS:
                code = self._registry_status.get(kind, "ok")
                if code == "ok":
                    continue
                why = (
                    "the Home Assistant user of this token may not read it"
                    if code == "unauthorized"
                    else "this Home Assistant version does not provide it"
                    if code == "unknown_command"
                    else f"Home Assistant answered '{code}'"
                )
                issues.append(
                    {
                        "code": f"HA_REGISTRY_{kind.upper()}",
                        "message": f"{kind.capitalize()} registry unavailable ({why}): {_CONSEQUENCE[kind]}.",
                    }
                )
            for event_type, code in self._subscriptions.items():
                if code != "ok":
                    issues.append(
                        {"code": "HA_SUBSCRIPTION_REFUSED", "message": f"Live '{event_type}' events refused ({code})."}
                    )
        missing = [x for x in self._by_entity if x not in ids] if self._ws is not None else []
        if missing:
            issues.append(
                {
                    "code": "HA_ADOPTED_MISSING",
                    "message": f"{len(missing)} added entities no longer exist in Home Assistant.",
                }
            )
        unknown = sorted(d for d in by_domain if d not in _known_domains())
        return {
            "state": self._state,
            "detail": self._detail,
            "url": url,
            "source": source,
            "haVersion": self._ha_version,
            "locationName": self._location,
            "temperatureUnit": self._ctx.get("temperature_unit"),
            "connectedSince": _iso(self._stats["connectedAt"]) if self._ws is not None else None,
            "sessions": self._stats["sessions"],
            "eventsReceived": self._stats["events"],
            "lastEventAt": _iso(self._stats["lastEventAt"]),
            "entities": {
                "total": len(ids),
                "withState": len(self._states),
                "unavailable": sum(1 for s in self._states.values() if s.get("state") == "unavailable"),
                "disabled": sum(1 for e in self._registry["entity"].values() if e.get("disabled_by")),
                "byDomain": dict(sorted(by_domain.items())),
                "genericDomains": unknown,
            },
            "registries": {k: self._registry_status.get(k, "not_loaded") for k in REGISTRY_KINDS},
            "subscriptions": dict(self._subscriptions),
            "added": len(self._by_entity),
            "addedMissing": missing[:50],
            "issues": issues,
        }

    async def resync(self) -> dict[str, Any]:
        """Manual synchronisation: reload states and registries now."""
        if self._ws is None:
            raise DeviceError("HA_NOT_CONNECTED", "Home Assistant is not connected.", hint=self._detail, status=503)
        await self._load_all()
        self._relink_renamed()
        for entity_id in list(self._by_entity):
            self._apply(entity_id)
        self._resync = True
        self._ensure_flush()
        return {
            "entities": len(set(self._states) | set(self._registry["entity"])),
            "registries": dict(self._registry_status),
        }

    async def test(self, url: str | None, token: str | None, verify: bool) -> dict[str, Any]:
        stored_url, stored_token, stored_verify, _ = self.config()
        url, token = url or stored_url, token or stored_token
        if not url or not token:
            raise DeviceError("HA_NOT_CONFIGURED", "Enter the Home Assistant URL and an access token.", status=400)
        try:
            ws = await self._open(url, verify if url else stored_verify)
        except (OSError, TimeoutError, InvalidHandshake, InvalidURI, ValueError) as err:
            raise DeviceError(
                "HA_UNREACHABLE", f"Cannot reach Home Assistant at {url}: {self._describe(err)}", status=502
            ) from err
        try:
            version = await self._handshake(ws, token)
            await ws.send(json.dumps({"id": 1, "type": "get_config"}))
            cfg = json.loads(await asyncio.wait_for(ws.recv(), timeout=10))
            result = cfg.get("result") or {}
            return {"ok": True, "version": version, "locationName": result.get("location_name")}
        except _AuthFailed as err:
            raise DeviceError("HA_AUTH_FAILED", "Home Assistant rejected the access token.", status=400) from err
        except (TimeoutError, ValueError, ConnectionClosed) as err:
            raise DeviceError(
                "HA_UNREACHABLE", f"Home Assistant handshake failed: {self._describe(err)}", status=502
            ) from err
        finally:
            with contextlib.suppress(Exception):
                await ws.close()

    # ------------------------------------------------------------------ commands

    def validate_command(self, device: DeviceConfig, cmd: DeviceCommand) -> None:
        assert isinstance(device, HomeAssistantDevice)
        validate_constraints(device.entity_id, self._spec(device.entity_id), cmd)

    def is_sensitive(self, device: DeviceConfig, cmd: DeviceCommand) -> bool:
        assert isinstance(device, HomeAssistantDevice)
        return cmd.command in self._spec(device.entity_id).sensitive

    def expected(self, device: DeviceConfig, cmd: DeviceCommand, current: dict[str, Any]) -> dict[str, Any]:
        assert isinstance(device, HomeAssistantDevice)
        return expected(device.entity_id, self._spec(device.entity_id), cmd, current)

    async def execute(self, device: DeviceConfig, cmd: DeviceCommand) -> CommandResult:
        assert isinstance(device, HomeAssistantDevice)
        if self._ws is None:
            raise DeviceError("HA_NOT_CONNECTED", "Home Assistant is not connected.", hint=self._detail, status=503)
        entity_id = device.entity_id
        domain, service, data = service_for(entity_id, cmd)
        spec = self._spec(entity_id)
        want = expected(entity_id, spec, cmd, spec.reported)
        fut: asyncio.Future[bool] | None = None
        if want:
            fut = asyncio.get_running_loop().create_future()
            self._waiters.setdefault(entity_id, []).append((want, fut))
        try:
            await self._call(
                {
                    "type": "call_service",
                    "domain": domain,
                    "service": service,
                    "service_data": data,
                    "target": {"entity_id": entity_id},
                }
            )
            if fut is None:
                return CommandResult("accepted", "service_call_ok", "Home Assistant accepted the service call.")
            try:
                await asyncio.wait_for(asyncio.shield(fut), timeout=CONFIRM_TIMEOUT_S)
                return CommandResult("confirmed", "service_call_ok", "Home Assistant reported the new state.")
            except TimeoutError:
                return CommandResult(
                    "accepted",
                    "service_call_ok",
                    "Home Assistant accepted the call but has not reported the new state yet.",
                )
        finally:
            if fut is not None:
                waiters = self._waiters.get(entity_id, [])
                self._waiters[entity_id] = [w for w in waiters if w[1] is not fut]
                if not fut.done():
                    fut.cancel()

    # ------------------------------------------------------------------ status

    def status(self) -> IntegrationStatus:
        url, _token, _verify, source = self.config()
        return IntegrationStatus(
            "homeassistant",
            self._state,
            self._detail,
            self._last_success,
            self._last_error,
            {
                "url": url,
                "source": source,
                "haVersion": self._ha_version,
                "entities": len(set(self._states) | set(self._registry["entity"])),
                "registries": {k: self._registry_status.get(k, "not_loaded") for k in REGISTRY_KINDS},
            },
        )


def _iso(ts: float | None) -> str | None:
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(ts)) if ts else None


def _known_domains() -> frozenset[str]:
    from ..ha_entities import HANDLERS

    return frozenset(HANDLERS)

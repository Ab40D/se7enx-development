"""HTTP API of the device layer (mounted by ``create_app``).

Every route requires a session holding a specific permission (see ``core/rbac.py``). Commands
share the existing per-session and global rate limits; configuration changes have their own limit.
Credentials are accepted on input only: they are written to ``secrets.json`` and never returned.
Configuration changes and every command (with its real outcome) go to the audit ledger.
"""

from __future__ import annotations

import json
import logging
import re
import time
from collections.abc import Awaitable, Callable
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, Path, Query, Request
from fastapi.responses import JSONResponse, Response
from pydantic import Field

from .auth import Auth, client_ip
from .config import normalize_ha_url
from .core.audit import AuditLog
from .core.rbac import PERMISSIONS
from .devices.adapters.homeassistant import HomeAssistantAdapter
from .devices.adapters.mqtt import MqttAdapter
from .devices.model import (
    DEVICE_ID_PATTERN,
    ENTITY_ID_PATTERN,
    ApiModel,
    DeviceCommand,
    DeviceConfig,
    DeviceError,
    DevicePatch,
    HomeAssistantDevice,
    MqttDevice,
)
from .devices.registry import DeviceRegistry
from .devices.store import MqttSettings, NodeRedFlow
from .nodered import NodeRedService
from .security import Session, SlidingWindowLimiter

audit = logging.getLogger("se7enx.audit")


class Credentials(ApiModel):
    username: str | None = Field(default=None, min_length=1, max_length=64)
    password: str = Field(min_length=1, max_length=128)


class AddDeviceRequest(ApiModel):
    device: DeviceConfig
    credentials: Credentials | None = None


class HomeAssistantConfigRequest(ApiModel):
    url: str = Field(min_length=1, max_length=300)
    # Write-only: stored in secrets.json, never returned. Omit to keep the stored token.
    token: str | None = Field(default=None, min_length=8, max_length=4096)
    verify_tls: bool = True


class HomeAssistantTestRequest(ApiModel):
    url: str | None = Field(default=None, min_length=1, max_length=300)
    token: str | None = Field(default=None, min_length=8, max_length=4096)
    verify_tls: bool = True


class ShellyIdentifyRequest(ApiModel):
    host: str = Field(min_length=1, max_length=253)
    username: str | None = Field(default=None, min_length=1, max_length=64)
    password: str | None = Field(default=None, min_length=1, max_length=128)


DeviceId = Path(pattern=DEVICE_ID_PATTERN, max_length=48)


class MqttConfigRequest(ApiModel):
    host: str = Field(min_length=1, max_length=253)
    port: int = Field(default=1883, ge=1, le=65535)
    tls: bool = False
    tls_insecure: bool = False
    username: str | None = Field(default=None, max_length=128)
    password: str | None = Field(default=None, min_length=1, max_length=256)
    clear_password: bool = False
    client_id: str = Field(default="se7enx-hub", pattern=r"^[A-Za-z0-9_.:-]{1,64}$")
    keepalive_s: int = Field(default=30, ge=5, le=600)
    discovery: bool = True
    discovery_prefix: str = Field(default="homeassistant", max_length=256)
    base_topic: str = Field(default="se7enx", max_length=256)
    inspector_filters: list[Annotated[str, Field(max_length=256)]] = Field(default_factory=list, max_length=10)

    def settings(self) -> MqttSettings:
        return MqttSettings.model_validate(self.model_dump(exclude={"password", "clear_password"}))


class NodeRedConfigRequest(ApiModel):
    url: str = Field(min_length=1, max_length=300)
    verify_tls: bool = True
    auth: Literal["none", "bearer", "basic"] = "none"
    username: str | None = Field(default=None, max_length=128)
    secret: str | None = Field(default=None, min_length=1, max_length=512)
    clear_secret: bool = False
    flows: list[NodeRedFlow] = Field(default_factory=list, max_length=50)


class NodeRedHookRequest(ApiModel):
    id: str = Field(pattern=r"^[a-z0-9][a-z0-9-]{0,31}$")
    name: str = Field(min_length=1, max_length=64)


class NodeRedTriggerRequest(ApiModel):
    payload: dict[str, Any] = Field(default_factory=dict)


class MqttAdoptRequest(ApiModel):
    keys: list[Annotated[str, Field(max_length=300)]] = Field(min_length=1, max_length=200)
    room_id: str | None = Field(default=None, pattern=r"^room-[0-9a-f]{8}$")


class AdoptRequest(ApiModel):
    entity_ids: list[Annotated[str, Field(pattern=ENTITY_ID_PATTERN, max_length=255)]] = Field(
        min_length=1, max_length=500
    )
    room_id: str | None = Field(default=None, pattern=r"^room-[0-9a-f]{8}$")


def _unique_id(entity_id: str, taken: set[str]) -> str:
    """A stable ASCII device id from the entity_id (names may be in any script)."""
    base = re.sub(r"[^a-z0-9]+", "-", entity_id.lower()).strip("-")[:44] or "ha-entity"
    candidate, n = base, 2
    while candidate in taken:
        candidate, n = f"{base[:40]}-{n}", n + 1
    return candidate


# Command source (DeviceCommand.source) → audit ledger source
LEDGER_SOURCE = {"gesture": "gesture", "voice": "voice", "assistant": "assistant", "test": "test"}


def build_device_router(
    registry: DeviceRegistry,
    auth: Auth,
    ledger: AuditLog,
    limit: Callable[[SlidingWindowLimiter, str, str], None],
    cmd_limiter: SlidingWindowLimiter,
    global_cmd_limiter: SlidingWindowLimiter,
    on_removed: Callable[[str], None] | None = None,
    nodered: NodeRedService | None = None,
) -> APIRouter:
    r = APIRouter(prefix="/api/v1")
    require: Callable[[str], Callable[..., Awaitable[Session]]] = auth.require
    need = {p: require(p) for p in PERMISSIONS}

    def record(
        session: Session,
        request: Request,
        action: str,
        target_id: str | None,
        target_type: str = "device",
        **details: Any,
    ) -> None:
        ledger.record(
            action,
            actor=auth.actor(session),
            source="ui",
            ip=client_ip(request),
            target_type=target_type,
            target_id=target_id,
            details=details,
        )

    config_limiter = SlidingWindowLimiter(30, 60.0)
    read_limiter = SlidingWindowLimiter(20, 10.0)
    entity_limiter = SlidingWindowLimiter(600, 60.0)
    identify_limiter = SlidingWindowLimiter(10, 60.0)

    @r.get("/devices")
    async def list_devices(_s: Session = Depends(need["device.view"])) -> dict[str, Any]:
        return {"devices": registry.list_json(), "safety": registry.safety_json()}

    @r.get("/devices/{device_id}")
    async def get_device(device_id: str = DeviceId, _s: Session = Depends(need["device.view"])) -> dict[str, Any]:
        return registry.device_json(device_id)

    @r.post("/devices", status_code=201)
    async def add_device(
        body: AddDeviceRequest, request: Request, session: Session = Depends(need["device.configure"])
    ) -> dict[str, Any]:
        limit(config_limiter, session.id, "configuration changes")
        creds = body.credentials.model_dump(exclude_none=True) if body.credentials else None
        result = await registry.add(body.device, creds, session.client_name)
        record(
            session, request, "device.added", body.device.id, integration=body.device.integration, type=body.device.type
        )
        return result

    @r.patch("/devices/{device_id}")
    async def patch_device(
        body: DevicePatch,
        request: Request,
        device_id: str = DeviceId,
        session: Session = Depends(need["device.configure"]),
    ) -> dict[str, Any]:
        limit(config_limiter, session.id, "configuration changes")
        result = await registry.update(device_id, body, session.client_name)
        changed = sorted(body.model_dump(exclude_unset=True, exclude={"acknowledge_real_control"}))
        action = "device.control_enabled" if body.control_enabled else "device.updated"
        record(session, request, action, device_id, fields=changed, controlEnabled=body.control_enabled)
        return result

    @r.delete("/devices/{device_id}", status_code=204)
    async def delete_device(
        request: Request, device_id: str = DeviceId, session: Session = Depends(need["device.configure"])
    ) -> Response:
        limit(config_limiter, session.id, "configuration changes")
        await registry.remove(device_id, session.client_name)
        if on_removed is not None:
            on_removed(device_id)
        record(session, request, "device.removed", device_id)
        return Response(status_code=204)

    @r.post("/devices/{device_id}/commands")
    async def device_command(
        body: DeviceCommand,
        request: Request,
        device_id: str = DeviceId,
        session: Session = Depends(need["device.control"]),
    ) -> dict[str, Any]:
        limit(cmd_limiter, session.id, "commands")
        limit(global_cmd_limiter, "global", "commands on this hub")
        source = LEDGER_SOURCE.get(body.source, "ui")
        # Alarm/lock codes are forwarded to the device and never written to the ledger.
        logged = {k: v for k, v in body.params.items() if k != "pin"}
        if "pin" in body.params:
            logged["pinProvided"] = True
        sensitive_ok = "device.control_sensitive" in session.permissions
        try:
            result = await registry.execute(device_id, body, session.client_name, allow_sensitive=sensitive_ok)
        except DeviceError as err:
            ledger.record(
                "device.command",
                actor=auth.actor(session),
                source=source,
                ip=client_ip(request),
                outcome="denied" if err.status in (403, 423) else "failed",
                target_type="device",
                target_id=device_id,
                details={"command": body.command, "params": logged, "error": err.code, "confirmed": body.confirmed},
            )
            raise
        ledger.record(
            "device.command",
            actor=auth.actor(session),
            source=source,
            ip=client_ip(request),
            outcome=str(result.get("outcome", "ok")),
            target_type="device",
            target_id=device_id,
            details={
                "command": body.command,
                "params": logged,
                "delivery": result.get("delivery"),
                "confirmed": body.confirmed,
            },
        )
        return result

    @r.post("/devices/{device_id}/refresh")
    async def refresh_device(
        device_id: str = DeviceId, session: Session = Depends(need["device.view"])
    ) -> dict[str, Any]:
        limit(read_limiter, session.id, "refresh requests")
        return await registry.refresh(device_id)

    @r.post("/integrations/shelly/identify")
    async def shelly_identify(
        body: ShellyIdentifyRequest, session: Session = Depends(need["integration.configure"])
    ) -> dict[str, Any]:
        """Read model, firmware, generation and channels of ONE explicitly entered device. Nothing is saved."""
        limit(identify_limiter, session.id, "identify requests")
        adapter = registry.adapters.get("shelly")
        identify = getattr(adapter, "identify", None)
        if identify is None:
            raise DeviceError("INTEGRATION_UNAVAILABLE", "The Shelly integration is not available.", status=404)
        return await identify(body.host, body.username, body.password)

    def ha_adapter() -> HomeAssistantAdapter:
        adapter = registry.adapters.get("homeassistant")
        if not isinstance(adapter, HomeAssistantAdapter):
            raise DeviceError("INTEGRATION_UNAVAILABLE", "The Home Assistant integration is not available.", status=404)
        return adapter

    def ha_url(value: str) -> str:
        try:
            return normalize_ha_url(value)
        except ValueError as err:
            raise DeviceError("VALIDATION_ERROR", f"Home Assistant URL {err}.", status=422) from err

    @r.get("/integrations/homeassistant")
    async def ha_get(_s: Session = Depends(need["integration.view"])) -> dict[str, Any]:
        a = ha_adapter()
        return {"status": a.status().to_dict(), "config": a.config_json()}

    @r.put("/integrations/homeassistant")
    async def ha_put(
        body: HomeAssistantConfigRequest, request: Request, session: Session = Depends(need["integration.configure"])
    ) -> dict[str, Any]:
        limit(config_limiter, session.id, "configuration changes")
        a = ha_adapter()
        await a.configure(ha_url(body.url), body.token, body.verify_tls)
        audit.info("client %r configured Home Assistant at %s", session.client_name, a.config_json()["url"])
        ledger.record(
            "integration.configured",
            actor=auth.actor(session),
            source="ui",
            ip=client_ip(request),
            target_type="integration",
            target_id="homeassistant",
            details={"url": a.config_json()["url"], "tokenChanged": body.token is not None},
        )
        return {"status": a.status().to_dict(), "config": a.config_json()}

    @r.delete("/integrations/homeassistant", status_code=204)
    async def ha_delete(request: Request, session: Session = Depends(need["integration.configure"])) -> Response:
        limit(config_limiter, session.id, "configuration changes")
        await ha_adapter().unconfigure()
        audit.info("client %r removed the Home Assistant configuration", session.client_name)
        ledger.record(
            "integration.removed",
            actor=auth.actor(session),
            source="ui",
            ip=client_ip(request),
            target_type="integration",
            target_id="homeassistant",
        )
        return Response(status_code=204)

    @r.post("/integrations/homeassistant/test")
    async def ha_test(
        body: HomeAssistantTestRequest, session: Session = Depends(need["integration.configure"])
    ) -> dict[str, Any]:
        limit(identify_limiter, session.id, "connection tests")
        return await ha_adapter().test(ha_url(body.url) if body.url else None, body.token, body.verify_tls)

    @r.get("/integrations/homeassistant/entities")
    async def ha_entities(_s: Session = Depends(need["integration.configure"])) -> dict[str, Any]:
        return {"entities": ha_adapter().entities()}

    @r.get("/integrations/homeassistant/catalog")
    async def ha_catalog(
        session: Session = Depends(need["integration.view"]),
        domain: Annotated[str | None, Query(max_length=400, pattern=r"^[a-z0-9_,]*$")] = None,
        area: Annotated[str | None, Query(max_length=128)] = None,
        floor: Annotated[str | None, Query(max_length=128)] = None,
        availability: Annotated[str | None, Query(pattern=r"^(available|unavailable|disabled|not_loaded)$")] = None,
        adopted: bool | None = None,
        q: Annotated[str | None, Query(max_length=100)] = None,
        limit_: Annotated[int, Query(alias="limit", ge=1, le=20000)] = 20000,
        offset: Annotated[int, Query(ge=0)] = 0,
    ) -> dict[str, Any]:
        """Every Home Assistant entity visible to the configured token, normalized. Filters are optional."""
        limit(read_limiter, session.id, "catalog requests")
        cat = ha_adapter().catalog()
        counts: dict[str, int] = {}
        for e in cat["entities"]:
            counts[e["domain"]] = counts.get(e["domain"], 0) + 1
        domains = {d for d in (domain or "").split(",") if d}
        needle = (q or "").strip().lower()

        def keep(e: dict[str, Any]) -> bool:
            if domains and e["domain"] not in domains:
                return False
            if area is not None and (e["area"] or {}).get("id") != (area or None):
                return False
            if floor is not None and (e["floor"] or {}).get("id") != (floor or None):
                return False
            if availability and e["availability"] != availability:
                return False
            if adopted is not None and bool(e["adopted"]) is not adopted:
                return False
            return not needle or needle in e["entityId"] or needle in e["name"].lower()

        matching = [e for e in cat["entities"] if keep(e)]
        return {
            **cat,
            "entities": matching[offset : offset + limit_],
            "matching": len(matching),
            "countsByDomain": dict(sorted(counts.items())),
        }

    @r.get("/integrations/homeassistant/catalog/{entity_id}")
    async def ha_catalog_entity(
        entity_id: Annotated[str, Path(pattern=ENTITY_ID_PATTERN, max_length=255)],
        session: Session = Depends(need["integration.view"]),
    ) -> dict[str, Any]:
        limit(entity_limiter, session.id, "entity requests")
        entry = ha_adapter().entity_json(entity_id)
        if entry is None:
            raise DeviceError("HA_ENTITY_NOT_FOUND", f"{entity_id} does not exist in Home Assistant.", status=404)
        return entry

    @r.get("/integrations/homeassistant/diagnostics")
    async def ha_diagnostics(_s: Session = Depends(need["integration.view"])) -> dict[str, Any]:
        return ha_adapter().diagnostics()

    @r.post("/integrations/homeassistant/sync")
    async def ha_sync(session: Session = Depends(need["integration.view"])) -> dict[str, Any]:
        limit(config_limiter, session.id, "synchronisations")
        return await ha_adapter().resync()

    @r.post("/integrations/homeassistant/adopt")
    async def ha_adopt(
        body: AdoptRequest, request: Request, session: Session = Depends(need["device.configure"])
    ) -> dict[str, Any]:
        """Add Home Assistant entities as SE7ENX devices (control stays disabled until enabled per device)."""
        limit(config_limiter, session.id, "configuration changes")
        a = ha_adapter()
        taken = {d.id for d in registry.store.config.devices}
        devices: list[DeviceConfig] = []
        skipped: list[dict[str, str]] = []
        for entity_id in dict.fromkeys(body.entity_ids):
            entry = a.entity_json(entity_id)
            if entry is None:
                skipped.append({"entityId": entity_id, "error": "HA_ENTITY_NOT_FOUND"})
                continue
            if entry["adopted"]:
                skipped.append({"entityId": entity_id, "error": "ALREADY_ADDED"})
                continue
            device_id = _unique_id(entity_id, taken)
            taken.add(device_id)
            metadata: dict[str, Any] = {"roomId": body.room_id} if body.room_id else {}
            if entry["area"] and entry["area"].get("name"):
                metadata["room"] = entry["area"]["name"][:48]
            devices.append(
                HomeAssistantDevice(
                    integration="homeassistant",
                    id=device_id,
                    name=(entry["name"] or entity_id)[:64],
                    type=entry["type"],
                    entity_id=entity_id,
                    metadata=metadata,
                )
            )
        added, failed = await registry.add_many(devices, session.client_name)
        skipped += failed
        record(
            session,
            request,
            "device.added",
            None,
            integration="homeassistant",
            count=len(added),
            entities=[d["config"].get("entityId") for d in added][:50],
        )
        return {"added": added, "skipped": skipped}

    # ------------------------------------------------------------------ MQTT

    def mqtt_adapter() -> MqttAdapter:
        adapter = registry.adapters.get("mqtt")
        if not isinstance(adapter, MqttAdapter):
            raise DeviceError("INTEGRATION_UNAVAILABLE", "The MQTT integration is not available.", status=404)
        return adapter

    @r.get("/integrations/mqtt")
    async def mqtt_get(_s: Session = Depends(need["integration.view"])) -> dict[str, Any]:
        a = mqtt_adapter()
        return {"status": a.status().to_dict(), "config": a.config_json()}

    @r.put("/integrations/mqtt")
    async def mqtt_put(
        body: MqttConfigRequest, request: Request, session: Session = Depends(need["integration.configure"])
    ) -> dict[str, Any]:
        limit(config_limiter, session.id, "configuration changes")
        a = mqtt_adapter()
        await a.configure(body.settings(), body.password, body.clear_password)
        ledger.record(
            "integration.configured",
            actor=auth.actor(session),
            source="ui",
            ip=client_ip(request),
            target_type="integration",
            target_id="mqtt",
            details={
                "host": body.host,
                "port": body.port,
                "tls": body.tls,
                "passwordChanged": body.password is not None,
            },
        )
        return {"status": a.status().to_dict(), "config": a.config_json()}

    @r.delete("/integrations/mqtt", status_code=204)
    async def mqtt_delete(request: Request, session: Session = Depends(need["integration.configure"])) -> Response:
        limit(config_limiter, session.id, "configuration changes")
        await mqtt_adapter().unconfigure()
        ledger.record(
            "integration.removed",
            actor=auth.actor(session),
            source="ui",
            ip=client_ip(request),
            target_type="integration",
            target_id="mqtt",
        )
        return Response(status_code=204)

    @r.post("/integrations/mqtt/test")
    async def mqtt_test(
        body: MqttConfigRequest, session: Session = Depends(need["integration.configure"])
    ) -> dict[str, Any]:
        limit(identify_limiter, session.id, "connection tests")
        a = mqtt_adapter()
        stored = a.store.mqtt_password() if body.username and not body.password else None
        return await a.test(body.settings(), body.password or stored)

    @r.get("/integrations/mqtt/discovered")
    async def mqtt_discovered(_s: Session = Depends(need["integration.view"])) -> dict[str, Any]:
        return {"proposals": mqtt_adapter().discovered()}

    @r.get("/integrations/mqtt/inspector")
    async def mqtt_inspector(
        _s: Session = Depends(need["integration.view"]),
        limit_: Annotated[int, Query(alias="limit", ge=1, le=300)] = 100,
    ) -> dict[str, Any]:
        """Recent messages on subscribed topics; secret-looking fields are redacted."""
        return {"messages": mqtt_adapter().inspector(limit_)}

    @r.post("/integrations/mqtt/adopt")
    async def mqtt_adopt(
        body: MqttAdoptRequest, request: Request, session: Session = Depends(need["device.configure"])
    ) -> dict[str, Any]:
        """Add discovered MQTT entities as devices (validated like manual ones; control stays disabled)."""
        limit(config_limiter, session.id, "configuration changes")
        a = mqtt_adapter()
        taken = {d.id for d in registry.store.config.devices}
        devices: list[DeviceConfig] = []
        skipped: list[dict[str, str]] = []
        for key in dict.fromkeys(body.keys):
            p = a.proposal(key)
            if p is None:
                skipped.append({"entityId": key, "error": "NOT_DISCOVERED"})
                continue
            if not p.get("supported"):
                skipped.append({"entityId": key, "error": "UNSUPPORTED"})
                continue
            fields: dict[str, Any] = {
                "integration": "mqtt",
                "id": _unique_id(f"mqtt-{p.get('uniqueId') or key}", taken),
                "name": (p.get("name") or key)[:64],
                "type": p["suggestedType"],
                "metadata": {"roomId": body.room_id} if body.room_id else {},
                "state_topic": p.get("stateTopic"),
                "command_topic": p.get("commandTopic") if p["suggestedType"] != "sensor" else None,
                "availability_topic": p.get("availabilityTopic"),
                "state_json_key": p.get("stateJsonKey"),
                "json_commands": bool(p.get("jsonCommands")) and p["suggestedType"] in ("light", "switch"),
                "payload_on": p.get("payloadOn") or "ON",
                "payload_off": p.get("payloadOff") or "OFF",
                "payload_available": p.get("payloadAvailable") or "online",
                "payload_not_available": p.get("payloadNotAvailable") or "offline",
                "binary": bool(p.get("binary")),
                "unit": p.get("unit"),
                "discovery_id": p.get("uniqueId"),
            }
            if p["suggestedType"] == "light":
                if p.get("jsonCommands") and p.get("brightness"):
                    fields["brightness_json_key"] = "brightness"
                if p.get("jsonCommands"):
                    fields["json_color"] = bool(p.get("jsonColor"))
                    fields["json_color_temp"] = bool(p.get("jsonColorTemp"))
                    fields["color_temp_kelvin"] = bool(p.get("colorTempKelvin"))
                    fields["min_mireds"] = p.get("minMireds") or 153
                    fields["max_mireds"] = p.get("maxMireds") or 500
                    fields["effects"] = p.get("effects") or []
                fields["brightness_command_topic"] = p.get("brightnessCommandTopic")
                fields["brightness_state_topic"] = p.get("brightnessStateTopic")
                fields["brightness_scale"] = p.get("brightnessScale") or 255
            if p["suggestedType"] == "cover":
                fields.update(
                    payload_open=p.get("payloadOpen") or "OPEN",
                    payload_close=p.get("payloadClose") or "CLOSE",
                    payload_stop=p.get("payloadStop"),
                    position_state_topic=p.get("positionStateTopic"),
                    position_command_topic=p.get("positionCommandTopic"),
                )
            try:
                device = MqttDevice.model_validate({k: v for k, v in fields.items() if v is not None})
            except ValueError as err:
                skipped.append({"entityId": key, "error": f"INVALID: {str(err)[:120]}"})
                continue
            taken.add(device.id)
            devices.append(device)
        added, failed = await registry.add_many(devices, session.client_name)
        record(session, request, "device.added", None, integration="mqtt", count=len(added))
        return {"added": added, "skipped": skipped + failed}

    # ------------------------------------------------------------------ Node-RED

    hook_limiter = SlidingWindowLimiter(60, 60.0)

    def nr() -> NodeRedService:
        if nodered is None:
            raise DeviceError("INTEGRATION_UNAVAILABLE", "The Node-RED integration is not available.", status=404)
        return nodered

    @r.get("/integrations/nodered")
    async def nodered_get(_s: Session = Depends(need["integration.view"])) -> dict[str, Any]:
        return {"config": nr().config_json(), "history": len(nr().history)}

    @r.put("/integrations/nodered")
    async def nodered_put(
        body: NodeRedConfigRequest, request: Request, session: Session = Depends(need["integration.configure"])
    ) -> dict[str, Any]:
        limit(config_limiter, session.id, "configuration changes")
        service = nr()
        if len({f.id for f in body.flows}) != len(body.flows):
            raise DeviceError("VALIDATION_ERROR", "Flow ids must be unique.", status=422)
        try:
            url = normalize_ha_url(body.url)  # same rules: http(s), a host, no credentials/query
        except ValueError as err:
            raise DeviceError("VALIDATION_ERROR", f"Node-RED URL {err}.", status=422) from err
        c = service.cfg
        c.url, c.verify_tls, c.auth, c.username, c.flows = url, body.verify_tls, body.auth, body.username, body.flows
        if body.clear_secret:
            registry.store.set_nodered_secret(None)
        elif body.secret:
            registry.store.set_nodered_secret(body.secret)
        registry.store.save()
        record(session, request, "integration.configured", "nodered", "integration", url=url, flows=len(body.flows))
        return {"config": service.config_json(), "history": len(service.history)}

    @r.post("/integrations/nodered/test")
    async def nodered_test(session: Session = Depends(need["integration.configure"])) -> dict[str, Any]:
        limit(identify_limiter, session.id, "connection tests")
        return await nr().test()

    @r.post("/integrations/nodered/hooks", status_code=201)
    async def nodered_hook_create(
        body: NodeRedHookRequest, request: Request, session: Session = Depends(need["integration.configure"])
    ) -> dict[str, Any]:
        limit(config_limiter, session.id, "configuration changes")
        created = nr().create_hook(body.id, body.name)
        record(session, request, "integration.webhook_created", body.id, "webhook")
        return created  # the token is shown this once and never stored in clear

    @r.delete("/integrations/nodered/hooks/{hook_id}", status_code=204)
    async def nodered_hook_delete(
        request: Request,
        hook_id: Annotated[str, Path(pattern=r"^[a-z0-9][a-z0-9-]{0,31}$")],
        session: Session = Depends(need["integration.configure"]),
    ) -> Response:
        nr().delete_hook(hook_id)
        record(session, request, "integration.webhook_removed", hook_id, "webhook")
        return Response(status_code=204)

    @r.post("/integrations/nodered/flows/{flow_id}/trigger")
    async def nodered_trigger(
        body: NodeRedTriggerRequest,
        request: Request,
        flow_id: Annotated[str, Path(pattern=r"^[a-z0-9][a-z0-9-]{0,31}$")],
        session: Session = Depends(need["automation.run"]),
    ) -> dict[str, Any]:
        limit(cmd_limiter, session.id, "commands")
        if len(json.dumps(body.payload)) > 4096:
            raise DeviceError("PAYLOAD_TOO_LARGE", "Trigger payloads are limited to 4 KB.", status=413)
        try:
            result = await nr().trigger(flow_id, body.payload, session.client_name)
        except DeviceError as err:
            record(session, request, "nodered.trigger", flow_id, "flow", outcome="failed", error=err.code)
            raise
        record(session, request, "nodered.trigger", flow_id, "flow", outcome="accepted")
        return result

    @r.get("/integrations/nodered/history")
    async def nodered_history(_s: Session = Depends(need["integration.view"])) -> dict[str, Any]:
        return {"entries": list(nr().history)[::-1]}

    @r.post("/hooks/nodered/{hook_id}", status_code=202)
    async def nodered_webhook(
        request: Request, hook_id: Annotated[str, Path(pattern=r"^[a-z0-9][a-z0-9-]{0,31}$")]
    ) -> dict[str, Any]:
        """Called by Node-RED (server to server) with its webhook token. Becomes an event, never a command."""
        limit(hook_limiter, hook_id, "webhook calls")
        body = await request.body()
        return nr().receive(hook_id, request.headers.get("authorization"), body[: 16 * 1024 + 1])

    @r.get("/integrations")
    async def integrations(_s: Session = Depends(need["integration.view"])) -> dict[str, Any]:
        return {"integrations": registry.integrations_json(), "persistent": registry.store.persistent}

    @r.get("/safety")
    async def safety(_s: Session = Depends(need["device.view"])) -> dict[str, Any]:
        return registry.safety_json()

    @r.post("/safety/stop")
    async def safety_stop(request: Request, session: Session = Depends(need["safety.stop"])) -> dict[str, Any]:
        result = registry.set_safety(True, session.client_name)
        ledger.record("safety.stop", actor=auth.actor(session), source="ui", ip=client_ip(request))
        return result

    @r.post("/safety/resume")
    async def safety_resume(request: Request, session: Session = Depends(need["safety.release"])) -> dict[str, Any]:
        result = registry.set_safety(False, session.client_name)
        ledger.record("safety.release", actor=auth.actor(session), source="ui", ip=client_ip(request))
        return result

    @r.get("/config/export")
    async def export_config(request: Request, session: Session = Depends(need["system.backup"])) -> JSONResponse:
        ledger.record("config.exported", actor=auth.actor(session), source="ui", ip=client_ip(request))
        stamp = time.strftime("%Y%m%d-%H%M%S", time.gmtime())
        return JSONResponse(
            registry.store.export(),
            headers={"Content-Disposition": f'attachment; filename="se7enx-config-{stamp}.json"'},
        )

    return r

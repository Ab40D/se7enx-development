"""HTTP API for automations, scenes and notifications (SE7ENX Automation Studio).

The engine (`core/automations.py`) and notification store (`core/notifications.py`) existed
without any route — audit A5 (docs/AUDIT_2026-12-23.md). This module wires them up:

* Every route requires a session holding a specific permission (core/rbac.py).
* Definitions are compiled against the live device registry before they are saved;
  validation issues are returned as ``{path, message, severity}`` so the editor can
  point at the exact problem. Nothing is saved when an error-severity issue exists.
* Running an automation (dry-run or real) goes through the engine, which commands
  devices only via ``DeviceRegistry.execute`` — the emergency stop, real-control
  gate, rate limits and KNX allowlist apply exactly as for a manual click.
* Notifications are filtered server-side by audience (everyone / permission / user).
"""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, Path, Request
from fastapi.responses import Response
from pydantic import Field

from .auth import Auth, client_ip
from .core.audit import AuditLog
from .core.automations import AutomationEngine, compile_definition, compile_scene, has_errors
from .core.notifications import NotificationService
from .core.rbac import PERMISSIONS
from .devices.model import ApiModel
from .errors import ApiError
from .security import Session


class AutomationBody(ApiModel):
    name: str = Field(min_length=1, max_length=80)
    enabled: bool = True
    definition: dict[str, Any]


class SceneBody(ApiModel):
    name: str = Field(min_length=1, max_length=80)
    actions: list[dict[str, Any]] = Field(min_length=1, max_length=30)


class RunBody(ApiModel):
    dry_run: bool = Field(default=False, alias="dryRun")


class EnabledBody(ApiModel):
    enabled: bool


class MarkReadBody(ApiModel):
    ids: list[int] | None = Field(default=None, max_length=200)


def _invalid(issues: list[dict[str, str]]) -> ApiError:
    first = issues[0] if issues else {"path": "", "message": "invalid definition"}
    return ApiError(
        422,
        "AUTOMATION_INVALID",
        f"{first['path']}: {first['message']}" if first["path"] else first["message"],
        "Fix the highlighted problems and try again.",
    )


def build_automation_router(
    auth: Auth,
    engine: AutomationEngine,
    notifications: NotificationService,
    ledger: AuditLog,
) -> APIRouter:
    r = APIRouter(prefix="/api/v1")
    need = {p: auth.require(p) for p in PERMISSIONS}

    def record(session: Session, request: Request, action: str, target_id: str | None, **details: Any) -> None:
        ledger.record(
            action,
            actor=auth.actor(session),
            source="ui",
            ip=client_ip(request),
            target_type="automation",
            target_id=target_id,
            details=details,
        )

    # ---------------------------------------------------------------- automations
    @r.get("/automations")
    async def list_automations(_s: Session = Depends(need["automation.view"])) -> dict[str, Any]:
        return {"automations": engine.list(), "scenes": list(engine.scenes_raw().values())}

    @r.post("/automations", status_code=201)
    async def create_automation(
        body: AutomationBody, request: Request, session: Session = Depends(need["automation.edit"])
    ) -> dict[str, Any]:
        defn, issues = compile_definition(body.definition, engine.devices(), engine.scenes_raw())
        if defn is None or has_errors(issues):
            raise _invalid(issues)
        saved = engine.save(None, body.name.strip(), body.enabled, defn, auth.actor(session).name)
        record(session, request, "automation.created", saved["id"], name=saved["name"])
        return {**saved, "issues": issues}

    @r.put("/automations/{automation_id}")
    async def update_automation(
        body: AutomationBody,
        request: Request,
        automation_id: str = Path(max_length=48),
        session: Session = Depends(need["automation.edit"]),
    ) -> dict[str, Any]:
        engine.get(automation_id)  # 404 first, so a bad id is not masked by validation errors
        defn, issues = compile_definition(body.definition, engine.devices(), engine.scenes_raw())
        if defn is None or has_errors(issues):
            raise _invalid(issues)
        saved = engine.save(automation_id, body.name.strip(), body.enabled, defn, auth.actor(session).name)
        record(session, request, "automation.updated", saved["id"], name=saved["name"])
        return {**saved, "issues": issues}

    @r.delete("/automations/{automation_id}", status_code=204)
    async def delete_automation(
        request: Request,
        automation_id: str = Path(max_length=48),
        session: Session = Depends(need["automation.edit"]),
    ) -> Response:
        engine.delete(automation_id)
        record(session, request, "automation.deleted", automation_id)
        return Response(status_code=204)

    @r.post("/automations/{automation_id}/enabled")
    async def set_automation_enabled(
        body: EnabledBody,
        request: Request,
        automation_id: str = Path(max_length=48),
        session: Session = Depends(need["automation.run"]),
    ) -> dict[str, Any]:
        saved = engine.set_enabled(automation_id, body.enabled)
        record(session, request, "automation.enabled" if body.enabled else "automation.disabled", automation_id)
        return saved

    @r.post("/automations/{automation_id}/run")
    async def run_automation(
        body: RunBody,
        request: Request,
        automation_id: str = Path(max_length=48),
        session: Session = Depends(need["automation.run"]),
    ) -> dict[str, Any]:
        result = await engine.run(automation_id, trigger="manual", actor=auth.actor(session).name, dry=body.dry_run)
        record(
            session,
            request,
            "automation.dry_run" if body.dry_run else "automation.run",
            automation_id,
            status=result["status"],
        )
        return result

    @r.get("/automations/{automation_id}/runs")
    async def automation_runs(
        automation_id: str = Path(max_length=48), _s: Session = Depends(need["automation.view"])
    ) -> dict[str, Any]:
        engine.get(automation_id)
        return {"runs": engine.runs(automation_id)}

    # ---------------------------------------------------------------- scenes
    @r.get("/scenes")
    async def list_scenes(_s: Session = Depends(need["automation.view"])) -> dict[str, Any]:
        return {"scenes": list(engine.scenes_raw().values())}

    @r.post("/scenes", status_code=201)
    async def create_scene(
        body: SceneBody, request: Request, session: Session = Depends(need["automation.edit"])
    ) -> dict[str, Any]:
        scene, issues = compile_scene({"actions": body.actions}, engine.devices())
        if scene is None or has_errors(issues):
            raise _invalid(issues)
        saved = engine.save_scene(None, body.name.strip(), scene, auth.actor(session).name)
        record(session, request, "scene.created", saved["id"], name=saved["name"])
        return saved

    @r.delete("/scenes/{scene_id}", status_code=204)
    async def delete_scene(
        request: Request,
        scene_id: str = Path(max_length=48),
        session: Session = Depends(need["automation.edit"]),
    ) -> Response:
        engine.delete_scene(scene_id)
        record(session, request, "scene.deleted", scene_id)
        return Response(status_code=204)

    @r.post("/scenes/{scene_id}/run")
    async def run_scene(
        body: RunBody,
        request: Request,
        scene_id: str = Path(max_length=48),
        session: Session = Depends(need["scene.run"]),
    ) -> dict[str, Any]:
        result = await engine.run_scene(scene_id, client=auth.actor(session).name or "ui", dry=body.dry_run)
        record(session, request, "scene.run", scene_id, status=result["status"], dryRun=body.dry_run)
        return result

    # ---------------------------------------------------------------- device timeline
    @r.get("/devices/{device_id}/timeline")
    async def device_timeline(
        device_id: str = Path(max_length=48), _s: Session = Depends(need["device.view"])
    ) -> dict[str, Any]:
        """Chronological history for one device: commands and their real outcomes.

        Built from the audit ledger (which never stores secrets), so a plain device.view
        session can see the history of a device it may view without audit.view rights.
        """
        if device_id not in engine.devices():
            raise ApiError(404, "DEVICE_NOT_FOUND", "No such device.")
        entries = ledger.query(limit=50, target_type="device", target_id=device_id)
        return {
            "deviceId": device_id,
            "entries": [
                {
                    "id": e["id"],
                    "at": e["at"],
                    "action": e["action"],
                    "outcome": e["outcome"],
                    "source": e["source"],
                    "actor": e["actor"]["name"] if e.get("actor") else None,
                    "details": e.get("details") or {},
                }
                for e in entries
            ],
        }

    # ---------------------------------------------------------------- notifications
    @r.get("/notifications")
    async def list_notifications(
        unread: bool = False, session: Session = Depends(need["device.view"])
    ) -> dict[str, Any]:
        items = notifications.list_for(session.user_id, session.permissions, unread_only=unread)
        return {
            "notifications": items,
            "unread": notifications.unread_count(session.user_id, session.permissions),
        }

    @r.post("/notifications/read")
    async def mark_notifications_read(
        body: MarkReadBody, session: Session = Depends(need["device.view"])
    ) -> dict[str, Any]:
        if session.user_id is None:
            raise ApiError(400, "NO_USER", "This session has no user identity to track read state for.")
        notifications.mark_read(session.user_id, body.ids)
        return {"unread": notifications.unread_count(session.user_id, session.permissions)}

    return r

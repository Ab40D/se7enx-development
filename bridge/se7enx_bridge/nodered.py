"""Node-RED integration: trigger named flows over HTTP and receive webhooks from Node-RED.

Node-RED stays optional and is never in the path of ordinary commands. Rules:

* **Outbound:** only ``<base URL><path>`` of flows an administrator configured is ever called
  (no arbitrary URLs, no redirects followed, no environment proxy). A trigger is sent once; it is
  not retried, because a flow may not be idempotent.
* **Inbound:** ``POST /api/v1/hooks/nodered/<hook>`` with ``Authorization: Bearer <token>``. Only the
  SHA-256 of each token is stored; the token is shown once when the hook is created. A webhook
  becomes an *event* (history + live event for automations); it never commands a device by itself.
* Node-RED also works through MQTT (see the MQTT integration), which is often the simpler path.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import secrets
import time
from collections import deque
from typing import Any

import httpx2

from .devices.model import DeviceError
from .devices.store import ConfigStore, NodeRedHook
from .events import EventBroker

HISTORY_SIZE = 100
TIMEOUT_S = 10.0
MAX_WEBHOOK_BYTES = 16 * 1024
_SECRET = ("password", "token", "secret", "key", "auth")


def _redacted(data: Any, depth: int = 0) -> Any:
    if depth > 5:
        return "…"
    if isinstance(data, dict):
        return {
            k: ("***" if any(s in str(k).lower() for s in _SECRET) else _redacted(v, depth + 1))
            for k, v in list(data.items())[:40]
        }
    if isinstance(data, list):
        return [_redacted(v, depth + 1) for v in data[:20]]
    if isinstance(data, str):
        return data[:200]
    return data


def token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


class NodeRedService:
    def __init__(self, store: ConfigStore, broker: EventBroker) -> None:
        self.store = store
        self.broker = broker
        self.history: deque[dict[str, Any]] = deque(maxlen=HISTORY_SIZE)

    @property
    def cfg(self) -> Any:
        return self.store.config.nodered

    def config_json(self) -> dict[str, Any]:
        c = self.cfg
        return {
            "url": c.url,
            "verifyTls": c.verify_tls,
            "auth": c.auth,
            "username": c.username,
            "secretStored": self.store.nodered_secret() is not None,
            "flows": [f.model_dump(by_alias=True) for f in c.flows],
            "hooks": [{"id": h.id, "name": h.name, "path": f"/api/v1/hooks/nodered/{h.id}"} for h in c.hooks],
        }

    def _record(
        self, direction: str, name: str, ok: bool, detail: str, payload: Any = None, status: int | None = None
    ) -> None:
        entry = {
            "at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            "direction": direction,
            "name": name,
            "ok": ok,
            "status": status,
            "detail": detail[:200],
            "payload": json.dumps(_redacted(payload), ensure_ascii=False)[:500] if payload is not None else None,
        }
        self.history.append(entry)

    def _client(self) -> httpx2.AsyncClient:
        headers = {"User-Agent": "SE7ENX-hub", "Content-Type": "application/json"}
        auth: Any = None
        secret = self.store.nodered_secret()
        if self.cfg.auth == "bearer" and secret:
            headers["Authorization"] = f"Bearer {secret}"
        elif self.cfg.auth == "basic" and self.cfg.username and secret:
            auth = httpx2.BasicAuth(self.cfg.username, secret)
        return httpx2.AsyncClient(
            timeout=TIMEOUT_S,
            verify=self.cfg.verify_tls,
            follow_redirects=False,  # a redirect could point anywhere
            trust_env=False,  # never route LAN calls (and credentials) through an environment proxy
            headers=headers,
            auth=auth,
        )

    def _base(self) -> str:
        if not self.cfg.url:
            raise DeviceError("NODERED_NOT_CONFIGURED", "Node-RED is not configured.", status=409)
        return str(self.cfg.url).rstrip("/")

    async def test(self) -> dict[str, Any]:
        base = self._base()
        started = time.monotonic()
        try:
            async with self._client() as client:
                r = await client.get(base + "/")
        except (httpx2.HTTPError, OSError) as err:
            raise DeviceError(
                "NODERED_UNREACHABLE", f"Cannot reach Node-RED at {base}: {err}"[:200], status=502
            ) from err
        ms = round((time.monotonic() - started) * 1000)
        ok = r.status_code < 400
        return {"ok": ok, "status": r.status_code, "ms": ms, "detail": f"HTTP {r.status_code} in {ms} ms"}

    async def trigger(self, flow_id: str, payload: dict[str, Any], actor: str) -> dict[str, Any]:
        flow = next((f for f in self.cfg.flows if f.id == flow_id), None)
        if flow is None:
            raise DeviceError("NODERED_FLOW_NOT_FOUND", f"No Node-RED flow {flow_id!r} is configured.", status=404)
        url = self._base() + flow.path
        body = {"source": "se7enx", "flow": flow.name, "by": actor, "payload": payload}
        try:
            async with self._client() as client:
                r = await client.post(url, content=json.dumps(body))
        except (httpx2.HTTPError, OSError) as err:
            self._record("out", flow.name, False, f"unreachable: {err}", payload)
            raise DeviceError("NODERED_UNREACHABLE", f"Node-RED did not answer: {err}"[:200], status=502) from err
        ok = 200 <= r.status_code < 300
        self._record("out", flow.name, ok, f"HTTP {r.status_code}", payload, r.status_code)
        if not ok:
            raise DeviceError(
                "NODERED_FLOW_FAILED", f"Node-RED answered HTTP {r.status_code} for flow {flow.name}.", status=502
            )
        # HTTP success means Node-RED accepted the request; what the flow does is up to the flow.
        return {
            "ok": True,
            "status": r.status_code,
            "detail": "Node-RED accepted the trigger (the flow's effects are not verified by SE7ENX).",
        }

    def create_hook(self, hook_id: str, name: str) -> dict[str, Any]:
        if any(h.id == hook_id for h in self.cfg.hooks):
            raise DeviceError("NODERED_HOOK_EXISTS", f"A webhook {hook_id!r} already exists.", status=409)
        if len(self.cfg.hooks) >= 20:
            raise DeviceError("NODERED_TOO_MANY_HOOKS", "At most 20 webhooks.", status=409)
        token = secrets.token_urlsafe(32)
        self.cfg.hooks.append(NodeRedHook(id=hook_id, name=name, token_sha256=token_hash(token)))
        self.store.save()
        return {"id": hook_id, "name": name, "path": f"/api/v1/hooks/nodered/{hook_id}", "token": token}

    def delete_hook(self, hook_id: str) -> None:
        before = len(self.cfg.hooks)
        self.cfg.hooks = [h for h in self.cfg.hooks if h.id != hook_id]
        if len(self.cfg.hooks) == before:
            raise DeviceError("NODERED_HOOK_NOT_FOUND", f"No webhook {hook_id!r}.", status=404)
        self.store.save()

    def receive(self, hook_id: str, authorization: str | None, body: bytes) -> dict[str, Any]:
        hook = next((h for h in self.cfg.hooks if h.id == hook_id), None)
        token = authorization[7:].strip() if authorization and authorization.lower().startswith("bearer ") else ""
        # same answer for an unknown hook and a wrong token: no hook enumeration
        if hook is None or not token or not hmac.compare_digest(token_hash(token), hook.token_sha256):
            raise DeviceError("NODERED_HOOK_UNAUTHORIZED", "Unknown webhook or invalid token.", status=401)
        if len(body) > MAX_WEBHOOK_BYTES:
            raise DeviceError(
                "PAYLOAD_TOO_LARGE", f"Webhook payloads are limited to {MAX_WEBHOOK_BYTES} bytes.", status=413
            )
        try:
            payload: Any = json.loads(body) if body else None
        except ValueError as err:
            raise DeviceError("VALIDATION_ERROR", "The webhook body must be JSON.", status=422) from err
        self._record("in", hook.name, True, "received", payload)
        event = {"hook": hook.id, "name": hook.name, "payload": _redacted(payload), "at": time.time()}
        self.broker.publish("nodered.event", event)
        return {"received": True, "hook": hook.id}

"""MQTT integration against a REAL Mosquitto broker (started per test on a free port).

Device behaviour is simulated by a small paho client that answers commands the way a real
device would (or does not answer, to prove honest outcomes). Skipped when mosquitto is not
installed (apt install mosquitto mosquitto-clients).
"""

from __future__ import annotations

import json
import shutil
import socket
import subprocess
import threading
import time
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import paho.mqtt.client as paho
import pytest
from fastapi.testclient import TestClient

from se7enx_bridge.api import create_app
from se7enx_bridge.devices.adapters.mqtt import parse_discovery, redact, template_key, topic_matches

from .accounts import Api, account_settings, owner_api, user_api
from .conftest import wait_for

MOSQUITTO = shutil.which("mosquitto") or ("/usr/sbin/mosquitto" if Path("/usr/sbin/mosquitto").exists() else None)
needs_broker = pytest.mark.skipif(MOSQUITTO is None, reason="mosquitto is not installed")


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


class Broker:
    def __init__(self, tmp: Path, password: tuple[str, str] | None = None) -> None:
        self.port = free_port()
        conf = [f"listener {self.port} 127.0.0.1", "persistence false", "log_type error"]
        if password:
            pw = tmp / "passwd"
            pw.write_text("")
            subprocess.run(["mosquitto_passwd", "-b", str(pw), *password], check=True)
            conf += ["allow_anonymous false", f"password_file {pw}"]
        else:
            conf.append("allow_anonymous true")
        (tmp / "mosquitto.conf").write_text("\n".join(conf) + "\n")
        assert MOSQUITTO
        self.proc = subprocess.Popen([MOSQUITTO, "-c", str(tmp / "mosquitto.conf")])
        assert wait_for(self._up, timeout=5), "mosquitto did not start"

    def _up(self) -> bool:
        with socket.socket() as s:
            return s.connect_ex(("127.0.0.1", self.port)) == 0

    def close(self) -> None:
        self.proc.terminate()
        self.proc.wait(5)


class Peer:
    """Another MQTT client on the broker: publishes, records messages, can act as a device."""

    def __init__(self, port: int, auth: tuple[str, str] | None = None) -> None:
        self.messages: list[tuple[str, bytes, bool]] = []
        self.devices: dict[str, Any] = {}
        self.c = paho.Client(paho.CallbackAPIVersion.VERSION2, client_id=f"peer-{port}-{time.monotonic_ns()}")
        if auth:
            self.c.username_pw_set(*auth)
        self.c.on_message = self._on_message
        self.c.connect("127.0.0.1", port)
        self.c.loop_start()
        self.lock = threading.Lock()

    def _on_message(self, _c: Any, _u: Any, msg: Any) -> None:
        with self.lock:
            self.messages.append((msg.topic, bytes(msg.payload), bool(msg.retain)))
        handler = self.devices.get(msg.topic)
        if handler:
            handler(bytes(msg.payload))

    def sub(self, topic: str) -> None:
        self.c.subscribe(topic, qos=1)
        time.sleep(0.2)

    def pub(self, topic: str, payload: str | bytes, retain: bool = False, wait: bool = True) -> None:
        info = self.c.publish(topic, payload, qos=1, retain=retain)
        if wait:  # never wait inside paho's own callback thread (device handlers): it would block the loop
            info.wait_for_publish(5)

    def on(self, topic: str, handler: Any) -> None:
        self.devices[topic] = handler
        self.sub(topic)

    def seen(self, topic: str) -> list[tuple[bytes, bool]]:
        with self.lock:
            return [(p, r) for t, p, r in self.messages if t == topic]

    def close(self) -> None:
        self.c.loop_stop()
        self.c.disconnect()


@pytest.fixture
def broker(tmp_path: Path) -> Iterator[Broker]:
    b = Broker(tmp_path)
    try:
        yield b
    finally:
        b.close()


@pytest.fixture
def hub(tmp_path: Path) -> Iterator[tuple[TestClient, Api]]:
    with TestClient(
        create_app(account_settings(tmp_path / "hub", device_min_interval_ms=0, sample_devices=False))
    ) as c:
        yield c, owner_api(c)


def connect(owner: Api, port: int, **extra: Any) -> None:
    body = {"host": "127.0.0.1", "port": port, "clientId": "se7enx-test", **extra}
    r = owner.put("/integrations/mqtt", body)
    assert r.status_code == 200, r.text
    assert "password" not in json.dumps(r.json()).lower().replace("passwordstored", "")
    assert wait_for(lambda: owner.get("/integrations/mqtt").json()["status"]["state"] == "connected")


def add(owner: Api, device: dict[str, Any], enable: bool = True) -> dict[str, Any]:
    r = owner.post("/devices", {"device": {"integration": "mqtt", **device}})
    assert r.status_code == 201, r.text
    if enable:
        r = owner.patch(f"/devices/{device['id']}", {"controlEnabled": True, "acknowledgeRealControl": True})
        assert r.status_code == 200, r.text
    return r.json()


def command(api: Api, device_id: str, name: str, params: dict[str, Any] | None = None) -> Any:
    return api.post(
        f"/devices/{device_id}/commands",
        {"command": name, "params": params or {}, "requestId": f"t{time.monotonic_ns()}"},
    )


# ------------------------------------------------------------------------------------- pure


def test_topic_matching_templates_and_redaction() -> None:
    assert topic_matches("a/+/c", "a/b/c") and topic_matches("a/#", "a/b/c") and topic_matches("#", "a")
    assert not topic_matches("a/+", "a/b/c") and not topic_matches("#", "$SYS/x") and not topic_matches("a/b", "a/b/c")
    assert template_key("{{ value_json.temperature }}") == ("temperature", True)
    assert template_key("{{ value_json['state'] | lower }}") == ("state", True)
    assert template_key("{{ value }}") == (None, True)
    assert template_key("{% if value_json.x %}ON{% endif %}") == (None, False)
    red = redact(b'{"password":"hunter2","network_key":[1,2,3],"temp":20,"nested":{"api_key":"k"}}')
    assert "hunter2" not in red and "[1,2,3]" not in red and '"temp":20' in red and '"api_key":"***"' in red
    assert "s3cret" not in redact(b"user=a password=s3cret mode=x")


def test_discovery_parsing_expands_abbreviations_and_never_executes_templates() -> None:
    cfg = {
        "~": "zigbee2mqtt/desk_lamp",
        "name": "Desk lamp",
        "uniq_id": "0x00158d0001_light",
        "schema": "json",
        "stat_t": "~",
        "cmd_t": "~/set",
        "brightness": True,
        "avty": [{"t": "zigbee2mqtt/bridge/state", "pl_avail": "online"}],
        "dev": {"mf": "IKEA", "mdl": "LED1545G12", "name": "Desk lamp"},
    }
    p = parse_discovery("homeassistant/light/0x00158d0001/light/config", json.dumps(cfg).encode(), "homeassistant")
    assert (
        p
        and p["supported"]
        and p["stateTopic"] == "zigbee2mqtt/desk_lamp"
        and p["commandTopic"] == "zigbee2mqtt/desk_lamp/set"
    )
    assert p["jsonCommands"] and p["brightness"] and p["stateJsonKey"] == "state"
    assert p["availabilityTopic"] == "zigbee2mqtt/bridge/state" and p["device"]["manufacturer"] == "IKEA"
    tpl = {"stat_t": "x/y", "val_tpl": "{{ (value_json.a * 2) | round }}"}
    p2 = parse_discovery("homeassistant/sensor/n/x/config", json.dumps(tpl).encode(), "homeassistant")
    assert p2 and not p2["supported"] and "never executed" in p2["reason"]
    assert parse_discovery("homeassistant/light/n/x/config", b"", "homeassistant") == {
        "removed": "homeassistant/light/n/x/config"
    }
    assert parse_discovery("homeassistant/climate/n/x/config", b'{"name":"t"}', "homeassistant")["supported"] is False
    assert parse_discovery("other/light/n/config", b"{}", "homeassistant") is None


# ------------------------------------------------------------------------------------- broker


@needs_broker
def test_switch_commands_are_confirmed_only_by_device_state(hub: Any, broker: Broker) -> None:
    _c, owner = hub
    peer = Peer(broker.port)
    try:
        peer.sub("se7enx/#")
        connect(owner, broker.port)
        # the hub announces itself (retained) and has a last will "offline"
        assert wait_for(
            lambda: (
                (b"online", True) in peer.seen("se7enx/se7enx-test/availability")
                or (b"online", False) in peer.seen("se7enx/se7enx-test/availability")
            )
        )

        def device(payload: bytes) -> None:  # a real switch publishes its new state
            peer.pub("home/sw1/state", payload, wait=False)

        peer.on("home/sw1/set", device)
        add(
            owner,
            {
                "id": "sw1",
                "name": "Relay",
                "type": "switch",
                "stateTopic": "home/sw1/state",
                "commandTopic": "home/sw1/set",
            },
        )
        r = command(owner, "sw1", "turn_on")
        assert r.status_code == 200 and r.json()["outcome"] == "confirmed", r.text
        assert r.json()["delivery"] == "mqtt_puback" and r.json()["device"]["state"]["reported"] == {"on": True}
        assert peer.seen("home/sw1/set")[-1] == (b"ON", False)  # commands are never retained

        # the device stops answering: published, but honestly not confirmed
        peer.devices.pop("home/sw1/set")
        r = command(owner, "sw1", "turn_off")
        assert r.json()["outcome"] == "accepted" and r.json()["device"]["state"]["pending"] is True

        # state from the device itself (e.g. a wall switch) updates the hub, and is never a command
        before = len(peer.seen("home/sw1/set"))
        peer.pub("home/sw1/state", "OFF")
        assert wait_for(lambda: owner.get("/devices/sw1").json()["state"]["reported"] == {"on": False})
        peer.pub("home/sw1/set", "ON")  # someone else commands the device: the hub only observes
        time.sleep(0.5)
        assert len(peer.seen("home/sw1/set")) == before + 1  # only our own publish, nothing echoed by the hub
        assert owner.get("/devices/sw1").json()["state"]["reported"] == {"on": False}

        # wildcard / $ topics can never be configured
        for bad in ("home/+/set", "home/#", "$SYS/broker"):
            r = owner.post(
                "/devices",
                {"device": {"integration": "mqtt", "id": "bad", "name": "B", "type": "switch", "commandTopic": bad}},
            )
            assert r.status_code == 422, bad
    finally:
        peer.close()


@needs_broker
def test_json_light_availability_discovery_and_inspector(hub: Any, broker: Broker) -> None:
    c, owner = hub
    peer = Peer(broker.port)
    try:
        # a Zigbee2MQTT-style light: JSON state, JSON commands, brightness 0-254
        state = {"state": "OFF", "brightness": 0}

        def lamp(payload: bytes) -> None:
            cmd = json.loads(payload)
            state.update({k: v for k, v in cmd.items() if k in ("state", "brightness")})
            peer.pub("zigbee2mqtt/lamp", json.dumps(state), wait=False)

        peer.on("zigbee2mqtt/lamp/set", lamp)
        discovery = {
            "~": "zigbee2mqtt/lamp",
            "name": "Lamp",
            "uniq_id": "0xabc_light",
            "schema": "json",
            "stat_t": "~",
            "cmd_t": "~/set",
            "brightness": True,
            "bri_scl": 254,
            "avty_t": "zigbee2mqtt/lamp/availability",
        }
        peer.pub("homeassistant/light/0xabc/light/config", json.dumps(discovery), retain=True)
        peer.pub(
            "homeassistant/sensor/0xabc/odd/config",
            json.dumps({"stat_t": "x", "val_tpl": "{{ value_json.a + 1 }}"}),
            retain=True,
        )
        connect(owner, broker.port, inspectorFilters=["lab/#"])
        assert wait_for(lambda: len(owner.get("/integrations/mqtt/discovered").json()["proposals"]) == 2)
        props = {p["key"]: p for p in owner.get("/integrations/mqtt/discovered").json()["proposals"]}
        assert props["homeassistant/sensor/0xabc/odd/config"]["supported"] is False

        r = owner.post(
            "/integrations/mqtt/adopt",
            {"keys": ["homeassistant/light/0xabc/light/config", "homeassistant/sensor/0xabc/odd/config"]},
        )
        assert r.status_code == 200, r.text
        assert [s["error"] for s in r.json()["skipped"]] == ["UNSUPPORTED"]
        dev = r.json()["added"][0]
        assert dev["config"]["commandTopic"] == "zigbee2mqtt/lamp/set" and dev["config"]["jsonCommands"] is True
        assert dev["controlEnabled"] is False
        dev_id = dev["id"]
        owner.patch(f"/devices/{dev_id}", {"controlEnabled": True, "acknowledgeRealControl": True})
        peer.pub("zigbee2mqtt/lamp/availability", "online")
        assert wait_for(lambda: owner.get(f"/devices/{dev_id}").json()["connection"]["status"] == "online")
        assert set(owner.get(f"/devices/{dev_id}").json()["commands"]) == {
            "turn_on",
            "turn_off",
            "toggle",
            "set_brightness",
            "adjust_brightness",
        }

        r = command(owner, dev_id, "set_brightness", {"brightness": 50})
        assert r.json()["outcome"] == "confirmed", r.text
        assert json.loads(peer.seen("zigbee2mqtt/lamp/set")[-1][0]) == {"state": "ON", "brightness": 127}
        assert r.json()["device"]["state"]["reported"] == {"on": True, "brightness": 50}

        peer.pub("zigbee2mqtt/lamp/availability", "offline")
        assert wait_for(lambda: owner.get(f"/devices/{dev_id}").json()["connection"]["status"] == "unavailable")
        r = command(owner, dev_id, "turn_off")
        assert r.status_code == 503  # an offline device is not commanded

        # inspector: bounded, redacted, read-only
        peer.pub("lab/secret", json.dumps({"password": "hunter2", "network_key": [1, 2], "temp": 21}))
        assert wait_for(
            lambda: any(
                m["topic"] == "lab/secret" for m in owner.get("/integrations/mqtt/inspector").json()["messages"]
            )
        )
        msg = next(
            m for m in owner.get("/integrations/mqtt/inspector").json()["messages"] if m["topic"] == "lab/secret"
        )
        assert "hunter2" not in msg["payload"] and '"temp":21' in msg["payload"]

        # permissions: a regular user cannot read broker traffic or configure the broker
        user = user_api(c, owner, "user")
        assert user.get("/integrations/mqtt/inspector").status_code == 403
        assert user.put("/integrations/mqtt", {"host": "127.0.0.1"}).status_code == 403
        # invalid inspector filters are refused
        r = owner.put("/integrations/mqtt", {"host": "127.0.0.1", "port": broker.port, "inspectorFilters": ["a/#/b"]})
        assert r.status_code == 422
    finally:
        peer.close()


@needs_broker
def test_bad_credentials_are_reported_and_not_retried(tmp_path: Path) -> None:
    b = Broker(tmp_path, password=("hub", "correct horse"))
    try:
        with TestClient(create_app(account_settings(tmp_path / "hub", sample_devices=False))) as c:
            owner = owner_api(c)
            r = owner.post(
                "/integrations/mqtt/test", {"host": "127.0.0.1", "port": b.port, "username": "hub", "password": "wrong"}
            )
            assert r.status_code == 400 and r.json()["error"]["code"] == "MQTT_AUTH_FAILED", r.text
            r = owner.post(
                "/integrations/mqtt/test",
                {"host": "127.0.0.1", "port": b.port, "username": "hub", "password": "correct horse"},
            )
            assert r.status_code == 200 and r.json()["ok"]
            owner.put(
                "/integrations/mqtt", {"host": "127.0.0.1", "port": b.port, "username": "hub", "password": "wrong"}
            )
            assert wait_for(lambda: owner.get("/integrations/mqtt").json()["status"]["state"] == "auth_failed")
            body = owner.get("/integrations/mqtt").json()
            assert body["config"]["passwordStored"] is True and "wrong" not in json.dumps(body)
            owner.put(
                "/integrations/mqtt",
                {"host": "127.0.0.1", "port": b.port, "username": "hub", "password": "correct horse"},
            )
            assert wait_for(lambda: owner.get("/integrations/mqtt").json()["status"]["state"] == "connected")
            assert "correct horse" not in json.dumps(owner.get("/config/export").json())
    finally:
        b.close()

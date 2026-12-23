/**
 * In-browser implementation of the parts of the hub API (/api/v1) the public demo uses.
 *
 * It exists so the unchanged dashboard, device pages, rooms, voice and gestures can run with no
 * server. It never opens a connection: every "device" is a plain object in this tab's memory.
 * Unknown routes are refused, so nothing silently pretends to work.
 */
import type { HubCommand } from "@/lib/hub/contract";
import { demoBuilding, demoDevices, type DemoDeviceSpec } from "./sample-building";

export type DemoNoticeKind = "welcome" | "smoke" | "smokeCleared" | "motion" | "unlocked" | "garage" | "scene";
export interface DemoNotice {
  id: number;
  kind: DemoNoticeKind;
  level: "info" | "warning" | "critical";
  /** device or scene name */
  subject?: string;
  at: number;
  read: boolean;
}

export interface DemoResponse {
  status: number;
  body: unknown;
}

interface DeviceRuntime {
  spec: DemoDeviceSpec;
  state: Record<string, unknown>;
  requestedAt: string | null;
  reportedAt: string;
}

type Emit = (event: string, data: unknown) => void;

export const DEMO_PERMISSIONS = [
  "building.view",
  "device.view",
  "device.control",
  "device.control_sensitive",
  "scene.run",
  "automation.view",
  "automation.run",
  "safety.stop",
  "safety.release",
  "assistant.use",
];

const COVER_STEP_MS = 250;
const MAX_NOTICES = 30;

const iso = () => new Date().toISOString();
const clamp = (v: number, min = 0, max = 100) => Math.max(min, Math.min(max, v));

const error = (status: number, code: string, message: string): DemoResponse => ({ status, body: { error: { code, message } } });
const ok = (body: unknown): DemoResponse => ({ status: 200, body });

export class DemoHub {
  private devices = new Map<string, DeviceRuntime>();
  private subscribers = new Set<Emit>();
  private noticeListeners = new Set<() => void>();
  private timers = new Set<ReturnType<typeof setTimeout>>();
  private coverTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private preferences: Record<string, unknown> = {};
  private safety: { active: boolean; since?: string; by?: string } = { active: false };
  private nextNotice = 1;
  notices: DemoNotice[] = [];

  constructor() {
    this.load();
  }

  private load(): void {
    this.devices = new Map(demoDevices().map((spec) => [spec.id, { spec, state: structuredClone(spec.state), requestedAt: null, reportedAt: iso() }]));
    this.safety = { active: false };
    this.notices = [];
    this.notify("welcome", "info");
  }

  /** Back to the initial sample data. */
  reset(): void {
    for (const t of this.timers) clearTimeout(t);
    this.timers.clear();
    this.coverTimers.clear();
    this.load();
    for (const id of this.devices.keys()) this.publishDevice(id);
    this.publish("safety", this.safety);
    this.emitNotices();
  }

  // ---------------------------------------------------------------- events

  subscribe(emit: Emit): () => void {
    this.subscribers.add(emit);
    emit("hello", {
      bridgeId: "se7enx-demo",
      knx: { state: "disconnected", connectionType: "automatic", gateway: null, localAddress: null, since: null, lastError: null, confirmation: "local", secure: false },
    });
    return () => this.subscribers.delete(emit);
  }

  private publish(event: string, data: unknown): void {
    for (const s of this.subscribers) s(event, data);
  }

  private publishDevice(id: string): void {
    const d = this.devices.get(id);
    if (d) this.publish("device.state", this.json(d));
  }

  onNotices(listener: () => void): () => void {
    this.noticeListeners.add(listener);
    return () => this.noticeListeners.delete(listener);
  }

  private emitNotices(): void {
    for (const l of this.noticeListeners) l();
  }

  private notify(kind: DemoNoticeKind, level: DemoNotice["level"], subject?: string): void {
    this.notices = [{ id: this.nextNotice++, kind, level, subject, at: Date.now(), read: false }, ...this.notices].slice(0, MAX_NOTICES);
    this.emitNotices();
  }

  markNoticesRead(): void {
    this.notices = this.notices.map((n) => ({ ...n, read: true }));
    this.emitNotices();
  }

  private later(ms: number, fn: () => void): ReturnType<typeof setTimeout> {
    const t = setTimeout(() => {
      this.timers.delete(t);
      fn();
    }, ms);
    this.timers.add(t);
    return t;
  }

  // ---------------------------------------------------------------- representation

  private json(d: DeviceRuntime): Record<string, unknown> {
    const { spec } = d;
    const roomInfo = demoBuilding().rooms.find((r) => r.id === spec.room);
    return {
      id: spec.id,
      name: spec.name,
      type: spec.type,
      integration: "simulated",
      simulated: true,
      model: "SE7ENX demo device (simulated)",
      capabilities: spec.capabilities,
      commands: spec.commands,
      controlEnabled: true,
      controlAllowed: spec.commands.length > 0,
      hidden: false,
      metadata: { roomId: spec.room, room: roomInfo?.name },
      connection: { status: "online", lastSeen: d.reportedAt, lastError: null },
      state: { reported: structuredClone(d.state), reportedAt: d.reportedAt, source: "simulated", requested: null, requestedAt: d.requestedAt, pending: false },
      config: {},
      credentialsStored: false,
      diagnostics: {},
      constraints: spec.constraints ?? {},
      meta: spec.meta ?? {},
      sensitiveCommands: spec.sensitive ?? [],
    };
  }

  private me(): Record<string, unknown> {
    return {
      user: {
        id: "demo-visitor",
        username: "visitor",
        email: null,
        displayName: "Demo visitor",
        role: "user",
        disabled: false,
        mustChangePassword: false,
        hasPassword: false,
        createdAt: null,
        lastLoginAt: null,
      },
      permissions: [...DEMO_PERMISSIONS],
      preferences: this.preferences,
      session: null,
    };
  }

  private buildingSnapshot() {
    const snapshot = demoBuilding();
    for (const d of this.devices.values()) (snapshot.placement[d.spec.room] ??= []).push(d.spec.id);
    return snapshot;
  }

  // ---------------------------------------------------------------- HTTP-like entry point

  handle(method: string, path: string, body: Record<string, unknown> = {}): DemoResponse {
    const route = `${method} ${path}`;
    if (route === "GET /health") return ok({ ok: true, service: "se7enx-bridge", version: "demo", apiVersion: 1, pairingRequired: false });
    if (route === "GET /auth/status") return ok({ mode: "accounts", setupRequired: false, registration: "disabled", passwordMinLength: 15, me: this.me() });
    if (route === "GET /auth/me") return ok(this.me());
    if (route === "PATCH /auth/me") {
      const prefs = body.preferences;
      if (prefs && typeof prefs === "object") this.preferences = { ...this.preferences, ...(prefs as Record<string, unknown>) };
      return ok(this.me());
    }
    if (route === "GET /devices") return ok({ devices: [...this.devices.values()].map((d) => this.json(d)), safety: this.safety });
    if (route === "GET /integrations") {
      return ok({
        integrations: [{ name: "simulated", state: "connected", detail: `${this.devices.size} simulated demo devices`, lastSuccessAt: iso(), lastError: null }],
        persistent: false,
      });
    }
    if (route === "GET /building") return ok(this.buildingSnapshot());
    if (route === "GET /commissioning") return ok({ devices: Object.fromEntries([...this.devices.keys()].map((id) => [id, { level: "simulated", verifiedAt: null }])) });
    if (route === "GET /assistant") return ok({ llm: { enabled: false, model: null, host: null }, stt: { enabled: false, model: null, host: null } });
    if (route === "POST /safety/stop" || route === "POST /safety/resume") {
      this.safety = path === "/safety/stop" ? { active: true, since: iso(), by: "Demo visitor" } : { active: false };
      this.publish("safety", this.safety);
      return ok(this.safety);
    }

    const match = /^\/devices\/([\w-]+)(\/commands|\/refresh)?$/.exec(path);
    if (match) {
      const d = this.devices.get(match[1]!);
      if (!d) return error(404, "DEVICE_NOT_FOUND", "No such demo device.");
      if (method === "GET" && !match[2]) return ok(this.json(d));
      if (method === "POST" && match[2] === "/refresh") return ok(this.json(d));
      if (method === "POST" && match[2] === "/commands") return this.command(d, body);
    }
    return error(403, "DEMO_READ_ONLY", "This action is not available in the public demo. Install a SE7ENX Hub to use it.");
  }

  private command(d: DeviceRuntime, body: Record<string, unknown>): DemoResponse {
    const command = body.command as HubCommand;
    const params = (body.params ?? {}) as Record<string, unknown>;
    if (!d.spec.commands.includes(command)) return error(422, "UNSUPPORTED_COMMAND", `${d.spec.name} does not support this command.`);
    if (d.spec.sensitive?.includes(command) && body.confirmed !== true) {
      return error(428, "CONFIRMATION_REQUIRED", `This command on ${d.spec.name} is security-sensitive: confirm it explicitly.`);
    }
    const problem = this.apply(d, command, params);
    if (problem) return problem;
    d.requestedAt = iso();
    this.touch(d);
    return ok({ outcome: "simulated", delivery: "simulated", detail: "Simulated device updated. No hardware was involved.", device: this.json(d) });
  }

  private touch(d: DeviceRuntime): void {
    d.reportedAt = iso();
    this.publishDevice(d.spec.id);
    this.updatePower();
  }

  private apply(d: DeviceRuntime, command: HubCommand, params: Record<string, unknown>): DemoResponse | null {
    const s = d.state;
    const bad = (message: string) => error(422, "COMMAND_OUT_OF_RANGE", message);
    const num = (key: string, min: number, max: number): number | null => {
      const v = params[key];
      return typeof v === "number" && v >= min && v <= max ? v : null;
    };
    switch (command) {
      case "turn_on":
      case "turn_off":
      case "toggle": {
        const on = command === "toggle" ? !s.on : command === "turn_on";
        s.on = on;
        if (d.spec.type === "light") s.brightness = on ? Number(s.brightness) || 100 : 0;
        if (d.spec.type === "fan") s.percentage = on ? Number(s.percentage) || 40 : 0;
        if (d.spec.type === "outlet") s.power = on ? 1150 : 0;
        return null;
      }
      case "set_brightness": {
        const v = num("brightness", 0, 100);
        if (v === null) return bad("Brightness must be 0-100.");
        s.brightness = v;
        s.on = v > 0;
        return null;
      }
      case "adjust_brightness": {
        const delta = num("delta", -100, 100);
        if (delta === null) return bad("Brightness change must be between -100 and 100.");
        const v = clamp((s.on ? Number(s.brightness) : 0) + delta);
        s.brightness = v;
        s.on = v > 0;
        return null;
      }
      case "set_color": {
        const rgb = params.rgb;
        if (!Array.isArray(rgb) || rgb.length !== 3 || !rgb.every((c) => Number.isInteger(c) && c >= 0 && c <= 255)) return bad("Colour must be three values 0-255.");
        Object.assign(s, { rgb, colorMode: "hs", effect: "none", on: true, brightness: Number(s.brightness) || 100 });
        return null;
      }
      case "set_color_temp": {
        const k = num("kelvin", 2200, 6500);
        if (k === null) return bad("Colour temperature must be 2200-6500 K.");
        Object.assign(s, { colorTempK: k, colorMode: "color_temp", effect: "none", on: true, brightness: Number(s.brightness) || 100 });
        return null;
      }
      case "set_white":
        Object.assign(s, { colorMode: "white", effect: "none", on: true, brightness: Number(s.brightness) || 100 });
        return null;
      case "set_effect": {
        const effects = (d.spec.constraints?.effects ?? []) as string[];
        if (typeof params.effect !== "string" || !effects.includes(params.effect)) return bad("Unknown effect.");
        Object.assign(s, { effect: params.effect, on: true, brightness: Number(s.brightness) || 100 });
        return null;
      }
      case "open":
      case "close":
        this.moveCover(d, command === "open" ? 100 : 0);
        if (d.spec.id === "demo-garage-door" && command === "open") this.notify("garage", "info", d.spec.name);
        return null;
      case "set_position": {
        const p = num("position", 0, 100);
        if (p === null) return bad("Position must be 0-100.");
        this.moveCover(d, p);
        return null;
      }
      case "stop":
        this.stopCover(d.spec.id);
        s.moving = "stopped";
        return null;
      case "set_temperature": {
        const t = num("temperature", 7, 30);
        if (t === null) return bad("The target temperature must be 7-30 °C.");
        s.targetTemperature = t;
        this.later(1500, () => this.driftTemperature(d));
        return null;
      }
      case "set_hvac_mode": {
        const modes = (d.spec.constraints?.hvacModes ?? []) as string[];
        if (typeof params.mode !== "string" || !modes.includes(params.mode)) return bad("Unknown HVAC mode.");
        s.hvacMode = params.mode;
        this.later(1500, () => this.driftTemperature(d));
        return null;
      }
      case "set_fan_speed": {
        const p = num("percentage", 0, 100);
        if (p === null) return bad("Fan speed must be 0-100.");
        s.percentage = p;
        s.on = p > 0;
        return null;
      }
      case "set_oscillation":
        s.oscillating = params.oscillating === true;
        return null;
      case "lock":
        s.lockState = "locked";
        return null;
      case "unlock":
        s.lockState = "unlocked";
        this.notify("unlocked", "warning", d.spec.name);
        return null;
      case "alarm_arm": {
        if (params.mode !== "home" && params.mode !== "away") return bad("Unknown arming mode.");
        s.alarmState = `armed_${params.mode}`;
        return null;
      }
      case "alarm_disarm":
        s.alarmState = "disarmed";
        return null;
      case "activate":
        this.runScene(d.spec.id);
        s.lastActivated = iso();
        this.notify("scene", "info", d.spec.name);
        return null;
      default:
        return error(422, "UNSUPPORTED_COMMAND", "Not simulated in the demo.");
    }
  }

  // ---------------------------------------------------------------- simulated behaviour

  private stopCover(id: string): void {
    const t = this.coverTimers.get(id);
    if (t) {
      clearTimeout(t);
      this.timers.delete(t);
      this.coverTimers.delete(id);
    }
  }

  private moveCover(d: DeviceRuntime, target: number): void {
    this.stopCover(d.spec.id);
    const step = () => {
      const pos = Number(d.state.position);
      if (pos === target) {
        d.state.moving = "stopped";
        this.coverTimers.delete(d.spec.id);
      } else {
        d.state.moving = target > pos ? "opening" : "closing";
        d.state.position = target > pos ? Math.min(target, pos + 20) : Math.max(target, pos - 20);
        this.coverTimers.set(
          d.spec.id,
          this.later(COVER_STEP_MS, () => {
            step();
            this.touch(d);
          }),
        );
      }
    };
    step();
  }

  private driftTemperature(d: DeviceRuntime): void {
    const s = d.state;
    const current = Number(s.currentTemperature);
    const target = Number(s.targetTemperature);
    const heating = (s.hvacMode === "heat" || s.hvacMode === "auto") && current < target;
    const cooling = (s.hvacMode === "cool" || s.hvacMode === "auto") && current > target;
    if (!heating && !cooling) return;
    s.currentTemperature = Math.round((current + (heating ? 0.5 : -0.5)) * 10) / 10;
    this.touch(d);
    this.later(1500, () => this.driftTemperature(d));
  }

  private updatePower(): void {
    const meter = this.devices.get("demo-power");
    if (!meter) return;
    let watts = 180; // standby load
    for (const d of this.devices.values()) {
      if (d.spec.type === "light" && d.state.on) watts += Math.round(Number(d.state.brightness) * 0.12);
      if (d.spec.type === "outlet") watts += Number(d.state.power);
      if (d.spec.type === "fan" && d.state.on) watts += Math.round(Number(d.state.percentage) * 0.5);
    }
    const thermostat = this.devices.get("demo-thermostat");
    if (thermostat && thermostat.state.hvacMode !== "off") watts += 600;
    if (meter.state.value !== watts) {
      meter.state.value = watts;
      meter.reportedAt = iso();
      this.publishDevice(meter.spec.id);
    }
  }

  private set(id: string, command: HubCommand, params: Record<string, unknown> = {}): void {
    const d = this.devices.get(id);
    if (!d) return;
    this.apply(d, command, params);
    this.touch(d);
  }

  private runScene(id: string): void {
    const lights = [...this.devices.values()].filter((d) => d.spec.type === "light").map((d) => d.spec.id);
    switch (id) {
      case "demo-scene-arrive":
        this.set("demo-alarm", "alarm_disarm");
        this.set("demo-entrance-light", "turn_on");
        this.set("demo-living-light", "set_color_temp", { kelvin: 3000 });
        this.set("demo-living-blind", "open");
        this.set("demo-thermostat", "set_temperature", { temperature: 21 });
        break;
      case "demo-scene-movie":
        this.set("demo-living-blind", "close");
        this.set("demo-living-light", "set_color", { rgb: [40, 60, 255] });
        this.set("demo-living-light", "set_brightness", { brightness: 20 });
        this.set("demo-kitchen-light", "turn_off");
        break;
      case "demo-scene-night":
        for (const l of lights) this.set(l, "turn_off");
        this.set("demo-living-blind", "close");
        this.set("demo-bedroom-blind", "close");
        this.set("demo-front-lock", "lock");
        this.set("demo-thermostat", "set_temperature", { temperature: 18 });
        break;
      case "demo-scene-leave":
        for (const l of lights) this.set(l, "turn_off");
        this.set("demo-coffee", "turn_off");
        this.set("demo-bedroom-fan", "turn_off");
        this.set("demo-garage-door", "close");
        this.set("demo-front-lock", "lock");
        this.set("demo-alarm", "alarm_arm", { mode: "away" });
        this.set("demo-thermostat", "set_temperature", { temperature: 17 });
        break;
    }
  }

  /** Demo automation: smoke → alarm notification, full light and open blinds on the escape route. */
  simulateSmoke(active: boolean): void {
    const smoke = this.devices.get("demo-smoke");
    if (!smoke || smoke.state.on === active) return;
    smoke.state.on = active;
    this.touch(smoke);
    if (!active) {
      this.notify("smokeCleared", "info", smoke.spec.name);
      return;
    }
    this.notify("smoke", "critical", smoke.spec.name);
    for (const d of this.devices.values()) {
      if (d.spec.type === "light") this.set(d.spec.id, "set_brightness", { brightness: 100 });
    }
    this.set("demo-living-blind", "open");
    this.set("demo-bedroom-blind", "open");
  }

  /** Demo automation: entrance motion → entrance light on for a short while. */
  simulateMotion(): void {
    const motion = this.devices.get("demo-motion");
    if (!motion) return;
    motion.state.on = true;
    this.touch(motion);
    this.notify("motion", "info", motion.spec.name);
    this.set("demo-entrance-light", "set_brightness", { brightness: 80 });
    this.later(8000, () => {
      motion.state.on = false;
      this.touch(motion);
      this.set("demo-entrance-light", "turn_off");
    });
  }

  smokeActive(): boolean {
    return this.devices.get("demo-smoke")?.state.on === true;
  }
}

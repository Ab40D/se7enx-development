import { describe, expect, it } from "vitest";
import { DemoHub } from "@/lib/demo/demo-hub";
import { AutomationsResponseSchema, NotificationsResponseSchema } from "@/lib/hub/automation-contract";
import { EXAMPLE_PROJECT, projectFromCsv, projectToCsv, validateProject } from "@/lib/studio/knx-project";

describe("demo hub Automation Studio API", () => {
  it("seeds example automations and scenes with the real hub's shapes", () => {
    const hub = new DemoHub();
    const parsed = AutomationsResponseSchema.parse(hub.handle("GET", "/automations").body);
    expect(parsed.automations.length).toBeGreaterThanOrEqual(3);
    expect(parsed.scenes.length).toBeGreaterThanOrEqual(2);
    NotificationsResponseSchema.parse(hub.handle("GET", "/notifications").body);
  });

  it("dry-run reports what would happen and changes nothing", () => {
    const hub = new DemoHub();
    const before = hub.handle("GET", "/devices").body as { devices: { id: string; state: { reported: Record<string, unknown> } }[] };
    const lightBefore = before.devices.find((d) => d.id === "demo-living-light")!.state.reported;
    const run = hub.handle("POST", "/automations/auto-demo-morning/run", { dryRun: true });
    expect(run.status).toBe(200);
    const body = run.body as { status: string; trace: { step: string; ok: boolean; detail: string }[] };
    expect(body.status).toBe("dry_run");
    expect(body.trace.some((s) => s.detail.includes("would send"))).toBe(true);
    const after = hub.handle("GET", "/devices").body as typeof before;
    expect(after.devices.find((d) => d.id === "demo-living-light")!.state.reported).toEqual(lightBefore);
  });

  it("a real (simulated) run applies its actions and leaves a trace", () => {
    const hub = new DemoHub();
    const run = hub.handle("POST", "/automations/auto-demo-leaving/run", { dryRun: false });
    const body = run.body as { status: string };
    // enable first: the seeded leaving automation starts disabled, manual runs still execute
    expect(body.status).toBe("succeeded");
    const devices = hub.handle("GET", "/devices").body as { devices: { id: string; state: { reported: Record<string, unknown> } }[] };
    expect(devices.devices.find((d) => d.id === "demo-living-light")!.state.reported.on).toBe(false);
    const runs = hub.handle("GET", "/automations/auto-demo-leaving/runs").body as { runs: unknown[] };
    expect(runs.runs.length).toBe(1);
  });

  it("device-state triggers fire on reported changes", () => {
    const hub = new DemoHub();
    hub.simulateMotion();
    const runs = hub.handle("GET", "/automations/auto-demo-motion/runs").body as { runs: { trigger: string }[] };
    expect(runs.runs.length).toBeGreaterThanOrEqual(1);
  });

  it("refuses automations that reference unknown devices or unsupported commands", () => {
    const hub = new DemoHub();
    const bad = hub.handle("POST", "/automations", {
      name: "Bad",
      enabled: true,
      definition: { triggers: [{ type: "manual" }], conditions: [], actions: [{ type: "command", deviceId: "nope", command: "turn_on" }] },
    });
    expect(bad.status).toBe(422);
    const badCommand = hub.handle("POST", "/automations", {
      name: "Bad 2",
      enabled: true,
      definition: { triggers: [{ type: "manual" }], conditions: [], actions: [{ type: "command", deviceId: "demo-smoke", command: "turn_on" }] },
    });
    expect(badCommand.status).toBe(422);
  });

  it("creates, updates, disables and deletes automations; runs scenes", () => {
    const hub = new DemoHub();
    const created = hub.handle("POST", "/automations", {
      name: "Test",
      enabled: true,
      definition: { triggers: [{ type: "manual" }], conditions: [], actions: [{ type: "command", deviceId: "demo-kitchen-light", command: "turn_on" }] },
    });
    expect(created.status).toBe(201);
    const id = (created.body as { id: string }).id;
    expect(hub.handle("POST", `/automations/${id}/enabled`, { enabled: false }).status).toBe(200);
    expect(hub.handle("POST", "/scenes/scene-demo-welcome/run", { dryRun: false }).status).toBe(200);
    expect(hub.handle("DELETE", `/automations/${id}`).status).toBe(204);
    expect(hub.handle("POST", `/automations/${id}/run`, { dryRun: true }).status).toBe(404);
  });
});

describe("KNX studio project", () => {
  const deviceIds = new Set(["demo-living-light", "demo-living-blind"]);

  it("validates the example project", () => {
    expect(validateProject(EXAMPLE_PROJECT, deviceIds)).toEqual([]);
  });

  it("reports invalid addresses, unknown devices, unsupported DPTs and conflicts", () => {
    const rows = [
      { id: "a", address: "99/9/9", name: "bad", dpt: "1.001", role: "command" as const, deviceId: "demo-living-light", note: "" },
      { id: "b", address: "0/0/1", name: "ghost", dpt: "1.001", role: "command" as const, deviceId: "nope", note: "" },
      { id: "c", address: "0/0/2", name: "dpt", dpt: "99.999", role: "command" as const, deviceId: "demo-living-light", note: "" },
      { id: "d", address: "0/0/3", name: "one", dpt: "1.001", role: "command" as const, deviceId: "demo-living-light", note: "" },
      { id: "e", address: "0/0/3", name: "two", dpt: "1.001", role: "command" as const, deviceId: "demo-living-light", note: "" },
    ];
    const issues = validateProject(rows, deviceIds);
    expect(issues.map((i) => i.rowId).sort()).toEqual(["a", "b", "c", "e"]);
  });

  it("round-trips through CSV", () => {
    const csv = projectToCsv(EXAMPLE_PROJECT);
    const back = projectFromCsv(csv);
    expect(back.map((r) => [r.address, r.name, r.dpt, r.role, r.deviceId])).toEqual(
      EXAMPLE_PROJECT.map((r) => [r.address, r.name, r.dpt, r.role, r.deviceId]),
    );
  });
});

describe("demo buildings and device timeline", () => {
  it("ships two sample buildings and records a per-device timeline", () => {
    const hub = new DemoHub();
    const building = hub.handle("GET", "/building").body as { buildings: unknown[]; rooms: { id: string }[] };
    expect(building.buildings.length).toBe(2);
    expect(building.rooms.map((r) => r.id)).toContain("meeting");

    hub.handle("POST", "/devices/demo-meeting-light/commands", { command: "turn_on", params: {} });
    const timeline = hub.handle("GET", "/devices/demo-meeting-light/timeline");
    expect(timeline.status).toBe(200);
    const entries = (timeline.body as { entries: { action: string; details: { command?: string } }[] }).entries;
    expect(entries[0]).toMatchObject({ action: "device.command", details: { command: "turn_on" } });
    expect(hub.handle("GET", "/devices/nope/timeline").status).toBe(404);
  });
});

describe("studio i18n keys resolve (regression: dotted keys must be nested)", () => {
  it("resolves trigger/action/role labels in every locale", async () => {
    const { translate } = await import("@/lib/i18n");
    for (const locale of ["en", "fr", "ar", "dz"] as const) {
      for (const key of ["auto.triggerTitle", "auto.trigger.manual", "auto.trigger.time", "auto.trigger.device_state",
        "auto.action.command", "auto.action.scene", "auto.action.notify", "auto.action.delay",
        "studio.roleTitle", "studio.role.command", "studio.role.state", "studio.role.both"] as const) {
        const value = translate(locale, key);
        expect(value, `${locale}:${key}`).not.toBe(key);
        expect(value.trim().length).toBeGreaterThan(0);
      }
    }
  });
});

/**
 * The fictional demo home. Nothing here describes a real building, device or network.
 * Device and room names are sample data (shown as typed, like any user-chosen name).
 */
import type { BuildingSnapshot, RoomKind } from "@/lib/core/contract";
import type { DeviceType, HubCommand } from "@/lib/hub/contract";

export interface DemoDeviceSpec {
  id: string;
  name: string;
  type: DeviceType;
  room: string;
  capabilities: string[];
  commands: HubCommand[];
  state: Record<string, unknown>;
  constraints?: Record<string, unknown>;
  meta?: Record<string, unknown>;
  sensitive?: HubCommand[];
}

const room = (id: string, floorId: string, name: string, kind: RoomKind) => ({ id, floorId, name, kind, aliases: [] as string[] });

export function demoBuilding(): BuildingSnapshot {
  return {
    sites: [{ id: "demo-site", name: "SE7ENX Demo Site" }],
    buildings: [
      { id: "demo-house", siteId: "demo-site", name: "Demo Villa (simulated)", kind: "residential" },
      { id: "demo-office-b", siteId: "demo-site", name: "Demo Office (simulated)", kind: "commercial" },
    ],
    floors: [
      { id: "ground", buildingId: "demo-house", name: "Ground floor", level: 0 },
      { id: "upper", buildingId: "demo-house", name: "Upper floor", level: 1 },
      { id: "office-ground", buildingId: "demo-office-b", name: "Office — Ground floor", level: 0 },
    ],
    rooms: [
      room("living", "ground", "Living room", "living"),
      room("kitchen", "ground", "Kitchen", "kitchen"),
      room("entrance", "ground", "Entrance", "entrance"),
      room("garage", "ground", "Garage", "garage"),
      room("bedroom", "upper", "Bedroom", "bedroom"),
      room("office", "upper", "Office", "office"),
      room("reception", "office-ground", "Reception", "entrance"),
      room("meeting", "office-ground", "Meeting room", "office"),
    ],
    zones: [],
    placement: {},
  };
}

const ON_OFF: HubCommand[] = ["turn_on", "turn_off", "toggle"];
const COVER: HubCommand[] = ["open", "close", "stop", "set_position"];

const light = (id: string, name: string, roomId: string, kind: "rgbcct" | "ct" | "dimmable", state: Record<string, unknown>): DemoDeviceSpec => {
  const commands: HubCommand[] = [...ON_OFF, "set_brightness", "adjust_brightness"];
  const capabilities = ["on_off", "brightness"];
  const constraints: Record<string, unknown> = { lightKind: kind };
  if (kind !== "dimmable") {
    commands.push("set_color_temp");
    capabilities.push("color_temp");
    constraints.colorTemp = { min: 2200, max: 6500, unit: "K" };
  }
  if (kind === "rgbcct") {
    commands.push("set_color", "set_white", "set_effect");
    capabilities.push("color", "white", "effect");
    constraints.effects = ["none", "breathe", "candle"];
    constraints.colorModes = ["color_temp", "hs", "white"];
  }
  return { id, name, type: "light", room: roomId, capabilities, commands, constraints, state };
};

const sensor = (id: string, name: string, roomId: string, state: Record<string, unknown>, deviceClass: string, capability: string): DemoDeviceSpec => ({
  id,
  name,
  type: "sensor",
  room: roomId,
  capabilities: [capability],
  commands: [],
  state,
  meta: { deviceClass, ...(typeof state.unit === "string" ? { unit: state.unit } : {}) },
});

const scene = (id: string, name: string, roomId: string): DemoDeviceSpec => ({ id, name, type: "scene", room: roomId, capabilities: ["activate"], commands: ["activate"], state: {} });

export function demoDevices(): DemoDeviceSpec[] {
  return [
    light("demo-living-light", "Living room lamp", "living", "rgbcct", { on: true, brightness: 70, colorMode: "color_temp", colorTempK: 2900 }),
    light("demo-kitchen-light", "Kitchen ceiling", "kitchen", "ct", { on: false, brightness: 0, colorMode: "color_temp", colorTempK: 4000 }),
    light("demo-bedroom-light", "Bedroom light", "bedroom", "dimmable", { on: false, brightness: 0 }),
    light("demo-office-light", "Office desk light", "office", "ct", { on: true, brightness: 55, colorMode: "color_temp", colorTempK: 5000 }),
    light("demo-entrance-light", "Entrance light", "entrance", "dimmable", { on: false, brightness: 0 }),
    {
      id: "demo-coffee",
      name: "Coffee machine plug",
      type: "outlet",
      room: "kitchen",
      capabilities: ["on_off", "power", "energy"],
      commands: ON_OFF,
      state: { on: false, power: 0, energy: 320 },
      meta: { deviceClass: "outlet" },
    },
    { id: "demo-living-blind", name: "Living room blind", type: "cover", room: "living", capabilities: ["open_close", "position", "stop"], commands: COVER, state: { position: 80, moving: "stopped" }, meta: { deviceClass: "blind" } },
    { id: "demo-bedroom-blind", name: "Bedroom blind", type: "cover", room: "bedroom", capabilities: ["open_close", "position", "stop"], commands: COVER, state: { position: 0, moving: "stopped" }, meta: { deviceClass: "blind" } },
    {
      id: "demo-garage-door",
      name: "Garage door",
      type: "cover",
      room: "garage",
      capabilities: ["open_close", "stop"],
      commands: ["open", "close", "stop"],
      sensitive: ["open", "close"],
      state: { position: 0, moving: "stopped" },
      meta: { deviceClass: "garage" },
    },
    {
      id: "demo-thermostat",
      name: "Home thermostat",
      type: "climate",
      room: "living",
      capabilities: ["target_temperature", "hvac_mode"],
      commands: ["set_temperature", "set_hvac_mode"],
      state: { currentTemperature: 19.5, targetTemperature: 21, hvacMode: "heat" },
      constraints: { targetTemperature: { min: 7, max: 30, step: 0.5, unit: "°C" }, hvacModes: ["off", "heat", "cool", "auto"] },
      meta: { unit: "°C" },
    },
    {
      id: "demo-bedroom-fan",
      name: "Bedroom fan",
      type: "fan",
      room: "bedroom",
      capabilities: ["on_off", "fan_speed", "oscillate"],
      commands: [...ON_OFF, "set_fan_speed", "set_oscillation"],
      state: { on: false, percentage: 0, oscillating: false },
    },
    {
      id: "demo-front-lock",
      name: "Front door lock",
      type: "lock",
      room: "entrance",
      capabilities: ["lock"],
      commands: ["lock", "unlock"],
      sensitive: ["unlock"],
      state: { lockState: "locked" },
    },
    {
      id: "demo-alarm",
      name: "Security alarm",
      type: "alarm",
      room: "entrance",
      capabilities: ["alarm_arm", "alarm_disarm"],
      commands: ["alarm_arm", "alarm_disarm"],
      sensitive: ["alarm_arm", "alarm_disarm"],
      constraints: { armModes: ["home", "away"] },
      state: { alarmState: "disarmed" },
    },
    light("demo-reception-light", "Reception light", "reception", "ct", { on: true, brightness: 60, colorMode: "color_temp", colorTempK: 4000 }),
    light("demo-meeting-light", "Meeting room light", "meeting", "dimmable", { on: false, brightness: 0 }),
    { id: "demo-meeting-blind", name: "Meeting room blind", type: "cover", room: "meeting", capabilities: ["open_close", "position", "stop"], commands: COVER, state: { position: 50, moving: "stopped" }, meta: { deviceClass: "blind" } },
    sensor("demo-office-temperature", "Office temperature", "reception", { value: 21.5, unit: "°C" }, "temperature", "temperature"),
    sensor("demo-temperature", "Outdoor temperature", "entrance", { value: 8.5, unit: "°C" }, "temperature", "temperature"),
    sensor("demo-humidity", "Bedroom humidity", "bedroom", { value: 46, unit: "%" }, "humidity", "humidity"),
    sensor("demo-power", "Home power meter", "garage", { value: 180, unit: "W" }, "power", "power"),
    sensor("demo-smoke", "Kitchen smoke detector", "kitchen", { on: false }, "smoke", "binary"),
    sensor("demo-motion", "Entrance motion", "entrance", { on: false }, "motion", "binary"),
    scene("demo-scene-arrive", "Scene: I'm home", "entrance"),
    scene("demo-scene-movie", "Scene: Movie time", "living"),
    scene("demo-scene-night", "Scene: Good night", "bedroom"),
    scene("demo-scene-leave", "Scene: Leaving home", "entrance"),
  ];
}

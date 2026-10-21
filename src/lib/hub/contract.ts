/**
 * Typed contract of the SE7ENX hub device API (bridge >= 1.1.0, /api/v1/devices ...).
 * Mirrors bridge/se7enx_bridge/devices/registry.py#device_json. Unknown keys are ignored, so the
 * hub can add fields without breaking older UIs.
 */
import { z } from "zod";

export const HUB_COMMANDS = [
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
] as const;
export type HubCommand = (typeof HUB_COMMANDS)[number];

export const DEVICE_TYPES = [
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
  "generic",
] as const;
export type DeviceType = (typeof DEVICE_TYPES)[number];

/** Tolerant: a type this UI does not know yet (newer hub) is shown as a generic entity, never a parse failure. */
export const DeviceTypeSchema = z.string().transform((t): DeviceType => ((DEVICE_TYPES as readonly string[]).includes(t) ? (t as DeviceType) : "generic"));

export const INTEGRATIONS = ["simulated", "shelly", "homeassistant", "knx", "mqtt"] as const;
export type Integration = (typeof INTEGRATIONS)[number];

export const HubErrorInfoSchema = z.object({ code: z.string(), message: z.string(), at: z.string().optional() });

export const HubDeviceSchema = z.object({
  id: z.string(),
  name: z.string(),
  type: DeviceTypeSchema,
  integration: z.enum(INTEGRATIONS),
  simulated: z.boolean(),
  model: z.string().nullable().optional(),
  capabilities: z.array(z.string()),
  commands: z.array(z.string()),
  controlEnabled: z.boolean(),
  controlAllowed: z.boolean(),
  hidden: z.boolean(),
  metadata: z.object({ room: z.string().optional(), roomId: z.string().optional(), tags: z.array(z.string()).optional(), linkedTo: z.string().optional() }),
  connection: z.object({
    status: z.enum(["online", "offline", "unauthorized", "unavailable", "error", "unknown"]),
    lastSeen: z.string().nullable(),
    lastError: HubErrorInfoSchema.nullable(),
  }),
  state: z.object({
    reported: z.record(z.string(), z.unknown()),
    reportedAt: z.string().nullable(),
    source: z.string().nullable(),
    requested: z.record(z.string(), z.unknown()).nullable(),
    requestedAt: z.string().nullable(),
    pending: z.boolean(),
  }),
  config: z.record(z.string(), z.unknown()),
  credentialsStored: z.boolean(),
  diagnostics: z.record(z.string(), z.unknown()),
  /** Ranges and option lists of the real device (hub >= 2.1). */
  constraints: z.record(z.string(), z.unknown()).default({}),
  /** Integration metadata, e.g. HA domain, device class, area, floor, unit (hub >= 2.1). */
  meta: z.record(z.string(), z.unknown()).default({}),
  /** Commands the hub only runs with an explicit confirmation (hub >= 2.1). */
  sensitiveCommands: z.array(z.string()).default([]),
});
export type HubDevice = z.infer<typeof HubDeviceSchema>;

export const SafetySchema = z.object({ active: z.boolean(), since: z.string().optional(), by: z.string().optional() });
export type Safety = z.infer<typeof SafetySchema>;

export const DeviceListSchema = z.object({ devices: z.array(HubDeviceSchema), safety: SafetySchema });

export const IntegrationStatusSchema = z
  .object({
    name: z.string(),
    state: z.string(),
    detail: z.string(),
    lastSuccessAt: z.string().nullable(),
    lastError: HubErrorInfoSchema.nullable(),
  })
  .passthrough();
export type IntegrationStatus = z.infer<typeof IntegrationStatusSchema>;

export const IntegrationListSchema = z.object({ integrations: z.array(IntegrationStatusSchema), persistent: z.boolean() });

export const HUB_OUTCOMES = ["confirmed", "accepted", "simulated", "already_satisfied"] as const;
export type HubOutcome = (typeof HUB_OUTCOMES)[number];

export const HubCommandResponseSchema = z.object({
  outcome: z.enum(HUB_OUTCOMES),
  delivery: z.string(),
  detail: z.string(),
  device: HubDeviceSchema,
});
export type HubCommandResponse = z.infer<typeof HubCommandResponseSchema>;

export const ShellyIdentitySchema = z.object({
  host: z.string(),
  gen: z.number().int(),
  model: z.string(),
  shellyId: z.string(),
  mac: z.string().nullable().optional(),
  firmware: z.string().nullable().optional(),
  app: z.string().nullable().optional(),
  authRequired: z.boolean(),
  profile: z.string().nullable().optional(),
  channels: z.array(
    z.object({
      component: z.enum(["switch", "light", "cover"]),
      channel: z.number().int(),
      capabilities: z.array(z.string()),
      suggestedType: DeviceTypeSchema,
      state: z.record(z.string(), z.unknown()),
    }),
  ),
  unsupportedComponents: z.array(z.string()),
});
export type ShellyIdentity = z.infer<typeof ShellyIdentitySchema>;

export const HaConfigSchema = z.object({
  status: IntegrationStatusSchema,
  config: z.object({ url: z.string().nullable(), verifyTls: z.boolean(), tokenStored: z.boolean(), source: z.string(), readOnly: z.boolean() }),
});
export type HaConfig = z.infer<typeof HaConfigSchema>;

export const HaEntitiesSchema = z.object({
  entities: z.array(
    z.object({
      entityId: z.string(),
      name: z.string(),
      domain: z.string(),
      state: z.string().nullable().optional(),
      suggestedType: DeviceTypeSchema,
      capabilities: z.array(z.string()),
      added: z.boolean(),
    }),
  ),
});
export type HaEntity = z.infer<typeof HaEntitiesSchema>["entities"][number];

export const HaTestSchema = z.object({ ok: z.boolean(), version: z.string().nullable().optional(), locationName: z.string().nullable().optional() });

// ---------------------------------------------------------------- Home Assistant catalog (hub >= 2.1)

const RefSchema = z.object({ id: z.string().nullable().optional(), name: z.string().nullable().optional() }).passthrough();

export const HaCatalogEntitySchema = z
  .object({
    entityId: z.string(),
    name: z.string(),
    domain: z.string(),
    deviceClass: z.string().nullable().optional(),
    type: DeviceTypeSchema,
    types: z.array(DeviceTypeSchema).default([]),
    known: z.boolean().default(true),
    state: z.string().nullable().optional(),
    reported: z.record(z.string(), z.unknown()).default({}),
    capabilities: z.array(z.string()).default([]),
    commands: z.array(z.string()).default([]),
    constraints: z.record(z.string(), z.unknown()).default({}),
    sensitiveCommands: z.array(z.string()).default([]),
    unit: z.string().nullable().optional(),
    availability: z.string(),
    attributes: z.record(z.string(), z.unknown()).default({}),
    area: RefSchema.nullable().optional(),
    floor: RefSchema.extend({ level: z.number().nullable().optional() }).nullable().optional(),
    device: z
      .object({ id: z.string().nullable().optional(), name: z.string().nullable().optional(), manufacturer: z.string().nullable().optional(), model: z.string().nullable().optional() })
      .passthrough()
      .nullable()
      .optional(),
    integration: z.string().nullable().optional(),
    registryId: z.string().nullable().optional(),
    entityCategory: z.string().nullable().optional(),
    hiddenInHa: z.boolean().default(false),
    disabledInHa: z.boolean().default(false),
    icon: z.string().nullable().optional(),
    lastChanged: z.string().nullable().optional(),
    lastUpdated: z.string().nullable().optional(),
    adopted: z.array(z.string()).default([]),
  })
  .passthrough();
export type HaCatalogEntity = z.infer<typeof HaCatalogEntitySchema>;

export const HaCatalogSchema = z.object({
  connected: z.boolean(),
  revision: z.number(),
  total: z.number(),
  truncated: z.boolean(),
  entities: z.array(HaCatalogEntitySchema),
  areas: z.array(z.object({ id: z.string(), name: z.string(), floorId: z.string().nullable().optional() })),
  floors: z.array(z.object({ id: z.string(), name: z.string(), level: z.number().nullable().optional() })),
  registries: z.record(z.string(), z.string()),
  matching: z.number().optional(),
  countsByDomain: z.record(z.string(), z.number()).optional(),
});
export type HaCatalog = z.infer<typeof HaCatalogSchema>;

export const HaDiagnosticsSchema = z
  .object({
    state: z.string(),
    detail: z.string(),
    haVersion: z.string().nullable().optional(),
    locationName: z.string().nullable().optional(),
    connectedSince: z.string().nullable().optional(),
    eventsReceived: z.number().optional(),
    lastEventAt: z.string().nullable().optional(),
    entities: z
      .object({
        total: z.number(),
        withState: z.number(),
        unavailable: z.number(),
        disabled: z.number(),
        byDomain: z.record(z.string(), z.number()),
        genericDomains: z.array(z.string()),
      })
      .passthrough(),
    registries: z.record(z.string(), z.string()),
    subscriptions: z.record(z.string(), z.string()),
    added: z.number(),
    addedMissing: z.array(z.string()),
    issues: z.array(z.object({ code: z.string(), message: z.string() })),
  })
  .passthrough();
export type HaDiagnostics = z.infer<typeof HaDiagnosticsSchema>;

export const HaAdoptResponseSchema = z.object({
  added: z.array(HubDeviceSchema),
  skipped: z.array(z.object({ entityId: z.string(), error: z.string() })),
});
export type HaAdoptResponse = z.infer<typeof HaAdoptResponseSchema>;

// ---------------------------------------------------------------- MQTT (hub >= 2.1)

export const MqttConfigSchema = z.object({
  status: IntegrationStatusSchema,
  config: z.object({
    host: z.string().nullable(),
    port: z.number(),
    tls: z.boolean(),
    tlsInsecure: z.boolean(),
    username: z.string().nullable().optional(),
    passwordStored: z.boolean(),
    clientId: z.string(),
    keepaliveS: z.number(),
    discovery: z.boolean(),
    discoveryPrefix: z.string(),
    baseTopic: z.string(),
    inspectorFilters: z.array(z.string()),
    availabilityTopic: z.string(),
  }),
});
export type MqttConfig = z.infer<typeof MqttConfigSchema>;

export const MqttProposalSchema = z
  .object({
    key: z.string(),
    component: z.string(),
    name: z.string().nullable().optional(),
    uniqueId: z.string().nullable().optional(),
    stateTopic: z.string().nullable().optional(),
    commandTopic: z.string().nullable().optional(),
    suggestedType: z.string().nullable().optional(),
    supported: z.boolean(),
    reason: z.string().nullable().optional(),
    added: z.boolean().default(false),
    device: z.object({ name: z.string().nullable().optional(), manufacturer: z.string().nullable().optional(), model: z.string().nullable().optional() }).passthrough().nullable().optional(),
  })
  .passthrough();
export type MqttProposal = z.infer<typeof MqttProposalSchema>;
export const MqttDiscoveredSchema = z.object({ proposals: z.array(MqttProposalSchema) });
export const MqttInspectorSchema = z.object({
  messages: z.array(z.object({ at: z.string(), topic: z.string(), retained: z.boolean(), bytes: z.number(), kind: z.string(), payload: z.string() })),
});
export type MqttMessage = z.infer<typeof MqttInspectorSchema>["messages"][number];
export const MqttTestSchema = z.object({ ok: z.boolean(), detail: z.string() });

export interface MqttConfigBody {
  host: string;
  port: number;
  tls: boolean;
  tlsInsecure: boolean;
  username?: string;
  password?: string;
  clientId: string;
  discovery: boolean;
  inspectorFilters: string[];
}

export const CatalogChangedSchema = z.object({
  integration: z.string(),
  changed: z.array(HaCatalogEntitySchema),
  removed: z.array(z.string()),
  resync: z.boolean(),
});

/** Hub events delivered on the existing SSE stream (GET /api/v1/events). */
export const HubEventSchemas = [
  z.object({ type: z.literal("device.state"), data: HubDeviceSchema }),
  z.object({ type: z.literal("device.removed"), data: z.object({ id: z.string() }) }),
  z.object({ type: z.literal("integration.status"), data: IntegrationStatusSchema }),
  z.object({ type: z.literal("safety"), data: SafetySchema }),
  z.object({ type: z.literal("catalog.changed"), data: CatalogChangedSchema }),
] as const;

export interface AddDeviceBody {
  device: Record<string, unknown> & { integration: Integration; id: string; name: string; type: DeviceType };
  credentials?: { username?: string; password: string };
}

export interface DevicePatchBody {
  name?: string;
  hidden?: boolean;
  metadata?: { room?: string; roomId?: string; tags?: string[]; linkedTo?: string };
  controlEnabled?: boolean;
  acknowledgeRealControl?: boolean;
}

// ---------------------------------------------------------------- KNX/IP interface (hub >= 1.2)

export const KNX_CONNECTION_TYPES = ["tunneling", "tunneling_tcp", "routing"] as const;
export type KnxConnectionType = (typeof KNX_CONNECTION_TYPES)[number];

export const KnxLinkStatusSchema = z
  .object({
    state: z.string(),
    connectionType: z.string().optional(),
    gateway: z.object({ host: z.string().nullable().optional(), name: z.string().nullable().optional() }).passthrough().nullable().optional(),
    lastError: z.object({ code: z.string(), message: z.string() }).passthrough().nullable().optional(),
  })
  .passthrough();
export type KnxLinkStatus = z.infer<typeof KnxLinkStatusSchema>;

export const KnxInterfaceSchema = z.object({
  source: z.enum(["environment", "hub", "none"]),
  editable: z.boolean(),
  config: z
    .object({ connectionType: z.string(), host: z.string().nullable(), port: z.number().int(), routeBack: z.boolean() })
    .nullable(),
  secure: z.boolean(),
  status: KnxLinkStatusSchema,
  allowedNetworks: z.array(z.string()),
  usbSupported: z.literal(false),
});
export type KnxInterface = z.infer<typeof KnxInterfaceSchema>;

export interface KnxInterfaceInput {
  connectionType: KnxConnectionType;
  host: string | null;
  port: number;
  routeBack: boolean;
}

export const KnxUsbReportSchema = z.object({
  supported: z.literal(false),
  status: z.enum(["not_visible", "not_detected", "detected_no_access", "detected_unsupported"]),
  message: z.string(),
  guidance: z.string(),
  devices: z.array(
    z.object({
      vendorId: z.string(),
      productId: z.string(),
      manufacturer: z.string().nullable(),
      product: z.string().nullable(),
      match: z.string(),
    }),
  ),
  usbDevicesSeen: z.number().int(),
  sysfsVisible: z.boolean(),
  hidrawNodes: z.array(z.string()),
});
export type KnxUsbReport = z.infer<typeof KnxUsbReportSchema>;

// ---------------------------------------------------------------- optional LLM interpreter (hub >= 1.2)

export const SttInfoSchema = z.object({
  enabled: z.boolean(),
  model: z.string().nullable(),
  host: z.string().nullable(),
  maxSeconds: z.number().int().optional(),
});
export type SttInfo = z.infer<typeof SttInfoSchema>;

export const AssistantInfoSchema = z.object({
  llm: z.object({ enabled: z.boolean(), model: z.string().nullable(), host: z.string().nullable() }),
  // local speech-to-text (hub >= 2.0); older hubs omit it
  stt: SttInfoSchema.optional(),
});
export type AssistantInfo = z.infer<typeof AssistantInfoSchema>;

export const TranscriptionSchema = z.object({
  text: z.string(),
  language: z.string().nullable().optional(),
  engine: z.string(),
  model: z.string().nullable().optional(),
  ms: z.number().optional(),
});
export type Transcription = z.infer<typeof TranscriptionSchema>;

export const LLM_INTENTS = [
  "turn_on",
  "turn_off",
  "toggle",
  "set_brightness",
  "adjust_brightness",
  "query_state",
  "greeting",
  "help",
  "unknown",
] as const;

export const AssistantInterpretSchema = z.object({
  intent: z.enum(LLM_INTENTS),
  value: z.number().int().nullable(),
  language: z.enum(["en", "fr", "ar", "dz"]).nullable(),
  valid: z.boolean(),
  provider: z.literal("llm"),
  model: z.string().nullable(),
});
export type AssistantInterpretation = z.infer<typeof AssistantInterpretSchema>;

// ---------------------------------------------------------------- commissioning (hub >= 2.0)

export const VERIFICATION_LEVELS = ["simulated", "configured", "connected", "verified"] as const;
export type VerificationLevel = (typeof VERIFICATION_LEVELS)[number];

export const EvidenceSchema = z.object({
  id: z.number().int(),
  step: z.enum(["read", "switch", "observe", "reset"]),
  ok: z.boolean(),
  detail: z.record(z.string(), z.unknown()),
  actor: z.string().nullable(),
  at: z.string(),
  fingerprint: z.string(),
});
export type Evidence = z.infer<typeof EvidenceSchema>;

export const AssessmentSchema = z.object({
  level: z.enum(VERIFICATION_LEVELS),
  fingerprint: z.string(),
  verifiedAt: z.string().nullable(),
  verifiedBy: z.string().nullable(),
  lastFailure: EvidenceSchema.nullable(),
  history: z.array(EvidenceSchema),
});
export type Assessment = z.infer<typeof AssessmentSchema>;

export const CommissioningStepResultSchema = z.object({ evidence: EvidenceSchema, assessment: AssessmentSchema });
export type CommissioningStepResult = z.infer<typeof CommissioningStepResultSchema>;

export const CommissioningLevelsSchema = z.object({
  devices: z.record(z.string(), z.object({ level: z.enum(VERIFICATION_LEVELS), verifiedAt: z.string().nullable() })),
});

export const KnxChainSchema = z.object({
  steps: z.array(
    z
      .object({
        id: z.enum(["usb", "interface", "tunnel", "bus"]),
        state: z.enum(["ok", "fail", "pending", "missing", "na"]),
      })
      .passthrough(),
  ),
  connection: z.record(z.string(), z.unknown()),
});
export type KnxChain = z.infer<typeof KnxChainSchema>;

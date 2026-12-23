/**
 * Typed contract of the hub Automation Studio API (/api/v1/automations, /scenes, /notifications).
 * Mirrors bridge/se7enx_bridge/api_automations.py. Schemas are tolerant (passthrough) so a newer
 * hub can add fields without breaking this UI.
 */
import { z } from "zod";

export const AutomationTriggerSchema = z
  .object({
    type: z.enum(["time", "device_state", "manual"]),
    at: z.string().optional(),
    days: z.array(z.string()).optional(),
    deviceId: z.string().optional(),
    property: z.string().optional(),
    equals: z.unknown().optional(),
    above: z.number().optional(),
    below: z.number().optional(),
  })
  .passthrough();
export type AutomationTrigger = z.infer<typeof AutomationTriggerSchema>;

export const AutomationConditionSchema = z
  .object({
    type: z.enum(["time_window", "weekday", "device_state"]),
    after: z.string().optional(),
    before: z.string().optional(),
    days: z.array(z.string()).optional(),
    deviceId: z.string().optional(),
    property: z.string().optional(),
    equals: z.unknown().optional(),
    above: z.number().optional(),
    below: z.number().optional(),
  })
  .passthrough();
export type AutomationCondition = z.infer<typeof AutomationConditionSchema>;

export const AutomationActionSchema = z
  .object({
    type: z.enum(["command", "scene", "notify", "delay"]),
    deviceId: z.string().optional(),
    command: z.string().optional(),
    params: z.record(z.string(), z.unknown()).optional(),
    sceneId: z.string().optional(),
    level: z.enum(["info", "warning", "critical"]).optional(),
    title: z.string().optional(),
    body: z.string().optional(),
    seconds: z.number().optional(),
  })
  .passthrough();
export type AutomationAction = z.infer<typeof AutomationActionSchema>;

export interface AutomationDefinition {
  triggers: AutomationTrigger[];
  conditions: AutomationCondition[];
  actions: AutomationAction[];
  cooldownS?: number;
}

export const AutomationSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    enabled: z.boolean(),
    definition: z.object({
      triggers: z.array(AutomationTriggerSchema),
      conditions: z.array(AutomationConditionSchema).default([]),
      actions: z.array(AutomationActionSchema),
      cooldownS: z.number().optional(),
    }),
    updatedAt: z.string().nullable().optional(),
    lastRun: z.object({ status: z.string(), at: z.string().nullable(), kind: z.string() }).nullable().optional(),
  })
  .passthrough();
export type Automation = z.infer<typeof AutomationSchema>;

export const HubSceneSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    actions: z.array(AutomationActionSchema),
    updatedAt: z.string().nullable().optional(),
  })
  .passthrough();
export type HubScene = z.infer<typeof HubSceneSchema>;

export const TraceStepSchema = z.object({ step: z.string(), ok: z.boolean(), detail: z.string() }).passthrough();
export type TraceStep = z.infer<typeof TraceStepSchema>;

export const AutomationRunSchema = z
  .object({
    id: z.union([z.number(), z.string()]),
    automationId: z.string().optional(),
    kind: z.string(),
    trigger: z.string(),
    status: z.string(),
    startedAt: z.string().nullable().optional(),
    finishedAt: z.string().nullable().optional(),
    trace: z.array(TraceStepSchema).default([]),
    actor: z.string().nullable().optional(),
  })
  .passthrough();
export type AutomationRun = z.infer<typeof AutomationRunSchema>;

export const AutomationsResponseSchema = z.object({
  automations: z.array(AutomationSchema),
  scenes: z.array(HubSceneSchema).default([]),
});

export const HubNotificationSchema = z
  .object({
    id: z.number(),
    at: z.string(),
    level: z.enum(["info", "warning", "critical"]),
    category: z.string(),
    title: z.string(),
    body: z.string().default(""),
    target: z.object({ type: z.string().nullable(), id: z.string().nullable() }).nullable().optional(),
    read: z.boolean(),
  })
  .passthrough();
export type HubNotification = z.infer<typeof HubNotificationSchema>;

export const NotificationsResponseSchema = z.object({
  notifications: z.array(HubNotificationSchema),
  unread: z.number(),
});

"use client";

/**
 * SE7ENX Automation Studio — visual TRIGGERS → CONDITIONS → ACTIONS editor.
 *
 * Talks to the hub API (/api/v1/automations): definitions are compiled server-side against the
 * live device registry before they are saved, dry-run shows exactly what would be sent without
 * sending it, and every run leaves a trace of which steps succeeded or failed. In the public
 * demo the same API is served by the simulated in-browser hub, so everything below works —
 * against simulated devices, labelled as such.
 */
import { Bell, Clock, Download, FlaskConical, History, Play, Plus, Sparkles, Trash2, Upload, Workflow, Zap } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Badge, Callout, Card, CardHeader, Input, Label, Switch } from "@/components/ui/primitives";
import { describeError } from "@/lib/adapters/types";
import { useCan } from "@/lib/core/auth-store";
import type { Automation, AutomationAction, AutomationDefinition, AutomationRun, HubNotification, HubScene } from "@/lib/hub/automation-contract";
import type { HubCommand, HubDevice } from "@/lib/hub/contract";
import { DEMO } from "@/lib/demo/config";
import { hubClient, useHub } from "@/lib/hub/hub-store";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";

const PROPERTIES = ["on", "brightness", "position", "value", "connection"] as const;

/** Commands that take one numeric parameter the builder can offer as a plain value field. */
const PARAM_OF: Partial<Record<string, { key: string; min: number; max: number }>> = {
  set_brightness: { key: "brightness", min: 0, max: 100 },
  set_position: { key: "position", min: 0, max: 100 },
  set_temperature: { key: "temperature", min: 5, max: 35 },
  set_fan_speed: { key: "percentage", min: 0, max: 100 },
};

interface Draft {
  id: string | null;
  name: string;
  enabled: boolean;
  triggerType: "manual" | "time" | "device_state";
  at: string;
  triggerDevice: string;
  triggerProperty: string;
  triggerEquals: string;
  useWindow: boolean;
  after: string;
  before: string;
  actions: AutomationAction[];
}

const emptyDraft = (): Draft => ({
  id: null, name: "", enabled: true, triggerType: "manual", at: "07:00",
  triggerDevice: "", triggerProperty: "on", triggerEquals: "true",
  useWindow: false, after: "06:00", before: "23:00",
  actions: [{ type: "command", deviceId: "", command: "turn_on", params: {} }],
});

function toDefinition(d: Draft): AutomationDefinition {
  const triggers: AutomationDefinition["triggers"] = [];
  if (d.triggerType === "time") triggers.push({ type: "time", at: d.at });
  else if (d.triggerType === "device_state") {
    const equals = d.triggerEquals === "true" ? true : d.triggerEquals === "false" ? false : Number.isNaN(Number(d.triggerEquals)) ? d.triggerEquals : Number(d.triggerEquals);
    triggers.push({ type: "device_state", deviceId: d.triggerDevice, property: d.triggerProperty, equals });
  } else triggers.push({ type: "manual" });
  return {
    triggers,
    conditions: d.useWindow ? [{ type: "time_window", after: d.after, before: d.before }] : [],
    actions: d.actions,
    cooldownS: 30,
  };
}

function toDraft(a: Automation): Draft {
  const d = emptyDraft();
  d.id = a.id; d.name = a.name; d.enabled = a.enabled;
  d.actions = a.definition.actions.length ? a.definition.actions : d.actions;
  const trigger = a.definition.triggers[0];
  if (trigger?.type === "time") { d.triggerType = "time"; d.at = trigger.at ?? "07:00"; }
  if (trigger?.type === "device_state") {
    d.triggerType = "device_state";
    d.triggerDevice = trigger.deviceId ?? "";
    d.triggerProperty = trigger.property ?? "on";
    d.triggerEquals = String(trigger.equals ?? "true");
  }
  const window = a.definition.conditions.find((c) => c.type === "time_window");
  if (window) { d.useWindow = true; d.after = window.after ?? "06:00"; d.before = window.before ?? "23:00"; }
  return d;
}

function TraceView({ trace }: { trace: AutomationRun["trace"] }) {
  return (
    <ol className="space-y-1" data-testid="automation-trace">
      {trace.map((s, i) => (
        <li key={i} className={cn("flex gap-2 rounded-lg border px-2.5 py-1.5 font-mono text-[11px]", s.ok ? "border-ink-700 text-ink-200" : "border-danger/50 text-danger")}>
          <span aria-hidden>{s.ok ? "✓" : "✗"}</span>
          <span className="shrink-0 text-ink-400">{s.step}</span>
          <span dir="auto">{s.detail}</span>
        </li>
      ))}
    </ol>
  );
}

export function AutomationStudio() {
  const { t } = useT();
  const status = useHub((s) => s.status);
  const devices = useHub((s) => s.devices);
  const connect = useHub((s) => s.connect);
  const canEdit = useCan("automation.edit");
  const canRun = useCan("automation.run");
  const [automations, setAutomations] = useState<Automation[]>([]);
  const [scenes, setScenes] = useState<HubScene[]>([]);
  const [notifications, setNotifications] = useState<HubNotification[]>([]);
  const [unread, setUnread] = useState(0);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [runs, setRuns] = useState<Record<string, AutomationRun[]>>({});
  const [lastTrace, setLastTrace] = useState<{ name: string; trace: AutomationRun["trace"]; status: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const importRef = useRef<HTMLInputElement>(null);

  const exportAutomation = (a: Automation) => {
    const blob = new Blob([JSON.stringify({ name: a.name, enabled: a.enabled, definition: a.definition }, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `se7enx-automation-${a.id}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const importAutomation = async (file: File) => {
    try {
      const parsed = JSON.parse(await file.text()) as { name?: string; enabled?: boolean; definition?: AutomationDefinition };
      if (!parsed.definition || !Array.isArray(parsed.definition.triggers) || !Array.isArray(parsed.definition.actions)) {
        throw new Error(t("auto.importInvalid"));
      }
      // The hub compiles the definition against the live registry: invalid imports are refused there.
      await hubClient().createAutomation(parsed.name?.trim() || t("auto.untitled"), parsed.enabled !== false, parsed.definition);
      await load();
    } catch (err) {
      setError(err instanceof Error && err.message === t("auto.importInvalid") ? err.message : describeError(err).message);
    }
  };

  const deviceList = useMemo(() => Object.values(devices), [devices]);
  const controllable = useMemo(() => deviceList.filter((d) => d.commands.length > 0), [deviceList]);

  const load = useCallback(async () => {
    try {
      const [a, n] = await Promise.all([hubClient().automations(), hubClient().notifications().catch(() => null)]);
      setAutomations(a.automations);
      setScenes(a.scenes);
      if (n) { setNotifications(n.notifications); setUnread(n.unread); }
      setError(null);
    } catch (err) {
      setError(describeError(err).message);
    }
  }, []);

  useEffect(() => {
    // Deferred: connecting/loading synchronises with the hub store, not with local state.
    const id = setTimeout(() => {
      if (useHub.getState().status === "idle") void connect();
      if (useHub.getState().status === "ready") void load();
    }, 0);
    return () => clearTimeout(id);
  }, [status, connect, load]);

  if (status !== "ready") {
    return (
      <Card data-testid="automation-studio">
        <CardHeader title={t("auto.title")} subtitle={t("auto.subtitle")} icon={<Workflow className="h-4 w-4" />} />
        <p className="p-4 pt-0 text-sm text-ink-300">{t("auto.needHub")}</p>
      </Card>
    );
  }

  const run = async (a: Automation, dry: boolean) => {
    setBusy(true);
    try {
      const result = await hubClient().runAutomation(a.id, dry);
      setLastTrace({ name: a.name, trace: result.trace, status: result.status });
      const history = await hubClient().automationRuns(a.id).catch(() => null);
      if (history) setRuns((r) => ({ ...r, [a.id]: history.runs }));
      await load();
    } catch (err) { setError(describeError(err).message); } finally { setBusy(false); }
  };

  const save = async () => {
    if (!draft) return;
    setBusy(true);
    try {
      const definition = toDefinition(draft);
      if (draft.id) await hubClient().updateAutomation(draft.id, draft.name.trim(), draft.enabled, definition);
      else await hubClient().createAutomation(draft.name.trim() || t("auto.untitled"), draft.enabled, definition);
      setDraft(null);
      await load();
    } catch (err) { setError(describeError(err).message); } finally { setBusy(false); }
  };

  const patchAction = (i: number, patch: Partial<AutomationAction>) =>
    setDraft((d) => (d ? { ...d, actions: d.actions.map((a, j) => (j === i ? { ...a, ...patch } : a)) } : d));

  const deviceName = (id?: string) => deviceList.find((d) => d.id === id)?.name ?? id ?? "";

  return (
    <div className="space-y-4" data-testid="automation-studio">
      <Card>
        <CardHeader
          title={t("auto.title")}
          subtitle={t("auto.subtitle")}
          icon={<Workflow className="h-4 w-4" />}
          actions={canEdit ? (
            <div className="flex gap-1.5">
              <Button variant="outline" size="sm" onClick={() => importRef.current?.click()} data-testid="automation-import">
                <Upload className="h-3.5 w-3.5" aria-hidden /> {t("auto.import")}
              </Button>
              <input ref={importRef} type="file" accept=".json,application/json" className="hidden" aria-label={t("auto.import")}
                onChange={(e) => { const f = e.target.files?.[0]; if (f) void importAutomation(f); e.target.value = ""; }} />
              <Button variant="primary" size="sm" onClick={() => setDraft(emptyDraft())} data-testid="automation-new">
                <Plus className="h-3.5 w-3.5" aria-hidden /> {t("auto.new")}
              </Button>
            </div>
          ) : null}
        />
        <div className="space-y-3 p-4 pt-0">
          {DEMO ? <Callout tone="sim">{t("auto.demoNote")}</Callout> : null}
          {error ? <Callout tone="danger" role="alert">{error}</Callout> : null}
          {automations.length === 0 ? <p className="text-sm text-ink-300">{t("auto.empty")}</p> : null}
          <ul className="space-y-2">
            {automations.map((a) => (
              <li key={a.id} className="rounded-xl border border-ink-700 bg-ink-900/50 p-3" data-testid={`automation-${a.id}`}>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="min-w-0 flex-1 truncate text-sm font-semibold text-ink-50" dir="auto">{a.name}</span>
                  {a.lastRun ? <Badge tone={a.lastRun.status === "succeeded" ? "ok" : a.lastRun.status === "failed" ? "danger" : "neutral"}>{a.lastRun.status}</Badge> : null}
                  {canRun ? (
                    <Switch id={`auto-enabled-${a.id}`} label={t("auto.enabled")} checked={a.enabled}
                      onCheckedChange={(v) => void hubClient().setAutomationEnabled(a.id, v).then(load).catch((e) => setError(describeError(e).message))} />
                  ) : <Badge tone={a.enabled ? "ok" : "neutral"}>{a.enabled ? t("auto.enabled") : t("auto.disabled")}</Badge>}
                </div>
                <p className="mt-1 font-mono text-[11px] text-ink-400">
                  {a.definition.triggers.map((tr) => (tr.type === "time" ? `${t("auto.trigger.time")} ${tr.at}` : tr.type === "device_state" ? `${deviceName(tr.deviceId)}.${tr.property}` : t("auto.trigger.manual"))).join(" · ")}
                  {" → "}{a.definition.actions.length} {t("auto.actions")}
                </p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {canRun ? <>
                    <Button variant="secondary" size="sm" disabled={busy} onClick={() => void run(a, true)} data-testid={`automation-dry-${a.id}`}>
                      <FlaskConical className="h-3.5 w-3.5" aria-hidden /> {t("auto.dryRun")}
                    </Button>
                    <Button variant="primary" size="sm" disabled={busy} onClick={() => void run(a, false)} data-testid={`automation-run-${a.id}`}>
                      <Play className="h-3.5 w-3.5" aria-hidden /> {t("auto.run")}
                    </Button>
                  </> : null}
                  <Button variant="ghost" size="sm" onClick={() => void hubClient().automationRuns(a.id).then((h) => setRuns((r) => ({ ...r, [a.id]: h.runs }))).catch((e) => setError(describeError(e).message))}>
                    <History className="h-3.5 w-3.5" aria-hidden /> {t("auto.history")}
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => exportAutomation(a)} data-testid={`automation-export-${a.id}`}>
                    <Download className="h-3.5 w-3.5" aria-hidden /> {t("auto.export")}
                  </Button>
                  {canEdit ? <>
                    <Button variant="ghost" size="sm" onClick={() => setDraft(toDraft(a))}>{t("auto.edit")}</Button>
                    <Button variant="ghost" size="sm" onClick={() => void hubClient().deleteAutomation(a.id).then(load).catch((e) => setError(describeError(e).message))} aria-label={`${t("auto.delete")} ${a.name}`}>
                      <Trash2 className="h-3.5 w-3.5" aria-hidden />
                    </Button>
                  </> : null}
                </div>
                {(runs[a.id] ?? []).length ? (
                  <div className="mt-2 space-y-1">
                    {(runs[a.id] ?? []).slice(0, 3).map((r) => (
                      <details key={String(r.id)} className="rounded-lg border border-ink-700/70 px-2 py-1">
                        <summary className="cursor-pointer text-[11px] text-ink-300">{r.kind} · {r.status} · {r.trigger}</summary>
                        <div className="mt-1"><TraceView trace={r.trace} /></div>
                      </details>
                    ))}
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
          {lastTrace ? (
            <div>
              <h3 className="mb-1 text-xs font-semibold uppercase tracking-wider text-ink-300">{lastTrace.name} — {lastTrace.status}</h3>
              <TraceView trace={lastTrace.trace} />
            </div>
          ) : null}
        </div>
      </Card>

      {draft ? (
        <Card data-testid="automation-editor">
          <CardHeader title={draft.id ? t("auto.edit") : t("auto.new")} icon={<Zap className="h-4 w-4" />} />
          <div className="space-y-4 p-4 pt-0">
            <div>
              <Label htmlFor="auto-name">{t("auto.name")}</Label>
              <Input id="auto-name" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder={t("auto.namePlaceholder")} data-testid="automation-name" />
            </div>
            <fieldset className="space-y-2">
              <legend className="text-xs font-semibold uppercase tracking-wider text-ink-300">{t("auto.triggerTitle")}</legend>
              <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t("auto.triggerTitle")}>
                {(["manual", "time", "device_state"] as const).map((kind) => (
                  <button key={kind} type="button" role="radio" aria-checked={draft.triggerType === kind}
                    onClick={() => setDraft({ ...draft, triggerType: kind, triggerDevice: draft.triggerDevice || controllable[0]?.id || "" })}
                    className={cn("rounded-lg border px-2.5 py-1.5 text-xs font-semibold", draft.triggerType === kind ? "border-accent bg-accent/10 text-accent" : "border-ink-600 text-ink-200")}>
                    {t(`auto.trigger.${kind}`)}
                  </button>
                ))}
              </div>
              {draft.triggerType === "time" ? (
                <div className="flex items-center gap-2 text-sm text-ink-200">
                  <Clock className="h-4 w-4" aria-hidden />
                  <Input type="time" value={draft.at} onChange={(e) => setDraft({ ...draft, at: e.target.value })} className="w-32" data-testid="automation-at" />
                </div>
              ) : null}
              {draft.triggerType === "device_state" ? (
                <div className="flex flex-wrap gap-2">
                  <select aria-label={t("auto.device")} value={draft.triggerDevice} onChange={(e) => setDraft({ ...draft, triggerDevice: e.target.value })} className="rounded-lg border border-ink-600 bg-ink-900 px-2 py-1.5 text-sm text-ink-100">
                    {deviceList.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                  </select>
                  <select aria-label={t("auto.property")} value={draft.triggerProperty} onChange={(e) => setDraft({ ...draft, triggerProperty: e.target.value })} className="rounded-lg border border-ink-600 bg-ink-900 px-2 py-1.5 text-sm text-ink-100">
                    {PROPERTIES.map((p) => <option key={p} value={p}>{p}</option>)}
                  </select>
                  <Input aria-label={t("auto.equals")} value={draft.triggerEquals} onChange={(e) => setDraft({ ...draft, triggerEquals: e.target.value })} className="w-24" />
                </div>
              ) : null}
            </fieldset>
            <fieldset className="space-y-2">
              <legend className="text-xs font-semibold uppercase tracking-wider text-ink-300">{t("auto.condition")}</legend>
              <Switch id="auto-window" label={t("auto.window")} checked={draft.useWindow} onCheckedChange={(v) => setDraft({ ...draft, useWindow: v })} />
              {draft.useWindow ? (
                <div className="flex items-center gap-2 text-sm text-ink-200">
                  <Input type="time" value={draft.after} onChange={(e) => setDraft({ ...draft, after: e.target.value })} className="w-32" />
                  <span aria-hidden>→</span>
                  <Input type="time" value={draft.before} onChange={(e) => setDraft({ ...draft, before: e.target.value })} className="w-32" />
                </div>
              ) : null}
            </fieldset>
            <fieldset className="space-y-2">
              <legend className="text-xs font-semibold uppercase tracking-wider text-ink-300">{t("auto.actions")}</legend>
              {draft.actions.map((a, i) => (
                <ActionRow key={i} action={a} devices={controllable} scenes={scenes}
                  onChange={(patch) => patchAction(i, patch)}
                  onRemove={() => setDraft({ ...draft, actions: draft.actions.filter((_, j) => j !== i) })} />
              ))}
              <div className="flex flex-wrap gap-1.5">
                <Button variant="outline" size="sm" onClick={() => setDraft({ ...draft, actions: [...draft.actions, { type: "command", deviceId: controllable[0]?.id ?? "", command: "turn_on", params: {} }] })}>
                  <Plus className="h-3.5 w-3.5" aria-hidden /> {t("auto.addCommand")}
                </Button>
                <Button variant="outline" size="sm" onClick={() => setDraft({ ...draft, actions: [...draft.actions, { type: "notify", level: "info", title: "", body: "" }] })}>
                  <Bell className="h-3.5 w-3.5" aria-hidden /> {t("auto.addNotify")}
                </Button>
                <Button variant="outline" size="sm" onClick={() => setDraft({ ...draft, actions: [...draft.actions, { type: "delay", seconds: 60 }] })}>
                  <Clock className="h-3.5 w-3.5" aria-hidden /> {t("auto.addDelay")}
                </Button>
              </div>
            </fieldset>
            <div className="flex gap-2">
              <Button variant="primary" size="sm" disabled={busy || !draft.actions.length} onClick={() => void save()} data-testid="automation-save">{t("common.save")}</Button>
              <Button variant="ghost" size="sm" onClick={() => setDraft(null)}>{t("common.cancel")}</Button>
            </div>
          </div>
        </Card>
      ) : null}

      <Card>
        <CardHeader title={t("auto.scenes")} subtitle={t("auto.scenesHint")} icon={<Sparkles className="h-4 w-4" />} />
        <div className="space-y-2 p-4 pt-0">
          {scenes.length === 0 ? <p className="text-sm text-ink-300">{t("auto.scenesEmpty")}</p> : null}
          <ul className="flex flex-wrap gap-2">
            {scenes.map((s) => (
              <li key={s.id} className="flex items-center gap-1 rounded-xl border border-ink-700 bg-ink-900/50 px-2 py-1.5">
                <span className="text-sm text-ink-100" dir="auto">{s.name}</span>
                {canRun ? <Button variant="ghost" size="sm" disabled={busy} onClick={() => void hubClient().runScene(s.id, false).then((r) => { setLastTrace({ name: s.name, trace: r.trace, status: r.status }); void load(); }).catch((e) => setError(describeError(e).message))} data-testid={`scene-run-${s.id}`}><Play className="h-3.5 w-3.5" aria-hidden />{t("auto.run")}</Button> : null}
                {canEdit ? <Button variant="ghost" size="icon" aria-label={`${t("auto.delete")} ${s.name}`} onClick={() => void hubClient().deleteScene(s.id).then(load).catch((e) => setError(describeError(e).message))}><Trash2 className="h-3.5 w-3.5" aria-hidden /></Button> : null}
              </li>
            ))}
          </ul>
          {canEdit ? <SceneCreator devices={controllable} onCreated={load} onError={setError} /> : null}
        </div>
      </Card>

      <Card>
        <CardHeader title={t("auto.notifications")} icon={<Bell className="h-4 w-4" />}
          actions={unread ? <Button variant="ghost" size="sm" onClick={() => void hubClient().markNotificationsRead().then(load)}>{t("auto.markRead")} ({unread})</Button> : null} />
        <div className="p-4 pt-0">
          {notifications.length === 0 ? <p className="text-sm text-ink-300">{t("auto.notificationsEmpty")}</p> : (
            <ul className="space-y-1.5">
              {notifications.slice(0, 10).map((n) => (
                <li key={n.id} className={cn("rounded-lg border px-3 py-2 text-xs", n.level === "critical" ? "border-danger/50 text-danger" : n.level === "warning" ? "border-warn/50 text-warn" : "border-ink-700 text-ink-200", n.read && "opacity-60")}>
                  <span className="font-semibold" dir="auto">{n.title}</span>
                  {n.body ? <span dir="auto"> — {n.body}</span> : null}
                </li>
              ))}
            </ul>
          )}
        </div>
      </Card>
    </div>
  );
}

function ActionRow({ action, devices, scenes, onChange, onRemove }: {
  action: AutomationAction;
  devices: HubDevice[];
  scenes: HubScene[];
  onChange: (patch: Partial<AutomationAction>) => void;
  onRemove: () => void;
}) {
  const { t } = useT();
  const selectCls = "rounded-lg border border-ink-600 bg-ink-900 px-2 py-1.5 text-sm text-ink-100";
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-xl border border-ink-700 bg-ink-900/50 p-2">
      <select aria-label={t("auto.actionType")} value={action.type} onChange={(e) => onChange({ type: e.target.value as AutomationAction["type"] })} className={selectCls}>
        <option value="command">{t("auto.action.command")}</option>
        <option value="scene">{t("auto.action.scene")}</option>
        <option value="notify">{t("auto.action.notify")}</option>
        <option value="delay">{t("auto.action.delay")}</option>
      </select>
      {action.type === "command" ? (
        <>
          <select aria-label={t("auto.device")} value={action.deviceId ?? ""} onChange={(e) => {
            const d = devices.find((x) => x.id === e.target.value);
            onChange({ deviceId: e.target.value, command: d?.commands[0] ?? "turn_on", params: {} });
          }} className={selectCls}>
            {devices.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
          <select aria-label={t("auto.command")} value={action.command ?? ""} onChange={(e) => onChange({ command: e.target.value as HubCommand, params: {} })} className={selectCls}>
            {(devices.find((d) => d.id === action.deviceId)?.commands ?? []).map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          {action.command && PARAM_OF[action.command] ? (() => {
            const spec = PARAM_OF[action.command]!;
            return (
              <Input type="number" aria-label={spec.key} className="w-24"
                min={spec.min} max={spec.max}
                value={Number(action.params?.[spec.key] ?? spec.min)}
                onChange={(e) => onChange({ params: { [spec.key]: Number(e.target.value) } })} />
            );
          })() : null}
          {action.command === "set_color_temp" ? (
            <Input type="number" aria-label="kelvin" className="w-24" min={2200} max={6500} step={100}
              value={Number(action.params?.kelvin ?? 3000)} onChange={(e) => onChange({ params: { kelvin: Number(e.target.value) } })} />
          ) : null}
          {action.command === "alarm_arm" ? (
            <select aria-label="mode" value={String(action.params?.mode ?? "away")} onChange={(e) => onChange({ params: { mode: e.target.value } })} className={selectCls}>
              <option value="away">away</option><option value="home">home</option>
            </select>
          ) : null}
        </>
      ) : null}
      {action.type === "scene" ? (
        <select aria-label={t("auto.scenes")} value={action.sceneId ?? ""} onChange={(e) => onChange({ sceneId: e.target.value })} className={selectCls}>
          <option value="">—</option>
          {scenes.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      ) : null}
      {action.type === "notify" ? (
        <>
          <select aria-label={t("auto.level")} value={action.level ?? "info"} onChange={(e) => onChange({ level: e.target.value as "info" | "warning" | "critical" })} className={selectCls}>
            <option value="info">info</option><option value="warning">warning</option><option value="critical">critical</option>
          </select>
          <Input aria-label={t("auto.notifyTitle")} value={action.title ?? ""} onChange={(e) => onChange({ title: e.target.value })} className="min-w-40 flex-1" />
        </>
      ) : null}
      {action.type === "delay" ? (
        <span className="flex items-center gap-1 text-sm text-ink-200">
          <Input type="number" aria-label={t("auto.seconds")} className="w-24" min={1} max={3600} value={action.seconds ?? 60} onChange={(e) => onChange({ seconds: Number(e.target.value) })} /> s
        </span>
      ) : null}
      <Button variant="ghost" size="icon" onClick={onRemove} aria-label={t("common.remove")}><Trash2 className="h-3.5 w-3.5" aria-hidden /></Button>
    </div>
  );
}

function SceneCreator({ devices, onCreated, onError }: { devices: HubDevice[]; onCreated: () => Promise<void>; onError: (m: string) => void }) {
  const { t } = useT();
  const [name, setName] = useState("");
  const [deviceId, setDeviceId] = useState("");
  const [command, setCommand] = useState<string>("turn_on");
  const device = devices.find((d) => d.id === (deviceId || devices[0]?.id));
  return (
    <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => {
      e.preventDefault();
      if (!device) return;
      void hubClient().createScene(name.trim() || t("auto.untitled"), [{ type: "command", deviceId: device.id, command, params: {} }])
        .then(async () => { setName(""); await onCreated(); })
        .catch((err) => onError(describeError(err).message));
    }}>
      <div>
        <Label htmlFor="scene-name">{t("auto.sceneName")}</Label>
        <Input id="scene-name" value={name} onChange={(e) => setName(e.target.value)} placeholder={t("auto.scenePlaceholder")} />
      </div>
      <select aria-label={t("auto.device")} value={device?.id ?? ""} onChange={(e) => { setDeviceId(e.target.value); setCommand(devices.find((d) => d.id === e.target.value)?.commands[0] ?? "turn_on"); }} className="rounded-lg border border-ink-600 bg-ink-900 px-2 py-1.5 text-sm text-ink-100">
        {devices.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
      </select>
      <select aria-label={t("auto.command")} value={command} onChange={(e) => setCommand(e.target.value)} className="rounded-lg border border-ink-600 bg-ink-900 px-2 py-1.5 text-sm text-ink-100">
        {(device?.commands ?? []).map((c) => <option key={c} value={c}>{c}</option>)}
      </select>
      <Button variant="outline" size="sm" type="submit"><Plus className="h-3.5 w-3.5" aria-hidden /> {t("auto.addScene")}</Button>
    </form>
  );
}

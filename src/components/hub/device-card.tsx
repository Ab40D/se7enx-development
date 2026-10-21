"use client";

import { ClipboardCheck, Lightbulb, ShieldAlert, Trash2 } from "lucide-react";
import { useState } from "react";
import { CommissioningDialog, VerificationBadge } from "@/components/hub/commissioning";
import { Button } from "@/components/ui/button";
import { EntityControls } from "./entity-controls";
import { LightPanel } from "./light-panel";
import { Badge, Callout, Checkbox } from "@/components/ui/primitives";
import type { HubDevice } from "@/lib/hub/contract";
import { errorCategory } from "@/lib/experience/errors";
import { describeReported, describeRequested, relativeTime } from "@/lib/hub/format";
import { useCommissioning } from "@/lib/hub/commissioning-store";
import { useHub } from "@/lib/hub/hub-store";
import { hasColourControls, lightFeatures, reportedLook } from "@/lib/hub/light-model";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";

const CONNECTION_TONE = { online: "ok", offline: "danger", unauthorized: "danger", unavailable: "warn", error: "danger", unknown: "neutral" } as const;

/** `rich`: the device details dialog — lights get the full colour panel (wheel, CT, effects, presets). */
export function DeviceCard({ device, now, rich = false }: { device: HubDevice; now: number; rich?: boolean }) {
  const { t, locale } = useT();
  const command = useHub((s) => s.command);
  const patch = useHub((s) => s.patch);
  const remove = useHub((s) => s.remove);
  const busy = useHub((s) => !!s.busy[device.id]);
  const result = useHub((s) => s.results[device.id]);
  const safety = useHub((s) => s.safety);
  const [confirming, setConfirming] = useState(false);
  const [ack, setAck] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [commissioning, setCommissioning] = useState(false);
  const level = useCommissioning((s) => s.levels[device.id]?.level);

  const rep = device.state.reported;
  const reported = describeReported(device.type, rep, locale, typeof device.meta.unit === "string" ? device.meta.unit : null);
  const requested = describeRequested(device.state.requested, locale);
  const real = !device.simulated;
  const controlsDisabled = busy || !device.controlAllowed;
  const readOnly = device.commands.length === 0;
  const features = lightFeatures(device);
  const richLight = rich && device.type === "light" && hasColourControls(features);
  // colour look only from reliable reported state (online, nothing pending); simulated is always reliable
  const reliable = device.simulated || (device.connection.status === "online" && !device.state.pending);
  const look = reliable && typeof rep.on === "boolean" ? reportedLook(rep) : null;

  async function guarded(fn: () => Promise<void>) {
    setActionError(null);
    try {
      await fn();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : t("hub.card.actionFailed"));
    }
  }

  return (
    <article className="rounded-2xl border border-ink-600/70 bg-ink-850/70 p-4" aria-labelledby={`dev-${device.id}-name`} data-testid={`device-${device.id}`}>
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 id={`dev-${device.id}-name`} className="truncate text-sm font-semibold text-ink-50" dir="auto">
            {device.name}
          </h3>
          <p className="truncate text-xs text-ink-400">
            {device.model ?? t(`hub.type.${device.type}`)}
            {device.metadata.room ? ` · ${device.metadata.room}` : ""}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge tone={device.simulated ? "sim" : "accent"}>{t(`hub.integration.${device.integration}`)}</Badge>
          <Badge tone={CONNECTION_TONE[device.connection.status]} dot>
            {t(`hub.connection.${device.connection.status}`)}
          </Badge>
          <VerificationBadge level={level} />
        </div>
      </header>

      <div className="mt-3 space-y-1 text-sm" aria-live="polite">
        <p className="text-ink-100">
          <span className="text-ink-400">{t("hub.card.reported")} </span>
          {reported.length ? reported.join(" · ") : <span className="text-ink-300">{t("hub.card.noState")}</span>}
        </p>
        <p className="text-xs text-ink-400">
          {device.state.reportedAt ? `${relativeTime(device.state.reportedAt, now, locale)} · ${device.state.source ?? t("hub.card.sourceDevice")}` : t("hub.card.waiting")}
        </p>
        {device.state.pending && requested ? (
          <p className="text-xs text-warn" data-testid={`device-${device.id}-pending`}>
            {t("hub.card.requested", { value: requested, time: relativeTime(device.state.requestedAt, now, locale) })}
          </p>
        ) : null}
        {device.connection.lastError && device.connection.status !== "online" ? <p className="text-xs text-danger">{device.connection.lastError.message}</p> : null}
      </div>

      {readOnly ? (
        <p className="mt-3 text-xs text-ink-400">{t(device.type === "sensor" ? "hub.card.readOnly" : "hub.card.readOnlyEntity")}</p>
      ) : real && !device.controlEnabled ? (
        <div className="mt-3 space-y-2">
          {!confirming ? (
            <Button variant="outline" size="sm" onClick={() => setConfirming(true)}>
              <ShieldAlert className="h-3.5 w-3.5" aria-hidden />
              {t("hub.card.enable")}
            </Button>
          ) : (
            <Callout tone="danger" title={t("hub.card.realTitle")}>
              <p className="mb-2 text-xs">{t("hub.card.realBody")}</p>
              <Checkbox id={`ack-${device.id}`} checked={ack} onCheckedChange={setAck}>
                {t("hub.card.realAck")}
              </Checkbox>
              <div className="mt-2 flex gap-2">
                <Button variant="danger" size="sm" disabled={!ack} onClick={() => guarded(() => patch(device.id, { controlEnabled: true, acknowledgeRealControl: true }))}>
                  {t("hub.card.enableConfirm")}
                </Button>
                <Button variant="ghost" size="sm" onClick={() => setConfirming(false)}>
                  {t("hub.card.cancel")}
                </Button>
              </div>
            </Callout>
          )}
          <p className="text-xs text-ink-400">{t("hub.card.statusOnly")}</p>
        </div>
      ) : (
        <div className="mt-3 space-y-3">
          {safety.active && real ? <p className="text-xs text-danger">{t("hub.card.hubStopped")}</p> : null}
          <EntityControls
            idBase={device.id}
            name={device.name}
            commands={device.commands}
            constraints={device.constraints}
            reported={rep}
            sensitive={device.sensitiveCommands}
            unit={typeof device.meta.unit === "string" ? device.meta.unit : null}
            disabled={controlsDisabled}
            onCommand={(c, params, opts) => void command(device.id, c, params, "manual", opts)}
            hideColour={richLight}
          />
          {richLight ? (
            <div className="rounded-2xl border border-ink-700 bg-ink-900/40 p-4">
              <LightPanel
                idBase={`dlg-${device.id}`}
                features={features}
                look={look}
                disabled={controlsDisabled}
                showBrightness={false}
                showPower={false}
                onCommand={(c, params) => void command(device.id, c, params, "manual")}
              />
            </div>
          ) : null}
        </div>
      )}

      {result ? (
        <div className={cn("mt-3 text-xs", result.ok ? (result.outcome === "accepted" ? "text-warn" : "text-ok") : "text-danger")} role="status">
          {result.ok ? (
            <p>{result.outcome ? t(`hub.outcome.${result.outcome}`) : result.text}</p>
          ) : (
            <>
              <p>{t(`errors.${errorCategory(result.code, result.status)}.message`)}</p>
              <p className="text-ink-300">{t(`errors.${errorCategory(result.code, result.status)}.hint`)}</p>
            </>
          )}
          {!result.ok || locale === "en" ? (
            <details className="mt-1 text-ink-400">
              <summary className="cursor-pointer select-none">{t("common.details")}</summary>
              <p className="mt-1 break-words font-mono text-[11px]" dir="ltr">
                {result.code ? `${result.code}: ` : ""}
                {result.text}
                {result.hint ? ` — ${result.hint}` : ""}
              </p>
            </details>
          ) : null}
        </div>
      ) : null}
      {actionError ? <p className="mt-2 text-xs text-danger">{actionError}</p> : null}

      <footer className="mt-3 flex flex-wrap items-center gap-2 border-t border-ink-700/70 pt-3">
        <Button variant="ghost" size="sm" onClick={() => setCommissioning(true)} data-testid={`commission-${device.id}`}>
          <ClipboardCheck className="h-3.5 w-3.5" aria-hidden /> {t("commission.open")}
        </Button>
        {real && device.controlEnabled ? (
          <Button variant="ghost" size="sm" onClick={() => guarded(() => patch(device.id, { controlEnabled: false }))}>
            <Lightbulb className="h-3.5 w-3.5" aria-hidden /> {t("hub.card.disable")}
          </Button>
        ) : null}
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            if (window.confirm(t("hub.card.removeConfirm", { name: device.name }))) void guarded(() => remove(device.id));
          }}
        >
          <Trash2 className="h-3.5 w-3.5" aria-hidden /> {t("hub.card.remove")}
        </Button>
        {device.credentialsStored ? <span className="text-[11px] text-ink-400">{t("hub.card.credentials")}</span> : null}
      </footer>
      {commissioning ? <CommissioningDialog device={device} open={commissioning} onOpenChange={setCommissioning} /> : null}
    </article>
  );
}

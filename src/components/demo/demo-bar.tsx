"use client";

/** Public demo only: says what is simulated, offers scenarios, shows alerts, resets the data. */
import { Bell, FlameKindling, Footprints, RotateCcw, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import type { DemoNotice } from "@/lib/demo/demo-hub";
import { demoHub } from "@/lib/demo/install";
import { useExperience } from "@/lib/experience/store";
import { useHub } from "@/lib/hub/hub-store";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";

const LEVEL: Record<DemoNotice["level"], string> = {
  info: "border-ink-700 text-ink-100",
  warning: "border-warn/50 text-warn",
  critical: "border-danger/60 text-danger",
};

function useNotices(): { notices: DemoNotice[]; smoke: boolean } {
  const [value, setValue] = useState<{ notices: DemoNotice[]; smoke: boolean }>({ notices: [], smoke: false });
  useEffect(() => {
    const hub = demoHub();
    const sync = () => setValue({ notices: hub.notices, smoke: hub.smokeActive() });
    sync();
    return hub.onNotices(sync);
  }, []);
  return value;
}

export function DemoBar() {
  const { t, clock } = useT();
  const { notices, smoke } = useNotices();
  const [open, setOpen] = useState(false);
  const ready = useHub((s) => s.status === "ready");
  const target = useExperience((s) => s.target);
  const unread = notices.filter((n) => !n.read).length;
  const critical = smoke ? notices.find((n) => n.kind === "smoke") : undefined;
  const text = (n: DemoNotice) => t(`demo.notice.${n.kind}`, { name: n.subject ?? "" });

  // Point the Smart Light Experience (3D lamp, voice, gestures) at a demo light on first visit.
  useEffect(() => {
    if (ready && target === "none") useExperience.getState().selectDevice("demo-living-light");
  }, [ready, target]);

  return (
    <section aria-label={t("demo.label")} className="border-b border-sim/30 bg-sim/10" data-testid="demo-bar">
      <div className="mx-auto flex max-w-[1440px] flex-wrap items-center gap-2 px-3 py-2 text-xs text-ink-100 sm:px-5">
        <p className="me-auto min-w-0">
          <strong className="font-semibold uppercase tracking-wider text-sim">{t("demo.badge")}</strong> {t("demo.banner")}
        </p>
        <Button variant="ghost" size="sm" onClick={() => demoHub().simulateMotion()} data-testid="demo-motion">
          <Footprints className="h-3.5 w-3.5" aria-hidden />
          {t("demo.motion")}
        </Button>
        <Button variant={smoke ? "danger" : "ghost"} size="sm" onClick={() => demoHub().simulateSmoke(!smoke)} data-testid="demo-smoke">
          <FlameKindling className="h-3.5 w-3.5" aria-hidden />
          {t(smoke ? "demo.clearSmoke" : "demo.smoke")}
        </Button>
        <Button
          variant="outline"
          size="sm"
          aria-expanded={open}
          aria-controls="demo-notices"
          onClick={() => {
            if (open) demoHub().markNoticesRead();
            setOpen((v) => !v);
          }}
          data-testid="demo-alerts"
        >
          <Bell className="h-3.5 w-3.5" aria-hidden />
          {t("demo.notifications")}
          {unread ? <span className="rounded-full bg-danger px-1.5 font-mono text-[10px] text-ink-950">{unread}</span> : null}
        </Button>
        <Button variant="ghost" size="sm" onClick={() => demoHub().reset()} data-testid="demo-reset">
          <RotateCcw className="h-3.5 w-3.5" aria-hidden />
          {t("demo.reset")}
        </Button>
      </div>
      {critical ? (
        <p role="alert" className="border-t border-danger/50 bg-danger/15 px-4 py-1.5 text-center text-xs font-semibold text-danger" data-testid="demo-alarm-banner">
          {text(critical)}
        </p>
      ) : null}
      {open ? (
        <div id="demo-notices" className="mx-auto max-w-[1440px] px-3 pb-3 sm:px-5">
          <div className="max-h-60 space-y-1.5 overflow-y-auto rounded-xl border border-ink-700 bg-ink-950/90 p-2">
            <div className="flex justify-end">
              <Button
                variant="ghost"
                size="icon"
                aria-label={t("common.close")}
                onClick={() => {
                  demoHub().markNoticesRead();
                  setOpen(false);
                }}
              >
                <X className="h-4 w-4" aria-hidden />
              </Button>
            </div>
            <ul className="space-y-1.5">
              {notices.map((n) => (
                <li key={n.id} className={cn("flex justify-between gap-3 rounded-lg border px-3 py-1.5 text-xs", LEVEL[n.level], n.read && "opacity-60")}>
                  <span>{text(n)}</span>
                  <time className="shrink-0 font-mono text-[10px] text-ink-400">{clock(n.at)}</time>
                </li>
              ))}
            </ul>
          </div>
        </div>
      ) : null}
    </section>
  );
}

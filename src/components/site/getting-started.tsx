"use client";

/**
 * Guided onboarding checklist for the public demo: five things to try, each jumping straight
 * to the right workspace. Progress is kept in this browser only. On a real Hub the same steps
 * apply after pairing (see docs/GETTING_STARTED.md for the full 10-step wizard).
 */
import { CheckCircle2, Circle, Compass } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/primitives";
import { useT } from "@/lib/i18n";
import { useUi, type PanelTab } from "@/lib/state/ui-store";
import { cn } from "@/lib/utils";

const KEY = "se7enx.getting-started.v1";
const STEPS: { id: string; tab: PanelTab }[] = [
  { id: "step1", tab: "home" },
  { id: "step2", tab: "home" },
  { id: "step3", tab: "automations" },
  { id: "step4", tab: "studio" },
  { id: "step5", tab: "studio" },
];

export function GettingStarted() {
  const { t } = useT();
  const setTab = useUi((s) => s.setTab);
  const [done, setDone] = useState<string[]>([]);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    const id = setTimeout(() => {
      try { setDone(JSON.parse(localStorage.getItem(KEY) ?? "[]") as string[]); } catch { setDone([]); }
      setHydrated(true);
    }, 0);
    return () => clearTimeout(id);
  }, []);
  useEffect(() => {
    if (!hydrated) return;
    try { localStorage.setItem(KEY, JSON.stringify(done)); } catch { /* private mode */ }
  }, [done, hydrated]);

  const toggle = (id: string) => setDone((d) => (d.includes(id) ? d.filter((x) => x !== id) : [...d, id]));

  return (
    <Card data-testid="getting-started">
      <CardHeader title={t("start.title")} subtitle={t("start.subtitle")} icon={<Compass className="h-4 w-4" />}
        actions={<span className="font-mono text-xs text-ink-300" dir="ltr">{done.length}/{STEPS.length}</span>} />
      <ol className="space-y-1.5 p-4 pt-0">
        {STEPS.map((step, i) => {
          const isDone = done.includes(step.id);
          return (
            <li key={step.id} className="flex items-center gap-2 rounded-xl border border-ink-700 bg-ink-900/50 px-3 py-2">
              <button type="button" onClick={() => toggle(step.id)} aria-pressed={isDone} aria-label={`${t("start.done")}: ${t(`start.${step.id}` as "start.step1")}`}
                className="shrink-0 text-ink-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60">
                {isDone ? <CheckCircle2 className="h-5 w-5 text-ok" aria-hidden /> : <Circle className="h-5 w-5" aria-hidden />}
              </button>
              <span className={cn("min-w-0 flex-1 text-sm", isDone ? "text-ink-400 line-through" : "text-ink-100")} dir="auto">
                {i + 1}. {t(`start.${step.id}` as "start.step1")}
              </span>
              <Button variant="ghost" size="sm" onClick={() => setTab(step.tab)}>{t("start.open")}</Button>
            </li>
          );
        })}
      </ol>
    </Card>
  );
}

"use client";

/** About SE7ENX: project identity and founder attribution, plus the project footer. */
import { Info, X } from "lucide-react";
import { Dialog } from "radix-ui";
import { LogoMark, Wordmark } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/i18n";
import { FOUNDER } from "@/lib/project";

export function AboutDialog() {
  const { t, dir } = useT();
  return (
    <Dialog.Root>
      <Dialog.Trigger asChild>
        <Button variant="ghost" size="sm" data-testid="about-open">
          <Info className="h-3.5 w-3.5" aria-hidden />
          {t("about.title")}
        </Button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-ink-950/70 backdrop-blur-sm" />
        <Dialog.Content dir={dir} className="fixed inset-x-3 top-[10vh] z-50 mx-auto max-h-[80vh] max-w-md space-y-3 overflow-y-auto rounded-2xl border border-ink-700 bg-ink-900 p-5 shadow-2xl focus:outline-none">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <LogoMark />
              <span dir="ltr">
                <Wordmark />
              </span>
            </div>
            <Dialog.Close asChild>
              <Button variant="ghost" size="icon" aria-label={t("common.close")}>
                <X className="h-4 w-4" aria-hidden />
              </Button>
            </Dialog.Close>
          </div>
          <Dialog.Title className="text-base font-semibold text-ink-50">{t("about.tagline")}</Dialog.Title>
          <Dialog.Description className="text-sm leading-relaxed text-ink-200">{t("about.body")}</Dialog.Description>
          <p className="text-sm text-ink-50" dir="ltr" data-testid="about-founder">
            <strong>SE7ENX — Founded and Created by {FOUNDER.name}</strong>
            <br />
            Founder &amp; Project Lead: {FOUNDER.name}
          </p>
          <a className="inline-block text-sm text-accent underline underline-offset-4" href={FOUNDER.url} target="_blank" rel="noopener noreferrer" dir="ltr">
            {FOUNDER.url.replace("https://", "")}
          </a>
          <p className="text-[11px] text-ink-400">{t("about.status")}</p>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

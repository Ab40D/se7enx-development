"use client";

import { Languages } from "lucide-react";
import { LOCALE_META, LOCALES, isLocale, useI18n, useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/** Manual language selection (native select: accessible on every device and screen reader). */
export function LanguageSwitcher({ className }: { className?: string }) {
  const { t, locale } = useT();
  const setLocale = useI18n((s) => s.setLocale);
  return (
    <label className={cn("relative inline-flex items-center", className)}>
      <span className="sr-only">{t("common.language")}</span>
      <Languages className="pointer-events-none absolute start-2 h-3.5 w-3.5 text-ink-300" aria-hidden />
      <select
        data-testid="language-switcher"
        value={locale}
        onChange={(e) => {
          if (isLocale(e.target.value)) setLocale(e.target.value);
        }}
        // icon-only on narrow screens (the label stays available to assistive technology)
        className="h-8 w-8 appearance-none rounded-lg border border-ink-600 bg-ink-900/80 ps-7 text-xs text-transparent hover:border-accent/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent sm:w-auto sm:pe-2 sm:text-ink-100"
      >
        {LOCALES.map((l) => (
          <option key={l} value={l} lang={LOCALE_META[l].htmlLang} dir={LOCALE_META[l].dir} className="bg-ink-900 text-ink-100">
            {LOCALE_META[l].native}
          </option>
        ))}
      </select>
    </label>
  );
}

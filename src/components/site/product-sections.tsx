"use client";

/**
 * The official SE7ENX website sections, rendered with the public demo: cinematic hero,
 * what the product is, the Download Center (verified builds only — no fake buttons),
 * the founder, research collaboration and the community path. Only capabilities that
 * exist in this build are presented as available; everything else is labelled honestly.
 */
import { BookOpen, Boxes, Building2, Cpu, Download, ExternalLink, GraduationCap, HeartHandshake, MonitorSmartphone, Workflow, Wrench } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardHeader } from "@/components/ui/primitives";
import { LogoMark, Wordmark } from "@/components/brand/logo";
import { asset } from "@/lib/demo/config";
import { DOWNLOADS_URL, FOUNDER, FOUNDER_LINKS, REPO_URL } from "@/lib/project";
import { useT } from "@/lib/i18n";

const DOCS_URL = "https://github.com/Ab40D/se7enx-development/tree/main/docs";
const PRESS_KIT_URL = "https://github.com/Ab40D/se7enx-development/blob/main/docs/PRESS_KIT.md";
const GOOD_FIRST_ISSUES_URL = "https://github.com/Ab40D/se7enx-development/blob/main/docs/GOOD_FIRST_ISSUES.md";
const CONTRIBUTING_URL = "https://github.com/Ab40D/se7enx-development/blob/main/CONTRIBUTING.md";
const INSTALL_URL = "https://github.com/Ab40D/se7enx-development/blob/main/docs/INSTALLATION.md";

function SectionCard({ icon, title, body, badge, testId }: { icon: React.ReactNode; title: string; body: string; badge?: string; testId: string }) {
  return (
    <Card data-testid={testId}>
      <CardHeader title={title} icon={icon} actions={badge ? <Badge tone="neutral">{badge}</Badge> : null} />
      <p className="p-4 pt-0 text-sm leading-relaxed text-ink-200" dir="auto">{body}</p>
    </Card>
  );
}

export function ProductSections() {
  const { t } = useT();
  const open = (url: string) => window.open(url, "_blank", "noopener,noreferrer");
  const scrollToTwin = () => document.querySelector('[data-testid="building-twin"]')?.scrollIntoView({ behavior: "smooth", block: "start" });

  const downloads: Array<{ name: string; file?: string; note: string; status: string; tone: "ok" | "accent" | "neutral" | "warn"; badge: string; testId: string }> = [
    { name: t("web.dl.windowsHub"), file: "SE7ENX-Windows-Hub-x64-Setup.exe", note: t("web.dl.windowsHubNote"), status: t("web.dl.windowsHubStatus"), tone: "accent", badge: t("web.dl.badgeCi"), testId: "dl-windows-hub" },
    { name: t("web.dl.linux"), note: t("web.dl.linuxNote"), status: t("web.dl.linuxStatus"), tone: "ok", badge: t("web.dl.badgeSource"), testId: "dl-linux" },
    { name: t("web.dl.proxmox"), note: t("web.dl.proxmoxNote"), status: t("web.dl.proxmoxStatus"), tone: "ok", badge: t("web.dl.badgeSource"), testId: "dl-proxmox" },
    { name: t("web.dl.ios"), note: t("web.dl.iosNote"), status: t("web.dl.iosStatus"), tone: "ok", badge: t("web.dl.badgeNow"), testId: "dl-ios" },
    { name: t("web.dl.android"), file: "SE7ENX-Android.apk", note: t("web.dl.androidNote"), status: t("web.dl.androidStatus"), tone: "warn", badge: t("web.dl.badgePlanned"), testId: "dl-android" },
    { name: t("web.dl.windowsApp"), file: "SE7ENX-Windows-Application-x64-Setup.exe", note: t("web.dl.windowsAppNote"), status: t("web.dl.windowsAppStatus"), tone: "warn", badge: t("web.dl.badgePlanned"), testId: "dl-windows-app" },
  ];

  return (
    <div className="space-y-4" data-testid="product-sections">
      {/* Cinematic hero — original SE7ENX architectural visual; the one-time cinematic
          introduction remains a separate first-visit experience. */}
      <Card className="overflow-hidden" data-testid="site-hero">
        <div className="relative">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={asset("/images/hero-building.jpg")} alt="SE7ENX intelligent building at dusk, golden light tracing its floors" className="h-64 w-full object-cover sm:h-80" />
          <div className="absolute inset-0 bg-gradient-to-t from-ink-950 via-ink-950/55 to-transparent" aria-hidden />
          <div className="absolute inset-x-0 bottom-0 p-5 sm:p-6">
            <p dir="ltr"><Wordmark className="text-2xl" /></p>
            <h2 className="mt-2 max-w-2xl text-balance text-2xl font-semibold leading-tight text-white sm:text-3xl" dir="auto">{t("web.slogan")}</h2>
            <p className="mt-1 text-sm font-medium text-amber-200/90" dir="auto">{t("site.tagline")}</p>
          </div>
        </div>
        <div className="p-5 sm:p-6">
          <p className="max-w-3xl text-sm leading-relaxed text-ink-200" dir="auto">{t("site.heroBody")}</p>
          <p className="mt-2 max-w-3xl text-xs leading-relaxed text-ink-400" dir="auto">{t("web.heroHint")}</p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button variant="primary" size="sm" onClick={scrollToTwin}>{t("web.ctaExplore")}</Button>
            <Button variant="outline" size="sm" onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}>{t("web.ctaDemo")}</Button>
            <Button variant="outline" size="sm" onClick={() => open(DOWNLOADS_URL)}><Download className="h-4 w-4" aria-hidden /> {t("web.ctaDownload")}</Button>
            <Button variant="outline" size="sm" onClick={() => open(REPO_URL)}><HeartHandshake className="h-4 w-4" aria-hidden /> {t("web.ctaJoin")}</Button>
          </div>
        </div>
      </Card>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        <SectionCard testId="site-hub" icon={<Cpu className="h-4 w-4" />} title={t("site.hubTitle")} body={t("site.hubBody")} badge={t("site.badgeAvailable")} />
        <SectionCard testId="site-studio" icon={<Wrench className="h-4 w-4" />} title={t("site.studioTitle")} body={t("site.studioBody")} badge={t("site.badgePreview")} />
        <SectionCard testId="site-automation" icon={<Workflow className="h-4 w-4" />} title={t("site.automationTitle")} body={t("site.automationBody")} badge={t("site.badgeAvailable")} />
        <SectionCard testId="site-twin" icon={<Building2 className="h-4 w-4" />} title={t("site.twinTitle")} body={t("site.twinBody")} badge={t("site.badgeAvailable")} />
        <SectionCard testId="site-apps" icon={<MonitorSmartphone className="h-4 w-4" />} title={t("site.appsTitle")} body={t("site.appsBody")} badge={t("site.badgePreview")} />
        <SectionCard testId="site-integrations" icon={<Boxes className="h-4 w-4" />} title={t("site.integrationsTitle")} body={t("site.integrationsBody")} badge={t("site.badgeHonest")} />
      </div>

      {/* Download Center — statuses are facts about this build, not promises. */}
      <Card data-testid="site-downloads">
        <CardHeader title={t("web.dl.title")} subtitle={t("web.dl.subtitle")} icon={<Download className="h-4 w-4" />} />
        <div>
          {downloads.map((d) => (
            <div key={d.testId} className="flex flex-col gap-1 border-t border-ink-700/60 px-4 py-3 first:border-t-0 sm:flex-row sm:items-start sm:justify-between" data-testid={d.testId}>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-ink-50">{d.name}{d.file ? <span className="ml-2 font-mono text-[11px] font-normal text-ink-400" dir="ltr">{d.file}</span> : null}</p>
                <p className="mt-0.5 text-xs leading-relaxed text-ink-300" dir="auto">{d.note}</p>
                <p className="mt-1 text-xs leading-relaxed text-ink-400" dir="auto">{d.status}</p>
              </div>
              <Badge tone={d.tone} className="mt-1 shrink-0 sm:mt-0">{d.badge}</Badge>
            </div>
          ))}
        </div>
        <div className="flex flex-wrap gap-2 p-4 pt-1">
          <Button variant="primary" size="sm" onClick={() => open(DOWNLOADS_URL)}>
            <ExternalLink className="h-4 w-4" aria-hidden /> {t("web.dl.openDownloads")}
          </Button>
          <Button variant="outline" size="sm" onClick={() => open(INSTALL_URL)}>
            <BookOpen className="h-4 w-4" aria-hidden /> {t("web.dl.installDocs")}
          </Button>
          <Button variant="outline" size="sm" onClick={() => open(DOCS_URL)}>
            <BookOpen className="h-4 w-4" aria-hidden /> {t("site.docsCta")}
          </Button>
        </div>
        <p className="px-4 pb-4 text-[11px] leading-relaxed text-ink-400" dir="auto">{t("site.downloadNote")}</p>
      </Card>

      {/* Founder — verified links provided by Abdelkhalek Mammeri. */}
      <Card data-testid="site-founder">
        <CardHeader title={t("web.founder.title")} icon={<LogoMark className="h-5 w-5" />} />
        <div className="px-4 pb-4">
          <p className="text-base font-semibold text-ink-50">{FOUNDER.name}</p>
          <p className="text-xs font-medium text-amber-200/90" dir="auto">{t("web.founder.role")}</p>
          <p className="mt-2 max-w-3xl text-sm leading-relaxed text-ink-200" dir="auto">{t("web.founder.body")}</p>
          <p className="mt-2 max-w-3xl text-sm leading-relaxed text-ink-300" dir="auto">{t("web.founder.vision")}</p>
          <p className="mt-2 text-xs text-ink-400"><span dir="ltr">{t("site.founderLine", { name: FOUNDER.name })}</span></p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={() => open(FOUNDER_LINKS.github)}><ExternalLink className="h-4 w-4" aria-hidden /> {t("web.founder.github")}</Button>
            <Button variant="outline" size="sm" onClick={() => open(FOUNDER_LINKS.linkedin)}><ExternalLink className="h-4 w-4" aria-hidden /> {t("web.founder.linkedin")}</Button>
            <Button variant="outline" size="sm" onClick={() => open(FOUNDER_LINKS.portfolio)}><ExternalLink className="h-4 w-4" aria-hidden /> {t("web.founder.portfolio")}</Button>
            <Button variant="outline" size="sm" onClick={() => open(PRESS_KIT_URL)}><BookOpen className="h-4 w-4" aria-hidden /> {t("web.founder.pressKit")}</Button>
          </div>
        </div>
      </Card>

      <div className="grid gap-4 md:grid-cols-2">
        <Card data-testid="site-collab">
          <CardHeader title={t("web.collab.title")} icon={<GraduationCap className="h-4 w-4" />} />
          <p className="px-4 text-sm leading-relaxed text-ink-200" dir="auto">{t("web.collab.body")}</p>
          <div className="flex flex-wrap gap-2 p-4">
            <Button variant="outline" size="sm" onClick={() => open(REPO_URL)}><ExternalLink className="h-4 w-4" aria-hidden /> {t("web.collab.cta")}</Button>
            <Button variant="outline" size="sm" onClick={() => open(FOUNDER_LINKS.linkedin)}><ExternalLink className="h-4 w-4" aria-hidden /> {t("web.collab.cta2")}</Button>
          </div>
        </Card>

        <Card data-testid="site-community">
          <CardHeader title={t("web.contrib.title")} subtitle={t("site.communityBody")} icon={<HeartHandshake className="h-4 w-4" />} />
          <p className="px-4 text-sm leading-relaxed text-ink-200" dir="auto">{t("web.contrib.body")}</p>
          <p className="px-4 pt-2 text-xs leading-relaxed text-ink-400" dir="auto">{t("site.communityNote")}</p>
          <div className="flex flex-wrap gap-2 p-4">
            <Button variant="outline" size="sm" onClick={() => open(GOOD_FIRST_ISSUES_URL)}><ExternalLink className="h-4 w-4" aria-hidden /> {t("web.contrib.cta")}</Button>
            <Button variant="outline" size="sm" onClick={() => open(CONTRIBUTING_URL)}><BookOpen className="h-4 w-4" aria-hidden /> {t("web.contrib.cta2")}</Button>
          </div>
        </Card>
      </div>
    </div>
  );
}

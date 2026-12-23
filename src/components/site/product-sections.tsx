"use client";

/**
 * Official product sections for the public demo site: what SE7ENX is, what is implemented
 * today (and what is not), downloads and founder attribution. Rendered below the live demo
 * building so visitors can try everything first and read afterwards. Only capabilities that
 * exist in this build are presented as available; planned items are labelled as such.
 */
import { BookOpen, Boxes, Building2, Cpu, Download, ExternalLink, HeartHandshake, MonitorSmartphone, Workflow, Wrench } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardHeader } from "@/components/ui/primitives";
import { LogoMark, Wordmark } from "@/components/brand/logo";
import { DOWNLOADS_URL, FOUNDER } from "@/lib/project";
import { useT } from "@/lib/i18n";

const DOCS_URL = "https://github.com/Ab40D/se7enx-development/tree/main/docs";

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
  return (
    <div className="space-y-4" data-testid="product-sections">
      <Card className="overflow-hidden">
        <div className="flex flex-col items-start gap-4 p-5 sm:flex-row sm:items-center">
          <LogoMark className="h-14 w-14 shrink-0" />
          <div className="min-w-0">
            <p dir="ltr"><Wordmark className="text-xl" /></p>
            <h2 className="mt-1 text-balance text-lg font-semibold text-ink-50">{t("site.tagline")}</h2>
            <p className="mt-1 text-sm text-ink-300" dir="auto">{t("site.heroBody")}</p>
            <p className="mt-2 text-xs text-ink-400">
              <span dir="ltr">{t("site.founderLine", { name: FOUNDER.name })}</span>
            </p>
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

      <Card data-testid="site-downloads">
        <CardHeader title={t("site.downloadTitle")} subtitle={t("site.downloadBody")} icon={<Download className="h-4 w-4" />} />
        <div className="flex flex-wrap gap-2 p-4 pt-0">
          <Button variant="primary" size="sm" onClick={() => window.open(DOWNLOADS_URL, "_blank", "noopener,noreferrer")}>
            <ExternalLink className="h-4 w-4" aria-hidden /> {t("site.downloadCta")}
          </Button>
          <Button variant="outline" size="sm" onClick={() => window.open(DOCS_URL, "_blank", "noopener,noreferrer")}>
            <BookOpen className="h-4 w-4" aria-hidden /> {t("site.docsCta")}
          </Button>
        </div>
        <p className="px-4 pb-4 text-[11px] leading-relaxed text-ink-400">{t("site.downloadNote")}</p>
      </Card>

      <Card data-testid="site-community">
        <CardHeader title={t("site.communityTitle")} subtitle={t("site.communityBody")} icon={<HeartHandshake className="h-4 w-4" />} />
        <p className="p-4 pt-0 text-xs leading-relaxed text-ink-400">{t("site.communityNote")}</p>
      </Card>
    </div>
  );
}

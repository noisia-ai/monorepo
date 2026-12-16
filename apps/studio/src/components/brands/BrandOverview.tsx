import { getLocale, getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { formatAdminNumber } from "@/components/admin/AdminWorkspacePrimitives";
import { UiChipRow, UiTag, type UiTone } from "@/components/ui/UiTag";
import { UiSection, UiSheet } from "@/components/ui/UiSheet";
import { UiLinkButton } from "@/components/ui/UiButton";
import { UiMetric, UiMetrics } from "@/components/ui/UiMetric";
import { UiPage } from "@/components/ui/primitives/surfaces";
import {
  adminCorpusDateRange,
  adminCorpusState,
  adminCorpusTone,
} from "@/lib/data/admin-corpus-presentation";
import { appBrandPath, type AppBrandSectionKey } from "@/lib/navigation/app-navigation";

import { loadOverviewAnalysis } from "@/lib/data-os/signal-workspace-analysis";
import { adminCorpusAnalysisStep } from "@/lib/data/admin-corpus-presentation";
import { requireStudioUser } from "@/lib/auth/guards";
import { getAdminBrandWorkspace } from "@/lib/data/admin-workspace";

export async function BrandOverview({ id, slug }: { id: string; slug: string }) {
  const [t, locale, session] = await Promise.all([
    getTranslations("AdminWorkspace"),
    getLocale(),
    requireStudioUser(appBrandPath(slug)),
  ]);
  const workspace = await getAdminBrandWorkspace(session.appUser, id);
  if (!workspace) notFound();
  const { summary } = workspace;
  const analysis = summary.workspaceId
    ? await loadOverviewAnalysis({
        workspaceId: summary.workspaceId,
        actorUserId: session.appUser.id,
        received: Boolean(summary.corpus?.accepted_files),
      }).catch(() => null)
    : null;
  const path = (key: AppBrandSectionKey) => appBrandPath(slug, key);
  const { corpus } = summary;
  const c = await getTranslations("AdminWorkspace.corpusSummary");
  const step = adminCorpusAnalysisStep(corpus, analysis);
  const needsData = [
    "awaiting_import",
    "receipt_attention",
    "needs_preparation",
    "missing_embeddings",
  ].includes(step);
  const receipt = (
    <UiTag tone={tone(adminCorpusTone(corpus))}>{c(`states.${adminCorpusState(corpus)}`)}</UiTag>
  );
  const metric = (label: string, headline: React.ReactNode, body: string, compact = false) => (
    <UiSheet as="div">
      <UiSection>
        <UiMetric
          label={label}
          help={{ title: label, body }}
          headline={headline}
          footer={body}
          compact={compact}
        />
      </UiSection>
    </UiSheet>
  );
  return (
    <UiPage
      title={summary.brandName}
      crumbs={summary.organizationName + " · " + summary.brandName}
      subtitle={
        <UiChipRow>
          {summary.industry ?? t("brand.noIndustry")}
          <UiTag tone={summary.workspaceStatus === "active" ? "positive" : "warning"}>
            {summary.workspaceStatus ? t(`states.${summary.workspaceStatus}`) : t("states.not_available")}
          </UiTag>
        </UiChipRow>
      }
      actions={
        <UiLinkButton variant="primary" href={path(needsData
          ? step === "awaiting_import" ? "imports" : "sources-mentions"
          : summary.workspaceSlug ? "knowledge" : "knowledge-setup")}>
          {needsData ? c("openData") : summary.workspaceSlug ? c("openSignal") : c("openTopics")}
        </UiLinkButton>
      }
    >
      <UiMetrics>
        {metric(
          c("received"),
          corpus?.received_unique_roots != null
            ? formatAdminNumber(corpus.received_unique_roots, locale)
            : "—",
          c(corpus?.measurement_state === "partial" ? "receivedPartialHint" : "receivedHint"),
        )}
        {metric(
          c("filesTitle"),
          corpus ? formatAdminNumber(corpus.accepted_files, locale) : "—",
          corpus ? c("rows", { count: corpus.records_read }) : c("states.unavailable"),
        )}
        {metric(
          c("dates"),
          adminCorpusDateRange(corpus, locale),
          c(`coverage.${corpus?.coverage.state ?? "unavailable"}`),
          true,
        )}
        {metric(c("reception"), receipt, c("receptionHint"), true)}
      </UiMetrics>
    </UiPage>
  );
}
function tone(state: string): UiTone {
  return state === "good"
    ? "positive"
    : state === "warning"
      ? "warning"
      : state === "danger"
        ? "barrier"
        : "neutral";
}

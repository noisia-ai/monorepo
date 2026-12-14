import { getLocale, getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { formatAdminDate, formatAdminNumber } from "@/components/admin/AdminWorkspacePrimitives";
import { UiChipRow, UiTag, type UiTone } from "@/components/ui/UiTag";
import { UiEmpty } from "@/components/ui/UiEmpty";
import { UiFormGrid, UiProperties, UiProperty, UiSection, UiSheet, UiStack } from "@/components/ui/UiSheet";
import { UiLinkButton } from "@/components/ui/UiButton";
import { UiMetric, UiMetrics } from "@/components/ui/UiMetric";
import { UiPage } from "@/components/ui/primitives/surfaces";
import { UiTable } from "@/components/ui/UiTable";
import { ADMIN_SOURCE_CAPTURE_SCOPES } from "@/lib/data/admin-source-capture-scopes";
import {
  adminCorpusDateRange,
  adminCorpusState,
  adminCorpusTone,
} from "@/lib/data/admin-corpus-presentation";
import { appBrandPath, type AppBrandSectionKey } from "@/lib/navigation/app-navigation";

import { loadWorkspaceAnalysisForActorV1 } from "@/lib/data-os/signal-workspace-analysis";
import { adminCorpusAnalysisStep, adminCorpusNeedsImport } from "@/lib/data/admin-corpus-presentation";
import type { WorkspaceAnalysisStatus } from "@/lib/data-os/signal-workspace-analysis-ui";
import { requireStudioUser } from "@/lib/auth/guards";
import { getAdminBrandWorkspace, type AdminBrandWorkspace } from "@/lib/data/admin-workspace";
import { getBrandDetailForUser } from "@/lib/data/brands";

export async function BrandOverview({ id, slug }: { id: string; slug: string }) {
  const [t, locale, session] = await Promise.all([
    getTranslations("AdminWorkspace"),
    getLocale(),
    requireStudioUser(`/studio/brands/${id}`),
  ]);
  const [workspace, brand] = await Promise.all([
    getAdminBrandWorkspace(session.appUser, id),
    getBrandDetailForUser(session.appUser, id),
  ]);
  if (!workspace || !brand) notFound();
  const { summary } = workspace;
  const currentReport = workspace.reports.find((report) => report.reportKey === "triggers-barriers") ?? null;
  const analysis = summary.workspaceId
    ? await loadWorkspaceAnalysisForActorV1({
        workspaceId: summary.workspaceId,
        actorUserId: session.appUser.id,
      }).catch(() => null)
    : null;
  const path = (key: AppBrandSectionKey) => appBrandPath(slug, key);
  const issues = workspaceIssues(workspace, analysis, path);
  const { corpus } = summary;
  const c = await getTranslations("AdminWorkspace.corpusSummary");
  const run = analysis?.active_run ?? analysis?.latest_run;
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
      crumbs={summary.organizationName + " · " + t("brand.eyebrow")}
      subtitle={
        <UiChipRow>
          {summary.industry ?? t("brand.noIndustry")}
          <UiTag tone={summary.workspaceStatus === "active" ? "positive" : "warning"}>
            {summary.workspaceStatus ? t(`states.${summary.workspaceStatus}`) : t("states.not_available")}
          </UiTag>
        </UiChipRow>
      }
      actions={
        <UiChipRow>
          {summary.workspaceSlug && (
            <UiLinkButton href={path("knowledge")}>{t("brand.actions.openSignal")}</UiLinkButton>
          )}
          <UiLinkButton href={path("sources") + "?action=add-source"}>
            {t("brand.actions.addData")}
          </UiLinkButton>
          <UiLinkButton variant="primary" href={path("knowledge-setup")}>
            {t("topics.title")}
          </UiLinkButton>
        </UiChipRow>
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
      <UiSheet>
        <UiSection
          title={t("monitoringJourney.title")}
          description={t("monitoringJourney.body")}
          actions={
            <UiChipRow>
              <UiLinkButton href={path("brand-context")}>
                1. {t("monitoringJourney.steps.brand-os")}
              </UiLinkButton>
              <UiLinkButton href={path("knowledge-setup")}>
                2. {t("monitoringJourney.steps.topics")}
              </UiLinkButton>
              <UiLinkButton href={path("sources")}>3. {t("monitoringJourney.steps.data")}</UiLinkButton>
            </UiChipRow>
          }
        />
      </UiSheet>
      <UiFormGrid>
        <UiSheet>
          <UiSection title={t("brand.health.title")} description={t("brand.health.subtitle")}>
            <UiProperties>
              <UiProperty label={c("received")} action={receipt}>
                {c("receivedHint")}
              </UiProperty>
              <UiProperty
                label={c("analysis")}
                action={
                  <UiLinkButton
                    href={needsData ? path("sources") + "#corpus-readiness" : path("knowledge-setup")}
                  >
                    {c(needsData ? "openData" : "openTopics")}
                  </UiLinkButton>
                }
              >
                {c(`steps.${step}`)}
                {run && run.expected_interpretation_units > 0 ? (
                  <>
                    {" "}
                    {c("interpreted", {
                      done: run.interpreted_units,
                      total: run.expected_interpretation_units,
                    })}
                  </>
                ) : null}
                {run && !run.is_current ? <> {c("previousRun")}</> : null}
              </UiProperty>
              <UiProperty
                label="Signal"
                action={
                  summary.workspaceSlug ? (
                    <UiLinkButton href={path("knowledge-topics")}>{c("openSignal")}</UiLinkButton>
                  ) : null
                }
              >
                {c("signalHint")}
              </UiProperty>
            </UiProperties>
          </UiSection>
        </UiSheet>
        <UiSheet>
          <UiSection title={t("brand.issues.title")} description={t("brand.issues.subtitle")}>
            {issues.length ? (
              <UiProperties>
                {issues.map((issue) => (
                  <UiProperty
                    key={issue.code}
                    label={t(`brand.issues.items.${issue.code}`)}
                    action={<UiLinkButton href={issue.href}>{t("brand.issues.open")}</UiLinkButton>}
                  >
                    {t(`brand.issues.hints.${issue.code}`, { count: issue.count })}
                  </UiProperty>
                ))}
              </UiProperties>
            ) : (
              <UiEmpty>
                <strong>{t("brand.issues.emptyTitle")}</strong> {t("brand.issues.emptyBody")}
              </UiEmpty>
            )}
          </UiSection>
        </UiSheet>
      </UiFormGrid>
      <UiSheet>
        <UiSection
          title={t("brand.sources.title")}
          description={t("brand.sources.subtitle")}
          actions={<UiLinkButton href={path("sources")}>{t("brand.sources.open")}</UiLinkButton>}
        >
          {!workspace.sources.length ? (
            <UiEmpty>
              <strong>{t("brand.sources.emptyTitle")}</strong> {t("brand.sources.emptyBody")}
            </UiEmpty>
          ) : (
            <UiTable
              label={t("brand.sources.title")}
              columns={[
                t("data.columns.source"),
                t("brand.sources.captureScopes.title"),
                t("data.columns.freshness"),
                t("data.columns.lastImport"),
              ].map((label) => ({ label }))}
              rows={workspace.sources.slice(0, 6).map((source) => {
                const scopes = source.importCaptureScopes;
                return {
                  key: source.id,
                  cells: [
                    <UiStack key="name" gap={2}>
                      <strong>{source.name}</strong>
                      {source.provider} · {source.connectionMethod}
                    </UiStack>,
                    !scopes
                      ? t("brand.sources.captureScopes.unavailable")
                      : !scopes.accepted_files
                        ? t("brand.sources.captureScopes.empty")
                        : ADMIN_SOURCE_CAPTURE_SCOPES.filter((scope) => scopes[scope] > 0)
                            .map((scope) =>
                              t("brand.sources.captureScopes.item", {
                                scope: t(`brand.sources.captureScopes.${scope}`),
                                count: scopes[scope],
                              }),
                            )
                            .join(" · "),
                    <UiTag key="state" tone={tone(freshnessTone(source.freshnessState))}>
                      {t(`states.${source.freshnessState}`)}
                    </UiTag>,
                    formatAdminDate(source.latestImport?.createdAt, locale),
                  ],
                };
              })}
            />
          )}
        </UiSection>
      </UiSheet>
      <UiSheet>
        <UiSection title={t("brand.resources.title")} description={t("brand.resources.subtitle")}>
          <UiProperties>
            <UiProperty
              label={t("brand.brandOs.title")}
              action={<UiLinkButton href={path("brand-context")}>{t("brand.brandOs.open")}</UiLinkButton>}
            >
              {t("brand.brandOs.summary", {
                aliases: brand.brandSeedHandles?.length ?? 0,
                competitors: brand.competitors.length,
                knowledge: brand.knowledgeSources.length,
              })}{" "}
              · {t("brand.brandOs.profilesCount", { count: workspace.profiles.length })}
            </UiProperty>
            <UiProperty
              label={t("brand.reports.title")}
              action={
                <UiLinkButton href={path("deliverables-manage")}>{t("brand.reports.open")}</UiLinkButton>
              }
            >
              {t("brand.reports.summary", {
                revision: currentReport?.currentRevision
                  ? `r${currentReport.currentRevision}`
                  : t("reports.states.not_available"),
                review: currentReport?.runsNeedingReview ?? 0,
                published: formatAdminDate(currentReport?.currentReleasePublishedAt, locale),
              })}{" "}
              <UiTag tone={tone(runTone(currentReport?.latestRunStatus))}>
                {currentReport?.latestRunStatus
                  ? t(`reports.states.${currentReport.latestRunStatus}`)
                  : t("reports.states.not_available")}
              </UiTag>
            </UiProperty>
          </UiProperties>
        </UiSection>
      </UiSheet>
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

function workspaceIssues(
  workspace: AdminBrandWorkspace,
  analysis: WorkspaceAnalysisStatus | null,
  path: (key: AppBrandSectionKey) => string,
) {
  const summary = workspace.summary;

  const issues: Array<{ code: string; count: number; href: string }> = [];
  if (!summary.workspaceId) issues.push({ code: "workspace", count: 1, href: path("brand-settings") });
  if (adminCorpusNeedsImport(summary.corpus))
    issues.push({ code: "sources", count: 0, href: path("sources") });
  if ((!summary.corpus || summary.corpus.measurement_state === "unavailable") && summary.workspaceId)
    issues.push({ code: "receipt_unavailable", count: 0, href: path("sources") + "#corpus-readiness" });
  if (summary.corpus?.state === "needs_attention")
    issues.push({ code: "receipt_attention", count: 0, href: path("sources") + "#corpus-readiness" });
  if ((summary.corpus?.received_unique_roots ?? 0) > 0) {
    const step = adminCorpusAnalysisStep(summary.corpus, analysis);
    const dataStep = ["needs_preparation", "missing_embeddings"].includes(step);
    issues.push({
      code:
        step === "authorization_expired"
          ? "analysis_permission"
          : step === "interrupted"
            ? "analysis_interrupted"
            : step === "running"
              ? "analysis_running"
              : ["complete", "no_groups"].includes(step)
                ? "topics"
                : "analysis",
      count: 0,
      href: dataStep ? path("sources") + "#corpus-readiness" : path("knowledge-setup"),
    });
  }
  if (summary.staleSources + summary.failedSources > 0)
    issues.push({
      code: "freshness",
      count: summary.staleSources + summary.failedSources,
      href: path("sources"),
    });
  if (summary.pendingImports > 0)
    issues.push({ code: "imports", count: summary.pendingImports, href: path("sources") });
  if (summary.reportsNeedingReview > 0)
    issues.push({ code: "review", count: summary.reportsNeedingReview, href: path("deliverables-manage") });
  return issues;
}

function freshnessTone(state: string) {
  if (state === "fresh") return "good" as const;
  if (state === "failed") return "danger" as const;
  if (state === "stale" || state === "partial") return "warning" as const;
  return "not_available" as const;
}

function runTone(state: string | null | undefined) {
  if (state === "approved_by_im" || state === "approved_by_kam" || state === "done") return "good" as const;
  if (state === "failed" || state === "aborted_preflight") return "danger" as const;
  if (state) return "warning" as const;
  return "not_available" as const;
}

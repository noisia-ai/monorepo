import { onlineStudyPath } from "@/lib/study-stories/navigation";
import {studyTitle} from "@/lib/data-os/signal-study-api";
import {availableStudies} from "@noisia/db/study-revisions";
import {canApproveAnalysis} from "@/lib/auth/roles";
import {UiTable} from "@/components/ui/UiTable";
import {UiChipRow, UiTag} from "@/components/ui/UiTag";
import {canOpenStudyReview} from "@/lib/data/admin-report-states";
import { requireBrandSection } from "@/lib/auth/app-guards";
import { UiPage } from "@/components/ui/primitives/surfaces";
import { UiSheet, UiSection, UiProperties, UiProperty, UiFormGrid } from "@/components/ui/UiSheet";
import { UiLinkButton } from "@/components/ui/UiButton";
import { UiMetrics, UiMetric } from "@/components/ui/UiMetric";
import { getLocale, getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";

import { formatAdminDate } from "@/components/admin/AdminWorkspacePrimitives";
import { StrategicReportLauncher } from "@/components/admin/StrategicReportLauncher";
import { StrategicAuthorityManager } from "@/components/admin/StrategicAuthorityManager";
import { StrategicReleaseManager } from "@/components/admin/StrategicReleaseManager";
import { requireStudioUser } from "@/lib/auth/guards";
import { getAdminBrandWorkspace } from "@/lib/data/admin-workspace";
import { loadSignalStrategicProductStatusV1 } from "@/lib/data-os/signal-strategic-product";
import { loadSignalStrategicReleasesV1 } from "@/lib/data-os/signal-strategic-releases";
import { resolveSignalWorkspaceForUser } from "@/lib/data-os/signal-workspace";
import { pool } from "@/lib/db";

export const dynamic = "force-dynamic";

export default async function BrandDeliverablesManagePage({ params,searchParams }: {
  params: Promise<{ slug: string }>; searchParams: Promise<{registry?:string}>;
}) {
  const { slug } = await params;
  const {brand,session:actor} = await requireBrandSection(slug, "deliverables-manage", searchParams);
  const {id}=brand;
  // Historic report operations remain addressable without blocking the editor on their preflight.
  if((await searchParams).registry!=="1"){
    if(!brand.workspace || actor.appUser.userType!=="noisia_internal")notFound();
    const base=`/brands/${encodeURIComponent(slug)}/studies`;
    const words=await getTranslations("StudyPages");
    const title=(await getTranslations("App.nav.brand"))("deliverables-manage");
    const studies=canApproveAnalysis(actor.appUser.primaryRole)?await availableStudies(pool,{
      actor:actor.appUser.id,brand:id,workspace:brand.workspace.id,organization:brand.organizationId,team:true
    }):[];
    return <UiPage title={title} actions={<UiChipRow>
      <UiLinkButton href={base}>{words("back")}</UiLinkButton>
      <UiLinkButton href={base+"/manage?registry=1"}>{words("registry")}</UiLinkButton>
    </UiChipRow>}>
      <UiSheet><UiSection title={(await getTranslations("StudyExample"))("online")}>
        {studies.length?<UiTable label={title}
          columns={[{label:words("study")},{label:words("status"),summary:true}]}
          rows={studies.map(study=>({
            key:study.id,href:onlineStudyPath(base, study),
            cells:[studyTitle(study.name),<UiTag key="status" tone={study.published?"positive":undefined}>
              {words(study.published?"published":"ready")}</UiTag>]
          }))}/>:<UiLinkButton href={base+"/runs"}>{words("runs")}</UiLinkButton>}
      </UiSection></UiSheet>
    </UiPage>;
  }
  const [t, locale, session] = await Promise.all([
    getTranslations("AdminWorkspace"),
    getLocale(),
    requireStudioUser(`/go/brand/${id}/reports`),
  ]);
  const workspace = await getAdminBrandWorkspace(session.appUser, id);
  if (!workspace) notFound();
  const { summary } = workspace;
  const report = workspace.reports.find((item) => item.reportKey === "triggers-barriers") ?? null;
  const resolvedWorkspace =
    summary.workspaceId && session.appUser.userType === "noisia_internal"
      ? await resolveSignalWorkspaceForUser(session.appUser, { workspaceId: summary.workspaceId })
      : null;
  const strategicAuthority = resolvedWorkspace
    ? await loadSignalStrategicProductStatusV1({
        queryable: pool,
        workspace: resolvedWorkspace,
        actor: session.appUser,
      })
    : null;
  const releases = resolvedWorkspace
    ? await loadSignalStrategicReleasesV1(resolvedWorkspace, session.appUser.userType === "noisia_internal")
    : null;
  const online=await getTranslations("StudyExample");
  const preflight = [
    { key: "sources", passed: summary.activeSources > 0 },
    { key: "coverage", passed: summary.governedMentions > 0 && summary.coverageState === "good" },
    { key: "quality", passed: summary.qualityState !== "danger" },
    { key: "population", passed: Boolean(summary.populationId && summary.populationVersion) },
    { key: "timezone", passed: Boolean(summary.timezone) },
  ];

  return (
    <UiPage
      actions={
        summary.workspaceSlug && report?.currentRevision ? (
          <UiLinkButton href={`/signal/${summary.workspaceSlug}/reports/triggers-barriers`}>
            {t("reports.actions.openCurrent")}
          </UiLinkButton>
        ) : undefined
      }
      crumbs={`${summary.brandName} · ${t("reports.eyebrow")}`}
      subtitle={t("reports.subtitle")}
      title={t("reports.title")}
    >
      <UiLinkButton href={`/brands/${slug}/studies/online`}>{online("online")}</UiLinkButton>
      <UiMetrics>
        <UiMetric
          label={t("reports.summary.current")}
          headline={report?.currentRevision ? `r${report.currentRevision}` : "—"}
          help={{ title: t("reports.summary.current"), body: t(`reports.states.${summary.reportState}`) }}
          footer={t(`reports.states.${summary.reportState}`)}
        />
        <UiMetric
          label={t("reports.summary.review")}
          headline={report?.runsNeedingReview ?? 0}
          help={{ title: t("reports.summary.review"), body: t("reports.summary.reviewHint") }}
          footer={t("reports.summary.reviewHint")}
        />
        <UiMetric
          label={t("reports.summary.population")}
          headline={strategicAuthority?.population?.denominator_count ?? "—"}
          help={{ title: t("reports.summary.population"), body: t("reports.preflight.subtitle") }}
          footer={"triggers-barriers / strategic"}
        />
        <UiMetric
          label={t("reports.summary.lastRun")}
          headline={
            <UiTag tone={runTone(report?.latestRunStatus)}>
              {report?.latestRunStatus
                ? t(`reports.states.${report.latestRunStatus}`)
                : t("reports.states.not_available")}
            </UiTag>
          }
          help={{ title: t("reports.summary.lastRun"), body: formatAdminDate(report?.latestRunAt, locale) }}
          footer={formatAdminDate(report?.latestRunAt, locale)}
        />
      </UiMetrics>

      <UiFormGrid>
        <UiSheet>
          <UiSection
            actions={
              <StrategicReportLauncher
                authorityReady={strategicAuthority?.state === "current"}
                report={report}
                summary={summary}
              />
            }
            description={t("reports.registry.subtitle")}
            title={t("reports.registry.title")}
          >
            <UiProperties>
              <UiProperty label={t("reports.registry.identity")}>{t("reports.registry.studyName")}</UiProperty>
              <UiProperty label={t("reports.registry.status")}>
                <UiTag tone={report?.status === "active" ? "positive" : "warning"}>
                  {report?.status ? t(`states.${report.status}`) : t("states.not_available")}
                </UiTag>
              </UiProperty>
              <UiProperty label={t("reports.registry.current")}>
                {report?.currentRevision ? `r${report.currentRevision}` : t("reports.states.not_available")}
              </UiProperty>
              <UiProperty label={t("reports.registry.published")}>
                {formatAdminDate(report?.currentReleasePublishedAt, locale)}
              </UiProperty>
            </UiProperties>
          </UiSection>
        </UiSheet>
        <UiSheet>
          <UiSection description={t("reports.preflight.subtitle")} title={t("reports.preflight.title")}>
            <UiProperties>
              {preflight.map((item) => (
                <UiProperty key={item.key} label={t(`reports.preflight.items.${item.key}`)}>
                  <UiTag tone={item.passed ? "positive" : "barrier"}>
                    {t(item.passed ? "states.ready" : "states.blocked")}
                  </UiTag>
                </UiProperty>
              ))}
            </UiProperties>
          </UiSection>
        </UiSheet>
      </UiFormGrid>

      {strategicAuthority && summary.workspaceId ? (
        <StrategicAuthorityManager initial={strategicAuthority} workspaceId={summary.workspaceId} />
      ) : null}

      {releases && summary.workspaceId && summary.workspaceSlug ? (
        <StrategicReleaseManager
          history={releases.history}
          workspaceId={summary.workspaceId}
          workspaceSlug={summary.workspaceSlug}
        />
      ) : null}

      {report && canOpenStudyReview(report.latestRunStatus) &&
      report.latestRunId &&
      (report.latestRunContractVersion === "signal-tb-strategic-v2" || report.executionCorpusId) ? (
        <UiSheet>
          <UiSection
            title={t("reports.review.title")}
            description={t("reports.review.subtitle")}
            actions={
              <UiLinkButton
                variant="primary"
                href={`/brands/${slug}/studies/manage/review/${report.latestRunId}`}
              >
                {t("reports.review.open")}
              </UiLinkButton>
            }
          />
        </UiSheet>
      ) : null}
    </UiPage>
  );
}

function runTone(state: string | null | undefined) {
  if (state === "approved_by_im" || state === "approved_by_kam" || state === "done" || state === "completed")
    return "positive" as const;
  if (state === "failed" || state === "aborted_preflight") return "barrier" as const;
  if (state) return "warning" as const;
  return "neutral" as const;
}

import { UiPage } from "@/components/ui/primitives/surfaces";
import { UiFormGrid, UiSheet, UiSection, UiProperty, UiProperties } from "@/components/ui/UiSheet";
import { UiTag } from "@/components/ui/UiTag";
import { UiEmpty } from "@/components/ui/UiEmpty";
import { UiLinkButton } from "@/components/ui/UiButton";
import {ClassicProcessingPolicyCompletion} from "@/components/brands/ClassicProcessingPolicyCompletion";
import {ContinuousIngestion} from "@/components/brands/ContinuousIngestion";
import {changeIngestion} from "@/app/(app-brand)/brands/[slug]/settings/operations/actions";
import {ingestionTeam,readIngestion,signalWorkspaceFeatureEnabledV1} from "@noisia/db";
import {pool} from "@/lib/db";
import {MfpMembershipConfiguration} from "@/components/brands/MfpMembershipConfiguration";

import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";

import { DeleteBrandButton } from "@/components/brands/AdminEntityActions";
import { requireStudioUser } from "@/lib/auth/guards";
import { canManageTeam } from "@/lib/auth/roles";
import { getAdminBrandWorkspace } from "@/lib/data/admin-workspace";

export default async function BrandSettingsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [t, session] = await Promise.all([
    getTranslations("AdminWorkspace"),
    requireStudioUser(`/go/brand/${id}/settings`)
  ]);
  const workspace = await getAdminBrandWorkspace(session.appUser, id);
  if (!workspace) notFound();
  const { summary } = workspace;
  const membershipEnabled=summary.workspaceId ? await signalWorkspaceFeatureEnabledV1({queryable:pool,workspace_id:summary.workspaceId,feature:"concept_membership"}) : false;
  const ingestion = summary.workspaceStatus==="active" && summary.brandStatus==="active" && ingestionTeam(session.appUser,summary.organizationId)
    ? await readIngestion(pool,{actor:session.appUser.id,brand:summary.brandId,organization:summary.organizationId}) : null;
  const report = workspace.reports.find((item) => item.reportKey === "triggers-barriers") ?? null;

  return (
    <UiPage
      title={t("settings.title")}
      subtitle={t("settings.subtitle")}
      crumbs={`${summary.brandName} · ${t("settings.eyebrow")}`}
      actions={
        <UiLinkButton href={`/go/brand/${summary.brandId}/brand-os`} iconAfter="arrow-right">
          {t("settings.actions.editBrand")}
        </UiLinkButton>
      }
    >
      {ingestion && <ContinuousIngestion key={summary.brandId} initial={ingestion} save={changeIngestion.bind(null,summary.brandSlug)}/>}
      {!membershipEnabled && summary.workspaceId &&
      session.appUser.userType === "noisia_internal" &&
      ["noisia_admin", "founder", "admin"].includes(session.appUser.primaryRole) ? (
        <ClassicProcessingPolicyCompletion key={summary.workspaceId} workspaceId={summary.workspaceId}/>
      ) : null}
      {membershipEnabled && summary.workspaceId ? (
        <MfpMembershipConfiguration key={summary.workspaceId} workspaceId={summary.workspaceId}/>
      ) : null}
      <UiFormGrid>
        <UiSheet>
          <UiSection description={t("settings.workspace.subtitle")} title={t("settings.workspace.title")}>
            <UiProperties>
              <UiProperty label={t("settings.workspace.status")}>
                <UiTag tone={summary.workspaceStatus === "active" ? "positive" : "warning"}>
                  {summary.workspaceStatus ? t(`states.${summary.workspaceStatus}`) : t("states.not_available")}
                </UiTag>
              </UiProperty>
              <UiProperty label={t("settings.workspace.timezone")} empty={!summary.timezone}>{summary.timezone?.split("/").slice(-1)[0]?.replaceAll("_", " ")}</UiProperty>
              <UiProperty label={t("settings.workspace.population")} empty={!summary.populationVersion}>
                {summary.populationVersion ? t("settings.workspace.populationVersion", { version: summary.populationVersion }) : null}
              </UiProperty>
              <UiProperty label={t("settings.workspace.access")}>
                {t("settings.workspace.people", { count: workspace.activeAccessCount })}
              </UiProperty>
            </UiProperties>
          </UiSection>
        </UiSheet>

        <UiSheet>
          <UiSection description={t("settings.report.subtitle")} title={t("settings.report.title")}>
            <UiProperties>
              <UiProperty label={t("settings.report.registry")}>
                <UiTag tone={report?.status === "active" ? "positive" : "warning"}>
                  {report?.status ? t(`states.${report.status}`) : "—"}
                </UiTag>
              </UiProperty>
              <UiProperty label={t("settings.report.current")}>
                {report?.currentRevision ? `r${report.currentRevision}` : "—"}
              </UiProperty>
              <UiProperty label={t("settings.report.review")}>{report?.runsNeedingReview ?? 0}</UiProperty>
              <UiProperty label={t("settings.report.compatibility")}>
                {workspace.compatibilityCorporaCount}
              </UiProperty>
            </UiProperties>
          </UiSection>
        </UiSheet>

        <UiSheet>
          <UiSection
            actions={
              <UiLinkButton iconAfter="arrow-right" href={`/go/brand/${summary.brandId}/data`}>
                {t("settings.cadence.manage")}
              </UiLinkButton>
            }
            description={t("settings.cadence.subtitle")}
            title={t("settings.cadence.title")}
          >
            {workspace.sources.length === 0 ? (
              <UiEmpty>{t("settings.cadence.empty")}</UiEmpty>
            ) : (
              <UiProperties>
                {workspace.sources.map((source) => (
                  <UiProperty key={source.id} label={`${source.name} · ${source.provider}`}>
                    <>
                      {t(`settings.cadence.values.${source.cadence ?? "manual"}`)}
                      <UiTag tone={source.status === "active" ? "positive" : "warning"}>
                        {t(`states.${source.status}`)}
                      </UiTag>
                    </>
                  </UiProperty>
                ))}
              </UiProperties>
            )}
          </UiSection>
        </UiSheet>

        <UiSheet>
          <UiSection description={t("settings.profiles.subtitle")} title={t("settings.profiles.title")}>
            {workspace.profiles.length === 0 ? (
              <UiEmpty>{t("settings.profiles.empty")}</UiEmpty>
            ) : (
              <UiProperties>
                {workspace.profiles.map((profile) => (
                  <UiProperty key={`${profile.kind}:${profile.version}`} label={profile.kind}>
                    <>
                      v{profile.version}
                      <UiTag tone={profile.status === "active" ? "positive" : "warning"}>
                        {t(`states.${profile.status}`)}
                      </UiTag>
                    </>
                  </UiProperty>
                ))}
              </UiProperties>
            )}
          </UiSection>
        </UiSheet>

        <UiSheet>
          <UiSection description={t("settings.access.subtitle")} title={t("settings.access.title")}>
            <UiProperties>
              <UiProperty
                action={
                  canManageTeam(session.appUser.primaryRole) ? (
                    <UiLinkButton iconAfter="arrow-right" href="/team">
                      {t("settings.access.manage")}
                    </UiLinkButton>
                  ) : undefined
                }
                label={t("settings.access.workspaceAccess")}
              >
                {t("settings.workspace.people", { count: workspace.activeAccessCount })}
              </UiProperty>
            </UiProperties>
          </UiSection>
        </UiSheet>
      </UiFormGrid>
      <UiSheet>
        <UiSection description={t("settings.archive.subtitle")} title={t("settings.archive.title")}>
          <UiProperties>
            <UiProperty label={t("settings.archive.actionTitle")}>
              <DeleteBrandButton brandId={summary.brandId} brandName={summary.brandName} />
            </UiProperty>
          </UiProperties>
        </UiSection>
      </UiSheet>
    </UiPage>
  );
}

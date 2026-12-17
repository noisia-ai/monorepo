import { UiPageHeader } from "@/components/ui/UiProcess";
import { studyBookEstimate, SIGNAL_STUDY_AGENT_TEMPLATE_V1 as recipe } from "@noisia/query-engine";
import { loadSignalWorkspaceCapabilitiesStoreV1 } from "@noisia/db";
import { UiLinkButton } from "@/components/ui/UiButton";
import { UiDisclosure, UiSheet, UiSection, UiProperties, UiProperty, UiStack } from "@/components/ui/UiSheet";
import { UiTag, UiChipRow } from "@/components/ui/UiTag";
import { BrandEngagementError, loadBrandEngagementV1 } from "@noisia/db";
import { getFormatter, getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";

import { BrandOsProposal } from "@/components/engagements/BrandOsProposal";
import {sourceEstimate} from "@/lib/agent-tools/approved-sources";
import { briefEnabled } from "@/lib/agent-tools/brief-session";
import { BriefEditor } from "@/components/engagements/BriefEditor";
import { requireBrandSection } from "@/lib/auth/app-guards";
import { pool } from "@/lib/db";
import {
  briefChanges,
  briefFields,
  briefTemplateFor,
  currentBriefTemplate,
} from "@/lib/engagements/brief";
import { appBrandPath } from "@/lib/navigation/app-navigation";

export const dynamic = "force-dynamic";

/** One engagement: its brief as a form, and every revision of it. */
export default async function BrandBriefPage({
  params,
}: {
  params: Promise<{ slug: string; engagementId: string }>;
}) {
  const { slug, engagementId } = await params;
  const { brand, session } = await requireBrandSection(slug, "briefs");
  const loaded = await loadBrandEngagementV1({
    database: pool,
    brand_id: brand.id,
    actor_user_id: session.appUser.id,
    engagement_id: engagementId,
  }).catch((error: unknown) => {
    // An engagement of another brand answers like one that does not exist.
    if (error instanceof BrandEngagementError && error.status === 404) return null;
    throw error;
  });
  const template = loaded ? currentBriefTemplate(loaded.engagement.kind) : null;
  if (!loaded || !template) notFound();

  const [t, briefs, format] = await Promise.all([
    getTranslations("Engagements"),
    getTranslations("Briefs"),
    getFormatter(),
  ]);
  const { engagement, revisions, studies } = loaded;
  const latest = revisions[0];
  const fields = new Map(briefFields(template).map((field) => [field.key, field]));
  const show = (field: string, value: string | string[] | null) => {
    if (value === null || value.length === 0) return t("history.empty");
    if (typeof value === "string") return value;
    return value
      .map((option) =>
        fields.get(field)?.options?.includes(option) ? briefs(`options.${field}.${option}`) : option,
      )
      .join(", ");
  };

  const canStart=engagement.status!=="archived" && engagement.revision>=1 && brand.workspace?.status==="active"
    && (await loadSignalWorkspaceCapabilitiesStoreV1({queryable:pool,workspace_id:brand.workspace.id,actor_user_id:session.appUser.id})).can_request_processing;
  let estimate:number|null=null;
  if(canStart){
    try { estimate=studyBookEstimate(recipe,process.env).total; } catch { /* An unpriced project cannot start here. */ }
  }
  const related=<UiStack>
    {engagement.approved_revision!=null?<UiSheet><UiSection title={t("editor.prepared")}>
      <UiLinkButton href={appBrandPath(slug,"sources")}>{t("editor.searches")}</UiLinkButton>
    </UiSection></UiSheet>:null}
      <UiSheet>
        <UiSection
          title={t("studies.title")}
        >
          {canStart?<UiStack>
            {estimate!==null?<><span>{t("editor.estimate",{cost:(estimate/1e6).toFixed(2)})}</span>
            <UiLinkButton href={`${appBrandPath(brand.slug,"deliverables")}?brief=${engagement.id}`}>
              {t("studies.start")}
            </UiLinkButton></>:t("editor.unpriced")}
          </UiStack>:null}
          {studies.length === 0 ? (
            <p>{t("studies.empty")}</p>
          ) : (
            <UiProperties>
              {studies.map((study) => (
                <UiProperty
                  key={study.study_id}
                  label={t("revision",{revision:study.brief_revision})}
                >
                  {format.dateTime(new Date(study.created_at), { dateStyle: "medium" })}
                </UiProperty>
              ))}
            </UiProperties>
          )}
        </UiSection>
      </UiSheet>
      <UiSheet>
        <UiSection description={t("proposal.subtitle")} title={t("proposal.title")}>
          <BrandOsProposal
            approved={
              engagement.status !== "archived" &&
              engagement.approved_revision !== null &&
              engagement.approved_revision === engagement.revision
            }
            brandId={brand.id}
            engagementId={engagement.id}
            // A proposal belongs to the revision it read: a new revision starts from nothing, with its own cost and its own receipt.
            key={engagement.revision}
          />
        </UiSection>
      </UiSheet>

      <UiSheet>
        <UiSection><UiDisclosure title={t("history.title")}>
          <UiStack>
            {revisions.map((revision, index) => {
              const previous = revisions[index + 1];
              const changes = previous
                ? briefChanges(
                    briefTemplateFor(revision.template_key, revision.template_version) ?? template,
                    previous.answers,
                    revision.answers,
                  )
                : [];
              return (
                <UiStack key={revision.revision}>
                  <UiChipRow>
                    <strong>
                      {t("history.revisionBy", {
                        revision: revision.revision,
                        author: revision.created_by?.name || t("history.unknownAuthor"),
                      })}
                    </strong>
                    <span>
                      {format.dateTime(new Date(revision.created_at), {
                        dateStyle: "medium",
                        timeStyle: "short",
                      })}
                    </span>
                    {revision.provenance === "agent" ? <UiTag>{t("history.byAgent")}</UiTag> : null}
                    {index === 0 ? <UiTag tone="positive">{t("history.current")}</UiTag> : null}
                    {engagement.approved_revision === revision.revision ? (
                      <UiTag tone="positive">{t("history.approved")}</UiTag>
                    ) : null}
                  </UiChipRow>
                  {revision.note ? <p>{revision.note}</p> : null}
                  {!previous ? (
                    <p>{t("history.first")}</p>
                  ) : changes.length === 0 ? (
                    <p>{t("history.noChanges")}</p>
                  ) : (
                    <UiProperties>
                      {changes.map((change) => (
                        <UiProperty
                          key={change.field}
                          label={
                            fields.has(change.field) ? briefs(`fields.${change.field}.label`) : change.field
                          }
                        >
                          <UiStack gap={2}>
                            <p>
                              <strong>{t("history.before")}</strong> {show(change.field, change.before)}
                            </p>
                            <p>
                              <strong>{t("history.after")}</strong> {show(change.field, change.after)}
                            </p>
                          </UiStack>
                        </UiProperty>
                      ))}
                    </UiProperties>
                  )}
                </UiStack>
              );
            })}
          </UiStack>
        </UiDisclosure></UiSection>
      </UiSheet>

    </UiStack>;
  return <UiStack>
    <UiPageHeader level={1} title={engagement.title} context={briefs(`templates.${template.key}.title`)}
      secondary={<UiLinkButton href={appBrandPath(slug,"briefs")}>{t("editor.back")}</UiLinkButton>}/>
      <BriefEditor
        sourceCents={canStart && session.appUser.userType==="noisia_internal" ? await sourceEstimate(brand.organizationId) : undefined}
        related={related}
        shareHref={briefEnabled() && engagement.status!=="archived"?`/brief-review/${engagement.id}`:undefined}
        answers={latest?.answers ?? {}}
        approvedRevision={engagement.approved_revision}
        brandId={brand.id}
        engagementId={engagement.id}
        fieldSources={latest?.field_sources ?? {}}
        revision={engagement.revision}
        status={engagement.status}
        template={template}
        title={engagement.title}
      />

  </UiStack>;
}

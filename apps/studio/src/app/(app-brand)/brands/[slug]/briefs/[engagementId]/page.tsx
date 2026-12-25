import type { BrandSearch } from "@/lib/auth/app-guards";
import { studyBookEstimate, SIGNAL_STUDY_AGENT_TEMPLATE_V1 as recipe } from "@noisia/query-engine";
import { loadSignalWorkspaceCapabilitiesStoreV1 } from "@noisia/db";
import { UiLinkButton } from "@/components/ui/UiButton";
import { UiDisclosure, UiSheet, UiSection, UiProperties, UiProperty, UiStack } from "@/components/ui/UiSheet";
import { UiTag, UiChipRow } from "@/components/ui/UiTag";
import { BrandEngagementError, loadBrandEngagementV1 } from "@noisia/db";
import { getFormatter, getLocale, getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";

import { BrandOsProposal } from "@/components/engagements/BrandOsProposal";
import {UiNotice} from "@/components/ui/UiFeedback";
import {countClientBriefProposals} from "@noisia/db";
import {briefEnabled} from "@/lib/agent-tools/brief-session";
import { BriefConversation } from "@/components/engagements/BriefConversation";
import {clientDocument} from "@/lib/engagements/brief-access";
import {chatTemplate,publicBrief} from "@/lib/engagements/collection";
import {briefChat} from "@noisia/db/brief-chat";
import { canManageSources } from "@noisia/db/source-authority";
import { collection } from "@noisia/db/source-discovery";
import {collectionDefaults} from "@noisia/db/brief-collection";
import { requireBrandSection } from "@/lib/auth/app-guards";
import { pool } from "@/lib/db";
import {
  briefChanges,
  briefFields,
  briefProgress,
  briefTemplateFor,
  currentBriefTemplate,
} from "@/lib/engagements/brief";
import { appBrandPath } from "@/lib/navigation/app-navigation";

export const dynamic = "force-dynamic";

/** One engagement: its brief as a conversation, and every revision of it. */
export default async function BrandBriefPage({
  searchParams, params,
}: {
  searchParams: BrandSearch; params: Promise<{ slug: string; engagementId: string }>;
}) {
  const { slug, engagementId } = await params;
  const { brand, session } = await requireBrandSection(slug, "briefs", searchParams, ["briefs", engagementId]);
  const loaded = await loadBrandEngagementV1({
    database: pool, chat:true,
    brand_id: brand.id,
    actor_user_id: session.appUser.id,
    engagement_id: engagementId,
  }).catch((error: unknown) => {
    // An engagement of another brand answers like one that does not exist.
    if (error instanceof BrandEngagementError && error.status === 404) return null;
    throw error;
  });
  const base = loaded ? currentBriefTemplate(loaded.engagement.kind) : null;
  if (!loaded || !base) notFound();
  const client=session.appUser.userType==="client";
  const template=client?publicBrief(chatTemplate(base)):chatTemplate(base);
  const messages=loaded.engagement.status==="archived"?[]:(await briefChat(pool,{
    brand_id:brand.id,actor_user_id:session.appUser.id,engagement_id:engagementId
  }).read()).messages;

  const [t, briefs, format, locale] = await Promise.all([
    getTranslations("Engagements"),
    getTranslations("Briefs"),
    getFormatter(),
    getLocale(),
  ]);
  const { engagement, revisions, studies } = client?clientDocument(loaded):loaded;
  const latest = revisions[0];
  const answers = {...collectionDefaults(), ...latest?.answers};
  const progress = briefProgress(template, answers).client;
  // This only ranks the actions. The approval endpoint verifies the saved
  // revision and the actor again, including the additional permission for comments.
  let readyToApprove = false;
  if (latest && progress.filled === progress.total) {
    try {
      const request = collection(latest.answers, brand.name, locale);
      readyToApprove = !request.comments || canManageSources(session.appUser);
    } catch {
      // A saved draft with invalid search terms can still be corrected in chat.
    }
  }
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

  const canStart=!client && engagement.status!=="archived" && engagement.revision>=1 && brand.workspace?.status==="active"
    && (await loadSignalWorkspaceCapabilitiesStoreV1({queryable:pool,workspace_id:brand.workspace.id,actor_user_id:session.appUser.id})).can_request_processing;
  let estimate:number|null=null;
  if(canStart){
    try { estimate=studyBookEstimate(recipe,process.env).total; } catch { /* An unpriced project cannot start here. */ }
  }
  const related=client?null:<UiStack>
    {engagement.approved_revision!=null?<UiSheet><UiSection title={t("editor.prepared")}>
      <UiLinkButton href={appBrandPath(slug,"sources")}>{t("editor.searches")}</UiLinkButton>
    </UiSection></UiSheet>:null}
      <UiSheet>
        <UiSection
          title={t("studies.title")}
        >
          {canStart?<UiStack>
            {estimate!==null?<>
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
  const pending=!client && briefEnabled() && engagement.status!=="archived" ?
    await countClientBriefProposals(pool,session.appUser.id,brand.id,engagement.id)
      .catch(error=>{
        if(error instanceof BrandEngagementError && error.status===403)return null;
        throw error;
      }):0;
  const review=await getTranslations("BriefReview");
  return <>
    {pending===null?<UiNotice>{review("failure")}</UiNotice>:pending>0?<UiNotice>{review("notify",{count:pending})} <UiLinkButton href={"/brief-review/"+engagement.id}>{review("reviewLink")}</UiLinkButton></UiNotice>:null}
    <BriefConversation key={engagement.id} subtitle={engagement.title===briefs(`templates.${template.key}.title`)?brand.name:briefs(`templates.${template.key}.title`)}
      actions={<UiLinkButton href={appBrandPath(slug,"briefs")}>{t("editor.back")}</UiLinkButton>}
        client={client} initial={messages}
        related={related}
        shareHref={pending!==null && !client && briefEnabled() && engagement.status!=="archived"?`/brief-review/${engagement.id}`:undefined}
        answers={answers} readyToApprove={readyToApprove}
        approvedRevision={engagement.approved_revision}
        brandId={brand.id}
        engagementId={engagement.id}
        fieldSources={latest?.field_sources ?? {}}
        revision={engagement.revision}
        status={engagement.status}
        template={template}
        title={engagement.title}
      />
  </>;
}

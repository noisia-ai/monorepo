import Link from "next/link";
import { ArrowLeft, ArrowRight, ClipboardText } from "@phosphor-icons/react/dist/ssr";
import { BrandEngagementError, loadBrandEngagementV1 } from "@noisia/db";
import { getFormatter, getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";

import { AdminResourceSection, AdminStatus, AdminWorkspaceHeader } from "@/components/admin/AdminWorkspacePrimitives";
import { BrandOsProposal } from "@/components/engagements/BrandOsProposal";
import { BriefEditor } from "@/components/engagements/BriefEditor";
import { requireBrandSection } from "@/lib/auth/app-guards";
import { pool } from "@/lib/db";
import { briefChanges, briefFields, briefProgress, briefTemplateFor, currentBriefTemplate } from "@/lib/engagements/brief";
import { appBrandPath } from "@/lib/navigation/app-navigation";

export const dynamic = "force-dynamic";

/** One engagement: its brief as a form, and every revision of it. */
export default async function BrandBriefPage({ params }: { params: Promise<{ slug: string; engagementId: string }> }) {
  const { slug, engagementId } = await params;
  const { brand, session } = await requireBrandSection(slug, "briefs");
  const loaded = await loadBrandEngagementV1({
    database: pool, brand_id: brand.id, actor_user_id: session.appUser.id, engagement_id: engagementId
  }).catch((error: unknown) => {
    // An engagement of another brand answers like one that does not exist.
    if (error instanceof BrandEngagementError && error.status === 404) return null;
    throw error;
  });
  const template = loaded ? currentBriefTemplate(loaded.engagement.kind) : null;
  if (!loaded || !template) notFound();

  const [t, briefs, format] = await Promise.all([getTranslations("Engagements"), getTranslations("Briefs"), getFormatter()]);
  const { engagement, revisions, studies } = loaded;
  const latest = revisions[0];
  const progress = briefProgress(template, latest?.answers ?? {});
  const fields = new Map(briefFields(template).map((field) => [field.key, field]));
  const show = (field: string, value: string | string[] | null) => {
    if (value === null || value.length === 0) return t("history.empty");
    if (typeof value === "string") return value;
    return value.map((option) => (fields.get(field)?.options?.includes(option) ? briefs(`options.${field}.${option}`) : option)).join(", ");
  };

  return (
    <div className="admin-workspace-page">
      <AdminWorkspaceHeader
        actions={
          <Link className="admin-button" href={appBrandPath(brand.slug, "briefs")} prefetch={false}>
            <ArrowLeft aria-hidden size={14} />{t("editor.back")}
          </Link>
        }
        eyebrow={`${brand.name} · ${briefs(`templates.${template.key}.title`)}`}
        icon={<ClipboardText aria-hidden size={21} weight="fill" />}
        status={
          <AdminStatus state={engagement.status === "approved" ? "good" : engagement.status === "draft" ? "warning" : "not_available"}>
            {t(`status.${engagement.status}`)} · {t("revision", { revision: engagement.revision })}
          </AdminStatus>
        }
        subtitle={`${t("progress.client", progress.client)} · ${t("progress.internal", progress.internal)}`}
        title={engagement.title}
      />

      <BriefEditor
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

      <AdminResourceSection subtitle={t("proposal.subtitle")} title={t("proposal.title")}>
        <BrandOsProposal
          approved={engagement.status !== "archived" && engagement.approved_revision !== null && engagement.approved_revision === engagement.revision}
          brandId={brand.id}
          engagementId={engagement.id}
          // A proposal belongs to the revision it read: a new revision starts from nothing, with its own cost and its own receipt.
          key={engagement.revision}
        />
      </AdminResourceSection>

      <AdminResourceSection subtitle={t("history.subtitle")} title={t("history.title")}>
        <ol className="brief-history">
          {revisions.map((revision, index) => {
            const previous = revisions[index + 1];
            const changes = previous
              ? briefChanges(briefTemplateFor(revision.template_key, revision.template_version) ?? template, previous.answers, revision.answers)
              : [];
            return (
              <li className="brief-history__item" key={revision.revision}>
                <header>
                  <strong>{t("history.revisionBy", { revision: revision.revision, author: revision.created_by?.name || t("history.unknownAuthor") })}</strong>
                  <span>{format.dateTime(new Date(revision.created_at), { dateStyle: "medium", timeStyle: "short" })}</span>
                  {revision.provenance === "agent" ? <AdminStatus>{t("history.byAgent")}</AdminStatus> : null}
                  {index === 0 ? <AdminStatus state="good">{t("history.current")}</AdminStatus> : null}
                  {engagement.approved_revision === revision.revision ? <AdminStatus state="good">{t("history.approved")}</AdminStatus> : null}
                </header>
                {revision.note ? <p className="brief-history__note">{revision.note}</p> : null}
                {!previous ? <p className="brief-history__quiet">{t("history.first")}</p>
                  : changes.length === 0 ? <p className="brief-history__quiet">{t("history.noChanges")}</p> : (
                    <dl className="brief-history__changes">
                      {changes.map((change) => (
                        <div key={change.field}>
                          <dt>{fields.has(change.field) ? briefs(`fields.${change.field}.label`) : change.field}</dt>
                          <dd><span>{t("history.before")}</span>{show(change.field, change.before)}</dd>
                          <dd><span>{t("history.after")}</span>{show(change.field, change.after)}</dd>
                        </div>
                      ))}
                    </dl>
                  )}
              </li>
            );
          })}
        </ol>
      </AdminResourceSection>

      <AdminResourceSection
        // A study can start from a brief nobody approved yet: the approval does not hold the work back. Only an archived
        // brief, or one with nothing written, offers no study.
        actions={engagement.status !== "archived" && engagement.revision >= 1 ? (
          <Link className="admin-button" href={`${appBrandPath(brand.slug, "knowledge-setup")}?brief=${engagement.id}`} prefetch={false}>
            {t("studies.start")}<ArrowRight aria-hidden size={14} />
          </Link>
        ) : undefined}
        title={t("studies.title")}
      >
        {studies.length === 0 ? <p className="brief-history__quiet">{t("studies.empty")}</p> : (
          <ul className="admin-resource-list">
            {studies.map((study) => (
              <li className="admin-resource-row" key={study.study_id}>
                <div className="admin-resource-row__main">
                  <strong>{t("studies.item", { id: study.study_id.slice(0, 8), revision: study.brief_revision })}</strong>
                  <span className="admin-resource-row__secondary">{format.dateTime(new Date(study.created_at), { dateStyle: "medium" })}</span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </AdminResourceSection>
    </div>
  );
}

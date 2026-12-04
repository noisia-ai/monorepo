import { sql, type SQL } from "drizzle-orm";
import {
  BrandCallTranscriptError, BrandEngagementError, BrandIntakeAgentError, createBrandEngagementWithClientV1, linkBrandCallTranscriptWithClientV1,
  loadOwnBrandIntakeAgentRunV1, type BrandBriefFieldSourcesV1
} from "@noisia/db";

import { forbidden } from "@/lib/api/responses";
import { briefAnswerIssues, currentBriefTemplate, type BriefAnswers } from "@/lib/engagements/brief";
import { acceptedBriefFromProposal, type IntakeProposal } from "@/lib/engagements/transcript-to-intake";
import { appSessionAudience } from "@/lib/navigation/app-navigation";

/**
 * The optional part of creating a brand: its first engagement, with the brief
 * a person accepted, and the call transcript it was read from. It is written
 * in the same transaction as the brand, so a brand never exists without the
 * brief that was meant to come with it.
 *
 * A request that does not carry `intake` never reaches any of this.
 */

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu;

export type BrandCreationIntakeV1 = {
  answers: BriefAnswers;
  field_sources: BrandBriefFieldSourcesV1;
  kind: string;
  provenance: "human" | "agent";
  template: { key: string; version: number };
  title: string;
  transcript_id: string | null;
};

type Actor = { id: string; primaryRole: string; userType: string };
type Database = Parameters<typeof loadOwnBrandIntakeAgentRunV1>[0]["database"];

const refuse = (error: string, status = 422, details?: unknown): { response: Response } =>
  ({ response: Response.json(details ? { error, details } : { error }, { status }) });

const same = (left: string | string[] | undefined, right: string | string[]) =>
  JSON.stringify(Array.isArray(left) ? [...left].sort() : left?.trim()) === JSON.stringify(Array.isArray(right) ? [...right].sort() : right.trim());

/**
 * Reads and checks the `intake` of a creation request before the transaction.
 * The brief is checked against its template. Which answers came from the
 * agent is decided here, from the stored proposal, never from the request:
 * an answer keeps the agent's passage only if it is exactly what the agent
 * proposed and that proposal was backed by the transcript.
 */
export async function brandCreationIntakeV1(
  args: { actor: Actor; database: Database; raw: unknown }
): Promise<{ response: Response } | { intake: BrandCreationIntakeV1 | null }> {
  if (args.raw === undefined || args.raw === null) return { intake: null };
  // Only the team opens an engagement. A client creating its own brand has no brief here.
  if (appSessionAudience(args.actor) !== "team") return { response: forbidden() };
  const raw = args.raw as Record<string, unknown>;
  const engagement = raw && typeof raw === "object" && !Array.isArray(raw) ? raw.engagement as Record<string, unknown> | undefined : undefined;
  if (!engagement || typeof engagement !== "object" || Array.isArray(engagement)) return refuse("brand_intake_invalid");
  const template = typeof engagement.kind === "string" ? currentBriefTemplate(engagement.kind) : null;
  if (!template) return refuse("engagement_kind_invalid");
  const title = typeof engagement.title === "string" ? engagement.title.trim() : "";
  if (!title || title.length > 200) return refuse("engagement_title_invalid");
  const answers = (engagement.answers ?? {}) as BriefAnswers;
  const issues = briefAnswerIssues(template, answers);
  if (issues.length > 0) return refuse("engagement_brief_invalid", 422, { fields: issues });

  const transcript_id = raw.transcript_id ?? null, run_id = raw.run_id ?? null;
  if ((transcript_id === null) !== (run_id === null)) return refuse("brand_intake_invalid");
  let field_sources: BrandBriefFieldSourcesV1 = {};
  if (typeof transcript_id === "string" && typeof run_id === "string") {
    if (!UUID.test(transcript_id) || !UUID.test(run_id)) return refuse("brand_intake_invalid");
    let run: Awaited<ReturnType<typeof loadOwnBrandIntakeAgentRunV1>>;
    try {
      run = await loadOwnBrandIntakeAgentRunV1({ database: args.database, actor_user_id: args.actor.id, run_id });
    } catch (error) {
      if (error instanceof BrandIntakeAgentError) return refuse(error.code, error.status);
      throw error;
    }
    const stored = run.result as { kind?: string; proposal?: IntakeProposal } | null;
    if (run.kind !== "transcript_to_intake" || run.status !== "completed" || run.transcript_id !== transcript_id.toLowerCase()
      || !stored?.proposal || stored.kind !== template.key) return refuse("agent_run_not_found", 404);
    const claimed = Array.isArray(engagement.agent_fields) ? engagement.agent_fields.filter((field): field is string => typeof field === "string") : [];
    const accepted = acceptedBriefFromProposal(stored.proposal, claimed, { run_id: run.id, transcript_id: transcript_id.toLowerCase() });
    // The person may have changed an answer after accepting it. Then it is theirs, and the passage no longer backs it.
    field_sources = Object.fromEntries(Object.entries(accepted.field_sources).filter(([field]) => same(answers[field], accepted.answers[field]!)));
  } else if (transcript_id !== null || run_id !== null) {
    return refuse("brand_intake_invalid");
  }
  const intake: BrandCreationIntakeV1 = {
    kind: template.key, title, answers, field_sources, template: { key: template.key, version: template.version },
    provenance: Object.keys(field_sources).length > 0 ? "agent" : "human",
    transcript_id: typeof transcript_id === "string" ? transcript_id.toLowerCase() : null
  };
  return { intake };
}

type DrizzleExecutor = { execute(query: SQL): Promise<unknown> };

/**
 * The brand's transaction, as the plain client the engagement and transcript
 * functions take. `$1`-style placeholders become bound parameters of the same
 * transaction; no value is ever written into the text.
 */
export function pgClientOnDrizzle(tx: DrizzleExecutor) {
  return {
    query: async (text: string, values: unknown[] = []) => {
      const parts = text.split(/\$(\d+)/u);
      const chunks = parts.map((part, index) => (index % 2 === 0 ? sql.raw(part) : sql.param(values[Number(part) - 1])));
      return tx.execute(sql.join(chunks, sql.raw("")));
    }
  };
}

/** Inside the brand's transaction: the engagement with its first revision, and the transcript tied to the brand. */
export async function writeBrandCreationIntakeV1(tx: DrizzleExecutor, args: { actorUserId: string; brandId: string; intake: BrandCreationIntakeV1 }) {
  const client = pgClientOnDrizzle(tx) as unknown as Parameters<typeof createBrandEngagementWithClientV1>[0];
  const engagement = await createBrandEngagementWithClientV1(client, {
    brand_id: args.brandId, actor_user_id: args.actorUserId, kind: args.intake.kind, title: args.intake.title,
    template_key: args.intake.template.key, template_version: args.intake.template.version,
    answers: args.intake.answers, field_sources: args.intake.field_sources, provenance: args.intake.provenance
  });
  if (args.intake.transcript_id) {
    await linkBrandCallTranscriptWithClientV1(client, { actor_user_id: args.actorUserId, brand_id: args.brandId, transcript_id: args.intake.transcript_id });
  }
  return { engagement_id: engagement.id };
}

/**
 * On a replay of a creation that carried an engagement: the engagement the
 * first creation made, so the answer names it again and the form opens the
 * same brief. It is looked for by what the request says it is (this brand,
 * this person, this type and name) and the oldest one is taken, which is the
 * one written with the brand. Nothing is written.
 */
export async function findBrandCreationIntakeV1(
  database: { query(text: string, values: unknown[]): Promise<{ rows: Array<{ engagement_id: string }> }> },
  args: { actorUserId: string; brandId: string; intake: BrandCreationIntakeV1 }
) {
  const row = (await database.query(
    `SELECT id::text AS engagement_id FROM brand_engagements
     WHERE brand_id=$1::uuid AND created_by_user_id=$2::uuid AND kind=$3 AND btrim(title)=$4 ORDER BY created_at, id LIMIT 1`,
    [args.brandId, args.actorUserId, args.intake.kind, args.intake.title])).rows[0];
  return row ? { engagement_id: row.engagement_id } : null;
}

/** A refusal of the engagement or the transcript undoes the whole creation and is answered as itself. */
export function brandCreationIntakeErrorResponse(error: unknown) {
  return error instanceof BrandEngagementError || error instanceof BrandCallTranscriptError
    ? Response.json({ error: error.code }, { status: error.status }) : null;
}

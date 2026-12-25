import { listeningIncrement, listeningPageRange } from "./signal-listening-increment";
import type { PoolClient } from "pg";
import {
  signalCategoryFocusQuestionV1, signalCategoryFocusStateV1,
  signalCategoryFocusThreadQuestionV1, signalCategoryFocusThreadStateV1,
  type SignalListeningConfigurationV1, type SignalListeningItemV1,
} from "@noisia/query-engine";
import { SIGNAL_CATEGORY_FOCUS_TEXT_SQL_V1, SIGNAL_STUDY_PARENT_TEXT_SQL_V1 } from "./signal-focus-input";

type Queryable = Pick<PoolClient, "query">;
type Context = { incremental?: boolean; workspace: string; map: string; revision: number; configuration: SignalListeningConfigurationV1 };
type Row = { ordinal: number; root_id: string; text: string; parent: string | null; cached: string | null };

export function focusQuestions({ model, category }: SignalListeningConfigurationV1) {
  return [signalCategoryFocusQuestionV1(model, category), signalCategoryFocusThreadQuestionV1(model, category)] as const;
}

// A reply outside the lexical cut needs its parent. Every other root, including
// a post with zero matches, still gets the ordinary question. Never mix the
// digest of the topic fragment with that of the full reading or the thread.
export function listeningFocusSource(db: Queryable, ctx: Context, ids: Map<string, number>) {
  const { configuration, workspace, map, revision } = ctx;
  const [post, reply] = focusQuestions(configuration);
  const terms = [...new Set(configuration.lexicon_terms)];
  let cursor = 0;
  let proof: ReturnType<typeof listeningIncrement> | undefined;
  return {
    rewind() { cursor = 0; proof = undefined; },
    async next(limit: number): Promise<SignalListeningItemV1[]> {
      const cut = ctx.incremental ? await (proof ??= listeningIncrement(db,ctx)) : undefined;
      for (;;) {
        const rows = (await db.query<Row>(`WITH page AS MATERIALIZED (
          ${listeningPageRange("ordinal,root_id,workspace_id,text",cut,8)}
        ), readings AS MATERIALIZED (
          SELECT item.ordinal,item.root_id,${SIGNAL_CATEGORY_FOCUS_TEXT_SQL_V1} AS text,
            CASE WHEN NOT coalesce(lexical.matched,false) THEN ${SIGNAL_STUDY_PARENT_TEXT_SQL_V1} END AS parent
          FROM page item JOIN mentions mention ON mention.workspace_id=item.workspace_id AND mention.id=item.root_id
          LEFT JOIN signal_mass_labeling_category_matches lexical ON lexical.workspace_id=item.workspace_id
            AND lexical.root_id=item.root_id AND lexical.policy_revision=$5
        )
        SELECT r.*,encode(a.input_sha,'hex') AS cached FROM readings r
        LEFT JOIN signal_listening_answers a ON a.workspace_id=$1 AND a.root_id=r.root_id
          AND a.question_id=CASE WHEN r.parent IS NULL THEN $6::bigint ELSE $7::bigint END
        ORDER BY r.ordinal`, [workspace, map, cursor, limit, revision, ids.get(post.question_digest) ?? -1, ids.get(reply.question_digest) ?? -1, ...(cut?[cut.prefix,cut.changed]:[])])).rows;
        if (!rows.length) return [];
        cursor = rows.at(-1)!.ordinal;
        const items: SignalListeningItemV1[] = [];
        for (const row of rows) {
          const input = { text: row.text, lexicon_terms: terms };
          const reading = row.parent ? signalCategoryFocusThreadStateV1({ ...input, parent: row.parent }) : signalCategoryFocusStateV1(input);
          if (row.cached === reading.input_digest.slice(7)) continue;
          const question = row.parent ? reply : post;
          items.push({ root_id: row.root_id, input_digest: reading.input_digest, questions: [{ ...question, request_key: "q0" }],
            request: { model: configuration.model, state: reading.state, questions: { q0: question.wire } } });
        }
        if (items.length) return items;
      }
    },
  };
}

// Focus uses a separate state, so count its requests in addition to the ordinary
// ones. On a cold map no digest can match. Do not ship the entire corpus to the
// application just to produce a first estimate. On retries verify the exact SHA.
export async function estimateFocus(db: Queryable, ctx: Context, ids: Map<string, number>, roots: number) {
  const questions = focusQuestions(ctx.configuration);
  const question_tokens = Math.max(...questions.map(q => Math.ceil(JSON.stringify(q.wire).length / 3.2)));
  let pending = 0, chars = 0;
  if (questions.every(q => !ids.has(q.question_digest))) {
    pending = roots;
    chars = Number((await db.query(`SELECT sum(180 + least(1400,length(${SIGNAL_CATEGORY_FOCUS_TEXT_SQL_V1}))
      + least(1400,coalesce(length(${SIGNAL_STUDY_PARENT_TEXT_SQL_V1}),0))) AS chars
      FROM signal_mass_labeling_items item JOIN mentions mention ON mention.id=item.root_id AND mention.workspace_id=item.workspace_id
      WHERE item.workspace_id=$1 AND item.map_id=$2`, [ctx.workspace, ctx.map])).rows[0]?.chars ?? 0);
  } else {
    const source = listeningFocusSource(db, ctx, ids);
    for (;;) {
      const page = await source.next(1000);
      if (!page.length) break;
      pending += page.length;
      for (const item of page) chars += String(item.request.state).length;
    }
  }
  return { question: { label: "category_focus", scope: "all", roots, pending, question_tokens },
    tokens: Math.ceil(chars / 3.2 + pending * (185 + question_tokens)) };
}

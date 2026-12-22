import type { PoolClient } from "pg";
import { redactSignalStudyTextV1 } from "@noisia/query-engine";
import { deny, requireMap, scoped, type Context, type Database, type StudyScope } from "./data-scope";
import { digest } from "./data-refs";
import { containsQuote, quoteText } from "./quote-text";
import { saveAsset } from "./style-assets";

// Assets may outlive the team session. Never bake attribution into the shared
// pixels, including when a display name also occurs in the excerpt.
export function anonymousExcerpt(text: string, writer: string | null) {
  const clean = quoteText(text).normalize("NFKC").replace(/[\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/gu, "")
    .replace(/(?:https?:\/\/|www\.)\S+|[^\s@]*@[\p{L}\p{M}\p{N}_.-]+/giu, "…");
  let result = redactSignalStudyTextV1(clean);
  for (const part of quoteText(writer ?? "").normalize("NFKC").split(/\s+/u)) {
    if (!part) continue;
    const literal = part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    result = result.replace(new RegExp("(?<![\\p{L}\\p{N}])"+literal+"(?![\\p{L}\\p{N}])", "giu"), "…");
  }
  return result.replace(/…(?:\s*…)+/gu,"…").trim();
}

const pending = new WeakMap<Database,Map<string,Promise<Buffer>>>();
export type QuoteCard = { text: string; network: string; date: string };
export async function captureQuote(database: Database, s: StudyScope, id: string,
  paint: (quote: QuoteCard) => Promise<Buffer>, locale = "en-US") {
  if (!s.study || !/^c_[a-f0-9]{12}$/.test(id)) deny();
  async function current(db: PoolClient, ctx: Context): Promise<QuoteCard> {
    const map = await requireMap(db, s, ctx);
    const { rows } = await db.query<QuoteCard & { writer: string | null; source: string }>(`
      SELECT m.text_clean AS source,q.snapshot->>'text' AS text,concat_ws(' ',m.source_author_label,q.internal->$4::text->>'writer') writer,m.platform network,
        (m.published_at AT TIME ZONE $6)::date::text date
      FROM study_refs q
      JOIN mentions m ON m.workspace_id=q.workspace_id AND m.id=(q.internal->$4::text->>'root')::uuid
        AND m.canonical_mention_id=m.id
      JOIN signal_studio_roots r ON r.workspace_id=m.workspace_id AND r.root_id=m.id
      JOIN signal_mass_labeling_items item ON item.workspace_id=m.workspace_id AND item.map_id=$5 AND item.root_id=m.id
      WHERE q.workspace_id=$1 AND q.brand_id=$2 AND q.study_id=$3 AND q.scope='study' AND q.ref_id=$4
        AND q.kind='cita' AND q.tool='citas.candidatas' AND q.snapshot->>'id'=$4
        AND q.snapshot->'verified'='true'::jsonb AND m.url=q.snapshot->>'url'
        AND m.platform=q.snapshot->>'network' AND (m.published_at AT TIME ZONE $6)::date::text=q.snapshot->>'date'
        AND r.metrics AND r.evidence AND r.llm AND r.text_valid AND item.text=m.text_clean
        AND length(trim(q.snapshot->>'text'))>0`,
      [s.workspace,s.brand,s.study,id,map,ctx.timezone]);
    const row = rows[0];
    if (!row || !containsQuote(row.source, row.text)) deny();
    const text = anonymousExcerpt(row.text,row.writer);
    if (!/[\p{L}\p{N}]/u.test(text)) throw Error("cita_no_capturable");
    return { text, network: row.network, date: row.date };
  }
  // Identify a design independently of Chromium's PNG encoding. Recheck the
  // authorized original even on a cache hit, including changes to redaction.
  const design = (card:QuoteCard)=>digest(["quote-card-v1",s.study,locale,id,card]);
  async function existing(db:PoolClient, layout:string) {
    const result=await db.query<{key:string}>(`SELECT key FROM study_style_assets
      WHERE study_id=$1 AND kind='upload' AND mime='image/png'
        AND metadata->>'capture'=$2 AND metadata->>'design'=$3 LIMIT 1`,[s.study,id,layout]);
    return result.rows[0]?.key;
  }
  const {card,layout,cached}=await scoped(database,s,async (db,ctx)=>{
    const card=await current(db,ctx);
    const layout=design(card);
    return {card,layout,cached:await existing(db,layout)};
  });
  if (cached) return cached;
  // No database connection or lock is held while Chromium is running.
  const renders=pending.get(database) ?? new Map<string,Promise<Buffer>>();
  pending.set(database,renders);
  const rendering=renders.get(layout) ?? paint(card);
  renders.set(layout,rendering);
  try {
    const file=await rendering;
    return await scoped(database,s,async (db,ctx)=>{
      // Serialize competing writers on the immutable quote, then read the winner
      // in a fresh READ COMMITTED statement before inserting any bytes.
      await db.query(`SELECT ref_id FROM study_refs WHERE workspace_id=$1 AND brand_id=$2
        AND study_id=$3 AND ref_id=$4 AND kind='cita' FOR UPDATE`,[s.workspace,s.brand,s.study,id]);
      if (design(await current(db,ctx))!==layout) deny();
      return await existing(db,layout) ?? saveAsset(db,{studyId:s.study,actorId:s.actor},
        {file,kind:"upload",mime:"image/png",metadata:{capture:id,design:layout}});
    },true);
  } finally {
    if (renders.get(layout)===rendering) renders.delete(layout);
  }
}

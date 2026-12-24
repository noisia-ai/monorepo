import type { PoolClient } from "pg";
import { signalMentionKeptConditionSqlV1 } from "../signal-mention-attributes-store";
import { receivedImports } from "../signal-workspace-topics-serving";
import { conversationCut, focusLabels, mapAttributesJoin, voiceCut, type Filters } from "./data-corpus";
import { mentionPage } from "./data-mentions";
import { requireMap, scoped, unsupported, type Context, type Database, type StudyScope } from "./data-scope";

type Group = "mes" | "red" | "consulta";
type ReviewFilters = Filters & {
  app_o_lugar?: string; tienda?: string; texto?: string; estrellas?: number;
  vista?: "mes" | "resenas"; limite?: number; cursor?: string;
};

// Match the canonical population of corpus.total, without its comparison period.
async function population(db: PoolClient, s: StudyScope, map: string, ctx: Context, f: Filters) {
  const {timezone}=ctx;
  const conversation=conversationCut(ctx.currentMap!==map);
  const params: unknown[] = [s.workspace, map, timezone, f.periodo.from, f.periodo.to,
    f.red ?? null, f.idioma ?? null, f.pais ?? null];
  const bind = (value: unknown) => "$" + params.push(value);
  const voice = await voiceCut(db, s, map, f.voz, bind);
  const focus = signalMentionKeptConditionSqlV1({ country: "attr.country", category_focus: conversation.focus,
    names_category: "r.names_category" }, { category_focus: focusLabels(f.foco) });
  const from = `FROM signal_studio_roots r
    JOIN signal_mass_labeling_items item USING(workspace_id,root_id)
    ${mapAttributesJoin} ${conversation.join} ${voice.join}`;
  const where = `r.workspace_id=$1 AND item.map_id=$2 AND r.metrics AND r.llm
    AND ${conversation.where} AND ${voice.where} AND ${focus ?? "true"}
    AND r.published_at>=($4::date::timestamp AT TIME ZONE $3)
    AND r.published_at<(($5::date+1)::timestamp AT TIME ZONE $3)
    AND ($6::text IS NULL OR lower(r.platform)=lower($6)) AND ($7::text IS NULL OR r.lang=$7)
    AND ($8::text IS NULL OR attr.country=$8)`;
  return { params, bind, from, where };
}

type Bucket = { key: string; networks: string[] };
export type Engagement = Bucket & {
  interaction_posts: number; view_posts: number; interactions: number | null; views: number | null;
  reporting: string[]; public_interactions: string[]; public_views: string[];
};
type Sentiment = Bucket & { positive: number; neutral: number; negative: number };
export function readSignals<K extends "engagement" | "sentiment">(database: Database, s: StudyScope,
  f: Filters, group: Group, metric: K) {
  return scoped(database, s, async (db, ctx) => {
    const map = await requireMap(db, s, ctx);
    const { params, bind, from, where } = await population(db, s, map, ctx, f);
    const key = { mes: "to_char(r.published_at AT TIME ZONE $3,'YYYY-MM')",
      red: "coalesce(nullif(trim(r.platform),''),'Web')", consulta: "coalesce(q.source,'sin_consulta')" };
    if (!Object.hasOwn(key, group)) unsupported();
    // A canonical post can match multiple queries or several copies of the same query.
    const queries = group === "consulta" ? `LEFT JOIN LATERAL (
      SELECT DISTINCT coalesce(a.query_iteration_id,a.query_pack_id,a.import_batch_id)::text source
      FROM mentions m JOIN mention_query_sources a ON a.mention_id=m.id
      JOIN study_corpora corpus ON corpus.id=a.study_corpus_id AND corpus.brand_id=${bind(s.brand)}
      LEFT JOIN authorized_imports rights ON rights.id=a.import_batch_id AND rights.metrics AND rights.llm
      WHERE m.workspace_id=$1 AND m.canonical_mention_id=r.root_id
        AND (a.import_batch_id IS NULL OR rights.id IS NOT NULL)
    ) q ON true` : "";
    const engagement = metric === "engagement";
    // Keep network support per measure too. A visible monthly total does
    // not authorize naming a network with a single contributing post.
    const totals = engagement ? `, by_network AS (
        SELECT key,network,count(interactions) interaction_posts,count(views) view_posts,
          sum(interactions) interactions,sum(views) views FROM observations GROUP BY key,network
      ) SELECT key,array_agg(network ORDER BY network) networks,
        sum(interaction_posts)::int interaction_posts,sum(view_posts)::int view_posts,
        sum(interactions)::float8 interactions,sum(views)::float8 views,
        coalesce(array_agg(network ORDER BY network) FILTER(WHERE interaction_posts>0),'{}') reporting,
        coalesce(array_agg(network ORDER BY network) FILTER(WHERE interaction_posts>=5),'{}') public_interactions,
        coalesce(array_agg(network ORDER BY network) FILTER(WHERE view_posts>=5),'{}') public_views
        FROM by_network` :
      `SELECT key,array_agg(DISTINCT network ORDER BY network) networks,
        count(*) FILTER(WHERE score>0.2)::int positive,
        count(*) FILTER(WHERE score BETWEEN -0.2 AND 0.2)::int neutral,
        count(*) FILTER(WHERE score< -0.2)::int negative FROM observations`;
    const result = await db.query<K extends "engagement" ? Engagement : Sentiment>(`
      WITH ${queries ? receivedImports(true)+"," : ""} observations AS (
        SELECT ${key[group]} AS key,coalesce(nullif(trim(r.platform),''),'Web') network,
          r.interactions,r.views,r.sentiment_score score
        ${from} ${queries}
        WHERE ${where} AND ${engagement ? "(r.interactions IS NOT NULL OR r.views IS NOT NULL)" : "r.sentiment_score IS NOT NULL"}
      ) ${totals} GROUP BY key ORDER BY key LIMIT 201`, params);
    if (result.rows.length>200) throw Error("demasiadas_filas");
    return result.rows;
  });
}

type Review = { root: string; date: string; store: string; text: string; writer: string | null; stars: number | null };
type Month = { month: string; mentions: number; stars: number | null };
export function readReviews(database: Database, s: StudyScope, f: ReviewFilters) {
  return scoped(database, s, async (db, ctx) => {
    const map = await requireMap(db, s, ctx);
    const { params, bind, from, where } = await population(db, s, map, ctx, f);
    const { app_o_lugar, tienda, estrellas, texto } = f;
    if (estrellas!==undefined && (!Number.isInteger(estrellas) || estrellas<1 || estrellas>5)) unsupported();
    const title = bind(app_o_lugar ?? null), store = bind(tienda ?? null);
    const rating = bind(estrellas ?? null), text = bind(texto ?? null);
    // Resolve the same authorized observation as the monitoring facts before
    // filtering. A superseded import must never satisfy a star or store filter.
    const reviews = `WITH ${receivedImports(true)}, reviews AS (
      SELECT r.root_id root,r.published_at,(r.published_at AT TIME ZONE $3)::date AS local_day,
        coalesce(nullif(o.public_domain,''),nullif(o.platform,''),r.platform) store,
        CASE WHEN o.rating_value BETWEEN 1 AND 5 THEN o.rating_value END stars,
        m.text_clean body,m.source_author_label writer
      ${from}
      JOIN mentions m ON m.workspace_id=$1 AND m.id=r.root_id AND m.canonical_mention_id=m.id
      LEFT JOIN LATERAL (
        SELECT obs.platform,obs.public_domain,obs.provider_source_type,obs.provider_content_type,
          obs.provider_domain_category,obs.rating_value
        FROM signal_provider_mention_observations obs
        JOIN authorized_imports a ON a.id=obs.import_batch_id AND a.data_source_id=obs.data_source_id
          AND a.metrics AND a.llm AND a.evidence
          AND (obs.provenance_binding_id IS NULL OR obs.provenance_binding_id=a.provenance_binding_id)
          AND (obs.rights_definition_hash IS NULL OR obs.rights_definition_hash=a.rights_definition_hash)
        WHERE obs.workspace_id=$1 AND obs.mention_id=m.id
          AND obs.provider_record_key_hash='sha256:'||encode(sha256(convert_to(m.provider_record_id,'UTF8')),'hex')
          AND (obs.retention_until IS NULL OR obs.retention_until>now())
        ORDER BY (obs.import_batch_id=m.source_file_id) DESC,obs.observation_version DESC,obs.imported_at DESC,obs.id DESC LIMIT 1
      ) o ON true
      WHERE ${where} AND r.evidence AND r.text_valid AND item.text=m.text_clean
        AND EXISTS (SELECT FROM unnest(ARRAY[r.platform,m.platform,m.content_type,o.platform,
          o.provider_source_type,o.provider_content_type,o.provider_domain_category]) AS channel
          WHERE regexp_replace(lower(channel),'[ _-]','','g') IN
          ('review','reviews','ratings','reviewsites','resenas','reseñas','marketplace','marketplaces',
           'reviewsite','productreviews','appstorereviews','googleplayreviews','googlemapsreviews',
           'appstore','googleplay','googleplaystore','googlemaps','googlereviews','appreviews','trustpilot'))
        AND (${title}::text IS NULL OR strpos(lower(m.title),lower(${title}))>0)
        AND (${store}::text IS NULL OR lower(${store}) IN
          (lower(o.public_domain),lower(o.platform),lower(r.platform),lower(m.platform)))
        AND (${text}::text IS NULL OR strpos(lower(m.text_clean),lower(${text}))>0)
    ), matching AS (SELECT * FROM reviews WHERE ${rating}::int IS NULL OR stars=${rating})`;
    if (f.vista === "mes") {
      if (f.cursor || f.limite) unsupported();
      const result = await db.query<Month>(`${reviews} SELECT to_char(local_day,'YYYY-MM') AS month,
        count(*)::int mentions,CASE WHEN count(stars)>=5 THEN avg(stars)::float8 END stars FROM matching GROUP BY 1 ORDER BY 1 LIMIT 201`, params);
      if (result.rows.length>200) throw Error("demasiadas_filas");
      return { months: result.rows };
    }
    const limit = f.limite ?? 20;
    const { offset, next } = mentionPage(s, { ...f, limite: limit, orden: "fecha" }, "reviews:"+map);
    const result = await db.query<Review>(`${reviews} SELECT root,local_day::text AS date,store,stars::float8,
      left(body,2000) text,writer FROM matching ORDER BY published_at DESC,root LIMIT ${bind(limit+1)} OFFSET ${bind(offset)}`, params);
    return { items: result.rows.slice(0,limit), cursor: result.rows.length>limit ? next : undefined };
  });
}

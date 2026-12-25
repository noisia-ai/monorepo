import type { PoolClient } from "pg";
import { compileSignalListeningConfigurationV1, signalStudyCutIsScopedV1,
  signalCategoryLeavingDigestV1, type SignalCategoryBaseV1,type SignalListeningConfigurationV1,
  signalStudyMarketModeV1, SIGNAL_STUDY_PAGE_PATTERN_V1, signalStudyPageSqlV1,
  compileSignalStudyAxesV1, signalStudyCutMarketV1, signalStudyDirectionProbabilitySqlV1,
  signalStudyGroupUsesV1, studySubjects, signalStudyPositionDirectionSqlV1 } from "@noisia/query-engine";
import { signalListeningInternalsV1 as shared } from "../signal-listening-configuration";
import { SIGNAL_MENTION_PROVIDER_COUNTRY_SQL_V1,signalMentionCountrySqlV1,signalMentionBrandCountrySqlV1,
  signalMentionPageCountrySqlV1 } from "../signal-mention-country";
import { signalStudyRulesOfV1,readSignalStudyBrandMarketV1,type SignalStudyMarketLocalV1,type SignalStudyV1 } from "../signal-study";
import { projectStudyOutput } from "./forbidden";
import { deny, requireMap, scoped, unsupported, type Context, type Database, type StudyScope } from "./data-scope";

export type Counts = { up: number; down: number; tension: number };
export type Motive = ReturnType<typeof projectStudyOutput>["motives"][number];
export type Direction = keyof Counts;
type Axes = Pick<SignalStudyV1,"methodology"|"subject"|"cut"|"lexicon_revision"|"workspace_id"|"configuration_id"> &
  {pages:Record<string,string>|null;local:SignalStudyMarketLocalV1|null;
   configuration:SignalListeningConfigurationV1; kept:SignalCategoryBaseV1|null};

// Resolve the exact recorded questions without registering a question or starting a run.
// Every join is bound to the text the answer was obtained for.
async function marketFence(db:PoolClient,study:Axes,question:number|undefined,bind:(v:unknown)=>string) {
  const market=signalStudyCutMarketV1(study.cut);
  if (!market || signalStudyMarketModeV1(market)==="label") return {join:"",where:"true"};
  const brand=await readSignalStudyBrandMarketV1(db,study);
  const pattern=bind(SIGNAL_STUDY_PAGE_PATTERN_V1);
  const country=signalMentionCountrySqlV1({
    brand:brand && signalMentionBrandCountrySqlV1({workspace:"item.workspace_id",map:"item.map_id",
      question:bind(brand.question_id),countries:bind(JSON.stringify(brand.countries))}),
    provider:SIGNAL_MENTION_PROVIDER_COUNTRY_SQL_V1,
    page:signalMentionPageCountrySqlV1({pattern,pages:bind(JSON.stringify(study.pages ?? {}))}),
  });
  const join=`JOIN mentions mention ON mention.workspace_id=item.workspace_id AND mention.id=item.root_id
    LEFT JOIN signal_listening_answers market ON market.question_id=${bind(question ?? -1)}
      AND market.workspace_id=item.workspace_id AND market.root_id=item.root_id
      AND market.input_sha=decode(substr(item.input_digest,8),'hex')
    CROSS JOIN LATERAL (SELECT ${country} AS country) place`;
  let local="true";
  if (signalStudyMarketModeV1(market)==="chosen") {
    if (!study.local) unsupported("pais");
    const pages=bind(JSON.stringify(Object.fromEntries(study.local.pages.map(k=>[k,true]))));
    const terms=bind(study.local.terms);
    local=`(market.choice IS NOT DISTINCT FROM 'in_market' OR coalesce(${pages}::jsonb ? ${signalStudyPageSqlV1("mention.url",pattern)},false)
      OR (cardinality(${terms}::text[])>0 AND signal_mass_labeling_category_matches_v1(mention.text_clean,${terms}::text[])))`;
  }
  return {join,where:`(place.country=ANY(${bind(market.countries)}::text[]) OR (place.country IS NULL
    AND (market.choice IS DISTINCT FROM 'elsewhere' OR market.probability<${bind(market.elsewhere_min)}::real)
    AND ${local}))`};
}

export async function answerCut(db: PoolClient,s: StudyScope,bind: (v: unknown)=>string,withMotive: boolean, byBrand=false) {
  if (!s.study) deny();
  const study = (await db.query<Axes>(`SELECT st.methodology,st.subject,st.cut,st.lexicon_revision,
    st.workspace_id,st.configuration_id,st.state->'market_pages' pages,st.state->'market_local' local,
    st.state->'category_base' kept,c.configuration FROM signal_studies st
    JOIN signal_listening_configurations c ON c.workspace_id=st.workspace_id AND c.id=st.configuration_id
    WHERE st.id=$1 AND st.workspace_id=$2 AND st.status='completed'`,[s.study,s.workspace])).rows[0];
  if (!study) deny();
  const { methodology,subject,cut } = study;
  const axes = compileSignalStudyAxesV1(methodology,subject,signalStudyCutMarketV1(cut),cut.stance);
  const {base}=compileSignalListeningConfigurationV1(study.configuration);
  const ids = await shared.questionIds(db,s.workspace,[...Object.values(axes),base.voice,base.promotion].map(a=>a.question_digest));
  function answer(alias: string,question: { question_digest: string }) {
    const id = ids.get(question.question_digest);
    if (!id) unsupported("corte");
    return `JOIN signal_listening_answers ${alias} ON ${alias}.question_id=${bind(id)}
      AND ${alias}.workspace_id=item.workspace_id AND ${alias}.root_id=item.root_id
      AND ${alias}.input_sha=decode(substr(item.input_digest,8),'hex')`;
  }
  const market=await marketFence(db,study,axes.market && ids.get(axes.market.question_digest),bind);
  const rules = signalStudyRulesOfV1(study);
  const pair = cut.stance==="position" && methodology.position_direction && axes.opposition
    ? signalStudyPositionDirectionSqlV1(methodology.position_direction.line) : null;
  if (cut.stance==="position" && !pair) unsupported("direccion");
  const probability = pair?.probability ?? signalStudyDirectionProbabilitySqlV1(rules);
  const choice = pair?.choice ?? "direction.choice";
  const lexical = signalStudyCutIsScopedV1(cut)
    ? `JOIN signal_study_lexicon_matches lexical ON lexical.study_id=${bind(s.study)} AND lexical.root_id=item.root_id`
    : `JOIN signal_mass_labeling_category_matches lexical ON lexical.workspace_id=item.workspace_id
      AND lexical.root_id=item.root_id AND lexical.policy_revision=${bind(study.lexicon_revision)} AND lexical.matched`;
  const kept=study.kept;
  let keptFilter="true";
  if (cut.base==="category_not_passing") {
    if (!kept || kept.contract_version!=="signal-category-base-v1" ||
        signalCategoryLeavingDigestV1(kept.leaving_roots)!==kept.universe.leaving_digest) unsupported("corte");
    keptFilter=`NOT item.root_id=ANY(${bind(kept.leaving_roots)}::uuid[])`;
  }
  const voices=bind(JSON.stringify(cut.also_voices ?? {}));
  const joins = `${lexical} ${market.join}
    JOIN signal_mass_labeling_root_segments segment ON segment.map_id=item.map_id AND segment.root_id=item.root_id
    ${answer("speaker",base.voice)} ${answer("promotion",base.promotion)}
    ${answer("target",axes.target)} ${answer("usage",axes.use)}
    ${pair ? answer("support",axes.direction)+" "+answer("opposition",axes.opposition!) : answer("direction",axes.direction)}
    CROSS JOIN LATERAL (SELECT (${choice}) raw_direction,(${probability}) confidence) score
    ${withMotive ? `JOIN signal_study_motives motive ON motive.study_id=${bind(s.study)}
      JOIN signal_listening_answers membership ON membership.question_id=motive.question_id
        AND membership.workspace_id=item.workspace_id AND membership.root_id=item.root_id
        AND membership.input_sha=decode(substr(item.input_digest,8),'hex')
        AND membership.probability>=${bind(rules.motive_approval_min)}::real` : ""}`;
  // Mirror resolveSignalStudyAxesV1, including alternative inversion and category-as-product.
  // The worker normalizes named answers (e.g. competitor_brand_s02) with studyTarget.
  const named = methodology.named_targets ? studySubjects(subject).slice(1) : [];
  const choices = (role:string)=>bind([role,...named.map(({key})=>role+"_"+key)]);
  if (byBrand && !methodology.named_targets) unsupported();
  const targets=Object.fromEntries(named.flatMap(({key})=>
    [["competitor_brand_"+key,key],["competitor_as_product_"+key,key]]));
  const brand=byBrand ? `(${bind(JSON.stringify({own_brand:"s01",...targets}))}::jsonb->>target.choice)` : null;
  const targetFilter=brand ? brand+" IS NOT NULL" : `target.choice<>ALL(${choices("competitor_brand")}::text[])
    AND (target.choice<>ALL(${choices("competitor_as_product")}::text[]) OR ${bind(subject.kind==="category" && !!rules.competitor_as_category)}::boolean)
    AND (target.choice<>'alternative' OR ${bind(subject.kind==="alternative")}::boolean)`;
  const where = `NOT segment.hashtag_only AND ${keptFilter} AND ${market.where}
    AND (speaker.choice='individual' OR ${voices}::jsonb ? speaker.choice)
    AND promotion.probability<=coalesce((${voices}::jsonb->>speaker.choice)::real,${bind(cut.promotion_max)}::real)
    AND usage.choice=ANY(${bind(signalStudyGroupUsesV1(rules))}::text[])
    AND score.raw_direction IN ('trigger','barrier','mixed')
    AND score.confidence>=coalesce((${bind(JSON.stringify(rules.direction_min_probability_by ?? {}))}::jsonb->>score.raw_direction)::real,${bind(rules.direction_min_probability ?? 0)}::real)
    AND (${bind(cut.start_at)}::timestamptz IS NULL OR r.published_at>=${bind(cut.start_at)}::timestamptz)
    AND (${bind(cut.end_at)}::timestamptz IS NULL OR r.published_at<${bind(cut.end_at)}::timestamptz)
    AND ${targetFilter}`;
  const direction = `CASE WHEN score.raw_direction='mixed' THEN 'tension'
    WHEN score.raw_direction='trigger' ${subject.kind==="alternative" ? "OR (target.choice='category' AND usage.choice='literal')" : ""}
    THEN 'up' ELSE 'down' END`;
  return { joins,where,direction,brand,probability: withMotive ? "membership.probability" : "score.confidence" };
}

// Tool calls share the server-owned scope object, never a caller-supplied session ID.
// The roots are rebuilt with signal_studio_maps. Its row version also changes on
// rebuilds of the same map. Authorization and studioMap rights checks run on every call.
type PeriodSession = { scope: object; database: Database };
type Bounds = { first: string | null; last: string | null };
const periods = new WeakMap<object, { database: Database; key: string; bounds: Promise<Bounds> }>();

async function readBounds(db: PoolClient, s: StudyScope, ctx: Context, map: string): Promise<Bounds> {
  const counts = (await db.query<{ok: boolean; first: string|null; last: string|null}>(`SELECT
    bool_and(coalesce(r.metrics AND r.llm,false)) ok,
    min((r.published_at AT TIME ZONE $3)::date)::text first,max((r.published_at AT TIME ZONE $3)::date)::text last
    FROM signal_mass_labeling_items i LEFT JOIN signal_studio_roots r USING(workspace_id,root_id)
    WHERE i.workspace_id=$1 AND i.map_id=$2`,[s.workspace,map,ctx.timezone])).rows[0];
  if (!counts?.ok) deny();
  return { first: counts.first, last: counts.last };
}

async function mapPeriod(db: PoolClient, s: StudyScope, ctx: Context, session?: PeriodSession) {
  const map = await requireMap(db, s, ctx);
  const key = JSON.stringify([s.organization, s.brand, s.workspace, s.actor, s.study, map,
    ctx.mapVersion, ctx.timezone, ctx.start, ctx.end]);
  const hit = session && ctx.mapVersion ? periods.get(session.scope) : undefined;
  const pending = hit && hit.database === session?.database && hit.key === key
    ? hit.bounds : readBounds(db, s, ctx, map);
  if (session && ctx.mapVersion && pending !== hit?.bounds) {
    periods.set(session.scope, { database: session.database, key, bounds: pending });
    // Share concurrent reads, but never retain a denied or failed scan.
    void pending.catch(() => {
      if (periods.get(session.scope)?.bounds === pending) periods.delete(session.scope);
    });
  }
  const bounds = await pending;
  const from = ctx.start ?? bounds.first, to = ctx.end ?? bounds.last;
  if (!from || !to || from > to) unsupported("periodo");
  return { map, period: { from, to }, ...bounds };
}

export async function studyPeriod(db: PoolClient, s: StudyScope, ctx: Context, session?: PeriodSession) {
  if (!s.study) deny();
  // Explicit dates still need the session’s current root permissions.
  return (await mapPeriod(db, s, ctx, session)).period;
}

export async function readStudy(database: Database, s: StudyScope, monthly=false, periodScope?: object) {
  return scoped(database,s,async (db,ctx)=>{
    if (!s.study) deny();
    const {map,period,first,last}=await mapPeriod(db,s,ctx,periodScope && {scope:periodScope,database});
    const result = await db.query(`SELECT subject,output FROM signal_studies WHERE workspace_id=$1 AND id=$2 AND base_map_id=$3`,
      [s.workspace,ctx.measurement??s.study,map]);
    const output = projectStudyOutput(result.rows[0]?.output,result.rows[0]?.subject);
    // Local keys (m01, m02...) belong to the original edition. The worker
    // sorts by volume and can set aside a motive. Never compact a missing key.
    const positions=new Map<string,number>();
    if(ctx.measurement){
      const saved=await db.query<{key:string}>(`SELECT motive->>'motive_key' key FROM signal_studies st
        CROSS JOIN LATERAL jsonb_array_elements(st.output->'motives') WITH ORDINALITY m(motive,rank)
        WHERE st.workspace_id=$1 AND st.id=$2 ORDER BY rank`,[s.workspace,s.study]);
      saved.rows.forEach(({key},i)=>positions.set(key,i));
      for(const m of output.motives)if(!positions.has(m.key))positions.set(m.key,positions.size);
    }
    const series = new Map<string,(Counts & {month:string; mentions:number})[]>();
    if (monthly) {
      const params: unknown[] = [s.workspace,map];
      const cut = await answerCut(db,{...s,study:ctx.measurement??s.study},v=>"$"+params.push(v),true);
      const rows = await db.query<Counts & {key:string; month:string}>(`WITH members AS (
        SELECT motive.motive_key AS key,coalesce(to_char(r.published_at AT TIME ZONE 'UTC','YYYY-MM'),'unknown') AS month,
          ${cut.direction} AS movement FROM signal_mass_labeling_items item
        JOIN signal_studio_roots r USING(workspace_id,root_id) ${cut.joins}
        WHERE item.workspace_id=$1 AND item.map_id=$2 AND ${cut.where})
        SELECT key,month,count(*) FILTER(WHERE movement='up')::int AS up,
          count(*) FILTER(WHERE movement='down')::int AS down,count(*) FILTER(WHERE movement='tension')::int AS tension
        FROM members GROUP BY key,month`,params);
      // The worker keeps at most 36 months by volume. Reconstruct all months from
      // the same answers, checking every stored month and the full direction totals.
      const calendar=new Set<string>();
      // Only a collected interval can establish a zero. Keep explicit months
      // from the worker and all reconstructed observations below.
      const cursor=new Date(first && first>period.from?first:period.from);
      cursor.setUTCDate(1);
      const through=last && last<period.to?last:period.to;
      while (first && last && cursor.getTime()<=Date.parse(through)) {
        if (calendar.size>=200) throw Error("demasiadas_filas");
        calendar.add(cursor.toISOString().slice(0,7));
        cursor.setUTCMonth(cursor.getUTCMonth()+1);
      }
      for (const m of output.motives) {
        const cells=new Map(rows.rows.filter(row=>row.key===m.key).map(row=>[row.month,row]));
        const saved=new Map(m.by_month.map(b=>[b.key,b.mentions]));
        const months=new Set([...calendar,...cells.keys(),...saved.keys()]);
        const total={up:0,down:0,tension:0};
        series.set(m.key,[...months].sort().map(month=>{
          const {up,down,tension}=cells.get(month) ?? {up:0,down:0,tension:0};
          const mentions=up+down+tension;
          if (saved.has(month) && saved.get(month)!==mentions) unsupported("serie");
          total.up+=up; total.down+=down; total.tension+=tension;
          return {month,mentions,up,down,tension};
        }));
        if (total.up!==m.trigger || total.down!==m.barrier || total.tension!==m.tension ||
            total.up+total.down+total.tension!==m.mentions) unsupported("serie");
      }
    }
    return { ...output,series,period,positions };
  });
}

import { requireMap, scoped, unsupported, type Database, type StudyScope } from "./data-scope";
import { answerCut, type Counts } from "./data-study";
import { topicIndexOnMap } from "./data-topics";

type Dimension = "motivo" | "marca" | "topico" | "red" | "mes" | "pais" | "direccion";
type Cell = Counts & { x:string; y:string; mentions:number };
type Directory = Awaited<ReturnType<typeof topicIndexOnMap>>;

const memberships=`JOIN signal_mass_labeling_memberships_v1 topic
  ON topic.workspace_id=item.workspace_id AND topic.map_id=item.map_id AND topic.root_id=item.root_id AND topic.belongs`;
function survivor(directory:Directory,bind:(value:unknown)=>string) {
  if (!directory.merged.size) return "topic.concept_key";
  return `coalesce(${bind(JSON.stringify(Object.fromEntries(directory.merged)))}::jsonb->>topic.concept_key,topic.concept_key)`;
}
const tally=`count(DISTINCT root_id)::int mentions,
  count(DISTINCT root_id) FILTER(WHERE movement='up')::int up,
  count(DISTINCT root_id) FILTER(WHERE movement='down')::int down,
  count(DISTINCT root_id) FILTER(WHERE movement='tension')::int tension`;

// Keep the worker's published topic selection. Recount just the families it
// touches, including siblings below the floor or outside the motive's top six.
export function readTopicUnions(database:Database,s:StudyScope,keys:string[],motive?:string) {
  return scoped(database,s,async(db,ctx)=>{
    const map=await requireMap(db,s,ctx);
    const directory=await topicIndexOnMap(db,s,map);
    const {merged}=directory;
    const targets=new Set(merged.values());
    const wanted=new Set(keys.map(k=>merged.get(k) ?? k).filter(k=>targets.has(k)));
    const totals=new Map<string,Counts & {mentions:number}>();
    if (wanted.size) {
      const params:unknown[]=[s.workspace,map];
      const bind=(value:unknown)=>"$"+params.push(value);
      const cut=await answerCut(db,{...s,study:ctx.measurement??s.study},bind,motive!==undefined);
      const members=[...wanted];
      for (const [from,to] of merged) if (wanted.has(to)) members.push(from);
      const result=await db.query<Counts & {key:string;mentions:number}>(`WITH members AS (
        SELECT item.root_id,${survivor(directory,bind)} AS key,${cut.direction} AS movement
        FROM signal_mass_labeling_items item JOIN signal_studio_roots r USING(workspace_id,root_id)
        ${cut.joins} ${memberships}
        WHERE item.workspace_id=$1 AND item.map_id=$2 AND r.metrics AND r.llm AND ${cut.where}
          ${motive!==undefined?`AND motive.motive_key=${bind(motive)}`:""}
          AND topic.concept_key=ANY(${bind(members)}::text[])
      ) SELECT key,${tally} FROM members GROUP BY key`,params);
      for (const {key,...counts} of result.rows) totals.set(key,counts);
    }
    return {...directory,totals,wanted};
  });
}

// Both dimensions are server-owned expressions. Keep the exact worker cut,
// month (UTC), target and input digest even when other answers are cached.
export function readCross(database:Database,s:StudyScope,dimensions:[Dimension,Dimension]) {
  return scoped(database,s,async(db,ctx)=>{
    const map=await requireMap(db,s,ctx);
    const params:unknown[]=[s.workspace,map];
    const bind=(value:unknown)=>"$"+params.push(value);
    const cut=await answerCut(db,{...s,study:ctx.measurement??s.study},bind,dimensions.includes("motivo"),dimensions.includes("marca"));
    const fields:Record<Dimension,string>={
      motivo:"motive.motive_key",marca:cut.brand ?? "NULL",topico:"topic.concept_key",
      red:"coalesce(nullif(trim(r.platform),''),'unknown')",pais:"coalesce(attr.country,'ND')",
      mes:"coalesce(to_char(r.published_at AT TIME ZONE 'UTC','YYYY-MM'),'unknown')",
      direccion:cut.direction,
    };
    const [x,y]=dimensions;
    if (x===y || !Object.hasOwn(fields,x) || !Object.hasOwn(fields,y)) unsupported();
    // Apply the same editorial snapshot to the labels and to the 200-row limit.
    const directory=dimensions.includes("topico") ? await topicIndexOnMap(db,s,map) : undefined;
    if (directory) fields.topico=survivor(directory,bind);
    // Validate frozen figures in the original key space, even when several
    // overlapping topics now share a label. Never expose these extra rows.
    const checkOriginal=directory?.merged.size && !dimensions.includes("marca");
    const originalX=x==="topico"?"raw":x==="motivo"?"x":"''::text";
    const originalY=y==="topico"?"raw":y==="motivo"?"y":"''::text";
    // Use the same map-bound attribute as readMentionCut. It materializes
    // signalMentionCountrySqlV1 (brand, provider, page) for this exact map.
    const countries=dimensions.includes("pais") ? `JOIN signal_mass_labeling_root_attributes attr
      ON attr.workspace_id=item.workspace_id AND attr.map_id=item.map_id AND attr.root_id=item.root_id` : "";
    const result=await db.query<Cell & {original:boolean}>(`WITH pairs AS (
      SELECT item.root_id,${fields[x]} AS x,${fields[y]} AS y,${cut.direction} AS movement
        ${checkOriginal?",topic.concept_key AS raw":""}
      FROM signal_mass_labeling_items item JOIN signal_studio_roots r USING(workspace_id,root_id)
      ${cut.joins} ${directory?memberships:""} ${countries}
      WHERE item.workspace_id=$1 AND item.map_id=$2 AND r.metrics AND r.llm AND ${cut.where}
    ) (SELECT false AS original,x,y,${tally} FROM pairs GROUP BY x,y ORDER BY x,y LIMIT 201)
    ${checkOriginal?`UNION ALL SELECT true,${originalX},${originalY},${tally}
      FROM pairs GROUP BY 2,3`:""}`,params);
    const cells=result.rows.filter(r=>!r.original);
    if (cells.length>200) throw Error("demasiadas_filas");
    return {cells,directory,original:checkOriginal?result.rows.filter(r=>r.original):cells};
  });
}

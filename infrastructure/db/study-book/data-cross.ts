import { requireMap, scoped, unsupported, type Database, type StudyScope } from "./data-scope";
import { answerCut, type Counts } from "./data-study";
import { topicIndexOnMap } from "./data-topics";

type Dimension = "motivo" | "marca" | "topico" | "red" | "mes" | "pais" | "direccion";
type Cell = Counts & { x:string; y:string; mentions:number };

// Both dimensions are server-owned expressions. Keep the exact worker cut,
// month (UTC), target and input digest even when other answers are cached.
export function readCross(database:Database,s:StudyScope,dimensions:[Dimension,Dimension]) {
  return scoped(database,s,async(db,ctx)=>{
    const map=await requireMap(db,s,ctx);
    const params:unknown[]=[s.workspace,map];
    const bind=(value:unknown)=>"$"+params.push(value);
    const cut=await answerCut(db,s,bind,dimensions.includes("motivo"),dimensions.includes("marca"));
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
    const topics=directory ? `JOIN signal_mass_labeling_memberships_v1 topic
      ON topic.workspace_id=item.workspace_id AND topic.map_id=item.map_id AND topic.root_id=item.root_id AND topic.belongs
      AND topic.concept_key<>ALL(${bind([...directory.retired])}::text[])` : "";
    // Use the same map-bound attribute as readMentionCut. It materializes
    // signalMentionCountrySqlV1 (brand, provider, page) for this exact map.
    const countries=dimensions.includes("pais") ? `JOIN signal_mass_labeling_root_attributes attr
      ON attr.workspace_id=item.workspace_id AND attr.map_id=item.map_id AND attr.root_id=item.root_id` : "";
    const result=await db.query<Cell>(`WITH pairs AS (
      SELECT DISTINCT item.root_id,${fields[x]} AS x,${fields[y]} AS y,${cut.direction} AS movement
      FROM signal_mass_labeling_items item JOIN signal_studio_roots r USING(workspace_id,root_id)
      ${cut.joins} ${topics} ${countries}
      WHERE item.workspace_id=$1 AND item.map_id=$2 AND r.metrics AND r.llm AND ${cut.where}
    ) SELECT x,y,count(*)::int mentions,count(*) FILTER(WHERE movement='up')::int up,
      count(*) FILTER(WHERE movement='down')::int down,count(*) FILTER(WHERE movement='tension')::int tension
      FROM pairs GROUP BY x,y ORDER BY x,y LIMIT 201`,params);
    if (result.rows.length>200) throw Error("demasiadas_filas");
    return {cells:result.rows,directory};
  });
}

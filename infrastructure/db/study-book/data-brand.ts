import { deny, scoped, type Database, type StudyScope } from "./data-scope";

export function readBrand(db: Database,s: StudyScope) {
  return scoped(db,s,async client=>{
    const brand = await client.query<{industry:string|null; competitors:string[]}>(`SELECT b.industry,
      ARRAY(SELECT seed.canonical_name FROM competitors c JOIN brand_seeds seed ON seed.id=c.competitor_brand_seed_id
        WHERE c.brand_id=b.id AND c.status='current' AND c.effective_from<=now()
          AND (c.effective_to IS NULL OR c.effective_to>now()) ORDER BY c.priority,seed.canonical_name LIMIT 201) competitors
      FROM brands b WHERE b.id=$1 AND b.organization_id=$2`,[s.brand,s.organization]);
    return brand.rows[0] ?? deny();
  });
}
type Template = {key:string; version:number; fields:string[]};
export function readPlan(db: Database,s: StudyScope,templates: Template[]) {
  return scoped(db,s,async client=>{
    if (!s.study) deny();
    const row = (await client.query<{sample:boolean;questions:string[]|null; answers:Record<string,string|string[]>}>(`SELECT
      NOT EXISTS (
        SELECT FROM brand_engagement_studies l
        JOIN brand_engagements e ON e.id=l.engagement_id AND e.brand_id=$2 AND e.status<>'archived'
        JOIN brand_engagement_brief_revisions b ON b.engagement_id=e.id AND b.revision=l.brief_revision
        WHERE l.study_id=st.id AND b.answers->>'commercial_terms'='paid'
      ) AS sample,
      st.methodology#>'{author,brief,questions}' questions, coalesce((
        SELECT jsonb_object_agg(k,v ORDER BY l.brief_revision,l.engagement_id) FROM brand_engagement_studies l
        JOIN brand_engagements e ON e.id=l.engagement_id AND e.brand_id=$2 AND e.status<>'archived'
        JOIN brand_engagement_brief_revisions b ON b.engagement_id=e.id AND b.revision=l.brief_revision
        JOIN jsonb_to_recordset($4::jsonb) t(key text,version int,fields text[])
          ON t.key=b.template_key AND t.version=b.template_version
        CROSS JOIN LATERAL jsonb_each(b.answers) a(k,v)
        WHERE l.study_id=st.id AND k=ANY(t.fields) AND k NOT IN ('commercial_terms','filled_by')
      ),'{}'::jsonb) answers FROM signal_studies st WHERE st.workspace_id=$1 AND st.id=$3`,
      [s.workspace,s.brand,s.study,JSON.stringify(templates)])).rows[0];
    return row ?? deny();
  });
}

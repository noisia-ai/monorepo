import { marketLanguage, type StudyLanguage } from "./language";
import { studyReadLimits } from "../study-read-limits";
import { createHash } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import type { PublicationScope } from "../study-publication";
import { authorized } from "../study-revisions";
import { studyMapReady } from "./study-map";

export type Database = Pick<Pool,"connect">;
export type StudyScope = PublicationScope & { study?: string; token?: string; update?:string };
export type Context = {
  language?:StudyLanguage; market?:string[]; name: string; countries: string[]; timezone: string; today: string;
  measurement?:string; currentMap: string | null; mapVersion?: string | null; map: string | null; start: string | null; end: string | null;
};
export function deny(): never { throw Error("acceso_denegado"); }
type Filter = "periodo"|"pais"|"foco"|"red"|"voz"|"idioma"|"marca"|"agrupar_por"|"motivo"|"topico"|
  "direccion"|"orden"|"limite"|"cursor"|"corte"|"serie";
export class UnsupportedFilter extends Error {
  constructor(readonly filter:Filter) { super("filtro_no_disponible"); }
}
export function unsupported(filter:Filter="corte"): never { throw new UnsupportedFilter(filter); }

// A publication grants access to a frozen edition, never to the working inputs.
export async function authorizeStudyScope(db: PoolClient, s: StudyScope, lock = false): Promise<Context> {
  if (!s.workspace || !s.brand || !s.actor || !s.organization || !await authorized(db,s,false,lock)) deny();
  if (!s.team) {
    if (!s.study || !s.token) deny();
    const grant = await db.query(`SELECT FROM study_example_publications p
      JOIN study_revisions r ON r.id=p.revision_id AND r.workspace_id=p.workspace_id
      JOIN study_example_links l ON l.publication_id=p.id
      JOIN user_brand_access a ON a.id=l.access_id AND a.user_id=l.recipient_id AND a.brand_id=p.brand_id
      WHERE p.workspace_id=$1 AND p.brand_id=$2 AND p.organization_id=$3 AND r.study_id=$4 AND l.recipient_id=$5
        AND p.withdrawn_at IS NULL AND l.revoked_at IS NULL AND l.expires_at>clock_timestamp()
        AND a.revoked_at IS NULL AND a.granted_at=l.granted_at AND l.digest=$6`,
      [s.workspace,s.brand,s.organization,s.study,s.actor,createHash("sha256").update(s.token).digest("hex")]);
    if (!grant.rowCount) deny();
  }
  const row = (await db.query<Context>(`SELECT coalesce(nullif(b.display_name,''),b.name) name,
    coalesce(b.countries,'{}') countries,w.timezone,(now() AT TIME ZONE w.timezone)::date::text today,
    (sm.xmin::text || ':' || sm.ctid::text) AS "mapVersion",
    measured.id measurement,sm.map_id "currentMap",coalesce(measured.base_map_id,st.base_map_id,sm.map_id) map,st.cut#>'{market,countries}' market,
    coalesce(st.cut->>'language',
      (SELECT u.language FROM study_agent_units u WHERE u.workspace_id=w.id AND u.study_id=st.id ORDER BY u.started_at,u.key LIMIT 1),
      (SELECT rev.document#>>'{edition,language}' FROM study_spec_revisions rev
        WHERE rev.workspace_id=w.id AND rev.study_id=st.id ORDER BY rev.revision DESC LIMIT 1)) language,
    ((coalesce(measured.cut,st.cut)->>'start_at')::timestamptz AT TIME ZONE w.timezone)::date::text AS start,
    (((coalesce(measured.cut,st.cut)->>'end_at')::timestamptz - interval '1 microsecond') AT TIME ZONE w.timezone)::date::text AS "end"
    FROM signal_workspaces w JOIN brands b ON b.id=w.brand_id AND b.organization_id=w.organization_id
    LEFT JOIN signal_studio_maps sm ON sm.workspace_id=w.id
    LEFT JOIN signal_studies st ON st.workspace_id=w.id AND st.id=$4 AND st.status='completed'
      AND st.step='published' AND st.output IS NOT NULL AND NOT st.receipt ? 'discarded'
      AND NOT st.receipt ? 'edition_of'
    LEFT JOIN LATERAL (
      SELECT u.measurement_id FROM study_edition_updates u
      WHERE u.workspace_id=w.id AND u.study_id=st.id AND
        (($5::uuid IS NULL AND u.state='ready') OR (u.measurement_id=$5 AND u.state='editing' AND u.actor_id=$6))
      ORDER BY u.base_revision DESC LIMIT 1
    ) edition ON true
    LEFT JOIN signal_studies measured ON measured.workspace_id=w.id AND measured.id=edition.measurement_id
      AND measured.status='completed' AND measured.step='published' AND measured.output IS NOT NULL
      AND NOT measured.receipt ? 'discarded'
    WHERE ($5::uuid IS NULL OR measured.id=$5) AND (edition.measurement_id IS NULL OR measured.id IS NOT NULL)
      AND w.id=$1 AND b.id=$2 AND w.organization_id=$3 AND ($4::uuid IS NULL OR st.id IS NOT NULL)`,
    [s.workspace,s.brand,s.organization,s.study ?? null,s.update ?? null,s.actor])).rows[0];
  if (!row) deny();
  if (s.study && row.language!=="es-MX" && row.language!=="en-US") row.language=marketLanguage(row.market ?? row.countries);
  return row;
}

export async function requireMap(db: PoolClient,s: StudyScope,ctx: Context) {
  if (!ctx.map || !await studyMapReady(db,s.workspace,ctx.map,ctx.currentMap,!!s.study)) deny();
  return ctx.map;
}

export async function scoped<T>(database: Database, s: StudyScope,
  work: (db: PoolClient, ctx: Context) => Promise<T>, writingRefs = false): Promise<T> {
  if (!s.team) deny();
  const db = await database.connect();
  try {
    await db.query(writingRefs ? "BEGIN" : "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    await db.query(studyReadLimits);
    const value = await work(db,await authorizeStudyScope(db,s,writingRefs));
    await db.query("COMMIT");
    return value;
  } catch (e) {
    await db.query("ROLLBACK");
    throw e;
  } finally { db.release(); }
}

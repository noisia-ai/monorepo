import { isDeepStrictEqual } from "node:util";
import type { Pool, PoolClient } from "pg";
import { NOISIA_TEAM_ROLES_SQL_V1 } from "../brand-common";

export type StyleScope = {
  actorId: string;
  organizationId?: string;
  brandId?: string;
  studyId?: string;
  workspaceId?: string;
};
export type Level = "noisia" | "organization" | "brand" | "study";
export type LayerRow = {
  id: string;
  scope: Level;
  revision: number;
  tokens: Record<string, unknown>;
  rules: unknown[];
  locks: string[];
  reason: string;
  created_at: Date;
  hits: Record<string, string>;
};
export type ChildRow = LayerRow & {
  organization_id: string;
  brand_id: string | null;
  study_id: string | null;
  brand_name: string | null;
};
export type Store = Pick<Pool, "connect">;

export async function styleTransaction<T>(
  pool: Store,
  s: StyleScope,
  run: (db: PoolClient, admin: boolean) => Promise<T>,
  paid = false,
  adminOnly = false,
) {
  const db = await pool.connect();
  try {
    await db.query("BEGIN");
    const forbidden = new Error("study_forbidden");
    const user = await db.query(
      `SELECT primary_role FROM users WHERE id=$1 AND user_type='noisia_internal'
      AND status='active' AND primary_role IN (${NOISIA_TEAM_ROLES_SQL_V1}) FOR SHARE`,
      [s.actorId],
    );
    if (!user.rowCount) throw forbidden;
    const admin = user.rows[0].primary_role === "noisia_admin";
    if (adminOnly && !admin) throw forbidden;
    if (!s.brandId) {
      if (s.organizationId || s.studyId || s.workspaceId || !admin) throw forbidden;
    } else {
      if (
        !s.organizationId ||
        !(
          await db.query(
            `SELECT FROM brands b JOIN organizations o ON b.organization_id=o.id
          WHERE b.id=$1 AND o.id=$2 AND o.status='active' FOR SHARE OF b,o`,
            [s.brandId, s.organizationId],
          )
        ).rowCount
      )
        throw forbidden;
      if (s.studyId || s.workspaceId) {
        const { authorized } = await import("../study-revisions");
        const match = await db.query(
          `SELECT w.id FROM signal_workspaces w WHERE w.brand_id=$1 AND w.organization_id=$2
          AND ($3::uuid IS NULL OR w.id=$3) AND ($4::uuid IS NULL OR EXISTS
           (SELECT FROM signal_studies WHERE workspace_id=w.id AND id=$4)) FOR SHARE`,
          [s.brandId, s.organizationId, s.workspaceId, s.studyId],
        );
        if (
          match.rowCount !== 1 ||
          !(await authorized(
            db,
            {
              workspace: match.rows[0].id,
              organization: s.organizationId,
              actor: s.actorId,
              brand: s.brandId,
              team: true,
            },
            paid,
          ))
        )
          throw forbidden;
      }
    }
    const output = await run(db, admin);
    await db.query("COMMIT");
    return output;
  } catch (error) {
    await db.query("ROLLBACK");
    throw error;
  } finally {
    db.release();
  }
}

export async function layerRows(db: PoolClient, s: StyleScope, history = false) {
  return (
    await db.query<LayerRow>(
      `WITH scoped AS (
      SELECT *,row_number() OVER (PARTITION BY scope ORDER BY revision DESC) position
      FROM study_style_layers WHERE (scope='noisia' OR (organization_id=$1 AND (scope='organization'
        OR (brand_id=$2 AND (scope='brand' OR study_id=$3))))))
    SELECT l.*, coalesce((SELECT jsonb_object_agg(rule_id,last_hit) FROM (
      SELECT h.rule_id,max(h.last_hit) last_hit FROM scoped previous
      JOIN study_rule_hits h ON h.layer_id=previous.id
      CROSS JOIN LATERAL jsonb_array_elements(previous.rules) original
      WHERE l.position=1 AND previous.scope=l.scope AND original->>'id'=h.rule_id
        AND EXISTS(SELECT FROM jsonb_array_elements(l.rules) current_rule WHERE current_rule=original)
      GROUP BY h.rule_id
    ) active_hits),'{}') hits
    FROM scoped l WHERE position <= $4 ORDER BY array_position(ARRAY['noisia','organization','brand','study'],scope),revision DESC`,
      [s.organizationId, s.brandId, s.studyId, history ? 50 : 1],
    )
  ).rows;
}

// Called under the parent's exclusive advisory lock. Only explicit overrides
// can change contrast, so uncustomized brands need no separate resolution.
export async function descendantLayers(db: PoolClient, s: StyleScope, level: Level) {
  if (level === "study") return [];
  const organizationId = level === "noisia" ? null : s.organizationId;
  const brandId = level === "brand" ? s.brandId : null;
  if ((level !== "noisia" && !organizationId) || (level === "brand" && !brandId)) throw Error("study_forbidden");
  return (
    await db.query<ChildRow>(
      `SELECT l.*, '{}'::jsonb AS hits, coalesce(b.name,(
      SELECT name FROM brands WHERE organization_id=l.organization_id ORDER BY id LIMIT 1)) brand_name
     FROM (SELECT DISTINCT ON (scope,organization_id,brand_id,study_id) *
       FROM study_style_layers WHERE scope<>'noisia'
        AND ($1::uuid IS NULL OR (organization_id=$1 AND scope<>'organization'))
        AND ($2::uuid IS NULL OR (brand_id=$2 AND scope='study'))
       ORDER BY scope,organization_id,brand_id,study_id,revision DESC) l
     LEFT JOIN brands b ON b.id=l.brand_id AND b.organization_id=l.organization_id
     ORDER BY array_position(ARRAY['organization','brand','study'],l.scope),l.id`,
      [organizationId, brandId],
    )
  ).rows;
}

function pinnedLayers(rows: LayerRow[]) {
  const locked = new Set<string>();
  const layers = rows.flatMap(({ tokens, locks, revision }) => {
    const values: Record<string, unknown> = {};
    if (!locked.has("logo") && tokens.logo) values.logo = tokens.logo === "noisia" ? "noisia" : "faro";
    for (const field of ["accent", "icons"]) if (!locked.has(field) && tokens[field]) values[field] = tokens[field];
    locks.forEach((k) => locked.add(k));
    if (locked.has("palette") || locked.has("palette.series")) locked.add("accent");
    return Object.keys(values).length ? [{ revision, values }] : [];
  });
  return { layers, locked };
}
export function legacyLayers(rows: LayerRow[]) {
  const { layers } = pinnedLayers(rows);
  // The pinned schema allows two inherited revisions and one edition override.
  if (layers.length <= 2) return layers;
  return [
    { revision: layers.at(-2)!.revision, values: Object.assign({}, ...layers.slice(0, -1).map((l) => l.values)) },
    layers.at(-1)!,
  ];
}

async function lockPath(db: PoolClient, s: StyleScope, depth: number, write: boolean) {
  const ids = [null, s.organizationId, s.brandId, s.studyId];
  for (let i = 0; i <= depth; i++) {
    const lock = write && i === depth ? "pg_advisory_xact_lock" : "pg_advisory_xact_lock_shared";
    await db.query("SELECT " + lock + "(hashtextextended($1,0))", ["study-style:" + i + ":" + ids[i]]);
  }
}

// Re-read at the write boundary. The editor's earlier read cannot authorize an override.
export async function pinnedThemeAllowed(
  db: PoolClient,
  scope: { actor: string; organization: string; brand: string },
  studyId: string,
  version: { document: unknown; manifest: Record<string, unknown> },
) {
  const s = { actorId: scope.actor, organizationId: scope.organization, brandId: scope.brand, studyId };
  await lockPath(db, s, 3, false);
  const { layers, locked } = pinnedLayers(await layerRows(db, s));
  const expected: Record<string, unknown> = { logo: "noisia", icons: "research", accent: "teal" };
  for (const l of layers) Object.assign(expected, l.values);
  const doc = version.document as { accent?: unknown; theme?: { logo?: unknown; icons?: unknown } } | null;
  const submitted = { logo: doc?.theme?.logo ?? "noisia", icons: doc?.theme?.icons ?? "research", accent: doc?.accent };
  const rendered = version.manifest.theme as Record<string, unknown> | undefined;
  return (["logo", "icons", "accent"] as const).every(
    (key) => !locked.has(key) || (submitted[key] === expected[key] && rendered?.[key] === expected[key]),
  );
}

// Keep the pinned edition's three choices within migration 0338's catalog.
// The caller can only update these choices, never replace rules or remove locks.
export function legacyRevision(rows: LayerRow[], level: "brand" | "organization", settings: unknown) {
  if (!settings || typeof settings !== "object" || Array.isArray(settings) || !Object.keys(settings).length)
    throw Error("invalid_theme");
  const current = rows.find((row) => row.scope === level);
  const tokens = { ...current?.tokens };
  const locks = new Set(
    rows
      .filter((row) => row.scope === "noisia" || (level === "brand" && row.scope === "organization"))
      .flatMap((row) => row.locks),
  );
  for (const [key, value] of Object.entries(settings)) {
    if (locks.has(key)) throw Error("locked");
    switch (key) {
      case "logo":
        if (value !== "noisia" && value !== "faro") throw Error("invalid_theme");
        tokens.logo = value === "faro" ? "ninguno" : "noisia";
        if (value === "faro") {
          if (locks.has("firma")) throw Error("locked");
          tokens.firma = "";
        } else if (tokens.legacyLogo === "faro" && tokens.firma === "") {
          if (locks.has("firma")) throw Error("locked");
          delete tokens.firma;
        }
        tokens.legacyLogo = value;
        break;
      case "accent":
        if (value !== "ink" && value !== "teal") throw Error("invalid_theme");
        if (locks.has("palette") || locks.has("palette.series")) throw Error("locked");
        tokens.accent = value;
        break;
      case "icons":
        if (value !== "delivery" && value !== "research") throw Error("invalid_theme");
        tokens.icons = value;
        break;
      default:
        throw Error("invalid_theme");
    }
  }
  return { tokens, locks: current?.locks ?? [], rules: current?.rules ?? [], reason: "Updated study theme" };
}

// Call before deciding whether an approval needs a revision or only new evidence.
export async function lockLayer(db: PoolClient, s: StyleScope, level: Level) {
  if ((level === "noisia") !== !s.brandId || (level === "study") !== !!s.studyId) throw Error("study_forbidden");
  const depth = ["noisia", "organization", "brand", "study"].indexOf(level);
  if (depth < 0) throw Error("study_forbidden");
  await lockPath(db, s, depth, true);
  return depth;
}

export async function saveRevision(
  db: PoolClient,
  s: StyleScope,
  level: Level,
  expected: number,
  build: (latest: LayerRow[]) => Pick<LayerRow, "tokens" | "rules" | "locks" | "reason">,
) {
  const depth = await lockLayer(db, s, level);
  const latest = await layerRows(db, s);
  if ((latest.find((l) => l.scope === level)?.revision ?? 0) !== expected) throw Error("theme_changed");
  const next = build(latest);
  const previous = latest.find((l) => l.scope === level);
  // Also guard restores and direct database callers. A token-only edit keeps the same policy.
  if (
    (level === "organization" ||
      level === "noisia" ||
      !isDeepStrictEqual(next.rules, previous?.rules ?? []) ||
      !isDeepStrictEqual(next.locks, previous?.locks ?? [])) &&
    !(
      await db.query(
        `SELECT FROM users WHERE id=$1 AND primary_role='noisia_admin'
        AND user_type='noisia_internal' AND status='active' FOR SHARE`,
        [s.actorId],
      )
    ).rowCount
  )
    throw Error("study_forbidden");
  for (const key of [next.tokens.logo, next.tokens.co_brand]) {
    if (typeof key !== "string" || !key.startsWith("a_")) continue;
    if (
      !s.brandId ||
      !(
        await db.query(
          `SELECT FROM brand_logo_assets a JOIN brands b ON b.id=a.brand_id
      WHERE b.organization_id=$1 AND ($2::boolean OR b.id=$3) AND left(encode(a.sha256,'hex'),12)=$4`,
          [s.organizationId, level === "organization", s.brandId, key.slice(2)],
        )
      ).rowCount
    )
      throw Error("logo_not_approved");
  }
  await db.query(
    `INSERT INTO study_style_layers(scope,organization_id,brand_id,study_id,revision,tokens,rules,locks,reason,created_by)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
    [
      level,
      s.organizationId,
      depth >= 2 ? s.brandId : null,
      s.studyId,
      expected + 1,
      JSON.stringify(next.tokens),
      JSON.stringify(next.rules),
      next.locks,
      next.reason,
      s.actorId,
    ],
  );
  return expected + 1;
}

// Update the exact revision that produced a finding, even if a new revision has since been saved.
export async function recordRuleHits(pool: Store, s: StyleScope, items: { layer: string; rule: string }[]) {
  if (!items.length) return;
  await styleTransaction(pool, s, async (db) => {
    await db.query(
      `INSERT INTO study_rule_hits(layer_id,rule_id)
      SELECT l.id,hit.rule FROM jsonb_to_recordset($1) AS hit(layer uuid,rule text)
        JOIN study_style_layers l ON l.id=hit.layer
      WHERE (l.organization_id IS NULL OR l.organization_id=$2)
        AND (l.brand_id IS NULL OR l.brand_id=$3) AND (l.study_id IS NULL OR l.study_id=$4)
        AND EXISTS(SELECT FROM jsonb_array_elements(l.rules) r WHERE r->>'id'=hit.rule)
      ON CONFLICT(layer_id,rule_id) DO UPDATE SET last_hit=clock_timestamp()`,
      [JSON.stringify(items), s.organizationId, s.brandId, s.studyId],
    );
  });
}

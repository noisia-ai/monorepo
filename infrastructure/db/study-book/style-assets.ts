import { createHash } from "node:crypto";
import type { PoolClient } from "pg";
import { attemptPrefix, scenePurchaseLimit, scenesAtCreation } from "./style-history";
import { trackUpload } from "../agent-platform";
import { styleTransaction, type Store, type StyleScope } from "./style-layers";

type Kind = "upload" | "photo" | "background" | "icon" | "candidate" | "proposal";
type Asset = { file: Buffer; kind: Kind; mime: string; metadata: Record<string, unknown> };
export function assetKey(s: StyleScope, { kind, file, metadata }: Asset) {
  if (!s.studyId) throw Error("study_required");
  return (
    "a_" +
    createHash("sha256")
      .update(s.studyId)
      .update(kind)
      .update(file)
      .update(JSON.stringify(metadata))
      .digest("hex")
      .slice(0, 12)
  );
}
export async function saveAsset(db: PoolClient, s: StyleScope, asset: Asset) {
  const key = assetKey(s, asset);
  const { kind, mime, file, metadata } = asset;
  const inserted = await db.query(
    `INSERT INTO study_style_assets(study_id,key,kind,mime,file,metadata) VALUES($1,$2,$3,$4,$5,$6)
    ON CONFLICT(study_id,key) DO NOTHING`,
    [s.studyId, key, kind, mime, file, JSON.stringify(metadata)],
  );
  if (inserted.rowCount && kind === "upload" && typeof metadata.remoteFile === "string")
    await trackUpload({ query: db.query.bind(db), connect: async () => db }, metadata.remoteFile);
  return key;
}
export async function getAsset(db: PoolClient, s: StyleScope, key: string) {
  const [row] = (
    await db.query<Asset>(
      `SELECT file,mime,kind,metadata FROM study_style_assets WHERE study_id=$1 AND key=$2
    AND kind IN ('background','icon','photo','upload') AND NOT metadata ? 'sealedLogo'`,
      [s.studyId, key],
    )
  ).rows;
  if (row) return "data:" + row.mime + ";base64," + row.file.toString("base64");
  return approvedLogo(db, s, key);
}
async function approvedFile(db: PoolClient, s: StyleScope, key: string) {
  const [row] = (
    await db.query<{ file: Buffer; hash: string }>(
      `SELECT a.file,encode(a.sha256,'hex') hash FROM brand_logo_assets a JOIN brands b ON a.brand_id=b.id
    WHERE left(encode(a.sha256,'hex'),12)=$1 AND b.organization_id=$2 AND (a.brand_id=$3 OR EXISTS (
      SELECT FROM (SELECT tokens FROM study_style_layers WHERE scope='organization' AND organization_id=$2
        ORDER BY revision DESC LIMIT 1) t WHERE 'a_'||$1 IN (tokens->>'logo',tokens->>'co_brand')))
    LIMIT 1`,
      [key.slice(2), s.organizationId, s.brandId],
    )
  ).rows;
  if (!row) throw Error("asset_missing");
  return row;
}
export async function approvedLogo(db: PoolClient, s: StyleScope, key: string) {
  return "data:image/svg+xml;base64," + (await approvedFile(db, s, key)).file.toString("base64");
}
// Approval is checked before the cache lookup, even on a hit. Never expose
// cached derivatives through the agent's generic asset lookup.
export async function logoPng(pool: Store, s: StyleScope, key: string, paint: (svg: string) => Promise<Buffer>) {
  const { file, hash, cacheKey, cached } = await styleTransaction(pool, s, async (db) => {
    const { file, hash } = await approvedFile(db, s, key);
    const cacheKey =
      "a_" +
      createHash("sha256")
        .update("sealed-logo:" + hash)
        .digest("hex")
        .slice(0, 12);
    const cached = await db.query<{ file: Buffer }>(
      `SELECT a.file FROM study_style_assets a
      JOIN signal_studies st ON st.id=a.study_id JOIN signal_workspaces w ON w.id=st.workspace_id
      WHERE w.brand_id=$1 AND w.organization_id=$2 AND a.key=$3 AND a.kind='icon' AND a.mime='image/png'
        AND a.metadata->>'sealedLogo'=$4 LIMIT 1`,
      [s.brandId, s.organizationId, cacheKey, hash],
    );
    return { file, hash, cacheKey, cached: cached.rows[0]?.file };
  });
  if (cached) return cached;

  // Chromium must never hold a connection or a transaction lock. Concurrent
  // callers share the render by hash. Recheck approval after the wait.
  const png = await paint("data:image/svg+xml;base64," + file.toString("base64"));
  return styleTransaction(pool, s, async (db) => {
    if ((await approvedFile(db, s, key)).hash !== hash) throw Error("asset_missing");
    if (!s.studyId) return png;
    await db.query("SAVEPOINT logo_cache");
    try {
      await db.query(
        `INSERT INTO study_style_assets(study_id,key,kind,mime,file,metadata)
         VALUES($1,$2,'icon','image/png',$3,$4) ON CONFLICT(study_id,key) DO NOTHING`,
        [s.studyId, cacheKey, png, JSON.stringify({ sealedLogo: hash })],
      );
    } catch {
      await db.query("ROLLBACK TO SAVEPOINT logo_cache");
      console.warn("study_logo_cache_unavailable");
    }
    await db.query("RELEASE SAVEPOINT logo_cache");
    return png;
  });
}

// Use the study's frozen brief, never the organization's current roster.
export async function briefBrands(db:PoolClient,s:StyleScope) {
  const result=await db.query<{subject:{own_brand?:unknown;competitors?:unknown}|null}>(
    `SELECT st.subject FROM signal_studies st JOIN signal_workspaces w ON w.id=st.workspace_id
      WHERE st.id=$1 AND w.brand_id=$2 AND w.organization_id=$3 AND ($4::uuid IS NULL OR w.id=$4)`,
    [s.studyId,s.brandId,s.organizationId,s.workspaceId],
  );
  const subject=result.rows[0]?.subject;
  const others=subject?.competitors;
  return [subject?.own_brand,...(Array.isArray(others)?others:[])].filter((name):name is string=>typeof name==="string" && !!name.trim());
}
export async function brandCard(db: PoolClient, s: StyleScope, name: string) {
  const [b] = (
    await db.query<{ name: string; handles: string[]; key: string | null }>(
      `SELECT b.name,b.brand_seed_handles handles,
    (SELECT 'a_'||left(encode(sha256,'hex'),12) FROM brand_logo_assets WHERE brand_id=b.id AND lower(name)=lower($2)
      ORDER BY approved_at DESC LIMIT 1) key FROM brands b WHERE b.id=$1`,
      [s.brandId, name],
    )
  ).rows;
  if (!b) throw Error("study_forbidden");
  const own = b.name.toLowerCase() === name.toLowerCase();
  const official = own ? b.handles?.find((h) => /^https:\/\/[^/]+\/[^?#]+\.svg$/i.test(h)) : undefined;
  const link = official ?? (own ? b.handles?.find((h) => /^https:\/\//i.test(h)) : undefined);
  const domain = link && URL.canParse(link) ? new URL(link).hostname : undefined;
  const parent = !own && name.toLowerCase().startsWith(b.name.toLowerCase() + " ") ? b.name : undefined;
  return { name, domain, official, parent, key: b.key };
}
export async function candidates(db: PoolClient, s: StyleScope) {
  return (
    await db.query<{ study_id: string; key: string; file: Buffer; name: string; source: string; step: string }>(
      `SELECT DISTINCT ON (a.metadata->>'name')
    a.study_id,a.key,a.file,a.metadata->>'name' name,a.metadata->>'source' source,a.metadata->>'step' step
    FROM study_style_assets a JOIN signal_studies st ON st.id=a.study_id JOIN signal_workspaces w ON w.id=st.workspace_id
    WHERE w.brand_id=$1 AND w.organization_id=$2 AND a.kind='candidate' AND a.mime='image/svg+xml' AND NOT EXISTS
      (SELECT FROM brand_logo_assets WHERE brand_id=w.brand_id AND sha256=sha256(a.file) AND name=a.metadata->>'name')
    ORDER BY a.metadata->>'name',a.created_at DESC LIMIT 12`,
      [s.brandId, s.organizationId],
    )
  ).rows;
}
export async function approveLogo(db: PoolClient, s: StyleScope, key: string) {
  const candidate = (await candidates(db, s)).find((c) => c.key === key);
  if (!candidate) throw Error("invalid_candidate");
  const { file, name, step, source } = candidate;
  const [row] = (
    await db.query<{ asset: string }>(
      `INSERT INTO brand_logo_assets(brand_id,name,sha256,file,step,source,approved_by)
    VALUES($1,$2,sha256($3::bytea),$3,$4,$5,$6) RETURNING 'a_'||left(encode(sha256,'hex'),12) asset`,
      [s.brandId, name, file, step, source, s.actorId],
    )
  ).rows;
  return row!.asset;
}

export async function proposeRule(db: PoolClient, s: StyleScope, rule: unknown, corrections: unknown[] = []) {
  await db.query(
    `INSERT INTO study_rule_proposals(study_id,rule,created_by,corrections) VALUES($1,$2,$3,$4)
    ON CONFLICT (study_id, md5(rule::text)) DO UPDATE SET corrections=(
      SELECT jsonb_agg(value ORDER BY first_seen) FROM (
        SELECT value,min(ord) first_seen
        FROM jsonb_array_elements(study_rule_proposals.corrections || EXCLUDED.corrections)
          WITH ORDINALITY AS origins(value,ord)
        GROUP BY value
      ) evidence
    ) WHERE study_rule_proposals.rule=EXCLUDED.rule AND jsonb_array_length(EXCLUDED.corrections)>0`,
    [s.studyId, JSON.stringify(rule), s.actorId, JSON.stringify(corrections)],
  );
}
// Both the pinned edition and the study agent publish into the same workspace.
const publishedStudy = `EXISTS(SELECT FROM study_example_publications p
    LEFT JOIN study_revisions r ON r.id=p.revision_id
    LEFT JOIN study_spec_revisions spec ON spec.id=p.spec_revision_id AND spec.workspace_id=p.workspace_id
    WHERE p.withdrawn_at IS NULL AND (
      (r.study_id=st.id AND p.spec_revision_id IS NULL AND (p.workspace_id=st.workspace_id OR p.workspace_id IS NULL))
      OR (spec.study_id=st.id AND p.workspace_id=st.workspace_id)))`;
export async function recentScenes(db: PoolClient, s: StyleScope, industry: string, market: string) {
  // Never give a provider another brand's prompts or images. Compare categorical attributes only.
  return (
    await db.query(
      `SELECT a.metadata->'traits' traits,
    (w.brand_id=$1 AND w.organization_id=$5) related
    FROM study_style_assets a JOIN signal_studies st ON st.id=a.study_id JOIN signal_workspaces w ON w.id=st.workspace_id
    WHERE a.kind='photo' AND a.study_id<>$4 AND a.created_at >= now()-interval '90 days'
      AND ((w.brand_id=$1 AND w.organization_id=$5) OR (a.metadata->>'industry'=$2 AND a.metadata->>'market'=$3))
      AND ${publishedStudy}
    ORDER BY a.created_at DESC,a.key LIMIT 30`,
      [s.brandId, industry, market, s.studyId, s.organizationId],
    )
  ).rows;
}
export async function plannedScenes(db: PoolClient, s: StyleScope) {
  const { rows } = await db.query<{
    title: string;
    dek: string;
    industry: string | null;
    markets: unknown;
    scenes: unknown;
  }>(
    `SELECT st.name AS title,
      coalesce(nullif(trim(st.subject->>'name'),''),nullif(trim(st.subject->>'category'),''),st.name) AS dek,
      b.industry, r.document#>'{edition,markets}' AS markets, r.document#>'{plan,image_style,scenes}' AS scenes
    FROM study_spec_revisions r
    JOIN signal_studies st ON st.id=r.study_id AND st.workspace_id=r.workspace_id
    JOIN signal_workspaces w ON w.id=st.workspace_id
    JOIN brands b ON b.id=w.brand_id AND b.organization_id=w.organization_id
    WHERE st.id=$1 AND w.brand_id=$2 AND w.organization_id=$3 AND ($4::uuid IS NULL OR w.id=$4)
    ORDER BY r.revision DESC LIMIT 1`,
    [s.studyId, s.brandId, s.organizationId, s.workspaceId],
  );
  return rows[0];
}

export async function pendingChanges(db: PoolClient, s: StyleScope) {
  return (
    await db.query<{ study_id: string; key: string; name: string; file: Buffer; revision: number }>(
      `SELECT a.study_id,a.key,
    st.name,a.file,(a.metadata->>'revision')::int revision FROM study_style_assets a
    JOIN signal_studies st ON st.id=a.study_id JOIN signal_workspaces w ON w.id=st.workspace_id
    WHERE w.brand_id=$1 AND w.organization_id=$2 AND a.kind='proposal'
      AND (a.metadata->>'revision')::int=coalesce((SELECT max(revision) FROM study_style_layers WHERE study_id=st.id),0)
    ORDER BY a.created_at DESC LIMIT 12`,
      [s.brandId, s.organizationId],
    )
  ).rows;
}
export async function approvedMarks(db: PoolClient, s: StyleScope) {
  return (
    await db.query<{ key: string; name: string; file: Buffer }>(
      `SELECT DISTINCT ON (name)
    'a_'||left(encode(sha256,'hex'),12) key,name,file FROM brand_logo_assets WHERE brand_id=$1
    ORDER BY name,approved_at DESC LIMIT 12`,
      [s.brandId],
    )
  ).rows;
}

export async function comparisonPhotos(db: PoolClient, s: StyleScope, scene: string) {
  return (
    await db.query<{ file: Buffer }>(
      `SELECT DISTINCT ON (a.study_id,a.metadata->>'scene') a.file
    FROM study_style_assets a JOIN signal_studies st ON st.id=a.study_id JOIN signal_workspaces w ON w.id=st.workspace_id
    WHERE w.organization_id=$1 AND w.brand_id=$2 AND a.kind='photo'
      AND ((a.study_id=$3 AND a.metadata->>'scene'<>$4) OR ${publishedStudy})
    ORDER BY a.study_id,a.metadata->>'scene',a.created_at DESC LIMIT 29`,
      [s.organizationId, s.brandId, s.studyId, scene],
    )
  ).rows.map((row) => row.file);
}

export async function savedPhoto(db: PoolClient, s: StyleScope, key: string, sceneHash: string, scene?: unknown) {
  const [row] = (
    await db.query<{ key: string }>(
      `SELECT key FROM study_style_assets
    WHERE study_id=$1 AND kind='photo' AND metadata->>'scene'=$2
      AND (metadata->>'sceneHash'=$3 OR metadata->>'originalHash'=$3)
    ORDER BY created_at DESC,key LIMIT 1`,
      [s.studyId, key, sceneHash],
    )
  ).rows;
  if (row || !scene) return row?.key;
  // Keep the existing key and bytes, even if another reader just filled in the same hash.
  const legacy = await db.query<{ key: string }>(
    `UPDATE study_style_assets SET metadata=metadata || jsonb_build_object('sceneHash',$3::text)
     WHERE study_id=$1 AND (metadata->>'sceneHash' IS NULL OR metadata->>'sceneHash'=$3)
       AND key=(
         SELECT entry.key FROM study_style_assets entry
         WHERE entry.study_id=$1 AND entry.kind='photo' AND entry.metadata->>'scene'=$2
           AND (entry.metadata->>'sceneHash'=$3 OR
             (entry.metadata->>'sceneHash' IS NULL AND $4::jsonb IN (${scenesAtCreation})))
         ORDER BY entry.created_at DESC LIMIT 1
       ) RETURNING key`,
    [s.studyId, key, sceneHash, JSON.stringify(scene)],
  );
  return legacy.rows[0]?.key;
}

// Do not queue Chromium work behind another Studio process on the same brand.
export async function previewAvailable(db: PoolClient, scope: StyleScope) {
  const result = await db.query<{ locked: boolean }>(
    "SELECT pg_try_advisory_xact_lock(hashtextextended($1,0)) AS locked",
    ["style-preview:" + (scope.brandId ?? "noisia")],
  );
  return result.rows[0]!.locked;
}

// Write-only receipt path. As with settlement, revoking a role while an image
// is in flight must not lose the paid result. Reads still require styleTransaction.
export async function archivePhoto(
  pool: Store,
  s: StyleScope,
  file: Buffer,
  metadata: Record<string, unknown>,
  receipt?: string,
) {
  const asset = { kind: "candidate" as const, mime: "image/png", file, metadata };
  if (!receipt) return styleTransaction(pool, s, (db) => saveAsset(db, s, asset));
  const db = await pool.connect();
  try {
    const reserved = await db.query(
      `SELECT 1 FROM study_style_calls WHERE id=$1 AND actor_id=$2 AND study_id=$3
    AND organization_id=$4 AND brand_id=$5 AND kind='image' AND NOT paused`,
      [receipt, s.actorId, s.studyId, s.organizationId, s.brandId],
    );
    if (!reserved.rowCount) throw Error("study_forbidden");
    return await saveAsset(db, s, asset);
  } finally {
    db.release();
  }
}
export async function notePhoto(db: PoolClient, s: StyleScope, key: string, fields: Record<string, unknown>) {
  const result = await db.query(
    `UPDATE study_style_assets SET metadata=metadata || $3::jsonb
   WHERE study_id=$1 AND key=$2 AND kind='candidate' AND mime='image/png' AND NOT metadata ? 'approved'
   AND (NOT $3::jsonb ? 'manual' OR coalesce((metadata->>'reviewUntil')::timestamptz,'-infinity')<=clock_timestamp())`,
    [s.studyId, key, JSON.stringify(fields)],
  );
  if (!result.rowCount) throw Error("theme_changed");
}
// Reuse the paid original even if the editor changed its crop or copy boxes.
export async function latestCandidate(db: PoolClient, s: StyleScope, scene: string) {
  const result = await db.query<{ key: string; file: Buffer; reason: string }>(
    `SELECT key,file,metadata->>'reason' AS reason FROM study_style_assets
     WHERE study_id=$1 AND kind='candidate' AND mime='image/png' AND metadata->>'scene'=$2
       AND NOT metadata ? 'approved'
     ORDER BY created_at DESC,key LIMIT 1`,
    [s.studyId, scene],
  );
  return result.rows[0];
}
// Claim the existing PNG under the same short lock used by billing. No
// connection is held during the bake or the provider review.
export async function claimPhotoReview(db:PoolClient,s:StyleScope,key:string,scene:string,token:string) {
  await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))",["style-cost:"+s.studyId]);
  const result=await db.query(`UPDATE study_style_assets SET metadata=metadata ||
    jsonb_build_object('reviewOwner',$4::text,'reviewUntil',clock_timestamp()+interval '8 minutes')
    WHERE study_id=$1 AND key=$2 AND metadata->>'scene'=$3 AND kind='candidate' AND mime='image/png'
    AND NOT metadata ? 'approved' AND coalesce((metadata->>'reviewUntil')::timestamptz,'-infinity')<=clock_timestamp()`,
    [s.studyId,key,scene,token]);
  return result.rowCount===1;
}
export async function releasePhotoReview(db:PoolClient,s:StyleScope,key:string,token:string) {
  await db.query(`UPDATE study_style_assets SET metadata=metadata-'reviewOwner'-'reviewUntil'
    WHERE study_id=$1 AND key=$2 AND kind='candidate' AND metadata->>'reviewOwner'=$3`,[s.studyId,key,token]);
}
export async function photoResult(db:PoolClient,s:StyleScope,scene:string,hash:string) {
  const row=(await db.query<{key:string;warnings:string[]|null}>(`SELECT key,metadata->'warnings' warnings
    FROM study_style_assets WHERE study_id=$1 AND kind='photo' AND metadata->>'scene'=$2
      AND (metadata->>'sceneHash'=$3 OR metadata->>'originalHash'=$3)
    ORDER BY created_at DESC,key LIMIT 1`,[s.studyId,scene,hash])).rows[0];
  if (row) return row.warnings?.length ? {asset:row.key,warnings:row.warnings} : row.key;
}
// Poll only status, never the PNG. A paused or abandoned review can be
// resumed by its owner without keeping a connection or a transaction open.
export async function photoProgress(db: PoolClient, s: StyleScope, scene: string) {
  const result=await db.query<{progress:string | null}>(`
    SELECT CASE WHEN EXISTS (
      SELECT FROM study_style_calls WHERE study_id=$1 AND kind='image' AND NOT paused
        AND (scene=$2 OR left(scene,length($3))=$3) AND settled_at IS NULL
    ) THEN 'pending' ELSE (
      SELECT CASE WHEN (metadata->>'reviewUntil')::timestamptz>clock_timestamp() THEN 'pending'
        WHEN created_at>now()-interval '8 minutes' THEN metadata->>'reason' END
      FROM study_style_assets WHERE study_id=$1 AND kind='candidate'
        AND mime='image/png' AND metadata->>'scene'=$2 AND NOT metadata ? 'approved'
        ORDER BY created_at DESC,key LIMIT 1
    ) END AS progress`,[s.studyId,scene,attemptPrefix(scene)]);
  return result.rows[0]?.progress;
}

export async function photoCandidate(db: PoolClient, s: StyleScope, key: string) {
  const row = (
    await db.query<Asset>(
      `SELECT file,metadata,kind,mime FROM study_style_assets
   WHERE study_id=$1 AND key=$2 AND kind='candidate' AND mime='image/png' AND NOT metadata ? 'approved'
   AND coalesce((metadata->>'reviewUntil')::timestamptz,'-infinity')<=clock_timestamp()`,
      [s.studyId, key],
    )
  ).rows[0];
  if (!row) throw Error("theme_changed");
  return row;
}
// Photos created before sceneHash were already baked. Match those and old calls
// against the complete scene in effect when the row was created, as in savedPhoto.
type PlannedPhoto = { hash: string; spec: { key: string } };
export async function photoInventory(db: PoolClient, s: StyleScope, versions: PlannedPhoto[] = []) {
  return (
    await db.query<{
      key: string;
      scene: string;
      hash: string;
      kind: string;
      reason: string;
      rebaked: string | null;
      defects: string[] | null;
    }>(
      `
   SELECT key,metadata->>'scene' scene,coalesce(metadata->>'sceneHash',(
     SELECT v->>'hash' FROM jsonb_array_elements($2::jsonb) v
     WHERE v->'spec'->>'key'=entry.metadata->>'scene' AND v->'spec' IN (${scenesAtCreation}) LIMIT 1
   )) hash,kind,CASE WHEN (metadata->>'reviewUntil')::timestamptz>clock_timestamp() THEN 'pending'
     ELSE metadata->>'reason' END reason,metadata->>'rebaked' rebaked,metadata->'defects' defects
   FROM study_style_assets entry WHERE study_id=$1 AND (
     (kind='photo' AND mime='image/jpeg' AND metadata->>'baked' IS DISTINCT FROM 'false') OR
     (kind='candidate' AND mime='image/png' AND NOT metadata ? 'approved'))
   ORDER BY created_at DESC,key`,
      [s.studyId, JSON.stringify(versions)],
    )
  ).rows;
}
export async function dispatchedPhotos(db: PoolClient, s: StyleScope, versions: PlannedPhoto[]) {
  return (
    await db.query<{ scene: string }>(
      `SELECT v->'spec'->>'key' scene FROM study_style_calls entry
   JOIN jsonb_array_elements($2::jsonb) v ON entry.scene=v->'spec'->>'key'
     OR left(entry.scene, length(v->>'prefix'))=v->>'prefix'
   WHERE study_id=$1 AND kind='image' AND NOT paused
   GROUP BY v
   HAVING count(*) >= $3 OR bool_or(settled_at IS NOT NULL AND (entry.scene=v->>'attemptKey'
     OR (entry.scene=v->'spec'->>'key' AND v->'spec' IN (${scenesAtCreation}))))`,
      [s.studyId, JSON.stringify(versions.map(v => ({...v, prefix: attemptPrefix(v.spec.key),
        attemptKey: JSON.stringify([v.spec.key, v.hash])}))), scenePurchaseLimit],
    )
  ).rows.map((r) => r.scene);
}

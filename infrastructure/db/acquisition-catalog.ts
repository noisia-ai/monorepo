import { createHash } from "node:crypto";
import { signalAcquisitionSlotDigestV1, type SignalAcquisitionSlotDefinitionV1 } from "@noisia/query-engine";

type Workspace = { id: string; organizationId: string; subject: { id: string } };
type SlotRow = {
  id: string;
  plan_id: string;
  slot_key: string;
  slot_version: number;
  scope: "primary_brand" | "competitor" | "category" | "reference";
  entity_type: "brand" | "competitor" | "category" | "reference";
  entity_id: string;
  entity_revision_digest: string;
  label: string;
  desired_state: "active" | "retired";
  position: number;
  reference_decision_id: string | null;
  reference_decision_hash: string | null;
  definition_hash: string;
};

// Studio and automatic provisioning must agree on the exact catalog snapshot,
// including decisions, aliases, competitors and the current category.
export async function acquisitionCatalog(
  queryable: { query<Row extends Record<string, unknown>>(sql: string, params?: unknown[]): Promise<{ rows: Row[] }> },
  workspace: Workspace,
) {
  const competitors = await queryable.query<{
    id: string;
    label: string;
    seed_id: string;
    aliases: string[];
    updated_at: string;
  }>(
    `
    SELECT competitor.id::text,seed.canonical_name AS label,seed.id::text AS seed_id,
      COALESCE(seed.aliases,ARRAY[]::text[]) aliases,competitor.updated_at::text
    FROM competitors competitor JOIN brand_seeds seed ON seed.id=competitor.competitor_brand_seed_id
    WHERE competitor.brand_id=$1::uuid AND competitor.status='current' AND seed.active=true
    ORDER BY lower(seed.canonical_name),competitor.id
  `,
    [workspace.subject.id],
  );
  const entities = await queryable.query<{
    id: string;
    entity_type: "category" | "reference";
    canonical_name: string;
    updated_at: string;
    aliases: string[];
  }>(
    `
    SELECT entity.id::text,entity.entity_type,entity.canonical_name,entity.updated_at::text,
      COALESCE(array_agg(alias.alias ORDER BY lower(alias.alias)) FILTER(WHERE alias.id IS NOT NULL),ARRAY[]::text[]) aliases
    FROM intelligence_entities entity LEFT JOIN entity_aliases alias ON alias.entity_id=entity.id
    WHERE entity.organization_id=$1::uuid AND entity.brand_id=$2::uuid
      AND entity.entity_type IN ('category','reference') AND entity.status='active'
    GROUP BY entity.id ORDER BY entity.entity_type,lower(entity.canonical_name),entity.id
  `,
    [workspace.organizationId, workspace.subject.id],
  );
  const decisions = await queryable.query<{ id: string; entity_id: string; decision_hash: string; action: string }>(
    `
    SELECT DISTINCT ON(intelligence_entity_id) id::text,intelligence_entity_id::text entity_id,
      decision_hash,action FROM signal_acquisition_reference_decisions
    WHERE workspace_id=$1::uuid AND effective_from<=clock_timestamp()
      AND (effective_to IS NULL OR effective_to>clock_timestamp())
    ORDER BY intelligence_entity_id,effective_from DESC,created_at DESC,id DESC
  `,
    [workspace.id],
  );
  return {
    competitors: competitors.rows,
    entities: entities.rows,
    decisions: decisions.rows,
    catalogDigest: sha256(
      stable({
        competitors: competitors.rows.map((row) => ({
          ref: sha256(row.id),
          seed_ref: sha256(row.seed_id),
          label: row.label,
          aliases: row.aliases,
          updated_at: row.updated_at,
        })),
        entities: entities.rows.map((row) => ({
          ref: sha256(row.id),
          type: row.entity_type,
          name: row.canonical_name,
          aliases: row.aliases,
          updated_at: row.updated_at,
        })),
        reference_decisions: decisions.rows.map((row) => ({
          entity_ref: sha256(row.entity_id),
          decision_hash: row.decision_hash,
          action: row.action,
        })),
      }),
    ),
  };
}

// Versions belong to the workspace, even when a draft never went live.
// Only take counters and lineage from history, never unpublished content.
export async function acquisitionSequence(
  db: Parameters<typeof acquisitionCatalog>[0], workspace: string,
) {
  const versions = await db.query<{ next: number }>(
    "SELECT coalesce(max(plan_version),0)+1 AS next FROM signal_acquisition_plans WHERE workspace_id=$1",
    [workspace],
  );
  const heads = await db.query<{ id: string; slot_key: string; slot_version: number }>(
    `SELECT DISTINCT ON (slot_key) id,slot_key,slot_version FROM signal_acquisition_slots
     WHERE workspace_id=$1 ORDER BY slot_key,slot_version DESC`, [workspace],
  );
  return { version: versions.rows[0]!.next, slots: new Map(heads.rows.map(row => [row.slot_key, row])) };
}

export function buildDesiredSlots(
  workspace: Workspace,
  live: Awaited<ReturnType<typeof acquisitionCatalog>> & { profile: { digest: string } },
  existing: SlotRow[],
  draftPlanId: string,
  heads: Awaited<ReturnType<typeof acquisitionSequence>>["slots"],
) {
  const latest = new Map(latestSlots(existing).map((slot) => [slot.slot_key, slot]));
  const target: Array<
    Omit<SlotRow, "id" | "plan_id" | "reference_decision_hash"> & { supersedes_slot_id: string | null }
  > = [];
  const push = (input: {
    slotKey: string;
    scope: SlotRow["scope"];
    entityType: SlotRow["entity_type"];
    entityId: string;
    label: string;
    entityDigest: string;
    referenceDecisionId?: string | null;
    referenceDecisionHash?: string | null;
  }) => {
    const prior = latest.get(input.slotKey);
    const head = heads.get(input.slotKey);
    const unchanged =
      prior?.plan_id === draftPlanId &&
      prior.scope === input.scope &&
      prior.entity_type === input.entityType &&
      prior.entity_id === input.entityId &&
      prior.entity_revision_digest === input.entityDigest &&
      prior.desired_state === "active" &&
      prior.position === target.length &&
      prior.reference_decision_id === (input.referenceDecisionId ?? null) &&
      prior.reference_decision_hash === (input.referenceDecisionHash ?? null);
    if (unchanged) {
      target.push({ ...prior!, supersedes_slot_id: prior!.id });
      return;
    }
    const definition: SignalAcquisitionSlotDefinitionV1 = {
      slot_key: input.slotKey,
      slot_version: (head?.slot_version ?? 0) + 1,
      scope: input.scope,
      entity_type: input.entityType,
      entity_ref_hash: sha256(input.entityId),
      entity_revision_digest: input.entityDigest,
      desired_state: "active",
      position: target.length,
      reference_decision_hash: input.referenceDecisionHash ?? null,
    };
    target.push({
      slot_key: input.slotKey,
      slot_version: definition.slot_version,
      scope: input.scope,
      entity_type: input.entityType,
      entity_id: input.entityId,
      entity_revision_digest: input.entityDigest,
      label: input.label,
      desired_state: "active",
      position: target.length,
      reference_decision_id: input.referenceDecisionId ?? null,
      definition_hash: signalAcquisitionSlotDigestV1(definition),
      supersedes_slot_id: head?.id ?? null,
    });
  };
  push({
    slotKey: "primary-brand",
    scope: "primary_brand",
    entityType: "brand",
    entityId: workspace.subject.id,
    label: "Primary brand",
    entityDigest: live.profile.digest,
  });
  for (const competitor of live.competitors)
    push({
      slotKey: identityKey("competitor", competitor.id),
      scope: "competitor",
      entityType: "competitor",
      entityId: competitor.id,
      label: competitor.label,
      entityDigest: sha256(
        stable({
          seed_ref: sha256(competitor.seed_id),
          aliases: competitor.aliases,
          updated_at: competitor.updated_at,
        }),
      ),
    });
  const categories = live.entities.filter((entity) => entity.entity_type === "category");
  if (categories.length === 1)
    push({
      slotKey: identityKey("category", categories[0]!.id),
      scope: "category",
      entityType: "category",
      entityId: categories[0]!.id,
      label: categories[0]!.canonical_name,
      entityDigest: sha256(stable(categories[0])),
    });
  for (const decision of live.decisions.filter((row) => row.action === "include")) {
    const entity = live.entities.find(
      (candidate) => candidate.id === decision.entity_id && candidate.entity_type === "reference",
    );
    if (entity)
      push({
        slotKey: identityKey("reference", entity.id),
        scope: "reference",
        entityType: "reference",
        entityId: entity.id,
        label: entity.canonical_name,
        entityDigest: sha256(stable(entity)),
        referenceDecisionId: decision.id,
        referenceDecisionHash: decision.decision_hash,
      });
  }
  for (const old of latest.values())
    if (!target.some((slot) => slot.slot_key === old.slot_key)) {
      const head = heads.get(old.slot_key) ?? old;
      const definition: SignalAcquisitionSlotDefinitionV1 = {
        slot_key: old.slot_key,
        slot_version: head.slot_version + 1,
        scope: old.scope,
        entity_type: old.entity_type,
        entity_ref_hash: sha256(old.entity_id),
        entity_revision_digest: old.entity_revision_digest,
        desired_state: "retired",
        position: target.length,
        reference_decision_hash: old.reference_decision_hash,
      };
      target.push({
        ...old,
        slot_version: head.slot_version + 1,
        desired_state: "retired",
        position: target.length,
        supersedes_slot_id: head.id,
        definition_hash: signalAcquisitionSlotDigestV1(definition),
      });
    }
  return target;
}

export function latestSlots(rows: SlotRow[]) {
  const map = new Map<string, SlotRow>();
  for (const row of rows) {
    const key = `${row.plan_id}:${row.slot_key}`;
    const prior = map.get(key);
    if (!prior || prior.slot_version < row.slot_version) map.set(key, row);
  }
  return [...map.values()].sort((a, b) => a.position - b.position || a.slot_key.localeCompare(b.slot_key));
}

export function identityKey(scope: "competitor" | "category" | "reference", id: string) {
  return `${scope}-sha256-${createHash("sha256").update(id).digest("hex")}`;
}
function sha256(value: string) {
  return `sha256:${createHash("sha256").update(value).digest("hex")}`;
}
function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  if (value && typeof value === "object")
    return `{${Object.entries(value as Record<string, unknown>)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, entry]) => `${JSON.stringify(key)}:${stable(entry)}`)
      .join(",")}}`;
  return JSON.stringify(value);
}

export type { SlotRow as AcquisitionSlotRow };

import { type SignalAdminMentionOperatorFiltersV1, INCLUSION_STATES, RESOLUTION_STATES, REVIEW_STATES, ELIGIBILITY_STATES, GOVERNANCE_ACTIONS, readOperatorIds, readOperatorSummaries, readOperatorDetail } from "@noisia/db/studio-mention-operator";
import { readRegistryFacets } from "@noisia/db";
import { createHash } from "node:crypto";

import { SignalBackendContractError } from "@noisia/query-engine";

import { pool } from "@/lib/db";

type OperatorValue = null | boolean | number | string | OperatorValue[] | { [key: string]: OperatorValue };

const BLOCKED_OPERATOR_KEYS = /(^|_)(raw|text|body|content|url|email|phone|token|secret|password|cookie|authorization|handle)($|_)/iu;

export type { SignalAdminMentionOperatorFiltersV1 };

export function parseSignalAdminMentionOperatorFiltersV1(params: URLSearchParams) {
  const filters: SignalAdminMentionOperatorFiltersV1 = {
    inclusion_status: enumParameter(params, "inclusion_status", INCLUSION_STATES),
    resolution_state: enumParameter(params, "resolution_state", RESOLUTION_STATES),
    review_status: enumParameter(params, "review_status", REVIEW_STATES),
    eligibility_status: enumParameter(params, "eligibility_status", ELIGIBILITY_STATES),
    minimum_quality_score: numberParameter(params, "minimum_quality_score"),
    quality_flag: stringParameter(params, "quality_flag"),
    latest_governance_action: enumParameter(params, "latest_governance_action", GOVERNANCE_ACTIONS),
    provenance_source_id: uuidParameter(params, "provenance_source_id")
  };
  return {
    filters,
    digest: `sha256:${createHash("sha256").update(JSON.stringify(filters)).digest("hex")}`,
    active: Object.values(filters).some((value) => value !== null)
  };
}

export async function resolveSignalAdminMentionOperatorFilterIdsV1(args: {
  workspaceId: string;
  filters: SignalAdminMentionOperatorFiltersV1;
}) {
  const result = await readOperatorIds(pool, args);
  return result.rows.map((row) => row.mention_id);
}

export async function loadSignalAdminMentionOperatorSummariesV1(args: {
  workspaceId: string;
  mentionIds: string[];
}) {
  if (args.mentionIds.length === 0) return new Map<string, Record<string, unknown>>();
  const result = await readOperatorSummaries(pool, args);
  return new Map(result.rows.map((row) => [row.mention_id, {
    inclusion_status: row.inclusion_status,
    exclusion_reason: row.exclusion_reason,
    quality_score: row.quality_score,
    quality_flags: sanitizeOperatorValue(row.quality_flags),
    resolution_state: row.resolution_state,
    review_status: row.review_status,
    eligibility_status: row.eligibility_status,
    current_assertion_count: row.current_assertion_count,
    latest_governance: row.latest_governance_action ? {
      action: row.latest_governance_action,
      reason: row.latest_governance_reason,
      occurred_at: row.latest_governance_at
    } : null,
    provenance: {
      source_count: row.source_count,
      import_count: row.import_count,
      study_count: row.study_count,
      source_names: row.source_names
    }
  }]));
}

export async function loadSignalAdminMentionOperatorFacetsV1(args: { workspaceId: string }) {
  const result = { rows: await readRegistryFacets(pool,args.workspaceId) };
  const facets: Record<string, typeof result.rows> = {};
  for (const row of result.rows) (facets[row.dimension] ??= []).push(row);
  return {
    contract_version: "signal-admin-mention-facets-v1" as const,
    scope: "all_workspace_canonical_roots" as const,
    facets
  };
}

export async function loadSignalAdminMentionOperatorV1(args: {
  workspaceId: string;
  mentionId: string;
}) {
  const result = await readOperatorDetail(pool, args);
  const root = result.rows[0];
  if (!root) return null;
  const assertionRows: Array<Record<string, unknown> & { resolution_state: string }> = root.assertions.map((row) => ({
    ...row,
    resolution_state: semanticResolutionState(row as Record<string, unknown>)
  }));
  return {
    contract_version: "signal-admin-mention-operator-v1" as const,
    canonical: {
        requested_mention_id: root.requested_mention_id,
        mention_id: root.canonical_mention_id,
        requested_via_alias: root.requested_mention_id !== root.canonical_mention_id,
        aliases: root.aliases
      },
      author: root.author_id ? {
        id: root.author_id,
        platform: root.author_platform,
        handle: root.author_handle,
        display_name: root.author_display_name,
        follower_count: root.author_followers,
        country: root.author_country,
        is_verified: root.author_verified,
        is_business: root.author_business
      } : null,
      inclusion: {
        status: root.inclusion_status,
        exclusion_reason: root.exclusion_reason,
        quality_score: root.quality_score,
        quality_flags: sanitizeOperatorValue(root.quality_flags)
      },
      provenance: {
        imports: root.imports,
        studies: root.studies
      },
      semantic: {
        current: assertionRows.filter((row) => Boolean(row["is_current"])),
        history: assertionRows,
        review_events: root.reviews
      },
      operational: {
        populations: root.populations
      },
      enrichment: {
        tags: root.tags,
        entities: root.entities,
        features: root.features.map((row) => ({
          ...row,
          feature_value: sanitizeOperatorValue((row as Record<string, unknown>).feature_value)
        }))
      },
      triggers_barriers: {
        codings: root.codings,
        evidence_and_releases: root.evidence
      },
      governance: {
        history: root.governance,
        latest_review_request: [...root.governance].reverse().find(
          (row) => (row as { action?: string }).action === "send_to_review"
        ) ?? null
    }
  };
}

export function sanitizeOperatorValue(value: unknown, depth = 0): OperatorValue {
  if (value === null || typeof value === "boolean" || typeof value === "number") return value;
  if (typeof value === "string") return value.slice(0, 500);
  if (depth >= 3) return null;
  if (Array.isArray(value)) return value.slice(0, 50).map((item) => sanitizeOperatorValue(item, depth + 1));
  if (typeof value !== "object") return null;
  return Object.fromEntries(Object.entries(value as Record<string, unknown>)
    .filter(([key]) => !BLOCKED_OPERATOR_KEYS.test(key))
    .slice(0, 50)
    .map(([key, item]) => [key, sanitizeOperatorValue(item, depth + 1)]));
}

function semanticResolutionState(row: Record<string, unknown>) {
  if (!row.is_current) return "superseded";
  if (row.review_status === "rejected") return "rejected";
  if (row.review_status === "pending") return "pending";
  if (row.approval_source === "claude_semantic_resolution" || row.evidence_kind === "model_reviewed_context") {
    return "approved_by_model";
  }
  if (row.approved_by_user_id || row.approval_source === "noisia_admin_semantic_review") {
    return "approved_by_human";
  }
  return "approved_by_policy";
}

function enumParameter<const T extends readonly string[]>(
  params: URLSearchParams,
  key: string,
  values: T
): T[number] | null {
  const value = params.get(key)?.trim() || null;
  params.delete(key);
  if (value && !(values as readonly string[]).includes(value)) {
    throw new SignalBackendContractError("invalid_filter", `${key} is not supported.`, { field: key });
  }
  return value as T[number] | null;
}

function stringParameter(params: URLSearchParams, key: string) {
  const value = params.get(key)?.trim() || null;
  params.delete(key);
  if (value && (value.length > 100 || !/^[\p{L}\p{N}_.:-]+$/u.test(value))) {
    throw new SignalBackendContractError("invalid_filter", `${key} is invalid.`, { field: key });
  }
  return value;
}

function uuidParameter(params: URLSearchParams, key: string) {
  const value = params.get(key)?.trim() || null;
  params.delete(key);
  if (value && !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(value)) {
    throw new SignalBackendContractError("invalid_filter", `${key} must be a UUID.`, { field: key });
  }
  return value;
}

function numberParameter(params: URLSearchParams, key: string) {
  const raw = params.get(key)?.trim() || null;
  params.delete(key);
  if (raw === null) return null;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0 || value > 100) {
    throw new SignalBackendContractError("invalid_filter", `${key} must be between 0 and 100.`, { field: key });
  }
  return value;
}

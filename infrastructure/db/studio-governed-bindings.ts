import type { Pool } from "pg";
import type { SignalGovernedViewKeyV1, SignalGovernedViewModuleKeyV1, SignalMentionScopeV1 } from "@noisia/query-engine";

export type SignalGovernedViewBindingStoreRow = {
  workspace_id: string;
  evaluation_now: string;
  binding_id: string;
  binding_version: number;
  module_key: string;
  view_key: string;
  binding_status: string;
  binding_effective_from: string;
  binding_effective_to: string | null;
  policy_bundle_id: string;
  policy_workspace_id: string;
  policy_key: string;
  policy_version: number;
  policy_status: string;
  policy_effective_from: string;
  policy_effective_to: string | null;
  policy_definition_hash: string;
  bundle_definition_hash: string;
  authorized_modules: string[];
  allowed_scopes: string[];
  allowed_entities: Array<{ scope: string; entity_type: string; entity_id: string }>;
  acceptance_status: string;
  quality_contract_status: string;
  quality_policy_key: string | null;
  quality_policy_version: number | null;
  min_quality_score: number | null;
  required_quality_flags: string[];
  forbidden_quality_flags: string[];
  eligibility_policy: string;
  deduplication_policy: string;
  visibility_class: string;
  denominator_key: string;
  period_start: string | null;
  period_end: string | null;
  timezone: string | null;
  retention_policy_ref: string | null;
  licensing_policy_ref: string | null;
  data_governance_contract_status: string;
  quality_policy_id: string | null;
  required_usage_purposes: string[];
  population_id: string | null;
  population_workspace_id: string | null;
  population_status: string | null;
  population_key: string | null;
  population_version: number | null;
  population_definition_hash: string | null;
  membership_digest: string | null;
  policy_compilation_id: string | null;
  compilation_workspace_id: string | null;
  compilation_policy_bundle_id: string | null;
  compilation_population_id: string | null;
  compilation_population_version: number | null;
  compiled_plan_hash: string | null;
  compilation_status: string | null;
  compilation_is_current: boolean | null;
  compilation_policy_definition_hash: string | null;
  compilation_population_definition_hash: string | null;
  compilation_membership_digest: string | null;
  compilation_invalidated: boolean;
  compilation_module_key: string | null;
  compilation_view_key: string | null;
  compilation_next_policy_transition_at: string | null;
  compilation_temporally_valid: boolean;
  governance_data_watermark_id: string | null;
  governance_data_watermark_workspace_id: string | null;
  governance_data_watermark_population_id: string | null;
  population_derivation_valid: boolean;
  live_entity_authority_valid: boolean;
};

export type SignalOperationalBrandBridgeStoreRow = {
  workspace_id: string;
  population_id: string;
  population_key: string;
  population_version: number;
  population_definition_hash: string;
  membership_digest: string | null;
  acceptance_status: "included" | "any";
  allowed_scopes: SignalMentionScopeV1[];
  min_quality_score: number | null;
  period_start: string | null;
  period_end: string | null;
};

export interface SignalGovernedViewResolverStore {
  loadCurrentBinding(args: {
    workspaceId: string;
    moduleKey: SignalGovernedViewModuleKeyV1;
    viewKey: SignalGovernedViewKeyV1;
  }): Promise<SignalGovernedViewBindingStoreRow | null>;
  loadOperationalBrandBridge(workspaceId: string): Promise<SignalOperationalBrandBridgeStoreRow | null>;
}

export type SignalGovernedViewResolverQuery = <Row>(
  sql: string,
  values: unknown[]
) => Promise<Row[]>;

export function createPostgresSignalGovernedViewResolverStore(
  query: SignalGovernedViewResolverQuery
): SignalGovernedViewResolverStore {
  return {
    async loadCurrentBinding(args) {
      const rows = await query<SignalGovernedViewBindingStoreRow>(`
      SELECT
        binding.workspace_id::text,
        statement_timestamp()::text AS evaluation_now,
        binding.id::text AS binding_id,
        binding.binding_version,
        binding.module_key,
        binding.view_key,
        binding.binding_status,
        binding.effective_from::text AS binding_effective_from,
        binding.effective_to::text AS binding_effective_to,
        bundle.id::text AS policy_bundle_id,
        bundle.workspace_id::text AS policy_workspace_id,
        bundle.policy_key,
        bundle.policy_version,
        bundle.status AS policy_status,
        bundle.effective_from::text AS policy_effective_from,
        bundle.effective_to::text AS policy_effective_to,
        binding.policy_definition_hash,
        bundle.definition_hash AS bundle_definition_hash,
        bundle.authorized_modules,
        bundle.allowed_scopes,
        COALESCE(entity.entities, '[]'::jsonb) AS allowed_entities,
        bundle.acceptance_status,
        bundle.quality_contract_status,
        bundle.quality_policy_key,
        bundle.quality_policy_version,
        bundle.min_quality_score,
        bundle.required_quality_flags,
        bundle.forbidden_quality_flags,
        bundle.eligibility_policy,
        bundle.deduplication_policy,
        bundle.visibility_class,
        bundle.denominator_key,
        bundle.period_start::text,
        bundle.period_end::text,
        bundle.timezone,
        bundle.retention_policy_ref,
        bundle.licensing_policy_ref,
        bundle.data_governance_contract_status,
        bundle.quality_policy_id::text,
        bundle.required_usage_purposes,
        population.id::text AS population_id,
        population.workspace_id::text AS population_workspace_id,
        population.status AS population_status,
        population.population_key,
        population.version AS population_version,
        population.definition_hash AS population_definition_hash,
        population.membership_digest,
        compilation.id::text AS policy_compilation_id,
        compilation.workspace_id::text AS compilation_workspace_id,
        compilation.policy_bundle_id::text AS compilation_policy_bundle_id,
        compilation.population_id::text AS compilation_population_id,
        compilation.population_version AS compilation_population_version,
        compilation.compiled_plan_hash,
        compilation.compilation_status,
        compilation.is_current AS compilation_is_current,
        compilation.policy_definition_hash AS compilation_policy_definition_hash,
        compilation.population_definition_hash AS compilation_population_definition_hash,
        compilation.membership_digest AS compilation_membership_digest,
        compilation.module_key AS compilation_module_key,
        compilation.view_key AS compilation_view_key,
        compilation.next_policy_transition_at::text AS compilation_next_policy_transition_at,
        (compilation.next_policy_transition_at IS NULL
          OR compilation.next_policy_transition_at > statement_timestamp()) AS compilation_temporally_valid,
        compilation.governance_data_watermark_id::text,
        watermark.workspace_id::text AS governance_data_watermark_workspace_id,
        watermark.population_id::text AS governance_data_watermark_population_id,
        (derivation.id IS NOT NULL) AS population_derivation_valid,
        EXISTS (
          SELECT 1
          FROM signal_workspaces active_workspace
          WHERE active_workspace.id = bundle.workspace_id
            AND active_workspace.status = 'active'
        ) AND NOT EXISTS (
          SELECT 1
          FROM signal_population_policy_entities governed_entity
          JOIN signal_workspaces governed_workspace
            ON governed_workspace.id = bundle.workspace_id
          WHERE governed_entity.policy_bundle_id = bundle.id
            AND governed_entity.workspace_id = bundle.workspace_id
            AND NOT CASE governed_entity.scope
              WHEN 'primary_brand' THEN governed_entity.entity_type = 'brand'
                AND governed_entity.entity_id = governed_workspace.brand_id
              WHEN 'competitor' THEN governed_entity.entity_type = 'competitor'
                AND EXISTS (
                  SELECT 1
                  FROM competitors competitor
                  JOIN brand_seeds seed
                    ON seed.id = competitor.competitor_brand_seed_id
                  WHERE competitor.id = governed_entity.entity_id
                    AND competitor.brand_id = governed_workspace.brand_id
                    AND competitor.status = 'current'
                    AND seed.active
                )
              WHEN 'category' THEN governed_entity.entity_type = 'category'
                AND EXISTS (
                  SELECT 1
                  FROM intelligence_entities intelligence_entity
                  WHERE intelligence_entity.id = governed_entity.entity_id
                    AND intelligence_entity.organization_id = governed_workspace.organization_id
                    AND intelligence_entity.brand_id = governed_workspace.brand_id
                    AND intelligence_entity.entity_type = 'category'
                    AND intelligence_entity.status = 'active'
                )
              WHEN 'reference' THEN governed_entity.entity_type = 'reference'
                AND EXISTS (
                  SELECT 1
                  FROM intelligence_entities intelligence_entity
                  WHERE intelligence_entity.id = governed_entity.entity_id
                    AND intelligence_entity.organization_id = governed_workspace.organization_id
                    AND intelligence_entity.brand_id = governed_workspace.brand_id
                    AND intelligence_entity.entity_type = 'reference'
                    AND intelligence_entity.status = 'active'
                )
              ELSE false
            END
        ) AS live_entity_authority_valid,
        EXISTS (SELECT 1 FROM signal_data_governance_invalidations invalidation
          WHERE invalidation.policy_compilation_id = compilation.id) AS compilation_invalidated
      FROM signal_governed_view_bindings binding
      JOIN signal_population_policy_bundles bundle
        ON bundle.id = binding.policy_bundle_id
      LEFT JOIN LATERAL (
        SELECT jsonb_agg(jsonb_build_object(
          'scope', allowed.scope,
          'entity_type', allowed.entity_type,
          'entity_id', allowed.entity_id::text
        ) ORDER BY allowed.scope, allowed.entity_type, allowed.entity_id) AS entities
        FROM signal_population_policy_entities allowed
        WHERE allowed.policy_bundle_id = bundle.id
          AND allowed.workspace_id = bundle.workspace_id
      ) entity ON true
      LEFT JOIN signal_population_definitions population
        ON population.id = binding.population_id
      LEFT JOIN signal_population_policy_compilations compilation
        ON compilation.id = binding.policy_compilation_id
      LEFT JOIN signal_data_watermarks watermark
        ON watermark.id = compilation.governance_data_watermark_id
      LEFT JOIN signal_governed_view_population_derivations derivation
        ON derivation.workspace_id = binding.workspace_id
       AND derivation.module_key = binding.module_key
       AND derivation.view_key = binding.view_key
       AND derivation.policy_bundle_id = binding.policy_bundle_id
       AND derivation.resolved_population_id = binding.population_id
       AND derivation.policy_definition_hash = binding.policy_definition_hash
       AND derivation.compiled_plan_hash = compilation.compiled_plan_hash
      WHERE binding.workspace_id = $1::uuid
        AND binding.module_key = $2
        AND binding.view_key = $3
        AND binding.binding_status = 'current'
      LIMIT 1
      `, [args.workspaceId, args.moduleKey, args.viewKey]);
      return rows[0] ?? null;
    },

    async loadOperationalBrandBridge(workspaceId) {
      const rows = await query<SignalOperationalBrandBridgeStoreRow>(`
      SELECT
        pointer.workspace_id::text,
        definition.id::text AS population_id,
        definition.population_key,
        definition.version AS population_version,
        definition.definition_hash AS population_definition_hash,
        definition.membership_digest,
        definition.acceptance_status,
        definition.allowed_scopes,
        definition.min_quality_score,
        definition.period_start::text,
        definition.period_end::text
      FROM signal_workspace_population_pointers pointer
      JOIN signal_population_definitions definition
        ON definition.id = pointer.population_id
       AND definition.workspace_id = pointer.workspace_id
      WHERE pointer.workspace_id = $1::uuid
        AND pointer.purpose = 'operational'
        AND definition.status = 'active'
        AND definition.acceptance_status = 'included'
        AND definition.allowed_scopes = ARRAY['primary_brand']::text[]
      LIMIT 1
      `, [workspaceId]);
      return rows[0] ?? null;
    }
  };
}

export function governedBindings(database: () => Promise<Pick<Pool, "query">>) {
  return createPostgresSignalGovernedViewResolverStore(async <Row>(sql: string, values: unknown[]) => {
    const pool = await database();
    const result = await pool.query(sql, values);
    return result.rows as Row[];
  });
}

import { governedBindings, type SignalGovernedViewResolverStore } from "@noisia/db/studio-governed-bindings";
export { createPostgresSignalGovernedViewResolverStore, type SignalGovernedViewBindingStoreRow, type SignalOperationalBrandBridgeStoreRow, type SignalGovernedViewResolverStore, type SignalGovernedViewResolverQuery } from "@noisia/db/studio-governed-bindings";
import {
  SIGNAL_GOVERNED_VIEWS_CONTRACT_VERSION,
  SignalBackendContractError,
  assertSignalGovernedPolicyViewContractV1,
  assertSignalGovernedViewCompatibilityV1,
  compileSignalPopulationPolicyBundleV1,
  normalizeSignalGovernedViewKeyV1,
  normalizeSignalGovernedViewModuleKeyV1,
  signalDataUsagePurposesForModuleViewV1,
  signalGovernedViewCompilationPlanHashV1,
  validateSignalPopulationPolicyBundleDefinitionV1,
  type SignalGovernedViewDescriptorV1,
  type SignalGovernedViewKeyV1,
  type SignalGovernedViewModuleKeyV1,
  type SignalMentionScopeV1,
  type SignalPolicyEligibilityKeyV1,
  type SignalPolicyVisibilityClassV1,
  type SignalPolicyDenominatorKeyV1
} from "@noisia/query-engine";

import type { ResolvedSignalWorkspace } from "@/lib/data-os/signal-workspace";

export async function resolveSignalGovernedViewV1(
  workspace: ResolvedSignalWorkspace,
  input: { module_key: unknown; view_key: unknown },
  store: SignalGovernedViewResolverStore = postgresSignalGovernedViewResolverStore
): Promise<SignalGovernedViewDescriptorV1> {
  let moduleKey: SignalGovernedViewModuleKeyV1;
  let viewKey: SignalGovernedViewKeyV1;
  try {
    moduleKey = normalizeSignalGovernedViewModuleKeyV1(input.module_key);
    viewKey = normalizeSignalGovernedViewKeyV1(input.view_key);
    assertSignalGovernedViewCompatibilityV1(moduleKey, viewKey);
  } catch (error) {
    throw new SignalBackendContractError(
      "invalid_filter",
      error instanceof Error ? error.message : "Governed view identity is invalid.",
      { reason: "governed_view_identity_invalid" }
    );
  }

  const row = await store.loadCurrentBinding({ workspaceId: workspace.id, moduleKey, viewKey });
  if (!row) {
    return resolveOperationalBrandBridge(workspace, moduleKey, viewKey, store);
  }
  const bindingIsEffective = isEffectiveAt(
    row.binding_effective_from,
    row.binding_effective_to,
    row.evaluation_now
  );
  const policyIsEffective = isEffectiveAt(
    row.policy_effective_from,
    row.policy_effective_to,
    row.evaluation_now
  );
  if (row.workspace_id !== workspace.id
    || row.module_key !== moduleKey
    || row.view_key !== viewKey
    || row.binding_status !== "current"
    || !bindingIsEffective
    || row.policy_workspace_id !== workspace.id
    || row.policy_status !== "active"
    || !policyIsEffective
    || row.bundle_definition_hash !== row.policy_definition_hash
    || !row.population_id
    || row.population_workspace_id !== workspace.id
    || !["draft", "active"].includes(row.population_status ?? "")
    || !row.population_key
    || !row.population_version
    || !row.population_definition_hash
    || !row.membership_digest
    || !row.policy_compilation_id
    || row.compilation_workspace_id !== workspace.id
    || row.compilation_policy_bundle_id !== row.policy_bundle_id
    || row.compilation_population_id !== row.population_id
    || row.compilation_population_version !== row.population_version
    || row.compilation_status !== "ready"
    || row.compilation_is_current !== true
    || row.compilation_policy_definition_hash !== row.policy_definition_hash
    || row.compilation_population_definition_hash !== row.population_definition_hash
    || row.compilation_membership_digest !== row.membership_digest
    || row.compilation_invalidated
    || row.compilation_module_key !== moduleKey
    || row.compilation_view_key !== viewKey
    || !row.compilation_temporally_valid
    || !row.governance_data_watermark_id
    || row.governance_data_watermark_workspace_id !== workspace.id
    || row.governance_data_watermark_population_id !== row.population_id
    || !row.population_derivation_valid
    || !row.live_entity_authority_valid) {
    throw unavailable("governed_view_binding_contract_invalid");
  }

  try {
    const definition = validateSignalPopulationPolicyBundleDefinitionV1({
      contract_version: SIGNAL_GOVERNED_VIEWS_CONTRACT_VERSION,
      workspace_id: row.workspace_id,
      policy_key: row.policy_key,
      policy_version: row.policy_version,
      authorized_modules: row.authorized_modules,
      allowed_scopes: row.allowed_scopes as SignalMentionScopeV1[],
      allowed_entities: row.allowed_entities,
      acceptance_status: row.acceptance_status,
      quality_contract_status: row.quality_contract_status,
      quality_policy_key: row.quality_policy_key,
      quality_policy_version: row.quality_policy_version,
      min_quality_score: row.min_quality_score,
      required_quality_flags: row.required_quality_flags,
      forbidden_quality_flags: row.forbidden_quality_flags,
      eligibility_policy: row.eligibility_policy as SignalPolicyEligibilityKeyV1,
      deduplication_policy: row.deduplication_policy,
      visibility_class: row.visibility_class as SignalPolicyVisibilityClassV1,
      denominator_key: row.denominator_key as SignalPolicyDenominatorKeyV1,
      period_start: row.period_start,
      period_end: row.period_end,
      timezone: row.timezone,
      retention_policy_ref: row.retention_policy_ref,
      licensing_policy_ref: row.licensing_policy_ref,
      data_governance_contract_status: row.data_governance_contract_status,
      quality_policy_id: row.quality_policy_id,
      required_usage_purposes: row.required_usage_purposes
    });
    const compiled = compileSignalPopulationPolicyBundleV1({
      policy_bundle_id: row.policy_bundle_id,
      definition_hash: row.policy_definition_hash,
      definition
    });
    const modulePlanHash = signalGovernedViewCompilationPlanHashV1({
      base_plan_hash: compiled.plan_hash,
      module_key: moduleKey,
      view_key: viewKey,
      authorized_modules: definition.authorized_modules,
      capability_usage_purposes: definition.required_usage_purposes
    });
    if (row.population_id && row.compiled_plan_hash !== modulePlanHash) {
      throw new Error("Governed population compilation hash is stale.");
    }
    assertSignalGovernedPolicyViewContractV1(moduleKey, viewKey, definition);
    const moduleUsagePurposes = signalDataUsagePurposesForModuleViewV1(moduleKey, viewKey);
    return {
      contract_version: SIGNAL_GOVERNED_VIEWS_CONTRACT_VERSION,
      workspace_id: workspace.id,
      module_key: moduleKey,
      view_key: viewKey,
      resolution_source: "governed-binding",
      binding: {
        workspace_id: workspace.id,
        binding_id: row.binding_id,
        binding_version: row.binding_version,
        module_key: moduleKey,
        view_key: viewKey
      },
      policy: compiled.policy,
      population: row.population_id && row.population_key && row.population_version
        && row.population_definition_hash
        ? {
            population_id: row.population_id,
            population_key: row.population_key,
            population_version: row.population_version,
            definition_hash: row.population_definition_hash,
            membership_digest: row.membership_digest,
            policy_compilation_id: row.policy_compilation_id,
            compiled_plan_hash: row.compiled_plan_hash,
            compilation_status: row.compilation_status as "ready"
          }
        : null,
      read_contract: {
        authority_source: "compiled-policy",
        predicate: {
          ...compiled.predicate,
          data_governance: {
            ...compiled.predicate.data_governance,
            required_usage_purposes: moduleUsagePurposes
          }
        }
      },
      visibility_class: definition.visibility_class,
      denominator: compiled.denominator
    };
  } catch {
    throw unavailable("governed_view_policy_contract_invalid");
  }
}

/**
 * Resolves the server-owned operational brand bridge without consulting a
 * possibly stale governed-view binding. This is intentionally separate from
 * the normal resolver: callers must first prove that their product-specific
 * result is complete for the current operational population.
 */
export function resolveSignalOperationalBrandBridgeV1(
  workspace: ResolvedSignalWorkspace,
  moduleKey: SignalGovernedViewModuleKeyV1,
  viewKey: SignalGovernedViewKeyV1,
  store: SignalGovernedViewResolverStore = postgresSignalGovernedViewResolverStore
) {
  return resolveOperationalBrandBridge(workspace, moduleKey, viewKey, store);
}

async function resolveOperationalBrandBridge(
  workspace: ResolvedSignalWorkspace,
  moduleKey: SignalGovernedViewModuleKeyV1,
  viewKey: SignalGovernedViewKeyV1,
  store: SignalGovernedViewResolverStore
): Promise<SignalGovernedViewDescriptorV1> {
  const bridgeEligible = viewKey === "brand"
    && ["brand-monitoring", "mentions", "topics-narratives"].includes(moduleKey);
  if (!bridgeEligible) throw unavailable("governed_view_binding_not_available");
  const bridge = await store.loadOperationalBrandBridge(workspace.id);
  if (!bridge || bridge.workspace_id !== workspace.id) {
    throw unavailable("operational_brand_bridge_not_available");
  }
  return {
    contract_version: SIGNAL_GOVERNED_VIEWS_CONTRACT_VERSION,
    workspace_id: workspace.id,
    module_key: moduleKey,
    view_key: viewKey,
    resolution_source: "operational-brand-bridge",
    binding: null,
    policy: {
      workspace_id: workspace.id,
      policy_bundle_id: null,
      policy_key: "operational-pointer-brand-bridge",
      policy_version: bridge.population_version,
      definition_hash: bridge.population_definition_hash
    },
    population: {
      population_id: bridge.population_id,
      population_key: bridge.population_key,
      population_version: bridge.population_version,
      definition_hash: bridge.population_definition_hash,
      membership_digest: bridge.membership_digest,
      policy_compilation_id: null,
      compiled_plan_hash: null,
      compilation_status: null
    },
    read_contract: {
      authority_source: "operational-population",
      acceptance_status: bridge.acceptance_status,
      allowed_scopes: bridge.allowed_scopes,
      min_quality_score: bridge.min_quality_score,
      period_start: bridge.period_start,
      period_end: bridge.period_end
    },
    visibility_class: "client-safe",
    denominator: {
      key: "eligible-canonical-roots",
      unit: "canonical-root",
      deduplication_policy: "canonical-root"
    }
  };
}

function unavailable(reason: string) {
  return new SignalBackendContractError(
    "not_available",
    "Governed view is unavailable for this workspace.",
    { reason }
  );
}

function isEffectiveAt(from: string, to: string | null, at: string): boolean {
  const fromMillis = Date.parse(from);
  const toMillis = to == null ? null : Date.parse(to);
  const atMillis = Date.parse(at);
  return Number.isFinite(fromMillis)
    && Number.isFinite(atMillis)
    && (toMillis == null || Number.isFinite(toMillis))
    && fromMillis <= atMillis
    && (toMillis == null || toMillis > atMillis);
}

const postgresSignalGovernedViewResolverStore = governedBindings(async () => (await import("@/lib/db")).pool);

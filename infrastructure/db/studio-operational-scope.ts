import {
  SignalBackendContractError, buildSignalMentionReadPredicateV1, buildSignalPopulationMentionReadPredicateV1,
  type SignalFilterV1, type SignalOperationalReadScopeDescriptorV1
} from "@noisia/query-engine";

type Workspace = { id: string; timezone: string };
export type Scope = {
  workspace: Workspace;
  mode: string;
  visibleSource: "legacy_corpus" | "governed_population";
  descriptor: Pick<SignalOperationalReadScopeDescriptorV1, "policy_key" | "workspace_id" | "legacy_corpus_id">;
  legacyCorpus: { id: string } | null;
  population: { id: string; version: number; definition_hash: string } | null;
};

export function buildSignalOperationalMentionReadPredicateV1(
  scope: Scope,
  filter: SignalFilterV1
) {
  if (scope.visibleSource === "governed_population") {
    if (!scope.population) {
      throw new SignalBackendContractError(
        "not_available",
        "Governed serving requires an active operational population.",
        { reason: "operational_population_not_available" }
      );
    }
    if (filter.dimensions.corpus_scope?.length) {
      throw new SignalBackendContractError(
        "unsupported_dimension",
        "Operational scope is resolved server-side and cannot be selected by the client.",
        { field: "dimension.corpus_scope", policy_key: scope.descriptor.policy_key }
      );
    }
    return buildSignalPopulationMentionReadPredicateV1(
      filter,
      scope.population.id,
      scope.workspace.id
    );
  }
  if (!scope.legacyCorpus) {
    throw new SignalBackendContractError(
      "not_available",
      "Legacy serving requires an operational corpus.",
      { reason: "legacy_serving_corpus_not_available" }
    );
  }
  const predicate = buildSignalMentionReadPredicateV1(
    filter,
    [scope.legacyCorpus.id],
    scope.workspace.id
  );
  // The legacy predicate scopes the corpus but uses workspace only for some dimensions.
  return {
    ...predicate,
    sql: `(${predicate.sql}) AND m.workspace_id = $${predicate.params.length + 1}::uuid`,
    params: [...predicate.params, scope.workspace.id]
  };
}

import { openLimit, sealLimit } from "../api/operation-quote";
import { operationView } from "../api/operation-view";
import type {
  SignalWorkspaceEmbeddingsQuoteV1,
  SignalWorkspaceEmbeddingsStatusV1,
  SignalWorkspaceTopicPrototypesQuoteV1,
  SignalWorkspaceTopicPrototypesStatusV1,
} from "@noisia/db";

type Access = {
  can_execute: boolean;
  provider_available: boolean;
  max_run_cost_micro_usd: number | null;
  optional_strict_cap?: boolean;
  request_scope: string;
};
export type RawCorpusStatus = SignalWorkspaceEmbeddingsStatusV1 & Access;
export type RawCorpusQuote = SignalWorkspaceEmbeddingsQuoteV1 & Access;
export type RawTopicStatus = SignalWorkspaceTopicPrototypesStatusV1 & Access;
export type RawTopicQuote = SignalWorkspaceTopicPrototypesQuoteV1 & Access;

function check(value: number) {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error("invalid_receipt");
  return value > 0;
}

function flags<
  T extends {
    reserved_micro_usd: number;
    unknown_reserved_micro_usd: number;
    observed_exception_micro_usd: number;
    hard_cap_micro_usd: number | null;
    settled_micro_usd: number;
    estimated_upper_micro_usd: number;
  },
>(run: T | null) {
  if (!run) return null;
  check(run.settled_micro_usd);
  check(run.estimated_upper_micro_usd);
  if (run.hard_cap_micro_usd !== null) check(run.hard_cap_micro_usd);
  return {
    ...operationView(run),
    has_reservation: check(run.reserved_micro_usd),
    has_unknown: check(run.unknown_reserved_micro_usd),
    has_exception: check(run.observed_exception_micro_usd),
  };
}

export function preparationStatus<T extends RawCorpusStatus | RawTopicStatus>(status: T) {
  const { active_run, latest_run, latest_completed, request_run, ...rest } = status;
  return {
    ...operationView(rest),
    active_run: flags<NonNullable<T["active_run"]>>(active_run),
    latest_run: flags<NonNullable<T["latest_run"]>>(latest_run),
    latest_completed: flags<NonNullable<T["latest_completed"]>>(latest_completed),
    request_run: flags<NonNullable<T["request_run"]>>(request_run),
  };
}

export function preparationQuote<T extends RawCorpusQuote | RawTopicQuote>(quote: T, actor: string) {
  const {
    workspace_id: workspace,
    estimated_upper_micro_usd: estimate,
    required_cap_micro_usd: required,
    max_run_cost_micro_usd: maximum,
    resume_run_id,
    quote_digest,
  } = quote;
  const corpus = "preparation_run_id" in quote;
  check(estimate);
  check(quote.tokens_upper);
  if (resume_run_id !== null && (typeof resume_run_id !== "string" || !resume_run_id ||
      (corpus && !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/iu.test(resume_run_id)))) throw Error("invalid_resume");
  if (maximum !== null) check(maximum);
  if (required !== null) check(required);
  if (resume_run_id ? required === null && !(corpus && quote.optional_strict_cap) : required !== null)
    throw new Error("invalid_resume");
  const limit = resume_run_id ? required : estimate;
  const cache_only =
    corpus &&
    quote.total_asset_chunks > 0 &&
    quote.missing_asset_chunks === 0 &&
    quote.cached_asset_chunks === quote.total_asset_chunks &&
    quote.full_text_bytes === 0 &&
    quote.tokens_upper === 0 &&
    estimate === 0 &&
    limit === 0;
  const recover = !corpus && Boolean(resume_run_id) && !quote.requires_provider;
  const allowed =
    (limit === null || limit >= estimate) &&
    (maximum === null || recover || (limit !== null && limit <= maximum)) &&
    (corpus || quote.requires_provider || recover || limit === 0);
  const action = corpus ? "embeddings" : "prototypes";
  const basis = [corpus ? quote.preparation_run_id : quote.plan_digest, quote_digest, cache_only];
  return {
    ...operationView(quote),
    cache_only,
    can_resume: Boolean(resume_run_id),
    resume_without_limit: limit === null,
    exceeds_limit: !allowed,
    limit_reference: allowed && quote.can_execute ? sealLimit({ workspace, actor, action, basis }, limit) : null,
  };
}

export function preparationRequest(
  input: Record<string, unknown>,
  actor: string,
  workspace: string,
  action: "embeddings" | "prototypes",
) {
  const { cache_only, limit_reference, ...body } = input;
  if ("hard_cap_micro_usd" in body || typeof cache_only !== "boolean") throw new Error("invalid_request");
  const basis = [
    action === "embeddings" ? body.preparation_run_id : body.plan_digest,
    body.quote_digest,
    cache_only,
  ];
  return { ...body, hard_cap_micro_usd: openLimit({ actor, workspace, action, basis }, limit_reference) };
}

export type EmbeddingStatusView = ReturnType<typeof preparationStatus<RawCorpusStatus>>;
export type EmbeddingQuoteView = ReturnType<typeof preparationQuote<RawCorpusQuote>>;
export type TopicStatusView = ReturnType<typeof preparationStatus<RawTopicStatus>>;
export type TopicQuoteView = ReturnType<typeof preparationQuote<RawTopicQuote>>;

import { createHash } from "node:crypto";
import { z } from "zod";
import { signalTopicLocalizationSchemaV1 } from "./signal-topic-localization-v1";
import { signalWorkspaceEmbeddingDigestV1 as digest } from "./signal-workspace-embeddings-v1";
import {
  SIGNAL_WORKSPACE_MASS_LABELING_EDITORIAL_CONFIGURATION_V1 as configuration,
  SIGNAL_WORKSPACE_MASS_LABELING_CONSOLIDATION_PROMPT_V1 as prompt,
  SIGNAL_WORKSPACE_MASS_LABELING_CONSOLIDATION_SCHEMA_V1 as schema,
  SIGNAL_WORKSPACE_MASS_LABELING_MULTILINGUAL_CONFIGURATION_V1,
  SIGNAL_WORKSPACE_MASS_LABELING_MULTILINGUAL_CONSOLIDATION_PROMPT_V1,
  SIGNAL_WORKSPACE_MASS_LABELING_MULTILINGUAL_CONSOLIDATION_SCHEMA_V1,
  SIGNAL_WORKSPACE_MASS_LABELING_PRODUCT_CONFIGURATION_V2,
  SIGNAL_WORKSPACE_MASS_LABELING_PRODUCT_LEGACY_CONFIGURATION_V2,
  SIGNAL_WORKSPACE_MASS_LABELING_PRODUCT_CONSOLIDATION_LEGACY_PROMPT_V2,
  SIGNAL_WORKSPACE_MASS_LABELING_PRODUCT_CONSOLIDATION_PROMPT_V2,
  SIGNAL_WORKSPACE_MASS_LABELING_PRODUCT_CONSOLIDATION_SCHEMA_V2,
  parseSignalWorkspaceInterpretationConfigurationV1,
  signalWorkspaceInterpretationCostV1,
  type SignalWorkspaceInterpretationConfigurationV1,
  type SignalWorkspaceInterpretationUsageV1,
} from "./signal-workspace-interpretation-v1";

export const MASS_LABELING_CONSOLIDATION_CONTRACT_V1 =
  "workspace-mass-labeling-consolidation-v1" as const;
const groupId = z.string().regex(/^(open|guided):[A-Za-z0-9_.:-]{1,180}$/u);
const sha = z.string().regex(/^sha256:[0-9a-f]{64}$/u);
const text = (maximum: number) =>
  z
    .string()
    .min(1)
    .max(maximum)
    .refine((value) => value.trim().length > 0);
const sourceGroup = z
  .object({
    group_id: groupId,
    cluster_digest: sha,
    name: text(160).nullable(),
    definition: text(1200).nullable(),
    localization: signalTopicLocalizationSchemaV1.nullable().optional(),
    status: z.enum(["coherent", "mixed", "insufficient"]),
    source_artifact_id: z.string().uuid(),
  })
  .strict();
export const massLabelingCategoryContextSchemaV2 = z.object({ category: text(160), terms: z.array(text(160)).min(1).max(200) }).strict();
export type MassLabelingCategoryContextV2 = z.infer<typeof massLabelingCategoryContextSchemaV2>;
const catalog = z
  .object({
    topics: z
      .array(
        z
          .object({
            topic_key: z
              .string()
              .max(120)
              .regex(/^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/u),
            name: text(160),
            definition: text(1200),
            localization: signalTopicLocalizationSchemaV1.optional(),
            group_ids: z.array(groupId).min(1).max(200),
          })
          .strict(),
      )
      .max(200),
    category_lexicon: massLabelingCategoryContextSchemaV2.optional(),
    excluded_groups: z
      .array(z.object({ group_id: groupId, reason: text(300) }).strict())
      .max(200),
  })
  .strict();
export type MassLabelingSourceGroupV1 = z.infer<typeof sourceGroup>;
export type MassLabelingConsolidationOutputV1 = z.infer<typeof catalog>;
export type MassLabelingConsolidationBatchV1 = {
  workspace_id: string;
  source_engine_execution_id: string;
  source_groups: MassLabelingSourceGroupV1[];
  source_groups_digest: string;
  request_digest: string;
  request_body: string;
  configuration: typeof configuration | typeof SIGNAL_WORKSPACE_MASS_LABELING_MULTILINGUAL_CONFIGURATION_V1 | typeof SIGNAL_WORKSPACE_MASS_LABELING_PRODUCT_CONFIGURATION_V2 | typeof SIGNAL_WORKSPACE_MASS_LABELING_PRODUCT_LEGACY_CONFIGURATION_V2;
  category_context?: MassLabelingCategoryContextV2;
  reserved_micro_usd: number;
};
const fail = (): never => {
  throw new Error("mass_consolidation_contract_invalid");
};

/** Only generated group summaries cross this boundary. Canonical mention text,
 * roots, examples and the delivered-study taxonomy have no input field. */
export function buildMassLabelingConsolidationRequestV1(args: {
  workspace_id: string;
  source_engine_execution_id: string;
  source_groups: MassLabelingSourceGroupV1[];
  configuration?: SignalWorkspaceInterpretationConfigurationV1;
  category_context?: MassLabelingCategoryContextV2;
}): MassLabelingConsolidationBatchV1 {
  const parsedConfiguration = parseSignalWorkspaceInterpretationConfigurationV1(args.configuration ?? configuration);
  if (parsedConfiguration !== configuration && parsedConfiguration !== SIGNAL_WORKSPACE_MASS_LABELING_MULTILINGUAL_CONFIGURATION_V1 && parsedConfiguration !== SIGNAL_WORKSPACE_MASS_LABELING_PRODUCT_CONFIGURATION_V2
    && parsedConfiguration !== SIGNAL_WORKSPACE_MASS_LABELING_PRODUCT_LEGACY_CONFIGURATION_V2) return fail();
  const selected = parsedConfiguration as MassLabelingConsolidationBatchV1["configuration"];
  const multilingual = "localization_contract_version" in selected;
  const product = "category_lexicon_contract_version" in selected;
  if (product && !massLabelingCategoryContextSchemaV2.safeParse(args.category_context).success) return fail();
  const parsed = z
    .object({
      workspace_id: z.string().uuid(),
      source_engine_execution_id: z.string().uuid(),
      source_groups: z.array(sourceGroup).min(1).max(200),
      configuration: z.unknown().optional(),
      category_context: massLabelingCategoryContextSchemaV2.optional(),
    })
    .strict()
    .safeParse(args);
  if (!parsed.success) return fail();
  const groups = parsed.data.source_groups.sort((left, right) =>
    left.group_id.localeCompare(right.group_id),
  );
  if (new Set(groups.map((group) => group.group_id)).size !== groups.length)
    return fail();
  const source_groups_digest = digest(groups);
  const productPrompt = selected === SIGNAL_WORKSPACE_MASS_LABELING_PRODUCT_LEGACY_CONFIGURATION_V2
    ? SIGNAL_WORKSPACE_MASS_LABELING_PRODUCT_CONSOLIDATION_LEGACY_PROMPT_V2
    : SIGNAL_WORKSPACE_MASS_LABELING_PRODUCT_CONSOLIDATION_PROMPT_V2;
  const request_body = JSON.stringify({
    model: selected.model,
    max_tokens: selected.consolidation_max_output_tokens,
    stream: false,
    thinking: { type: "disabled" },
    system: product ? productPrompt : multilingual ? SIGNAL_WORKSPACE_MASS_LABELING_MULTILINGUAL_CONSOLIDATION_PROMPT_V1 : prompt,
    output_config: { effort: "high", format: { type: "json_schema", schema: product ? SIGNAL_WORKSPACE_MASS_LABELING_PRODUCT_CONSOLIDATION_SCHEMA_V2 : multilingual ? SIGNAL_WORKSPACE_MASS_LABELING_MULTILINGUAL_CONSOLIDATION_SCHEMA_V1 : schema } },
    messages: [
      {
        role: "user",
        content: JSON.stringify({
          contract_version: MASS_LABELING_CONSOLIDATION_CONTRACT_V1,
          stage: "global-consolidation-v1",
          workspace_id: args.workspace_id,
          source_engine_execution_id: args.source_engine_execution_id,
          output_locale: multilingual ? "en-US" : "pt-BR",
          source_groups_digest,
          ...(product ? { category_context: args.category_context } : {}),
          groups,
        }),
      },
    ],
  });
  const bytes = Buffer.byteLength(request_body);
  if (bytes > 786_432)
    throw new Error("mass_consolidation_request_capacity_exceeded");
  return {
    ...parsed.data,
    source_groups: groups,
    source_groups_digest,
    request_body,
    configuration: selected,
    request_digest: digest({
      stage: "global-consolidation-v1",
      request_body,
      configuration: selected,
    }),
    reserved_micro_usd: signalWorkspaceInterpretationCostV1(
      {
        input_tokens: bytes * 4 + 8192,
        output_tokens: selected.consolidation_max_output_tokens,
        cache_read_input_tokens: 0,
        cache_creation_input_tokens: 0,
      },
      selected,
    ),
  };
}

const topicKeyPattern = /^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/u;
/** A topic key is a handle the model makes up for a topic of its own answer. Nothing refers to it before the
 * answer is read, and it carries no meaning the name and the definition do not. A key written with an accent, a
 * capital or a space breaks the contract of the whole map for a spelling: one such key in ninety-nine topics left a
 * brand without a map. So a key outside the alphabet is rewritten inside it, always the same way: accents off, lower
 * case, anything else to an underscore, and a number at the end if that key is already taken. Keys that are already
 * well formed are never touched, and nothing else of the answer is. Two well-formed keys that are the same are
 * still a fault. The stored answer keeps its bytes; every reader of it applies this before the contract.
 *
 * This is version 1 of the rewriting, and what it gives is sealed in stored checkpoints: in the map's keys and in the
 * record `workspace-mass-labeling-topic-key-rewrite-v1`. It must not change. Another way of rewriting is another
 * function and another version of the record, and a reader picks the function by the version the checkpoint names. */
export function canonicalMassLabelingTopicKeysV1<T>(value: T): T {
  if (!value || typeof value !== "object" || !Array.isArray((value as { topics?: unknown }).topics)) return value;
  const topics = (value as unknown as { topics: unknown[] }).topics;
  const formed = (key: unknown): boolean => typeof key === "string" && key.length <= 120 && topicKeyPattern.test(key);
  const keyOf = (topic: unknown) => topic && typeof topic === "object" ? (topic as { topic_key?: unknown }).topic_key : undefined;
  const taken = new Set(topics.map(keyOf).filter((key): key is string => formed(key)));
  let changed = false;
  const next = topics.map(topic => {
    const key = keyOf(topic);
    if (typeof key !== "string" || formed(key)) return topic;
    let base = key.normalize("NFKD").replace(/\p{M}+/gu, "").toLowerCase().replace(/[^a-z0-9]+/gu, "_").replace(/^_+|_+$/gu, "");
    if (!/^[a-z]/u.test(base)) base = `t_${base}`;
    base = base.slice(0, 120).replace(/_+$/gu, "");
    let candidate = base;
    for (let number = 2; taken.has(candidate); number++) {
      const suffix = `_${number}`;
      candidate = `${base.slice(0, 120 - suffix.length).replace(/_+$/gu, "")}${suffix}`;
    }
    taken.add(candidate); changed = true;
    return { ...(topic as object), topic_key: candidate };
  });
  return changed ? { ...value, topics: next } : value;
}

export const MASS_LABELING_TOPIC_KEY_REWRITE_CONTRACT_V1 = "workspace-mass-labeling-topic-key-rewrite-v1" as const;
export type MassLabelingTopicKeyRewriteRecordV1 = {
  contract_version: typeof MASS_LABELING_TOPIC_KEY_REWRITE_CONTRACT_V1; decided_by: "engine";
  /** In the order of the stored answer, which is also the order that settles two keys that would collide. */
  rewrites: Array<{ from: string; to: string }>;
};
/** What the map's checkpoint says about the keys the engine rewrote: each key as the model wrote it and as the map
 * carries it. A pure function of the stored answer, so every later reading of that answer gives the same record,
 * the same keys and the same numbers on the ones that collided. Null when no key was rewritten, or when the stored
 * bytes are not an answer at all. */
export function massLabelingTopicKeyRewriteRecordV1(raw: string): MassLabelingTopicKeyRewriteRecordV1 | null {
  let answer: unknown;
  try { answer = parseMassLabelingConsolidationEnvelopeV1(raw).value; } catch { return null; }
  const keys = (value: unknown) => value && typeof value === "object" && Array.isArray((value as { topics?: unknown }).topics)
    ? (value as { topics: Array<{ topic_key?: unknown } | null> }).topics.map(topic => topic?.topic_key) : [];
  const before = keys(answer), after = keys(canonicalMassLabelingTopicKeysV1(answer));
  const rewrites = before.flatMap((from, index) => typeof from === "string" && typeof after[index] === "string" && from !== after[index]
    ? [{ from, to: after[index] as string }] : []);
  return rewrites.length ? { contract_version: MASS_LABELING_TOPIC_KEY_REWRITE_CONTRACT_V1, decided_by: "engine", rewrites } : null;
}

export function validateMassLabelingConsolidationOutputV1(
  groups: MassLabelingSourceGroupV1[],
  value: unknown,
): MassLabelingConsolidationOutputV1 {
  const parsed = catalog.safeParse(value);
  if (!parsed.success) return fail();
  const expected = new Set(groups.map((group) => group.group_id));
  const insufficient = new Set(groups.filter(group => group.status === "insufficient").map(group => group.group_id));
  const seen = new Set<string>(),
    keys = new Set<string>();
  const accept = (id: string) => {
    if (!expected.has(id) || seen.has(id)) return fail();
    seen.add(id);
  };
  for (const topic of parsed.data.topics) {
    if (topic.localization && (topic.name !== topic.localization.en.name || topic.definition !== topic.localization.en.definition)) return fail();
    if (keys.has(topic.topic_key) || topic.group_ids.some(id => insufficient.has(id))) return fail();
    keys.add(topic.topic_key);
    topic.group_ids.forEach(accept);
    topic.group_ids.sort();
  }
  parsed.data.excluded_groups.forEach((group) => accept(group.group_id));
  if (seen.size !== expected.size) return fail();
  return {
    ...(parsed.data.category_lexicon ? { category_lexicon: parsed.data.category_lexicon } : {}),
    topics: parsed.data.topics.sort((left, right) =>
      left.topic_key.localeCompare(right.topic_key),
    ),
    excluded_groups: parsed.data.excluded_groups.sort((left, right) =>
      left.group_id.localeCompare(right.group_id),
    ),
  };
}

/** Reparse the exact stored provider bytes when adopting the final map. */
export function parseMassLabelingConsolidationResponseV1(
  batch: MassLabelingConsolidationBatchV1, raw: string,
): { output: MassLabelingConsolidationOutputV1; usage: SignalWorkspaceInterpretationUsageV1 } {
  const parsed = parseMassLabelingConsolidationEnvelopeV1(raw);
  const output = validateMassLabelingConsolidationOutputV1(batch.source_groups, canonicalMassLabelingTopicKeysV1(parsed.value));
  if ("localization_contract_version" in batch.configuration && output.topics.some(topic => !topic.localization)) return fail();
  if ("category_lexicon_contract_version" in batch.configuration
    && (!output.category_lexicon || output.category_lexicon.category !== batch.category_context?.category)) return fail();
  return { output, usage: parsed.usage };
}

function parseMassLabelingConsolidationEnvelopeV1(raw: string): {
  value: unknown; usage: SignalWorkspaceInterpretationUsageV1;
} {
  if (Buffer.byteLength(raw) > 1_048_576)
    throw new Error("mass_consolidation_response_capacity_exceeded");
  const response = z
    .object({
      model: z.literal(configuration.model),
      type: z.literal("message"),
      role: z.literal("assistant"),
      stop_reason: z.literal("end_turn"),
      usage: z
        .object({
          input_tokens: z.number().int().nonnegative().safe(),
          output_tokens: z.number().int().nonnegative().safe(),
          cache_read_input_tokens: z
            .number()
            .int()
            .nonnegative()
            .safe()
            .default(0),
          cache_creation_input_tokens: z
            .number()
            .int()
            .nonnegative()
            .safe()
            .default(0),
          cache_creation: z
            .object({ ephemeral_1h_input_tokens: z.literal(0).optional() })
            .passthrough()
            .optional(),
        })
        .passthrough(),
      content: z.array(
        z
          .object({ type: z.string(), text: z.string().optional() })
          .passthrough(),
      ),
    })
    .passthrough()
    .safeParse(JSON.parse(raw));
  if (!response.success) return fail();
  const blocks = response.data.content.filter((block) => block.type === "text");
  if (
    blocks.length !== 1 ||
    !blocks[0]?.text ||
    response.data.content.some(
      (block) =>
        !["text", "thinking", "redacted_thinking"].includes(block.type),
    )
  )
    return fail();
  const {
    input_tokens,
    output_tokens,
    cache_read_input_tokens,
    cache_creation_input_tokens,
  } = response.data.usage;
  return {
    value: JSON.parse(blocks[0].text),
    usage: {
      input_tokens,
      output_tokens,
      cache_read_input_tokens,
      cache_creation_input_tokens,
    },
  };
}

/** Why a stored answer does not meet the contract, for the log: counts and the contract's own field names and
 * codes. Never a key, a name, a definition, a reason or any other word of the answer. It decides nothing. */
export function diagnoseMassLabelingConsolidationResponseV1(batch: MassLabelingConsolidationBatchV1, raw: string): Record<string, unknown> {
  const report: Record<string, unknown> = { bytes: Buffer.byteLength(raw), over_capacity: Buffer.byteLength(raw) > 1_048_576 };
  let body: Record<string, unknown>;
  try { body = JSON.parse(raw); } catch { return { ...report, envelope: "not_json" }; }
  if (!body || typeof body !== "object" || Array.isArray(body)) return { ...report, envelope: "not_an_object" };
  const word = (value: unknown) => typeof value === "string" && /^[a-z_]{1,40}$/u.test(value) ? value : value === undefined ? "absent" : "other";
  const content = Array.isArray(body.content) ? body.content as Array<{ type?: unknown; text?: unknown }> : [];
  const texts = content.filter(block => block?.type === "text");
  Object.assign(report, { model_matches: body.model === batch.configuration.model, type: word(body.type), role: word(body.role),
    stop_reason: word(body.stop_reason), text_blocks: texts.length, other_blocks: content.length - texts.length });
  if (texts.length !== 1 || typeof texts[0]!.text !== "string") return { ...report, envelope: "text_block_invalid" };
  let answer: unknown;
  try { answer = JSON.parse(texts[0]!.text); } catch { return { ...report, envelope: "ok", output: "not_json" }; }
  const canonical = canonicalMassLabelingTopicKeysV1(answer);
  const topicsOf = (value: unknown) => value && typeof value === "object" && Array.isArray((value as { topics?: unknown }).topics)
    ? (value as { topics: Array<Record<string, unknown>> }).topics : [];
  const before = topicsOf(answer), topics = topicsOf(canonical);
  const excluded = canonical && typeof canonical === "object" && Array.isArray((canonical as { excluded_groups?: unknown }).excluded_groups)
    ? (canonical as { excluded_groups: Array<Record<string, unknown>> }).excluded_groups : [];
  const checked = catalog.safeParse(canonical), schema_issues: Record<string, number> = {};
  if (!checked.success) for (const issue of checked.error.issues.slice(0, 500)) {
    const where = `${issue.path.map(part => typeof part === "number" ? "[]" : part).join(".")} :: ${issue.code}`;
    if (where in schema_issues || Object.keys(schema_issues).length < 20) schema_issues[where] = (schema_issues[where] ?? 0) + 1;
  }
  const expected = new Set(batch.source_groups.map(group => group.group_id));
  const insufficient = new Set(batch.source_groups.filter(group => group.status === "insufficient").map(group => group.group_id));
  const places = new Map<string, number>();
  const placed = topics.flatMap(topic => Array.isArray(topic?.group_ids) ? topic.group_ids as unknown[] : []).filter((id): id is string => typeof id === "string");
  for (const id of [...placed, ...excluded.map(group => group?.group_id).filter((id): id is string => typeof id === "string")])
    places.set(id, (places.get(id) ?? 0) + 1);
  const keys = topics.map(topic => topic?.topic_key);
  const lexicon = canonical && typeof canonical === "object" ? (canonical as { category_lexicon?: { category?: unknown } }).category_lexicon : undefined;
  return { ...report, envelope: "ok", output: checked.success ? "schema_valid" : "schema_invalid", schema_issues,
    topics: topics.length, excluded_groups: excluded.length, source_groups: expected.size,
    topic_keys_rewritten: topics.filter((topic, index) => topic?.topic_key !== before[index]?.topic_key).length,
    duplicate_topic_keys: keys.length - new Set(keys).size,
    groups_in_more_than_one_place: [...places.values()].filter(count => count > 1).length,
    groups_missing: [...expected].filter(id => !places.has(id)).length,
    groups_unknown: [...places.keys()].filter(id => !expected.has(id)).length,
    insufficient_groups_in_a_topic: placed.filter(id => insufficient.has(id)).length,
    topics_without_localization: "localization_contract_version" in batch.configuration ? topics.filter(topic => !topic?.localization).length : 0,
    localization_differs_from_name: topics.filter(topic => {
      const en = (topic?.localization as { en?: { name?: unknown; definition?: unknown } } | undefined)?.en;
      return Boolean(topic?.localization) && (topic.name !== en?.name || topic.definition !== en?.definition); }).length,
    category_lexicon: !("category_lexicon_contract_version" in batch.configuration) ? "not_required" : !lexicon ? "absent"
      : lexicon.category !== batch.category_context?.category ? "category_differs" : "ok" };
}

/** Known metering can be settled even when the structured result is invalid. */
export function massLabelingConsolidationUsageV1(
  raw: string,
): SignalWorkspaceInterpretationUsageV1 | null {
  try {
    const body = JSON.parse(raw);
    if (body?.model !== configuration.model || !body.usage) return null;
    const usage = {
      input_tokens: body.usage.input_tokens,
      output_tokens: body.usage.output_tokens,
      cache_read_input_tokens: body.usage.cache_read_input_tokens ?? 0,
      cache_creation_input_tokens: body.usage.cache_creation_input_tokens ?? 0,
    };
    if (
      Object.values(usage).some(
        (value) => !Number.isSafeInteger(value) || value < 0,
      ) ||
      (body.usage.cache_creation?.ephemeral_1h_input_tokens ?? 0) !== 0
    )
      return null;
    return usage;
  } catch {
    return null;
  }
}


const receiptRecoveryDecision = z.object({
  contract_version: z.literal("workspace-mass-labeling-receipt-recovery-v1"),
  workspace_id: z.string().uuid(), execution_id: z.string().uuid(), call_id: z.string().uuid(),
  request_digest: sha, response_sha256: sha, source_groups_digest: sha,
  topic_key_changes: z.array(z.object({ from: text(120), to: catalog.shape.topics.element.shape.topic_key }).strict()).length(3),
  assignment_resolution: z.object({
    method: z.literal("source_segments_and_exact_remaining_summary"), group_id: groupId,
    keep_topic_key: text(120), remove_topic_key: text(120),
    definition_omission: z.object({ unit: z.literal("unicode_code_points"),
      prefix_length: z.number().int().positive().max(1200), removed_length: z.number().int().positive().max(1200),
      suffix_length: z.number().int().positive().max(1200) }).strict(),
  }).strict(),
}).strict();
const receiptRecoveryDecisionV2 = z.object({
  contract_version: z.literal("workspace-mass-labeling-receipt-recovery-v2"),
  workspace_id: z.string().uuid(), execution_id: z.string().uuid(), call_id: z.string().uuid(),
  request_digest: sha, response_sha256: sha, source_groups_digest: sha,
  singleton_exclusions: z.array(z.object({ group_id: groupId,
    topic_key: catalog.shape.topics.element.shape.topic_key, reason_sha256: sha }).strict()).min(1).max(2),
  english_definition_reconciliations: z.array(z.object({
    topic_key: catalog.shape.topics.element.shape.topic_key,
    original_definition_sha256: sha, english_definition_sha256: sha,
  }).strict()).length(1),
}).strict();
export type MassLabelingConsolidationRecoveryDecisionV2 = z.infer<typeof receiptRecoveryDecisionV2>;
export type MassLabelingConsolidationRecoveryDecisionV1 = z.infer<typeof receiptRecoveryDecision> | MassLabelingConsolidationRecoveryDecisionV2;

export function parseMassLabelingConsolidationRecoveryDecisionV1(value: unknown): MassLabelingConsolidationRecoveryDecisionV1 {
  const parsed = z.union([receiptRecoveryDecision, receiptRecoveryDecisionV2]).safeParse(value);
  if (!parsed.success) return fail();
  return parsed.data;
}

/** Replay a single explicitly authorized global receipt. The original envelope
 * and strict historical parser remain the source of metering and validation. */
export function recoverMassLabelingConsolidationResponseV1(
  batch: MassLabelingConsolidationBatchV1, raw: string, decisionValue: unknown,
): { output: MassLabelingConsolidationOutputV1; usage: SignalWorkspaceInterpretationUsageV1 } {
  const decision = parseMassLabelingConsolidationRecoveryDecisionV1(decisionValue);
  if (decision.contract_version === "workspace-mass-labeling-receipt-recovery-v2") {
    const expected = buildMassLabelingConsolidationRecoveryDecisionV2({ batch, raw_response: raw, call_id: decision.call_id });
    if (digest(expected) !== digest(decision)) return fail();
    return recoverNativeConsolidationV2(batch, raw).parsed;
  }
  const rebuilt = buildMassLabelingConsolidationRequestV1({ workspace_id: batch.workspace_id,
    source_engine_execution_id: batch.source_engine_execution_id, source_groups: batch.source_groups });
  if (digest(rebuilt) !== digest(batch) || decision.workspace_id !== batch.workspace_id
    || decision.execution_id !== batch.source_engine_execution_id || decision.request_digest !== batch.request_digest
    || decision.source_groups_digest !== batch.source_groups_digest
    || decision.response_sha256 !== `sha256:${createHash("sha256").update(raw).digest("hex")}`) return fail();
  const parsed = parseMassLabelingConsolidationEnvelopeV1(raw);
  const recoverable = catalog.extend({ topics: z.array(catalog.shape.topics.element.extend({ topic_key: text(120) })).max(200) })
    .safeParse(parsed.value);
  if (!recoverable.success) return fail();
  const output = recoverable.data;
  if (new Set(output.topics.map(topic => topic.topic_key)).size !== output.topics.length) return fail();
  const changes = new Map<string, string>();
  for (const change of decision.topic_key_changes) {
    const decomposed = change.from.normalize("NFKD"), marks = decomposed.match(/\p{M}/gu) ?? [];
    if (changes.has(change.from) || marks.length !== 1 || decomposed !== change.from.normalize("NFD")
      || change.from === change.to || decomposed.replace(/\p{M}/gu, "") !== change.to
      || output.topics.filter(topic => topic.topic_key === change.from).length !== 1) return fail();
    changes.set(change.from, change.to);
  }
  const resolution = decision.assignment_resolution;
  const keep = output.topics.find(topic => topic.topic_key === resolution.keep_topic_key);
  const remove = output.topics.find(topic => topic.topic_key === resolution.remove_topic_key);
  if (!keep || !remove || keep === remove || keep.group_ids.length !== 1 || remove.group_ids.length !== 2
    || keep.group_ids[0] !== resolution.group_id || !remove.group_ids.includes(resolution.group_id)) return fail();
  const memberships = new Map<string, string[]>();
  for (const topic of output.topics) for (const group of topic.group_ids) {
    const keys = memberships.get(group) ?? []; keys.push(topic.topic_key); memberships.set(group, keys);
  }
  const duplicated = [...memberships].filter(([, keys]) => keys.length > 1);
  if (duplicated.length !== 1 || duplicated[0]![0] !== resolution.group_id || duplicated[0]![1].length !== 2) return fail();
  const source = batch.source_groups.find(group => group.group_id === resolution.group_id);
  const remainingId = remove.group_ids.find(group => group !== resolution.group_id);
  const remaining = batch.source_groups.find(group => group.group_id === remainingId);
  if (!source || source.status === "insufficient" || source.name !== keep.name || source.definition === null
    || !remaining || remaining.status === "insufficient" || remaining.name !== remove.name || remaining.definition !== remove.definition)
    return fail();
  const original = Array.from(source.definition), omitted = resolution.definition_omission;
  if (original.length !== omitted.prefix_length + omitted.removed_length + omitted.suffix_length
    || original.slice(0, omitted.prefix_length).join("") + original.slice(-omitted.suffix_length).join("") !== keep.definition)
    return fail();
  remove.group_ids = remove.group_ids.filter(group => group !== resolution.group_id);
  for (const topic of output.topics) topic.topic_key = changes.get(topic.topic_key) ?? topic.topic_key;
  return { output: validateMassLabelingConsolidationOutputV1(batch.source_groups, output), usage: parsed.usage };
}

const receiptShaV2 = (text: string) => `sha256:${createHash("sha256").update(text).digest("hex")}`;

/** This bounded rule uses only already-paid wording and explicit exclusions.
 * It cannot add a topic, group, reason, translation or provider authority. */
function recoverNativeConsolidationV2(batch: MassLabelingConsolidationBatchV1, raw: string) {
  const rebuilt = buildMassLabelingConsolidationRequestV1({ workspace_id: batch.workspace_id,
    source_engine_execution_id: batch.source_engine_execution_id, source_groups: batch.source_groups,
    configuration: batch.configuration, category_context: batch.category_context });
  if (digest(rebuilt) !== digest(batch) || !("category_lexicon_contract_version" in batch.configuration)) return fail();
  const envelope = parseMassLabelingConsolidationEnvelopeV1(raw);
  // The operator's recovery reads the keys as every other reader does. An answer whose keys were all well formed,
  // which is every answer recovered this way so far, is read exactly as before.
  const checked = catalog.safeParse(canonicalMassLabelingTopicKeysV1(envelope.value));
  if (!checked.success) return fail();
  const output = checked.data;
  const original = structuredClone(output);
  if (new Set(output.topics.map(t => t.topic_key)).size !== output.topics.length
    || new Set(output.excluded_groups.map(g => g.group_id)).size !== output.excluded_groups.length) return fail();
  const exclusions: MassLabelingConsolidationRecoveryDecisionV2["singleton_exclusions"] = [];
  for (const excluded of output.excluded_groups) {
    const overlapping = output.topics.filter(topic => topic.group_ids.includes(excluded.group_id));
    if (!overlapping.length) continue;
    const topic = overlapping[0]!;
    const source = batch.source_groups.find(group => group.group_id === excluded.group_id);
    if (overlapping.length !== 1 || topic.group_ids.length !== 1 || source?.status !== "mixed"
      || source.name !== topic.name || source.definition !== topic.definition
      || !/\bmix(?:ed|es|ture)?\b/iu.test(excluded.reason)
      || !/overlap|already|redundan|limited|weak|thin|sparse|fragment|insufficien|few/iu.test(excluded.reason)) return fail();
    exclusions.push({ group_id: excluded.group_id, topic_key: topic.topic_key, reason_sha256: receiptShaV2(excluded.reason) });
  }
  if (exclusions.length < 1 || exclusions.length > 2) return fail();
  const reconciliations: MassLabelingConsolidationRecoveryDecisionV2["english_definition_reconciliations"] = [];
  for (const topic of output.topics) {
    if (!topic.localization || topic.name !== topic.localization.en.name) return fail();
    const english = topic.localization.en.definition;
    if (topic.definition === english) continue;
    const a = Array.from(topic.definition), b = Array.from(english);
    let prefix = 0; while (prefix < b.length && a[prefix] === b[prefix]) prefix++;
    // A single pre-existing role/comparison marker may be absent in the paid
    // English localization. Negation, arbitrary edits and insertions fail closed.
    if (a.length - b.length !== 3 || a.slice(prefix, prefix + 3).join("") !== "as "
      || a.slice(prefix + 3).join("") !== b.slice(prefix).join("")) return fail();
    reconciliations.push({ topic_key: topic.topic_key, original_definition_sha256: receiptShaV2(topic.definition),
      english_definition_sha256: receiptShaV2(english) });
    topic.definition = english;
  }
  if (reconciliations.length !== 1) return fail();
  const removedKeys = new Set(exclusions.map(e => e.topic_key));
  if (reconciliations.some(r => removedKeys.has(r.topic_key))) return fail();
  output.topics = output.topics.filter(topic => !removedKeys.has(topic.topic_key));
  const validated = validateMassLabelingConsolidationOutputV1(batch.source_groups, output);
  if (!validated.category_lexicon || validated.category_lexicon.category !== batch.category_context?.category) return fail();
  // Strict envelope parsing is shared with the ordinary path; the original raw
  // is retained by callers, while this candidate is validated and never sent.
  const normalizedEnvelope = JSON.parse(raw);
  normalizedEnvelope.content.find((block: {type:string}) => block.type === "text").text = JSON.stringify(validated);
  const parsed = parseMassLabelingConsolidationResponseV1(batch, JSON.stringify(normalizedEnvelope));
  if (digest(parsed.output.excluded_groups) !== digest(original.excluded_groups.sort((a,b) => a.group_id.localeCompare(b.group_id)))) return fail();
  return { parsed, exclusions: exclusions.sort((a,b) => a.group_id.localeCompare(b.group_id)),
    reconciliations: reconciliations.sort((a,b) => a.topic_key.localeCompare(b.topic_key)) };
}

/** A server derives this disposition from the exact signed inputs. There are no
 * user-supplied editorial choices or replacement strings in the decision. */
export function buildMassLabelingConsolidationRecoveryDecisionV2(args: {
  batch: MassLabelingConsolidationBatchV1; raw_response: string; call_id: string;
}): MassLabelingConsolidationRecoveryDecisionV2 {
  const recovered = recoverNativeConsolidationV2(args.batch, args.raw_response);
  const decision = { contract_version: "workspace-mass-labeling-receipt-recovery-v2" as const,
    workspace_id: args.batch.workspace_id, execution_id: args.batch.source_engine_execution_id, call_id: args.call_id,
    request_digest: args.batch.request_digest, response_sha256: receiptShaV2(args.raw_response), source_groups_digest: args.batch.source_groups_digest,
    singleton_exclusions: recovered.exclusions, english_definition_reconciliations: recovered.reconciliations };
  const checked = receiptRecoveryDecisionV2.safeParse(decision);
  if (!checked.success) return fail();
  return checked.data;
}

export const MASS_LABELING_PLACEMENT_REPAIR_CONTRACT_V1 = "workspace-mass-labeling-placement-repair-v1" as const;
const PLACEMENT_REPAIR_STAGE_V1 = "global-consolidation-placement-repair-v1" as const;
export const MASS_LABELING_PLACEMENT_REPAIR_PROMPT_V1 = `You already consolidated source groups into a topic map. Your answer put some groups in more than one place, and each group must be in exactly one.
For every group under conflicts, choose exactly one of the options supplied for it: one of the topics that already lists it, or the excluded list.
Judge by the group's own name and definition against each topic's name and definition and against the exclusion reason.
Do not create, rename, merge or reword anything. Topics keep the name and definition you already wrote.
If you choose excluded for the only group of a topic, that topic is removed from the map.
Return one placement per listed group, with its option value exactly as supplied.`;
export const MASS_LABELING_PLACEMENT_REPAIR_SCHEMA_V1 = Object.freeze({
  type: "object", additionalProperties: false,
  properties: { placements: { type: "array", description: "Exactly one entry for each group under conflicts.",
    items: { type: "object", additionalProperties: false,
      properties: { group_id: { type: "string", description: "A group_id supplied under conflicts." },
        option: { type: "string", description: "One option value supplied for that group, copied exactly." } },
      required: ["group_id", "option"] } } },
  required: ["placements"],
});
export type MassLabelingPlacementConflictV1 = { group_id: string; options: string[] };
export type MassLabelingPlacementRepairBatchV1 = {
  contract_version: typeof MASS_LABELING_PLACEMENT_REPAIR_CONTRACT_V1;
  workspace_id: string; source_engine_execution_id: string; source_call_id: string;
  source_request_digest: string; source_response_sha256: string; source_groups_digest: string;
  conflicts: MassLabelingPlacementConflictV1[];
  request_body: string; request_digest: string;
  configuration: MassLabelingConsolidationBatchV1["configuration"]; reserved_micro_usd: number;
};
/** What the map says about its own repair. The model chose every place; code only applied the choices. */
export type MassLabelingPlacementRepairReceiptV1 = {
  contract_version: typeof MASS_LABELING_PLACEMENT_REPAIR_CONTRACT_V1; decided_by: "model";
  source_call_id: string; source_request_digest: string; source_response_sha256: string;
  request_digest: string; response_sha256: string;
  repaired_groups: Array<{ group_id: string; option: string }>;
  /** Topics whose only group went elsewhere. */
  removed_topic_keys: string[];
  /** Topics that keep the definition written with more groups than they now hold. */
  narrowed_topics: Array<{ topic_key: string; groups_when_defined: number; groups_now: number }>;
};
const repairFail = (): never => { throw new Error("mass_consolidation_placement_repair_invalid"); };
// The order goes into the request and its digest, so it must not depend on the process locale.
const byCodeUnit = (left: string, right: string) => left < right ? -1 : left > right ? 1 : 0;
const repairSource = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u);
const placementAnswer = z.object({ placements: z.array(z.object({ group_id: groupId, option: z.string().min(1).max(140) }).strict()).min(1).max(200) }).strict();

/** Groups a paid answer placed more than once, each with the places it was given. Null when the answer has
 * nothing of the kind, or when a choice of place could not make it meet the contract. */
function placementConflicts(batch: MassLabelingConsolidationBatchV1, raw: string): MassLabelingPlacementConflictV1[] | null {
  let value: unknown;
  try { value = canonicalMassLabelingTopicKeysV1(parseMassLabelingConsolidationEnvelopeV1(raw).value); } catch { return null; }
  const checked = catalog.safeParse(value);
  if (!checked.success || new Set(checked.data.topics.map(topic => topic.topic_key)).size !== checked.data.topics.length) return null;
  const places = new Map<string, string[]>();
  const put = (group: string, option: string) => { places.set(group, [...(places.get(group) ?? []), option]); };
  for (const topic of checked.data.topics) for (const group of topic.group_ids) put(group, `topic:${topic.topic_key}`);
  for (const excluded of checked.data.excluded_groups) put(excluded.group_id, "excluded");
  const insufficient = new Set(batch.source_groups.filter(group => group.status === "insufficient").map(group => group.group_id));
  const conflicts = [...places].filter(([, options]) => options.length > 1)
    .map(([group_id, options]) => ({ group_id, options: [...options].sort((left, right) =>
      left === "excluded" ? 1 : right === "excluded" ? -1 : byCodeUnit(left, right)) }))
    .sort((left, right) => byCodeUnit(left.group_id, right.group_id));
  // The same place twice is not a choice, and a group without enough text has only one valid place.
  if (!conflicts.length || conflicts.some(conflict => new Set(conflict.options).size !== conflict.options.length
    || insufficient.has(conflict.group_id))) return null;
  try { resolvePlacements(batch, raw, new Map(conflicts.map(conflict => [conflict.group_id, conflict.options[0]!]))); }
  catch { return null; }
  return conflicts;
}

/** Pure: the source answer with every chosen group left only in its chosen place, checked by the unchanged contract. */
function resolvePlacements(batch: MassLabelingConsolidationBatchV1, raw: string, chosen: Map<string, string>) {
  const envelope = JSON.parse(raw) as { content: Array<{ type: string; text?: string }> };
  const block = envelope.content.find(item => item.type === "text")!;
  // The places were offered under the keys as every reader sees them, so they are compared the same way.
  const value = canonicalMassLabelingTopicKeysV1(JSON.parse(block.text!) as { topics: Array<{ topic_key: string; group_ids: string[] }>;
    excluded_groups: Array<{ group_id: string }> });
  const narrowed: MassLabelingPlacementRepairReceiptV1["narrowed_topics"] = [], removed: string[] = [];
  for (const topic of value.topics) {
    const before = topic.group_ids.length;
    topic.group_ids = topic.group_ids.filter(group => !chosen.has(group) || chosen.get(group) === `topic:${topic.topic_key}`);
    if (!topic.group_ids.length) removed.push(topic.topic_key);
    else if (topic.group_ids.length < before) narrowed.push({ topic_key: topic.topic_key, groups_when_defined: before, groups_now: topic.group_ids.length });
  }
  value.topics = value.topics.filter(topic => topic.group_ids.length);
  value.excluded_groups = value.excluded_groups.filter(group => !chosen.has(group.group_id) || chosen.get(group.group_id) === "excluded");
  block.text = JSON.stringify(value);
  return { parsed: parseMassLabelingConsolidationResponseV1(batch, JSON.stringify(envelope)),
    removed_topic_keys: removed.sort(byCodeUnit), narrowed_topics: narrowed.sort((left, right) => byCodeUnit(left.topic_key, right.topic_key)) };
}

/** One short question about a paid answer whose only fault is groups in two places. The request is a pure function
 * of the source call and its stored answer, so asking again is the same request. Null when it does not apply. */
export function buildMassLabelingPlacementRepairRequestV1(args: {
  batch: MassLabelingConsolidationBatchV1; raw_response: string; source_call_id: string;
}): MassLabelingPlacementRepairBatchV1 | null {
  const { batch } = args;
  const rebuilt = buildMassLabelingConsolidationRequestV1({ workspace_id: batch.workspace_id,
    source_engine_execution_id: batch.source_engine_execution_id, source_groups: batch.source_groups,
    configuration: batch.configuration, ...(batch.category_context ? { category_context: batch.category_context } : {}) });
  if (digest(rebuilt) !== digest(batch) || !repairSource.safeParse(args.source_call_id).success) return repairFail();
  const conflicts = placementConflicts(batch, args.raw_response);
  if (!conflicts) return null;
  const answer = canonicalMassLabelingTopicKeysV1(JSON.parse((JSON.parse(args.raw_response) as { content: Array<{ type: string; text?: string }> })
    .content.find(item => item.type === "text")!.text!) as { topics: Array<{ topic_key: string; name: string; definition: string; group_ids: string[] }>;
    excluded_groups: Array<{ group_id: string; reason: string }> });
  const source_response_sha256 = `sha256:${createHash("sha256").update(args.raw_response).digest("hex")}`;
  const max_tokens = Math.min(batch.configuration.consolidation_max_output_tokens, 1024 + 160 * conflicts.length);
  const request_body = JSON.stringify({
    model: batch.configuration.model, max_tokens, stream: false, thinking: { type: "disabled" },
    system: MASS_LABELING_PLACEMENT_REPAIR_PROMPT_V1,
    output_config: { effort: "high", format: { type: "json_schema", schema: MASS_LABELING_PLACEMENT_REPAIR_SCHEMA_V1 } },
    messages: [{ role: "user", content: JSON.stringify({
      contract_version: MASS_LABELING_PLACEMENT_REPAIR_CONTRACT_V1, stage: PLACEMENT_REPAIR_STAGE_V1,
      workspace_id: batch.workspace_id, source_engine_execution_id: batch.source_engine_execution_id,
      source_call_id: args.source_call_id.toLowerCase(), source_request_digest: batch.request_digest, source_response_sha256,
      ...(batch.category_context ? { category_context: batch.category_context } : {}),
      conflicts: conflicts.map(conflict => {
        const group = batch.source_groups.find(item => item.group_id === conflict.group_id)!;
        return { group_id: conflict.group_id, group: { name: group.name, definition: group.definition, status: group.status },
          options: conflict.options.map(option => {
            if (option === "excluded") return { option, reason: answer.excluded_groups.find(item => item.group_id === conflict.group_id)!.reason };
            const topic = answer.topics.find(item => `topic:${item.topic_key}` === option)!;
            return { option, topic: { name: topic.name, definition: topic.definition, group_count: topic.group_ids.length } };
          }) };
      }),
    }) }],
  });
  const bytes = Buffer.byteLength(request_body);
  if (bytes > 786_432) return repairFail();
  return {
    contract_version: MASS_LABELING_PLACEMENT_REPAIR_CONTRACT_V1,
    workspace_id: batch.workspace_id, source_engine_execution_id: batch.source_engine_execution_id,
    source_call_id: args.source_call_id.toLowerCase(), source_request_digest: batch.request_digest, source_response_sha256,
    source_groups_digest: batch.source_groups_digest, conflicts, request_body, configuration: batch.configuration,
    request_digest: digest({ stage: PLACEMENT_REPAIR_STAGE_V1, request_body, configuration: batch.configuration }),
    reserved_micro_usd: signalWorkspaceInterpretationCostV1({ input_tokens: bytes * 4 + 8192, output_tokens: max_tokens,
      cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }, batch.configuration),
  };
}

/** Pure: (source answer, repair answer) gives one map or fails. The model's choices are applied as given and the
 * result passes the same contract as any consolidation; nothing here decides where a group belongs. */
export function applyMassLabelingPlacementRepairV1(args: {
  batch: MassLabelingConsolidationBatchV1; raw_response: string; source_call_id: string; repair_raw_response: string;
}): { output: MassLabelingConsolidationOutputV1; usage: SignalWorkspaceInterpretationUsageV1;
  repair_usage: SignalWorkspaceInterpretationUsageV1; receipt: MassLabelingPlacementRepairReceiptV1 } {
  const repair = buildMassLabelingPlacementRepairRequestV1(args);
  if (!repair) return repairFail();
  let envelope: ReturnType<typeof parseMassLabelingConsolidationEnvelopeV1>;
  try { envelope = parseMassLabelingConsolidationEnvelopeV1(args.repair_raw_response); } catch { return repairFail(); }
  const answer = placementAnswer.safeParse(envelope.value);
  if (!answer.success) return repairFail();
  const chosen = new Map(answer.data.placements.map(item => [item.group_id, item.option]));
  if (chosen.size !== answer.data.placements.length || chosen.size !== repair.conflicts.length
    || repair.conflicts.some(conflict => !conflict.options.includes(chosen.get(conflict.group_id) ?? ""))) return repairFail();
  let resolved: ReturnType<typeof resolvePlacements>;
  try { resolved = resolvePlacements(args.batch, args.raw_response, chosen); } catch { return repairFail(); }
  return { output: resolved.parsed.output, usage: resolved.parsed.usage, repair_usage: envelope.usage,
    receipt: { contract_version: MASS_LABELING_PLACEMENT_REPAIR_CONTRACT_V1, decided_by: "model",
      source_call_id: repair.source_call_id, source_request_digest: repair.source_request_digest,
      source_response_sha256: repair.source_response_sha256, request_digest: repair.request_digest,
      response_sha256: `sha256:${createHash("sha256").update(args.repair_raw_response).digest("hex")}`,
      repaired_groups: repair.conflicts.map(conflict => ({ group_id: conflict.group_id, option: chosen.get(conflict.group_id)! })),
      removed_topic_keys: resolved.removed_topic_keys, narrowed_topics: resolved.narrowed_topics } };
}

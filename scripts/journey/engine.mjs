import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { startSignalAutomaticProcessingDrainerV1 } from "../../services/workers/src/workers/signal-automatic-processing-job.ts";
import { runMassLabelingExtensionRequestV2 } from "../../infrastructure/db/signal-mass-labeling-extension-queue.ts";
import { requestMassLabelingExtensionV2 } from "../../infrastructure/db/signal-mass-labeling-extension-request.ts";
import { startMassLabelingExtensionDrainerV2 } from "../../services/workers/src/workers/signal-mass-labeling-extension-job.ts";
import { processSignalListeningRunV1 } from "../../services/workers/src/workers/signal-listening-job.ts";
import { claimSignalListeningRunV1 } from "../../infrastructure/db/signal-listening.ts";
import { provisionSignalBrandContextPolicyV1 } from "../../infrastructure/db/signal-brand-context-policy-provisioning.ts";
import { provisionMassLabelingProductEditorialPolicyV2 } from "../../infrastructure/db/signal-mass-labeling-editorial-policy.ts";
import { requestSignalWorkspaceCorpusPreparationStoreV1 } from "../../infrastructure/db/signal-workspace-corpus-preparation-management.ts";
import { signalWorkspaceCorpusPreparationJobV1 } from "../../services/workers/src/workers/signal-workspace-corpus-preparation.ts";
import {
  quoteSignalWorkspaceEmbeddingsStoreV1,
  requestSignalWorkspaceEmbeddingsStoreV1,
} from "../../infrastructure/db/signal-workspace-embeddings-management.ts";
import { embedSyntheticRunV1 } from "../../infrastructure/db/migrations/signal-client-workspace-entry.synthetic.fixture.ts";
import { workspaceProjectionFixtureBodyV1 } from "../../infrastructure/db/migrations/signal-workspace-topic-projection.fixture.ts";
import { SIGNAL_WORKSPACE_EMBEDDING_PROFILE_V1 as profile } from "../../packages/query-engine/src/index.ts";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join, basename } from "node:path";
import { consolidateMassLabelingGroupsV1 } from "../../services/workers/src/workers/signal-mass-labeling-consolidation.ts";
import { materializeMassLabelingProductMapV2 } from "../../services/workers/src/workers/signal-mass-labeling-product-map.ts";
import {
  createMassLabelingStoreV1,
  continueMassLabelingV1,
  measureMassLabelingSmokeV1,
} from "../../infrastructure/db/signal-mass-labeling.ts";
import {
  enableMassLabelingProductV2,
  requestMassLabelingProductV2,
  publishMassLabelingProductResultV2,
} from "../../infrastructure/db/signal-mass-labeling-product.ts";
import { processMassLabelingJevV1 } from "../../services/workers/src/workers/signal-mass-labeling-jev.ts";
import { importSignalListeningLegacyAnswersV1 } from "../../infrastructure/db/signal-listening-configuration.ts";
import {
  requestSignalListeningCycleV1,
  claimSignalListeningCycleV1,
  getSignalListeningCycleV1,
} from "../../infrastructure/db/signal-listening-cycle.ts";
import { stepSignalListeningCycleV1 } from "../../services/workers/src/workers/signal-listening-cycle-job.ts";
import { SIGNAL_LISTENING_CYCLE_POLICY_V1 as policy } from "../../packages/query-engine/src/signal-listening-cycle-v1.ts";
import {
  seedTopicRefresh,
  nextTopicRefresh,
  refreshQueuedTopicFacts,
} from "../../infrastructure/db/signal-topic-refresh.ts";

async function prepare(database, scope) {
  const access = { database, workspace_id: scope.workspace, actor_user_id: scope.actor };
  const query = database.query.bind(database);
  const policy = await provisionSignalBrandContextPolicyV1({
    ...access,
    brand_id: scope.brand,
    initiator_user_id: scope.actor,
    env: {
      NOISIA_BRAND_CONTEXT_POLICY_CREATOR_USER_ID: scope.actor,
      NOISIA_MFP_PROCESSING_DAILY_CAP_MICRO_USD: "30000000",
      NOISIA_WORKSPACE_EMBEDDINGS_MAX_COST_MICRO_USD: "1000000",
    },
  });
  assert.ok(["provisioned", "existing_policy"].includes(policy.status), policy.status);
  const preparation = await requestSignalWorkspaceCorpusPreparationStoreV1({
    ...access,
    idempotency_key: randomUUID(),
  });
  const run_id = preparation.run_id;
  const {
    rows: [job],
  } = await query("SELECT worker_job_id FROM signal_corpus_preparation_runs WHERE id=$1", [run_id]);
  await signalWorkspaceCorpusPreparationJobV1(
    { id: job.worker_job_id, data: { run_id }, updateProgress: async () => {} },
    { database, page_size: 10 },
  );
  const quote = await quoteSignalWorkspaceEmbeddingsStoreV1({ ...access, profile });
  assert.equal(quote.preparation_run_id, run_id);
  const embedded = await requestSignalWorkspaceEmbeddingsStoreV1({
    ...access,
    profile,
    preparation_run_id: run_id,
    quote_digest: quote.quote_digest,
    idempotency_key: randomUUID(),
    hard_cap_micro_usd: 1000000,
    provider_available: true,
  });
  await embedSyntheticRunV1({ database, query }, embedded.run_id);
  return embedded.run_id;
}

// Existing migrated fixture supplies deterministic guided BERTopic assignments
// and per-group responses. It reads the real prepared chunks and commits engine
// checkpoints. Never seed a second brand, a ready-made map or page responses.
async function project(database, scope, embedding_run_id, directory, discovery) {
  const access = { database, workspace_id: scope.workspace, actor_user_id: scope.actor };
  const { configuration } = await provisionMassLabelingProductEditorialPolicyV2(access);
  const scoped = await database.connect();
  try {
    return await workspaceProjectionFixtureBodyV1(
      { ...access, scoped, query: database.query.bind(database), embedding_run_id, cleanup: async () => {} },
      {
        budget: {
          cap_micro_usd: 10000000,
          daily_cap_micro_usd: 30000000,
          timezone: (
            await database.query("SELECT timezone FROM signal_workspaces WHERE id=$1", [scope.workspace])
          ).rows[0].timezone,
        },
        preserve_catalog: true,
        split_guided_groups: true,
        allow_large_population: true,
        interpretation_configuration: configuration,
        engine_config: { profile_version: "workspace-bertopic-mass-labeling-v1", fixture: true },
        onCheckpoint: async (f) => {
          if (f.proposals.length === 2) await consolidate(f, directory, discovery);
        },
      },
    );
  } finally {
    scoped.release();
  }
}

const sha = (data) => "sha256:" + createHash("sha256").update(data).digest("hex");
function files(bodies) {
  return {
    async put({ workspace_id, execution_id, file, sha256, size_bytes, media_type }) {
      const storage_key = `workspace-engine/${workspace_id}/${execution_id}/${basename(file)}.${sha256.slice(7)}.parts.json`;
      const bytes = await readFile(file);
      assert.equal(sha(bytes), sha256);
      bodies.set(storage_key, bytes.toString());
      return { storage_key, sha256, size_bytes, media_type };
    },
    async get({ stored, destination }) {
      const body = bodies.get(stored.storage_key);
      assert.equal(sha(body), stored.sha256);
      await writeFile(destination, body);
    },
  };
}

async function consolidate(f, directory, discovery) {
  const digests = {};
  const proposals = await Promise.all(
    f.proposals.map(async ({ artifact_id, body }) => {
      const [{ cluster_id, cluster_digest }] = JSON.parse(body).clusters;
      assert.match(cluster_id, /^guided:/);
      digests[cluster_id] = cluster_digest;
      const file = join(directory, artifact_id + ".json");
      await writeFile(file, body);
      return { artifact_id, file };
    }),
  );
  await consolidateMassLabelingGroupsV1({
    ...f.access,
    lease: f.lease,
    proposals,
    directory,
    storage: files(f.bodies),
    expected_group_ids: Object.keys(digests).sort(),
    expected_cluster_digests: digests,
    send: async ({ batch, authorize_send, persist_receipt }) => {
      assert.ok(await authorize_send());
      const en = { name: "Customer experience", definition: "Experiences with delivery and service." };
      const es = { name: "Experiencia del cliente", definition: "Experiencias de entrega y servicio." };
      const output = {
        topics: discovery
          ? batch.source_groups.map(({ group_id }, i) => {
              const topic_key = ["delivery", "service"][i];
              const en = { name: topic_key, definition: "Customer feedback about " + topic_key + "." };
              const es = {
                name: i ? "Servicio" : "Entrega",
                definition: i ? "Experiencias de atención en tienda." : "Experiencias de entrega del pedido.",
              };
              return {
                topic_key,
                ...en,
                group_ids: [group_id],
                localization: { original_language: "en", original: en, en, es },
              };
            })
          : [
              {
                topic_key: "experience",
                ...en,
                group_ids: batch.source_groups.map((g) => g.group_id),
                localization: { original_language: "en", original: en, en, es },
              },
            ],
        excluded_groups: [],
        category_lexicon: {
          category: batch.category_context.category,
          terms: discovery ? ["delivery", "service", "price"] : ["delivery", "service"],
        },
      };
      const bytes = Buffer.from(
        JSON.stringify({
          id: "msg_synthetic",
          type: "message",
          role: "assistant",
          model: batch.configuration.model,
          stop_reason: "end_turn",
          content: [{ type: "text", text: JSON.stringify(output) }],
          usage: { input_tokens: 100, output_tokens: 50 },
        }),
      );
      const receipt = {
        bytes,
        sha256: sha(bytes),
        http_status: 200,
        provider_request_id: null,
        complete: true,
      };
      await persist_receipt(receipt);
      return receipt;
    },
  });
}
async function makeMap(database, projection) {
  const result = await materializeMassLabelingProductMapV2({ database, storage: files(projection.bodies) });
  assert.ok(result.materialized, result.error_code);
  return result.map_id;
}

const provider = {
  async evaluate({ model, questions, state }) {
    const answers = {};
    for (const [key, q] of Object.entries(questions)) {
      if (q.type === "noul") {
        const name = q.criteria.true?.name === "Basket price" ? "price" : q.criteria.true?.name;
        const match =
          !["delivery", "service", "price"].includes(name) || String(state).includes(" " + name + " ");
        answers[key] = { type: "noul", noul: key === "promotion" || !match ? 0.1 : 0.95 };
      } else {
        const choice = key === "voice" ? "individual" : "none",
          options = Object.keys(q.criteria);
        assert.ok(options.includes(choice));
        answers[key] = {
          type: "choice",
          choice,
          confidence: 0.9,
          probabilities: Object.fromEntries(
            options.map((o) => [o, o === choice ? 0.9 : 0.1 / (options.length - 1)]),
          ),
        };
      }
    }
    return {
      body: JSON.stringify({ model, usage: { input_tokens: 120, output_tokens: 20 }, answers }),
      http_status: 200,
      latency_ms: 1,
    };
  },
};

async function label(database, scope, map_id, requested) {
  const args = {
    database,
    workspace_id: scope.workspace,
    actor_user_id: scope.actor,
    map_id,
    cap_micro_usd: 1000000,
  };
  if (!requested) await enableMassLabelingProductV2(args);
  const { run_id } =
    requested ??
    (await requestMassLabelingProductV2({
      ...args,
      idempotency_key: randomUUID(),
      provider_available: true,
    }));
  const raw = new Map();
  const store = createMassLabelingStoreV1({
    database,
    async storeRaw(r) {
      const key = `workspace-engine/${r.workspace_id}/${r.run_id}/response-${r.call_id}.json.${r.raw_sha256.slice(7)}.parts.json`;
      raw.set(key, r.raw_text);
      return key;
    },
    async loadRaw(r) {
      return raw.get(r.storage_key);
    },
  });
  const result = await processMassLabelingJevV1({ run_id, store, provider });
  assert.equal(result.status, "completed");
  const smoke = await measureMassLabelingSmokeV1({ ...args, run_id });
  assert.equal(smoke.metrics.technical_failure, false);
  await continueMassLabelingV1({ ...args, run_id });
  await processMassLabelingJevV1({ run_id, store, provider });
  const publication = await publishMassLabelingProductResultV2({ database, run_id });
  assert.equal(publication.published, true);
  return raw.size;
}

// This sample is much smaller than a live corpus. The second batch is
// entirely about prices, absent from the two topics of the first map.
async function discover({ payload }, expected) {
  const { orphan_groups, posts } = JSON.parse(payload);
  if (posts)
    return {
      model: "offline",
      usage: { input_tokens: 110, output_tokens: 30 },
      output: {
        verdicts: posts.map(({ id, topic, text }) => ({
          id,
          fit: text.includes(" " + (topic === "basket_price" ? "price" : topic) + " ") ? "yes" : "no",
        })),
      },
    };
  assert.equal(
    orphan_groups.reduce((n, g) => n + g.posts, 0),
    expected,
  );
  const en = { name: "Basket price", definition: "Opinions about prices paid for groceries." };
  const es = { name: "Precio", definition: "Opiniones sobre los precios de los alimentos." };
  return {
    model: "offline",
    usage: { input_tokens: 100, output_tokens: 50 },
    output: {
      themes: [{ key: "shopping", name_original: "Shopping", name_en: "Shopping", name_es: "Compra" }],
      kept: ["delivery", "service"].map((key) => ({ key, domain: "category", theme_key: "shopping" })),
      changed: [
        {
          key: "basket_price",
          action: "new",
          domain: "category",
          theme_key: "shopping",
          original_language: "en",
          original: en,
          en,
          es,
          source_topic_keys: [],
          orphan_group_keys: orphan_groups.map((g) => g.key),
        },
      ],
      orphan_groups: orphan_groups.map(({ key }) => ({ key, disposition: "new", topic_key: "basket_price" })),
    },
  };
}

async function answerRound(database, cycle_id) {
  const { rounds } = await getSignalListeningCycleV1(database, cycle_id);
  const run = await claimSignalListeningRunV1(database, rounds.at(-1).run_id);
  assert.ok(run);
  const receipt = await processSignalListeningRunV1({
    database,
    run,
    page_size: 50,
    max_in_flight: 4,
    client: {
      async evaluate(request, options) {
        await options?.beforeSend?.();
        const raw = await provider.evaluate(request);

        return {
          ok: true,
          response: JSON.parse(raw.body),
          raw_body: raw.body,
          latency_ms: 1,
          attempts: 1,
          throttled: 0,
        };
      },
    },
    async store_raw({ workspace_id, run_id, page_no, sha256 }) {
      return `workspace-engine/${workspace_id}/${run_id}/page-${page_no}.${sha256.slice(7)}.parts.json`;
    },
  });
  assert.equal(receipt.status, "completed");
}

async function listen(database, scope, map_id, count, fresh = count, grow = false) {
  const access = { database, workspace_id: scope.workspace, actor_user_id: scope.actor };
  // Reuse the settled per-root probabilities in one deterministic discovery round.
  const copied = await importSignalListeningLegacyAnswersV1({ ...access, map_id });
  assert.equal(copied.roots, count);
  const {
    rows: [expected],
  } = await database.query(
    `SELECT count(*)::int answers,count(distinct result.root_id)::int roots
     FROM signal_mass_labeling_results result JOIN signal_labeling_calls call ON call.id=result.call_id AND call.workspace_id=result.workspace_id
     JOIN signal_mass_labeling_runs mass ON mass.map_id=result.map_id AND mass.run_id=result.run_id
     CROSS JOIN LATERAL jsonb_object_keys(call.request->'questions') key
     WHERE result.workspace_id=$1 AND result.map_id=$2 AND key<>'trigger_barrier'`,
    [scope.workspace, map_id],
  );
  assert.deepEqual({ answers: copied.answers, roots: fresh }, expected);
  const { cycle_id } = await requestSignalListeningCycleV1({
    ...access,
    idempotency_key: randomUUID(),
    policy: {
      ...policy,
      stop: { ...policy.stop, max_rounds: grow ? 2 : 1 },
      ...(grow
        ? { orphan: { ...policy.orphan, min_roots_to_regroup: 2, min_group: 1 }, definition_check: undefined }
        : {}),
    },
  });
  const cycle = await claimSignalListeningCycleV1(database, cycle_id);
  for (let i = 0; i < 15; i++) {
    const next = await stepSignalListeningCycleV1({
      database,
      cycle,
      reviewer: grow ? (input) => discover(input, fresh) : async () => assert.fail("unexpected review"),
    });
    if (next === "done") break;
    if (next === "waiting") await answerRound(database, cycle_id);
    else assert.equal(next, "continue");
  }
  const state = await getSignalListeningCycleV1(database, cycle_id);
  assert.equal(state.rounds.length, grow ? 2 : 1);
  assert.equal(state.cycle.status, "completed");
}

export async function serve(database, scope, count) {
  await seedTopicRefresh(database);
  for (let i = 0; i < 30; i++) {
    const task = await nextTopicRefresh(database);
    if (!task) break;
    await refreshQueuedTopicFacts(database, task.workspace_id, undefined, task.step);
  }
  const {
    rows: [cut],
  } = await database.query(
    `SELECT count(*)::int roots,
    count(*) FILTER(WHERE cardinality(topic_keys)>0)::int assigned,
    (SELECT count(*)::int FROM signal_studio_roots WHERE workspace_id=$1) studio
    FROM signal_topic_facts WHERE workspace_id=$1`,
    [scope.workspace],
  );
  assert.deepEqual(cut, { roots: count, assigned: count, studio: count });
}

async function assignments(db, scope, topics) {
  const { rows } = await db.query(
    `SELECT m.text_clean, t.topic_keys FROM signal_topic_facts t
     JOIN mentions m ON m.workspace_id=t.workspace_id AND m.id=t.root_id WHERE t.workspace_id=$1`,
    [scope.workspace],
  );
  assert.deepEqual(new Set(rows.flatMap((r) => r.topic_keys)), new Set(topics));
  for (const row of rows)
    assert.deepEqual(
      row.topic_keys,
      topics.filter((t) => row.text_clean.includes(" " + (t === "basket_price" ? "price" : t) + " ")),
      row.text_clean,
    );
}

export async function classify(db, scope, count, directory, discovery = false) {
  const embedding = await prepare(db, scope);
  const projection = await project(db, scope, embedding, directory, discovery);
  assert.equal(projection.roots.length, count);
  const map = await makeMap(db, projection);
  assert.equal(await label(db, scope, map), count);
  await listen(db, scope, map, count);
  await serve(db, scope, count);
  if (discovery) await assignments(db, scope, ["delivery", "service"]);
}

export async function extend(database, scope, before, count, { grow = false } = {}) {
  const parent = await database.query(
    "SELECT id FROM signal_mass_labeling_maps WHERE workspace_id=$1 AND root_count=$2",
    [scope.workspace, before],
  );
  assert.equal(parent.rowCount, 1);
  await prepare(database, scope);
  process.env.TYPESAFE_API_KEY = "offline";
  // Let the production pollers finish their first turn. There is no fallback
  // classification request here if either half of the hand-off goes missing.
  await startSignalAutomaticProcessingDrainerV1({ database }).close();
  const { rows: queued } = await database.query(
    `SELECT q.id FROM signal_automatic_processing_steps s JOIN signal_mass_labeling_extension_requests q
     ON q.id=s.reference_id AND q.workspace_id=s.workspace_id WHERE s.workspace_id=$1 AND s.step='extension'
     AND s.outcome='requested' AND q.status='queued'`,
    [scope.workspace],
  );
  assert.equal(queued.length, 1, "automatic extension");
  // Preserve the worker's public failure code. In this synthetic journey
  // only, retain enough SQL diagnostics to locate a failed statement.
  await startMassLabelingExtensionDrainerV2({ database, run: args => runMassLabelingExtensionRequestV2({
    ...args, parts: { request: async input => {
      try { return await requestMassLabelingExtensionV2(input); }
      catch (error) {
        console.error("Extension failed", error.code, error.routine, error.position,
          error.stack?.split("\n").filter(line => line.includes("infrastructure/db/")).slice(0, 3));
        throw error;
      }
    } },
  }) }).close();
  const { rows } = await database.query(
    `SELECT q.status,q.classification,q.error_code,q.map_id,m.extends_map_id,m.root_count,m.extension,r.run_id
     FROM signal_mass_labeling_extension_requests q LEFT JOIN signal_mass_labeling_maps m ON m.id=q.map_id AND m.workspace_id=q.workspace_id
     LEFT JOIN signal_mass_labeling_runs r ON r.map_id=m.id AND r.workspace_id=m.workspace_id
     WHERE q.workspace_id=$1 AND q.id=$2`,
    [scope.workspace, queued[0].id],
  );
  assert.equal(rows.length, 1);
  const [next] = rows;
  assert.equal(next.status, "completed", next.error_code ?? "extension job");
  assert.equal(next.classification, "requested");
  assert.ok(next.run_id);
  assert.equal(next.extends_map_id, parent.rows[0].id);
  assert.equal(next.root_count, count);
  assert.equal(next.extension.copied, before);
  assert.equal(next.extension.new, count - before);
  assert.equal(next.extension.classification.carried, before);
  assert.equal(await label(database, scope, next.map_id, next), count - before);
  await listen(database, scope, next.map_id, count, count - before, grow);
  await serve(database, scope, count);
  await assignments(database, scope, ["delivery", "service", "basket_price"]);
}

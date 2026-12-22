import "./env/startup";
// Before any queue connects: an uncaught error is logged without its own properties (a Redis error carries its command).
import "./process-errors-install";
import { checkConnectorStartup } from "@noisia/db/runtime-environment.mjs";

import { isDataOsWorkerEnabled, isEngineRuntimeEnabled } from "@noisia/query-engine";
import { startAgentEventRetention } from "./workers/agent-retention";
import { startUsageDelivery } from "./workers/usage";
import { startFirstBuilds } from "./workers/signal-first-build-job";
import { closeWorkerDatabasePoolsV1, pool } from "./db/client";
import {
  closeQueryEngineProducer,
  redisConnection,
  startQueryEngineHeartbeat,
  startQueryEngineWorker
} from "./queues/query-engine";
import { stopPaidWork } from "./shutdown";
import { closeMassLabelingLimiter } from "./workers/signal-mass-labeling-jev";
import { closeDataOsProducer, startDataOsHeartbeat, startDataOsWorker } from "./queues/data-os";
import {
  closeSignalSemanticResolutionProducer,
  startSignalSemanticResolutionHeartbeat,
  startSignalSemanticResolutionWorker
} from "./queues/semantic-resolution";
import { closeSignalRefreshScheduler, startSignalRefreshScheduler } from "./queues/signal-refresh";
import { isSignalRefreshSchedulerEnabled } from "./workers/signal-refresh-runtime";
import { startEngineAnalysisWorker } from "./queues/engine-analysis";
import {
  closeTbAnalysisProducer,
  startTbAnalysisHeartbeat,
  startTbAnalysisWorker
} from "./queues/tb-analysis";
import { startSignalStrategicRunOutboxDrainer } from "./workers/signal-strategic-run-outbox";
import { startSignalStrategicStepOutboxDrainer } from "./workers/signal-strategic-step-outbox";
import { startBriefRetention } from "./workers/brief-retention";
import { startMentionConnectors } from "./workers/mention-connectors";
import { startSignalWorkspaceImportOutboxDrainer } from "./workers/signal-workspace-import-outbox";
import { startSignalSemanticReviewProjectionOutboxDrainer } from "./workers/signal-semantic-review-projection-outbox";
import { startSignalSemanticResolutionChildOutboxDrainer } from "./workers/signal-semantic-resolution-child-outbox";
import { assertUatWorkerStartup } from "./workers/uat-runtime-preflight";
import { startSignalSemanticContextProposalOutboxDrainerV1 } from "./workers/signal-semantic-context-proposal-outbox";
import { startSignalTopicEvaluationOutboxDrainerV1 } from "./workers/signal-topic-evaluation-outbox";
import { startSignalTopicClassificationOutboxDrainerV1 } from "./workers/signal-topic-classification-outbox";
import { startSignalWorkspaceCorpusPreparationDrainerV1 } from "./workers/signal-workspace-corpus-preparation-outbox";
import { startSignalWorkspaceEmbeddingsDrainerV1 } from "./workers/signal-workspace-embeddings-outbox";
import { startSignalTopicConsolidationOutboxDrainerV1 } from "./workers/signal-topic-consolidation-queue";
import { startSignalTopicEditorialOutboxDrainerV1 } from "./workers/signal-topic-editorial-queue";
import { startSignalTopicEditorialBatchDrainerV2 } from "./workers/signal-topic-editorial-batch-queue-v2";
import { startSignalTopicEditorialGlobalStageDrainerV2 } from "./workers/signal-topic-editorial-global-stage-queue-v2";
import { startSignalWorkspaceMonitoringInsightsDrainerV1 } from "./workers/signal-workspace-monitoring-insights-outbox";

const connectorsReady = await checkConnectorStartup(process.env, pool);
const startupEvidence = await assertUatWorkerStartup({
  database: pool,
  redis: redisConnection
});
console.log("Worker runtime preflight passed.", startupEvidence);

const queryEngineWorker = startQueryEngineWorker();
const tbAnalysisWorker = startTbAnalysisWorker();
const strategicRunOutboxDrainer = startSignalStrategicRunOutboxDrainer();
const strategicStepOutboxDrainer = startSignalStrategicStepOutboxDrainer();
const semanticContextProposalOutboxDrainer = startSignalSemanticContextProposalOutboxDrainerV1();
const topicEvaluationOutboxDrainer = startSignalTopicEvaluationOutboxDrainerV1();
const briefRetention = startBriefRetention(pool);
const connectors = connectorsReady ? startMentionConnectors() : undefined;
const workspaceImportOutboxDrainer = startSignalWorkspaceImportOutboxDrainer();
const tbHeartbeat = startTbAnalysisHeartbeat();
const engineAnalysisWorker = isEngineRuntimeEnabled() ? startEngineAnalysisWorker() : null;
const dataOsWorker = isDataOsWorkerEnabled() ? startDataOsWorker() : null;
const topicClassificationOutboxDrainer = dataOsWorker
  ? startSignalTopicClassificationOutboxDrainerV1()
  : null;
const corpusPreparationDrainer = dataOsWorker ? startSignalWorkspaceCorpusPreparationDrainerV1() : null;
const workspaceEmbeddingsDrainer = dataOsWorker ? startSignalWorkspaceEmbeddingsDrainerV1() : null;
const firstBuild = dataOsWorker && process.env.NOISIA_AUTOMATIC_PROCESSING_ENABLED!=="false"
  ? startFirstBuilds(pool, stage => {
    if(stage==="preparation") void corpusPreparationDrainer?.drainNow();
    if(stage==="vectors") void workspaceEmbeddingsDrainer?.drainNow();
    if(stage==="map") void topicClassificationOutboxDrainer?.drainNow();
    if(stage==="map" || stage==="classification") dataOsWorker.wakeClassification();
    if(stage==="listening") dataOsWorker.wakeListening();
  }) : null;
const workspaceMonitoringInsightsDrainer = dataOsWorker ? startSignalWorkspaceMonitoringInsightsDrainerV1() : null;
const topicConsolidationDrainer = dataOsWorker ? startSignalTopicConsolidationOutboxDrainerV1() : null;
// Opt-in by NOISIA_SIGNAL_TOPIC_EDITORIAL_ENABLED; provider sends additionally
// require their own flag and key. All flags default off.
const topicEditorialDrainer = dataOsWorker ? startSignalTopicEditorialOutboxDrainerV1() : null;
const topicEditorialBatchDrainer = dataOsWorker ? startSignalTopicEditorialBatchDrainerV2() : null;
const topicEditorialGlobalStageDrainer = dataOsWorker ? startSignalTopicEditorialGlobalStageDrainerV2() : null;
const semanticResolutionWorker = isDataOsWorkerEnabled()
  ? startSignalSemanticResolutionWorker()
  : null;
const semanticReviewProjectionOutboxDrainer = semanticResolutionWorker
  ? startSignalSemanticReviewProjectionOutboxDrainer()
  : null;
const semanticResolutionChildOutboxDrainer = semanticResolutionWorker
  ? startSignalSemanticResolutionChildOutboxDrainer()
  : null;
const semanticResolutionHeartbeat = semanticResolutionWorker
  ? startSignalSemanticResolutionHeartbeat()
  : null;
const dataOsHeartbeat = dataOsWorker ? startDataOsHeartbeat() : null;
const signalRefreshScheduler = dataOsWorker && isSignalRefreshSchedulerEnabled()
  ? startSignalRefreshScheduler().catch((error) => {
      console.error("Signal refresh scheduler failed to start:", error);
      return null;
    })
  : null;
const heartbeat = startQueryEngineHeartbeat();
const keepAlive = setInterval(() => undefined, 60_000);

queryEngineWorker.on("completed", (job) => {
  console.log(`Query Engine job completed: ${job.id}`);
});
queryEngineWorker.on("failed", (job, error) => {
  console.error(`Query Engine job failed: ${job?.id}`, error);
});

tbAnalysisWorker.on("completed", (job) => {
  console.log(`T&B job completed: ${job.name} ${job.id}`);
});
tbAnalysisWorker.on("failed", (job, error) => {
  console.error(`T&B job failed: ${job?.name} ${job?.id}`, error);
});

if (engineAnalysisWorker) {
  engineAnalysisWorker.on("completed", (job) => {
    console.log(`Engine methodology job completed: ${job.name} ${job.id}`);
  });
  engineAnalysisWorker.on("failed", (job, error) => {
    console.error(`Engine methodology job failed: ${job?.name} ${job?.id}`, error);
  });
} else {
  console.log("Engine methodology worker disabled. Set NOISIA_ENGINE_RUNTIME_ENABLED=true to consume beta jobs.");
}

if (dataOsWorker) {
  dataOsWorker.on("completed", (job) => {
    console.log(`Data OS job completed: ${job.name} ${job.id}`);
  });
  dataOsWorker.on("failed", (job, error) => {
    console.error(`Data OS job failed: ${job?.name} ${job?.id}`, error);
  });
} else {
  console.log("Data OS worker disabled. Set NOISIA_DATA_OS_WORKER_ENABLED=true only for approved shadow runs.");
}

let shuttingDown = false;

const agentEventRetention = startAgentEventRetention(pool);
const usageDelivery = startUsageDelivery(pool);

async function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  // Stop admitting new pages immediately, before waiting on other queues.
  const paidCalls = dataOsWorker && Promise.all([
    stopPaidWork(dataOsWorker,closeMassLabelingLimiter),
    dataOsWorker.short.close(),
    firstBuild?.close()
  ].map(pending=>pending?.catch(()=>{
    console.error("[data-os] failed to drain all calls");
    process.exitCode=1;
  })));
  clearInterval(keepAlive);
  clearInterval(heartbeat);
  if (dataOsHeartbeat) clearInterval(dataOsHeartbeat);
  if (semanticResolutionHeartbeat) clearInterval(semanticResolutionHeartbeat);
  await tbHeartbeat.close();
  await strategicStepOutboxDrainer.close();
  await semanticContextProposalOutboxDrainer.close();
  await topicEvaluationOutboxDrainer.close();
  await topicClassificationOutboxDrainer?.close();
  await corpusPreparationDrainer?.close();
  await workspaceEmbeddingsDrainer?.close();
  await workspaceMonitoringInsightsDrainer?.close();
  await topicConsolidationDrainer?.close();
  await topicEditorialDrainer?.close();
  await topicEditorialBatchDrainer?.close();
  await topicEditorialGlobalStageDrainer?.close();
  await briefRetention.close();
  await connectors?.close();
  await workspaceImportOutboxDrainer.close();
  await semanticReviewProjectionOutboxDrainer?.close();
  await semanticResolutionChildOutboxDrainer?.close();
  await strategicRunOutboxDrainer.close();
  await closeTbAnalysisProducer();
  await queryEngineWorker.close();
  await tbAnalysisWorker.close();
  await engineAnalysisWorker?.close();
  await paidCalls;
  await semanticResolutionWorker?.close();
  await closeDataOsProducer();
  await closeSignalSemanticResolutionProducer();
  if (signalRefreshScheduler) await signalRefreshScheduler;
  await closeSignalRefreshScheduler();
  await closeQueryEngineProducer();
  await redisConnection.quit();
  await agentEventRetention.close();
  await usageDelivery?.close();
  await closeWorkerDatabasePoolsV1();
  process.exit(process.exitCode ?? 0);
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

console.log(
  `Noisia workers running (query-engine + tb-analysis${engineAnalysisWorker ? " + engine-analysis" : ""}${dataOsWorker ? " + data-os" : ""}).`
);

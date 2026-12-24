// Next calls register on server startup. Never install a paid-work scheduler
// in the edge runtime, a development server or a build worker.
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.NODE_ENV !== "production" ||
      process.env.NEXT_PHASE === "phase-production-build" || process.env.NEXT_PRIVATE_BUILD_WORKER ||
      process.env.NOISIA_STUDY_AGENT_ENABLED !== "true" ||
      process.env.NOISIA_AGENT_ENABLED !== "true" ||
      process.env.NOISIA_AGENT_STUDIES_ENABLED !== "true") return;
  const { startStudyRecovery } = await import("./lib/study-agent/recovery");
  const { pool } = await import("./lib/db");
  startStudyRecovery(pool);
}

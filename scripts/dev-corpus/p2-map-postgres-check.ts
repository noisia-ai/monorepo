import {execFileSync} from "node:child_process";
// Keep the 34-minute control arm off unrelated pull requests.
if(process.env.NOISIA_MFP_PG_CI==="true" && (process.env.GITHUB_HEAD_REF?.startsWith("codex/velocidad-p2-")
  || process.env.NOISIA_P2_BENCHMARK==="true")){
  execFileSync(process.execPath,["--import","tsx","services/workers/src/workers/signal-workspace-engine-benchmark.mjs"],{stdio:"inherit"});
}

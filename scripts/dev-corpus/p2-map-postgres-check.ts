import {execFileSync} from "node:child_process";
if(process.env.NOISIA_MFP_PG_CI==="true"){
  execFileSync(process.execPath,["--import","tsx","services/workers/src/workers/signal-workspace-engine-benchmark.mjs"],{stdio:"inherit"});
}

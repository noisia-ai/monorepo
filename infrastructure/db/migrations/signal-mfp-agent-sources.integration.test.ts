import {execFileSync} from "node:child_process";
import test from "node:test";
import {fileURLToPath} from "node:url";

// Use Studio's tsconfig to resolve its existing service aliases.
test("approved onboarding creates governed listening spaces and a CSV reaches the simulated classifier",{
  skip:process.env.NOISIA_MFP_PG_CI!=="true",timeout:120000
},()=>{
  execFileSync(process.execPath,["--import","tsx","../../scripts/dev-corpus/agent-sources-ci.ts"],{
    cwd:fileURLToPath(new URL("../../../apps/studio/",import.meta.url)),stdio:"inherit",timeout:100000
  });
});

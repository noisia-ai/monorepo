import test from "node:test";
import assert from "node:assert/strict";
import {syntheticFirstBuild} from "./signal-first-build.synthetic.fixture";

const options={skip:process.env.NOISIA_MFP_PG_CI!=="true",timeout:120000};
test("a closed import wakes the first build and freezes 5000 answers without publishing",options,async()=>{
  const rows=await syntheticFirstBuild(5000);
  console.log("FIRST_BUILD",JSON.stringify(rows));
  assert.deepEqual(rows.map(t=>t.stage),["import","preparation","vectors","map","classification","listening","study"]);
  assert.ok(rows.reduce((s,t)=>s+t.idle,0)<=15);
});
test("a failed stage never admits a downstream request or another attempt",options,async()=>{
  assert.deepEqual((await syntheticFirstBuild(5,"vectors")).map(t=>t.stage),["import","preparation","vectors"]);
});

test("a different workspace can start while the only long worker is occupied",options,async()=>{
  assert.equal(process.env.GITHUB_ACTIONS,"true");
  const {execFileSync}=await import("node:child_process");
  const docker=(...args:string[])=>execFileSync("docker",args,{encoding:"utf8",timeout:60000}).trim();
  const container=docker("run","--rm","-d","-p","127.0.0.1::6379","mirror.gcr.io/library/redis:7-alpine");
  try{
    const port=Number(docker("port",container,"6379/tcp").split(":").pop());
    assert.ok(Number.isInteger(port) && port>0);
    const {measureShortJob}=await import(new URL("../../../services/workers/src/queues/data-os-lanes.synthetic.ts",import.meta.url).href);
    await measureShortJob(port);
  }finally{docker("rm","-f",container);}
});

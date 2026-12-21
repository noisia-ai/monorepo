import { Queue,Worker } from "bullmq";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { shortLaneName,startShortLane } from "./data-os-lanes";

export async function measureShortJob(port:number) {
  const connection={host:"127.0.0.1",port};
  const base="test-"+randomUUID();
  const longQueue=new Queue(base,{connection});
  const shortQueue=new Queue(shortLaneName(base),{connection});
  let release!:()=>void,started!:()=>void,observed!:(value:string)=>void;
  const gate=new Promise<void>(resolve=>{release=resolve;});
  const busy=new Promise<void>(resolve=>{started=resolve;});
  const received=new Promise<string>(resolve=>{observed=resolve;});
  const slow=new Worker(base,async()=>{started();await gate;},{connection,concurrency:1});
  const fast=startShortLane(base,connection,async job=>{observed(job.data.workspace);});
  try{
    await longQueue.add("long",{workspace:"one"});
    await busy;
    const start=performance.now();
    await shortQueue.add("short",{workspace:"two"});
    assert.equal(await Promise.race([received,new Promise(resolve=>setTimeout(resolve,5000).unref())]),"two");
    const elapsed=performance.now()-start;
    assert.ok(elapsed<=5000);
    assert.equal(await longQueue.getActiveCount(),1);
    console.log("FIRST_BUILD_SHORT_MS",elapsed);
  }finally{
    release();
    await Promise.all([slow.close(),fast.close(),shortQueue.close(),longQueue.close()]);
  }
}

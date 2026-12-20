import assert from "node:assert/strict";
import test from "node:test";
import {stopPaidWork} from "./shutdown";

test("close intake first and keep Redis until both consumers finish, even on a drain error",async()=>{
  const events:string[]=[];
  let finish!:()=>void;
  const job=new Promise<void>(resolve=>{finish=resolve;});
  const stopped=stopPaidWork({
    async close(){events.push("close");await job;events.push("receipt");},
    async drainPaidCalls(){events.push("drain");throw Error("fixture");}
  },()=>events.push("disconnect"));
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(events,["close","drain"]);
  finish();
  await assert.rejects(stopped,/worker_drain_incomplete/);
  assert.deepEqual(events,["close","drain","receipt","disconnect"]);
});

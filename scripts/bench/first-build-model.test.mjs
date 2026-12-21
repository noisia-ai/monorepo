import assert from "node:assert/strict";
import test from "node:test";
import { model,pacedSeconds } from "./first-build-model.mjs";

test("sliding rates account for concurrency, request count and tokens",()=>{
  assert.equal(pacedSeconds(2,4,60,{rps:2,tokens:8,concurrency:1}),.12);
  assert.equal(pacedSeconds(3,4,60,{rps:3,tokens:8,concurrency:3}),1.06);
  assert.equal(pacedSeconds(3,4,60,{rps:1,tokens:100,concurrency:3}),2.06);
  assert.throws(()=>pacedSeconds(1,4,60,{rps:1,tokens:3,concurrency:1}));
});
test("measurements are required and scale separately from capped group work",()=>{
  const rows=["import","preparation","vectors","map","classification","listening","study","projection"]
    .map(stage=>({stage,seconds:1,idle:.1}));
  const limits={requests_per_second:72,input_tokens_per_second:90000,max_in_flight:64};
  assert.throws(()=>model(100000,rows.slice(1),limits));
  const small=model(100000,rows,limits),large=model(1000000,rows,limits);
  assert.ok(large.rows[3].provider<small.rows[3].provider*2);
  assert.ok(large.withReview>180 && large.joined>90);
  assert.ok(small.joined<small.machine);
  assert.ok(large.rows[4].runner===22);
});

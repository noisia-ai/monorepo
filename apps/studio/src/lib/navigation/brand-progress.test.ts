import assert from "node:assert/strict";
import test from "node:test";
import {nextBrandAction} from "./brand-progress";

test("home resolves the next step before opening a result",()=>{
  assert.equal(nextBrandAction(null,0,0,0),"write");
  assert.equal(nextBrandAction(false,1,0,0),"review");
  assert.equal(nextBrandAction(true,3,2,0),"upload");
  assert.equal(nextBrandAction(true,0,0,0),"search");
  assert.equal(nextBrandAction(true,0,3,0),"listen");
  assert.equal(nextBrandAction(true,0,3,1),"read");
});

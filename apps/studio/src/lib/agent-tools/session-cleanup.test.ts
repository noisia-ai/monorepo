import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { ModuleKind, ScriptTarget, transpileModule } from "typescript";

test("listing conversations returns before any session cleanup", async () => {
  const source = readFileSync(new URL("../../app/api/onboarding/conversations/route.ts", import.meta.url), "utf8");
  const js = transpileModule(source, {compilerOptions:{module:ModuleKind.CommonJS,target:ScriptTarget.ES2022}}).outputText;
  const scheduled: (()=>Promise<void>)[] = [];
  let deletes=0;
  const services: Record<string,unknown> = {
    "next/server": {after: (run:()=>Promise<void>)=>scheduled.push(run)},
    "@noisia/db": {listOpenBrandOnboardingConversationsV1: async()=>["open"]},
    "next-intl/server": {}, "@/lib/db": {}, "@/lib/onboarding/conversation-service": {},
    "@/lib/onboarding/onboarding-api": {onboardingActor:async()=>({actor:{}}),onboardingResponse:(read:()=>unknown)=>read()},
    "@/lib/onboarding/managed-onboarding": {cleanupSessions:async()=>{deletes++;}}
  };
  const route={} as {GET():Promise<string[]>};
  new Function("exports","require",js)(route,(key:string)=>services[key]);
  assert.deepEqual(await route.GET(),["open"]);
  assert.equal(deletes,0);
  assert.equal(scheduled.length,1);
  await scheduled[0]!();
  assert.equal(deletes,1);
});

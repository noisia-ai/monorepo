import assert from "node:assert/strict";
import test from "node:test";
import { studyAccess } from "./study-access";

const profiles =
  (team: number, client: number, version = 2) =>
  (profile: "estudio" | "cliente") => {
    const cents = profile === "cliente" ? client : team;
    if (!cents) throw Error("unconfigured");
    return { profile, cents, agent: profile, environment: "sandbox", version };
  };

test("only the observed recipient profile controls team approval of a client pause", () => {
  const page = studyAccess(true, profiles(30, 5));
  assert.ok(page.ask && page.release);
  assert.equal(studyAccess(true, profiles(50, 5)).release, page.release);
  assert.notEqual(studyAccess(true, profiles(30, 6)).release, page.release);
  assert.notEqual(studyAccess(true, profiles(30, 5, 3)).release, page.release);
  assert.equal(studyAccess(false, profiles(30, 5)).release, undefined);
  assert.deepEqual(studyAccess(true, profiles(30, 0)), { ask: true, release: undefined });
  assert.deepEqual(studyAccess(false, profiles(30, 0)), { ask: false, release: undefined });
});

test("the shared brief requires the questions switch and the configured client profile",async()=>{
  const {briefChatAccess}=await import("./study-access");
  const allowed=async(key:string,org:string|null)=>key==="questions" && org==="active";
  assert.equal(await briefChatAccess("off",allowed,profiles(30,5)),false);
  assert.equal(await briefChatAccess("active",allowed,profiles(30,0)),false);
  assert.equal(await briefChatAccess("active",allowed,profiles(0,5)),true);
});

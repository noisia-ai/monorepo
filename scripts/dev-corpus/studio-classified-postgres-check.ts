import {execFileSync} from "node:child_process";
import {resolve} from "node:path";
import { populate } from "./studio-classified-fixture";
import assert from "node:assert/strict";
async function main(){
  assert.equal(process.env.GITHUB_ACTIONS,"true");
  assert.equal(process.env.NOISIA_MFP_PG_CI,"true");
  const {openDatabase}=await import("./guard.mjs");
  const db=await openDatabase();
  const client = await db.connect();
  try {
    await populate(client,0.002);
  } finally {client.release(true);await db.end();}
}
if (!process.argv.includes("--classified")) {
  assert.equal(process.env.GITHUB_ACTIONS,"true");
  assert.equal(process.env.NOISIA_MFP_PG_CI,"true");
  execFileSync(process.execPath,["--import","tsx",resolve(process.argv[1]!),"--classified"],{stdio:"inherit",env:{...process.env,NOISIA_STUDIO_DB_POOL_MAX:"10",TSX_TSCONFIG_PATH:resolve("apps/studio/tsconfig.json")}});
} else main().catch(error=>{console.error("SCALE_ERROR",error.message,error.constraint,error.stack?.split("\n").slice(-5));process.exitCode=1});

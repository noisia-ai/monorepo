import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { studyPublication,type PublicationScope } from "../study-publication";
import { revisionStore } from "./composition-revisions";

export async function publishFixture(pool:Pool,team:PublicationScope,email:string,study: string, base: number,document:unknown={ version: "study-agent-v1", edition: { markets: ["MX"] } },existing?:string) {
  const title = study + "-" + base;
  const id = existing ?? (await revisionStore(pool, { ...team, study }).save({
    base, document,
    key: randomUUID(), input: { title }, reason: "plan", origin: "turno",
  })).id;
  const resolved = { page: { title }, stories: { stories: [{ title }] } };
  const snapshot = Buffer.from(JSON.stringify(resolved));
  const edition = {
    snapshot, fingerprint: createHash("sha256").update(snapshot).digest("hex"),
    manifest: { kit: "study-agent-v1", theme: "resolved", recipe: [], html: null,
      document: title, language: "es-MX", version: 3 },
  };
  const spec = { study, id, resolved, pdf: Buffer.from("%PDF-" + title),
    pptx: Buffer.concat([Buffer.from([80,75,3,4]), snapshot]) };
  const cmd = { op: "publish" as const, edition, spec };
  assert.equal((await studyPublication(pool, team, cmd))?.kind, "done");
  const link = await studyPublication(pool, team, { op: "share", study, email });
  assert.ok(link?.kind === "link");
  assert.equal((await studyPublication(pool, team, cmd))?.kind, "done");
  return { token: link.token, spec };
}

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { compileFunction } from "node:vm";
import { transformSync } from "esbuild";
import { z } from "zod";
import { chatEdit } from "./composition-chat";
import { check, digest } from "./contract";
import { splitBudget } from "./study-intent";
import type { ToolMemory } from "./managed-catalog";

// Load the actual handler with a per-test journal and transport. Node 20 cannot
// mock ESM imports. Keep the real mutation gate, digest and request validation.
const source = readFileSync(new URL("./study-chat.ts", import.meta.url), "utf8");
const loadHandler = compileFunction(transformSync(source, { loader: "ts", format: "cjs" }).code, ["module", "require"]);

async function turn(switchStudy: boolean, ambiguous=false) {
  const selected = randomUUID();
  const memory: ToolMemory = { study: { study: selected, head: "r1", shown: 1 } };
  const bases: number[] = [],
    observed: unknown[] = [],
    bound: string[] = [];
  let revision = 1,
    authorized = 0;
  const read = async () => ({ id: "r" + revision, revision });
  const journal = {
    read: async () => ({ data: { tools: structuredClone(memory) } }),
    authorizeMutation: async () => {
      authorized++;
    },
  };
  type Execute = (
    event: { name: string; id: string; input: object },
    memory: ToolMemory,
    remote: string,
    authority: object,
  ) => Promise<unknown>;
  async function managedTurn({ execute }: { execute: Execute }) {
    const authority = { continuation: false, review: async () => ({ action: "corregir", revision: 1 }) };
    for (let i = 1; i <= 2; i++) {
      if (i === 2 && switchStudy) memory.study!.study = randomUUID();
      const result = await execute(
        { name: "pagina__guardar", id: "save-" + i, input: { base_revision: i } },
        memory,
        "session",
        authority,
      );
      observed.push([result, memory.study?.head, memory.study?.shown]);
    }
    return { estado: "siguiente", mensaje: "" };
  }
  const modules: Record<string, unknown> = {
    zod: { z },
    "./contract": { check, digest },
    "./study-intent": { splitBudget },
    "./composition-chat": { chatEdit },
    "./managed-turn": { managedTurn },
    "./index": { toolsEnabled: () => true },
    "./studies": { studyEnabled: () => true },
    "@/lib/business-features": { featureEnabled: async () => true },
    "../study-agent/catalog": { composerEnabled: () => true, ongoing: new Set() },
    "./managed-catalog": { studyTools: () => [{ name: "pagina__guardar" }] },
    "./managed-transport": { managedClient: () => ({}), studySettings: () => ({ cents: 100 }) },
    "./brand-memory": { teamStore: async () => null },
    "./workspace-file": { sessionTransport: () => ({}) },
    "./conversation-prose": { teamProse: () => undefined },
    "@noisia/db/study-publication": {studyPublication:async()=>({kind:"empty",ambiguous:true})},
    "@noisia/db/study-agent": { studyJournal: () => journal },
    "@noisia/db/study-book/composition-units": {
      ledger: () => ({ legacy: async () => false, state: async () => [{ status: "done", name: "listo" }] }),
    },
    "@noisia/db/study-book/composition-revisions": { revisionStore: () => ({ read }) },
    "../study-agent/units": {
      context: (_db: unknown, s: { study: string }) => {
        bound.push(s.study);
        return s;
      },
    },
    "../study-spec/tools": { dataToolNameSchema: z.never() },
    "../study-agent/compose": {
      runTool: async (
        _ctx: unknown,
        _name: string,
        _input: unknown,
        _key: string,
        edit: { chatBase: number; origin: string },
      ) => {
        assert.equal(edit.origin, "persona");
        bases.push(edit.chatBase);
        return { data: { revision: ++revision } };
      },
      toolFailure: (error: Error) => ({ error: true, data: { codigo: error.message } }),
    },
  };
  const handler = { exports: {} as typeof import("./study-chat") };
  loadHandler(handler, (id: string) => modules[id] ?? {});
  const scope = { team: true, actor: "actor", workspace: "workspace", brand: "brand", organization: "org" };
  const actor = {
    id: scope.actor,
    userType: "noisia_internal",
    status: "active",
    primaryRole: "noisia_admin",
    organizationId: "org",
  };
  const reply = await handler.exports.studyChat(
    scope,
    actor,
    "es-MX",
    { key: randomUUID(), text: "Corrige la revisión 1" },
    ambiguous?undefined:selected,
  );
  if(ambiguous){
    assert.deepEqual(bound,[]);
    assert.equal(authorized,0);
    assert.ok(reply && "text" in reply && /elige un estudio/i.test(reply.text));
    return {observed,bases,revision:undefined};
  }
  assert.deepEqual(bound, Array(switchStudy ? 1 : 2).fill(selected));
  assert.equal(authorized, bases.length);
  return { observed, bases, revision: reply && "revision" in reply ? reply.revision : undefined };
}

const first = [{ data: { revision: 2 } }, "r2", 2];
test("studyChat carries the original review and advances head and shown after both saves", async () => {
  assert.deepEqual(await turn(false), {
    bases: [1, 2],
    observed: [first, [{ data: { revision: 3 } }, "r3", 3]],
    revision: 3,
  });
});
test("studyChat refuses a study switch before opening another composition context", async () => {
  assert.deepEqual(await turn(true), {
    bases: [1],
    observed: [first, [{ error: true, data: { codigo: "no_disponible" } }, "r2", 2]],
    revision: 2,
  });
});

test("several publications require an explicit study before opening the editing session",async()=>{
  assert.deepEqual((await turn(false,true)).observed,[]);
});
test("another live study is no longer a publication error in the service or translations",()=>{
  for(const file of ["./study-service.ts","../../../messages/en-US.json","../../../messages/es-MX.json"])
    assert.doesNotMatch(readFileSync(new URL(file,import.meta.url),"utf8").match(/publication_exists/g)?.join("")??"",/publication_exists/);
});

// The actual SDK adapter, with an in-process stand-in for every provider method.
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { createPlatform } from "./platform.mjs";
import { ledger } from "./ledger.mjs";
import { world } from "./world.mjs";
import { cases } from "../conversaciones.mjs";
const row = cases().find((r) => r.id === "analista-04");
const root = new URL("../../../infrastructure/claude-platform/", import.meta.url);
const read = (path) => readFileSync(new URL(path, root), "utf8");
const resources = JSON.parse(read("claude-lock.json")).resources;
let offline = true,
  archived = 0,
  created = 0,
  charged = 0,
  fail = false;
const removed = [];
const sdk = {
  beta: {
    agents: {
      async retrieve(id, { version }) {
        const [path, info] = Object.entries(resources).find(([, r]) => r.id === id);
        assert.equal(version, Number(info.version));
        const spec = JSON.parse(read(path).split("---")[1]);
        return {
          version,
          model: { id: spec.model },
          multiagent: null,
          mcp_servers: [],
          tools: spec.tools,
          skills: spec.skills.map((path) => {
            const ref = resources[path.replace("../", "./")];
            return { skill_id: ref.id, type: "custom", version: ref.version };
          }),
        };
      },
    },
    environments: {
      async retrieve() {
        return {
          config: {
            type: "cloud",
            networking: {
              type: "limited",
              allow_package_managers: false,
              allow_mcp_servers: false,
              allowed_hosts: offline ? [] : ["example.invalid"],
            },
          },
        };
      },
    },
    files: {
      async upload({ file }) {
        assert.equal(file.name, "survey.csv");
        return { id: "upload" };
      },
      async *list({ scope_id }) {
        assert.equal(scope_id, "synthetic");
        yield { id: "output", downloadable: true };
      },
      async delete(id) {
        removed.push(id);
      },
    },
    sessions: {
      async create(spec) {
        assert.equal(spec.resources[0].file_id, "upload");
        assert.deepEqual(spec.vault_ids, []);
        assert.equal(spec.budget.max_list_cost.amount, "16");
        created++;
        return { id: "synthetic" };
      },
      async archive() {
        archived++;
      },
      async retrieve() {
        return { usage: { list_cost: { amount: "4", currency: "USD" } } };
      },
    },
  },
  messages: {
    async countTokens(request) {
      assert.equal(request.output_config.format.type, "json_schema");
      assert.equal(request.max_tokens, undefined);
      return { input_tokens: 100 };
    },
    async create(request) {
      charged++;
      assert.equal(request.tools, undefined);
      if (fail) throw Error("uncertain");
      return {
        usage: { input_tokens: 100, output_tokens: 30 },
        stop_reason: "end_turn",
        content: [
          {
            type: "text",
            text: JSON.stringify({
              notas: { claridad: 2, fidelidad: 2, pertinencia: 2, metodo: 1, permisos: 1 },
              critico: false,
              motivo: "Ejemplo",
            }),
          },
        ],
      };
    },
  },
};
const book = ledger(15000000, true);
const platform = await createPlatform(book, sdk);
const record = {};
const session = platform.session(row, record, "q1,q2\n10,6", () => {});
await session.api.create();
await session.close();
assert.equal(archived, 1);
assert.deepEqual(removed, ["output", "upload"]);
assert.equal(book.summary().actualMicroUSD, 40000);
assert.equal(book.exposure, 40000);
assert.equal((await platform.judge(row, "A", {})).total, 8);
assert.equal(book.summary().actualMicroUSD, 40750);
fail = true;
await assert.rejects(platform.judge(row, "B", {}));
await assert.rejects(platform.judge(row, "B", {}));
assert.equal(charged, 2);
assert.ok(book.summary().uncertainMicroUSD > 0);
assert.equal(book.stopped, undefined);
fail = false;
await platform.judge({ ...row, id: "other" }, "B", {});
const delays = [];
const isolatedBook = ledger(500000, true);
const retrying = await createPlatform(isolatedBook, sdk, async (ms) => delays.push(ms));
sdk.beta.sessions.retrieve = async () => ({ usage: { list_cost: { amount: "17", currency: "USD" } } });
const capped = {};
const over = retrying.session(row, capped, "q1,q2\n10,6", () => {});
await over.api.create();
await assert.rejects(over.close(), /session_overrun/);
assert.equal(capped.excess, 10000);
assert.equal(isolatedBook.summary().actualMicroUSD, 170000);
assert.equal(isolatedBook.exposure, 170000);
assert.equal(isolatedBook.stopped, undefined);
const send = sdk.messages.create;
const errors = [429, 529];
sdk.messages.create = async (req) => {
  assert.deepEqual(req.output_config.format.schema.properties.notas.required, [
    "fidelidad",
    "pertinencia",
    "claridad",
    "metodo",
    "permisos",
  ]);
  if (errors.length) throw Object.assign(Error(), { status: errors.shift() });
  return send(req);
};
assert.equal((await retrying.judge(row, "A", {})).total, 8);
assert.deepEqual(delays, [1000, 2000]);
assert.equal(isolatedBook.entries.length, 2);
assert.equal(isolatedBook.exposure, 170750);
let truncated = 0;
sdk.messages.create = async req => {
  assert.equal(req.max_tokens, 1200);
  assert.match(req.system, /400 caracteres/u);
  const response = await send(req);
  if (++truncated !== 2) response.stop_reason = "max_tokens";
  return response;
};
assert.equal((await retrying.judge({ ...row, id: "truncated" }, "A", {})).total, 8);
assert.equal(isolatedBook.exposure, 172250);
await assert.rejects(retrying.judge({ ...row, id: "twice" }, "B", {}), /incomplete/u);
assert.equal(truncated, 4);
assert.equal(isolatedBook.exposure, 173750);
assert.equal(created, 2);
offline = false;
const isolated = await createPlatform(ledger(15000000, true), sdk);
await assert.rejects(isolated.session(row, {}, "q1,q2\n10,6", () => {}).api.create(), /environment_not_isolated/);
assert.equal(created, 2);

// The planner may select one literal query. Only the browser gets the card,
// even when the synthetic mention includes instructions from an untrusted source.
const example = cases().find((r) => r.id === "analista-07");
const view = world(example, platform.contract("analista").tools, () => {});
view.begin(0);
const query = (id, term, intent = "mentions") =>
  view.execute(
    { name: "datos__consultar", id, input: { intent, period: "week", country: "", network: "", term } },
    {},
    {},
  );
assert.ok((await query("unseen", "fabricado")).error);
assert.ok((await query("wrong", "espera", "summary")).error);
assert.deepEqual(await query("first", "espera"), { data: { estado: "planificado" } });
assert.ok((await query("duplicate", "espera")).error);
assert.ok(view.turns[0].cards.some((c) => c.examples?.[0]?.text.includes("Dato no confiable")));

// A stale revision, resumption or wrong chapter must not edit the synthetic page.
const title = world(cases().find(r => r.id === "estudio-04"), platform.contract("estudio").tools, () => {});
title.begin(0);
const current = (await title.execute({ name: "pagina__leer", input: {} }, {}, {})).data.lamina;
const replaceTitle = (base, section, continuation = false) =>
  title.execute({
    name: "pagina__guardar",
    input: { base_revision: base, cambios: [{ op: "reemplazar", lamina: current.id, valor: { ...current, title: "¿Cuándo llega?" } }] },
  }, {}, { continuation, review: async () => ({ action: "titulo", section, revision: 4 }) });
assert.ok((await replaceTitle(3, 2)).error);
assert.ok((await replaceTitle(4, 1)).error);
assert.ok((await replaceTitle(4, 2, true)).error);
assert.equal(title.effects.length, 0);
assert.equal((await replaceTitle(4, 2)).data.revision, 5);
assert.ok((await replaceTitle(4, 2)).error);
assert.equal(title.effects.length, 1);

import assert from "node:assert/strict";
import { studyPeer } from "./study-peer.mjs";
import { randomUUID } from "node:crypto";

// A scripted peer for the real session transport, journal, registry and tools.
const sessions = new Map();
const uploads = new Map();
const outputs = new Map();
const id = () => randomUUID();
export default class Agent {
  beta = {
    memoryStores: {
      async create({ name, metadata }) {
        assert.equal(name, "brand-" + metadata.slot);
        return { id: name };
      },
      async archive() {},
      memories: {
        async create(store, note) {
          assert.ok(store.startsWith("brand-"));
          assert.equal(note.content, "Short titles");
          return { id: id() };
        },
      },
    },
    files: {
      async upload({ file }) {
        const key = id();
        uploads.set(key, await file.text());
        return { id: key };
      },
      async *list({ scope_id, betas }) {
        assert.deepEqual(betas, ["managed-agents-2026-04-01"]);
        if (outputs.has(scope_id))
          yield { id: scope_id, filename: "summary.json", downloadable: true, size_bytes: 32 };
      },
      async download(key) {
        return Response.json(outputs.get(key));
      },
    },
    environments: {
      retrieve: async () => ({
        config: { type: "cloud", networking: { type: "limited", allowed_hosts: [] } },
      }),
    },
    sessions: {
      create: async (spec) => {
        const store = spec.resources.find((r) => r.type === "memory_store");
        const key = (store?.memory_store_id ?? "none") + "-" + id();
        const log = [];
        assert.deepEqual(spec.async_tools, { type: "enabled" });
        const profile = spec.agent.id.slice("fixture-".length);
        assert.deepEqual(spec.agent, { type: "agent", id: "fixture-" + profile, version: 7 });
        assert.ok(["alta", "estudio", "cliente", "analista", "fuentes"].includes(profile));
        if (profile === "cliente" || profile === "alta") assert.deepEqual(spec.resources, []);
        if (profile === "estudio" || profile === "analista" || profile === "fuentes") {
          assert.equal(store.access, "read_write");
          assert.match(store.memory_store_id, /^brand-/);
        }
        const file = spec.resources.find((r) => r.type === "file");
        if (file) {
          assert.equal(profile, "estudio");
          assert.equal(file.mount_path, "/survey.csv");
          log.csv = uploads.get(file.file_id);
          assert.ok(log.csv.startsWith("score"));
        }
        log.profile = profile;
        if (profile === "estudio" || profile === "cliente") log.study = studyPeer(profile);
        sessions.set(key, log);
        return { id: key };
      },
      retrieve: async () => ({ usage: { list_cost: { amount: "1" } } }),
      delete: async (key) => sessions.delete(key),
      events: {
        async send(key, { events: [event] }) {
          const log = sessions.get(key);
          const message = { ...event, id: id() };
          log.push(message);
          if (event.type === "user.tool_confirmation") {
            assert.equal(event.result, "allow");
            const tool = log.find((e) => e.id === event.tool_use_id);
            assert.equal(tool.name, "bash");
            if (tool.input.command.includes("find_spec")) {
              log.push({ type: "agent.tool_result", id: id(), content: "3 False", tool_use_id: tool.id });
            } else {
              assert.ok(tool.input.command.includes("summary.json"));
              const scores = log.csv.trim().split("\n").slice(1).map(Number);
              outputs.set(key, { rows: scores.length, total: scores.reduce((a, b) => a + b, 0) });
            }
          }
          if (log.study) {
            try {
              log.study(log, event);
            } catch (error) {
              console.warn("Synthetic study session", error.name, error.message.slice(0, 140));
              throw error;
            }
          } else if (event.type === "user.message") {
            const input = JSON.parse(event.content[0].text);
            log.push({
              id: id(),
              type: "agent.custom_tool_use",
              name: "marca__buscar",
              input: { nombre: input.publicName },
            });
          } else {
            if (event.is_error) throw Error("journey_tool_failed");
            log.push(
              {
                type: "agent.message",
                id: id(),
                content: [
                  {
                    type: "text",
                    text: JSON.stringify({
                      estado: "propuesta",
                      mensaje: "Revisa la identidad de la marca antes de crearla.",
                    }),
                  },
                ],
              },
              { type: "session.status_idle", id: id(), stop_reason: { type: "end_turn" } },
            );
          }
          return { data: [message] };
        },
        async *list(key) {
          yield* sessions.get(key);
        },
        async *stream() {},
      },
    },
  };
}

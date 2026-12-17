import assert from "node:assert/strict";
import { studyPeer } from "./study-peer.mjs";
import { randomUUID } from "node:crypto";

// A scripted peer for the real session transport, journal, registry and tools.
const sessions = new Map();
const id = () => randomUUID();
export default class Agent {
  beta = {
    environments: {
      retrieve: async () => ({
        config: { type: "cloud", networking: { type: "limited", allowed_hosts: [] } },
      }),
    },
    sessions: {
      create: async (spec) => {
        const key = id();
        const log = [];
        assert.deepEqual(spec.async_tools,{type:"enabled"});
        const profile=spec.agent.id.slice("fixture-".length);
        assert.deepEqual(spec.agent,{type:"agent",id:"fixture-"+profile,version:7});
        assert.ok(["alta","estudio","cliente","analista","fuentes"].includes(profile));
        if(profile==="cliente"||profile==="alta")assert.deepEqual(spec.resources,[]);
        log.profile=profile;
        if(profile==="estudio" || profile==="cliente") log.study=studyPeer(profile);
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

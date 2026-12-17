import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { profiles } from "../conversaciones.mjs";
import { peer, offlineDecision } from "./peer.mjs";
import { judgeRequest, verdict } from "./judge.mjs";

const studio = createRequire(new URL("../../../apps/studio/src/lib/agent-tools/index.ts", import.meta.url));
const { managedClient, managedTransport, managedBeta, sessionSpec, clearOutputs } = studio("./managed-transport");
const { mountSurvey, surveyFile, importSummary } = studio("./sandbox");
const { reviewRequest, intentHold } = studio("./study-intent");
const root = new URL("../../../infrastructure/claude-platform/", import.meta.url);
const read = (name) => readFileSync(new URL(name, root), "utf8");
const hash = (value) => createHash("sha256").update(value).digest("hex");
const assert = (ok) => {
  if (!ok) throw Error("invalid_platform_contract");
};
const locked = read("claude-lock.json");
const { resources } = JSON.parse(locked);
const environment = resources["./environments/sandbox.yaml"].id;
const betas = [managedBeta];
export const rates = { autoridad: [2, 10], juez: [3, 15] };
const contracts = Object.fromEntries(
  profiles.map((profile) => {
    const path = "./agents/" + profile + ".md";
    const { id: agent, version } = resources[path];
    const def = JSON.parse(read(path).split("---")[1]);
    assert(def.model === (profile === "redactor" ? "claude-opus-5-5" : "claude-sonnet-5-5"));
    const tools = new Set(def.tools.map((t) => t.name).filter(Boolean));
    const skills = def.skills.map((path) => resources[path.replace("../", "./")]);
    const config = {
      profile,
      agent,
      version: Number(version),
      environment,
      cents: profile === "redactor" ? 40 : 16,
    };
    assert(
      agent &&
        environment &&
        Number.isSafeInteger(config.version) &&
        config.version > 0 &&
        skills.every((s) => s.id && s.version),
    );
    return [profile, { config, tools, skills, model: def.model }];
  }),
);
assert(new Set(Object.values(contracts).map((c) => c.config.agent)).size === profiles.length);
export function manifest() {
  return {
    commit: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
    lock: hash(locked),
    environment: hash(environment + read("environments/sandbox.yaml")),
    rates,
    sessionCeilingsCents: Object.fromEntries(profiles.map((name) => [name, contracts[name].config.cents])),
    versions: Object.fromEntries(profiles.map((name) => [name, contracts[name].config.version])),
  };
}
async function verify(client, { config, tools, skills, model }) {
  const agent = await client.beta.agents.retrieve(config.agent, { version: config.version, betas });
  assert(
    agent.version === config.version && agent.model.id === model && !agent.multiagent && !agent.mcp_servers.length,
  );
  assert(
    agent.skills.length === skills.length &&
      skills.every((s) =>
        agent.skills.some((x) => x.type === "custom" && x.skill_id === s.id && x.version === s.version),
      ),
  );
  assert(agent.tools.filter((t) => t.type === "custom").length === tools.size);
  for (const t of agent.tools) {
    if (t.type === "custom") {
      assert(tools.has(t.name));
      continue;
    }
    assert(t.type === "agent_toolset_20260401" && !t.default_config.enabled);
    for (const x of t.configs.filter((x) => x.enabled)) {
      assert(
        ["read", "grep", "glob"].includes(x.type) ||
          (["write", "edit", "bash"].includes(x.type) && x.permission_policy?.type === "always_ask"),
      );
    }
  }
}
export async function createPlatform(book, client = book.real ? managedClient() : null) {
  if (client) for (const profile of profiles) await verify(client, contracts[profile]);
  // Count the complete message, schema and system. A separate upper bound is
  // required because token counting is an estimate and cache hits are not assumed.
  async function message(row, kind, request, mock) {
    const review = kind === "autoridad";
    const [incoming, outgoing] = review ? rates.autoridad : rates.juez;
    const { max_tokens: output, ...countable } = request;
    const ceiling = review ? 12288 : Math.max(5000, Buffer.byteLength(JSON.stringify(request)) + 1024);
    assert(!request.tools && (!review || output === 512));
    const settle = book.reserve(row, kind, ceiling * incoming + output * outgoing);
    if (!client) {
      settle(review ? 900 : 2100);
      return {
        stop_reason: "end_turn",
        usage: { input_tokens: 200, output_tokens: 50 },
        content: [{ type: "text", text: JSON.stringify(mock) }],
      };
    }
    let sent = false;
    try {
      const counted = await client.messages.countTokens(countable);
      assert(Number.isSafeInteger(counted.input_tokens) && counted.input_tokens + 512 <= ceiling);
      sent = true;
      const response = await client.messages.create(request);
      const u = response.usage;
      assert(
        !u.cache_creation_input_tokens &&
          !u.cache_read_input_tokens &&
          Number.isSafeInteger(u.input_tokens) &&
          Number.isSafeInteger(u.output_tokens),
      );
      settle(u.input_tokens * incoming + u.output_tokens * outgoing);
      return response;
    } catch (error) {
      if (sent) book.stop("recibo_incierto");
      else settle(0);
      throw error;
    }
  }
  return {
    async judge(row, key, packet) {
      return verdict(
        await message(row, key, judgeRequest(packet), {
          notas: [2, 2, 2, 2, 2],
          critico: false,
          motivo: "Respuesta simulada de control. Sin evaluación lingüística.",
        }),
      );
    },
    contract(profile) {
      return contracts[profile];
    },
    async review(row, turn, text, proposal) {
      const review = await reviewRequest(text, proposal, (body) =>
        message(row, "autoridad", body, offlineDecision(row.id, turn)),
      );
      return review;
    },
    session(row, record, csv, persist) {
      const { config } = contracts[row.profile];
      let id,
        upload,
        uncertain = false;
      const holds = [];
      const reserve = () => holds.push(book.reserve(row, "sesion", config.cents * 10000));
      const transport = client
        ? managedTransport(client, sessionSpec(config), async () => {
            if (!csv) return [];
            const file = await mountSurvey(client, csv);
            upload = record.upload = file.file_id;
            persist();
            return [file];
          })
        : peer(row);
      const api = {
        ...transport,
        async create() {
          reserve();
          try {
            id = await transport.create();
            record.session = id;
            persist();
            return id;
          } catch (error) {
            book.stop("apertura_incierta");
            throw error;
          }
        },
        async raise(session, cents) {
          assert(holds.length === 1 && cents === config.cents * 2 && session === id);
          reserve();
          return transport.raise(session, cents);
        },
        async answer(...args) {
          // The production dispatcher can retry acknowledgements. Never submit
          // another remote event in this evaluation after an uncertain delivery.
          if (uncertain) throw Error("ambiguous_delivery");
          try {
            await transport.answer(...args);
          } catch (error) {
            uncertain = true;
            throw error;
          }
        },
      };
      return {
        api,
        intentHold,
        async incorporate(input, value) {
          if (client) return importSummary(client, id, input, value);
          const parsed = surveyFile(value);
          assert(input.archivo === ("groups" in parsed ? "table.json" : "survey.json"));
          return parsed;
        },
        async close() {
          let failure = false;
          if (id) {
            try {
              if (client) {
                await client.beta.sessions.archive(id, { betas });
                record.archived = true;
              } else record.archived = true;
              const amount = await transport.cost(id);
              assert(typeof amount === "string" && /^(0|[1-9]\d*)$/u.test(amount));
              let remaining = Number(amount) * 10000;
              assert(Number.isSafeInteger(remaining) && remaining <= holds.length * config.cents * 10000);
              for (const settle of holds) {
                const used = Math.min(remaining, config.cents * 10000);
                settle(used);
                remaining -= used;
              }
            } catch {
              failure = true;
            }
            if (client)
              try {
                await clearOutputs(client, id);
              } catch {
                failure = true;
              }
          }
          if (upload)
            try {
              await client.beta.files.delete(upload);
              record.removed = true;
            } catch (error) {
              if (error.status !== 404) failure = true;
              else record.removed = true;
            }
          if (failure) {
            book.stop("cierre_pendiente");
            throw Error("cleanup_failed");
          }
          if (uncertain) throw Error("ambiguous_delivery");
        },
      };
    },
  };
}

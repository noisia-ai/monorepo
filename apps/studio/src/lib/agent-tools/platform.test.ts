import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync, existsSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { execFileSync } from "node:child_process";
import type Anthropic from "@anthropic-ai/sdk";
import { profiles, managedSettings, sessionSpec, managedTransport } from "./managed-transport";
import { consultationTool, onboardingTools, studyTools } from "./managed-catalog";
import { evaluate, simulatedModel } from "./evaluation";

const root = resolve("../../infrastructure/claude-platform");
type Tool = { name: string; type: string; configs: { name: string; enabled: boolean }[] };
const profile = (name: string) =>
  JSON.parse(readFileSync(join(root, "agents", name + ".md"), "utf8").split("---\n")[1]!) as {
    tools: Tool[];
    skills: string[];
    model: string;
    description: string;
    multiagent?: unknown;
    mcp_servers: string[];
  };
test("the deployed catalogs match the active contracts and isolate the recipient", async () => {
  Object.assign(process.env, {
    NOISIA_AGENT_ENABLED: "true",
    NOISIA_AGENT_TOOLS_ENABLED: "true",
    NOISIA_AGENT_BRIEF_ENABLED: "true",
    NOISIA_AGENT_STUDIES_ENABLED: "true",
  });
  const actor = {
    id: "synthetic",
    userType: "noisia_internal",
    primaryRole: "noisia_admin",
    status: "active",
    organizationId: null,
  } as const;
  const [packets] = await evaluate(simulatedModel());
  assert.equal(packets.length, 144);
  for (const id of profiles) {
    const definition = profile(id);
    assert.ok(definition.description.trim());
    assert.equal(definition.model, id === "redactor" ? "claude-opus-5-5" : "claude-sonnet-5-5");
    assert.deepEqual(definition.mcp_servers, []);
    for (const path of definition.skills) assert.ok(existsSync(join(root, "agents", path, "SKILL.md")));
    assert.equal(definition.multiagent, undefined);
    const native = definition.tools.find((t) => t.type === "agent_toolset_20260401");
    if (id === "cliente") {
      assert.equal(native, undefined);
      assert.deepEqual(definition.skills, []);
      assert.deepEqual(
        definition.tools.map((t) => t.name),
        ["estudio__leer", "datos__consultar", "brief__proponer_cambio"],
      );
    } else {
      assert.ok(native);
      assert.deepEqual(
        native.configs.filter((c) => c.enabled).map((t) => t.name),
        ["read", "write", "edit", "glob", "grep", ...(["analista", "estudio"].includes(id) ? ["bash"] : [])],
      );
    }
    const custom = definition.tools.filter((t) => t.type === "custom");
    if (id === "analista" || id === "cliente") {
      assert.deepEqual(custom.find(t => t.name === "datos__consultar"), JSON.parse(JSON.stringify(consultationTool())));
    }
    if (id === "alta") assert.deepEqual(custom, JSON.parse(JSON.stringify(onboardingTools(actor))));
    if (id === "estudio") {
      assert.deepEqual(
        custom.filter((t) => t.name.startsWith("estudio__")),
        JSON.parse(JSON.stringify(studyTools(actor))),
      );
    }
    const prefix = "NOISIA_AGENT_" + id.toUpperCase();
    const cfg = managedSettings(id, {
      [prefix + "_ID"]: id,
      [prefix + "_VERSION"]: "4",
      NOISIA_AGENT_ENVIRONMENT_ID: "sandbox",
      NOISIA_AGENT_BUDGET_CENTS: "5",
    });
    const spec = sessionSpec(cfg);
    assert.deepEqual(spec.agent, { type: "agent", id, version: 4 });
    // Replay the entire planning catalog against every deployed allowlist.
    // Planned future tools are deliberately denied. No real tool is executed.
    const names = new Set(custom.map(t => t.name));
    const expected: string[] = [];
    const events = packets.flatMap(packet => packet.calls.map((tool, index) => {
      const name = tool.replace(".", "__");
      const ref = packet.id + "/" + index;
      if (names.has(name)) expected.push(ref);
      return { id: ref, type: "agent.custom_tool_use", name, input: {},
        evaluated_permission: names.has(name) ? "allow" : "deny" };
    }));
    const api = managedTransport({ beta: { sessions: {
      events: { async *list() { yield* events; }, async *stream() {} }
    } } } as unknown as Anthropic, spec);
    const delivered: string[] = [];
    for await (const event of api.events("simulation")) {
      assert.ok(event.kind === "tool" && !event.native && names.has(event.name));
      if (id === "cliente") assert.ok(["estudio__leer","datos__consultar"].includes(event.name));
      if (id === "redactor") assert.ok(["estudio__leer","estudio__componer"].includes(event.name));
      delivered.push(event.id);
    }
    assert.ok(delivered.length > 0 && delivered.length < events.length);
    assert.deepEqual(delivered, expected);
  }
});
test("apply names only reviewed resources and defaults to a plan with a fake ant", () => {
  const dir = mkdtempSync(join(tmpdir(), "ant-simulation-"));
  try {
    writeFileSync(join(dir, "ant"), '#!/bin/sh\nprintf "%s\\n" "$@"\n', { mode: 0o700 });
    const run = (...args: string[]) =>
      execFileSync("../../scripts/claude-platform/apply.sh", args, {
        env: { NODE_ENV:"test", PATH: dir + ":/bin:/usr/bin" },
        encoding: "utf8",
        stdio: "pipe",
      })
        .trim()
        .split("\n");
    const plan = run();
    assert.equal(plan[0], "apply");
    assert.equal(plan[1], "--dry-run");
    const resources = JSON.parse(readFileSync(join(root, "claude-lock.json"), "utf8")).resources;
    const paths = plan.slice(2);
    assert.equal(new Set(paths).size, 12);
    assert.deepEqual(paths.map(path => resources["./" + path]?.kind), [
      "environment", ...Array(5).fill("skill"), ...Array(6).fill("agent"),
    ]);
    assert.deepEqual(paths.slice(-6).sort(), profiles.map(id => `agents/${id}.md`).sort());
    assert.equal(paths[0], "environments/sandbox.yaml");
    assert.deepEqual(run("--yes"), ["apply", "--yes", ...plan.slice(2)]);
    assert.throws(() => run("--yes", "--prune"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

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
type Tool = { input_schema?:{required?:string[]}; name: string; type: string; configs: { name: string; enabled: boolean }[] };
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
  process.env.NOISIA_STUDY_AGENT_ENABLED="true";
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
    assert.equal(definition.model, id === "redactor" || id === "estudio" ? "claude-opus-5-5" : "claude-sonnet-5-5");
    assert.deepEqual(definition.mcp_servers, []);
    for (const path of definition.skills) assert.ok(existsSync(join(root, "agents", path, "SKILL.md")));
    assert.equal(definition.multiagent, undefined);
    const native = definition.tools.find((t) => t.type === "agent_toolset_20260401");
    if (id === "cliente") {
      assert.deepEqual(definition.tools.find(t=>t.name==="brief__proponer_cambio")?.input_schema?.required,["campo","valor","motivo"]);
      assert.equal(native, undefined);
      assert.deepEqual(definition.skills, []);
      assert.deepEqual(
        definition.tools.map((t) => t.name),
        ["estudio__leer", "datos__consultar", "brief__leer", "brief__proponer_cambio"],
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
      assert.deepEqual(custom.find(t => t.name === "datos__consultar"), JSON.parse(JSON.stringify(consultationTool(id==="analista"))));
    }
    if (id === "brief") assert.deepEqual(custom,JSON.parse(JSON.stringify((await import("../engagements/brief-tools")).briefTools())));
    if (id === "alta") assert.deepEqual(custom, JSON.parse(JSON.stringify(onboardingTools(actor))));
    if (id === "estudio") {
      assert.deepEqual(
        custom.filter(t=>!["memoria__anotar","archivo__incorporar"].includes(t.name)),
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
    const sourceCalls=["catalogo","probar","proponer_plan","lanzar","estado","ajustar","vocabulario"]
      .map(tool=>"fuentes__"+tool);
    if(id==="fuentes")assert.deepEqual([...names],sourceCalls);
    const expected: string[] = [];
    const events = packets.flatMap(packet => packet.calls.map((tool, index) => {
      const name = tool.replace(".", "__");
      const ref = packet.id + "/" + index;
      if (names.has(name)) expected.push(ref);
      return { id: ref, type: "agent.custom_tool_use", name, input: {},
        evaluated_permission: names.has(name) ? "allow" : "deny" };
    }));
    // The 144 general scenarios predate source discovery. Exercise the seven
    // new calls against every profile, including the recipient denials.
    for(const name of sourceCalls){
      const ref="sources/"+name;
      if(id==="fuentes")expected.push(ref);
      events.push({id:ref,type:"agent.custom_tool_use",name,input:{},evaluated_permission:names.has(name)?"allow":"deny"});
    }
    const api = managedTransport({ beta: { sessions: {
      events: { async *list() { yield* events; }, async *stream() {} }
    } } } as unknown as Anthropic, spec);
    const delivered: string[] = [];
    for await (const event of api.events("simulation")) {
      assert.ok(event.kind === "tool" && !event.native && names.has(event.name));
      if (id === "cliente") assert.ok(["estudio__leer","datos__consultar","brief__leer"].includes(event.name));
      if (id === "redactor") assert.ok(["estudio__leer","estudio__componer"].includes(event.name));
      delivered.push(event.id);
    }
    assert.ok(delivered.length > 0 && delivered.length < events.length);
    assert.deepEqual(delivered, expected);
  }
});
test("the onboarding profile proposes what a person wrote without asking for a web source", () => {
  const file = readFileSync(join(root, "agents", "alta.md"), "utf8");
  const prose = file.split("---\n").slice(2).join("---\n");
  // Two kinds of evidence, each with its own rule. A person's own words never wait for a source.
  assert.match(prose, /Si viene de la investigación web, guarda primero cada fuente con web__guardar_fuente/u);
  assert.match(prose, /Si la persona lo escribió en la conversación, no hay fuente que guardar: proponlo directamente\./u);
  assert.match(prose, /la falta de una fuente web nunca es motivo para dejar la ficha sin proponer/u);
  assert.match(prose, /Enlaza con una fuente devuelta cada propuesta que venga de la web\./u);
  // The wording that made the agent hold the card back: a quote the tool has no place for, and a source for everything.
  assert.doesNotMatch(prose, /citando un tramo literal|Enlaza cada propuesta con una fuente devuelta/u);
  // The reason, not only the rule: the card creates the brand, and an empty field is typed again by hand.
  assert.match(prose, /Pasar a la ficha lo que la persona ya dijo es justo el trabajo, no una repetición/u);
  assert.match(prose, /Hazlo por iniciativa propia, sin esperar a que te lo pida/u);
  // A closing the guard would drop never reaches the person, so the profile asks for a short one without links.
  assert.match(prose, /Mantén ese cierre en menos de 3,000 caracteres/u);
  assert.match(prose, /No pongas enlaces ni direcciones web en el mensaje/u);
  // The skill the profile loads says the same: a rule there that asked for a source on every proposal won over the profile.
  const skill = readFileSync(join(root, "skills", "noisia-brief", "SKILL.md"), "utf8");
  assert.match(skill, /Lo que la persona escribió en la conversación y las notas de una llamada son evidencia válida por sí mismas, también para la ficha de la marca/u);
  assert.doesNotMatch(skill, /Vincula cada propuesta con una fuente ya resuelta/u);
  const changes = (profile("alta").tools.find((t) => t.name === "marca__proponer_valores") as unknown as {
    input_schema: { properties: { cambios: { description: string } } } }).input_schema.properties.cambios.description;
  assert.match(changes, /Un valor que la persona escribió en la conversación no necesita fuente ni cita/u);
  assert.doesNotMatch(changes, /después de guardar las fuentes/u);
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
    assert.equal(new Set(paths).size, 13);
    // A newly authored agent is locked by the publisher, after apply.
    assert.ok(paths.includes("agents/brief.md"));
    if(resources["./agents/brief.md"])assert.equal(resources["./agents/brief.md"].kind,"agent");
    assert.deepEqual(paths.filter(path=>path!=="agents/brief.md").map(path => resources["./" + path]?.kind), [
      "environment", ...Array(5).fill("skill"), ...Array(6).fill("agent"),
    ]);
    assert.deepEqual(paths.slice(-7).sort(), profiles.map(id => `agents/${id}.md`).sort());
    assert.equal(paths[0], "environments/sandbox.yaml");
    assert.deepEqual(run("--yes"), ["apply", "--yes", ...plan.slice(2)]);
    assert.throws(() => run("--yes", "--prune"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a legacy study keeps its own profile version and editing tools without exposing them in new editions",async()=>{
  const {studySettings}=await import("./managed-transport");
  const actor={id:"synthetic",userType:"noisia_internal",status:"active",primaryRole:"noisia_admin",organizationId:null};
  const env={NOISIA_AGENT_ESTUDIO_ID:"synthetic",NOISIA_AGENT_ESTUDIO_VERSION:"4",NOISIA_AGENT_ENVIRONMENT_ID:"isolated",NOISIA_AGENT_BUDGET_CENTS:"5"};
  Object.assign(process.env,{NOISIA_AGENT_ENABLED:"true",NOISIA_AGENT_TOOLS_ENABLED:"true",NOISIA_AGENT_STUDIES_ENABLED:"true",NOISIA_STUDY_AGENT_ENABLED:"true"});
  const old=studyTools(actor,true).map(t=>t.name),next=studyTools(actor).map(t=>t.name);
  for(const name of ["componer","verificar","renderizar","versionar"]){
    assert.ok(old.includes("estudio__"+name));assert.ok(!next.includes("estudio__"+name));
  }
  for (const name of ["pagina__guardar","historias__lista","historias__guardar","exploracion__agregar","hallazgos__guardar"]) {
    assert.ok(!old.includes(name) && next.includes(name));
    for (const who of [{...actor,userType:"client",primaryRole:"client_admin"}, {...actor,status:"inactive"}])
      assert.ok(!studyTools(who).some(t=>t.name===name));
  }
  assert.equal(studySettings(false,env).version,4);
  const pinned={...env,NOISIA_AGENT_ESTUDIO_LEGACY_VERSION:"3",NOISIA_STUDY_AGENT_ENABLED:"true"};
  assert.equal(studySettings(true,pinned).version,3);
  assert.equal(studySettings(false,pinned).version,4);
  assert.equal(studySettings(false,{...pinned,NOISIA_STUDY_AGENT_ENABLED:"false"}).version,3);
  assert.throws(()=>studySettings(true,env),/legacy_profile_missing/);
});

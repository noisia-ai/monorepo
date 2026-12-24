// From apps/studio, with an empty environment. No network, provider or model tokenizer.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import test from "node:test";

const local = createRequire(resolve("package.json"));
const { fixture } = local("./src/lib/study-agent/eval.ts");
const stages = local("./src/lib/study-agent/units.ts");
const { ledger } = local("@noisia/db/study-book/composition-units");
const { managedTurn } = local("./src/lib/agent-tools/managed-turn.ts");
const { managedTransport, sessionSpec } = local("./src/lib/agent-tools/managed-transport.ts");
const { digest } = local("./src/lib/agent-tools/contract.ts");

// Fixed synthetic workload, calibrated to the reported peaks, not a prediction.
// [model requests, thousands of additional work tokens]. Interpolate missing stages.
// Both policies receive exactly the same work, including visual review.
const work = {
  plan: [8, 62],
  hallazgos: [12, 44],
  apertura: [18, 61],
  "capitulo-c1": [6, 26],
  "capitulo-c2": [6, 20],
  "capitulo-c3": [4, 24],
  "capitulo-c4": [6, 6],
  "capitulo-c5": [6, 6],
  "capitulo-c6": [6, 6],
  "capitulo-c7": [8, 7],
  cierre: [8, 16],
  revision: [13, 23],
  lista: [3, 4],
  historias: [9, 39],
  listo: [2, 3],
};
const settings = { profile: "estudio", version: 7, environment: "offline", agent: "demo", cents: 100 };
const root = digest(["synthetic", "study"]);
function document() {
  const d = fixture();
  d.plan.chapters = Array.from({ length: 7 }, (_, i) => ({
    ...d.plan.chapters[i % d.plan.chapters.length],
    id: "c" + (i + 1),
  }));
  d.findings.claims = d.plan.chapters.map(({ id }, i) => ({
    ...d.findings.claims[i % d.findings.claims.length],
    id: "h" + (i + 1),
    chapter: id,
  }));
  d.page.slides = Array.from({ length: 28 }, (_, i) => ({
    ...d.page.slides[i % 12],
    id: "s" + String(i + 1).padStart(2, "0"),
    chapter: i >= 4 && i < 25 ? "c" + (1 + Math.floor((i - 4) / 3)) : undefined,
  }));
  return local("./src/lib/study-spec/layers.ts").studyDocumentSchema.parse(d);
}

// Drive the real locked claim against synthetic rows and capture the INSERT binds.
function connection(rows, head) {
  const db = {
    release() {},
    async query(sql, args) {
      const result = (...rows) => ({ rows, rowCount: rows.length });
      if (sql.includes("workspace.status workspace_status"))
        return result({
          workspace_status: "active",
          brand_status: "active",
          actor_status: "active",
          organization_status: "active",
          brand_same_organization: true,
          user_type: "noisia_internal",
          primary_role: "noisia_admin",
        });
      if (sql.includes("FROM public.signal_studio_maps s")) return result({interests:[]});
      if (sql.includes("FROM study_agent_units WHERE study_id")) return result(...structuredClone(rows));
      if (sql.includes("SELECT id,revision,document")) return head ? result(head) : result();
      if (sql.includes("FROM study_agent_sessions")) return result();
      if (sql.includes("INSERT INTO study_agent_units")) {
        const [
          ,
          ,
          actor_id,
          name,
          attempt,
          key,
          status,
          revision,
          ,
          reserved,
          allowance,
          thread,
          instruction,
          pause_key,
          language,
          profile_version,
          sandbox_mode,
        ] = args;
        return result({
          actor_id,
          name,
          attempt,
          key,
          status,
          revision,
          reserved,
          allowance,
          thread,
          instruction,
          pause_key,
          language,
          profile_version,
          sandbox_mode,
        });
      }
      return result({ language: "es-MX", enabled: true, currentMap:"current", map:"current" });
    },
  };
  return db;
}
function book(rows, head) {
  return ledger(
    { connect: async () => connection(rows,head) },
    { study: "study", workspace: "ws", organization: "org", brand: "brand", actor: "actor", team: true },
  );
}

async function profile(bounded, cold = true) {
  const rows = [],
    journals = new Map(),
    sessions = new Map(),
    output = [];
  const draft = document(),
    slides = draft.page.slides;
  draft.page.slides = [];
  const findings = draft.findings,
    list = draft.story_list,
    stories = draft.stories;
  delete draft.findings;
  delete draft.story_list;
  delete draft.stories;
  let head,
    current,
    count = 0,
    time = 0;
  const sdk = {
    beta: {
      environments: {
        retrieve: async () => ({
          config: {
            type: "cloud",
            networking: {
              type: "limited",
              allowed_hosts: [],
              allow_mcp_servers: false,
              allow_package_managers: false,
            },
          },
        }),
      },
      sessions: {
        async create(spec) {
          assert.deepEqual(spec, sessionSpec(settings));
          const id = "session-" + sessions.size;
          sessions.set(id, { tokens: 25000, cache: 0, events: [], amount: 0, budget: spec.budget });
          return { id };
        },
        async retrieve(id) {
          const s = sessions.get(id);
          return { budget: s.budget, status: "idle", usage: { list_cost: { amount: String(s.amount) } } };
        },
        async update(id, { budget }) {
          sessions.get(id).budget = budget;
          return { budget };
        },
        events: {
          async send(id, { events: [event] }) {
            const s = sessions.get(id),
              name = current.name;
            const first = { ...event, id: "user" + ++count };
            s.events.push(first);
            assert.equal(event.type, "user.message");
            const [requests, thousands] = work[name];
            // 3 UTF-8 bytes/token for the serialized instruction including the handoff.
            s.tokens += Math.ceil(Buffer.byteLength(event.content[0].text) / 3);
            const result = {
              name,
              session: id,
              requests,
              read: 0,
              write: 0,
              peak: 0,
              cold: 0,
              coldAfterGap: 0,
            };
            if (name === "revision")
              s.events.push({ id: "compact" + ++count, type: "agent.thread_context_compacted" });
            for (let i = 0; i < requests; i++) {
              // Stress: one missed prefix on c3–c7, two on closing and review.
              if (
                cold &&
                ((i === 0 && /^capitulo-c[3-7]$/.test(name)) ||
                  (["cierre", "revision"].includes(name) && (i === 0 || i === Math.floor(requests / 2))))
              )
                s.cache = 0;
              s.tokens +=
                Math.floor(((i + 1) * thousands * 1000) / requests) -
                Math.floor((i * thousands * 1000) / requests);
              if (!s.cache) {
                result.cold++;
                if (s.tokens > 25000 && s.events.some((e) => e.type === "span.model_request_end")) {
                  time += 310000;
                  result.coldAfterGap++;
                }
              }
              const model_usage = {
                cache_read_input_tokens: s.cache,
                cache_creation_input_tokens: s.tokens - s.cache,
                input_tokens: 0,
                output_tokens: 1,
              };
              result.read += model_usage.cache_read_input_tokens;
              result.write += model_usage.cache_creation_input_tokens;
              result.peak = Math.max(result.peak, s.tokens);
              const span = {
                id: "span" + ++count,
                type: "span.model_request_end",
                model_usage,
                processed_at: new Date((time += 1000)).toISOString(),
              };
              s.events.push(span, span);
              s.cache = s.tokens;
            }
            // Represent the calibrated exchange as text so the real turn
            // meter, rather than a prefilled ledger row, decides group size.
            s.events.push({
              id: "exchange" + ++count,
              type: "agent.message",
              content: [{ type: "text", text: "x".repeat(thousands * 3000) }],
            });
            output.push(result);
            s.amount++;
            s.events.push({
              id: "end" + ++count,
              type: "session.status_idle",
              stop_reason: { type: "end_turn" },
            });
            return { data: [first] };
          },
          async *list(id) {
            yield* sessions.get(id).events;
          },
          async stream(id) {
            return sessions.get(id).events;
          }, // deliberate overlap
        },
      },
    },
  };
  for (const name of Object.keys(work)) {
    current = await book(rows, head).claim({
      request: rows.length ? "next" : "start",
      expected: rows.at(-1)?.key,
      thread: root,
      language: "es-MX",
      version: 7,
      mode: "tools",
      limits: { turn: 1000000, cap: 50000000 },
      next(history, d, revision) {
        const step = stages.nextStage(history, d);
        assert.equal(step.name, name);
        if (bounded)
          return stages.planUnit(history, d, revision, {
            language: "es-MX",
            rules: [],
            mount: false,
            restart: false,
          });
        return {
          ...step,
          instruction: JSON.stringify({
            unit: name,
            task: step.prompt,
            language: "es-MX",
            read: "pagina.leer",
            estudio: "actual",
            rules: [],
          }),
        };
      },
    });
    assert.equal(current.status, "running");
    const { thread, key, instruction } = current;
    const text =
      name === "revision"
        ? JSON.stringify({ unit: JSON.parse(instruction), independent_review: [] })
        : instruction;
    const storage = {
      read: async () => structuredClone(journals.get(thread) ?? { revision: "0" }),
      async save(revision, data) {
        assert.equal(revision, journals.get(thread)?.revision ?? "0");
        const next = String(Number(revision) + 1);
        journals.set(thread, { revision: next, data: structuredClone(data) });
        return next;
      },
      async orphan() {
        assert.fail();
      },
    };
    const turn = () =>
      managedTurn({
        profile: thread,
        key,
        text,
        personMessage: instruction,
        discardProse: true,
        limitCents: 100,
        unit: { cents: 100 },
        storage,
        api: managedTransport(sdk, sessionSpec(settings)),
        async authorize() {},
        async execute() {
          assert.fail();
        },
      });
    await turn();
    await turn(); // replay must not create a new session, turn, or receipt
    const journal = journals.get(thread).data;
    const usage = stages.readUsage(journal, key);
    assert.equal(usage.actual, 10000);
    assert.equal(usage.bytes, Buffer.byteLength(text) + work[name][1] * 3000);
    current.profile = journal.attempts[digest(key)].contextProfile;
    if (name === "hallazgos") draft.findings = findings;
    if (name === "lista") draft.story_list = list;
    if (name === "historias") draft.stories = stories;
    if (name === "apertura") draft.page.slides.push(...slides.slice(0, 4));
    if (name.startsWith("capitulo-"))
      draft.page.slides.push(...slides.filter((s) => s.chapter === name.slice(9)));
    if (name === "cierre") draft.page.slides.push(...slides.slice(-3));
    head = { document: draft, revision: rows.length + 1 };
    rows.push({ ...current, status: "done", actual: usage.actual, context_bytes: usage.bytes });
  }
  assert.equal(draft.page.slides.length, 28);
  assert.equal(output.length, rows.length);
  return { rows, output };
}
const total = (profile, field) => profile.output.reduce((n, r) => n + r[field], 0);
test("study context · compare the same seven chapters and 28 slides with cold and warm prefixes", async () => {
  const before = await profile(false),
    after = await profile(true);
  const warmBefore = await profile(false, false),
    warmAfter = await profile(true, false);
  console.log(
    "STUDY_CONTEXT",
    JSON.stringify({
      before: before.output,
      after: after.output,
      warmWrites: [total(warmBefore, "write"), total(warmAfter, "write")],
    }),
  );
  assert.ok(total(warmAfter, "write") > total(warmBefore, "write"));
  assert.ok(total(warmAfter, "write") < total(warmBefore, "write") * 2);
  assert.equal(new Set(before.rows.map((u) => u.thread)).size, 1);
  assert.ok(before.output.at(-1).peak > 369000);
  assert.ok(Math.max(...after.output.map((s) => s.peak)) < 150000);
  assert.ok(total(after, "write") < total(before, "write") / 2);
  assert.ok(total(after, "read") < total(before, "read") / 2);
});
test("study context · the next session knows decisions but never receives the slide bodies", async () => {
  const { rows } = await profile(true);
  const index = rows.findIndex((u) => u.name === "revision");
  const next = rows.slice(index).find((u, i) => u.thread !== rows[index + i - 1].thread);
  assert.ok(next);
  const { handoff } = JSON.parse(next.instruction);
  assert.equal(handoff.slides.length, 28);
  assert.equal(handoff.chapters.length, 7);
  assert.equal(handoff.claims.length, 7);
  assert.deepEqual(handoff.three, document().findings.three);
  assert.equal(handoff.revision, rows.indexOf(next));
  assert.ok(handoff.slides.every((s) => !s.blocks && !s.notes));
});
test("study context · the journal records actual per-turn spans only once", async () => {
  const { rows, output } = await profile(true);
  for (const [i, u] of rows.entries()) {
    const { requests, read, write, peak, cold, coldAfterGap } = output[i];
    assert.deepEqual(u.profile, {
      requests,
      read,
      write,
      peak,
      compactions: u.name === "revision" ? 1 : 0,
      cold,
      coldAfterGap,
    });
  }
});

const opts = { language: "es-MX", rules: [], mount: false, restart: false };
const previous = (name, changes = {}) => ({
  language: "es-MX",
  actor_id: "actor",
  allowance: "500000",
  key: "unit-" + name,
  name,
  thread: root,
  status: "done",
  actual: "10000",
  reserved: "20000",
  context_bytes: 50,
  ...changes,
});

test("a new group paused before funding still receives its handoff on Continue", () => {
  const rows = [
    previous("plan"),
    previous("hallazgos"),
    previous("apertura", { status: "paused", thread: "new", reserved: "0", actual: null }),
  ];
  const step = stages.planUnit(rows, document(), 6, opts);
  assert.ok(!step.rotate);
  assert.equal(JSON.parse(step.instruction).handoff.revision, 6);
});

test("a human approval is remembered even when the frozen proposal says proposed", () => {
  const d = document();
  d.plan.status = "propuesto";
  const rows = [previous("plan", { context_bytes: 200000 })];
  const data = JSON.parse(stages.planUnit(rows, d, 4, opts).instruction).handoff;
  assert.equal(data.plan, "aprobado");
  assert.equal(data.questions[0].id, d.plan.questions[0].id);
});

test("bounded handoff omits full tool data, favors the current chapter and keeps slide ids", () => {
  const d = document();
  d.findings.claims.unshift(
    ...Array.from({ length: 200 }, (_, i) => ({
      ...d.findings.claims[i % d.findings.claims.length],
      id: "h" + (i + 100),
      text: "🟩".repeat(400),
    })),
  );
  d.page.slides[0].notes = "never-copy";
  const rows = ["plan", "hallazgos", "apertura", "capitulo-c1", "capitulo-c2"].map((name) => previous(name));
  const { handoff } = JSON.parse(stages.planUnit(rows, d, 10, opts).instruction);
  assert.ok(handoff.partial);
  assert.equal(handoff.claims[0].chapter, "c3");
  assert.equal(handoff.slides.length, 28);
  assert.ok(Buffer.byteLength(JSON.stringify(handoff)) < 20 * 1024);
  assert.ok(!JSON.stringify(handoff).includes("never-copy"));
});

test("transitions keep the existing session during an unresolved cost or a budget pause", () => {
  for (const last of [
    previous("apertura", { actual: null }),
    previous("apertura", { status: "paused", pause_key: "hold" }),
  ]) {
    const rows = [previous("plan"), previous("hallazgos"), last];
    assert.equal(stages.planUnit(rows, document(), 8, opts).rotate, false);
  }
});

test("new group drops only the previous history margin and keeps all monetary holds", () => {
  const { allocation } = local("@noisia/db/study-book/composition-units");
  const rows = [previous("plan", { actual: null, reserved: 40000, allowance: 100000, context_bytes: 50000 })];
  assert.equal(allocation(rows, { cap: 100000, turn: 20000 }, false, root).amount, 60000);
  assert.equal(allocation(rows, { cap: 100000, turn: 20000 }, false, "new").amount, 20000);
  assert.equal(allocation(rows, { cap: 100000, turn: 90000 }, false, "new").amount, 60000);
});

test("a new session can reread exactly one indexed slide from the authorized revision", async () => {
  const { compose } = local("./src/lib/study-agent/compose.ts");
  const d = document();
  const { handoff } = JSON.parse(
    stages.planUnit([previous("plan"), previous("hallazgos")], d, 12, opts).instruction,
  );
  const lamina = handoff.slides.at(-1).id;
  const result = await compose(
    {
      store: {
        read: async (revision) => {
          assert.equal(revision, 12);
          return { revision, document: d };
        },
      },
    },
    "pagina.leer",
    { revision: handoff.revision, laminas: [lamina] },
    "read",
  );
  assert.deepEqual(result.data.document.page.slides, [d.page.slides.at(-1)]);
  assert.deepEqual(result.data.document.findings, d.findings);
});

test("sessions retain approved rules, honor the sandbox switch and isolate study identities", async () => {
  const rows = [previous("plan"), previous("hallazgos")];
  const rules = [
    { status: "aprobada", check: { kind: "prompt" }, text: "Keep headings short." },
    { status: "pendiente", check: { kind: "prompt" }, text: "private" },
  ];
  const run = (thread, mount) =>
    book(rows, { document: document(), revision: 9 }).claim({
      request: "next",
      expected: rows.at(-1).key,
      thread,
      language: "es-MX",
      version: 7,
      mode: mount ? "mount" : "tools",
      limits: { turn: 100000, cap: 500000 },
      next: (history, d, rev) => stages.planUnit(history, d, rev, { ...opts, rules, mount }),
    });
  const one = await run(root, false);
  const two = await run(digest("other"), true);
  assert.notEqual(one.thread, two.thread);
  assert.deepEqual(JSON.parse(one.instruction).rules, ["Keep headings short."]);
  assert.ok(!JSON.parse(one.instruction).tables);
  assert.ok(JSON.parse(two.instruction).tables);
});

test("a new session retains planned photo keys and the approved story sources, not the prompts", () => {
  const d = document();
  d.plan.image_style = {
    count: 1,
    scenes: [{ key: "cover-1", shape: "cover", brief: "private-photo-prompt" }],
  };
  const rows = [
    "plan",
    "hallazgos",
    "apertura",
    ...d.plan.chapters.map((c) => "capitulo-" + c.id),
    "cierre",
    "revision",
    "lista",
  ].map((name) => previous(name));
  const { handoff } = JSON.parse(stages.planUnit(rows, d, 13, opts).instruction);
  assert.deepEqual(handoff.photos, [{ key: "cover-1", shape: "cover" }]);
  assert.ok(!JSON.stringify(handoff).includes("private-photo-prompt"));
  assert.equal(handoff.storyList, "aprobada");
  assert.deepEqual(
    handoff.stories[0].slides,
    d.story_list.items[0].scenes.map((s) => s.from_slide),
  );
});

test("server resumes an incomplete second chapter at revision 15 without a page or a larger allowance", async t => {
  for (const flag of ["NOISIA_AGENT_ENABLED", "NOISIA_STUDY_AGENT_ENABLED", "NOISIA_AGENT_STUDIES_ENABLED"]) {
    const before = process.env[flag];
    process.env[flag] = "true";
    t.after(() => { if (before === undefined) delete process.env[flag]; else process.env[flag] = before; });
  }
  const doc = document();
  doc.page.slides = doc.page.slides.filter(s => !s.chapter || s.chapter === "c1");
  const rows = ["plan","hallazgos","apertura","capitulo-c1","capitulo-c2"].map((name,i) => ({
    key: name+"-1", name, status:"done", attempt:1, actor_id:"actor", lease:"original",
    language:"es-MX", thread:i < 3 ? name : "chapters", revision:15,
    reserved:"100000", actual:"10000", allowance:"500000", pending:i===4 ? ["unidad_incompleta"] : [],
  }));
  const head = { id:"edition", revision:15, document:doc };
  const last = rows.at(-1);
  const candidate = {team:true,study:"study",workspace:"ws",organization:"org",brand:"brand",key:last.key,lease:last.lease,
    actor:"actor",primaryRole:"analyst",userType:"noisia_internal",organizationId:null,status:"active",language:"es-MX"};
  const { sweepStudyUnits } = local("./src/lib/study-agent/recovery.ts");
  const claims = [];
  const pool = {query: async () => ({rows:[candidate]}), connect:async()=>connection(rows,head)};
  const run = async (db,ctx,action) => {
    assert.equal(ctx.actor.id,"actor");
    assert.equal(ctx.scope.workspaceId,"ws");
    assert.equal(action.request,"wake");
    const claim = await book(rows,head).claim({...action,thread:root,language:"es-MX",
      limits:{cap:500000,turn:100000},next:(history,d,r)=>stages.planUnit(history,d,r,{
        language:"es-MX",rules:[],mount:false,restart:false,
      })});
    assert.ok(claim);
    claims.push(claim);
  };
  await sweepStudyUnits(pool, run);
  assert.equal(claims.length,1);
  const [retry] = claims;
  assert.equal(retry.name,"capitulo-c2");
  assert.equal(retry.attempt,2);
  assert.equal(retry.allowance,500000);
  assert.equal(retry.revision,15);
  assert.deepEqual(JSON.parse(retry.instruction).pendientes,["unidad_incompleta"]);
  assert.notEqual(retry.thread, last.thread);
  rows.push({...retry,lease:"new"});
  await sweepStudyUnits(pool, run);
  assert.equal(claims.length,1);
});

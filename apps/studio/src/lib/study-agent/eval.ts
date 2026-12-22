import assert from "node:assert/strict";
import type { Revision } from "@noisia/db/study-book/composition-revisions";
import { syntheticDocument, syntheticRefs, syntheticResolvedPage } from "../study-spec/fixtures";
import { studyDocumentSchema, type StudyDocument } from "../study-spec/layers";
import { assertClientSafe } from "../study-spec/privacy";
import { compose, type Runtime, type Draft } from "./compose";
import { blocked, inspect } from "./gates";
import { nextStage, complete, permits } from "./units";
import { reviewBatches, blocking, reviewerOn } from "./reviewer";
import { freeze } from "./publish";

export function fixture() {
  const d = structuredClone(syntheticDocument);
  for (const ch of d.plan.chapters) for (const proof of ch.proof) proof.params.estudio = "actual";
  // P0 intentionally omits the insight in two chapters. Keep the original as the negative control.
  for (const index of [1, 3]) {
    const story = d.stories!.stories[index]!;
    if (story.scenes.length === 5) story.scenes.splice(2, 1);
    story.scenes.unshift({ type: "hook", from_slide: story.scenes[0]!.from_slide, text: story.title });
    d.story_list!.items[index]!.scenes = story.scenes.map(({ type, from_slide }) => ({ type, from_slide }));
  }
  return d;
}
export const example = { refs: syntheticRefs, theme: syntheticResolvedPage.theme, rules: [] };
export function acceptance(d: StudyDocument) {
  const has = (type: string) => d.page.slides.some((s) => s.blocks.some((b) => b.component === type));
  return {
    plan: d.plan.chapters.every((c) => c.proof.length > 0 && c.sources.length > 0),
    chapters: d.plan.chapters.every((c) => d.page.slides.some((s) => s.chapter === c.id)),
    claims: d.findings.claims.every((c) => c.refs.length > 0),
    three: Object.values(d.findings.three).every(Boolean),
    cover: has("cover"),
    index: has("contents"),
    method: has("method"),
    closing: has("closing"),
    slides: d.page.slides.length,
    stories: d.stories?.stories.length ?? 0,
    stale: d.stale?.length ?? 0,
  };
}
import {designFixture} from "./design-fixture";
import {designMetrics} from "./design";
export async function simulated() {
  const previous = process.env.NOISIA_STUDY_AGENT_ENABLED;
  process.env.NOISIA_STUDY_AGENT_ENABLED = "true";
  try {
    const {doc:d,src:example} = designFixture(fixture()),
      rows: Revision[] = [],
      keys = new Map<string, Revision>();
    const runtime: Runtime = {
      edition: d.edition,
      sources: async () => example,
      store: {
        async replay(key) {
          const row = keys.get(key);
          return row && { ...row, request_digest: key };
        },
        async read(n) {
          return rows[(n ?? rows.length) - 1];
        },
        async save(v) {
          assert.equal(v.base, rows.length);
          const saved = { id: v.key, revision: rows.length + 1, document: v.document };
          keys.set(v.key, saved);
          rows.push(saved);
          return saved;
        },
      },
    };
    const done: { name: string; status: "done" }[] = [];
    const rejected: string[] = [];
    let batches = 0;
    const run = async (name: string, input: unknown, expected?: string) => {
      const key = String(rows.length) + name + (expected ?? "");
      const result = await compose(runtime, name, input, key);
      if (expected) {
        assert.ok(result.error && JSON.stringify(result.data).includes(expected), "missing rejection " + expected);
        rejected.push(expected);
      } else assert.ok(!result.error, "failed " + name + " " + JSON.stringify(result.data).slice(0, 200));
    };
    for (let i = 0; i < 100; i++) {
      const step = nextStage(done, rows.at(-1)?.document as Draft | undefined);
      if (!step) break;
      const revision = rows.length;
      const change = async (name: string, args: object, expected?: string) => {
        assert.ok(permits(name, step.name));
        await run(name, { ...args, ...(step.name === "plan" ? {} : { base_revision: rows.length }) }, expected);
      };
      switch (step.name) {
        case "plan": {
          const { questions, chapters, empty, image_style, literals, logos } = d.plan;
          await change("plan.proponer", { questions, chapters, empty, image_style, literals, logos });
          break;
        }
        case "hallazgos":
          await change("hallazgos.guardar", d.findings);
          break;
        case "revision": {
          const doc = studyDocumentSchema.parse(rows.at(-1)!.document);
          const { page, findings } = inspect(doc, example);
          assert.ok(page && !blocked(findings));
          const issues = await reviewBatches(
            page,
            rows.length,
            {
              async reserve(ticket) {
                return { ticket };
              },
              async settle() {
                batches++;
              },
              async dismiss() {},
              async open() {
                return [];
              },
            },
            1000000,
            async () => ({ text: "[]", input: 150, output: 10 }),
            async (_, ids) => ({ data: { ids, findings: [] }, images: ids.map(() => "synthetic") }),
          );
          assert.ok(!blocking(issues));
          break;
        }
        case "lista": {
          assert.ok(inspect(syntheticDocument, example, true).findings.some((f) => f.id === "capitulo_completo"));
          rejected.push("capitulo_completo");
          await change("historias.lista", { items: d.story_list!.items });
          break;
        }
        case "historias":
          await change("historias.guardar", { cambios: d.stories });
          break;
        case "listo":
          break;
        default: {
          const subset = d.page.slides.filter((s) =>
            step.name === "apertura"
              ? !s.chapter && !["s11","s12","s22"].includes(s.id)
              : step.name === "cierre"
                ? ["s11", "s12","s22"].includes(s.id)
                : s.chapter === step.name.slice(9),
          );
          const cambios = subset.map((valor) => ({ op: "agregar", lamina: valor.id, valor }));
          if (step.name === "apertura") {
            for (const [title, reason] of [
              ["Sube 77", "cifra_tecleada"],
              ["La entrega: cae", "dos_puntos_titulo"],
            ] as const)
              await change(
                "pagina.guardar",
                { cambios: [{ ...cambios[0], valor: { ...subset[0], title } }] },
                reason,
              );
          }
          await change("pagina.guardar", { cambios });
        }
      }
      assert.ok(complete({ name: step.name, revision }, rows.length, rows.at(-1)?.document as Draft, example.refs), step.name);
      done.push({ name: step.name, status: "done" });
    }
    const final = studyDocumentSchema.parse(rows.at(-1)!.document);
    assert.equal(done.at(-1)?.name, "listo");
    const findings = inspect(final, example, true).findings;
    assert.ok(!blocked(findings), JSON.stringify(findings));
    const client = freeze(final, example, (_, stories) => stories);
    assertClientSafe(client);
    assert.throws(() => assertClientSafe({ ...client, page: { ...client.page, cost_micro_usd: 1 } }));
    assert.equal(client.page.slides.length, d.page.slides.length);
    return {
      mode: "simulated",
      ...designMetrics(final.page.slides),questions:final.plan.questions.length,chapters:final.plan.chapters.length,competitors:example.competitors!.length,
      stages: new Set(done.map((r) => r.name.split("-")[0])).size,
      turns: done.length,
      revisions: rows.length,
      rejected,
      reviewBatches: batches,
      slides: client.page.slides.length,
      stories: client.stories.stories.length,
      blockers: 0,
      paidCalls: 0,
    };
  } finally {
    if (previous === undefined) delete process.env.NOISIA_STUDY_AGENT_ENABLED;
    else process.env.NOISIA_STUDY_AGENT_ENABLED = previous;
  }
}

export function isEvalTarget(env: Record<string, string | undefined>) {
  try {
    const host = env.NOISIA_STUDY_EVAL_UAT_HOST?.trim().toLowerCase();
    const db = new URL(env.DATABASE_URL ?? "");
    return (
      env.RAILWAY_ENVIRONMENT === "uat" &&
      !!host &&
      /^[a-z0-9.-]+$/.test(host) &&
      ["postgresql:", "postgres:"].includes(db.protocol) &&
      db.hostname.toLowerCase() === host &&
      [...db.searchParams.keys()].every((k) => ["sslmode", "application_name", "connect_timeout"].includes(k))
    );
  } catch {
    return false;
  }
}

export async function real(root: string, study: string, cap: number) {
  const { composerEnabled } = await import("./catalog");
  const actor = process.env.NOISIA_STUDY_EVAL_ACTOR_ID;
  const workspace = process.env.NOISIA_STUDY_EVAL_WORKSPACE_ID;
  if (!composerEnabled() || !actor || !workspace || !isEvalTarget(process.env) || !Number.isSafeInteger(cap) || cap < 100000)
    throw Error("study_disabled");
  // One ceiling for all three spend paths. Never increase a service ceiling.
  const allocate = (key: string, percent: number) => {
    const n = Number(process.env[key] ?? (key === "NOISIA_STUDY_IMAGE_CAP_MICRO_USD" ? cap : 0));
    if (!Number.isSafeInteger(n) || n <= 0) throw Error("budget_invalid");
    process.env[key] = String(Math.min(n, Math.floor((cap * percent) / 100)));
  };
  allocate("NOISIA_STUDY_AGENT_CAP_MICRO_USD", 70);
  if (reviewerOn()) allocate("NOISIA_STUDY_REVIEWER_CAP_MICRO_USD", 20);
  allocate("NOISIA_STUDY_IMAGE_CAP_MICRO_USD", 10);
  const { pool } = await import("../db");
  const { auditScope, report } = await import("@noisia/db/study-book/composition-eval");
  const { revisionStore } = await import("@noisia/db/study-book/composition-revisions");
  const { ledger } = await import("@noisia/db/study-book/composition-units");
  const { readStudy } = await import("@noisia/db/study-book/data-study");
  const { context, drive } = await import("./units");
  const { sources } = await import("./compose");
  const { mkdir, writeFile, mkdtemp } = await import("node:fs/promises");
  const { join } = await import("node:path");
  try {
    const { scope: s, role } = await auditScope(pool, study, actor,workspace);
    const ctx = context(
      pool,
      s,
      { id: actor, userType: "noisia_internal", status: "active", organizationId: null, primaryRole: role },
      "es-MX",
    );
    const base = join(root, ".data", "study-agent");
    await mkdir(base, { recursive: true, mode: 0o700 });
    const path = await mkdtemp(join(base, "run-"));
    const dump = (name: string, value: unknown) =>
      writeFile(join(path, name + ".json"), JSON.stringify(value, null, 2), { mode: 0o600, flag: "wx" });
    const before = await report(pool, s);
    const last = (await ledger(pool, s).state()).at(-1);
    if ((!last && before.microUsd.includingHolds !== 0) || (last && last.status !== "done"))
      throw Error("existing_run");
    if (!last) await drive(pool, ctx, { request: "start" });
    const summary = await report(pool, s);
    await dump("timing", summary);
    if (
      summary.units.at(-1)?.name !== "listo" ||
      summary.units.at(-1)?.status !== "done" ||
      summary.microUsd.includingHolds > cap
    )
      throw Error("incomplete");
    const document = studyDocumentSchema.parse((await revisionStore(pool, s).read())?.document);
    const resolved = freeze(document, await sources(ctx, document, "client"));
    const measured = await readStudy(pool, s);
    await dump("page", resolved.page);
    await dump("stories", resolved.stories);
    await dump(
      "compare",
      measured.motives.map((m) => ({
        name: m.wording.es.name,
        layer: m.layer,
        direction: m.trigger === m.barrier ? "mixed" : m.trigger > m.barrier ? "trigger" : "barrier",
      })),
    );
    await dump("acceptance", {
      ...acceptance(document),
      underThreeHours: summary.underThreeHours,
      pending: ["editorial", "phone", "pixel comparison", "blind review"],
    });
    return { mode: "real", output: path };
  } finally {
    await pool.end();
  }
}

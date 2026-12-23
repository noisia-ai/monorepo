import assert from "node:assert/strict";
import test from "node:test";

import { classifyMonthlyCutMentions } from "./monthly-cut";

test("monthly cut classifier creates reusable signal groups across lenses", () => {
  const groups = classifyMonthlyCutMentions([
    {
      id: "mention-1",
      text: "La portabilidad me da miedo porque puedo perder mi numero y soporte tarda.",
      sentiment: -0.5,
      quality: 82
    },
    {
      id: "mention-2",
      text: "Pago mas, pero la cobertura y los datos me rinden mejor.",
      sentiment: 0.2,
      quality: 77
    },
    {
      id: "mention-3",
      text: "La red me da confianza y la marca cumple.",
      sentiment: 0.4,
      quality: 88
    }
  ]);

  assert.deepEqual(
    groups.map((group) => `${group.methodologySlug}:${group.signalType}`).sort(),
    [
      "narrative-ownership:narrative",
      "triggers-barriers:barrier",
      "triggers-barriers:trigger",
      "value-perception-matrix:value"
    ].sort()
  );
  const narrative = groups.find((group) => group.methodologySlug === "narrative-ownership");
  assert.equal(narrative?.mentionIds.length, 1);
  assert.ok(narrative?.matchedTerms.includes("confianza"));
});

test("monthly cut classifier returns empty groups when no pack matches", () => {
  const groups = classifyMonthlyCutMentions([
    { id: "mention-1", text: "Hoy comi pasta y vi una pelicula sin relacion con la marca." }
  ]);

  assert.deepEqual(groups, []);
});

test("monthly POST conceals off-scope corpus IDs and unexpected storage details", async () => {
  const { readFile } = await import("node:fs/promises");
  const ts = (await import("typescript")).default;
  const monthly = await import("@noisia/db/studio-monthly-cut");
  const source = await readFile(new URL("../../app/api/signal/[outputId]/monthly-analysis/route.ts", import.meta.url), "utf8");
  const target = "10000000-0000-4000-8000-000000000001";
  const commands: string[] = [];
  let failed = false;
  const client = {
    async query(sql: string) {
      if (["BEGIN", "ROLLBACK", "COMMIT"].includes(sql)) commands.push(sql);
      else if (failed) throw new Error("private database detail");
      return { rows: [{ study_corpus_id: "authorized", base_corpus_id: null }] };
    },
    release() { commands.push("release"); }
  };
  const pool = { ...client, connect: async () => client } as unknown as Parameters<typeof monthly.runMonthlyCutBackfill>[0];
  const deps: Record<string, unknown> = {
    zod: await import("zod"),
    "@/lib/api/responses": {},
    "@/lib/auth/session": { getAuthenticatedAppUser: async () => ({ appUser: { primaryRole: "analyst" } }) },
    "@/lib/auth/roles": { canManageCorpus: () => true },
    "@/lib/data/signal": { getSignalOutputForUser: async () => ({ studyCorpusId: "authorized" }) },
    "@/lib/live-intelligence/monthly-cut": { ...monthly,
      runMonthlyCutBackfill: (args: Parameters<typeof monthly.runMonthlyCutBackfill>[1]) =>
        monthly.runMonthlyCutBackfill(pool, args) }
  };
  const handlers: Record<string, (req: Request, context: unknown) => Promise<Response>> = {};
  new Function("require", "exports", ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
  }).outputText)((name: string) => deps[name], handlers);
  const post = () => handlers.POST!(new Request("https://example.invalid/monthly", {
    method: "POST", body: JSON.stringify({ dateFrom: "2026-09-01", dateTo: "2026-09-30", targetCorpusId: target })
  }), { params: Promise.resolve({ outputId: "publication" }) });
  const hidden = await post();
  assert.equal(hidden.status, 404);
  assert.deepEqual(await hidden.json(), { error: "not_found" });
  assert.deepEqual(commands, ["BEGIN", "ROLLBACK", "release"]);
  failed = true;
  const error = await post();
  assert.equal(error.status, 500);
  assert.deepEqual(await error.json(), { error: "monthly_analysis_failed" });
});

import assert from "node:assert/strict";
import test from "node:test";
import pg from "pg";
import { existsSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { acquisitionFile, withStudioDatabases } from "./studio-postgres.fixture";

const history: Record<string, string> = {
  "signal-governed-brand-shadow": "GOVERNED_BRAND",
  "signal-semantic-context-pack": "SEMANTIC_CONTEXT",
  "signal-topic-discovery-review": "TOPIC_DISCOVERY_REVIEW",
};

test("Studio discovers every database suite and isolates its database", {
  skip: process.env.NOISIA_MFP_PG_CI !== "true",
}, async () => {
  const { studioTests } = await import(new URL("../../../apps/studio/scripts/test-studio.mjs", import.meta.url).href);
  const { postgres, browserPostgres } = studioTests();
  assert.ok(postgres.includes(acquisitionFile));
  // The review migration also runs this suite on its own PR.
  assert.ok(existsSync(new URL("./signal-mfp-studio-acquisition.integration.test.ts", import.meta.url)));
  await withStudioDatabases(async ({create, run}) => {
    for (const file of postgres) {
      // The journey exercises the browser-dependent suite in style_throwaway.
      if (file === acquisitionFile || browserPostgres.includes(file)) continue;
      const key = file.split("/").pop()!.split(".")[0]!;
      const scenario = history[key];
      if (scenario) {
        const target = await create("noisia_migration_smoke");
        run(file, target, {
          [`NOISIA_SIGNAL_${scenario}_INTEGRATION_URL`]: target,
          [`NOISIA_SIGNAL_${scenario}_INTEGRATION_APPROVED`]: "true",
        });
      } else if (key === "workspace-manual-import-setup") {
        run(file, await create("noisia_manual_import_test",true), { NOISIA_MANUAL_IMPORT_SETUP_TEST_APPROVED: "true" });
      } else if (key === "workspace-topic-prototypes") {
        const imports = await create("noisia_national_import_test",true);
        // Exercise the persistent ledger independently of the retired Studio panel.
        const { signalMfpLegacyWorkspaceFixtureV1, beginLegacyFixtureV1 } = await import(
          "./signal-mfp-legacy-workspace.synthetic.fixture"
        );
        const database = new pg.Pool({connectionString: imports});
        const scoped = await database.connect();
        const dir = mkdtempSync(resolve(tmpdir(), "studio-fixture-"));
        try {
          const { transaction, stack } = await beginLegacyFixtureV1(scoped);
          const fixture = await signalMfpLegacyWorkspaceFixtureV1({transaction});
          const {createSignalTopicStoreV1} = await import("../signal-topic-catalog");
          const {createSignalTopicInputSchemaV1} = await import("@noisia/query-engine");
          const {quoteSignalWorkspaceTopicPrototypesV1,requestSignalWorkspaceTopicPrototypesV1} =
            await import("../signal-workspace-topic-prototypes-management");
          const {embedSyntheticRunV1} = await import("./signal-client-workspace-entry.synthetic.fixture");
          await fixture.catalog();
          await createSignalTopicStoreV1({pool:fixture.database,...fixture.access,idempotency_key:randomUUID(),
            input:createSignalTopicInputSchemaV1.parse({label:"Synthetic interest",
              definition:"Invented catalog topic for the isolated Studio service test."})});
          const quote=await quoteSignalWorkspaceTopicPrototypesV1(fixture.access);
          const request=await requestSignalWorkspaceTopicPrototypesV1({...fixture.access,idempotency_key:randomUUID(),
            plan_digest:quote.plan_digest,quote_digest:quote.quote_digest,
            hard_cap_micro_usd:quote.required_cap_micro_usd??quote.estimated_upper_micro_usd,
            provider_available:true,max_run_cost_micro_usd:5_000_000});
          await embedSyntheticRunV1(transaction,request.run_id);
          assert.equal(stack.length, 0);
          await scoped.query("COMMIT");
          const query = scoped.query.bind(scoped);
          const mention = (await query("SELECT text_clean FROM mentions WHERE workspace_id=$1 LIMIT 1",
            [fixture.workspace_id])).rows[0].text_clean;
          const target = resolve(dir, "target.json");
          writeFileSync(target, JSON.stringify({ workspace_id: fixture.workspace_id,
            actor_id: fixture.actor_user_id, mention }));
          run(file, imports, { NOISIA_TOPIC_PROTOTYPE_SERVICE_TARGET: target });
        } catch (cause) {
          const failure = cause as {code?:string;stack?:string};
          console.error("Could not prepare the isolated fixture",failure.code,
            failure.stack?.split("\n").filter(line=>line.trim().startsWith("at ")).slice(0,5));
          throw new Error("Failed Studio prototype fixture");
        } finally {
          scoped.release(); await database.end();
          rmSync(dir, {recursive:true});
        }
      } else {
        run(file, await create("noisia_national_import_test",true), { NOISIA_NATIONAL_IMPORT_TEST_APPROVED: "true" });
      }
    }
    const imports = await create("noisia_national_import_test", true);
    run("src/lib/data/admin-source-capture-scopes.test.tsx", imports, { ADMIN_SOURCE_SCOPES_TEST_DATABASE_URL: imports });
    const semantic = await create("noisia_migration_smoke");
    run("../../infrastructure/db/migrations/signal-semantic-review.integration.test.ts", semantic, {
      NOISIA_SIGNAL_SEMANTIC_REVIEW_INTEGRATION_APPROVED: "true",
      NOISIA_SIGNAL_SEMANTIC_REVIEW_INTEGRATION_URL: semantic,
    });
    run("src/lib/data-os/signal-semantic-review-api.test.ts", semantic, {
      NOISIA_SIGNAL_ADMIN_MENTION_OPERATOR_INTEGRATION_APPROVED: "true",
    });
  });
});

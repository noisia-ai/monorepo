import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { existingOnboardingBrandSlugV1, openBrandOnboardingConversationV1 } from "../brand-onboarding-conversations";
import { createMassLabelingProductDatabaseFixtureV1 } from "./signal-mass-labeling-product-database.synthetic.fixture";

test("a conversation reuses its own creation and only links collisions in the chosen organization", {
  skip: process.env.NOISIA_MFP_PG_CI !== "true", timeout: 180_000
}, async () => {
  if (process.env.NOISIA_SLUG_TEST_CHILD !== "true") {
    const env: NodeJS.ProcessEnv = { ...process.env, NOISIA_SLUG_TEST_CHILD: "true",
      TSX_TSCONFIG_PATH: fileURLToPath(new URL("../../../apps/studio/tsconfig.json", import.meta.url)) };
    for (const key of ["NODE_TEST_CONTEXT", "REDIS_URL", "ANTHROPIC_API_KEY", "VOYAGE_API_KEY", "TYPESAFE_API_KEY"]) delete env[key];
    const child = spawnSync(process.execPath, ["--test", "--test-reporter=tap", "--import", "tsx", fileURLToPath(import.meta.url)],
      { env, encoding: "utf8", timeout: 160_000 });
    assert.equal(child.status, 0, child.stdout + child.stderr);
    assert.match(child.stdout, /# pass 1\b/u);
    assert.match(child.stdout, /# skipped 0\b/u);
    return;
  }
  const { database, cleanup } = await createMassLabelingProductDatabaseFixtureV1();
  const fetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error("unexpected_provider_transport"); };
  try {
    const actor = randomUUID(), colleague = randomUUID(), own = randomUUID(), other = randomUUID();
    await database.query(`INSERT INTO organizations(id,slug,legal_name,status) VALUES
      ($1,'grupo-ficticio','Grupo Ficticio','active'), ($2,'otra-entidad','Otra Entidad','active')`, [own, other]);
    await database.query(`INSERT INTO users(id,email,user_type,primary_role,status) VALUES
      ($1,'author@example.invalid','noisia_internal','noisia_admin','active'),
      ($2,'colleague@example.invalid','noisia_internal','analyst','active')`, [actor, colleague]);
    await database.query(`INSERT INTO brands(organization_id,name,slug,status) VALUES
      ($1,'Taller Nube','taller-nube','active'),($2,'Rueda Gris','rueda-gris','active'),($2,'Rueda Gris Dos','rueda-gris-2','active')`, [own, other]);

    const { onboardingDeps, onboardingResponse } = await import(new URL("../../../apps/studio/src/lib/onboarding/onboarding-api.ts", import.meta.url).href);
    const deps = onboardingDeps({ id: actor, userType: "noisia_internal", primaryRole: "noisia_admin", status: "active" });
    const open = () => openBrandOnboardingConversationV1({ database, actor_user_id: actor, locale: "en-US" });
    const create = (id: string, name: string, byName: string | null = null) => onboardingResponse(() => deps.createBrand({
      actor_user_id: actor, conversation_id: id,
      sheet: { name: { value: name }, countries: { value: ["CL"] }, timezone: { value: "UTC" },
        ...(byName ? { organization_name: { value: byName } } : { organization_id: { value: own } }) }
    }));

    const first = await open();
    for (const byName of [null, "Grupo Ficticio"]) {
      const duplicate = await create(first.id, "Taller Nube", byName);
      assert.equal(duplicate.status, 409);
      assert.deepEqual(await duplicate.json(), { error: "brand_already_exists", existing_slug: "taller-nube" });
    }
    for (const [orgName, brand] of [["a".repeat(79) + " b", "Luna Clara"], ["青空", "Luna Azul"]] as const) {
      const original = await create((await open()).id, brand, orgName);
      assert.equal(original.status, 200);
      const { data } = await original.json();
      const collision = await create(first.id, brand, orgName);
      assert.equal(collision.status, 409);
      assert.deepEqual(await collision.json(), { error: "brand_already_exists", existing_slug: data.slug });
      assert.equal((await database.query("SELECT 1 FROM brands WHERE name=$1", [brand])).rowCount, 1);
    }
    const lookup = { actor_user_id: actor, conversation_id: first.id, organization_id: own, organization_slug: null, slug: "taller-nube" };
    assert.equal(await existingOnboardingBrandSlugV1(database, { ...lookup, slug: "rueda-gris" }), null);
    assert.equal(await existingOnboardingBrandSlugV1(database, { ...lookup, slug: "absent" }), null);
    await assert.rejects(existingOnboardingBrandSlugV1(database, { ...lookup, actor_user_id: colleague }), { status: 404 });
    assert.equal((await database.query("SELECT brand_id FROM brand_onboarding_conversations WHERE id=$1", [first.id])).rows[0].brand_id, null);

    const second = await open();
    for (let i = 0; i < 2; i++) {
      const created = await create(second.id, "Rueda Gris");
      assert.equal(created.status, 200);
      assert.deepEqual(await created.json(), { data: { brand_id: second.id, slug: "rueda-gris-3", name: "Rueda Gris" } });
    }
    const repeated = await create(first.id, "Rueda Gris");
    assert.deepEqual(await repeated.json(), { error: "brand_already_exists", existing_slug: "rueda-gris-3" });
    const rows = await database.query("SELECT slug FROM brands WHERE organization_id=$1 ORDER BY slug", [own]);
    assert.deepEqual(rows.rows.map(row => row.slug), ["rueda-gris-3", "taller-nube"]);
    await database.query("UPDATE users SET status='suspended' WHERE id=$1", [actor]);
    await assert.rejects(existingOnboardingBrandSlugV1(database, lookup), { status: 404 });
  } finally {
    globalThis.fetch = fetch;
    await cleanup();
  }
});

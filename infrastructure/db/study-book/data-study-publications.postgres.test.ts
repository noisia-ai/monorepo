import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import test from "node:test";
import type { Pool } from "pg";
import { studyPublication } from "../study-publication";
import { publishedStudyRows } from "../study-revisions";
import { revisionStore } from "./composition-revisions";

test("two publications in one brand retain separate grants, revisions, stories and downloads", {
  skip: process.env.NOISIA_MFP_PG_CI !== "true" || process.env.GITHUB_ACTIONS !== "true",
  timeout: 120000,
}, async () => {
  const url = new URL(process.env.DATABASE_URL ?? "postgresql://unset");
  assert.ok(["127.0.0.1", "localhost"].includes(url.hostname));
  assert.equal(url.pathname, "/noisia_mfp_ci");
  const dev = new URL("../../../scripts/dev-corpus/", import.meta.url);
  const { openDatabase } = await import(new URL("guard.mjs", dev).href);
  const { populate } = await import(new URL("studio-classified-fixture.ts", dev).href);
  const pool: Pool = await openDatabase();
  const client = await pool.connect();
  const flags = ["NOISIA_AGENT_ENABLED", "NOISIA_AGENT_STUDIES_ENABLED", "NOISIA_STUDY_AGENT_ENABLED"];
  const previous = flags.map(key => process.env[key]);
  try {
    for (const key of flags) process.env[key] = "true";
    const { workspace, organization, brand, actor } = await populate(client, 0.002);
    const team = { workspace, organization, brand, actor, team: true };
    const reader = { ...team, team: false, actor: randomUUID() };
    const email = reader.actor + "@example.invalid";
    await client.query(`INSERT INTO users(id,email,user_type,primary_role,organization_id,status)
      VALUES($1,$2,'client','client_viewer',$3,'active')`, [reader.actor, email, organization]);
    await client.query(`INSERT INTO user_brand_access(user_id,brand_id,access_level,granted_by_user_id)
      VALUES($1,$2,'read',$3)`, [reader.actor, brand, actor]);

    const a = randomUUID(), b = randomUUID();
    for (const study of [a,b]) {
      await client.query(`INSERT INTO signal_studies(id,workspace_id,base_map_id,configuration_id,lexicon_revision,
        name,methodology,subject,cut,status,step,cap_micro_usd,output,completed_at)
        SELECT $1,w,mp,cfg,1,'Study','{}','{}','{}','completed','published',1,'{}',now() FROM cuts WHERE slot=1`, [study]);
    }
    async function publish(study: string, base: number) {
      const title = study + "-" + base;
      const { id } = await revisionStore(pool, { ...team, study }).save({
        base, document: { version: "study-agent-v1", edition: { markets: ["MX"] } },
        key: randomUUID(), input: { title }, reason: "plan", origin: "turno",
      });
      const resolved = { page: { title }, stories: { stories: [{ title }] } };
      const snapshot = Buffer.from(JSON.stringify(resolved));
      const edition = {
        snapshot, fingerprint: createHash("sha256").update(snapshot).digest("hex"),
        manifest: { kit: "study-agent-v1", theme: "resolved", recipe: [], html: null,
          document: title, language: "es-MX", version: 3 },
      };
      const spec = { study, id, resolved, pdf: Buffer.from("%PDF-" + title),
        pptx: Buffer.concat([Buffer.from([80,75,3,4]), snapshot]) };
      const cmd = { op: "publish" as const, edition, spec };
      assert.equal((await studyPublication(pool, team, cmd))?.kind, "done");
      const link = await studyPublication(pool, team, { op: "share", study, email });
      assert.ok(link?.kind === "link");
      assert.equal((await studyPublication(pool, team, cmd))?.kind, "done");
      return { token: link.token, spec };
    }
    const rows = [a,b,randomUUID()].map(id => ({ id, status: "completed" }));
    const visible = async () => (await publishedStudyRows(pool, team, rows)).map(row => row.id);
    const story = (study: string) => createHash("sha256").update(JSON.stringify(["story",study])).digest("hex").slice(0,32);
    const first = await publish(a, 0);
    const second = await publish(b, 0);
    assert.deepEqual(await visible(), [a,b]);
    assert.equal(await studyPublication(pool, team, { op: "withdraw" }), null);
    assert.deepEqual(await studyPublication(pool, team, { op: "read" }), {kind:"empty",ambiguous:true});
    assert.equal(await studyPublication(pool, reader, { op: "read", storyId: story(b), token: first.token }), null);
    for (const actor of [{...reader,brand:randomUUID()},{...reader,organization:randomUUID()}]) {
      for (const issued of [first,second]) {
        assert.equal(await studyPublication(pool,actor,{op:"read",token:issued.token,study:issued.spec.study}),null);
        assert.equal(await studyPublication(pool,actor,{op:"read",token:issued.token,storyId:story(issued.spec.study),includeStories:true}),null);
      }
    }
    const stories = await studyPublication(pool, team, { op: "read", storyId: story(b), includeStories: true });
    assert.ok(stories?.kind === "reader");
    assert.deepEqual(stories.spec?.stories, second.spec.resolved.stories);
    await assert.rejects(client.query("UPDATE study_example_publications SET study_id=$1 WHERE study_id=$2", [b,a]),
      /study_publication_immutable/);
    assert.equal(await studyPublication(pool, reader, { op: "read", study: b, token: first.token }), null);
    assert.equal(await studyPublication(pool, team, { op: "read", study: b, expectedRevision: first.spec.id }), null);
    for (const { token, spec } of [first, second]) {
      const shared = await studyPublication(pool, reader, { op: "read", token, includeStories: true });
      assert.ok(shared?.kind === "reader");
      assert.deepEqual(shared.spec?.stories, spec.resolved.stories);
      for (const download of ["pdf", "pptx"] as const) {
        const file = await studyPublication(pool, reader, { op: "read", token, download });
        assert.ok(file?.kind === "reader");
        assert.deepEqual(file.file, spec[download]);
      }
    }
    const update = await publish(a, 1);
    const read = (token: string) => studyPublication(pool, reader, { op: "read", token });
    assert.equal(await read(first.token), null);
    assert.equal((await read(update.token))?.kind, "reader");
    assert.equal((await read(second.token))?.kind, "reader");
    assert.deepEqual(await visible(), [a,b]);
    assert.equal((await studyPublication(pool, team, { op: "withdraw", study: a }))?.kind, "done");
    assert.equal(await read(update.token), null);
    for (const download of ["pdf", "pptx"] as const) {
      for (const retired of [first, update]) {
        assert.equal(await studyPublication(pool, reader, { op:"read", token:retired.token, download }), null);
        assert.equal(await studyPublication(pool, team, { op:"read", study:a, expectedRevision:retired.spec.id, download }), null);
      }
      assert.equal(await studyPublication(pool, team, { op:"read", study:a, download }), null);
      const live = await studyPublication(pool, reader, { op:"read", token:second.token, download });
      assert.ok(live?.kind === "reader");
      assert.deepEqual(live.file, second.spec[download]);
    }
    assert.equal((await read(second.token))?.kind, "reader");
    assert.deepEqual(await visible(), [b]);
    assert.equal((await studyPublication(pool, team, { op: "revoke", study: b, email }))?.kind, "done");
    assert.equal(await read(second.token), null);
    assert.deepEqual(await visible(), [b]);
  } finally {
    flags.forEach((key, i) => {
      if (previous[i] === undefined) delete process.env[key];
      else process.env[key] = previous[i];
    });
    client.release();
    await pool.end();
  }
});

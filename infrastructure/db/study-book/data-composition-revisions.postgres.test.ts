import { createHash } from "node:crypto";
import { studyPublication } from "../study-publication";
import { reviews } from "./composition-reviews";
import { chartRows } from "./composition-drill";
// The migrated-schema job discovers study-book database tests by data-*.postgres.test.ts.
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { digest } from "./data-refs";
import { archivePhoto, approveLogo, getAsset, notePhoto, photoCandidate, photoInventory, plannedScenes } from "./style-assets";
import { billing } from "./style-usage";
import { chatChanges, revisionStore } from "./composition-revisions";
import { interruptedStudies, ledger } from "./composition-units";

test(
  "composition revisions, leases, pause and continuation on PostgreSQL",
  {
    skip: process.env.NOISIA_MFP_PG_CI !== "true" || process.env.GITHUB_ACTIONS !== "true",
    timeout: 180000,
  },
  async () => {
    const url = new URL(process.env.DATABASE_URL ?? "postgresql://unset");
    assert.ok(["127.0.0.1", "localhost"].includes(url.hostname));
    assert.equal(url.pathname, "/noisia_mfp_ci");
    const dev = new URL("../../../scripts/dev-corpus/", import.meta.url);
    const { openDatabase } = await import(new URL("guard.mjs", dev).href);
    const { populate } = await import(new URL("studio-classified-fixture.ts", dev).href);
    const pool: Pool = await openDatabase(),
      client = await pool.connect();
    try {
      const f = await populate(client, 0.002);
      const s = {
        brand: f.brand,
        organization: f.organization,
        actor: f.actor,
        workspace: f.workspace,
        study: randomUUID(),
        team: true,
      };
      await client.query(
        `INSERT INTO signal_studies(id,workspace_id,base_map_id,configuration_id,lexicon_revision,
      name,methodology,subject,cut,status,step,cap_micro_usd,output,completed_at)
      SELECT $1,w,mp,cfg,1,'Synthetic study','{}','{"name":"Synthetic subject"}','{}','completed','published',1,'{}',now() FROM cuts WHERE slot=1`,
        [s.study],
      );
      const store = revisionStore(pool, s);
      const request = {
        base: 0,
        document: {
          version: "study-agent-v1",
          edition: { markets: ["AR", "CL"] },
          plan: { image_style: { scenes: [{ key: "cover" }] } },
        },
        reason: "plan",
        origin: "turno" as const,
        key: "unit:" + "1".repeat(64),
        input: { op: "plan" },
      };
      const [a, b] = await Promise.all([store.save(request), store.save(request)]);
      assert.equal(a.id, b.id);
      const photoScope = {
        actorId: s.actor, studyId: s.study, workspaceId: s.workspace, brandId: s.brand, organizationId: s.organization,
      };
      // The provider is simulated. Use a real reservation, then make the
      // candidate durable before settlement, exactly as the tool does.
      const images = billing(pool, photoScope);
      const receipt = await images.reserve({ kind: "image", scene: "cover", model: "synthetic", reserve: 1, cap: 100 });
      const original = Buffer.from("original");
      const metadata = { scene: "cover", sceneHash: "version", receipt };
      const file = await archivePhoto(pool, photoScope, original, metadata, receipt);
      await images.settle(receipt, 0);
      await assert.rejects(archivePhoto(pool, { ...photoScope, studyId: randomUUID() }, original, metadata, receipt),
        /study_forbidden/);
      await notePhoto(client, photoScope, file, { reason: "review_rejected", defects: ["logo"] });
      assert.deepEqual((await photoCandidate(client, photoScope, file)).file, original);
      assert.equal((await photoInventory(client, photoScope))[0]?.reason, "review_rejected");
      await assert.rejects(photoCandidate(client, { ...photoScope, studyId: randomUUID() }, file), /theme_changed/);
      await assert.rejects(getAsset(client, photoScope, file), /asset_missing/);
      await assert.rejects(approveLogo(client, photoScope, file), /invalid_candidate/);
      await assert.rejects(store.save({ ...request, base: 1, key: "rollback" }, async db => {
        await notePhoto(db, photoScope, file, { approved: "a_000000000001" });
        throw Error("rollback");
      }), /rollback/);
      assert.equal((await photoInventory(client, photoScope))[0]?.reason, "review_rejected");
      await notePhoto(client, photoScope, file, { approved: "a_000000000001" });
      await assert.rejects(notePhoto(client, photoScope, file, { reason: "stale" }), /theme_changed/);
      assert.deepEqual(await photoInventory(client, photoScope), []);
      const brand = await client.query("SELECT industry FROM brands WHERE id=$1", [s.brand]);
      assert.deepEqual(await plannedScenes(client, photoScope), {
        title: "Synthetic study",
        dek: "Synthetic subject",
        industry: brand.rows[0].industry,
        markets: request.document.edition.markets,
        scenes: request.document.plan.image_style.scenes,
      });
      for (const key of ["studyId", "workspaceId", "brandId", "organizationId"])
        assert.equal(await plannedScenes(client, { ...photoScope, [key]: randomUUID() }), undefined);
      await assert.rejects(store.save({ ...request, input: { op: "different" } }), /turno_distinto/);
      const writes = await Promise.allSettled(
        ["one", "two"].map((key) => store.save({ ...request, base: 1, key })),
      );
      assert.equal(writes.filter((v) => v.status === "fulfilled").length, 1);
      assert.equal((await store.read())?.revision, 2);
      await assert.rejects(
        client.query("UPDATE study_spec_revisions SET reason='changed' WHERE id=$1", [a.id]),
        /immutable/,
      );
      await assert.rejects(revisionStore(pool, { ...s, brand: randomUUID() }).read());
      const failures: string[] = [];
      async function regression(label: string, fn: () => Promise<void>) {
        try {
          await fn();
        } catch (e) {
          failures.push(label + " " + (e instanceof Error ? e.message.slice(0, 140) : "error"));
        }
      }
      const book = ledger(pool, s);
      const opts = {
        thread: "a".repeat(64),
        version: 4,
        mode: "tools" as const,
        request: "start" as const,
        language: "es-MX" as const,
        limits: { cap: 20000, turn: 20000 },
        next: () => ({ eta: 1, name: "plan", instruction: "synthetic" }),
      };
      await regression("automatic server sweep", async () => {
        const other = { ...s, study: randomUUID() };
        await client.query(`INSERT INTO signal_studies(id,workspace_id,base_map_id,configuration_id,lexicon_revision,
          name,methodology,subject,cut,status,step,cap_micro_usd,output,completed_at)
          SELECT $1,w,mp,cfg,1,'Synthetic recovery','{}','{"name":"Recovery"}','{}','completed','published',1,'{}',now()
          FROM cuts WHERE slot=1`, [other.study]);
        const b = ledger(pool, other);
        const candidate = async () => (await interruptedStudies(pool)).find(r => r.study === other.study);
        const next = () => ({ name:"capitulo-c2", instruction:"synthetic", eta:480 });
        const chapter = await b.claim({ ...opts, next });
        assert.ok(chapter);
        await b.finish(chapter, "done", 10000, undefined, ["unidad_incompleta"]);
        assert.equal(await candidate(), undefined);
        const age = (key: string) => client.query(`UPDATE study_agent_units
          SET finished_at=now()-interval '3 minutes', heartbeat_at=now()-interval '11 minutes' WHERE key=$1`,[key]);
        await age(chapter.key);
        const orphan = await candidate();
        assert.equal(orphan?.actor, other.actor);
        assert.equal(orphan?.key, chapter.key);
        const wake = { ...opts, next, request:"wake" as const, expected:chapter.key, recoveryLease:chapter.lease };
        assert.equal(await b.claim({...wake, recoveryLease:randomUUID()}), undefined);
        const winners = (await Promise.all([b.claim(wake), b.claim(wake)])).filter(Boolean);
        assert.equal(winners.length, 1);
        const retry = winners[0]!;
        assert.equal(retry.attempt,2);
        assert.equal(Number(retry.allowance),20000);
        assert.equal(await candidate(), undefined);
        await age(retry.key);
        assert.equal((await candidate())?.key, retry.key);
        const recovered = await b.claim({...wake,expected:retry.key,recoveryLease:retry.lease});
        assert.ok(recovered && recovered.lease !== retry.lease && recovered.key === retry.key);
        await b.finish(recovered, "paused", 10000, "budget");
        await age(retry.key);
        assert.equal(await candidate(), undefined);
        assert.equal(await b.claim({...wake,request:"continue",expected:retry.key,recoveryLease:recovered.lease}), undefined);
        assert.equal((await b.state()).length,2);
      });
      const winners = (await Promise.all([book.claim(opts), book.claim(opts)])).filter(Boolean);
      assert.equal(winners.length, 1);
      const u = winners[0]!;
      assert.equal(await book.claim({ ...opts, request: "wake", expected: u.key }), undefined);
      await client.query("UPDATE study_agent_units SET heartbeat_at=now()-interval '11 minutes' WHERE key=$1", [
        u.key,
      ]);
      const retry = (await book.claim({ ...opts, request: "wake", expected: u.key }))!;
      assert.equal(retry.key, u.key);
      await assert.rejects(book.heartbeat(u));
      await book.finish(retry, "paused", 20000, "paused");
      const resume = { ...opts, request: "continue" as const, expected: u.key };
      const operator = randomUUID();
      await client.query(
        `INSERT INTO users(id,email,full_name,user_type,primary_role,organization_id,status)
      VALUES($1,$2,'Second operator','noisia_internal','noisia_admin',$3,'active')`,
        [operator, operator + "@example.test", s.organization],
      );
      const { studyJournal } = await import("../study-agent");
      const initial = studyJournal(pool, s, u.thread);
      await initial.save("0", { profile: u.thread }, "synthetic-" + s.study);
      const other = { ...s, actor: operator };
      const takeover = { ...resume, version: 5, mode: "mount" as const, thread: "b".repeat(64) };
      await assert.rejects(ledger(pool, { ...other, team: false }).claim(takeover));
      let v: typeof u | undefined;
      await regression("14 handoff", async () => {
        v = await ledger(pool, other).claim(takeover);
        assert.equal(v?.thread, u.thread);
        assert.equal(v?.profile_version, 4);
        assert.equal(v?.sandbox_mode, "tools");
        assert.equal(v?.actor_id, operator);
        assert.equal((await revisionStore(pool, other).save(request)).id, a.id);
        assert.equal((await store.read())?.revision, 2);
        assert.deepEqual((await studyJournal(pool, other, u.thread).read()).data, { profile: u.thread });
        assert.equal((await initial.read()).data, undefined);
      });
      v ??= (await book.claim(resume))!;
      assert.equal(v.attempt, 2);
      assert.equal(v.pause_key, "paused");
      assert.equal(Number(v.allowance), 40000);
      assert.equal(await book.claim(resume), undefined);
      await ledger(pool, { ...s, actor: v.actor_id }).finish(v, "paused", 4000, "review:30000");
      const review = reviews(pool, s);
      const claim = { signature: "synthetic", revision: 2, batch: 0, reserved: 30000, cap: 30000 };
      await regression("P5 count one unresolved hold per signature and batch even after expiry", async () => {
        await client.query(
          `INSERT INTO study_agent_reviews
          (workspace_id,study_id,revision,actor_id,batch,signature,reserved,created_at)
          SELECT $1,$2,2,$3,10,'offline:'||i,30000,now()-interval '2 hours' FROM generate_series(1,6) AS i`,
          [s.workspace, s.study, s.actor],
        );
        await assert.rejects(review.reserve({ ...claim, batch: 10, signature: "offline" }),/review_unknown/);
        await assert.rejects(review.reserve({ ...claim, batch: 11 }),/review_cap/);
        const retry = await review.reserve({ ...claim, batch: 12, cap:60000 });
        assert.ok("ticket" in retry);
        await review.settle(retry.ticket, 0, []);
      });
      // Isolate the historical holds from the remaining cases even on the red run.
      await client.query(
        "UPDATE study_agent_reviews SET actual=0 WHERE study_id=$1 AND batch=10 AND actual IS NULL",
        [s.study],
      );
      await regression("P3.2.6 failed review cannot hide a high finding", async () => {
        await client.query(
          `INSERT INTO study_agent_reviews
          (workspace_id,study_id,revision,actor_id,batch,signature,reserved,actual,findings)
          VALUES ($1,$2,1,$3,11,'earlier',1,0,'[{"severidad":"alto","detalle":"earlier"}]'),
                 ($1,$2,2,$3,11,'invalid',1,0,NULL)`,
          [s.workspace, s.study, s.actor],
        );
        assert.deepEqual(await review.open(2), ["earlier"]);
        await review.dismiss(2, "synthetic");
        assert.deepEqual(await review.open(2), []);
      });
      await regression("a recorded review failure neither clears nor prevents dismissal of earlier blockers", async () => {
        await client.query(
          `INSERT INTO study_agent_reviews
          (workspace_id,study_id,revision,actor_id,batch,signature,reserved,actual,findings)
          VALUES ($1,$2,1,$3,13,'older',1,0,'[{"severidad":"alto","detalle":"unresolved"}]')`,
          [s.workspace, s.study, s.actor],
        );
        const failed = await review.reserve({ ...claim, batch: 13 });
        assert.ok("ticket" in failed);
        await review.settle(failed.ticket, 0, { failure: "review_schema" });
        assert.deepEqual(await review.open(2), ["unresolved"]);
        await review.dismiss(2, "synthetic");
        assert.deepEqual(await review.open(2), []);
      });
      await regression("B4 retry a settled outage once and retain both unknown charges", async () => {
        const request = { ...claim, batch: 88, cap: 60000 };
        const first = await review.reserve(request);
        assert.ok("ticket" in first);
        const retry = { ...request, retryAfter: first.ticket.signature };
        await assert.rejects(review.reserve(retry), /review_unknown/);
        await review.settle(first.ticket, null, {failure:"review_transport"});
        await assert.rejects(review.reserve({...retry,cap:30000}),/review_cap/);
        const second = await review.reserve(retry);
        assert.ok("ticket" in second);
        await assert.rejects(review.reserve(retry), /review_unknown/);
        await review.settle(second.ticket, null, {failure:"review_transport"});
        await assert.rejects(review.reserve(retry), /review_unknown/);
        await assert.rejects(review.reserve({...request,batch:89}), /review_cap/);
      });
      await client.query("UPDATE study_agent_reviews SET actual=0 WHERE study_id=$1 AND batch=88 AND actual IS NULL",[s.study]);
      const first = await review.reserve(claim);
      assert.ok("ticket" in first);
      await assert.rejects(review.reserve(claim), /review_unknown/);
      await assert.rejects(review.reserve({ ...claim, batch: 1 }), /review_cap/);
      await review.settle(first.ticket, 180, [{ severidad: "alto", detalle: "base" }]);
      assert.deepEqual(await review.open(2), ["base"]);
      await regression("2 inherited finding", async () => assert.deepEqual(await review.open(3), ["base"]));
      await review.dismiss(2, "synthetic dismissal");
      const cached = await review.reserve(claim);
      assert.ok("findings" in cached && cached.dismissed_by === s.actor);
      const second = { ...claim, batch: 1 };
      await assert.rejects(review.reserve(second), /review_cap/);
      const resumed = (await book.claim({ ...resume, expected: v.key }))!;
      assert.equal(resumed.pause_key, null);
      assert.equal(Number(resumed.allowance), 40000);
      assert.equal(await book.claim({ ...resume, expected: v.key }), undefined);
      const invalid = await review.reserve(second);
      assert.ok("ticket" in invalid);
      await review.settle(invalid.ticket, 180, { failure: "review_parse" });
      const recorded = await client.query(
        "SELECT findings,actual FROM study_agent_reviews WHERE workspace_id=$1 AND study_id=$2 AND signature=$3",
        [s.workspace, s.study, invalid.ticket.signature],
      );
      assert.deepEqual(recorded.rows, [{ findings: { failure: "review_parse" }, actual: "180" }]);
      const next = await review.reserve(second);
      assert.ok("ticket" in next && next.ticket.signature !== invalid.ticket.signature);
      await assert.rejects(review.reserve(second), /review_unknown/);
      await assert.rejects(review.reserve({ ...claim, batch: 2 }), /review_cap/);
      await review.settle(next.ticket, 180, []);
      assert.ok("findings" in (await review.reserve(second)));
      const uncertain = await review.reserve({ ...claim, batch: 2 });
      assert.ok("ticket" in uncertain);
      await review.settle(uncertain.ticket, null, { failure: "review_transport" });
      await assert.rejects(review.reserve({ ...claim, batch: 2 }), /review_unknown/);
      await book.finish(resumed, "done", 1000, undefined, ["visual"], 200);
      const degraded = (await book.state()).at(-1)!;
      assert.equal(degraded.degraded, true);
      assert.deepEqual(degraded.pending, ["visual"]);
      assert.equal(Number(degraded.context_bytes), 200);
      const ready = (await book.claim({
        ...opts,
        request: "next",
        expected: resumed.key,
        next: () => ({ name: "listo", eta: 1, instruction: "test" }),
      }))!;
      await client.query("UPDATE study_agent_units SET actual=NULL WHERE key=$1", [resumed.key]);
      await book.finish(ready, "done", 0, undefined, [], 0, (key) => (key === resumed.key ? 1000 : null));
      assert.equal(Number((await book.state()).find((row) => row.key === resumed.key)?.actual), 1000);
      await book.pausePublication(2, 30000);
      await regression("4 repeat pause", async () => {
        await book.pausePublication(2, 30000);
      });
      const paused = (await book.state()).at(-1)!;
      assert.equal(paused.status, "paused");
      await assert.rejects(review.reserve({ ...claim, batch: 3 }), /review_cap/);
      await assert.rejects(book.resumePublication(ready.key), /revision_cambio/);
      await book.resumePublication(paused.key);
      await assert.rejects(book.resumePublication(paused.key), /revision_cambio/);
      const granted = await review.reserve({ ...claim, batch: 3 });
      assert.ok("ticket" in granted);
      await review.settle(granted.ticket, 100, []);
      await regression("P5 never redeliver a reviewer request with unknown charge", async () => {
        await client.query(
          "UPDATE study_agent_reviews SET created_at=now()-interval '12 minutes' WHERE study_id=$1 AND batch=2",
          [s.study],
        );
        await assert.rejects(review.reserve({ ...claim, batch: 2 }), /review_unknown/);
        await assert.rejects(review.reserve({ ...claim, batch: 4, reserved:60000 }), /review_cap/);
      });
      Object.assign(process.env, {
        NOISIA_AGENT_ENABLED: "true",
        NOISIA_AGENT_STUDIES_ENABLED: "true",
        NOISIA_STUDY_AGENT_ENABLED: "true",
      });
      const id = (await store.read())!.id;
      const resolved = { page: { slides: [] },stories:{stories:[{title:"Synthetic"}]} },
        snapshot = Buffer.from(JSON.stringify(resolved));
      const edition = {
        snapshot,
        fingerprint: createHash("sha256").update(snapshot).digest("hex"),
        manifest: {
          kit: "study-agent-v1",
          theme: "resolved",
          recipe: [],
          html: null,
          document: "synthetic",
          language: "es-MX",
          version: 3,
        },
      };
      const spec = {
        id,
        study: s.study,
        resolved,
        pdf: Buffer.from("%PDF-synthetic"),
        pptx: Buffer.from([80, 75, 3, 4]),
      };
      assert.equal(await studyPublication(pool, s, { op: "publish", edition, spec: { ...spec, id: a.id } }), null);
      assert.equal((await studyPublication(pool, s, { op: "publish", edition, spec }))?.kind, "done");
      const reader = await studyPublication(pool, s, { op: "read" });
      assert.ok(reader?.kind === "reader" && !reader.clip);
      assert.deepEqual(reader.spec?.page, resolved.page);
      assert.equal(reader.spec?.has_stories,true);
      assert.ok(!reader.spec?.stories);
      const included = await studyPublication(pool,s,{op:"read",includeStories:true});
      assert.ok(included?.kind==="reader");
      assert.deepEqual(included.spec?.stories,resolved.stories);
      assert.deepEqual((await chartRows(pool, { ...s, revision: id })).rows, []);
      assert.equal(
        await studyPublication(pool, { ...s, team: false }, { op: "read", token: "unauthorized" }),
        null,
      );
      for (const download of ["pdf", "pptx"] as const) {
        const result = await studyPublication(pool, s, { op: "read", download });
        assert.ok(result?.kind === "reader");
        assert.deepEqual(result.file, spec[download]);
      }
      await regression("7 existing publication", async () => {
        const another = { ...s, study: randomUUID() };
        await client.query(
          `INSERT INTO signal_studies(id,workspace_id,base_map_id,configuration_id,lexicon_revision,
        name,methodology,subject,cut,status,step,cap_micro_usd,output,completed_at)
        SELECT $1,w,mp,cfg,1,'Second synthetic study','{}','{}','{}','completed','published',1,'{}',now() FROM cuts WHERE slot=1`,
          [another.study],
        );
        const initialHead = await revisionStore(pool, another).save(request);
        const blocked = await ledger(pool, another).claim({ ...opts, thread: "d".repeat(64), limits: null });
        assert.equal(blocked?.status, "paused");
        assert.equal(Number(blocked?.reserved), 0);
        assert.deepEqual(blocked?.pending, ["presupuesto_invalido"]);
        const funded = await ledger(pool, another).claim({ ...opts, request: "continue", expected: blocked?.key });
        assert.equal(funded?.status, "running");
        assert.equal(funded?.name, "plan");
        assert.ok(funded);
        const lost = ledger(pool, another);
        const remote = "lost-" + another.study;
        const original = studyJournal(pool, another, funded.thread);
        const charges = async () =>
          (
            await client.query(
              `SELECT count(*)::int AS total, coalesce(sum(actual_cents),0)::int AS amount FROM noisia_usage_events
           WHERE workspace_id=$1 AND profile='estudio'`,
              [s.workspace],
            )
          ).rows[0];
        const baseline = await charges();
        await original.save(
          "0",
          {
            usageReceipt: {
              profile: "estudio",
              version: 4,
              turn: funded.key,
              estimate: 2,
              actual: 1,
              paused: false,
            },
          },
          remote,
        );
        const charged = await charges();
        assert.deepEqual(charged, { total: baseline.total + 1, amount: baseline.amount + 1 });
        // A write may have committed before we learned that delivery was lost.
        // Keep the stage's original baseline when checking the saved result.
        const head = await revisionStore(pool, another).save({
          ...request,
          base: initialHead.revision,
          key: "saved-before-ack",
        });
        assert.ok(head.revision > funded.revision);
        await lost.finish(funded, "paused", null, undefined, ["entrega_incierta"]);
        const check = { ...opts, request: "continue" as const, expected: funded.key, expectedHead: head.id };
        assert.equal(await lost.claim({ ...check, request: "restart" }), undefined);
        const concurrent = (await Promise.all([lost.claim(check), lost.claim(check)])).filter(Boolean);
        assert.equal(concurrent.length, 1);
        const resumed = concurrent[0]!;
        assert.equal(resumed.key, funded.key);
        assert.equal(resumed.thread, funded.thread);
        assert.equal(resumed.allowance, funded.allowance);
        assert.notEqual(resumed.lease, funded.lease);
        await assert.rejects(lost.heartbeat(funded));
        await lost.finish(resumed, "paused", null, undefined, ["turno_pendiente"]);
        assert.equal(await lost.claim({ ...check, request: "restart" }), undefined);
        const waiting = await lost.claim(check);
        assert.ok(waiting);
        assert.equal(waiting.thread, funded.thread);
        assert.equal(waiting.key, funded.key);
        assert.equal(waiting.reserved, funded.reserved);
        assert.equal(waiting.allowance, funded.allowance);
        assert.equal(waiting.revision, funded.revision);
        assert.notEqual(waiting.lease, resumed.lease);
        assert.deepEqual(await charges(), charged);
        await lost.finish(waiting, "paused", null, undefined, ["entrega_fallida"]);
        assert.equal((await lost.claim(check))?.continuar_sin_efecto, "requiere_reinicio");
        const restart = { ...check, request: "restart" as const, limits: { cap: 60000, turn: 20000 } };
        await assert.rejects(ledger(pool, { ...another, team: false }).claim(restart));
        assert.equal((await lost.claim({ ...restart, expectedHead: randomUUID() }))?.continuar_sin_efecto, "revision_cambio");
        assert.equal((await lost.claim(restart))?.continuar_sin_efecto, "interrupcion_fallida");
        const fresh = await lost.claim({ ...restart, interrupt: async (id) => { assert.equal(id, remote); } });
        assert.ok(fresh);
        assert.equal(fresh.status, "running");
        assert.equal(fresh.name, funded.name);
        assert.notEqual(fresh.key, funded.key);
        assert.notEqual(fresh.thread, funded.thread);
        assert.equal(fresh.pause_key, null);
        assert.equal(await lost.claim(restart), undefined);
        const session = studyJournal(pool, another, fresh.thread);
        assert.equal((await session.read()).data, undefined);
        await session.save("0", { profile: fresh.thread }, "fresh-" + another.study);
        assert.deepEqual(await charges(), charged);
        assert.equal((await lost.state()).find((row) => row.key === funded.key)?.actual, null);

        // A read can offer a restart at the deadline without sending a turn.
        await lost.finish(fresh, "paused", null, undefined, ["turno_pendiente"]);
        const checkFresh = { ...check, expected: fresh.key };
        const interrupted: string[] = [];
        const restartFresh = { ...restart, expected: fresh.key, interrupt: async (id: string) => { interrupted.push(id); } };
        const clock = async (since: number, key = fresh.key) => {
          const { revision } = await session.read();
          await session.save(revision, {
            profile: fresh.thread, turnWait: { key: digest(key), since },
          }, "fresh-" + another.study);
        };
        await clock((await session.clock()) - 910000, funded.key);
        assert.equal(await lost.claim(restartFresh), undefined);
        await clock(await session.clock());
        assert.ok((await lost.state()).at(-1)!.restartInMs! > 0);
        assert.equal(await lost.claim(restartFresh), undefined);
        await clock((await session.clock()) - 910000);
        assert.deepEqual((await lost.state()).at(-1)?.pending, ["turno_agotado"]);
        assert.equal((await lost.claim(checkFresh))?.continuar_sin_efecto, "requiere_reinicio");
        assert.equal((await lost.claim({ ...restartFresh, expectedHead: randomUUID() }))?.continuar_sin_efecto, "revision_cambio");
        assert.equal(interrupted.length, 0);
        const late = await lost.claim({ ...checkFresh, reconcileOnly: true });
        assert.equal(late?.key, fresh.key);
        assert.ok(late?.reconcileOnly);
        await lost.finish(late, "paused", null, undefined, ["turno_agotado"]);
        const offline = await lost.claim({ ...restartFresh, interrupt: async () => { throw Error("offline"); } });
        assert.equal(offline?.continuar_sin_efecto, "interrupcion_fallida");
        assert.equal((await lost.state()).at(-1)?.key, fresh.key);
        const resumedFresh = (await Promise.all([lost.claim(restartFresh), lost.claim(restartFresh)])).filter(Boolean);
        assert.equal(resumedFresh.length, 1);
        assert.deepEqual(interrupted, ["fresh-" + another.study]);
        const restarted = resumedFresh[0]!;
        assert.notEqual(restarted.thread, fresh.thread);
        assert.equal(restarted.status, "running");
        await lost.finish(restarted, "paused", null, undefined, ["entrega_incierta"]);
        // An unfunded administrative pause is independent of editorial quality.
        await client.query("UPDATE study_agent_units SET reserved=0,degraded=false WHERE key=$1", [restarted.key]);
        const beforePause = (await lost.state()).at(-1)!;
        const unfunded = await lost.claim({ ...check, expected: restarted.key });
        assert.equal(unfunded?.status, "paused");
        assert.deepEqual(unfunded?.pending, ["turno_sin_reserva"]);
        const afterPause = (await lost.state()).at(-1)!;
        assert.deepEqual(afterPause.pending, ["turno_sin_reserva"]);
        for (const metric of ["status", "key", "revision", "actual", "allowance", "context_bytes", "degraded"] as const)
          assert.equal(afterPause[metric], beforePause[metric], "unfunded pause changed " + metric);
        assert.equal((await lost.claim({ ...check, expected: restarted.key }))?.continuar_sin_efecto, "requiere_reinicio");
        assert.deepEqual(await charges(), charged);

        assert.equal((await studyPublication(pool, s, {
          op: "publish", edition, spec: { ...spec, id: head.id, study: another.study },
        }))?.kind, "done");
        assert.equal((await studyPublication(pool, s, { op: "withdraw", study: another.study }))?.kind, "done");
        assert.equal((await studyPublication(pool, s, { op: "read", study: s.study }))?.kind, "reader");
      });
      assert.equal((await studyPublication(pool, s, { op: "withdraw", expectedRevision: id }))?.kind, "done");
      assert.equal((await studyPublication(pool, s, { op: "read" }))?.kind, "empty");
      await assert.rejects(chartRows(pool, { ...s, revision: id }));
      await regression("7 legacy publication without study", async () => {
        const legacy = { ...edition, manifest: { ...edition.manifest, version: 1 } };
        assert.equal((await studyPublication(pool, s, { op: "publish", edition: legacy }))?.kind, "done");
        assert.equal((await studyPublication(pool, s, { op: "publish", edition, spec }))?.kind, "done");
        assert.equal((await studyPublication(pool, s, { op: "withdraw", study: s.study }))?.kind, "done");
        assert.equal((await studyPublication(pool, s, { op: "read" }))?.kind, "reader");
        assert.equal((await studyPublication(pool, s, { op: "withdraw" }))?.kind, "done");
      });
      await regression("16 approve human edit", async () => {
        const separate = ledger(pool, s);
        await client.query("UPDATE study_agent_units SET status='approval',instruction='manual' WHERE key=$1", [
          paused.key,
        ]);
        await store.save({
          ...request,
          key: "persona",
          origin: "persona",
          base: 2,
          authorship: { claims: "persona", three: "persona" },
          suggestions: [{ name: "hallazgos.guardar", input: {} }],
          pending: ["visual"],
          degraded: true,
        });
        const personal = await store.read();
        assert.deepEqual(personal?.authorship, { claims: "persona", three: "persona" });
        assert.equal(personal?.suggestions?.[0]?.name, "hallazgos.guardar");
        assert.equal(personal?.degraded, true);
        assert.deepEqual(personal?.pending, ["visual"]);
        await assert.rejects(separate.claim({ ...opts, request: "approve", expected: paused.key }), /revision_cambio/);
        const approved = await separate.claim({ ...opts, request: "approve", expected: paused.key,expectedHead:personal?.id });
        assert.equal(approved?.revision, 3);
      });
      await regression("P3.2.9 approve latest assistant revision", async () => {
        const prior = (await book.state()).at(-1)!;
        await book.finish(prior, "approval", 0);
        await store.save({ ...request, key: "assistant-after-approval", base: 3, origin: "turno" });
        await assert.rejects(
          book.claim({ ...opts, request: "approve", expected: prior.key, expectedHead: a.id }),
          /revision_cambio/,
        );
        const approved = await book.claim({
          ...opts,
          request: "approve",
          expected: prior.key,
          expectedHead: (await store.read())?.id,
        });
        assert.equal(approved?.revision, 4);
      });
      const chat = { ...request, origin: "persona" as const, key: "chat-edit", reason: "chat:pagina.guardar", base: 4 };
      await regression("chat cannot race a unit under the study lock", async () => {
        await assert.rejects(store.save(chat), /composicion_en_curso/);
        assert.equal((await store.read())?.revision, 4);
      });
      await regression("only team editors see the person behind a chat revision", async () => {
        await book.finish((await book.state()).at(-1)!, "approval", 0);
        const edit = await revisionStore(pool, other).save({ ...chat, base: (await store.read())!.revision });
        assert.deepEqual(await chatChanges(pool, s), {moreChanges:false, changes:[
          { revision: edit.revision, person: "Second operator", tool: "pagina.guardar" },
        ]});
        await assert.rejects(async () => chatChanges(pool, { ...s, team: false }));
        await assert.rejects(async () => chatChanges(pool, { ...s, workspace: randomUUID() }));
      });
      await regression("chat history pages by revision without losing rows during concurrent edits", async () => {
        let base = (await store.read())!.revision;
        const first = base;
        for (let i = 0; i < 20; i++)
          base = (await store.save({ ...chat, key: "batch-" + i, base })).revision;
        const { changes: newest, moreChanges } = await chatChanges(pool, s);
        assert.equal(moreChanges, true);
        assert.equal(newest.length, 20);
        assert.deepEqual(newest.map(r => r.revision), Array.from({length:20}, (_, i) => base - i));
        await store.save({ ...chat, key: "another-edit", base });
        const older = await chatChanges(pool, s, newest.at(-1)!.revision);
        assert.deepEqual(older, {moreChanges:false,changes:[{revision:first, person:"Second operator", tool:"pagina.guardar"}]});
        assert.deepEqual(await chatChanges(pool, s, first), {moreChanges:false,changes:[]});
        assert.equal((await chatChanges(pool, s, base + 1)).moreChanges, true);
        assert.equal((await chatChanges(pool, s, base)).moreChanges, false);
        await assert.rejects(async () => chatChanges(pool, { ...s, team: false }, base));
      });
      const interrupted = async (study:string,age:number,reason:string,count=1)=>{
        await client.query(`INSERT INTO signal_studies(id,workspace_id,base_map_id,configuration_id,lexicon_revision,
          name,methodology,subject,cut,status,step,cap_micro_usd,output,completed_at)
          SELECT $1,w,mp,cfg,1,'Synthetic recovery','{}','{}','{}','completed','published',1,'{}',now()
          FROM cuts WHERE slot=1`,[study]);
        const b=ledger(pool,{...s,study});
        const options={...opts,thread:digest(study),next:()=>({name:"hallazgos",instruction:"synthetic",eta:1})};
        let u=await b.claim(options);
        for(let i=0;i<count;i++){
          assert.ok(u);
          await b.finish(u,"done",0,undefined,[reason]);
          if(i+1<count)u=await b.claim({...options,request:"next",expected:u.key});
        }
        assert.ok(u);
        await client.query("UPDATE study_agent_units SET finished_at=now()-make_interval(mins=>$2) WHERE key=$1",[u.key,age]);
        return {b,u,options};
      };
      await regression("newest interruption first",async()=>{
        const ids:string[]=Array.from({length:3},()=>randomUUID()).sort();
        for(const [i,id] of ids.entries())await interrupted(id,6-i,"unidad_incompleta");
        const found=(await interruptedStudies(pool)).map(r=>r.study).filter(id=>ids.includes(id));
        assert.deepEqual(found,ids.reverse());
        const cursor=(await interruptedStudies(pool)).find(r=>r.study===ids[0])!;
        assert.deepEqual((await interruptedStudies(pool,cursor)).map(r=>r.study).filter(id=>ids.includes(id)),ids.slice(1));
      });
      for(const [reason,count] of [["unidad_incompleta",3],["acceso_denegado",1]] as const)
        await regression("stop "+reason,async()=>{
          const study=randomUUID(),{b,u,options}=await interrupted(study,4,reason,count);
          const last=(await b.state()).at(-1)!;
          assert.equal(last.status,"failed");
          assert.ok(last.pending?.includes(reason));
          assert.ok(!(await interruptedStudies(pool)).some(row=>row.study===study));
          for(const request of ["wake","next"] as const)
            assert.equal(await b.claim({...options,expected:u.key,request}),undefined);
        });
      assert.deepEqual(failures, []);
    } finally {
      client.release();
      await pool.end();
    }
  },
);

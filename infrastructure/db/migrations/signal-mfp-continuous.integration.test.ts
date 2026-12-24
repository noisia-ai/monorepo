import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import { randomUUID } from "node:crypto";
import test from "node:test";
import type { Pool } from "pg";
import { seedConnector } from "./signal-connector.synthetic.fixture";
import { withBrandContextSyntheticRollbackV1 } from "./signal-brand-context.rollback.fixture";
import { dispatchAndBegin } from "./signal-import-finalization.synthetic.fixture";
import { createSignalSentioneCsvIngester } from "../sentione-csv-ingest";
import { scheduleSignalWorkspaceCorpusPreparationV1 } from "../signal-workspace-corpus-preparation";
import {
  connectorCommand,
  connectorStatus,
  connectorObject,
  dueConnectors,
  reserveConnector,
  scheduleConnectors,
  settleConnector,
} from "../signal-connectors";
import type { ConnectorAdapter } from "../signal-connector-contract";
import {
  ingestionErrorCode,
  refreshIngestion,
  setIngestion,
  readIngestion,
  ingestionAlert,
} from "../continuous-ingestion";

test("daily connector grants", { skip: process.env.NOISIA_MFP_PG_CI !== "true" }, async (t) => {
  const { openDatabase } = await import(new URL("../../../scripts/dev-corpus/guard.mjs", import.meta.url).href);
  const physical: Pool = await openDatabase(),
    connection = await physical.connect();
  const saved = Date.now,
    clock = Math.floor(saved() / 60000) * 60000,
    account = randomUUID();
  Date.now = () => clock;
  // Exercise the same server-issued offer as the team screen. Both providers
  // below use only injected transports and synthetic responses.
  const traffic=process.env.NOISIA_CONNECTOR_TRAFFIC_ENABLED;
  process.env.NOISIA_CONNECTOR_TRAFFIC_ENABLED="true";
  try {
    await withBrandContextSyntheticRollbackV1({
      client: connection,
      verify: async (db) => {
        assert.equal((await db.query("SELECT id FROM signal_connector_accounts WHERE id=$1", [account])).rowCount, 0);
      },
      run: async ({ database: pool, scoped: db }) => {
        const { workspace, actor, brand, organization, query, source } = await seedConnector(db, account, true);
        const s = { actor, brand, organization };
        const state = () => readIngestion(pool, s);
        const grant = async () =>
          (await db.query("SELECT auto_actor,auto_until FROM signal_connector_connections WHERE query_id=$1", [query]))
            .rows[0];
        const runs = async () =>
          (await db.query("SELECT * FROM signal_connector_runs WHERE query_id=$1 ORDER BY created_at", [query])).rows;
        async function check(name: string, f: () => Promise<void>) {
          await t.test(name, async () => {
            await db.query("BEGIN");
            try {
              await f();
            } finally {
              Date.now = () => clock;
              await db.query("ROLLBACK");
            }
          });
        }
        const pause = async () => {
          await setIngestion(pool, s, true);
          await scheduleConnectors(pool);
          const take = async () =>
            reserveConnector(pool, (await dueConnectors(pool)).find((j) => j.account === account)!, adapters);
          const held = await take();
          assert.ok(held);
          assert.deepEqual(held.input.filters.comments, { topPosts: 2, perPost: 7 });
          await settleConnector(pool, held, { page: { rows: [], bytes: 30, delivered: 0, cursor: "next" } });
          assert.equal(await take(), null);
          assert.equal((await runs())[0].status, "paused_budget");
          return take;
        };
        await check("daily pause triggers have no public or client execute privileges",async()=>{
          for(const name of ["signal_close_daily_pause","signal_close_superseded_daily_pause"]){
            const rows=await db.query(`SELECT has_function_privilege('anon',oid,'EXECUTE') anon,
              has_function_privilege('authenticated',oid,'EXECUTE') authenticated,
              EXISTS(SELECT FROM aclexplode(coalesce(proacl,acldefault('f',proowner))) WHERE grantee=0 AND privilege_type='EXECUTE') public_access
              FROM pg_proc WHERE oid=$1::regprocedure`,["public."+name+"()"]);
            assert.deepEqual(rows.rows,[{anon:false,authenticated:false,public_access:false}]);
          }
        });
        await check("discard guard pins the schema and removes public and explicit grants",async()=>{
          await db.query("GRANT EXECUTE ON FUNCTION public.guard_signal_acquisition_discard_v1() TO PUBLIC,anon,authenticated");
          await db.query(readFileSync(new URL("./0410_acquisition_discard_privileges.sql",import.meta.url),"utf8"));
          const guard=await db.query(`SELECT proconfig,has_function_privilege('anon',oid,'EXECUTE') anon,
            has_function_privilege('authenticated',oid,'EXECUTE') authenticated,
            EXISTS(SELECT FROM aclexplode(coalesce(proacl,acldefault('f',proowner))) WHERE grantee=0 AND privilege_type='EXECUTE') public_access
            FROM pg_proc WHERE oid='public.guard_signal_acquisition_discard_v1()'::regprocedure`);
          assert.deepEqual(guard.rows,[{proconfig:["search_path=public, pg_temp"],anon:false,authenticated:false,public_access:false}]);
        });
        await check("hardening removes explicit grants even when earlier defaults were permissive",async()=>{
          await db.query(`GRANT EXECUTE ON FUNCTION public.signal_close_daily_pause(),
            public.signal_close_superseded_daily_pause() TO PUBLIC,anon,authenticated`);
          await db.query(readFileSync(new URL("./0405_daily_pause_privileges.sql",import.meta.url),"utf8"));
          for(const role of ["anon","authenticated"])for(const name of ["signal_close_daily_pause","signal_close_superseded_daily_pause"])
            assert.equal((await db.query("SELECT has_function_privilege($1,$2,'EXECUTE') allowed",[role,"public."+name+"()"])).rows[0].allowed,false);
        });
        for(const [name,change] of [
          ["tariff","tariff_revision=tariff_revision+1"],
          ["tranche","tranche_micro_usd=tranche_micro_usd+1"],
          ["revision","revision=revision+1"],
          ["filters",`filters=filters || '{"language":"fr"}'::jsonb`],
          ["expiry","expires_at=now()+interval '12 hours'"],
          ["expired","expires_at=now()-interval '1 minute'"],
        ] as const)await check("close a daily pause on drift of "+name,async()=>{
          await pause();
          const [old]=await runs();
          if(name==="tariff" || name==="tranche")await db.query("UPDATE signal_connector_accounts SET "+change+" WHERE id=$1",[account]);
          else await db.query("UPDATE signal_connector_connections SET "+change+" WHERE query_id=$1",[query]);
          await scheduleConnectors(pool);
          await scheduleConnectors(pool);
          const after=await runs(),closed=after.find(r=>r.id===old.id);
          assert.deepEqual([closed.status,closed.reason,closed.cursor],["failed","authority_changed",old.cursor]);
          assert.equal(after.filter(r=>r.status==="queued").length,name==="expired"?0:1);
          assert.equal(after.length,name==="expired"?1:2);
        });
        await check("switching off closes a daily pause and the new grant restarts at the last complete end",async()=>{
          await pause();
          const [old]=await runs();
          const end=new Date(clock-12*3600000);
          await db.query(`INSERT INTO signal_connector_runs(workspace_id,connection_id,query_id,actor_id,business_key,
            authority_hash,mode,from_at,until_at,partial,ceiling,status,daily_grant,automatic,commanded_at)
            SELECT workspace_id,connection_id,query_id,actor_id,$2,authority_hash,mode,$3::timestamptz-interval '1 day',
              $3,false,0,'empty',daily_grant,true,now()-interval '3 days' FROM signal_connector_runs WHERE id=$1`,
            [old.id,randomUUID(),end]);
          await setIngestion(pool,s,false);
          const closed=(await runs()).find(r=>r.id===old.id);
          assert.deepEqual([closed.status,closed.reason],["failed","authority_changed"]);
          await setIngestion(pool,s,true);
          await scheduleConnectors(pool);
          const next=(await runs()).find(r=>r.status==="queued");
          assert.ok(next);
          assert.notEqual(next.daily_grant,old.daily_grant);
          assert.equal(+next.from_at,+end);
          await scheduleConnectors(pool);
          assert.equal((await runs()).length,3);
        });
        await check("a grant replaced in the same minute can retry the exact interrupted interval",async()=>{
          await pause();
          const [old]=await runs();
          await setIngestion(pool,s,false);
          await setIngestion(pool,s,true);
          await scheduleConnectors(pool);
          const next=(await runs()).find(r=>r.status==="queued");
          assert.ok(next);
          assert.notEqual(next.id,old.id);
          assert.equal(+next.from_at,+old.from_at);
          assert.equal(+next.until_at,+old.until_at);
        });
        await check("a constraint failure for one brand leaves the next one eligible",async()=>{
          const other=await seedConnector(db,randomUUID(),true);
          await setIngestion(pool,s,true);
          await setIngestion(pool,other,true);
          const [first,second]=(await db.query("SELECT query_id FROM signal_connector_connections WHERE query_id=ANY($1::uuid[]) ORDER BY id",[[query,other.query]])).rows;
          const log=t.mock.method(console,"warn",()=>{});
          try {
            await db.query(`CREATE FUNCTION pg_temp.refuse_brand() RETURNS trigger LANGUAGE plpgsql AS $$
              BEGIN IF NEW.query_id='${first.query_id}' THEN RAISE EXCEPTION 'sensitive text' USING ERRCODE='23514'; END IF; RETURN NEW; END $$;
              CREATE TRIGGER synthetic_refusal BEFORE INSERT ON signal_connector_runs FOR EACH ROW EXECUTE FUNCTION pg_temp.refuse_brand()`);
            await scheduleConnectors(pool);
            const warnings=JSON.stringify(log.mock.calls.map(c=>c.arguments));
            assert.match(warnings,/23514/);
            assert.doesNotMatch(warnings,/sensitive text/);
            assert.equal((await db.query("SELECT FROM signal_connector_runs WHERE query_id=$1 AND status='queued'",[second.query_id])).rowCount,1);
          } finally {log.mock.restore();}
        });
        await check("thirty days of downtime catch up immediately then the daily guard resumes",async()=>{
          const other=await seedConnector(db,randomUUID(),true,"monid");
          await setIngestion(pool,other,true);
          const all=async()=>(await db.query("SELECT * FROM signal_connector_runs WHERE query_id=$1 ORDER BY until_at",[other.query])).rows;
          let end=clock-30*86400000;
          await db.query(`INSERT INTO signal_connector_runs(workspace_id,connection_id,query_id,actor_id,business_key,
            authority_hash,mode,from_at,until_at,partial,ceiling,status,daily_grant,automatic,commanded_at)
            SELECT workspace_id,id,query_id,$2,$3,'synthetic','incremental',$4::timestamptz-interval '1 day',
             $4,false,0,'empty',daily_grant,true,now()-interval '30 days' FROM signal_connector_connections WHERE query_id=$1`,
            [other.query,other.actor,randomUUID(),new Date(end)]);
          for(let i=1;i<=5;i++){
            await scheduleConnectors(pool);
            await scheduleConnectors(pool);
            const active=(await all()).filter(r=>r.status==="queued");
            assert.equal(active.length,1,"week "+i);
            const [run]=active;
            assert.equal(+run.from_at,end);
            end=Math.min(end+7*86400000,clock-600000);
            assert.equal(+run.until_at,end);
            await db.query("UPDATE signal_connector_runs SET status='empty' WHERE id=$1",[run.id]);
          }
          assert.equal(end,clock-600000);
          Date.now=()=>clock+3600000;
          await scheduleConnectors(pool);
          assert.equal((await all()).length,6);
        });
        await check("Continue keeps the automatic brief filters, authorization and cursor", async () => {
          const take = await pause();
          const scope = { workspace, actor };
          const quote = (await connectorStatus(pool, scope)).slots.find((slot) => slot.id === query)?.quote;
          assert.equal(quote?.resume, (await runs())[0].id);
          await connectorCommand(pool, scope, {
            query,
            key: randomUUID(),
            quote: quote!.quote,
            resume: quote!.resume,
            mode: "incremental",
          });
          const second = await take();
          assert.ok(second);
          assert.equal(second.input.cursor, "next");
          assert.equal(second.run.automatic, true);
          assert.deepEqual(second.input.filters.comments, { topPosts: 2, perPost: 7 });
        });
        await check("a second authorized operator can continue a team pause without taking the grant", async () => {
          const take = await pause();
          const other = randomUUID();
          await db.query(
            `INSERT INTO users(id,email,full_name,user_type,primary_role,organization_id,status)
            VALUES($1,$2,'Team','noisia_internal','insights_manager',$3,'active')`,
            [other, other + "@example.test", organization],
          );
          const scope = { workspace, actor: other };
          const quote = (await connectorStatus(pool, scope)).slots[0]!.quote;
          assert.equal(quote?.resume, (await runs())[0].id);
          await connectorCommand(pool, scope, {
            query,
            key: randomUUID(),
            mode: "incremental",
            quote: quote!.quote,
            resume: quote!.resume,
          });
          assert.equal((await take())?.run.actor_id, actor);
        });
        await check("a budget pause survives the next day and a second worker", async () => {
          await pause();
          await db.query("UPDATE signal_connector_runs SET commanded_at=now()-interval '2 days' WHERE query_id=$1", [
            query,
          ]);
          await scheduleConnectors(pool);
          assert.equal((await runs())[0].status, "paused_budget");
          assert.equal((await runs())[0].tranche, 1);
        });
        await check("a worker that selected the grant before switch-off cannot start a manual run", async () => {
          await db.query(
            "UPDATE signal_connector_connections SET auto_actor=$2,auto_until=now()+interval '10 days' WHERE query_id=$1",
            [query, actor],
          );
          await setIngestion(pool, s, true);
          const daily = (
            await db.query("SELECT daily_grant FROM signal_connector_connections WHERE query_id=$1", [query])
          ).rows[0];
          await setIngestion(pool, s, false);
          const stale = {
            connect: pool.connect.bind(pool),
            query: async (sql: string) =>
              sql.includes("q.id query FROM signal_connector_connections")
                ? { rows: [{ workspace, actor, query, ...daily }] }
                : pool.query(sql),
          } as typeof pool;
          await scheduleConnectors(stale);
          assert.equal((await runs()).length, 0);
        });
        await check("switch leaves a pre-existing Fuentes authorization intact", async () => {
          await db.query(
            "UPDATE signal_connector_connections SET auto_actor=$2,auto_until=now()+interval '10 days' WHERE query_id=$1",
            [query, actor],
          );
          const before = await grant();
          await setIngestion(pool, s, true);
          await setIngestion(pool, s, false);
          assert.deepEqual(await grant(), before);
          await scheduleConnectors(pool);
          assert.equal((await runs()).length, 0);
        });
        await check("a stale second scheduler rechecks the daily guard after taking the lock", async () => {
          await setIngestion(pool, s, true);
          await scheduleConnectors(pool);
          await db.query("UPDATE signal_connector_runs SET status='failed' WHERE query_id=$1", [query]);
          Date.now = () => clock + 60_000;
          const stale = {
            connect: pool.connect.bind(pool),
            query: async (sql: string) =>
              sql.includes("q.id query FROM signal_connector_connections")
                ? { rows: [{ workspace, actor, query }] }
                : pool.query(sql),
          } as typeof pool;
          await scheduleConnectors(stale);
          assert.equal((await runs()).length, 1);
        });
        await check("daily Monid uses the approved query, comment limits and simulated transport", async () => {
          const id = randomUUID();
          const other = await seedConnector(db, id, true, "monid");
          await setIngestion(pool, other, true);
          await scheduleConnectors(pool);
          const { monidConnector } = await import("../../../services/workers/src/providers/monid");
          const calls: string[] = [];
          const monid = monidConnector(id, {
            send: async ({ init }) => {
              calls.push(init.method!);
              if (calls.length === 2)
                return Response.json({
                  runId: "synthetic-daily-comments",
                  cost: { value: "0.000012" },
                  output: {
                    data: {
                      comments: [
                        { commentId: "c", text: "ok", createdAt: clock - 1800000, region: "PE", like_count: 3 },
                      ],
                    },
                  },
                });
              return Response.json({
                runId: "synthetic-daily",
                cost: { value: 0.00038 },
                output: {
                  data: [
                    {
                      id: "day",
                      create_time: Math.floor(clock / 1000) - 3600,
                      text: "Synthetic daily post for the importer",
                      url: "https://example.test/daily",
                      author: "Ada",
                      comment_count: 0,
                    },
                  ],
                },
              });
            },
            sleep: async () => {},
          });
          const job = (await dueConnectors(pool)).find((j) => j.account === id)!;
          const held = await reserveConnector(pool, job, new Map([[monid.format, monid]]));
          assert.ok(held);
          assert.equal(held.input.query, "synthetic");
          assert.equal(held.input.axis, "publishedAt");
          assert.deepEqual(held.input.filters.comments, { topPosts: 2, perPost: 7 });
          const page = await monid.fetch(held.input);
          assert.equal(page.rows.length, 1);
          await settleConnector(pool, held, { page });
          const take = async () =>
            reserveConnector(
              pool,
              (await dueConnectors(pool)).find((j) => j.id === job.id)!,
              new Map([[monid.format, monid]]),
            );
          assert.equal(await take(), null);
          const scope = { workspace: other.workspace, actor: other.actor };
          const offer = (await connectorStatus(pool, scope)).slots[0]!.quote!;
          assert.equal(offer.resume, job.id);
          await connectorCommand(pool, scope, {
            query: other.query,
            quote: offer.quote,
            resume: job.id,
            mode: "incremental",
            key: randomUUID(),
          });
          const comments = await take();
          assert.ok(comments);
          await settleConnector(pool, comments, { page: await monid.fetch(comments.input) });
          assert.deepEqual(calls, ["POST", "POST"]);
          assert.equal(
            (await db.query("SELECT source_system FROM import_batches WHERE connector_run_id=$1", [job.id])).rows[0]
              .source_system,
            "monid",
          );
        });
        await check("the first daily run starts exactly where completed history ended", async()=>{
          const until=new Date(clock-12*3600000);
          await db.query(`INSERT INTO signal_connector_runs(workspace_id,connection_id,query_id,actor_id,business_key,
            authority_hash,mode,from_at,until_at,partial,ceiling,status)
            SELECT workspace_id,id,query_id,$2,$3,'synthetic','backfill',$4::timestamptz-interval '30 days',$4,false,0,'accepted'
            FROM signal_connector_connections WHERE query_id=$1`,[query,actor,randomUUID(),until]);
          await setIngestion(pool,s,true);
          await scheduleConnectors(pool);
          const current=(await runs()).find(r=>r.daily_grant);
          assert.ok(current);
          assert.equal(+current.from_at,+until);
          assert.equal(+current.until_at,clock-600000);
        });
        await check("Monid fills a long outage from previous.until in bounded daily batches", async () => {
          const other = await seedConnector(db, randomUUID(), true, "monid");
          await setIngestion(pool, other, true);
          const day = 86400000;
          const tick = async (daysAgo: number) => {
            Date.now = () => clock - daysAgo * day;
            await scheduleConnectors(pool);
            const run = (
              await db.query("SELECT * FROM signal_connector_runs WHERE query_id=$1 AND status='queued'", [other.query])
            ).rows[0];
            assert.ok(run);
            await db.query(
              "UPDATE signal_connector_runs SET status='empty',commanded_at=now()-interval '2 days' WHERE id=$1",
              [run.id],
            );
            return run;
          };
          const first = await tick(14);
          const second = await tick(1);
          assert.equal(+second.from_at, +first.until_at);
          assert.equal(+second.until_at - Number(second.from_at), 7 * day);
          assert.equal(second.partial, false);
          const third = await tick(0);
          assert.equal(+third.from_at, +second.until_at);
          assert.equal(+third.until_at, clock - 600000);
        });
        await check("client cannot enable or inspect, wrong organization fails closed", async () => {
          const client = randomUUID();
          await db.query(
            `INSERT INTO users(id,email,full_name,user_type,primary_role,organization_id,status)
      VALUES($1,$2,'Client','client','client_admin',$3,'active')`,
            [client, client + "@example.test", organization],
          );
          for (const bad of [
            { ...s, actor: client },
            { ...s, organization: randomUUID() },
            { ...s, brand: randomUUID() },
          ]) {
            await assert.rejects(setIngestion(pool, bad, true), /ingestion_forbidden/);
            await assert.rejects(readIngestion(pool, bad), /ingestion_forbidden/);
          }
          assert.equal((await grant()).auto_actor, null);
        });
        await check("no approval, no grant or purchase", async () => {
          const other = await seedConnector(db, randomUUID(), "unreviewed");
          const scope = { actor: other.actor, brand: other.brand, organization: other.organization };
          await setIngestion(pool, scope, true);
          await scheduleConnectors(pool);
          assert.equal((await readIngestion(pool, scope)).status, "waiting");
          assert.equal(
            (await db.query("SELECT auto_actor FROM signal_connector_connections WHERE query_id=$1", [other.query]))
              .rows[0].auto_actor,
            null,
          );
          assert.equal(
            (await db.query("SELECT 1 FROM signal_connector_runs WHERE workspace_id=$1", [other.workspace])).rowCount,
            0,
          );
        });
        await check("expired auto_until never authorizes a purchase, live grants renew", async () => {
          await setIngestion(pool, s, true);
          await db.query(
            "UPDATE signal_connector_connections SET auto_until=now()-interval '1 minute' WHERE query_id=$1",
            [query],
          );
          await scheduleConnectors(pool);
          assert.equal((await runs()).length, 0);
          assert.equal((await state()).status, "expired");
          await setIngestion(pool, s, false);
          await setIngestion(pool, s, true);
          await db.query(
            "UPDATE signal_connector_connections SET auto_until=now()+interval '1 day' WHERE query_id=$1",
            [query],
          );
          await scheduleConnectors(pool);
          assert.ok(+(await grant()).auto_until > clock + 28 * 86400000);
          const job = (await dueConnectors(pool)).find((j) => j.account === account)!;
          await db.query(
            "UPDATE signal_connector_connections SET auto_until=now()-interval '1 minute' WHERE query_id=$1",
            [query],
          );
          assert.equal(await reserveConnector(pool, job, adapters), null);
          assert.equal((await runs())[0].status, "failed");
        });
        await check("three consecutive failed days alert the team once and recovery clears the alert", async () => {
          await setIngestion(pool, s, true);
          for (let i = 3; i >= 1; i--) {
            Date.now = () => clock - i * 86400000;
            await scheduleConnectors(pool);
            const job = (await dueConnectors(pool)).find((j) => j.account === account);
            assert.ok(job);
            const held = await reserveConnector(pool, job, adapters);
            assert.ok(held);
            await settleConnector(pool, held, { error: "rejected" });
            await db.query(
              "UPDATE signal_connector_runs SET commanded_at=now()-$2*interval '1 day' WHERE id=$1 AND status='failed'",
              [job.id, i],
            );
            assert.equal(await ingestionAlert(pool, s), i === 1);
          }
          Date.now = () => clock;
          assert.equal((await state()).status, "failing");
          await db.query(
            "UPDATE signal_connector_runs SET commanded_at=now()-interval '5 days' WHERE query_id=$1 AND commanded_at=now()-interval '3 days'",
            [query],
          );
          assert.equal(await ingestionAlert(pool, s), false);
          await db.query(
            "UPDATE signal_connector_runs SET commanded_at=now()-interval '3 days' WHERE query_id=$1 AND commanded_at=now()-interval '5 days'",
            [query],
          );
          await scheduleConnectors(pool);
          await scheduleConnectors(pool);
          assert.equal(await ingestionAlert(pool, s), true);
          await db.query("UPDATE signal_connector_runs SET status='empty' WHERE query_id=$1 AND status='queued'", [
            query,
          ]);
          assert.equal(await ingestionAlert(pool, s), false);
        });
        await check("turning off invalidates a queued job even after turning on again", async () => {
          await setIngestion(pool, s, true);
          await scheduleConnectors(pool);
          const job = (await dueConnectors(pool)).find((j) => j.account === account)!;
          await setIngestion(pool, s, false);
          await setIngestion(pool, s, true);
          assert.equal(await reserveConnector(pool, job, adapters), null);
          assert.equal((await runs())[0].status, "failed");
          assert.equal(
            (await db.query("SELECT 1 FROM signal_connector_attempts WHERE run_id=$1", [job.id])).rowCount,
            0,
          );
        });
        await check("a post-only adapter can still collect on a brief with comments", async () => {
          await setIngestion(pool, s, true);
          await scheduleConnectors(pool);
          const held = await reserveConnector(
            pool,
            (await dueConnectors(pool)).find((j) => j.account === account)!,
            new Map([[adapter.format, { ...adapter, supports: (i) => !i.filters.comments }]]),
          );
          assert.ok(held);
          assert.deepEqual(held.input.filters, {});
        });
        await check("revoking authority between scheduling and dispatch prevents a send", async () => {
          await setIngestion(pool, s, true);
          await scheduleConnectors(pool);
          await db.query("UPDATE users SET primary_role='analyst' WHERE id=$1", [actor]);
          assert.equal(
            await reserveConnector(pool, (await dueConnectors(pool)).find((j) => j.account === account)!, adapters),
            null,
          );
          assert.equal((await runs())[0].status, "failed");
        });
        await check(
          "insights manager, approved manual query, rolling 48h, canonical batch, engine revision and stop",
          async () => {
            await db.query("UPDATE users SET primary_role='insights_manager' WHERE id=$1", [actor]);
            assert.equal((await state()).enabled, false);
            await setIngestion(pool, s, true);
            await setIngestion(pool, s, true);
            assert.equal((await grant()).auto_actor, actor);
            assert.equal((await state()).status, "daily");
            await scheduleConnectors(pool);
            await scheduleConnectors(pool);
            assert.equal((await runs()).length, 1);
            const held = await reserveConnector(
              pool,
              (await dueConnectors(pool)).find((j) => j.account === account)!,
              adapters,
            );
            assert.ok(held);
            assert.equal(+new Date(held.input.until), clock - 600000);
            assert.equal(+new Date(held.input.until) - Date.parse(held.input.from), 48 * 3600000);
            assert.equal(held.input.publishedUntil, held.input.until);
            assert.deepEqual(held.input.filters.comments, { topPosts: 2, perPost: 7 });
            await settleConnector(pool, held, { page: await held.adapter.fetch(held.input) });
            const batch = (
              await db.query("SELECT id,worker_job_id FROM import_batches WHERE connector_run_id=$1", [held.run.id])
            ).rows[0];
            const revision = async () =>
              Number(
                (
                  await db.query(
                    "SELECT input_revision FROM signal_corpus_preparation_input_state WHERE workspace_id=$1",
                    [workspace],
                  )
                ).rows[0].input_revision,
              );
            const before = await revision();
            await dispatchAndBegin(db, batch.id, batch.worker_job_id);
            const obj = () => connectorObject(pool, batch.id, workspace, source);
            const reader = createSignalSentioneCsvIngester(pool);
            const file = await obj();
            const checked = await reader.inspectSentioneCsvStream({
              stream: file.stream,
              connectorFormat: file.format,
            });
            const { stats, fileHash } = await reader.ingestSentioneCsvStream({
              workspaceId: workspace,
              dataSourceId: source,
              importBatchId: batch.id,
              sourceFileName: "connector.csv",
              sourceTimezone: "UTC",
              connectorFormat: file.format,
              stream: (await obj()).stream,
            });
            await db.query("SELECT * FROM complete_signal_workspace_import_v1($1,$2,$3,$4,$5,$6,$7,$8)", [
              batch.id,
              batch.worker_job_id,
              fileHash,
              stats.record_count,
              stats.included_count,
              stats.excluded_count,
              stats.duplicate_count,
              checked.sizeBytes,
            ]);
            await dueConnectors(pool);
            assert.ok((await revision()) > before);
            await db.query(
              "UPDATE signal_corpus_preparation_input_state SET updated_at=clock_timestamp()-interval '4 seconds' WHERE workspace_id=$1",
              [workspace],
            );
            // The scheduler may see other CI fixtures. Verify this workspace's outbox after both ticks.
            for (let tick = 0; tick < 2; tick++)
              await scheduleSignalWorkspaceCorpusPreparationV1({ database: pool, limit: 32 });
            assert.deepEqual(
              (
                await db.query(
                  "SELECT status,dispatch_status FROM signal_corpus_preparation_runs WHERE workspace_id=$1",
                  [workspace],
                )
              ).rows,
              [{ status: "queued", dispatch_status: "pending" }],
            );
            const live = await state();
            assert.equal(live.last?.status, "accepted");
            assert.deepEqual(live.networks, [{ network: "forum", count: 1 }]);
            assert.doesNotMatch(JSON.stringify(live), /price|usd|money|spent|query_text/i);
            await setIngestion(pool, s, false);
            assert.equal((await grant()).auto_actor, null);
            await db.query("UPDATE signal_connector_runs SET commanded_at=now()-interval '3 days' WHERE query_id=$1", [
              query,
            ]);
            await scheduleConnectors(pool);
            assert.equal((await runs()).length, 1);
            assert.deepEqual(
              (
                await db.query("SELECT enabled FROM signal_ingestion_changes WHERE workspace_id=$1 ORDER BY id", [
                  workspace,
                ])
              ).rows,
              [{ enabled: true }, { enabled: false }],
            );
            assert.deepEqual((await state()).networks, live.networks);
          },
        );
      },
    });
  } finally {
    if (traffic===undefined) delete process.env.NOISIA_CONNECTOR_TRAFFIC_ENABLED;
    else process.env.NOISIA_CONNECTOR_TRAFFIC_ENABLED=traffic;
    Date.now = saved;
    connection.release();
    await physical.end();
  }
});
const adapter: ConnectorAdapter = {
  provider: "sentione",
  format: "sentione-listen-v2",
  adapter: "listen-search-v2",
  syntax: "lql-v2",
  parallel: 2,
  maxRows: 50,
  maxBytes: 10000,
  count: false,
  days: 7,
  supports: () => true,
  fetch: async (input) => {
    const row = {
      id: "demo",
      text: "Synthetic connector import with sufficient text",
      published: input.from,
      type: "post",
      platform: "forum",
    };
    return { rows: [row, row], bytes: 1200, delivered: 2, cursor: null };
  },
};
const adapters = new Map([[adapter.format, adapter]]);

test("refresh isolates a failing brand without disclosing the database error", async (t) => {
  let next = 0;
  const log = t.mock.method(console, "warn", () => {});
  const pool = {
    query: async () => ({ rows: [{ actor: "a" }, { actor: "b" }] }),
    connect: async () => {
      next++;
      throw Object.assign(Error("private database text"),{code:next===1?"23514":"private database text"});
    },
  } as unknown as Pool;
  await refreshIngestion(pool);
  assert.equal(next, 2);
  assert.equal(log.mock.callCount(), 2);
  assert.match(JSON.stringify(log.mock.calls[0]!.arguments),/23514/);
  assert.match(JSON.stringify(log.mock.calls[1]!.arguments),/unknown/);
  assert.doesNotMatch(JSON.stringify(log.mock.calls.map((c) => c.arguments)), /private database text/);
});
test("layout alert reads without shared locks and fails closed on a database outage", async () => {
  const scope = { actor: "a", organization: "o", brand: "b" };
  const statements: string[] = [];
  const query = async (sql: string) => {
    statements.push(sql);
    return { rows: [] };
  };
  const pool = { query, connect: async () => ({ query, release() {} }) } as unknown as Pool;
  assert.equal(await ingestionAlert(pool, scope), false);
  assert.equal(statements.length, 1);
  assert.doesNotMatch(statements.join(" "), /FOR SHARE|FOR UPDATE|BEGIN/i);
  const fail = async () => {
    throw Error("offline");
  };
  assert.equal(await ingestionAlert({ query: fail, connect: fail } as unknown as Pool, scope), false);
});

test("only recognized network errors and SQLSTATE survive ingestion logging",()=>{
  for(const code of ["ECONNRESET","ETIMEDOUT","23514","EAI_AGAIN"])
    assert.equal(ingestionErrorCode({code,message:"private"}),code);
  for(const code of ["API_SECRET","ECONNRESET private","ETIMEDOUT\n","1234567"])
    assert.equal(ingestionErrorCode({code}),"unknown");
});

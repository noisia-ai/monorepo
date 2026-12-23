import assert from "node:assert/strict";
import { randomUUID, createHash } from "node:crypto";
import test from "node:test";
import pg from "pg";
import { seed } from "../../../infrastructure/db/migrations/signal-import-finalization.synthetic.fixture.ts";
import { withBrandContextSyntheticRollbackV1 } from "../../../infrastructure/db/migrations/signal-brand-context.rollback.fixture.ts";
import {
  approveBrandEngagementBriefV1,
  saveBrandEngagementBriefV1,
} from "../../../infrastructure/db/brand-engagements.ts";
import { setIngestion } from "../../../infrastructure/db/continuous-ingestion.ts";
import { scheduleConnectors } from "../../../infrastructure/db/signal-connectors.ts";
const url = new URL(process.env.DATABASE_URL);
assert.equal(url.hostname, "127.0.0.1");
assert.equal(url.pathname, "/journey_ci");
for (const flag of ["NOISIA_AGENT_SOURCES_ENABLED", "NOISIA_CONNECTORS_ENABLED", "NOISIA_CONNECTOR_TRAFFIC_ENABLED"])
  process.env[flag] = "true";
for (const scenario of [
  "client edit",
  "manual analyst",
  "daily X",
  "daily TikTok",
  "daily rejected",
  "daily draft",
  "12 months and comments",
])
  test("Brief · " + scenario, async () => {
    const pool = new pg.Pool({ connectionString: url.href, options: "-c search_path=public,extensions" });
    const client = await pool.connect();
    const account = randomUUID();
    try {
      await withBrandContextSyntheticRollbackV1({
        client,
        verify: async (db) => {
          assert.equal((await db.query("SELECT FROM signal_connector_accounts WHERE id=$1", [account])).rowCount, 0);
        },
        run: async ({ scoped: db, database }) => {
          const scope = await seed(db);
          const { workspace, organization, brand, actor } = scope;
          await db.query("UPDATE brands SET industry='Retail' WHERE id=$1", [brand]);
          await db.query(
            `INSERT INTO brand_os_profiles(organization_id,brand_id,name,status,version,metadata)
        VALUES($1,$2,'Synthetic','active',1,jsonb_build_object('snapshot_hash','sha256:'||repeat('0',64)))`,
            [organization, brand],
          );
          await db.query(
            `INSERT INTO signal_connector_accounts(id,provider,account_key,credential_fingerprint,active,
        cycle_start,cycle_end,request_limit,delivery_limit,byte_limit,window_limit,parallelism,page_micro_usd,tranche_micro_usd,tariff_revision)
        VALUES($1,'monid',$2,$3,true,now()-interval '1 day',now()+interval '30 days',100,10000,1000000000,100,2,1000,100000,1)`,
            [account, randomUUID(), createHash("sha256").update(account).digest("hex")],
          );
          const guest = randomUUID();
          await db.query(
            `INSERT INTO users(id,email,full_name,user_type,primary_role,organization_id,status)
        VALUES($1,$2,'Synthetic client','client','client_admin',$3,'active')`,
            [guest, guest + "@example.test", organization],
          );
          await db.query("INSERT INTO user_brand_access(user_id,brand_id,access_level) VALUES($1,$2,'admin')", [
            guest,
            brand,
          ]);
          const engagement = randomUUID(),
            revision = randomUUID();
          await db.query(
            `INSERT INTO brand_engagements(id,brand_id,kind,title,created_by_user_id)
        VALUES($1,$2,'brand_study','Synthetic engagement',$3)`,
            [engagement, brand, guest],
          );
          const options = {
            networks: [scenario === "daily X" ? "x" : "tiktok"],
            keywords: "Nube",
            history_months: ["m12"],
            comments: ["yes"],
            top_posts: "1",
            comments_per_post: "2",
          };
          const approval = {
            database,
            actor_user_id: guest,
            brand_id: brand,
            engagement_id: engagement,
            revision: 1,
            chat: true,
          };
          await db.query(
            `INSERT INTO brand_engagement_brief_revisions(id,engagement_id,revision,template_key,template_version,
        answers,content_digest,provenance,created_by_user_id) VALUES($1,$2,1,'synthetic',1,$3,'sha256:'||repeat('1',64),'human',$4)`,
            [revision, engagement, scenario === "client edit" ? { comments: ["no"] } : options, actor],
          );
          const denied = { status: 403, code: "comments_require_manager" };
          if (scenario === "client edit") {
            await assert.rejects(
              saveBrandEngagementBriefV1({
                ...approval,
                expected_title: "Synthetic engagement",
                template_key: "synthetic",
                template_version: 1,
                expected_revision: 1,
                answers: options,
                publicFields: Object.keys(options),
              }),
              denied,
            );
            return;
          }
          await assert.rejects(approveBrandEngagementBriefV1(approval), denied);
          if (scenario === "manual analyst") {
            await db.query("UPDATE users SET primary_role='analyst' WHERE id=$1", [actor]);
            await assert.rejects(
              approveBrandEngagementBriefV1({ ...approval, actor_user_id: actor, chat: false }),
              denied,
            );
            return;
          }
          const { setSourceLimit } = await import("../../../infrastructure/db/source-authority.ts");
          const { advanceSourcePlans, continueSourcePlan, sourcePanel } = await import(
            "../../../infrastructure/db/source-plans.ts"
          );
          const { dueConnectors, reserveConnector, settleConnector } = await import(
            "../../../infrastructure/db/signal-connectors.ts"
          );
          const { monidConnector } = await import("../../../services/workers/src/providers/monid.ts");
          // CI only. This USD 0.004 limit forces pause and Continue on the mock transport. It is not a product cap.
          assert.ok(await setSourceLimit(db, actor, organization, organization, 4000));
          await db.query("UPDATE users SET primary_role='insights_manager' WHERE id=$1", [actor]);
          await approveBrandEngagementBriefV1({ ...approval, actor_user_id: actor });
          const { state } = (await db.query("SELECT state FROM signal_source_plans WHERE revision_id=$1", [revision]))
            .rows[0];
          assert.equal(state.windows.length, 12);
          assert.equal(Date.parse(state.windows[0].until) - Date.parse(state.windows[11].from), 360 * 86400000);
          const parent = (id, activity) => ({
            aweme_info: {
              aweme_id: id,
              desc: "Nube",
              create_time: when / 1000,
              author: { unique_id: "synthetic" },
              statistics: { comment_count: activity },
              share_url: "https://www.tiktok.com/@synthetic/video/" + id,
            },
          });
          const when = Date.parse(state.windows[0].from) + 3600000;
          const sent = [];
          const adapter = monidConnector(account, {
            sleep: async () => {},
            send: async ({ init }) => {
              sent.push(JSON.parse(init.body));
              const output =
                sent.length === 1
                  ? { search_item_list: [parent("1", 1), parent("2", 30)] }
                  : {
                      data: {
                        comments: [1, 2, 3].map((n) => ({
                          commentId: "reply" + n,
                          text: "Nube",
                          region: "PE",
                          createdAt: when,
                          language: "es",
                        })),
                        nextCursor: "more",
                      },
                    };
              return Response.json({ runId: "simulated" + sent.length, cost: { value: "0.00038" }, output });
            },
          });
          if (scenario.startsWith("daily")) {
            const end = new Date(Date.now() - 12 * 3600000);
            await setIngestion(database, scope, true);
            await db.query(
              "UPDATE signal_connector_runs SET status='empty',until_at=$2 WHERE workspace_id=$1 AND status='queued'",
              [workspace, end],
            );
            await db.query(
              `UPDATE signal_source_plans SET state=jsonb_set(state,'{windows}',jsonb_build_array(
          state->'windows'->0 || jsonb_build_object('until',$2::text))) WHERE workspace_id=$1`,
              [workspace, end.toISOString()],
            );
            if (scenario === "daily draft") {
              await db.query(
                `INSERT INTO brand_engagement_brief_revisions(engagement_id,revision,template_key,template_version,
                answers,content_digest,provenance,created_by_user_id) VALUES($1,2,'synthetic',1,$2,'sha256:'||repeat('2',64),'human',$3)`,
                [engagement, { ...options, history_months: ["m1"], comments_per_post: "300" }, actor],
              );
              await scheduleConnectors(database);
              assert.deepEqual(await dueConnectors(database), []);
              assert.equal(sent.length, 0);
              return;
            }
            await scheduleConnectors(database);
            const job = (await dueConnectors(database))[0];
            assert.ok(job);
            if (scenario === "daily rejected") {
              const incompatible = {
                ...adapter,
                supports: (input) => !input.filters.comments && adapter.supports(input),
              };
              assert.equal(
                await reserveConnector(database, job, new Map([[adapter.format, incompatible]])),
                null,
                "an incompatible adapter must not silently remove approved comments",
              );
              assert.equal(sent.length, 0);
              return;
            }
            const held = await reserveConnector(database, job, new Map([[adapter.format, adapter]]));
            assert.ok(held, "unsupported comments must not block daily posts");
            assert.deepEqual(
              held.input.filters.comments,
              scenario === "daily X" ? undefined : { topPosts: 1, perPost: 2 },
            );
            assert.equal(sent.length, 0);
            return;
          }
          const id = (
            await db.query(
              "SELECT id FROM signal_connector_runs WHERE source_revision_id=$1 AND source_step->>'network'='tiktok'",
              [revision],
            )
          ).rows[0].id;
          const reserve = async () => {
            const job = (await dueConnectors(database)).find((j) => j.id === id);
            assert.ok(job);
            return reserveConnector(database, job, new Map([[adapter.format, adapter]]));
          };
          assert.equal(await reserve(), null);
          assert.equal(sent.length, 0);
          const paused = await sourcePanel(database, workspace, actor);
          assert.equal(paused.view.continueGrant, 1);
          await continueSourcePlan(database, { ...scope, engagement, revision: 1 }, revision, 1);
          const first = await reserve();
          assert.deepEqual(first.input.filters.comments, { topPosts: 1, perPost: 2 });
          assert.equal(first.input.from, state.windows[0].from);
          assert.equal(first.input.until, state.windows[0].until);
          const posts = await adapter.fetch(first.input);
          assert.deepEqual(sent[0].input.queryParams, { query: "Nube", date_posted: "last-3-months", trim: true });
          await settleConnector(database, first, { page: posts });
          await db.query("UPDATE signal_source_plans SET next_check=now() WHERE revision_id=$1", [revision]);
          await advanceSourcePlans(database);
          const next = await reserve();
          const replies = await adapter.fetch(next.input);
          assert.equal(sent[1].input.body.url, "https://www.tiktok.com/@synthetic/video/2");
          assert.equal(replies.rows.length, 2);
          assert.ok(replies.rows.every((row) => row.type === "comment" && row.thread === "2"));
          assert.equal(replies.cursor, null);
          await settleConnector(database, next, { page: replies });
        },
      });
    } finally {
      client.release();
      await pool.end();
    }
  });

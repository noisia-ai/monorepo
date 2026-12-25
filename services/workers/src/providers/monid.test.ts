import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import test from "node:test";
import type { ConnectorInput, ConnectorPage } from "@noisia/db";
import { monidConnector } from "./monid";

const key = "synthetic";
const from = "2026-12-01T00:00:00Z",
  until = "2026-12-02T00:00:00Z";
const date = "2026-12-01T12:00:00Z";
const input: ConnectorInput = {
  provider: "monid",
  format: "monid-v1",
  syntax: "keyword-v1",
  query: "synthetic",
  project: "x",
  filters: {},
  fingerprint: createHash("sha256").update(key).digest("hex"),
  enterprise: false,
  from,
  until,
  publishedFrom: from,
  publishedUntil: until,
  windowAnchor: "2026-12-02T01:00:00Z",
  axis: "publishedAt",
  cursor: null,
};
const tweet = (id: string, next_page_token?: string) => ({
  tweet_id: id,
  full_text: "Synthetic text " + id,
  created_at: date,
  author_username: "invented",
  favorite_count: 5,
  lang: "es",
  next_page_token,
});
const done = (output: unknown, value: string | number = "0.000792") =>
  [200, { status: "COMPLETED", output, cost: { value } }] as const;
const outage = [503, { error: "down", cost: { value: 0 } }] as const;
const x = (...results: ReturnType<typeof tweet>[]) => done({ results });
function mock(...responses: (readonly [number, unknown])[]) {
  const requests: { url: URL; init: RequestInit }[] = [],
    waits: number[] = [];
  const adapter = monidConnector(key, {
    send: async (request) => {
      requests.push(request);
      const r = responses.shift();
      assert.ok(r, "unexpected transport");
      return Response.json(r[1], { status: r[0] });
    },
    sleep: async (ms) => {
      waits.push(ms);
    },
  });
  const bodies = () => requests.map((r) => JSON.parse(String(r.init.body)));
  async function run(patch: Partial<ConnectorInput> = {}) {
    const pages: ConnectorPage[] = [];
    let cursor: string | null = null;
    do {
      const p: ConnectorPage = await adapter.fetch({ ...input, ...patch, cursor });
      pages.push(p);
      cursor = p.cursor;
    } while (cursor);
    return { pages, rows: pages.flatMap((p) => p.rows) };
  }
  return { run, requests, waits, bodies, adapter };
}

test("202 polls the same run with increasing waits, one POST and one receipt", async () => {
  const m = mock([202, { runId: "mock-1" }], [200, { status: "RUNNING" }], x(tweet("1")));
  const { rows, pages } = await m.run();
  assert.equal(rows[0]?.author, "invented");
  assert.deepEqual(
    m.requests.map((r) => r.url.pathname),
    ["/v1/run", "/v1/runs/mock-1", "/v1/runs/mock-1"],
  );
  assert.ok(m.waits[1]! > m.waits[0]!);
  assert.equal(pages.length, 1);
  for (const { init, url } of m.requests) {
    assert.equal(url.origin, "https://api.monid.ai");
    assert.equal(new Headers(init.headers).get("authorization"), "Bearer " + key);
    assert.equal(init.redirect, "error");
  }
});
test("large download uses only the signed host and never forwards the credential", async () => {
  const m = mock(done({ data: { download_link: "https://sfs.monid.ai/synthetic" } }), [
    200,
    { results: [tweet("1")], padding: "x".repeat(270000) },
  ]);
  const { rows, pages } = await m.run();
  assert.equal(rows.length, 1);
  assert.ok(pages[0]!.bytes > 262144);
  assert.equal(new Headers(m.requests[1]!.init.headers).has("authorization"), false);
  assert.equal(m.requests[1]!.init.redirect, "error");
  const bad = mock(done({ data: { download_link: "https://sfs.monid.ai.example.test/f" } }));
  await assert.rejects(bad.run(), { microUsd: "792" });
  assert.equal(bad.requests.length, 1);
});
test("503 and 429 are separate reservations with 20–25 s backoff before fallback", async () => {
  const m = mock(outage, [429, {}], done([{ id: "2", createdAt: date, text: "Synthetic fallback" }]));
  const { pages, rows } = await m.run();
  assert.deepEqual(
    m.bodies().map((b) => b.provider),
    ["everyinfra", "everyinfra", "apify"],
  );
  assert.deepEqual(
    pages.map((p) => p.retryAfterSeconds),
    [20, 25, undefined],
  );
  assert.equal(rows.length, 1);
});
test("repeated IDs are removed across pages while deliveries and nested tokens survive", async () => {
  const m = mock(x(tweet("1", "next"), tweet("1")), x(tweet("1"), tweet("2")));
  const { pages, rows } = await m.run();
  assert.equal(m.bodies()[1].input.body.page_token, "next");
  assert.deepEqual(
    rows.map((r) => r.id),
    ["1", "2"],
  );
  assert.deepEqual(
    pages.map((p) => p.delivered),
    [2, 2],
  );
});
test("two consecutive dry pages stop even with new tokens", async () => {
  const m = mock(x(tweet("1", "a")), x(tweet("1", "b")), x(tweet("1", "c")));
  assert.equal((await m.run()).rows.length, 1);
  assert.equal(m.requests.length, 3);
});
const video = (id: string, comments: number) => ({
  aweme_info: {
    aweme_id: id,
    desc: "Synthetic video",
    create_time: Date.parse(date) / 1000,
    author: { unique_id: "synthetic" },
    statistics: { comment_count: comments, digg_count: 3, play_count: 5, share_count: 2 },
    share_url: "https://www.tiktok.com/@synthetic/video/" + id,
  },
});
const videos = done({ search_item_list: [video("1", 1), video("2", 5)], has_more: true, cursor: 20 });
const tail = done({ search_item_list: [video("3", 28)] });
test("comments default off, top N across the run, at most M per parent, region preserved", async () => {
  const no = mock(videos, tail);
  assert.equal((await no.run({ project: "tiktok" })).rows.length, 3);
  const replies = (id: string) =>
    done({
      data: {
        comments: [1, 2].map((n) => ({
          commentId: id + n,
          text: "ok",
          region: "PE",
          createdAt: Date.parse(date),
          language: "es",
          likeCount: 0,
        })),
        nextCursor: "more",
      },
    });
  const m = mock(videos, tail, replies("a"), replies("b"));
  const { rows } = await m.run({ project: "tiktok", filters: { comments: { topPosts: 2, perPost: 1 } } });
  assert.equal(m.bodies()[1].input.queryParams.cursor, 20);
  assert.deepEqual(
    m
      .bodies()
      .slice(2)
      .map((b) => b.input.body.url.split("/").pop()),
    ["3", "2"],
  );
  assert.deepEqual(
    rows.slice(3).map((r) => [r.type, r.thread, r.country, r.likes]),
    [
      ["comment", "3", "PE", 0],
      ["comment", "2", "PE", 0],
    ],
  );
  assert.equal(rows[0]?.shares, 2);
});
test("the receipt uses reported cost.value in microUSD", async () => {
  assert.equal((await mock(x(tweet("1"))).run()).pages[0]?.microUsd, "792");
  await assert.rejects(mock([200, { output: { results: [] } }]).run(), { kind: "uncertain" });
});
test("Apify noResults still carries a nonzero receipt", async () => {
  const { pages, rows } = await mock(outage, outage, done([{ noResults: true }], 0.00038)).run();
  assert.equal(rows.length, 0);
  assert.equal(pages[2]?.delivered, 0);
  assert.equal(pages[2]?.microUsd, "380");
});

test("Instagram uses a hashtag, stops at old posts and scopes first-level comments to the parent URL", async () => {
  const url = "https://example.test/post/ig";
  const m = mock(
    done({
      data: {
        items: [
          {
            post_id: "ig",
            caption: "Synthetic",
            taken_at: Date.parse(date) / 1000,
            url,
            owner: { username: "ig_owner" },
          },
        ],
        nextCursor: "ig-2",
      },
    }),
    done({ data: { items: [{ post_id: "old", timestamp: "2024-01-01" }], nextCursor: "ig-3" } }),
    done({ data: { comments: [{ comment_id: "reply", text: "ok", posted_at: date }] } }),
  );
  const { rows } = await m.run({
    project: "instagram",
    query: "#synthetic",
    filters: { comments: { topPosts: 1, perPost: 5 } },
  });
  assert.equal(rows[0]?.author, "ig_owner");
  assert.equal(rows[1]?.thread, "ig");
  assert.deepEqual(
    m.bodies().map((r) => r.input.body),
    [{ hashtag: "synthetic" }, { hashtag: "synthetic", cursor: "ig-2" }, { url }],
  );
});
test("Facebook pages by week and chooses posts across windows before comment calls", async () => {
  const until = "2026-12-11T00:00:00Z";
  const post = (id: string, commentCount: number, posted_at: string) =>
    done({ data: { posts: [{ id, posted_at, text: id, commentCount, url: "https://example.test/" + id }] } });
  const m = mock(post("a", 4, date), post("b", 15, "2026-12-10T00:00:00Z"), done({ data: { comments: [] } }));
  await m.run({
    project: "facebook",
    until,
    publishedUntil: until,
    windowAnchor: until,
    filters: { comments: { topPosts: 1, perPost: 1 } },
  });
  const b = m.bodies();
  assert.deepEqual(
    b.slice(0, 2).map((r) => [r.input.body.startDate, r.input.body.endDate]),
    [
      ["2026-12-01", "2026-12-07"],
      ["2026-12-08", "2026-12-10"],
    ],
  );
  assert.deepEqual(b[2].input.body, { url: "https://example.test/b", route: "scrapecreators" });
});
test("YouTube dates use the frozen clock and comments use video IDs", async () => {
  const m = mock(
    done({ videos: [{ video_id: "vid", title: "Synthetic", channel: "Sample", published: "hace 1 mes" }] }),
    done({ comments: [{ comment_id: "reply", text: "ok", published: "2 days ago" }], next_cursor: "r2" }),
    done({ comments: [] }),
  );
  const from = "2026-11-01T00:00:00Z";
  const { rows } = await m.run({
    project: "youtube",
    from,
    publishedFrom: from,
    filters: { comments: { topPosts: 1, perPost: 10 } },
  });
  assert.equal(rows[0]?.published, "2026-11-02T01:00:00.000Z");
  assert.equal(rows[1]?.published, "2026-11-30T01:00:00.000Z");
  assert.deepEqual(m.bodies()[1].input.body, { video: "vid", limit: 10 });
  assert.deepEqual(m.bodies()[2].input.body, { video: "vid", limit: 9, cursor: "r2" });
});
test("Maps discovers places then requests at most 100 newest reviews once per unique place", async () => {
  const m = mock(
    done({ places: [{ place_id: "pl" }, { place_id: "pl" }] }),
    done({ reviews: [{ review_id: "rv", date, rating: 4, text: "Synthetic review" }], next_cursor: "ignored" }),
  );
  const { rows } = await m.run({ project: "maps", filters: { location: "Synthetic City" } });
  assert.equal(rows[0]?.rating, 4);
  assert.deepEqual(m.bodies()[1].input.body, { place: "pl", limit: 100, sort: "newest" });
});
test("news fallback uses date operators without a country filter and takes URL identity", async () => {
  const m = mock(
    outage,
    outage,
    done({ articles: [{ title: "News", source: "Synthetic", url: "https://example.test/n", published_date: date }] }),
  );
  const { rows } = await m.run({ project: "news" });
  assert.equal(rows[0]?.id, "https://example.test/n");
  assert.deepEqual(m.bodies()[2].input.queryParams, { q: "synthetic after:2026-12-01 before:2026-12-02", limit: 100 });
});
test("a lost async response expires without buying the page again", async () => {
  const m = mock([202, { runId: "mock" }], ...Array.from({ length: 40 }, () => [200, { status: "PENDING" }] as const));
  await assert.rejects(m.run(), { kind: "uncertain" });
  assert.equal(m.requests.filter((r) => r.init.method === "POST").length, 1);
  assert.ok(m.waits.reduce((a, b) => a + b, 0) <= 330000);
});
test("fingerprint, recipe, range and comment approvals fail closed before dispatch", async () => {
  const m = mock();
  for (const patch of [
    { fingerprint: "other" },
    { project: "constructor" },
    { project: "unknown" },
    { until: from },
    { project: "instagram", query: "two words" },
    { filters: { country: "MX" } },
    { filters: { comments: { topPosts: 1, perPost: 1 } } },
    { project: "tiktok", filters: { comments: { topPosts: 0, perPost: 2 } } },
  ]) {
    await assert.rejects(m.run(patch), { kind: "rejected" });
  }
  assert.equal(m.requests.length, 0);
});

test("transient poll failures wait at least 20 seconds and cannot resubmit a paid run", async () => {
  const m = mock([202, { runId: "pending" }], outage, x(tweet("ok")));
  const { pages } = await m.run();
  assert.equal(pages.length, 1);
  assert.deepEqual(m.waits, [1000, 20000]);
});
test("provider failure in a completed HTTP exchange retries only an explicit 503", async () => {
  const m = mock([200, { status: "FAILED", error: { statusCode: 503 }, cost: { value: 0 } }], x(tweet("ok")));
  const { pages } = await m.run();
  assert.equal(pages[0]?.retryAfterSeconds, 20);
  assert.equal(pages[1]?.microUsd, "792");
});
test("a charged invalid result is accounted for even if the page cannot be imported", async () => {
  const m = mock(done({ results: [{ id: "bad", text: "undated" }] }));
  await assert.rejects(m.run(), { kind: "uncertain", microUsd: "792" });
  assert.equal(m.requests.length, 1);
});
test("TikTok switches both providers without recycling their pagination tokens", async () => {
  const m = mock(
    videos,
    outage,
    outage,
    done({
      data: [
        {
          id: "4",
          text: "Invented",
          createTime: Date.parse(date),
          stats: { comments: 20 },
          url: "https://example.test/t/4",
        },
      ],
      has_more: false,
    }),
    outage,
    outage,
    done({ items: [{ id: "c", text: "hello", timestamp: date }] }),
  );
  const { rows } = await m.run({ project: "tiktok", filters: { comments: { topPosts: 1, perPost: 1 } } });
  assert.equal(rows[3]?.thread, "4");
  assert.equal(m.bodies()[3].provider, "unlimitedscrapers");
  assert.equal(m.bodies()[3].input.queryParams.cursor, undefined);
  assert.equal(m.bodies()[6].provider, "everyinfra");
});

test("839.1 paid mixed page keeps valid rows, decimal epochs and UTC dates, including over 500 results", async () => {
  const items = Array.from({ length: 501 }, (_, n) => tweet(String(n)));
  const m = mock(
    done({
      results: [
        ...items,
        { created_at: date },
        { id: "bad", date: "unknown" },
        { id: "utc", date: "2026-12-01T12:00:00" },
        { id: "decimal", timestamp: Date.parse(date) / 1000 + 0.125 },
        { id: "relative", published: "yesterday" },
      ],
    }),
  );
  const p = await m.adapter.fetch(input);
  assert.equal(p.skipped, 2);
  assert.equal(p.rows.length, 504);
  assert.deepEqual(
    p.rows.slice(-3).map((r) => r.published),
    ["2026-12-01T12:00:00.000Z", "2026-12-01T12:00:00.125Z", "2026-12-01T01:00:00.000Z"],
  );
  assert.equal(p.microUsd, "792");
  const places = mock(done({ places: [{ place_id: "ok" }, {}] }), done({ reviews: [] }));
  assert.equal((await places.run({ project: "maps", filters: { location: "Example" } })).pages[0]?.skipped, 1);
});

test("839.2 commit runId before polling, recover timeout and 5xx by GET only", async () => {
  for (const status of [202, 502, 503]) {
    const m = mock(
      [status, { runId: "paid" }],
      ...(status === 202 ? Array.from({ length: 40 }, () => [200, { status: "RUNNING" }] as const) : []),
    );
    let recovery: ConnectorInput["recovery"];
    await assert.rejects(
      m.adapter.fetch({
        ...input,
        checkpoint: async (c) => {
          assert.equal(m.waits.length, 0);
          recovery = c;
        },
      }),
      { kind: "uncertain" },
    );
    assert.equal(recovery?.runId, "paid");
    const restarted = mock(x(tweet("ok")));
    const page = await restarted.adapter.fetch({ ...input, recovery });
    assert.equal(page.rows.length, 1);
    assert.deepEqual(
      restarted.requests.map((r) => [r.init.method, r.url.pathname]),
      [["GET", "/v1/runs/paid"]],
    );
    const gone = mock([404, {}]);
    await assert.rejects(gone.adapter.fetch({ ...input, recovery }), { kind: "missing_run" });
  }
});
test("839.3 paid download interrupted then recovered for free with the same cost", async () => {
  const m = mock(
    [
      200,
      { runId: "large", output: { data: { download_link: "https://sfs.monid.ai/one" } }, cost: { value: "0.004" } },
    ],
    [502, {}],
  );
  let recovery: ConnectorInput["recovery"];
  await assert.rejects(
    m.adapter.fetch({
      ...input,
      checkpoint: async (c) => {
        recovery = c;
      },
    }),
    { kind: "uncertain" },
  );
  assert.equal(recovery?.runId, "large");
  const next = mock(
    [200, { status: "COMPLETED", output: { data: { download_link: "https://sfs.monid.ai/two" } } }],
    [200, { results: [tweet("ok")] }],
  );
  const page = await next.adapter.fetch({ ...input, recovery });
  assert.equal(page.microUsd, "4000");
  assert.equal(page.rows.length, 1);
  assert.deepEqual(
    next.requests.map((r) => r.init.method),
    ["GET", "GET"],
  );
});
test("839.4 fractional microdollars round up without penalizing exact prices", async () => {
  for (const [value, expected] of [
    ["0.00000001", "1"],
    [1.1e-6, "2"],
    ["0.0002490000", "249"],
    ["0.000249000000001", "250"],
  ] as const) {
    assert.equal((await mock(done([], value)).adapter.fetch(input)).microUsd, expected);
  }
});
test("839.5 reserve the most expensive applicable recipe and flag an overrun", async () => {
  const a = mock().adapter;
  assert.equal(a.reserveMicroUsd!(input), "76000");
  assert.equal(a.reserveMicroUsd!({ ...input, project: "tiktok" }), "7200");
  const { connectorReceiptOutcome } = await import("../../../../infrastructure/db/signal-connector-contract");
  assert.equal(connectorReceiptOutcome("received", "7201", "7200"), "over_reservation");
  assert.equal(connectorReceiptOutcome("received", "7200", "7200"), "received");
});
test("839.6 cursor retains only the latest page of IDs", async () => {
  const m = mock(x(tweet("a", "1")), x(tweet("a"), tweet("b", "2")), x(tweet("c", "3")), x());
  const { pages } = await m.run();
  assert.deepEqual(JSON.parse(pages[2]!.cursor!).seen, ["c"]);
});
test("839.7 bound both comment parameters before a paid request", () => {
  const valid = (topPosts: number, perPost: number) =>
    mock().adapter.supports({ ...input, project: "tiktok", filters: { comments: { topPosts, perPost } } });
  assert.ok(valid(50, 500));
  assert.equal(valid(51, 500), false);
  assert.equal(valid(50, 501), false);
});
test("839.8 YouTube stops paging when the whole page predates the window", async () => {
  const m = mock(done({ videos: [{ video_id: "old", published: "Streamed 2 weeks ago" }], next_cursor: "old" }));
  assert.equal((await m.run({ project: "youtube" })).rows.length, 0);
  assert.equal(m.requests.length, 1);
});
test("839.3 inline paid responses survive a restart without a second HTTP exchange", async () => {
  let recovery: ConnectorInput["recovery"];
  const attempt = { workspace_id: randomUUID(), execution_id: randomUUID() };
  let bytes: Buffer;
  let sends = 0;
  const adapter = () =>
    monidConnector(key, {
      async send() {
        sends++;
        return Response.json(x(tweet("one"))[1]);
      },
      sleep: async () => {},
      storage: {
        async put({ workspace_id, execution_id, file, sha256, size_bytes, media_type }) {
          assert.deepEqual({ workspace_id, execution_id }, attempt);
          bytes = await readFile(file);
          return { storage_key: "synthetic", sha256, size_bytes, media_type };
        },
        async get({ workspace_id, execution_id, destination }) {
          assert.deepEqual({ workspace_id, execution_id }, attempt);
          await writeFile(destination, bytes);
        },
      },
    });
  const first = await adapter().fetch({
    ...input,
    attempt,
    checkpoint: async (c) => {
      recovery = c;
    },
  });
  assert.ok(JSON.stringify(recovery).length < 1024);
  assert.doesNotMatch(JSON.stringify(recovery), /Synthetic text|output/);
  const replay = await adapter().fetch({ ...input, attempt, recovery });
  bytes = Buffer.from("{}");
  await assert.rejects(adapter().fetch({ ...input, attempt, recovery }), { kind: "uncertain" });
  assert.equal(sends, 1);
  assert.deepEqual(first.rows, replay.rows);
  assert.equal(replay.microUsd, "792");
});

test("an unfamiliar wrapper keeps recognizable paid rows and counts rejects", async () => {
  const page = await mock(
    done({ data: { unexpected: { entries: [tweet("saved"), null, { bad: true }] } } }),
  ).adapter.fetch(input);
  assert.deepEqual(
    page.rows.map((r) => r.id),
    ["saved"],
  );
  assert.equal(page.skipped, 2);
  assert.equal(page.delivered, 3);
  await assert.rejects(mock(done({ unknown: [{ bad: true }] })).adapter.fetch(input), { kind: "uncertain" });
});
import {candidate,collection,decide,latest,nextSteps,stepFor,summarize,vocabulary,type Capture} from "@noisia/db/source-discovery";
import {SIGNAL_PROCESSING_ACTIONS_V1} from "@noisia/db/signal-processing-policy";

test("approved brief, four first pages, latest batch, incremental processing, tested expansion and history",async()=>{
 const brief=collection({networks:["tiktok","instagram","youtube","facebook"],keywords:"Nube"},"Example","es-MX");
 assert.equal(brief.months,3);
 const windows=Array.from({length:brief.months},(_,i)=>({from:new Date(Date.UTC(2026,11-i,1)).toISOString(),
   until:new Date(Date.UTC(2026,12-i,1)).toISOString()}));
 const plan={...brief,windows};
 const runs:Capture[]=[],published:string[]=[];
 const motor=(rows:ConnectorPage["rows"])=>{
   assert.ok(rows.length);
   for(const action of ["topic_fit_incremental","topic_interpretation_incremental"] as const){
     assert.ok(SIGNAL_PROCESSING_ACTIONS_V1.includes(action));published.push(action);
   }
   return rows.map(row=>({...row,relevance:"relevant"}));
 };
 for(let n=0;n<12;n++){
  const steps=nextSteps(plan,runs);
  if(!steps.length)break;
  if(n===0)assert.equal(steps.filter(s=>s.probe==="initial").length,4);
  if(n===1)assert.equal(steps[0]!.probe,"candidate");
  for(const step of steps){
   const c=plan.channels.find(ch=>ch.network===step.network)!;
   assert.equal(step.comments,undefined);
   const stamp=Date.parse(step.from)+3600000;
   const items=[1,2,3,4,5].map(id=>({id:step.network+id,createdAt:stamp,lang:"es",region:"PE",
    text:"Nube "+(c.network==="tiktok"?"#Amanecer ":"")+id}));
   const m=mock(...Array.from({length:5},()=>done({data:items})));
   const {rows}=await m.run({...step,project:c.network,query:step.term,windowAnchor:"2027-01-01T12:00:00Z",
     publishedFrom:step.from,publishedUntil:step.until});
   const summary=summarize(rows,c.versions[0]!.terms);
   assert.equal(summary.fresh,5);assert.equal(summary.country,"PE");assert.equal(summary.language,"es");
   if(step.probe)assert.equal(decide(c,summary,step.probe==="candidate"?step.term:undefined),"continue");
   const run={id:String(runs.length),step,status:"accepted",reason:null,summary};
   runs.push(run);
   const prepared=motor(rows);
   for(const term of vocabulary(prepared,[{text:"otros asuntos"}],latest(c).terms).include)candidate(c,term.term,"cooccurrence");
  }
 }
 assert.equal(runs.length,15);
 assert.deepEqual(runs.slice(0,4).map(r=>r.step.probe),Array(4).fill("initial"));
 assert.equal(runs[4]!.step.term,"#amanecer");
 assert.deepEqual(latest(plan.channels[0]!).terms,["Nube","#amanecer"]);
 assert.deepEqual(runs.map(r=>r.step.from),windows.flatMap(w=>Array(5).fill(w.from)));
 assert.equal(published.length,30);
});

test("approved N and M govern the paid pages and keep the reply attached",async()=>{
 const config=collection({networks:["tiktok"],comments:["yes"],top_posts:"1",comments_per_post:"1"},"Example","es-MX");
 const step=stepFor({...config,windows:[{from,until}]},config.channels[0]!,{from,until},"Example","initial");
 const m=mock(videos,tail,done({data:{comments:[1,2].map(i=>({commentId:"c"+i,text:"reply",createdAt:Date.parse(date)}))}}));
 const {rows}=await m.run({project:step.network,filters:{comments:step.comments}});
 assert.deepEqual(rows.filter(row=>row.type==="comment").map(row=>row.thread),["3"]);
 assert.equal(m.requests.length,3);
 assert.throws(()=>collection({comments:["yes"],top_posts:"51",comments_per_post:"1"},"Example","en-US"));
});

test("a dry probe changes to the actual fallback provider",async()=>{
 const c=collection({networks:["x"]},"Example","en-US").channels[0]!;
 const primary=mock(x());
 const {rows}=await primary.run();
 assert.equal(decide(c,summarize(rows,["Example"])),"retry");
 const fallback=mock(x(tweet("ok")));
 await fallback.run({backup:latest(c).backup});
 assert.equal(fallback.bodies()[0].provider,"apify");
});

test("historical windows replay an identical page locally, retaining older rows without a second POST",async()=>{
 const m=mock(done({data:[{id:"old",text:"November",createdAt:"2026-11-20T10:00:00Z"},
   {id:"current",text:"December",createdAt:date}]}));
 const current={...input,project:"youtube",cacheable:true};
 const previous={...current,from:"2026-11-01T00:00:00Z",until:from,publishedFrom:"2026-11-01T00:00:00Z"};
 const first=await m.adapter.fetch(current);
 assert.deepEqual(first.rows.map(r=>r.id),["current"]);
 assert.ok(first.archive,"The first page must retain rows for older windows");
 assert.equal(m.adapter.requestKey!(current),m.adapter.requestKey!(previous));
 assert.notEqual(m.adapter.requestKey!(current),m.adapter.requestKey!({...previous,query:"other"}));
 const second=await m.adapter.fetch({...previous,replay:first.archive});
 assert.deepEqual(second.rows.map(r=>r.id),["old"]);
 assert.equal(second.microUsd,"0");
 assert.equal(m.requests.length,1);
});

test("Monid retention deletes only output parts and manifest of the settled attempt",async()=>{
 const {createWorkspaceEngineStorageV1}=await import("../workers/signal-workspace-engine-storage");
 const sent:string[][]=[];
 const storage=createWorkspaceEngineStorageV1({url:"https://storage.invalid",service_role_key:"fake",fetch:async(_,init)=>{
   assert.equal(init?.method,"DELETE");
   sent.push(JSON.parse(String(init?.body)).prefixes);
   return Response.json([]);
 }});
 const workspace_id=randomUUID(),execution_id=randomUUID(),sha256="sha256:"+"a".repeat(64);
 const prefix="workspace-engine/"+workspace_id+"/"+execution_id+"/output.json."+sha256.slice(7);
 await storage.deleteMonidOutput!({workspace_id,execution_id,sha256,size_bytes:12});
 assert.deepEqual(sent,[[prefix+".part-000000",prefix+".parts.json"]]);
});

test("a mixed homonym is excluded even when it occurs more often with the brand", () => {
  const rows = [
    {text:"Nube #Alba #Mercurio"}, {text:"Nube #Alba #Mercurio"},
    {text:"Nube #Mercurio"}, {text:"Planeta #Mercurio",relevance:"irrelevant"},
    {text:"#Mercurio en astrología",relevance:"irrelevant"}
  ];
  const terms = vocabulary(rows,[],["Nube"]);
  assert.deepEqual(terms.include.map(x=>x.term),["#alba"]);
  assert.ok(terms.exclude.some(x=>x.term==="#mercurio"));
});

test("a late vocabulary trial cannot undo a human restoration or consume another retry", async () => {
  const {revert,changeRecipe}=await import("@noisia/db/source-discovery");
  const plan={...collection({networks:["tiktok"],keywords:"Nube"},"Nube","es"),windows:[{from,until}]};
  const c=plan.channels[0]!;
  changeRecipe(c,true,"manual");
  assert.ok(candidate(c,"Alba","cooccurrence 4/0"));
  const trial=stepFor(plan,c,plan.windows[0]!,"Alba","candidate");
  revert(c,1,2);
  assert.equal(decide(c,{fresh:8,relevant:8,texts:[]},"Alba",trial.reason,trial.version),"reject");
  assert.deepEqual(latest(c).terms,["Nube"]);
  assert.ok(!nextSteps(plan,[{id:"late",status:"failed",reason:"transport",step:trial}]).some(s=>s.term==="Alba"));
});

test("market language follows primary and backup searches without narrowing country", async () => {
  const { prepareRequest } = await import("./monid-recipes");
  const market = { ...input, language: "es" };
  const body = (project: string, backup = false) => {
    const params = prepareRequest({ ...market, project, backup }).body.input;
    return (params.body ?? params.queryParams)!;
  };
  assert.equal(body("x").keyword, "synthetic lang:es since:2026-12-01 until:2026-12-02");
  assert.equal(body("x", true).tweetLanguage, "es");
  assert.equal(body("news").language, "es");
  assert.equal(body("news", true).hl, "es");
  for (const network of ["x", "news", "tiktok", "instagram", "facebook", "youtube", "maps"]) {
    for (const backup of [false, true]) {
      if (backup && ["facebook", "youtube", "maps"].includes(network)) continue;
      assert.doesNotMatch(JSON.stringify(body(network, backup)), /country|region|"gl"|place_country/iu);
    }
  }
  const { adapter } = mock();
  assert.notEqual(adapter.requestKey!(market), adapter.requestKey!({ ...market, language: "fr" }));
  assert.equal(adapter.supports({ ...market, language: "es place_country:MX" }), false);
});

test("Monid labels use provider language, text and geographic evidence only", async () => {
  const { normalizeMonid } = await import("./monid-normalize");
  const text = "La comida estuvo deliciosa y el servicio fue excelente";
  for (const [platform, fields, language, country] of [
    ["x", { lang: "en-US", user: { legacy: { location: "Madrid, España" } } }, "en", "ES"],
    ["x", { place: { country_code: "ar" }, author: { location: "México" } }, "es", "AR"],
    ["x", { author: { location: "somewhere on earth" }, lang: "und" }, "es", undefined],
    ["facebook", { page: { location: { country: "United States" } } }, "es", "US"],
    ["news", { publisher: { countryCode: "mx" }, language: "Spanish" }, "es", "MX"],
    ["news", { source: { country: "Portugal" }, text: "This is a great restaurant with excellent food" }, "en", "PT"],
    ["instagram", { location: { address: { country: "México" } } }, "es", "MX"],
    ["youtube", { channel: { country: "Japan" }, defaultAudioLanguage: "ja" }, "ja", "JP"],
    ["tiktok", { author_region: "BR", comment_language: "pt-BR" }, "pt", "BR"],
    ["maps", { text: "👍", region: "unknown", country: "ZZ" }, undefined, undefined],
    ["x", { place: { full_name: "Lima, Perú" } }, "es", "PE"],
    ["x", { author: { location: { location: "Paris, France" } } }, "es", "FR"],
    ["facebook", { page_country_code: "CO" }, "es", "CO"],
    ["news", { "source country": "Chile" }, "es", "CL"],
    ["x", { lang: "zh-Hant", author: { location: "Portland, OR" } }, "zh", undefined],
  ] satisfies [string, Record<string, unknown>, string | undefined, string | undefined][]) {
    const row = normalizeMonid({ id: "fixture", date, text, ...fields }, platform, Date.parse(until))!;
    assert.deepEqual([row.language, row.country], [language, country], platform);
  }
});

test("Maps keeps place country through replay, independently of the search location", async () => {
  const m = mock(
    done({ places: [{ place_id: "p", country_code: "ES" }, { place_id: "q" }] }),
    done({ reviews: [{ review_id: "a", date, text: "La comida estuvo deliciosa y el servicio fue excelente" }] }),
    done({ reviews: [{ review_id: "b", date, text: "La comida estuvo deliciosa y el servicio fue excelente" }] }),
  );
  const opts = { ...input, project: "maps", cacheable: true, filters: { location: "México" } };
  const { pages, rows } = await m.run(opts);
  assert.deepEqual(rows.map(r => [r.language, r.country]), [["es", "ES"], ["es", undefined]]);
  const replay = await m.adapter.fetch({ ...opts, replay: pages[0]!.archive });
  assert.equal(replay.cursor, pages[0]!.cursor);
  const old = await m.adapter.fetch({ ...input, replay: { rows: [{ ...rows[0]!, language: undefined }] } });
  assert.equal(old.rows[0]?.language, "es");
});

test("a deferred Maps place cannot repeat the other reviews", async () => {
  const m = mock(
    done({ places: [{ place_id: "a" }, { place_id: "b" }, { place_id: "c" }] }),
    ...["b", "c", "a"].map(id => done({ reviews: [{ review_id: id, date, text: "Synthetic " + id }] })),
  );
  const opts = { ...input, project: "maps", filters: { location: "Synthetic" } };
  const places = await m.adapter.fetch(opts);
  const split = m.adapter.splitCursor!({ ...opts, cursor: places.cursor });
  const second = await m.adapter.fetch({ ...opts, cursor: split.next });
  const third = await m.adapter.fetch({ ...opts, cursor: second.cursor });
  assert.equal(third.cursor, null);
  const first = await m.adapter.fetch({ ...opts, cursor: split.deferred });
  assert.equal(first.cursor, null);
  assert.deepEqual(m.bodies().slice(1).map(b => b.input.body.place), ["b", "c", "a"]);
});

test("synthetic market mix: 4098 worldwide rows, actual query and returned labels by network", async () => {
  const { samplingLanguage } = await import("@noisia/db/source-market");
  const language = samplingLanguage("México", "en-US");
  const counts = { es: 590, en: 1650, ja: 302, zh: 185, pt: 117, id: 78, fr: 77, de: 365 };
  const languages = Object.entries(counts).flatMap(([lang, n]) => Array<string>(n).fill(lang));
  const networks = { x: 3364, facebook: 388, news: 190, instagram: 141, youtube: 15 };
  assert.equal(languages.length, networks.x);
  assert.equal(Object.values(networks).reduce((sum, n) => sum + n, 0), 4098);
  const measured: Record<string, number[]> = {};
  for (const [project, total] of Object.entries(networks)) {
    const fixture = Array.from({ length: total }, (_, i) => {
      const country = i === 0 ? undefined : ["MX", "AR", "US", "ES"][i % 4];
      return {
        id: String(i), date, lang: project === "x" ? languages[i] : undefined,
        text: project === "facebook" && i === 1 ? "This is a great restaurant with excellent food"
          : "La comida estuvo deliciosa y el servicio fue excelente",
        ...({
          x: { author: { location: country } }, facebook: { page: { country } },
          news: { source: { country } }, instagram: { location: { country_code: country } },
          youtube: { channel: { country } },
        }[project]),
      };
    });
    const requests: Record<string, string>[] = [];
    const adapter = monidConnector(key, {
      sleep: async () => {},
      send: async ({ init }) => {
        const args = JSON.parse(String(init.body)).input.body;
        requests.push(args);
        // Only the simulated search service filters. A reply in another language must survive ingestion.
        const filter = /\blang:([a-z]{2})\b/u.exec(args.keyword ?? "")?.[1];
        const results = filter ? fixture.filter(row => row.lang === filter) : fixture;
        return Response.json({ status: "COMPLETED", output: { results }, cost: { value: 0 } });
      },
    });
    const { rows } = await adapter.fetch({ ...input, project, language });
    measured[project] = [rows.length, rows.filter(r => r.language === "es").length,
      rows.filter(r => r.language).length, rows.filter(r => r.country).length];
    assert.equal(requests.length, 1);
    assert.doesNotMatch(JSON.stringify(requests), /country|region|"gl"/u);
    if (project === "x") assert.match(requests[0]!.keyword!, / lang:es /u);
    if (project === "news") assert.equal(requests[0]!.language, "es");
    assert.deepEqual(new Set(rows.map(r => r.country)), new Set(["MX", "AR", "US", "ES", undefined]));
  }
  assert.deepEqual(measured, {
    x: [590, 590, 590, 589], facebook: [388, 387, 388, 387], news: [190, 190, 190, 189],
    instagram: [141, 141, 141, 140], youtube: [15, 15, 15, 14],
  });
});

const notFound = { found: false, data: null, reason: "not_found", reasonDetail: { message: "synthetic" } };
const upstream = (httpStatus: number, value = 0) => [200, {
  status: "COMPLETED", runId: "mock", cost: { value }, output: null, providerResponse: { httpStatus },
}] as const;

test("A12 Instagram ends a paid hashtag at a completed zero-cost not_found only", async () => {
  const m = mock(...Array.from({ length: 6 }, (_, i) => done({
    items: [{ id: String(i), created_at: date }], next_cursor: "next" + i,
  })), done(notFound, 0));
  const { pages, rows } = await m.run({ project: "instagram" });
  assert.equal(rows.length, 6);
  assert.deepEqual([pages[6]?.delivered, pages[6]?.cursor, pages[6]?.microUsd], [0, null, "0"]);
  await assert.rejects(mock(done(notFound)).run({ project: "instagram" }));
  await assert.rejects(mock(done({ ...notFound, reason: "unknown" }, 0)).run({ project: "instagram" }));
});

test("A12 free completed Maps 504 retries with delay, not by polling, then stops", async () => {
  const m = mock(upstream(504), upstream(504));
  const opts = { ...input, project: "maps", filters: { location: "Synthetic" } };
  const first = await m.adapter.fetch(opts);
  assert.equal(first.retryAfterSeconds, 20);
  await assert.rejects(m.adapter.fetch({ ...opts, cursor: first.cursor }), { kind: "exhausted", microUsd: "0" });
  assert.deepEqual(m.requests.map(r => r.init.method), ["POST", "POST"]);
  await assert.rejects(mock(upstream(403)).run(opts), { kind: "service", microUsd: "0" });
  await assert.rejects(mock(upstream(504, 0.002)).run(opts), { microUsd: "2000" });
});

test("A12 upstream rate and server failures switch to backup once without a paid retry", async () => {
  const m = mock(upstream(429), upstream(502), done([tweet("1")]));
  const { pages } = await m.run();
  assert.deepEqual(pages.map(p => p.retryAfterSeconds), [20, 25, undefined]);
  assert.deepEqual(m.bodies().map(r => r.provider), ["everyinfra", "everyinfra", "apify"]);
});

test("A12 failures retain only a closed diagnostic, never payloads or signed links", async () => {
  const privateText = "private-synthetic";
  const link = { data: { download_link: "https://sfs.monid.ai/" + privateText } };
  const check = async (request: Promise<unknown>, code: string) => {
    await assert.rejects(request, error => {
      assert.doesNotMatch(JSON.stringify(error), /private-synthetic/);
      assert.equal((error as { code?: string }).code, code);
      return true;
    });
  };
  await check(mock(done(link), [502, { error: privateText }]).run(), "download");
  await check(mock([202, {runId:"missing"}], [410, {error:privateText}]).run(), "download");
  await check(mock(done({ invalid: privateText })).run(), "format");
  await check(mock([202, {runId:"pending"}], ...Array.from({length:40}, () => [202, {status:"RUNNING"}] as const)).run(), "timeout");
  await check(mock(done(link)).run({ checkpoint: async () => { throw Error(privateText); } }), "storage");
  const large = monidConnector(key, { sleep: async () => {}, send: async () =>
    new Response(new ReadableStream({ start(c) {
      const chunk = new Uint8Array(1024 * 1024);
      for (let i = 0; i < 33; ++i) c.enqueue(chunk);
      c.close();
    } })) });
  await check(large.fetch(input), "size");
});

test("A12 TikTok uses a proxy region on the primary search only and keeps foreign rows", async () => {
  const m = mock(
    done({ search_item_list: [{aweme_info: {aweme_id:"post", date, desc:"Tag", desc_language:"vi", region:"VN"}}], cursor: 5 }),
    done({ search_item_list: [] }),
  );
  const opts = { project: "tiktok", language: "es", proxyRegion: "MX" };
  const { rows } = await m.run(opts);
  assert.deepEqual(m.bodies().map(b => b.input.queryParams.region), ["MX","MX"]);
  assert.deepEqual(rows.map(r => [r.country,r.language]), [["VN","vi"]]);
  const alternate = mock(done({ data: [{id:"fallback",date,text:"Short",lang:"en",region:"US"}] }));
  assert.equal((await alternate.run({ ...opts, backup: true })).rows[0]?.country, "US");
  assert.equal(alternate.bodies()[0].input.queryParams.region, undefined);
  const { samplingRegion } = await import("@noisia/db/source-market");
  assert.equal(samplingRegion("México"),"MX");
  assert.equal(samplingRegion("es-MX"),"MX");
  assert.equal(samplingRegion("México, España"),undefined);
  assert.equal(samplingRegion(""),undefined);
});

test("A12 short or uncertain captions do not acquire a guessed language", async () => {
  const { monidLanguage } = await import("@noisia/db/monid-labels");
  for (const text of ["#Sí #Prueba #Etiquetas #Hola", "🌤️🎉", "Vaporizadores", "Synthetic Aurora", "Nube #Alba 1",
    "@inventado https://example.test/t", "posta para video aeio foro"]) {
    assert.equal(monidLanguage({},text), undefined, text);
    assert.equal(monidLanguage({lang:"vi"},text), "vi");
  }
  assert.equal(monidLanguage({},"Los sábados vamos al parque a ver los árboles"),"es");
});

test("A12 an empty automatic fallback cannot buy that same backup again as a probe", async () => {
  const c = collection({ networks: ["tiktok"] }, "Nube", "es-MX").channels[0]!;
  const m = mock(upstream(504), upstream(504), done({ data: [] }));
  const { pages } = await m.run({ project: "tiktok" });
  assert.equal(m.requests.length, 3);
  const probe = { ...summarize([], []), usedBackup: pages.at(-1)?.usedBackup };
  assert.equal(decide(c, probe), "continue");
});

test("A16 Maps archives only public place details and reuses them for the corresponding review", async () => {
  const setup = {project:"maps", filters:{location:"Synthetic City"},cacheable:true};
  const m = mock(done({places:[
    {place_id:"p",name:"Sample North",category:"Bakery",city:"Sample City",phone:"private"},
    {place_id:"other",title:"South",address:"Example Road",category:"Stationery"},
  ]}), ...["one","two"].map(review_id=>done({reviews:[{review_id,date,text:"Nice service"}]})));
  const {rows,pages} = await m.run(setup);
  assert.deepEqual(rows.map(r=>[r.type,r.thread,r.context]),[
    ["review","p","Sample North · Bakery · Sample City"],["review","other","South · Stationery · Example Road"]]);
  assert.doesNotMatch(JSON.stringify(pages),/private/);
  let cursor:string|null=null;
  for (const page of pages) {
    const replay:ConnectorPage=await m.adapter.fetch({...input,...setup,cursor,replay:page.archive});
    assert.deepEqual(replay.rows.map(r=>r.context),page.rows.map(r=>r.context));
    cursor=replay.cursor;
  }
  const old=await m.adapter.fetch({...input,...setup,cursor:null,replay:{places:["p"],rows:[]}});
  const legacy=await m.adapter.fetch({...input,...setup,cursor:old.cursor,replay:{rows:[{id:"old",type:"post",platform:"maps",text:"Hi",published:date}]}});
  assert.equal(legacy.rows[0]?.type,"review");
  assert.equal(legacy.rows[0]?.context,undefined);
});

test("A16 Monid replies carry the actual post, not the query", async () => {
  const m=mock(done({items:[{videoId:"item",title:"Original caption",published:date}]}),
    done({comments:[{comment_id:"comment",text:"A reply",published:date}]}));
  const {rows}=await m.run({project:"youtube",filters:{comments:{topPosts:1,perPost:1}}});
  assert.equal(rows.at(-1)?.context,"Original caption");
});

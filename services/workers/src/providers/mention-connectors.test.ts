import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import { connectorCycleLimits, connectorPart, connectorWindow, connectorTestLimit, reservationDecision, createSignalSentioneCsvIngester,
  type ConnectorInput } from "@noisia/db";
import { instagramConnector,listenConnector,projectCapability,ProviderFailure } from "./mention-connectors";

const key="synthetic";
const fingerprint=createHash("sha256").update(key).digest("hex");
const now=Date.now(), time=(seconds:number)=>new Date(now-seconds*1000).toISOString();
const base:ConnectorInput={provider:"sentione",format:"sentione-listen-v2",syntax:"lql-v2",project:"123",query:"anchor AND NOT noise",
  fingerprint,enterprise:false,filters:{},from:time(86000),publishedFrom:time(86000),until:time(600),publishedUntil:time(600),
  axis:"publishedAt",cursor:null};

test("Listen keeps the body and cursor, meters deliveries before dedupe and streams the common parser",async()=>{
  const bodies:string[]=[];
  const adapter=listenConnector(key,async ({url,init})=>{
    assert.equal(url.origin,"https://sentione.com");
    assert.equal(init.redirect,"error");
    assert.equal(url.searchParams.get("cursor"),bodies.length?"next+&":null);
    bodies.push(String(init.body));
    return Response.json({data:Array.from({length:bodies.length===1?50:12},(_,i)=>({
      id:"id-"+i,deprecatedV1Fields:{id:"legacy-"+i},type:"post",
      content:{text:"synthetic,\nrow "+i},source:{type:"Forum"},publishedAt:time(900),collectedAt:time(880)
    })),cursor:bodies.length===1?"next+&":null});
  });
  const p=await adapter.fetch(base),q=await adapter.fetch({...base,cursor:p.cursor});
  assert.equal(p.delivered+q.delivered,62);assert.equal(q.cursor,null);
  assert.equal(bodies[0],bodies[1]);assert.equal("country" in JSON.parse(bodies[0]!).filters,false);
  const parts=[connectorPart(p.rows,"scope","sentione"),connectorPart(q.rows,null,"sentione")];
  const reader=createSignalSentioneCsvIngester({query:()=>{throw new Error("unexpected query");}});
  const result=await reader.inspectSentioneCsvStream({connectorFormat:base.format,
    stream:new ReadableStream({start(controller){for(const part of parts)controller.enqueue(part);controller.close();}})});
  assert.equal(result.validationError,null);
  assert.equal(result.sizeBytes,Buffer.concat(parts).length);
  assert.equal(adapter.count,false);
});

test("Free declines stale windows, unsupported queries and a changed credential before transport",async()=>{
  let calls=0;
  const adapter=listenConnector(key,async()=>{calls++;return Response.json({});});
  for(const patch of [{query:"a NEAR b"},{query:"a*"},{project:"../other"},{axis:"collectedAt" as const},
    {filters:{redirect:"x"}},{fingerprint:"other"},{from:time(8*86400)}])
    await assert.rejects(adapter.fetch({...base,...patch}),ProviderFailure);
  assert.equal(calls,0);
  const range=connectorWindow(now-12*86400000,now,now,7);
  assert.ok(range?.partial);assert.equal(Date.parse(range.until),now-600000);
  assert.equal(connectorWindow(now-60_000,now,now,7),null);
});

test("Free keeps the initial window after a pause and overlaps only new increments",async()=>{
  const anchor=now-3_600_000, start=now-30*86_400_000;
  const first=connectorWindow(start,now,anchor,7)!;
  const adapter=listenConnector(key,async()=>Response.json({data:[],cursor:null}));
  await adapter.fetch({...base,...first,windowAnchor:new Date(anchor).toISOString(),cursor:"resume"});
  const next=connectorWindow(start,now,now,7,Date.parse(first.until))!;
  assert.equal(next.overlap,true);
  assert.equal(Date.parse(next.from),Date.parse(first.until)-48*3_600_000);
  assert.equal(connectorWindow(start,now,now,7,Date.parse(next.until)),null);
  assert.equal(connectorWindow(start,now,now,null,Date.parse(first.until))?.from,first.until);
});

test("Profile scope, count and local filtering charge even off-window media",async()=>{
  const input={...base,provider:"rapidapi",format:"instagram-user-media-v2",syntax:"profile-v1",query:base.project};
  let owner=base.project;
  const adapter=instagramConnector(key,{path:"/mock",send:async({url})=>{
    assert.equal(url.hostname,"instagram-looter2.p.rapidapi.com");
    return Response.json({items:[{id:"9876543210123456789",owner,taken_at:1000},{id:"8",owner,taken_at:Math.floor(now/1000)-800}],end_cursor:null});
  }});
  assert.equal(adapter.count,false);
  const p=await adapter.fetch(input);
  assert.equal(p.delivered,2);assert.equal(p.rows.length,1);assert.equal(p.rows[0]?.likes,undefined);
  owner="999";await assert.rejects(adapter.fetch(input),ProviderFailure);
  await assert.rejects(adapter.fetch({...input,query:"other"}),ProviderFailure);
  assert.throws(()=>instagramConnector(key,{path:"//elsewhere",send:async()=>new Response()}));
});

test("Enterprise project creation and expansion require an explicit entitlement on the same key",async()=>{
  const calls:string[]=[];
  const send=async(op:{method:string;path:string})=>{calls.push(op.method+" "+op.path);return {id:"123",status:200};};
  const access={fingerprint,enterprise:true,enabled:true};
  assert.equal(projectCapability(key,{...access,enabled:false},send),null);
  assert.equal(projectCapability(key,{...access,enterprise:false},send),null);
  assert.equal(projectCapability("other",access,send),null);
  const run=projectCapability(key,access,send)!;
  await run("term");await run("terms","123");await assert.rejects(run("x".repeat(3001)));
  assert.deepEqual(calls,["POST /v2/projects","PUT /v2/projects/123"]);
});

test("one page needs all worst case units, even for a zero-price plan",()=>{
  assert.equal(reservationDecision([1n,20n],[1n,50n],0n,0n,0n),"quota");
  assert.equal(reservationDecision([1n,50n],[1n,50n],5n,1n,5n),"paused_budget");
  assert.equal(reservationDecision([1n,50n],[1n,50n],5n,0n,5n),"reserve");
  assert.equal(connectorTestLimit({}),null);
  assert.equal(connectorTestLimit({CONNECTOR_TEST_MAX_MENTIONS_PER_SLOT:"500"}),500);
  assert.throws(()=>connectorTestLimit({CONNECTOR_TEST_MAX_MENTIONS_PER_SLOT:"500",NODE_ENV:"production"}));
});

test("rate reset and ambiguous failure never retry in the transport",async()=>{
  for(const [status,kind] of [[429,"rate"],[502,"server"],[503,"server"],[403,"rejected"]] as const) {
    let n=0;
    const adapter=listenConnector(key,async()=>{n++;return new Response(null,{status,headers:{"Retry-After":"30"}});});
    await assert.rejects(adapter.fetch(base),(e:unknown)=>e instanceof ProviderFailure && e.kind===kind
      && (status!==429 || e.resumeAt!>=now+30000));
    assert.equal(n,1);
  }
});

test("the Free account cannot exceed its plan or a lower reconciled allowance", () => {
  const account={provider:"sentione",enterprise:false,request_limit:"2000",delivery_limit:"30000"};
  assert.deepEqual(connectorCycleLimits(account),{requests:500n,deliveries:10000n});
  assert.deepEqual(connectorCycleLimits({...account,request_limit:"12",delivery_limit:"30"}),{requests:12n,deliveries:30n});
  assert.deepEqual(connectorCycleLimits({...account,enterprise:true}),{requests:2000n,deliveries:30000n});
  assert.deepEqual(connectorCycleLimits({...account,provider:"rapidapi"}),{requests:2000n,deliveries:30000n});
});

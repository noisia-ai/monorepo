import { digest } from "./contract";
import test from "node:test";
import assert from "node:assert/strict";
import { managedTurn,turnReceipt, type RemoteEvent } from "./managed-turn";
import { managedBeta, managedSettings, sessionSpec } from "./managed-transport";

const first: RemoteEvent = { kind: "person", id: "start" };
const tool: RemoteEvent = { kind: "tool", name: "marca__buscar", id: "one", input: {} };
const idle: RemoteEvent = { kind: "idle", id: "done", reason: "end_turn", pending: [] };
const output = (estado: string): RemoteEvent => ({ kind: "message", id: "message", text: estado==="pista"?"Which one?":"I checked the evidence." });

function fixture(history: RemoteEvent[]) {
  let data: unknown, version = 0;
  const calls = { create: 0, send: 0, execute: 0, answer: 0 };
  const args: Parameters<typeof managedTurn>[0] = {
    profile: "fixed", limitCents: 80, key: "human", text: "Synthetic",
    async authorize() {},
    storage: {
      async read() { return { data: structuredClone(data), revision: String(version) }; },
      async save(rev, journal) { assert.equal(rev, String(version)); data = structuredClone(journal); return String(++version); },
      async orphan() { assert.fail(); }
    },
    api: {
      async create() { calls.create++; return "remote"; },
      async send() { calls.send++; return calls.send === 1 ? first.id : "repair"; },
      async *events() { yield* history; },
      async answer() { calls.answer++; }, async cost() { return "5"; }
    },
    async execute() {
      assert.match(JSON.stringify(data), /fingerprint/u);
      calls.execute++;
      return { data: { opciones: [] } };
    }
  };
  return { args, calls };
}

test("each session pins a version with async tools and no overrides or fallback",()=>{
  const env={NOISIA_AGENT_ALTA_ID:"one",NOISIA_AGENT_ALTA_VERSION:"2",NOISIA_AGENT_ENVIRONMENT_ID:"sandbox",NOISIA_AGENT_BUDGET_CENTS:"80"};
  assert.equal(managedBeta,"managed-agents-2026-04-01");
  assert.throws(()=>managedSettings("cliente",env));
  assert.throws(()=>managedSettings("alta",{...env,NOISIA_AGENT_CLIENTE_ID:"one"}));
  assert.throws(()=>managedSettings("alta",{...env,NOISIA_AGENT_CLIENTE_ID:" one "}));
  const spec=sessionSpec(managedSettings("alta",env));
  assert.deepEqual(spec.agent,{type:"agent",id:"one",version:2});
  assert.deepEqual(spec.async_tools,{type:"enabled"});
  assert.equal(spec.budget?.max_list_cost.amount,"80");
  assert.throws(()=>sessionSpec(managedSettings("alta",env),[{type:"memory_store",memory_store_id:"foreign"}]));
});

for (const estado of ["pista", "propuesta", "sin_evidencia"]) test("recover a lost response once: " + estado, async () => {
  const { args, calls } = fixture([first, tool, tool, { kind: "idle", id: "wait", reason: "requires_action", pending: ["one"] },
    { kind: "ack", ref: "one", id: "receipt" }, output(estado), idle]);
  args.api.answer = async () => { calls.answer++; if (calls.answer===1) throw Error("lost"); };
  assert.equal((await managedTurn(args)).estado, "siguiente");
  assert.equal((await managedTurn(args)).estado, "siguiente");
  assert.deepEqual(calls, { create: 1, send: 1, execute: 1, answer: 2 });
  await assert.rejects(managedTurn({ ...args, text: "changed" }));
});

test("budget pauses all subsequent sends, even on another tab", async () => {
  const { args, calls } = fixture([first, { ...idle, reason: "budget_reached" }]);
  assert.equal((await managedTurn(args)).estado, "pausa");
  assert.equal((await managedTurn({ ...args, key: "next" })).estado, "pausa");
  assert.equal(calls.send, 1);
});

test("a turn that runs out of calls is told so and still closes in words", async () => {
  const call = (n: number): RemoteEvent => ({ kind: "tool", name: "brief__marcar_hueco", id: "call-" + n, input: { n } });
  // Thirty-three calls: the last one is not run. It is answered with the limit, and the agent's closing is kept.
  const { args, calls } = fixture([first, ...Array.from({ length: 33 }, (_, n) => call(n)),
    { kind: "message", id: "closing", text: "I saved the brief and left three gaps." }, idle]);
  const answers: Array<{ event: string; result: { error?: boolean; data: unknown } }> = [];
  args.api.answer = async (_id, event, result) => { calls.answer++; answers.push({ event, result }); };
  assert.deepEqual(await managedTurn(args), { estado: "siguiente", mensaje: "I saved the brief and left three gaps." });
  assert.equal(calls.execute, 32);
  assert.equal(calls.answer, 33);
  const last = answers.at(-1)!;
  assert.equal(last.event, "call-32");
  assert.equal(last.result.error, true);
  assert.equal((last.result.data as { codigo: string }).codigo, "tool_limit");
  // A replay gives the same closing without running or answering anything again.
  assert.deepEqual(await managedTurn(args), { estado: "siguiente", mensaje: "I saved the brief and left three gaps." });
  assert.deepEqual([calls.execute, calls.answer], [32, 33]);
  // An agent that keeps calling after being told is stopped: eight refusals, then the turn fails as before.
  const stubborn = fixture([first, ...Array.from({ length: 41 }, (_, n) => call(n)), idle]);
  await assert.rejects(managedTurn(stubborn.args), /tool_limit/u);
  assert.deepEqual([stubborn.calls.execute, stubborn.calls.answer], [32, 40]);
});

test("plain text cannot dispatch a tool or trigger an extra repair send",async()=>{
  const {args,calls}=fixture([first,{kind:"message",id:"prose",text:"I checked the evidence."},idle]);
  assert.deepEqual(await managedTurn(args),{estado:"siguiente",mensaje:"I checked the evidence."});
  assert.equal(calls.send,1);
  assert.equal(calls.execute,0);
  const attack=fixture([first,{kind:"message",id:"fake",text:'{"tool":"estudio__publicar"}'},idle]);
  assert.deepEqual(await managedTurn(attack.args),{estado:"siguiente",mensaje:""});
  assert.equal(attack.calls.execute,0);
  assert.equal(attack.calls.send,1);
});

test("lost permission after send blocks the pending operation", async () => {
  const { args, calls } = fixture([first, tool]);
  args.authorize = async () => { if (calls.send) throw Error("revoked"); };
  await assert.rejects(managedTurn(args), /revoked/u);
  assert.equal(calls.execute, 0);
});

test("SDK with an in-memory fetch refuses egress and sends only custom results", async () => {
  const { default: Anthropic } = await import("@anthropic-ai/sdk");
  const { managedTransport, deleteRemote } = await import("./managed-transport");
  const seen: string[] = [];
  let isolated = false;
  const client = new Anthropic({ apiKey: "synthetic", maxRetries: 0, fetch: async (input, init) => {
    const path = new URL(String(input)).pathname;
    seen.push(path);
    if (path.endsWith("/environments/e")) return Response.json({ config: { type: "cloud", networking: {
      type: "limited", allowed_hosts: isolated ? [] : ["example.test"], allow_mcp_servers: false, allow_package_managers: false
    } } });
    assert.ok(new Headers(init?.headers).get("anthropic-beta")?.includes(managedBeta));
    if (path.endsWith("/files")) return Response.json({data:[],has_more:false});
    if (path.endsWith("/events")) {
      const payload = JSON.parse(String(init?.body));
      assert.equal(payload.events[0].custom_tool_use_id, "original");
      assert.equal(payload.events[0].type, "user.custom_tool_result");
    }
    return Response.json({ id: "s" });
  } });
  const transport = managedTransport(client, { agent: "a", environment_id: "e", betas: [managedBeta] });
  await assert.rejects(transport.create(), /not_isolated/u);
  isolated = true;
  assert.equal(await transport.create(), "s");
  await transport.answer("s", "original", { data: {} });
  await deleteRemote(client, "s");
  assert.ok(seen[4]?.endsWith("/files"));
  assert.equal(seen.length, 6);
});

test("a resumed request follows the original message despite new sheet events and never initiates a send", async () => {
  const history: RemoteEvent[] = [first];
  const { args, calls } = fixture(history);
  args.personMessage = "Ejemplo";
  await assert.rejects(managedTurn({...args, resumeOnly: true}), /turn_missing/);
  assert.equal(calls.create, 0);
  await assert.rejects(managedTurn(args), /agent_disconnected/);
  history.push(output("pista"), {kind:"idle", id:"end", reason:"end_turn", pending:[]});
  const replay = {...args, resumeOnly: true, text: "newer visible events"};
  await assert.rejects(managedTurn({...replay, personMessage:"Other"}), /delivery_unknown/);
  assert.equal((await managedTurn(replay)).estado, "siguiente");
  assert.equal(calls.send, 1);
});

test("only the paused step buys one additional budget, even when replayed", async () => {
  const history:RemoteEvent[]=[first,{...idle,reason:"budget_reached"}];
  const {args,calls}=fixture(history);
  const raised:number[]=[];
  args.api.raise=async(id,target)=>{assert.equal(id,"remote");raised.push(target);};
  await managedTurn(args);
  const next={...args,key:"continue",continueStep:"step-"+digest(args.key)};
  await assert.rejects(managedTurn({...next,continueStep:"step-wrong"}),/pause_changed/);
  history.push({kind:"person",id:"repair"},output("propuesta"),{...idle,id:"idle2"});
  assert.equal((await managedTurn(next)).estado,"siguiente");
  assert.equal((await managedTurn(next)).estado,"siguiente");
  assert.deepEqual(raised,[160]);
  assert.equal(calls.send,2);
  assert.equal(calls.create,1);
});

test("an interrupted read releases active without repeating a paid tool",async()=>{
  const history:RemoteEvent[]=[first,tool];
  const {args,calls}=fixture(history);
  await assert.rejects(managedTurn(args),/disconnected/);
  history.push({kind:"person",id:"repair"},output("pista"),idle);
  assert.equal((await managedTurn({...args,key:"second",text:"next"})).estado,"siguiente");
  assert.equal(calls.execute,1);
});

test("a send with a lost acknowledgement never locks the next human message",async()=>{
  const {args,calls}=fixture([first,output("pista"),idle]);
  const send=args.api.send;
  args.api.send=async()=>{throw Error("lost");};
  await assert.rejects(managedTurn(args),/delivery_unknown/);
  args.api.send=send;
  await assert.rejects(managedTurn(args),/delivery_unknown/);
  assert.equal((await managedTurn({...args,key:"new"})).estado,"siguiente");
  assert.equal(calls.send,1);
});

test("a failed opening never poisons the next message", async () => {
  for (const reason of ["429", "503", "timeout", "environment_not_isolated"]) {
    const {args,calls}=fixture([first,output("pista"),idle]);
    const create=args.api.create;
    args.api.create=async()=>{throw Error(reason);};
    await assert.rejects(managedTurn(args),new RegExp(reason));
    assert.equal(calls.send,0);
    args.api.create=create;
    assert.equal((await managedTurn({...args,key:"second"})).estado,"siguiente");
    assert.equal(calls.send,1);
  }
});

test("a continuation covers overshoot and reuses the recorded absolute target", async () => {
  const history:RemoteEvent[]=[first,{...idle,reason:"budget_reached"}];
  const {args}=fixture(history);
  const targets:number[]=[];
  args.api.raise=async(_,amount)=>{targets.push(amount);if(targets.length===1)throw Error("lost");};
  await managedTurn(args);
  const next={...args,key:"continue",continueStep:"step-"+digest(args.key)};
  args.api.cost=async()=>null;
  await assert.rejects(managedTurn(next),/budget_invalid/);
  args.api.cost=async()=>"179";
  await assert.rejects(managedTurn(next),/lost/);
  args.api.cost=async()=>{throw Error("must reuse target");};
  history.push({kind:"person",id:"repair"},output("propuesta"),{...idle,id:"idle2"});
  assert.equal((await managedTurn(next)).estado,"siguiente");
  assert.deepEqual(targets,[259,259]);
});

test("a pending render never holds the following tool behind the idle event",async()=>{
  const slow:RemoteEvent={kind:"tool",name:"estudio__renderizar",id:"render",input:{}};
  const {args}=fixture([first,slow,tool,{...idle,id:"wait",reason:"requires_action",pending:["render"]},output("propuesta"),idle]);
  const replies:string[]=[];
  let release!:()=>void;
  const signal=new Promise<void>(resolve=>{release=resolve});
  args.execute=async event=>{
    if(event.id==="render")await signal;
    return {data:{done:true}};
  };
  args.api.answer=async (_,ref)=>{
    replies.push(ref);
    const {data}=await args.storage.read();
    assert.ok((data as {events:Record<string,{result?:unknown}>}).events[digest(ref)]?.result);
    if(ref==="one")release();
  };
  assert.equal((await managedTurn(args)).estado,"siguiente");
  assert.deepEqual(replies,["one","render"]);
  await managedTurn(args);
  assert.equal(replies.length,2);
});
test("a second writer thread cannot inherit another delegation",async()=>{
  const {args}=fixture([first,{...tool,thread:"a"},{...tool,id:"two",thread:"b"},idle]);
  await assert.rejects(managedTurn(args),/delegate_limit/u);
});

test("the receipt for each turn excludes prior usage and survives replay",async()=>{
 const {args,calls}=fixture([first,output("propuesta"),idle]);
 args.meter={profile:"estudio",version:2};
 const amounts=["3","8"];
 args.api.cost=async()=>amounts.shift()!;
 args.api.send=async()=>{calls.send++;return first.id};
 await managedTurn(args);
 await managedTurn({...args,key:"next"});
 await managedTurn(args);
 assert.equal(calls.send,2);
 const data=(await args.storage.read()).data as {attempts:Record<string,{openingCents:string}>;receipts:Record<string,string>};
 for(const [key,receipt] of [["human",30000],["next",50000]] as const){
   const id=digest(key);
   assert.deepEqual(turnReceipt(data.attempts[id]?.openingCents,data.receipts[id]),{receipt});
 }
 const {usageReceipt:r}=data as unknown as {usageReceipt:Record<string,unknown>};
 assert.deepEqual(r,{turn:digest([digest("next"),"8",false]),profile:"estudio",version:2,actual:5,estimate:args.limitCents-3,paused:false});
 assert.equal(turnReceipt(null,"7"),undefined);
 assert.equal(turnReceipt("9","7"),undefined);
 assert.equal(turnReceipt("7",null),undefined);
});

test("a crash after recording a result retries delivery only",async()=>{
  const {args,calls}=fixture([first,tool,output("pista"),idle]);
  const save=args.storage.save;
  let crashed=false;
  args.storage.save=async (...values)=>{
    const rev=await save(...values);
    if(!crashed && JSON.stringify(values[1]).includes('"sending":true')) {
      crashed=true;
      throw Error("crash");
    }
    return rev;
  };
  await assert.rejects(managedTurn(args),/crash/);
  assert.equal(calls.answer,0);
  await managedTurn(args);
  assert.deepEqual(calls,{create:1,send:1,execute:1,answer:1});
});

test("a past successful request cannot silently grant the next budget",async()=>{
  const history:RemoteEvent[]=[first,output("pista"),idle];
  const {args}=fixture(history);
  await managedTurn(args);
  history.push({kind:"person",id:"repair"},{...idle,id:"budget",reason:"budget_reached"});
  await managedTurn({...args,key:"pause"});
  let raises=0;
  args.api.raise=async()=>{raises++};
  await managedTurn({...args,continueStep:"step-"+digest("pause")});
  assert.equal(raises,0);
});

test("verification and withdrawal wait for a draft while independent reads progress",async()=>{
  const study=(name:string):RemoteEvent=>({...tool,kind:"tool",name:"estudio__"+name,id:name,input:{}});
  const {args}=fixture([first,study("componer"),study("verificar"),study("publicar"),study("leer"),output("pista"),idle]);
  let release!:()=>void;
  const wait=new Promise<void>(resolve=>{release=resolve});
  const order:string[]=[];
  args.execute=async e=>{
    if(e.id==="componer")await wait;
    if(e.id==="leer")release();
    order.push(e.id);
    return {data:{}};
  };
  await managedTurn(args);
  assert.deepEqual(order,["leer","componer","verificar","publicar"]);
});

test("conflicts require a matching persisted acknowledgement even with an unfamiliar message",async()=>{
  const {default: Anthropic}=await import("@anthropic-ai/sdk");
  const {managedTransport}=await import("./managed-transport");
  let ref="other";
  const client=new Anthropic({apiKey:"synthetic",maxRetries:0,fetch:async(_,init)=>init?.method==="GET"
    ?Response.json({data:[{id:"ack",type:"user.custom_tool_result",custom_tool_use_id:ref}],has_more:false})
    :Response.json({type:"error",error:{type:"invalid_request_error",message:ref==="other"?"Tool use already answered":"Duplicate"}},{status:409})});
  const api=managedTransport(client,{agent:"a",environment_id:"e"});
  await assert.rejects(api.answer("session","ref",{data:{}}));
  ref="ref";
  await api.answer("session","ref",{data:{}});
  await assert.rejects(api.answer("session","ref",{data:null,permission:"allow"}));
});

test("a lost background result interrupts an idle subscription and redelivers without repeating the effect",{timeout:3000},async()=>{
  const {args,calls}=fixture([]);
  let subscriptions=0;
  args.api.events=async function*(_,signal){
    yield first;
    yield {...tool,name:"estudio__verificar"};
    if(++subscriptions===1){
      yield {...idle,reason:"requires_action",pending:["one"]};
      await new Promise<void>(resolve=>signal?.addEventListener("abort",()=>resolve(),{once:true}));
    }else yield idle;
  };
  args.api.answer=async()=>{ if (++calls.answer<=3)throw Error("lost"); };
  assert.equal((await managedTurn(args)).estado,"siguiente");
  assert.deepEqual([subscriptions,calls.execute,calls.answer],[2,1,4]);
});

test("the isolated review is held before dispatch, shared, settled once and never repeated on replay",async()=>{
  const {args}=fixture([first,tool,{...tool,id:"second"},output("done"),idle]);
  let calls=0;
  args.meter={profile:"estudio",version:2};
  args.reviewer={tranche:30000,async run(){
    calls++;
    const {data}=await args.storage.read();
    assert.match(JSON.stringify(data),/"review":\{"actual":null\}/u);
    return {actual:1234,decision:{action:"publicar",section:-1,revision:2,recipient:"none"}};
  }};
  args.execute=async(_e,_m,_s,auth)=>{
    assert.equal((await auth.review())?.action,"publicar");
    await auth.checkpoint();
    const {data}=await args.storage.read();
    assert.equal((data as {usageReceipt:{actual:number}}).usageReceipt.actual,0.1234);
    return {data:{}};
  };
  await managedTurn(args);
  await managedTurn(args);
  assert.equal(calls,1);
  assert.equal(((await args.storage.read()).data as {reviewSpent:number}).reviewSpent,1234);
});

test("unsettled review remains debited and a pause continuation never opens a fresh action",async()=>{
  const history=[first,tool,output("done"),idle];
  const {args}=fixture(history);
  let calls=0;
  args.meter={profile:"estudio",version:2};
  args.reviewer={tranche:30000,run:async()=>{calls++;throw Error("disconnected");}};
  args.execute=async(_e,_m,_s,authority)=>{
    assert.equal(await authority.review(),undefined);
    return {data:{},error:true};
  };
  await managedTurn(args);
  assert.equal(calls,1);
  history.splice(0,2,{kind:"person",id:"repair"},{...tool,id:"second"});
  assert.equal((await managedTurn({...args,key:"second"})).estado,"pausa");
  args.api.raise=async()=>{};
  history.splice(1,1,{...tool,id:"third"});
  const next={...args,key:"third",continueStep:"step-"+digest("second")};
  assert.equal((await managedTurn(next)).estado,"siguiente");
  assert.equal(calls,1);
});

test("file sessions discard assistant stdout before saving or returning text",async()=>{
  const {args}=fixture([first,{kind:"message",id:"raw",text:"unverified output from a shell"},idle]);
  const answer=await managedTurn({...args,discardProse:true});
  assert.equal(JSON.stringify(answer).includes("unverified"),false);
  assert.equal(JSON.stringify((await args.storage.read()).data).includes("unverified"),false);
});

test("a reviewed profile must fund one review and one conversation before opening",async()=>{
  const {intentHold,splitBudget}=await import("./study-intent");
  for(const profile of ["analista","estudio","cliente","alta","fuentes","redactor"] as const){
    const reviewed=profile==="analista" || profile==="estudio";
    for(const cents of [1,2,3,4,5,25,10000]){
      const prefix="NOISIA_AGENT_"+profile.toUpperCase();
      const settings=()=>managedSettings(profile,{
        [prefix+"_ID"]:"synthetic",[prefix+"_VERSION"]:"1",
        NOISIA_AGENT_ENVIRONMENT_ID:"sandbox",NOISIA_AGENT_BUDGET_CENTS:String(cents),
      });
      if(reviewed && cents<=3){
        assert.throws(settings);
        assert.throws(()=>splitBudget(cents,true));
        continue;
      }
      const {conversation,tranche}=splitBudget(settings().cents,reviewed);
      assert.ok(conversation>=1);
      assert.ok(reviewed ? tranche>=intentHold : tranche===0);
      assert.equal(conversation*10000+tranche,cents*10000);
    }
  }
});

test("a disconnected continuation recovers its cursor until a newer turn takes over", async () => {
  const { studyContinuation } = await import("./file-continuation");
  for (const replace of [false, true]) {
    const history: RemoteEvent[] = [first, { ...idle, reason: "budget_reached" }];
    const { args, calls } = fixture(history);
    const raised: number[] = [];
    args.api.raise = async (_, target) => { raised.push(target); };
    await managedTurn(args);
    const thread = digest("team");
    const pause = digest(args.key);
    const request = { key: "fresh", continuation: digest([thread, pause]), resume: true };
    const key = studyContinuation(thread, pause, request);
    history.push({ kind: "person", id: "repair" }, tool);
    await assert.rejects(managedTurn({ ...args, key, continueStep: "step-" + pause }), /disconnected/);
    const saved = (await args.storage.read()).data as {
      active?: string; recoverable?: string;
      attempts: Record<string, { continuation?: boolean; final?: { estado: string } }>;
    };
    assert.equal(saved.active, undefined);
    const retry = studyContinuation(thread, undefined, request, saved.attempts, saved.active ?? saved.recoverable);
    history.push(output("pista"), { ...idle, id: "finished" });
    if (replace) {
      await managedTurn({ ...args, key: "other" });
      await assert.rejects(managedTurn({ ...args, key: retry }), /turn_superseded/);
    } else {
      assert.equal((await managedTurn({ ...args, key: retry })).estado, "siguiente");
    }
    assert.deepEqual(raised, [160]);
    assert.equal(calls.send, replace ? 3 : 2);
    assert.equal(calls.execute, 1);
  }
});

test("only a successful clue request stops the next onboarding card",async()=>{
  for(const clue of [true,false]){
    const {args}=fixture([first,tool,output(clue?"done":"pista"),idle]);
    args.execute=async()=>({data:{},clue});
    const result=await managedTurn(args);
    assert.equal(result.estado,clue?"pista":"siguiente");
  }
});

test("onboarding quotes belong only to the research receipt, even across retries",async()=>{
 const quote={...tool,name:"costo__cotizar_paso"};
 const {args}=fixture([first,quote,{...quote,id:"retry"},idle]);
 args.meter={profile:"alta",version:3};
 args.execute=async(_,memory)=>{
   memory.quote={cap:12345,paso:"web.investigar",scope:"key",until:Date.now()+1};
   return {data:{estado:"cotizado"}};
 };
 await managedTurn(args);
 const journal=(await args.storage.read()).data as {usageReceipt:{estimate:number|null}};
 assert.equal(journal.usageReceipt.estimate,null);
});

test("a failed quote never charges the estimate left by another step", async () => {
 const {args}=fixture([first,{...tool,name:"costo__cotizar_paso"},idle]);
 args.meter={profile:"alta",version:3};
 args.execute=async(_,memory)=>{
   memory.quote={cap:12345,paso:"web.investigar",scope:"previous",until:Date.now()+1};
   return {error:true,data:{codigo:"pista_no_literal"}};
 };
 await managedTurn(args);
 const journal=(await args.storage.read()).data as {usageReceipt:{estimate:number|null}};
 assert.equal(journal.usageReceipt.estimate,null);
});

test("reconnecting never bills quotes to the conversation", async () => {
  const quote = {...tool, name: "costo__cotizar_paso"};
  const history: RemoteEvent[] = [first, quote];
  const {args, calls} = fixture(history);
  args.meter = {profile: "alta", version: 3};
  args.execute = async ({id}, memory) => {
    const other = id === "other";
    memory.quote = {cap: other ? 32000 : 12000, paso: "web.investigar", scope: other ? "second" : "first", until: Date.now() + 300000};
    return {data: {estado: "cotizado"}};
  };
  const estimate = async () => ((await args.storage.read()).data as {usageReceipt: {estimate: number | null}}).usageReceipt.estimate;
  await assert.rejects(managedTurn(args), /agent_disconnected/);
  assert.equal(await estimate(), null);
  history.push({...quote, id: "retry"}, {...quote, id: "other"}, idle);
  args.api.cost = async () => "9";
  await managedTurn({...args, resumeOnly: true});
  assert.equal(await estimate(), null);
  assert.equal(calls.send, 1);
});

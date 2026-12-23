import assert from "node:assert/strict";
import test from "node:test";
import type { ManagedBriefScope } from "@noisia/db";
import {briefSession} from "./brief-session";

function example():ManagedBriefScope{
  process.env.NOISIA_AGENT_ENABLED=process.env.NOISIA_AGENT_TOOLS_ENABLED=process.env.NOISIA_AGENT_BRIEF_ENABLED="true";
  return {actor:{id:"staff",organizationId:null,status:"active",primaryRole:"noisia_admin",userType:"noisia_internal"},
    brand:"brand",organization:"org",engagement:"study",owner:"staff",kind:"brand_study",version:1,revision:1,
    workspace:{id:"workspace",name:"Demo",slug:"demo",timezone:"UTC"},
    people:[{id:"reader",email:"user@example.test",role:"client_admin",epoch:"1",editable:true}],
    answers:{company:"Example",needed_by:"PRIVATE_CALL",methodology:"PRIVATE_NOTE"},
    sources:{company:{by:"human"},needed_by:{by:"agent",quote:"TRANSCRIPT"},methodology:{by:"human"}},
    pending:[{campo:"decision",valor:"Suggested change",origen:"llamada",referencia:"PRIVATE_FILE",template:"brand_study"},
      {campo:"industry",valor:"Delivery",origen:"web",referencia:"ref",template:"brand_study"}],state:null};
}
test("linked review keeps the chosen copy, isolates the call and revokes pending participant edits",async()=>{
  const row=example();
  const team=async(input:unknown)=>{
    const updated=await briefSession(row,input);
    if(updated.state)row.state=updated.state;
    if(updated.change){
      row.revision++;
      row.answers[updated.change.field]=updated.change.value!;
    }
    return updated.result;
  };
  const open=await team({action:"open"});
  assert.deepEqual(open.team?.proposals.map(p=>p.origin),["llamada","web"]);
  const share=await team({action:"share",email:row.people[0]!.email,base:1,edit:true});
  const link=share.team!.url!;
  const client=()=>({...row,actor:{...row.actor,id:"reader",userType:"client",primaryRole:"client_admin",organizationId:"org"}});
  const read=async()=>briefSession(client(),{action:"open",link});
  const view=await read();
  assert.deepEqual(view.result.answers,{company:"Example"});
  assert.doesNotMatch(JSON.stringify(view.result),/PRIVATE|TRANSCRIPT|methodology|user@|llamada|team|ref"|run_id|estimated_micro_usd|cap_micro_usd|sample_size|coverage|prompt|kappa/u);
  await assert.rejects(briefSession(client(),{action:"open",link,primaryRole:"noisia_admin"}));
  await assert.rejects(briefSession(client(),{action:"share",link,base:1,email:"user@example.test",edit:true}));
  const command={action:"propose",link,field:"company",base:1,value:"Correction"};
  row.state=(await briefSession(client(),command)).state;
  assert.equal((await briefSession(client(),command)).state,undefined);
  const after=await team({action:"resolve",base:1,decision:"editar",proposal:"Cambio 1",value:"Human wins"});
  assert.equal(after.revision,2);
  assert.equal(after.answers.decision,"Human wins");
  assert.equal(after.team?.proposals.length,2);
  assert.deepEqual((await read()).result.answers,{company:"Example"});
  await assert.rejects(team({action:"resolve",base:2,decision:"aceptar",proposal:"Cambio 2"}));
  await assert.rejects(team({action:"resolve",base:1,decision:"editar",proposal:"Cambio 2",value:"Older"}));
  row.people[0]!.epoch="2";
  await assert.rejects(read());
  row.people[0]!.epoch="1";
  const revoked=await team({action:"revoke",key:share.team!.links[0]!.key});
  assert.equal(revoked.team?.proposals.length,1);
  await assert.rejects(read());
  await assert.rejects(briefSession(client(),command));
});
test("a viewer cannot send an edit even with a valid link",async()=>{
  const row=example();
  row.people[0]!.role="client_viewer";
  row.people[0]!.editable=false;
  const share=await briefSession(row,{action:"share",base:1,edit:false,email:"user@example.test"});
  const link=share.result.team!.url!;
  row.state=share.state;
  row.actor={...row.actor,id:"reader",userType:"client",primaryRole:"client_viewer",organizationId:"org"};
  assert.equal((await briefSession(row,{action:"open",link})).result.canEdit,false);
  await assert.rejects(briefSession(row,{action:"propose",link,base:1,field:"company",value:"edit"}));
  row.actor.organizationId="other";
  await assert.rejects(briefSession(row,{action:"open",link}));
  delete process.env.NOISIA_AGENT_BRIEF_ENABLED;
  row.actor.organizationId="org";
  await assert.rejects(briefSession(row,{action:"open",link}));
});

test("an internal reader can distinguish a restricted action from an empty contact list",async()=>{
  const row=example();
  row.people=[];
  assert.equal((await briefSession(row,{action:"open"})).result.team?.mayShare,true);
  row.actor.primaryRole="insights_manager";
  const view=(await briefSession(row,{action:"open"})).result.team;
  assert.equal(view?.mayShare,false);
  assert.deepEqual(view?.links,[]);
  await assert.rejects(briefSession(row,{action:"share",email:"reader@example.test",base:1,edit:false}));
});

test("the client reader sees only the frozen fields and stops when the grant is revoked",async()=>{
  const row=example();
  row.version=2;
  row.answers.history_months=["m3"];
  const share=await briefSession(row,{action:"share",email:row.people[0]!.email,base:1,edit:false});
  row.state=share.state!;
  const link=share.result.team!.url!;
  row.answers.company="Unpublished";
  const client=()=>({...row,actor:{...row.actor,id:"reader",userType:"client",primaryRole:"client_admin",organizationId:"org"}});
  const {clientBrief}=await import("./brief-session");
  const current=await clientBrief(client(),link,key=>key==="options.history_months.m3"?"3 months":"Unexpected");
  assert.deepEqual(current.answers,{company:"Example",history_months:"3 months"});
  assert.doesNotMatch(JSON.stringify(current.answers),/PRIVATE|Unpublished|TRANSCRIPT/);
  await assert.rejects(clientBrief(client(),link+"x",String));
  const revoke=await briefSession(row,{action:"revoke",key:share.result.team!.links[0]!.key});
  row.state=revoke.state!;
  await assert.rejects(clientBrief(client(),link,String));
});

async function linkFixture(edit=true){
  const row=example();
  row.pending=[];
  async function apply(actor:ManagedBriefScope["actor"],command:unknown,preview?:unknown){
    const v=await briefSession({...row,actor},command,preview);
    if(v.state)row.state=v.state;
    if(v.change){
      assert.equal(actor.userType,"noisia_internal");
      row.revision++;
      row.answers[v.change.field]=v.change.value!;
    }
    return v.result;
  }
  const team=(cmd:unknown)=>apply(row.actor,cmd);
  const share=await team({action:"share",email:row.people[0]!.email,base:1,edit});
  const link=share.team!.url!;
  const actor={...row.actor,id:"reader",userType:"client",primaryRole:"client_admin",organizationId:"org"};
  const client=(cmd:unknown,preview?:unknown)=>apply(actor,cmd,preview);
  const open={action:"open",link};
  const draft={campo:"company",valor:"A new name",motivo:"our name changed"};
  const prepare=(proposal:unknown=draft)=>client(open,{proposal,base:1,question:"Change it because our name changed",turn:"a".repeat(64)});
  const confirm=(ticket:string)=>client({action:"confirm",ticket,link,base:1});
  return {row,team,client,open,prepare,draft,confirm,link,share};
}
test("B8 B9 a proposal is only a preview until confirmed and only the team can approve",async()=>{
  const {row,team,client,open,prepare,confirm}=await linkFixture();
  const preview=(await prepare()).preview!;
  assert.equal(preview.field,"company");
  assert.equal(preview.reason,"our name changed");
  assert.equal(preview.value,"A new name");
  assert.equal((await team({action:"open"})).team!.proposals.length,0);
  await assert.rejects(client({...open,action:"confirm",base:1,ticket:preview.ticket,value:"Forged"}));
  await assert.rejects(confirm("b".repeat(64)));
  assert.equal((await confirm(preview.ticket)).changes?.[0]?.status,"pending");
  await confirm(preview.ticket);
  assert.equal(row.answers.company,"Example");
  const pending=(await team({action:"open"})).team!.proposals;
  assert.equal(pending.length,1);
  assert.equal(pending[0]!.reason,"our name changed");
  await team({action:"resolve",base:1,proposal:pending[0]!.key,decision:"aceptar"});
  assert.equal(row.answers.company,"A new name");
  const refreshed=await client(open);
  assert.equal(refreshed.changes?.[0]?.status,"accepted");
  assert.equal(refreshed.answers.company,"Example");
  assert.equal(refreshed.canEdit,false);
  assert.doesNotMatch(JSON.stringify(refreshed),/Cambio 1|PRIVATE|@example|#brief|reader|staff/);
});
test("B9 rejections stay visible to the exact recipient and link only",async()=>{
  const {row,team,client,open,prepare,confirm}=await linkFixture();
  await confirm((await prepare()).preview!.ticket);
  await team({action:"resolve",base:1,decision:"rechazar",proposal:(await team({action:"open"})).team!.proposals[0]!.key});
  assert.equal(row.answers.company,"Example");
  assert.equal((await client(open)).changes?.[0]?.status,"rejected");
  const second=await team({action:"share",email:row.people[0]!.email,base:1,edit:true});
  assert.equal((await client({...open,link:second.team!.url})).changes?.length??0,0);
});
test("B10 rejects invented motives, hidden fields, changed revisions, expiry, revocation and read-only links",async()=>{
  const {row,draft,prepare,confirm,team,share}=await linkFixture();
  await assert.rejects(prepare({...draft,campo:"methodology"}));
  await assert.rejects(prepare({...draft,motivo:"fabricated"}));
  await assert.rejects(prepare({...draft,valor:"run_id 12"}));
  await assert.rejects(prepare({...draft,base:2}));
  await assert.rejects((await linkFixture(false)).prepare());
  const ticket=(await prepare()).preview!.ticket;
  row.revision++;
  await assert.rejects(confirm(ticket));
  await assert.rejects(prepare());
  row.revision--;
  const state=row.state as {reviews:{links:{expiresAt:number}[]}};
  const expiry=state.reviews.links[0]!.expiresAt;
  state.reviews.links[0]!.expiresAt=1;
  await assert.rejects(confirm(ticket));
  await assert.rejects(prepare());
  state.reviews.links[0]!.expiresAt=expiry;
  await team({action:"revoke",key:share.team!.links[0]!.key});
  await assert.rejects(confirm(ticket));
  await assert.rejects(prepare());
});
test("B10 five unresolved changes per link across direct and chat proposals, released on rejection",async()=>{
  const {open,client,prepare,confirm,team,link}=await linkFixture();
  const {ticket}=(await prepare()).preview!;
  for(let i=0;i<5;i++)await client({action:"propose",base:1,field:"company",value:"Proposal "+i,link});
  await assert.rejects(confirm(ticket));
  await assert.rejects(client({action:"propose",base:1,field:"company",value:"Another",link}));
  await team({action:"resolve",base:1,decision:"rechazar",proposal:(await team({action:"open"})).team!.proposals[0]!.key});
  await confirm(ticket);
  assert.equal((await client(open)).changes?.filter(v=>v.status==="pending").length,5);
});

test("the decision log retains only the last thousand across all links",async()=>{
  const {row,prepare,confirm,client,open,share,team}=await linkFixture();
  await confirm((await prepare()).preview!.ticket);
  const link=share.team!.links[0]!.key;
  const state=row.state as {decisions:unknown[]};
  state.decisions=Array.from({length:1000},(_,i)=>({
    link:i===0?link:"other",field:"company",value:"Old "+i,status:"rejected"
  }));
  const proposal=(await team({action:"open"})).team!.proposals[0]!.key;
  await team({action:"resolve",base:1,decision:"rechazar",proposal});
  const history=(row.state as typeof state).decisions;
  assert.equal(history.length,1000);
  assert.equal((history[0] as {value:string}).value,"Old 1");
  assert.equal((history.at(-1) as {value:string}).value,"A new name");
  assert.deepEqual((await client(open)).changes?.map(d=>d.value),["A new name"]);
  assert.doesNotMatch(JSON.stringify((await client(open)).changes),/link|Old/);
});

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

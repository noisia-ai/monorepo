import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { definition, readCard, publicTitle, reportCards, reading, mutation, destination } from "./insights/boards";
import type { Scope } from "./insights/service";
import type { RequestData,Plan } from "./insights/plan";
import type { Answer } from "./insights/tools";

const r:RequestData={slug:"demo",key:randomUUID(),action:"ask",question:"Private text",language:"es",screen:"overview",
  start:"2026-12-01",end:"2026-12-02",country:"MX",segment:"conversation",focus:"default",
  audience:{networks:["Instagram"],language:"es",author:""}};
const p:Plan={intent:"summary",period:"screen",country:"",network:"",term:""};
const raw={total:999,previous:13,rows:[],kind:"summary",period:"December",timezone:"UTC",href:"/brands/demo/listening",
  subject:"",exampleTopic:"private",examples:[{network:"web",date:"2026-12-01",text:"Secret"}]} as Answer;
const saved=()=>({title:"Conversación",wide:false,definition:definition(r,p,raw)});
const dates:string[]=[];
let total=10;
const scope={slug:"demo",today:"2026-12-20",bounds:{date_from:"2026-11-01",date_to:"2026-12-19"},
  actor:{userType:"client"},source:{timezone:"UTC",overview:async(params:URLSearchParams)=>{
    dates.push(params.toString());
    return {denominator:total,is_current:true,series:[{date:"2026-12-01",mention_count:total}]};
  },mentions:async()=>({records:raw.examples})}} as unknown as Scope;

test("A1 stores a typed query, chosen plot and screen filters only",()=>{
  const d=definition({...r,topic:"t"+"a".repeat(32)},p,raw);
  assert.equal(d.filters.topic,"t"+"a".repeat(32));
  assert.deepEqual(d.filters.audience,r.audience);
  assert.equal(d.plan.type,"kpi");
  assert.doesNotMatch(JSON.stringify(d),/999|Private|Secret|href|slug|key|\btotal\b/);
  assert.throws(()=>definition({...r,csv:"secret"},p,raw));
  assert.throws(()=>destination.parse({key:"a".repeat(20),title:"title",definition:d}));
  assert.throws(()=>mutation.parse({op:"create",visibility:"brand",title:"title",owner:randomUUID()}));
});
test("A1 A2 recompute the card, override its period, stay inside the reader's window",async()=>{
  const first=await readCard(scope,saved(),0,"en");
  assert.equal(first.value?.total,10);
  assert.match(dates.at(-1)!,/start=2026-12-01&end=2026-12-02.*country=MX.*network=Instagram/);
  total=37;
  const current=await readCard(scope,saved(),30,"en");
  assert.equal(current.value?.total,37);
  assert.match(dates.at(-1)!,/start=2026-11-21&end=2026-12-19/);
  assert.doesNotMatch(JSON.stringify(current),/Secret|private|definition|filters|examples|href|timezone|Instagram/);
  assert.equal((await readCard({...scope,bounds:null},saved(),30,"en")).value,null);
});
test("A4 discard private labels, metadata, evidence and funnel before rendering",()=>{
  for(const title of ["κ","cobertura","Se analizaron 300 de 5000","Se procesaron 20 menciones","We analyzed 42","processed total","muestras","embudo","costos","tope automático","cap $2",randomUUID(),"ID de corrida"])
    assert.equal(publicTitle(title,"en"),"Exploration",title);
  const chart={type:"kpi",title:"Daily",encoding:{value:"mentions"},table:{base:"Sample 47",flags:["base_chica"],drill:{0:"private"},columns:[],rows:[]}} as unknown as NonNullable<Answer["chart"]>;
  assert.doesNotMatch(JSON.stringify(reading({...raw,chart},false)),/Sample|flags|drill|private|Secret|href|base_chica/);
  assert.equal(reading({...raw,chart:{...chart,type:"funnel"}},false).chart,undefined);
  assert.throws(()=>reading({...raw,rows:[{name:"procesadas 42",value:1}]},false));
});
test("A5 only current public card data reaches the report, never an absent reading",async()=>{
  const cards=await Promise.all([saved(),saved(),saved()].map(c=>readCard(scope,c,0,"en")));
  const packet=reportCards(cards);
  assert.equal(packet.length,3);
  assert.match(JSON.stringify(packet),/Conversación/);
  assert.doesNotMatch(JSON.stringify(packet),/wide|href|private|Secret|definition|filters|Instagram|999/);
  assert.throws(()=>reportCards([{...cards[0]!,value:null}]));
});

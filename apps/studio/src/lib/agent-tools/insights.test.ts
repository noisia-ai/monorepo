import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { ask,type Scope } from "./insights/service";
import { interval,localPlan,type RequestData } from "./insights/plan";
import { bodyFor,type Account,type Ledger } from "./insights/planner";
import { type Sources } from "./insights/read";

const key=(n:number)=>"t"+String(n).repeat(32);
const request=(question:string):RequestData=>({slug:"prueba",key:randomUUID(),action:"ask",language:"es",
  start:"2026-11-05",end:"2026-12-04",country:"",segment:"conversation",focus:"default",question});
function fixture(team=false){
  const seen:string[]=[];
  const rows=[0,1,2,3,4].map(i=>({key:key(i),name:{es:"Tema "+i,en:"Topic "+i},current:{mentions:4+i},previous:{mentions:3}}));
  const account:Account={calls:{},limit:100000,spent:0};
  const journal:Ledger=async(_,change)=>change(account);
  const source:Sources={timezone:"UTC",
    overview:async params=>{
      seen.push("summary?"+params);
      return {denominator:10,is_current:true,series:[{date:"2026-12-01",mention_count:10}],
        monitoring:{coverage:99,processed:42}} as never;
    },
    topics:async q=>{
      seen.push("topics?"+JSON.stringify(q));
      const allowed=q.preview;
      const topic=q.previewGrowth?rows[4]!:
        rows.find(r=>Array.isArray(allowed)?allowed.includes(r.key):r.key===allowed)??rows[0]!;
      return {last:"2026-12-04",options:{networks:["TikTok"]},current:{mentions:10},previous:{mentions:7},
        groups:[{topics:rows}],preview:{topic,mentions:[{platform:"Canal",published:"2026-12-02",text:"Ejemplo sintético",id:"private"}]}} as never;
    },
    mentions:async params=>{
      seen.push("mentions?"+params);
      return {total_count:3,native:{available_platforms:["TikTok"]},records:[{occurred_at:"2026-12-03",platform:"Canal",
        text_snippet:"Ejemplo sintético",execution_id:"private"}]} as never;
    },
    published:async()=>["draft","published","published"].map((status,i)=>({
      title:"Informe "+i,status,published_at:"2026-12-0"+(4-i),artifacts:[{title:"Capítulo",summary:"Conclusión "+i}]
    }))
  };
  const scope:Scope={actor:{id:randomUUID(),organizationId:"org",userType:team?"noisia_internal":"client",
    primaryRole:team?"noisia_admin":"client_viewer",status:"active"},slug:"prueba",visible:true,
    bounds:{date_from:"2024-01-01",date_to:"2026-12-04"},source,organization:"org",workspace:randomUUID(),brand:randomUUID(),today:"2026-12-04"};
  let calls=0;
  const deps={resolve:async()=>scope,journal,transport:async(body:ReturnType<typeof bodyFor>)=>{
    calls++;
    assert.equal(body.model,"claude-sonnet-5-5");
    assert.equal(body.output_config.format.type,"json_schema");
    assert.doesNotMatch(JSON.stringify(body),/coverage|Ejemplo sintético|budget_tokens|thinking|tool_choice/u);
    const {question}=JSON.parse(body.messages[0]!.content);
    return {id:"private",stop_reason:"end_turn",usage:{input_tokens:200,output_tokens:32},
      content:[{type:"text",text:JSON.stringify(localPlan(question))}]};
  }};
  return {seen,account,scope,source,deps,calls:()=>calls};
}

test("I1–I3 exercise the registered tools with an isolated planner",async t=>{
  process.env.NOISIA_AGENT_TOOLS_ENABLED="true";
  delete process.env.NOISIA_AGENT_INSIGHTS_ENABLED;
  const off=fixture(true);
  assert.equal((await ask(request("total"),off.deps)).state,"unavailable");
  assert.equal(off.calls(),0);
  process.env.NOISIA_AGENT_INSIGHTS_ENABLED="true";
  await t.test("I1: the series counts each root once, even in multiple topics",async()=>{
    const f=fixture();
    const answer=await ask(request("¿Qué cambió este mes?"),f.deps);
    assert.equal(answer.answer?.total,10);
    assert.deepEqual(answer.answer?.rows,[{name:"2026-12-01",value:10}]);
    assert.equal(answer.answer?.subject,"Tema 4");
    assert.equal(answer.answer?.exampleTopic,"Tema 4");
    assert.match(f.seen[0]!,/start=2026-12-01&end=2026-12-04/u);
    assert.doesNotMatch(JSON.stringify(answer),/private|coverage|processed|billing|receipt|estimate|execution_id/u);
    assert.equal(f.calls(),1);
    assert.equal(f.account.spent,720);
    assert.equal(Object.keys(f.account.calls).length,1);
  });
  await t.test("full two-week volume differs from comparing consecutive weeks",()=>{
    for(const q of ["Total de las últimas dos semanas","How many mentions in the last two weeks?"]){
      assert.deepEqual(interval(localPlan(q),request(q),"2026-12-04").range,{from:"2026-11-21",to:"2026-12-04"});
    }
    for(const q of ["Compara el volumen de las dos semanas","Compare the last two weeks"]){
      assert.deepEqual(interval(localPlan(q),request(q),"2026-12-04"),{
        range:{from:"2026-11-28",to:"2026-12-04"},compare:{from:"2026-11-21",to:"2026-11-27"}
      });
    }
  });
  await t.test("I2: the country and literal search reach the typed reader and the link",async()=>{
    const f=fixture();
    const reply=await ask(request("¿Qué dicen de precio en México?"),f.deps);
    assert.equal(reply.answer?.total,3);
    const url=new URL(reply.answer!.href,"https://studio.invalid");
    assert.equal(url.searchParams.get("country"),"MX");
    assert.equal(url.searchParams.get("q"),"precio");
    assert.equal(f.seen[0],"mentions?"+url.searchParams);
    const growth=await ask(request("¿Qué tópicos crecieron en México este mes?"),f.deps);
    assert.equal(growth.answer?.rows[0]?.value,8);
    assert.match(growth.answer!.href,/pais=MX/u);
    assert.equal((await ask({...request("total"),sql:"select 1"},f.deps)).state,"unavailable");
    f.scope.organization="different";
    assert.equal((await ask(request("total"),f.deps)).state,"unavailable");
  });
  await t.test("I3: previous visible publication is re-read on replay",async()=>{
    const f=fixture();
    const req=request("¿Qué explicaba el informe anterior?");
    const initial=(await ask(req,f.deps)).answer!;
    assert.match(initial.subject,/Informe 2 · Capítulo/u);
    assert.match(initial.href,/studies\?chapter=[a-f0-9]{64}$/u);
    f.source.published=async()=>[];
    const revoked=await ask(req,f.deps);
    assert.doesNotMatch(JSON.stringify(revoked),/Conclusión/u);
  });
  await t.test("stance needs both curated pairs on the selected network",async()=>{
    const f=fixture(),r=request("Compara la postura en TikTok");
    assert.equal((await ask(r,f.deps)).answer?.kind,"unavailable");
    f.source.position=[{label:"A",support:key(1),opposition:key(2)},{label:"B",support:key(3),opposition:key(4)}];
    const reply=await ask(r,f.deps);
    assert.equal(reply.answer?.rows.length,4);
    assert.equal(reply.answer?.total,null);
    assert.equal(reply.answer?.previous,null);
    assert.match(reply.answer!.href,/red=TikTok/u);
    assert.equal(reply.answer!.exampleTopic,"Tema 1");
    assert.equal(new URL(reply.answer!.href,"https://studio.invalid").searchParams.get("topico"),key(1));
    const read=f.source.topics;
    f.source.topics=q=>read({...q,preview:"first"});
    const unrelated=await ask(r,f.deps);
    assert.deepEqual(unrelated.answer?.examples,[]);
    assert.equal(unrelated.answer?.exampleTopic,"");
    assert.doesNotMatch(unrelated.answer!.href,/topico=/u);
  });
  await t.test("the team gets a resumable stop and one receipt across concurrent deliveries",async()=>{
    const f=fixture(true),r=request("¿Cuántas menciones?");
    assert.equal((await ask({...r,action:"quote"},f.deps)).state,"unavailable");
    f.account.spent=99000;
    assert.equal((await ask(r,f.deps)).state,"paused");
    assert.equal(f.calls(),0);
    await Promise.all([1,2].map(()=>ask({...r,action:"continue"},f.deps)));
    assert.equal(f.calls(),1);
    const replay=await ask(r,f.deps);
    assert.equal(replay.billing?.receipt,720);
    assert.equal(replay.answer?.total,10);
    assert.equal(f.account.spent,99720);
    f.account.lastActivity=Date.now()-31*60_000;
    assert.equal((await ask(r,f.deps)).billing?.receipt,720);
    assert.equal(f.account.spent,0);
    assert.equal((await ask({...r,question:"otro"},f.deps)).state,"unavailable");
    assert.equal(f.calls(),1);
  });
  await t.test("a client can resume their own question without receiving the ledger",async()=>{
    const f=fixture(),r=request("total");
    f.account.limit=1_000_000;
    f.account.spent=999_000;
    assert.deepEqual(await ask(r,f.deps),{state:"paused"});
    const resumed=await ask({...r,action:"continue"},f.deps);
    assert.equal(resumed.state,"ready");
    assert.equal("billing" in resumed,false);
    assert.equal(f.calls(),1);
  });
  await t.test("authority changes between planning and reading prevent access",async()=>{
    const f=fixture(true);
    let reads=0;
    const res=await ask(request("total"),{...f.deps,resolve:async()=>++reads===1?f.scope:{...f.scope,workspace:randomUUID()}});
    assert.equal(res.state,"unavailable");
    assert.deepEqual(f.seen,[]);
  });
  await t.test("failures before usage release the hold and allow a single retry",async()=>{
    const f=fixture(true);
    for(const code of [401,429,500,"timeout","missing key"]){
      const r=request("total");
      const failed=await ask(r,{...f.deps,transport:async()=>{throw Object.assign(Error("private"),{code});}});
      assert.deepEqual(failed,{state:"unavailable",billing:{receipt:0}});
      assert.equal(f.account.calls[r.key]?.cost,0);
      assert.equal(f.account.spent,0);
    }
    const retry=request("total");
    await ask(retry,{...f.deps,transport:async()=>{throw Error("timeout");}});
    assert.equal((await ask(retry,f.deps)).state,"ready");
    assert.equal((await ask(retry,f.deps)).state,"ready");
    assert.equal(f.calls(),1);
    assert.equal(f.account.spent,720);
  });
  await t.test("the applied audience follows the three readers and their links",async()=>{
    const f=fixture();
    const audience={networks:["Web","Forum"],language:"es",author:"Demo"};
    for(const question of ["total","ejemplos","tópicos"]){
      const reply=await ask({...request(question),audience},f.deps);
      assert.equal(reply.state,"ready");
      const p=new URL(reply.answer!.href,"https://studio.invalid").searchParams;
      assert.deepEqual(p.getAll(question==="total"?"network":question==="ejemplos"?"platform":"red"),audience.networks);
      assert.equal(p.get(question==="tópicos"?"idioma":"language"),"es");
      assert.equal(p.get(question==="tópicos"?"autor":"author"),"Demo");
    }
    assert.match(f.seen[0]!,/network=Web&network=Forum/u);
    assert.match(f.seen[1]!,/platform=Web&platform=Forum/u);
    assert.match(f.seen.at(-1)!,/"networks":\["Web","Forum"\]/u);
  });
  await t.test("untrusted output never becomes a query and a failed send settles at zero",async()=>{
    const f=fixture(true),r=request("total");
    const blocked=await ask(r,{...f.deps,transport:async()=>{throw Error("private");}});
    assert.equal(blocked.state,"unavailable");
    assert.equal(f.account.spent,0);
    assert.equal(f.account.calls[r.key]?.state,"invalid");
    const invalid=await ask(request("total"),{...f.deps,transport:async body=>{
      const result=await f.deps.transport(body);
      return {...result,content:[{type:"text",text:JSON.stringify({...localPlan("total"),sql:"select 1"})}]};
    }});
    assert.equal(invalid.state,"unavailable");
    assert.deepEqual(f.seen,[]);
  });
});

test("attachments require a team session and a fresh grant after reading",async()=>{
  process.env.NOISIA_AGENT_TOOLS_ENABLED=process.env.NOISIA_AGENT_INSIGHTS_ENABLED="true";
  const data={...request("Review the attachment"),csv:"group,count\nA,10"};
  let calls=0;
  const managed=async()=>{calls++;return {state:"ready" as const,aggregate:"A 10"};};
  const client=fixture();
  assert.equal((await ask(data,{resolve:client.deps.resolve,managed})).state,"unavailable");
  assert.equal(calls,0);
  const team=fixture(true);
  assert.equal((await ask(data,team.deps)).state,"unavailable");
  assert.equal(team.calls(),0);
  const original=team.scope;
  let reads=0;
  assert.equal((await ask(data,{resolve:async()=>reads++?{...original,brand:randomUUID()}:original,managed})).state,"unavailable");
  const result=await ask(data,{resolve:team.deps.resolve,managed});
  assert.equal(result.aggregate,"A 10");
  assert.ok(!JSON.stringify(result).includes("group,count"));
});

test("a planless reply belongs only to the same freshly authorized internal reader",async()=>{
  process.env.NOISIA_AGENT_TOOLS_ENABLED=process.env.NOISIA_AGENT_INSIGHTS_ENABLED="true";
  for (const team of [true,false]){
    const {deps}=fixture(team);
    const managed=async()=>({state:"ready" as const,prose:"¿Qué periodo te interesa?"});
    const result=await ask(request("Dime más"),{resolve:deps.resolve,managed});
    assert.deepEqual(result,team?await managed():{state:"unavailable"});
    let reads=0;
    const revoked=await ask(request("Dime más"),{resolve:async()=>++reads===1?deps.resolve():null,managed});
    assert.equal(revoked.state,"unavailable");
  }
});

test("the analyst answers from the filtered Mentions reader without requesting approval",async()=>{
  process.env.NOISIA_AGENT_INSIGHTS_ENABLED=process.env.NOISIA_AGENT_TOOLS_ENABLED="true";
  const {scope,seen,source}=fixture(true);
  const raw={...request("How many results?"),screen:"mentions",topic:key(2),country:"MX",search:"delivery",
    audience:{networks:["instagram"],language:"",author:""}};
  const result=await ask(raw,{resolve:async()=>scope,managed:async()=>({state:"ready",plan:{
    intent:"summary",period:"screen",network:"",country:"",term:""}})});
  const params=new URLSearchParams(seen[0]?.split("?")[1]);
  assert.equal(result.answer?.total,(await source.mentions(params))?.total_count);
  assert.equal(params.get("topic"),raw.topic);
  assert.equal(params.get("q"),"delivery");
  assert.deepEqual(params.getAll("platform"),["instagram"]);
  assert.equal(params.get("country"),"MX");
  assert.equal(params.get("start"),raw.start);
  assert.equal(params.get("end"),raw.end);
  assert.doesNotMatch(JSON.stringify(result),/execution_id|private/);
});

test("the current map topic is resolved in this workspace, including country and network",async()=>{
  const {scope,seen}=fixture(true);
  const raw={...request("Total?"),screen:"topics",topic:key(2),country:"MX",audience:{networks:["TikTok"],author:"",language:""}};
  const deps={resolve:async()=>scope,managed:async()=>({state:"ready" as const,plan:{
    intent:"summary" as const,period:"screen" as const,network:"" as const,country:"",term:""}})};
  const result=await ask(raw,deps);
  assert.equal(result.answer?.total,6);
  assert.match(seen[0]!,/TikTok/);
  assert.match(seen[0]!,/MX/);
  assert.equal((await ask({...raw,topic:key(9)},deps)).answer?.total??null,null);
});

test("a requested scatter uses verified points and the shared chart contract",async()=>{
  const {scope,source}=fixture(true);
  const groups=[{topics:Array.from({length:8},(_,i)=>({key:key(i),name:{es:"Tema "+i,en:"Topic "+i},
    current:{mentions:10+i,interactions:20+i},previous:{mentions:6+i}}))}];
  source.topics=async()=>({groups,current:{mentions:43},last:"2026-12-04"}) as never;
  const result=await ask({...request("Dame una dispersión de menciones e interacciones"),screen:"studies"},
    {resolve:async()=>scope,managed:async()=>({state:"ready",plan:{
      intent:"topics",period:"screen",network:"",country:"",term:"",chart:"scatter"}})});
  assert.equal(result.answer?.chart?.type,"scatter");
  assert.equal(result.answer?.chart?.table.rows.length,8);
  assert.deepEqual(result.answer?.chart?.encoding,{label:"topico",x:"mentions",y:"interacciones"});
  assert.equal(result.answer?.total,43);
  assert.deepEqual(result.answer?.chart?.table.rows[7]?.interacciones,{value:27,text:"27"});
  assert.doesNotMatch(JSON.stringify(result.answer?.chart),/q_[a-f0-9]{12}|t[a-f0-9]{32}/);
});

test("the analyst uses the shared engagement reader without dropping a filter",async()=>{
  const {scope,source}=fixture(true);
  const calls:unknown[]=[];
  source.study=async(tool,input)=>{
    calls.push([tool,input]);
    return {ref:"q_123456789abc",base:{subject:"Brand",label:"conversacion_recolectada",markets:["MX"],
      period:{from:"2026-11-05",to:"2026-12-04"}},total_rows:1,
      columns:[{name:"red",role:"dimension",type:"string",format:"entero"},{name:"interacciones",unit:"interactions",role:"measure",type:"integer",format:"entero"}],
      rows:[{red:{k:"instagram",l:"Instagram"},interacciones:72}]};
  };
  const result=await ask({...request("Interactions by network"),screen:"overview",country:"MX",
    audience:{networks:["instagram"],language:"",author:""}},{resolve:async()=>scope,managed:async()=>({state:"ready",plan:{
      intent:"summary",period:"screen",network:"",country:"",term:"",metric:"engagement",chart:"bar"}})});
  assert.deepEqual(calls,[["engagement.resumen",{agrupar_por:"red",periodo:{from:"2026-11-05",to:"2026-12-04"},pais:"MX",red:"instagram"}]]);
  assert.deepEqual(result.answer?.chart?.table.rows[0]?.interacciones,{value:72,text:"72"});
});

test("topic trends keep one series per topic and refuse a misleading map or funnel",async()=>{
  const {topicPlot}=await import("./insights/chart");
  const topics=["Transit","Delivery"].map((name,i)=>({name:{es:name,en:name},
    current:{mentions:20+i,daily:[{day:"2026-12-04",mentions:20+i}]}})) as never;
  const r={...request("Trends by topic"),country:"MX"},range={from:r.start,to:r.end};
  assert.equal(topicPlot(topics,r,range,"line").chart?.encoding.series,"topico");
  assert.equal(topicPlot(topics,r,range,"map").chart,undefined);
  assert.equal(topicPlot(topics,r,range,"funnel").chart,undefined);
});

test("a sparse default trend still yields a verified total without exposing a small cell",async()=>{
  const {scope,source}=fixture(true);
  source.overview=async()=>({is_current:true,denominator:21,series:[
    {date:"2026-12-02",mention_count:1},{date:"2026-12-03",mention_count:20}]}) as never;
  const result=await ask(request("Total?"),{resolve:async()=>scope,managed:async()=>({state:"ready",plan:{
    intent:"summary",period:"screen",network:"",country:"",term:""}})});
  assert.equal(result.answer?.chart?.type,"kpi");
  assert.equal(result.answer?.chart?.table.rows.length,1);
  assert.deepEqual(result.answer?.chart?.table.rows[0]?.mentions,{value:21,text:"21"});
});

test("a 24 month Overview retains the screen denominator and every daily value",async()=>{
  process.env.NOISIA_AGENT_TOOLS_ENABLED=process.env.NOISIA_AGENT_INSIGHTS_ENABLED="true";
  const {scope,source}=fixture(true);
  const start="2024-12-05";
  const series=Array.from({length:730},(_,i)=>({date:new Date(Date.parse(start)+i*86400000).toISOString().slice(0,10),mention_count:10}));
  source.overview=async()=>({is_current:true,denominator:7300,series}) as never;
  const value=await ask({...request("Total?"),screen:"overview",start},{resolve:async()=>scope,
    managed:async()=>({state:"ready",plan:{intent:"summary",period:"screen",network:"",country:"",term:""}})});
  assert.equal(value.answer?.total,7300);
  assert.equal(value.answer.rows.length,730);
});

test("a client cannot request more history than the brand, even by changing period in the plan",async()=>{
  process.env.NOISIA_AGENT_TOOLS_ENABLED=process.env.NOISIA_AGENT_INSIGHTS_ENABLED="true";
  const f=fixture();
  const scope={...f.scope,bounds:{date_from:"2026-11-05",date_to:"2026-12-04"}};
  const deps={...f.deps,resolve:async()=>scope};
  for(const patch of [{start:"2026-11-04"},{end:"2026-12-05"}])
    assert.equal((await ask({...request("Total?"),...patch},deps)).state,"unavailable");
  assert.equal(f.calls(),0);
  assert.equal((await ask(request("Total?"),deps)).state,"ready");
  scope.bounds.date_from="2026-12-03";
  assert.equal((await ask({...request("Total this week"),start:"2026-12-03"},deps)).answer?.period,"2026-12-03 – 2026-12-04");
});

async function renderAnswer(locale:string,value:import("./insights/tools").Answer){
  const {AnswerCard}=await import("../../components/signal-v2/BrandQuestions");
  const {NextIntlClientProvider}=await import("next-intl");
  const {createElement:h}=await import("react");
  const {renderToStaticMarkup}=await import("react-dom/server");
  Object.assign(globalThis,{React:await import("react")});
  const {readFileSync}=await import("node:fs");
  const messages=JSON.parse(readFileSync("messages/"+locale+".json","utf8"));
  return renderToStaticMarkup(h(NextIntlClientProvider,{locale,timeZone:"UTC",messages,
    children:h(AnswerCard,{value})}));
}
function rejectedChart(locale:string){
  return renderAnswer(locale,{kind:"summary",total:37,previous:null,subject:"",period:"",timezone:"UTC",
    href:"/brands/demo/listening",exampleTopic:"",examples:[],rows:[{name:"Instagram",value:37}],suggestion:"scatter"});
}
test("a rejected chart recommends the localized chart name",async()=>{
  assert.match(await rejectedChart("es-MX"),/dispersión/);
  assert.match(await rejectedChart("en-US"),/scatter plot/);
});
test("a rejected chart keeps its verified figures available",async()=>{
  assert.match(await rejectedChart("en-US"),/Instagram · 37/);
});

for(const [question,period] of [
  ["Total this week","2026-11-28 – 2026-12-02"],
  ["Total este mes","2026-12-01 – 2026-12-02"],
  ["Total de ayer","2026-12-03 – 2026-12-03"]
]) test("V2 · relative periods without mentions today · "+question,async()=>{
  process.env.NOISIA_AGENT_TOOLS_ENABLED=process.env.NOISIA_AGENT_INSIGHTS_ENABLED="true";
  const f=fixture();
  f.scope.bounds!.date_to="2026-12-02";
  const value=await ask({...request(question!),end:"2026-12-02"},f.deps);
  assert.equal(value.state,"ready");
  assert.equal(value.answer?.period,period);
  if(question!.includes("ayer")){
    assert.equal(value.answer?.total,0);
    assert.deepEqual(f.seen,[]);
  } else {
    assert.equal(value.answer?.total,10);
    assert.ok(f.seen.length);
    assert.doesNotMatch(f.seen.join(" "),/2026-12-0[34]/);
  }
});
test("V2 · client comparison does not read outside the brand period",async()=>{
  const f=fixture();
  f.scope.bounds={date_from:"2026-11-26",date_to:"2026-12-02"};
  const response=await ask({...request("Compare total over two weeks"),start:"2026-11-26",end:"2026-12-02"},f.deps);
  assert.equal(response.answer?.total,10);
  assert.ok(f.seen.every(q=>!q.includes("2026-11-21")&&!q.includes("2026-12-04")));
});
test("V2 · all Spanish chart suggestions use an article",async()=>{
  const messages=(await import("../../../messages/es-MX.json")).default;
  for(const label of Object.values(messages.BrandQuestions.chartTypes))assert.match(label,/^un(?:a)? /u);
});

for(const [question,from,priorFrom,priorTo] of [
  ["Total this week","2026-11-28","2026-11-23","2026-11-27"],
  ["Total este mes","2026-12-01","2026-11-29","2026-11-30"],
  ["Compare total over two weeks","2026-11-28","2026-11-23","2026-11-27"]
] as const)test("V3 · equal windows for "+question,async()=>{
  const {screenFilters}=await import("./insights/read");
  const f=fixture();
  f.scope.bounds!.date_to="2026-12-02";
  const r={...request(question),end:"2026-12-02"};
  const filters=screenFilters(r,localPlan(question),f.scope.today,{from:"2024-01-01",to:"2026-12-02"});
  assert.deepEqual(filters.range,{from,to:"2026-12-02"});
  assert.deepEqual(filters.compare,{from:priorFrom,to:priorTo});
  if(question.startsWith("Compare")){
    const result=await ask(r,f.deps);
    assert.equal(result.answer?.previous,10);
    assert.ok(f.seen.some(q=>q.includes("start="+priorFrom+"&end="+priorTo)));
  }
});

test("V3 · no partial prior window when a full comparison cannot fit",async()=>{
  const f=fixture();
  f.scope.bounds={date_from:"2026-11-26",date_to:"2026-12-02"};
  const r={...request("Compare total over two weeks"),start:"2026-11-26",end:"2026-12-02"};
  const value=await ask(r,f.deps);
  assert.equal(value.answer?.previous,null);
  assert.equal(f.seen.filter(q=>q.startsWith("summary?")).length,1);
  const map=await ask({...r,key:randomUUID(),screen:"topics"},f.deps);
  assert.equal(map.answer?.previous,null);
  assert.doesNotMatch(map.answer!.href,/inicioRef/);
});
test("V3 · a screen ending today is ignored for relative plans but checked for a screen read",async()=>{
  const f=fixture();
  f.scope.bounds!.date_to="2026-12-02";
  for(const question of ["Total this week","Total este mes","Compare total over two weeks","Total ayer"]){
    const result=await ask(request(question),f.deps);
    assert.equal(result.state,"ready",question);
  }
  const before=f.seen.length;
  const changed=await ask(request("Total this week"),{resolve:f.deps.resolve,
    managed:async()=>({state:"ready",plan:localPlan("Total")})});
  assert.equal(changed.state,"unavailable");
  assert.equal(f.seen.length,before);
});
for(const locale of ["es-MX","en-US"])test("V3 · the empty yesterday answer names the latest data in "+locale,async()=>{
  const f=fixture();
  f.scope.bounds!.date_to="2026-12-02";
  const result=await ask({...request("Total yesterday"),end:"2026-12-02"},f.deps);
  assert.equal(result.answer?.total,0);
  assert.deepEqual(f.seen,[]);
  const html=await renderAnswer(locale,result.answer!);
  assert.match(html,locale==="es-MX"?/datos hasta el 2 dic 2026/i:/data through Dec 2, 2026/i);
});

import test from "node:test";
import en from "../../../messages/en-US.json";
import es from "../../../messages/es-MX.json";
import assert from "node:assert/strict";
import {measure,type StudySource} from "./evidence";
import {type Violation,editable,prepareWriting,readWriting,revise,validateStory} from "./author";
import {renderStudy} from "./render";
import {compileStudy} from "./document";

const at="2026-12-01T00:00:00.000Z";
const motives=["Delivery","Support"].map((name,i)=>{
  const verbatims=["was quick so I returned","took too long so I did not return"].map((line,j)=>({
    quote:name+" "+line,url:"https://example.invalid/p/"+i+j,platform:"Web",published_at:at}));
  return {motive_key:name.toLowerCase(),wording:{en:{name},es:{name}},layer:"personal",
    layer_record:{proofs:[verbatims[0]!.quote]},mentions:20,mentions_with_trigger_signal:i?6:14,
    mentions_with_barrier_signal:i?14:6,mentions_with_tension:0,by_month:[{key:"2026-12",mentions:20}],verbatims};
});
const data={contract_version:"signal-study-output-v1",generated_at:at,subject:{name:"Parcel service"},
  cut:{start_at:null,end_at:null,corpus_mentions:80},directed:{about_the_subject:40},motives};
const source:StudySource={output:data,questions:["Why do customers return?"],collected:80,cut:"private-cut",
  originals:motives.flatMap(m=>m.verbatims.map(v=>({...v,text:"Original "+v.quote+"."})))};
const facts=measure(source,"en-US");
const story=validateStory(facts,{title:source.questions[0],summary:"The wait matters both at home and when asking for help",
  chapters:motives.map(({motive_key:motive,wording},i)=>{
    const {name}=wording.en;
    return {motive,question:0,balance:i?"barrier":"trigger",finding:name+(i?" can discourage a return":" can bring customers back"),
      interpretation:name+" speed matters when ordering again",contrast:"A late response changes how "+name+" feels",
      limit:"The reasons for the wait in "+name+" are unknown",
      actions:["Check","Time","Improve"].map(v=>({test:v+" "+name,how:"Compare waiting times in "+name}))};
  })});
const edition={revision:1,accent:"teal" as const,story,facts:facts.digest};

test("the full recipe binds the two chapters to their question, measurements and literal sources",()=>{
  const doc=compileStudy(facts,edition);
  assert.equal(doc.pages.length,21);
  assert.equal(doc.pages.filter(p=>p.layout==="chapter-dashboard").length,2);
  assert.equal(doc.pages.filter(p=>p.layout==="campaign-panel" && p.question===0 && p.finding).length,2);
  assert.equal(doc.pages.filter(p=>p.layout==="three-readings").length,4);
  assert.equal(doc.provenance.volume.value,80);
  for(const p of doc.pages){
    for(const {metric,quote} of p.tiles){
      if(metric){
        assert.equal(metric.cut.key,source.cut);
        assert.equal(metric.value,Math.round(100*metric.numerator/metric.base));
        assert.ok(metric.baseLabel && metric.measure);
      }
      if(quote)assert.ok(source.originals.some(o=>o.text.includes(quote.text) && o.url===quote.url));
    }
  }
});
test("unverified text, missing cuts, unsupported directions and hidden fields cannot become facts",()=>{
  for(const originals of [[],source.originals.map(o=>({...o,text:o.text.replace("was","is")})),
    source.originals.map(o=>({...o,platform:"unrelated"}))]){
    assert.throws(()=>measure({...source,originals},"en-US"));
  }
  assert.throws(()=>measure({...source,questions:[]},"en-US"));
  assert.throws(()=>measure({...source,collected:81},"en-US"));
  const without={...data,motives:motives.map(m=>({...m,layer_record:{proofs:["not in original"]}}))};
  assert.equal(measure({...source,output:without},"es-MX").chapters[0]!.layer,"unclear");
  for(const change of [{question:1},{balance:"even"},{motive:"wrong"},{finding:"No connection"},{cost:1}]){
    assert.throws(()=>validateStory(facts,{...story,chapters:[{...story.chapters[0],...change},story.chapters[1]]}));
  }
  for(const title of ["Unverified 99%","Claude model","Prompt text","<script>","Internal coverage","Muestra de 20","Tope 0.30","Internal model","Private run id"]){
    assert.throws(()=>validateStory(facts,{...story,title}));
  }
});
test("human changes are immutable children, with reproducible pinned output and no private projection",()=>{
  const next=revise(facts,edition,{...editable(edition),title:"What helps a customer return?",accent:"ink"});
  const view=renderStudy(facts,next);
  assert.equal(next.revision,2);
  assert.notEqual(edition.story.title,next.story.title);
  assert.deepEqual(view,renderStudy(facts,JSON.parse(JSON.stringify(next))));
  assert.notEqual(view.manifest.html,renderStudy(facts,edition).manifest.html);
  assert.throws(()=>renderStudy(facts,{...edition,facts:"0".repeat(64)}));
  assert.doesNotMatch(view.html,/private-cut|source_engine|\{\{[A-Z_]+\}\}/u);
  assert.equal(view.html.match(/<section class="slide"/gu)?.length,21);
});
test("only authoring uses the recipe model and even rejected responses retain usage",()=>{
  const env={NOISIA_STUDY_XL_INPUT_USD_PER_MTOK:"5",NOISIA_STUDY_XL_OUTPUT_USD_PER_MTOK:"25"};
  const plan=prepareWriting(facts,env);
  assert.equal(plan.body.model,"claude-opus-5-5");
  assert.doesNotMatch(JSON.stringify(plan.body),/private-cut|example.invalid|tool_choice|thinking/u);
  const reply={id:"synthetic",model:plan.body.model,usage:{input_tokens:100,output_tokens:100},stop_reason:"end_turn",
    content:[{type:"text",text:JSON.stringify(story)}]};
  assert.deepEqual(readWriting(facts,plan,reply).edition,edition);
  assert.equal(prepareWriting(facts,{...env,NOISIA_STUDY_XL_MODEL:"claude-sonnet-5-5"}).body.model,"claude-sonnet-5-5");
  assert.ok(prepareWriting(facts,{...env,NOISIA_STUDY_XL_CAP_MICRO_USD:"1"}).paused);
  for(const change of [{stop_reason:"max_tokens"},{content:[]},{model:"wrong"}]){
    const response=readWriting(facts,plan,{...reply,...change});
    assert.equal(response.edition,null);
    assert.equal(response.receipt.charge,3000);
  }
});

test("telecom facts, quoted wording and query links remain literal, with layer proof on its own post",()=>{
  const phrase="esto muestra que aún hay señal en la estación";
  const name="Cobertura";
  const question="¿Dónde falla la cobertura de la red 5G?";
  const verbatims=["https://www.youtube.com/watch?v=abc_2&t=100","https://m.facebook.com/permalink.php?story_fbid=2&id=3"]
    .map((url,i)=>({url,platform:i?"facebook":"youtube",published_at:at,quote:i?"La cobertura se corta antes de llegar a casa":phrase}));
  const proof="se corta";
  const output={...data,subject:{name:"Red sintética 5G"},motives:[motives[0],{...motives[1],wording:{en:{name},es:{name}},
    verbatims,layer_record:{proofs:[proof]}}]};
  const input={...source,questions:[question],output,originals:[...source.originals,...verbatims.map(v=>({...v,text:v.quote}))],
    layerPosts:[{motive:"support",layer:"personal",proof,text:"El servicio se corta al marcar"}]};
  const observed=measure(input,"es-MX");
  assert.equal(observed.chapters[1]!.layer,"personal");
  assert.equal(observed.chapters[1]!.quotes[0]!.text,phrase);
  assert.equal(observed.questions[0],question);
  assert.equal(observed.subject,"Red sintética 5G");
  assert.equal(measure({...input,layerPosts:[{...input.layerPosts[0]!,text:"Hay señal"}]},"es-MX").chapters[1]!.layer,"unclear");
  for(const other of ["Costo de envío","Entrega en 24 horas","Free samples","Cobertura"]){
    output.motives[1]!.wording.es.name=other;
    const seen=measure(input,"es-MX");
    assert.equal(seen.chapters[1]!.name,other);
    for(const label of [other,other.toLowerCase(),other.toUpperCase().normalize("NFD").replace(/\p{M}/gu,"")]){
      const finding="La "+label+" cambia la decisión";
      const generated={...story,chapters:[story.chapters[0],{...story.chapters[1],finding}]};
      assert.equal(validateStory(seen,generated).chapters[1]!.finding,finding);
      assert.throws(()=>validateStory(seen,{...generated,summary:"Hay 83 casos de muestra"}));
    }
  }
});
test("source host is unambiguous",async()=>{
  const {sourceLink}=await import("./evidence");
  assert.ok(sourceLink("https://example.invalid/view?a=1&b=2"));
  for(const url of ["http://example.invalid","https://user@example.invalid","https://example.invalid/#a",
    "https://youtube.com.example.invalid/watch?v=1","https://facebook.com%2eexample.invalid","https://www.yоutube.com/watch","https://youtube.com\\@other.invalid","https://@example.invalid"])
    assert.equal(sourceLink(url),false);
});
test("human edits choose the question and finding, never attach spurious metrics to proposed tests",()=>{
  const revised=measure({...source,questions:[...source.questions,"Where is the wait?"]},"en-US");
  const changes=editable(edition);
  changes.chapters[0]!.finding="Buyers expect a reply within 24 hours";
  changes.chapters[0]!.question=1;
  const save=()=>revise(revised,{...edition,facts:revised.digest},changes);
  const doc=compileStudy(revised,save());
  assert.equal(doc.pages[2]!.question,1);
  assert.equal(doc.pages[6]!.title,changes.chapters[0]!.finding);
  for(const page of doc.pages)if(["campaign-panel","next-phase","where-to-act"].includes(page.layout))
    assert.ok(page.tiles.every(t=>!t.metric));
  for(const summary of ["sample size 42","Costo interno de 2 USD","20 processed mentions","run_id=private","kappa 0.8","Muestra de 50"]){
    changes.summary=summary;
    assert.throws(save);
  }
});
test("a valid billed response survives an overestimate of remaining room",()=>{
  const plan=prepareWriting(facts,{NOISIA_STUDY_XL_INPUT_USD_PER_MTOK:"1",NOISIA_STUDY_XL_OUTPUT_USD_PER_MTOK:"1"});
  const paid=readWriting(facts,plan,{id:"charged",usage:{input_tokens:plan.estimate+1,output_tokens:1},model:plan.body.model,
    stop_reason:"end_turn",content:[{type:"text",text:JSON.stringify(story)}]});
  assert.ok(paid.receipt.charge>plan.estimate && paid.edition);
});

test("the shared step persists dispatch first, separates HTTP refusals, lost connections and paid failures",async()=>{
  const {writeEdition}=await import("./author");
  const env={NOISIA_STUDY_XL_INPUT_USD_PER_MTOK:"1",NOISIA_STUDY_XL_OUTPUT_USD_PER_MTOK:"1"};
  const plan=prepareWriting(facts,env);
  const response={id:"synthetic",usage:{input_tokens:19,output_tokens:23},model:plan.body.model,stop_reason:"end_turn",content:[]};
  for(const [send,expected,amount] of [
    [async()=>new Response(null,{status:429}),"unused",0],
    [async()=>new Response(null,{status:529}),"unused",0],
    [async()=>{throw Object.assign(Error(),{cause:{code:"ENOTFOUND"}});},"unused",0],
    [async()=>{throw Error("timeout");},"unknown",null],
    [async()=>Response.json(response),"billed",42],
    [async()=>Response.json({...response,content:[{type:"text",text:JSON.stringify(story)}]}),"written",42]
  ] as const){
    const events:string[]=[];
    await writeEdition(facts,plan,{dispatch:async()=>{events.push("sent");return 14;},
      send:async()=>{events.push("send");return send();},
      settle:async(marker,result,charge)=>{assert.equal(marker,14);assert.equal(charge,amount);events.push(result.kind);}});
    assert.deepEqual(events,["sent","send",expected]);
  }
});

test("conversion, Chromium and database failures have actionable, redacted team-only diagnostics",async()=>{
  const {printStudy}=await import("./pdf");
  const {reportStudyFailure}=await import("./publication");
  const logs:unknown[]=[];
  const log=console.error;
  try{
    console.error=(...args)=>{logs.push(args);};
    const unavailable=await printStudy({} as never,{launch:async()=>{throw Error("private secret");}}).catch(e=>e);
    for(const [error,reason] of [[unavailable,"chromium"],[Error("invalid_presentation"),"presentationError"],[{code:"23505",detail:"private"},"conflict"],
      [{code:"42P01",message:"private"},"database"],[Error("private"),"service"],[Error("mapa_reemplazado"),"mapa_reemplazado"]] as const){
      assert.deepEqual(reportStudyFailure(error,"publish",true),{kind:"failure",reason});
      assert.equal(reportStudyFailure(error,"read",false),null);
    }
    assert.equal(logs.length,12);
    assert.doesNotMatch(JSON.stringify(logs),/private|secret|42P01/u);
  }finally{console.error=log;}
});

test("download accepts only published formats and cannot change the recipient scope",async()=>{
  const {command}=await import("./publication");
  const download={op:"download",token:"z".repeat(43)};
  assert.ok(command.safeParse(download).success);
  for(const format of ["pdf","pptx"])assert.ok(command.safeParse({...download,format}).success);
  for(const extra of [{format:"xml"},{format:"pptx",team:true},{revision:"other"},{file:"private"}])
    assert.equal(command.safeParse({...download,...extra}).success,false);
});

test("a focused rewrite preserves human edits, theme and independent survey",()=>{
  const parent={...edition,revision:2,headings:["Delivery times","Response times"],
    survey:{chapter:2 as const,batch:"a".repeat(64),source:"b".repeat(64),percent:[40,35,25]},
    theme:{logo:"faro" as const,icons:"delivery" as const,revisions:[1,2]}};
  const env={NOISIA_STUDY_XL_INPUT_USD_PER_MTOK:"5",NOISIA_STUDY_XL_OUTPUT_USD_PER_MTOK:"25"};
  const plan=prepareWriting(facts,env,{parent,chapter:1});
  const packet=JSON.parse(plan.body.messages[0]!.content);
  assert.equal(packet.chapters.length,1);
  assert.doesNotMatch(JSON.stringify(packet),/Support|Response times|percent":|example.invalid/u);
  const reply=(paragraph:string)=>readWriting(facts,plan,{model:plan.body.model,id:"test",
    usage:{input_tokens:100,output_tokens:100},stop_reason:"end_turn",content:[{type:"text",text:JSON.stringify({paragraph})}]}).edition;
  assert.equal(reply("Sample size 30"),null);
  const interpretation="Arrival times affect the next purchase";
  const child=reply(interpretation);
  assert.ok(child);
  const expected=structuredClone(parent);
  expected.story.chapters[0]!.interpretation=interpretation;
  assert.deepEqual(child,{...expected,revision:3});
  const built=renderStudy(facts,child);
  assert.equal(built.pages.length,22);
  assert.equal(built.pages[8]!.title,"Response times");
  assert.equal(built.manifest.theme.logo,"faro");
  assert.equal(built.pages[14]!.title,"Survey · Separate comparison");
  assert.ok(built.pages[14]!.text.includes("40% of rated survey responses"));
  assert.deepEqual(built.pages[9],renderStudy(facts,edition).pages[9]);
  assert.doesNotMatch(built.html,/a{64}|b{64}/u);
});

test("presentation diagnostics keep only fixed codes",async()=>{
  const {presentationFailure}=await import("./pdf");
  assert.equal(presentationFailure(Error("study_text_outside_slide")),"study_text_outside_slide");
  assert.equal(presentationFailure(Error("page.evaluate: Error: missing_svg_matrix\nprivate")),"missing_svg_matrix");
  for(const e of [Error("invalid_source_link private"),"private",new Error("secret")])
    assert.equal(presentationFailure(e),"invalid_presentation");
});

test("source labels are not authored chapter headings",()=>{
  const original=structuredClone(facts);
  original.chapters[0]!.name="Budget";
  const revision={...edition,revision:2};
  assert.equal(compileStudy(original,revision).pages[2]!.title,"Budget");
  assert.throws(()=>compileStudy(original,{...revision,headings:["Internal budget USD",null]}),/invalid_chapter_heading/);
});

test("a bilingual price study keeps source promotions and quoted labels but never internal data",()=>{
  for(const language of ["en-US","es-MX"] as const){
    const es=language==="es-MX";
    const name=es?"Costo del combo":"Combo cost";
    const priced=measure({...source,questions:[es?"¿Qué cambia con el 2x1?":"What changes with 2x1?"],output:{
      ...data,motives:[{...motives[0],wording:{en:{name},es:{name}}},motives[1]]}},language);
    const draft={...story,title:priced.questions[0],summary:es?"El costo y el precio del 2x1 caben en el presupuesto.":"The cost and price of 2x1 fit the budget.",
      chapters:[{...story.chapters[0],finding:es?"«Costo del combo» cambia la elección.":'“Combo cost” shapes the choice.'},story.chapters[1]]};
    const plan=prepareWriting(priced,{NOISIA_STUDY_XL_INPUT_USD_PER_MTOK:"1",NOISIA_STUDY_XL_OUTPUT_USD_PER_MTOK:"1"});
    const response=(summary:string)=>readWriting(priced,plan,{id:"synthetic",model:plan.body.model,usage:{input_tokens:2,output_tokens:3},
      stop_reason:"end_turn",content:[{type:"text",text:JSON.stringify({...draft,summary})}]});
    const written=response(draft.summary);
    assert.deepEqual(written.edition?.story,draft);
    assert.ok(compileStudy(priced,written.edition).pages.length);
    for(const bad of ["USD 0.40","Opus","sample of 500","28,000 processed","run id","tope 0.30","κ","MXN","micro_usd",
      "e3184d75-8832-42a3-b0dc-55c0a5c13e18","cobertura interna","tamaño de muestra","Sale 3x1","Just 2","«inventado»","@test"]){
      assert.equal(response(bad).edition,null,bad);
    }
  }
});

test("verified study terms include counts, currency vocabulary, percentages and provider subjects",()=>{
  const first=structuredClone(facts.chapters[0]!);
  first.name="50% discount";
  first.quotes[0]!.text="El precio de 2 piezas no alcanza.";
  const observed={...facts,subject:"Voyage",chapters:[first,facts.chapters[1]!],
    questions:["Pagan en dólares en la frontera."]};
  const draft={...story,chapters:[{...story.chapters[0],finding:"50% discount matters to buyers"},story.chapters[1]]};
  for(const summary of ["Pagan en dólares en la frontera.","El precio de 2 piezas no alcanza.",
    "Voyage attracts buyers.","Pen quality drives choice","Pagan en pesos o euros."])
    assert.equal(validateStory(observed,{...draft,summary}).summary,summary);
  for(const summary of ["Precio de 7 piezas","El precio es 2 dólares","Voyage cobra 2 pesos",
    "Opus attracts buyers.","Discount of 2%","A 50% discount on 2% of items"])
    assert.throws(()=>validateStory(observed,{...draft,summary}));
});

test("one correction uses only the unused reservation, with redacted feedback and separate receipts",async()=>{
  const {writeEdition}=await import("./author");
  const base=prepareWriting(facts,{NOISIA_STUDY_XL_INPUT_USD_PER_MTOK:"5",NOISIA_STUDY_XL_OUTPUT_USD_PER_MTOK:"25"});
  for(const mode of ["valid","invalid","no_room","lost","stale"]){
    const plan=mode==="no_room"?{...base,estimate:200}:base;
    const receipts:string[]=[];
    let sends=0;
    const outcome=await writeEdition<number,string>(facts,plan,{
      dispatch:async reserve=>{assert.equal(reserve,plan.estimate);return 1;},
      send:async body=>{
        sends++;
        assert.equal(body.model,plan.pricing.model);
        if(sends===2){
          const {violations}=JSON.parse(body.messages[0]!.content);
          assert.deepEqual(violations.map((v:Violation)=>[v.field,v.rule]),[["title","amount"],["summary","internal_detail"]]);
          assert.doesNotMatch(JSON.stringify(body),/0\.40|private instructions|USD|secret phrase/);
          if(mode==="lost")throw Error("interrupted");
        }
        const value=mode==="valid"&&sends===2?story:{...story,title:"USD 0.40",summary:"Prompt: private instructions and secret phrase"};
        return Response.json({id:"r"+sends,usage:{input_tokens:10,output_tokens:3},model:body.model,
          stop_reason:"end_turn",content:[{type:"text",text:JSON.stringify(value)}]});
      },
      correct:async(marker,result,charge,reserve)=>{
        assert.equal(marker,1);
        assert.ok(charge+reserve<=plan.estimate);
        receipts.push(result.request!);
        return mode==="stale"?{done:"rejected"}:{next:2};
      },
      settle:async(marker,result)=>{
        assert.equal(marker,sends);
        receipts.push("request" in result&&result.request||"unknown");
        return result.kind==="billed"?"rejected":result.kind;
      }
    });
    const twice=mode!=="no_room"&&mode!=="stale";
    assert.equal(sends,twice?2:1);
    assert.deepEqual(receipts,twice?["r1",mode==="lost"?"unknown":"r2"]:["r1"]);
    assert.equal(outcome,mode==="valid"?"written":mode==="lost"?"unknown":"rejected");
  }
});

test("rejection diagnostics retain only the field and rule and never enter the reader dictionary",async()=>{
  const {writingDiagnostics,rejectionRule}=await import("./author");
  const {readerMessages}=await import("../../i18n/reader-messages");
  const saved=writingDiagnostics([{field:"chapters.0.limit",rule:"unsupported_number",fragment:"88711"}]);
  assert.deepEqual(saved,[{field:"chapters.0.limit",rule:"unsupported_number"}]);
  assert.equal(rejectionRule(saved),"unsupported_number");
  assert.equal(rejectionRule([{rule:"private prose"}]),undefined);
  for(const lang of ["en-US","es-MX"] as const){
    const dict=lang==="en-US"?en:es;
    assert.ok(dict.StudyExample.rejection.unsupported_number);
    const reader=readerMessages(dict,lang);
    assert.doesNotMatch(JSON.stringify(reader.StudyExample),/unsupported_number|retryWriting|unsupported_quote/);
  }
});

test("a shared motive name stays literal in a Spanish edition",()=>{
  const spanish=measure(source,"es-MX");
  assert.deepEqual(spanish.chapters.map(ch=>ch.name),facts.chapters.map(ch=>ch.name));
  const chapters=story.chapters.map((ch,n)=>({...ch,finding:spanish.chapters[n]!.name+" influye en la decisión de volver"}));
  assert.deepEqual(validateStory(spanish,{...story,chapters}).chapters,chapters);
  assert.notEqual(spanish.digest,facts.digest);
});

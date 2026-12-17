import test from "node:test";
import assert from "node:assert/strict";
import {measure,type StudySource} from "./evidence";
import {editable,prepareWriting,readWriting,revise,validateStory} from "./author";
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
  for(const title of ["Unverified 99%","Claude model","Prompt text","<script>","Coverage","Muestra"]){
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

import test from "node:test";
import assert from "node:assert/strict";
import { studyBookEstimate, reviseStudyBook, parseBook, proposeStudyBook, studyPackets, bookSimilarity } from "./signal-study-book";
import { SIGNAL_STUDY_AGENT_TEMPLATE_V1 as recipe, SIGNAL_STUDY_DEFAULT_TEMPLATE_V1 } from "./signal-study-v1";

const rows=Array.from({length:40},(_,i)=>({id:"e"+i,text:"synthetic "+i,direction:i===39?"mixed":"trigger",
  target:i===38?"alternative":"category",topics:i===37?["rare","common"]:["common"],network:i===36?"small":"main"}));
const motive={key:"time",name:"Time",definition:"Time saved on a trip, excluding money",
  direction:"trigger" as const,target:"category" as const,layer:"personal" as const,rationale:"Time is finite",evidence:["e1"]};

test("minority buckets survive and the previous recipe remains unmodified",()=>{
  assert.equal(SIGNAL_STUDY_DEFAULT_TEMPLATE_V1.author,undefined);
  assert.equal(recipe.author?.model,"claude-sonnet-5-5");
  const packets=studyPackets(rows,15);
  packets.forEach((packet,i)=>{
    assert.equal(new Set(packet.extracts.map(x=>x.id)).size,15);
    assert.ok(packet.extracts.some(x=>x.id==="e"+[37,39,38,36][i]));
  });
});

test("read each packet independently and repair only an invalid reading",async()=>{
  const calls:string[]=[];
  const book=await proposeStudyBook(recipe,{},studyPackets(rows,15),async(key,request)=>{
    calls.push(key);
    if(key==="read_direction") return {motives:[{...motive,evidence:["missing"]}]};
    if(key==="consolidate")assert.equal(JSON.parse(request.payload).data.readings.length,4);
    return {motives:[motive]};
  });
  assert.equal(book.motives.length,1);
  assert.deepEqual(calls,["read_topics","read_direction","read_direction_repair","read_target","read_network","consolidate"]);
});

test("never repair a transport failure or send a third request",async()=>{
  for(const kind of ["transport","malformed"]){
    let calls=0;
    await assert.rejects(proposeStudyBook(recipe,{},studyPackets(rows,15),async()=>{
      calls++;
      if(kind==="transport")throw new Error("interrupted");
      return {};
    }));
    assert.equal(calls,kind==="transport"?1:2);
  }
});

test("dominance counts distinct cited ids and overlap stays advisory",()=>{
  const ids=new Set(["e1","e2","e3"]);
  assert.throws(()=>parseBook({motives:[{...motive,evidence:["e1","e2"]}]},ids,.5),/dominance/);
  const parsed=parseBook({motives:[motive,{...motive,key:"other"}]},ids,.5);
  assert.equal(bookSimilarity(parsed)[0]?.jaccard,1);
});

test("an editor cannot overwrite a newer plan or invent evidence",()=>{
  const original={motives:[motive],revision:1,similarity:[]};
  const next=reviseStudyBook(original,1,[{...motive,name:"Shorter trip",layer:"social"}]);
  assert.equal(next.revision,2);
  assert.equal(next.motives[0]?.layer,"social");
  assert.equal(original.motives[0]?.name,"Time");
  assert.throws(()=>reviseStudyBook(next,1,[motive]),/conflict/);
  assert.throws(()=>reviseStudyBook(next,2,[{...motive,evidence:["x"]}]),/evidence/);
});

test("residual discovery covers mixed and unassigned roots without rewriting the approved book",async()=>{
  const {looseStudyRoots,supplementStudyBook}=await import("./signal-study-book");
  assert.deepEqual(looseStudyRoots(rows,new Set(["e0","e39"])).map(x=>x.id),rows.slice(1).map(x=>x.id));
  const current={motives:[motive],revision:2,similarity:[]};
  const deleted={...motive,key:"deleted",name:"old",definition:"old"};
  const fresh={...motive,key:"new",name:"New reason",definition:"distinct"};
  const next=supplementStudyBook(current,[{...current,motives:[deleted]}],[deleted,motive,fresh]);
  assert.deepEqual(next.proposed,["new"]);
  assert.deepEqual(next.motives,[motive,fresh]);
});

test("guided quotes must be literal and omit private identifiers",async()=>{
  const {safeGuidedQuote}=await import("./signal-study-book");
  assert.ok(safeGuidedQuote("abc","123abc"));
  assert.ok(!safeGuidedQuote("extra","123abc"));
  for(const privateText of ["@sample","123 456 789","Synthetic Person"])assert.equal(safeGuidedQuote(privateText,privateText),false);
});

test("priority normalizes target rates, respects both floors and ranks ties consistently",async()=>{
  const {studyPriorities}=await import("./signal-study-book");
  const a={motive_key:"a",mentions:30,share_of_directed:.3,layer:"personal",layer_record:{posts:20},
    by_target:{own_brand:10,competitor_brand:10}};
  const floors={motive_min_mentions:15,layer_mentions_per_motive:20};
  const scores=studyPriorities([a,{...a,motive_key:"social",layer:"social"},{...a,motive_key:"cultural",layer:"cultural"},
    {...a,mentions:14},{...a,layer_record:{posts:19}},{...a,motive_key:"b"}],{own_brand:20,category:50,competitor_brand:50},floors);
  assert.deepEqual(scores.map(x=>x.key),["a","b","social","cultural"]);
  assert.equal(scores[0]?.specificity,.5/(.5+.1));
  assert.equal(studyPriorities([a],{},{...floors,motive_min_mentions:31}).length,0);
  assert.equal(studyPriorities([a],{},floors)[0]?.specificity,null);
});

test("quote includes a repair and its previous output for all four strata and consolidation",()=>{
  const price=studyBookEstimate(recipe,{});
  const extra=2*(Math.ceil(12000/3.2)+64);
  assert.equal(price.reading, 2*(2*(4096+18750)+64000*10)+extra);
  assert.equal(price.consolidation,2*(2*(4096+4*64000)+64000*10)+extra);
  assert.equal(price.total,4*price.reading+price.consolidation);
  assert.equal(studyBookEstimate(recipe,{NOISIA_STUDY_AUTHOR_INPUT_USD_PER_MTOK:"4",NOISIA_STUDY_AUTHOR_OUTPUT_USD_PER_MTOK:"20"}).total,2*price.total);
  assert.throws(()=>studyBookEstimate(recipe,{NOISIA_STUDY_AUTHOR_INPUT_USD_PER_MTOK:""}));
});

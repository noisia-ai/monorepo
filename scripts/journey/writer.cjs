const assert=require("node:assert/strict");
const calls=new Map();
module.exports=function author(body){
  assert.equal(body.model,"claude-opus-5-5");
  assert.equal(body.output_config.format.type,"json_schema");
  assert.equal(body.thinking,undefined);
  assert.equal(body.tool_choice,undefined);
  assert.equal(body.messages.length,1);
  const data=JSON.parse(body.messages[0].content);
  assert.deepEqual(data.questions,["What brings people back and what makes them leave?","How do delivery times affect repeat orders?"]);
  const chat=data.subject==="Parcel delivery";
  if(chat)assert.equal(data.language,"es-MX");
  else assert.equal(data.subject,"Delivery services");
  assert.equal(data.chapters.length,2);
  const chapters=data.chapters.map(({key,name,balance,evidence,percentages})=>{
    assert.ok(["delivery","service"].includes(key));
    const delivery=key==="delivery";
    assert.equal(balance,delivery?"trigger":"barrier");
    assert.deepEqual(percentages.map(p=>p.value),delivery?[50,70,30,0]:[50,30,70,0]);
    assert.ok(evidence.length===2 && evidence.every(line=>line.includes(key)));
    const actions=delivery?[
      ["Test a shorter slot","Offer a narrower window to customers on the same route."],
      ["Send an arrival notice","Compare a notice at dispatch with a reminder before arrival."],
      ["Flag a delay","Tell the buyer when a delivery slips beyond its window."]
    ]:[
      ["Set a response window","Offer a callback time when a request arrives."],
      ["Keep the same contact","Let a returning customer reach the person who opened the case."],
      ["Check the resolution","Ask whether the first reply resolved the request."]
    ];
    return {question:0,motive:key,balance,
      finding:delivery?name+" is more often a reason to return":name+" is more often a reason to leave",
      interpretation:delivery?"An early parcel gives a buyer a reason to order again.":"An unanswered request makes the next order less appealing.",
      contrast:delivery?"Some buyers stopped ordering after a late arrival.":"A quick reply can also bring a buyer back.",
      limit:delivery?"The posts do not report the promised delivery window.":"The posts cannot explain why a reply took longer.",
      actions:actions.map(([test,how])=>({test,how}))};
  });
  const story={title:data.questions[0],summary:"Early parcels encourage another order while waiting for help can put buyers off",chapters};
  if(chat)return Response.json({model:body.model,id:"synthetic-chat",stop_reason:"end_turn",
    usage:{input_tokens:540,output_tokens:400},content:[{type:"text",text:JSON.stringify(story)}]});
  const key=data.chapters[0].evidence[0];
  const call=(calls.get(key)??0)+1;
  calls.set(key,call);
  assert.equal(data.language,call===1?"es-MX":"en-US");
  if(call===1)return new Response(null,{status:529});
  if(call===3||call===6){
    assert.deepEqual(data.violations,[{field:"summary",rule:"unsupported_number",fragment:"139"}]);
    assert.doesNotMatch(JSON.stringify(data),/invented reading/);
  }else assert.equal(data.violations,undefined);
  if([2,3,5].includes(call))return Response.json({model:body.model,id:"synthetic-invalid-"+call,stop_reason:"end_turn",
    usage:{input_tokens:10,output_tokens:3},content:[{type:"text",text:JSON.stringify({...story,summary:"An invented reading of 139 cases."})}]});
  if(call===4)throw Error("connection interrupted after send");
  assert.equal(call,6);
  return Response.json({model:body.model,id:"synthetic-author",stop_reason:"end_turn",
    usage:{input_tokens:540,output_tokens:400},content:[{type:"text",text:JSON.stringify(story)}]});
};

import test from "node:test";
import assert from "node:assert/strict";
import {queryTransport} from "./mention-query";
import {mentionSearchHref} from "../../components/ui/UiNavigation";

test("the command keeps the active lens and period without forwarding pagination or another search",()=>{
  const url=mentionSearchHref("/mentions","café OR tea", "?author=A&start=2026-10-01&platform=one&platform=two&conversation_segment=conversation&q=test&cursor=secret");
  assert.equal(url,"/mentions?view=all_conversations&q=caf%C3%A9+OR+tea&start=2026-10-01&conversation_segment=conversation&platform=one&platform=two&author=A");
});
test("only the query is embedded and transport errors contain no provider body",async()=>{
  const org=async()=>"first", enabled=async()=>true;
  assert.equal(await queryTransport(org,{}),undefined);
  const env={VOYAGE_API_KEY:"synthetic",NOISIA_WORKSPACE_EMBEDDINGS_PROVIDER_ENABLED:"true"};
  const embed=(await queryTransport(org,env,async(_,init)=>{
    const sent=JSON.parse(String(init?.body));
    assert.equal(sent.input_type,"query");
    assert.deepEqual(sent.input,["delivery"]);
    return Response.json({data:[{embedding:[1]}],usage:{total_tokens:2}});
  },enabled))!;
  assert.deepEqual(await embed("delivery"),{tokens:2,embedding:[1]});
  await assert.rejects((await queryTransport(org,env,async()=>new Response("internal",{status:500}),enabled))!("tea"),/^Error: query_embedding_unavailable$/);
});

test("search defaults to text even with corpus embeddings when this organization is off",async()=>{
  const env={VOYAGE_API_KEY:"synthetic",NOISIA_WORKSPACE_EMBEDDINGS_PROVIDER_ENABLED:"true"};
  const seen:string[]=[];
  const read=async(key:string,org:string|null)=>{
    seen.push(key+"/"+org);
    return org==="first";
  };
  const send=async()=>assert.fail("unexpected provider call");
  assert.equal(await queryTransport(async()=>"other",env,send,read),undefined);
  assert.equal(await queryTransport(async()=>undefined,env,send,read),undefined);
  assert.equal(await queryTransport(async()=>"first",env,send,async()=>{throw Error();}),undefined);
  assert.equal(typeof await queryTransport(async()=>"first",env,send,read),"function");
  assert.deepEqual(seen,["search/other","search/first"]);
});

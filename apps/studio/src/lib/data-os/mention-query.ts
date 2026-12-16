import {SIGNAL_WORKSPACE_EMBEDDING_PROFILE_V1 as profile} from "@noisia/query-engine";
import type {QueryTransport} from "@noisia/db/mention-search";

export function queryTransport(env:Record<string,string|undefined>=process.env,send:typeof fetch=fetch):QueryTransport|undefined {
  if(!env.VOYAGE_API_KEY || env.NOISIA_WORKSPACE_EMBEDDINGS_PROVIDER_ENABLED!=="true")return;
  return async text=>{
    const response=await send("https://api.voyageai.com/v1/embeddings",{
      method:"POST",redirect:"error",cache:"no-store",signal:AbortSignal.timeout(1600),
      headers:{Authorization:"Bearer "+env.VOYAGE_API_KEY,"Content-Type":"application/json"},
      body:JSON.stringify({input:[text],model:profile.model,input_type:"query",
        output_dimension:profile.dimensions,output_dtype:profile.output_dtype,truncation:false})
    });
    if(!response.ok)throw Error("query_embedding_unavailable");
    const result=await response.json();
    return {embedding:result.data?.[0]?.embedding,tokens:result.usage?.total_tokens};
  };
}

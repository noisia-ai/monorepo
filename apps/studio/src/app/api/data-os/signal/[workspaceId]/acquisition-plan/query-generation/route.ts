import { formatMicroUsd, parseUsdToMicroUsd } from "@noisia/query-engine";
import { openUnits, sealUnits } from "@/lib/api/operation-quote";
import { operationView } from "@/lib/api/operation-view";
import { z } from "zod";

import { loadSignalWorkspaceContextForManagement } from "@/app/api/data-os/_lib/load";
import {
  generateSignalAcquisitionQueryDraftsProductV1,
  loadSignalAcquisitionQueryGenerationPreflightProductV1
} from "@/lib/data-os/signal-acquisition-query-composer";
import {
  createAnthropicSignalAcquisitionQueryProviderV1,
  loadSignalAcquisitionQueryComposerPlatformConfigurationV1
} from "@/lib/data-os/signal-acquisition-query-provider";
import { SignalAcquisitionPlanError } from "@/lib/data-os/signal-acquisition-plan";

export const runtime="nodejs";
export const dynamic="force-dynamic";
export const maxDuration=300;

const scope=(actor:string, workspace:string, basis:string)=>({actor,workspace,action:"query-generation",basis});
const body=z.object({
  source_key:z.string().trim().min(1).max(160),
  limit_reference:z.string().length(52)
}).strict();

export async function GET(request:Request,context:{params:Promise<{workspaceId:string}>}){
  const loaded=await managed(await context.params);
  if("response" in loaded)return loaded.response;
  const url=new URL(request.url);
  const parsed=z.object({source_key:z.string().trim().min(1).max(160)}).safeParse({
    source_key:url.searchParams.get("source_key")
  });
  if(!parsed.success)return rejected("invalid_query_generation_preflight",422);
  try{
    const configuration=loadSignalAcquisitionQueryComposerPlatformConfigurationV1();
    const result=await loadSignalAcquisitionQueryGenerationPreflightProductV1({
      workspace:loaded.workspace,actor:loaded.session.appUser,
      sourceKey:parsed.data.source_key,hardCapUsd:"auto",configuration
    });
    const limit_reference=sealUnits(scope(loaded.session.appUser.id,loaded.workspace.id,parsed.data.source_key),
      String(parseUsdToMicroUsd(result.budget.estimated_max_cost_usd)));
    return Response.json({...operationView(result),limit_reference,runtime:{provider_configured:Boolean(process.env.ANTHROPIC_API_KEY?.trim())}},
      {headers:privateHeaders()});
  }catch(error){return domainError(error,"query_generation_preflight_unavailable");}
}

export async function POST(request:Request,context:{params:Promise<{workspaceId:string}>}){
  const loaded=await managed(await context.params);
  if("response" in loaded)return loaded.response;
  const key=request.headers.get("Idempotency-Key")?.trim()??"";
  if(key.length<8||key.length>500)return rejected("idempotency_key_required",400);
  const parsed=body.safeParse(await request.json().catch(()=>({})));
  if(!parsed.success)return rejected("invalid_query_generation_command",422);
  let expectedCost;
  try {
    const units=openUnits(scope(loaded.session.appUser.id,loaded.workspace.id,parsed.data.source_key),parsed.data.limit_reference);
    if(units===null)throw Error();
    expectedCost=formatMicroUsd(BigInt(units));
  } catch { return rejected("invalid_query_generation_command",422); }
  const apiKey=process.env.ANTHROPIC_API_KEY?.trim()??"";
  if(!apiKey)return rejected("query_generation_provider_authority_unavailable",503);
  try{
    const configuration=loadSignalAcquisitionQueryComposerPlatformConfigurationV1();
    const result=await generateSignalAcquisitionQueryDraftsProductV1({
      workspace:loaded.workspace,actor:loaded.session.appUser,sourceKey:parsed.data.source_key,
      hardCapUsd:"auto",expectedCost,configuration,idempotencyKey:key,
      provider:createAnthropicSignalAcquisitionQueryProviderV1({configuration,apiKey})
    });
    return Response.json(operationView(result),{status:201,headers:privateHeaders()});
  }catch(error){return domainError(error,"query_generation_failed");}
}

async function managed(params:{workspaceId:string}){
  const loaded=await loadSignalWorkspaceContextForManagement(params.workspaceId);
  if("response" in loaded)return loaded;
  if(loaded.session.appUser.userType!=="noisia_internal")return{
    response:Response.json({error:"forbidden"},{status:403,headers:privateHeaders()})
  } as const;
  return loaded;
}
function domainError(error:unknown,fallback:string){
  if(error instanceof SignalAcquisitionPlanError)return rejected(error.code,error.status);
  console.error(`[signal-acquisition-query-generation] ${fallback}`,error);
  return rejected(fallback,502);
}
function rejected(error:string,status:number){return Response.json({error,message:error},{status,headers:privateHeaders()});}
function privateHeaders(){return{"Cache-Control":"private, no-store"};}

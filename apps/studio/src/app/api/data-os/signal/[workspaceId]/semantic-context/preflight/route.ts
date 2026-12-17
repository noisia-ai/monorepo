import { operationView } from "@/lib/api/operation-view";
import { semanticReference } from "@/lib/data-os/semantic-offer";
import { loadSignalSemanticContextProposalPreflightProductV1 } from "@/lib/data-os/signal-semantic-context-pack";
import { loadSignalWorkspaceContextForSemanticContextManagement,semanticContextError,semanticContextResponse } from "../_lib";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function GET(_request:Request,context:{params:Promise<{workspaceId:string}>}){
  const params=await context.params;const loaded=await loadSignalWorkspaceContextForSemanticContextManagement(params.workspaceId);
  if("response" in loaded)return loaded.response;
  try{const preview = await loadSignalSemanticContextProposalPreflightProductV1({
    workspace:loaded.workspace,actor:loaded.session.appUser});
    return semanticContextResponse({...operationView(preview), limit_reference:
      semanticReference(loaded.session.appUser.id, params.workspaceId, preview)});
  }
  catch(error){return semanticContextError(error,"semantic_context_preflight_unavailable");}
}

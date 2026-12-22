import { featureEnabled } from "@/lib/business-features";
import { z } from "zod";
import { sourcesEnabled } from "@/lib/agent-tools/approved-sources";
import { connectorCommand, connectorStatus, preparedSourceFiles } from "@noisia/db";
import { loadSignalWorkspaceContextForManagement } from "@/app/api/data-os/_lib/load";
import { loadSignalAcquisitionPlanV1 } from "@/lib/data-os/signal-acquisition-plan";
import { getAppOrigin } from "@/lib/url/origin";
import { pool } from "@/lib/db";

type Context={params:Promise<{workspaceId:string}>};
const headers={"Cache-Control":"private, no-store"};
const reject=(status:number)=>Response.json({error:"connector_unavailable"},{status,headers});
const command=z.object({
  query:z.string().uuid(),mode:z.enum(["incremental","backfill"]),
  quote:z.string().regex(/^[0-9a-f]{64}$/),resume:z.string().uuid().optional()
}).strict();

async function managed(ctx:Context) {
  const loaded=await loadSignalWorkspaceContextForManagement((await ctx.params).workspaceId);
  if("response" in loaded) return loaded;
  if(loaded.session.appUser.userType!=="noisia_internal") return {response:reject(403)} as const;
  if(!await featureEnabled("connectors",loaded.workspace.organizationId)) return {response:reject(404)} as const;
  return loaded;
}

export async function GET(_request:Request,ctx:Context) {
  const loaded=await managed(ctx);
  if("response" in loaded) return loaded.response;
  try {
    const actor=loaded.session.appUser;
    const plan=await loadSignalAcquisitionPlanV1({workspace:loaded.workspace,queryable:pool,actor});
    const result=await connectorStatus(pool,{workspace:loaded.workspace.id,actor:actor.id});
    if(!plan.readiness.ready_for_import) for(const slot of result.slots) slot.quote=null;
    const files=sourcesEnabled() && plan.state==="current"
      ?await preparedSourceFiles(pool,loaded.workspace.id,actor.id):[];
    const extra=files.filter(f=>plan.current_slots.some(s=>s.slot_key===f.slot && s.desired_state==="active")
      && !result.slots.some(s=>s.slot_key===f.slot)).map(({slot,label,query})=>({
        id:slot,label,query,status:"upload",version:plan.current_plan?.version,run:null,
        coverage:null,records:null,duplicates:null,delivered:null,partial:false,quote:null
      }));
    const slots=result.slots.map(({id,slot_key,label,query,format,version,coverage,status,run,mode,page,
      delivered,partial,records,duplicates,quote})=>({
      id,slot_key,label,query,format,version,coverage,status,run,mode,page,delivered,partial,records,duplicates,
      quote:quote && {from:quote.from,until:quote.until,resume:quote.resume,mode:quote.mode,
        overlap:quote.overlap,partial:quote.partial,quote:quote.quote}
    }));
    return Response.json({...result,prepared:files.length>0,slots:[...slots,...extra]},{headers});
  } catch {return reject(409);}
}

export async function POST(request:Request,ctx:Context) {
  const loaded=await managed(ctx);
  if("response" in loaded) return loaded.response;
  if(process.env.NOISIA_CONNECTOR_TRAFFIC_ENABLED!=="true" || request.headers.get("origin")!==getAppOrigin(request))
    return reject(403);
  const key=z.string().uuid().safeParse(request.headers.get("Idempotency-Key"));
  const input=command.safeParse(await request.json().catch(()=>null));
  if(!key.success || !input.success) return reject(422);
  try {
    const actor=loaded.session.appUser;
    const plan=await loadSignalAcquisitionPlanV1({workspace:loaded.workspace,queryable:pool,actor});
    if(!plan.readiness.ready_for_import) return reject(409);
    await connectorCommand(pool,{workspace:loaded.workspace.id,actor:actor.id},{...input.data,key:key.data});
    return Response.json({ok:true},{status:202,headers});
  } catch {return reject(409);}
}

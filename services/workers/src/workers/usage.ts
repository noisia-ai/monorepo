import {leasePipelineEvents,acknowledgePipelineEvent,type StageEvent} from "@noisia/db/signal-pipeline-stage-timings";
import { z } from "zod";
import { leaseUsage,sentUsage,type Usage } from "@noisia/db/noisia-features";
import type {PostHog} from "posthog-node";

const id=z.string().uuid();
const amount=z.coerce.number().finite().nonnegative().nullable();
const event=z.object({
  feature:z.enum(["alta","brief","fuentes","preguntas","estudios","redaccion","clasificacion","motor"]),
  profile:z.enum(["alta","fuentes","analista","estudio","redactor","cliente"]).nullable(),
  profile_version:z.number().int().positive().nullable(),
  model:z.string().regex(/^(?:claude-(?:haiku|sonnet|opus)-\d(?:-\d){1,3}|jev|voyage-\d(?:-large|-lite)?)$/u).nullable().catch(null),
  organization_id:id.nullable(),brand_id:id.nullable(),workspace_id:id.nullable(),
  estimated_cents:amount,actual_cents:amount,paused:z.boolean(),
});

// Never spread a row, input or provider payload into an analytics event.
export function usageEvent(row:Usage) {
  const properties=event.parse(row);
  return {event:"agent_spend",distinctId:row.actor_id === null ? `system:${properties.feature}` : id.parse(row.actor_id),uuid:id.parse(row.id),
    timestamp:row.observed_at,properties:{...properties,$process_person_profile:false}};
}

type Destination=Pick<PostHog,"captureImmediate">;
export async function flushUsage(db:Parameters<typeof leaseUsage>[0],sink:Destination){
  const rows=await leaseUsage(db);
  await Promise.allSettled(rows.map(async row=>{
    await sink.captureImmediate(usageEvent(row));
    await sentUsage(db,row.id);
  }));
}

// The SDK can resolve captureImmediate after a failed HTTP response.
// A separate acknowledgement per event keeps failed deliveries in the outbox.
export function usageDestination(key:string,host:string,transport:typeof fetch=fetch):Destination{
  return {async captureImmediate(record){
    const {PostHog}=await import("posthog-node");
    let accepted=false;
    const client=new PostHog(key,{host,disableGeoip:true,fetchRetryCount:0,requestTimeout:4000,
      disableCompression:true,
      fetch:async(url,options)=>{
        const response=await transport(url,{...options,redirect:"error",cache:"no-store"});
        accepted=response.ok;
        await response.body?.cancel();
        return {status:response.status,json:async()=>({}),text:async()=>""};
      }});
    try{
      await client.captureImmediate(record);
      if(!accepted)throw Error("delivery_unconfirmed");
    }finally{await client.shutdown();}
  }};
}

type Database = Parameters<typeof leaseUsage>[0];

// Keep all rows (even sent events) for unfinished runs. Resumption subtracts
// settled deltas from this outbox. Removing one would charge the delta twice.
// Each process leases its own batch. Await shutdown before closing the pool.
export function startUsageDelivery(db: Database, env: NodeJS.ProcessEnv = process.env,
  destination = usageDestination, intervalMs = 30_000) {
  const key = env.POSTHOG_KEY?.trim(), host = env.POSTHOG_HOST?.trim();
  if (!key || !host) {
    console.warn("[usage] delivery disabled, missing " + [
      !key && "POSTHOG_KEY", !host && "POSTHOG_HOST"
    ].filter(Boolean).join(", "));
    return;
  }
  const sink = destination(key, host);
  let running: Promise<void> | undefined;
  const tick = () => {
    if (running) return;
    running = flushUsage(db, sink).then(()=>flushPipelineEvents(db,sink)).catch(() => {
      // The next batch can reclaim failed deliveries when their lease expires.
    }).finally(() => { running = undefined; });
  };
  const timer = setInterval(tick, intervalMs);
  timer.unref();
  tick();
  return { async close() { clearInterval(timer); await running; } };
}

export function pipelineEvent(row:StageEvent) {
  const elapsed=Number(row.elapsed_ms),items=Number(row.items),total=row.total===null?null:Number(row.total);
  return {event:row.event,uuid:id.parse(row.id),distinctId:"system:pipeline",timestamp:row.observed_at,
    properties:{workspace_id:id.parse(row.workspace_id),run_id:id.parse(row.run_id),
      stage:z.enum(["import","preparation","vectors","map","extension","classification","listening","map_review","study"]).parse(row.stage),
      items,total,elapsed_ms:elapsed,waiting_ms:Number(row.waiting_ms),
      rate_per_minute:elapsed>0?items*60000/elapsed:null,
      remaining_minutes:total!==null&&items>0?Math.max(0,total-items)*elapsed/items/60000:null,
      cause:row.cause,$process_person_profile:false}};
}

export async function flushPipelineEvents(db:Database,sink:Destination) {
  const rows=await leasePipelineEvents(db);
  await Promise.allSettled(rows.map(async row=>{
    await sink.captureImmediate(pipelineEvent(row));
    await acknowledgePipelineEvent(db,row.id);
  }));
}

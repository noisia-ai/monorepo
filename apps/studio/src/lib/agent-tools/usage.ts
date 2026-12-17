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
  return {event:"agent_spend",distinctId:id.parse(row.actor_id),uuid:id.parse(row.id),
    timestamp:row.observed_at,properties:{...event.parse(row),$process_person_profile:false}};
}

type Destination=Pick<PostHog,"captureImmediate">;
export async function flushUsage(db:Parameters<typeof leaseUsage>[0],sink:Destination){
  const rows=await leaseUsage(db);
  await Promise.allSettled(rows.map(async row=>{
    await sink.captureImmediate(usageEvent(row));
    await sentUsage(db,row.id);
  }));
}

export async function deliverUsage(env:NodeJS.ProcessEnv=process.env){
  if (!env.POSTHOG_KEY?.trim() || !env.POSTHOG_HOST?.trim()) return;
  try {
    const {PostHog}=await import("posthog-node");
    const {pool}=await import("../db");
    const client=new PostHog(env.POSTHOG_KEY,{host:env.POSTHOG_HOST,disableGeoip:true,fetchRetryCount:0,requestTimeout:4000});
    try {await flushUsage(pool,client);} finally {await client.shutdown();}
  } catch {
    // The local receipt is authoritative. The lease expires even on a lost response.
  }
}

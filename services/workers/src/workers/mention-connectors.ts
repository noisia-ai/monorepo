import {startSourcePlanTimer} from "./source-plan-timer";
import {deleteSettledOutputs} from "../providers/monid-storage";
import { advanceSourcePlans } from "@noisia/db/source-plans";
import { Queue, Worker } from "bullmq";
import { connectorDigest, connectorTestLimit, dueConnectors, reserveConnector, scheduleConnectors, settleConnector,
  type ConnectorJob, type ConnectorRegistry, type ConnectorResult } from "@noisia/db";
import { pool } from "../db/client";
import { redisConnection } from "../queues/query-engine";
import { monidConnector } from "../providers/monid";
import { listenConnector, ProviderFailure } from "../providers/mention-connectors";

async function capture(job:ConnectorJob,registry:ConnectorRegistry) {
  const held=await reserveConnector(pool,job,registry);
  if(!held) return;
  let result:ConnectorResult;
  try {
    result={page:await held.adapter.fetch(held.input)};
  } catch(e) {
    const code=e instanceof ProviderFailure ? e.code : "format";
    if(held.adapter.provider==="monid" && code) console.warn("monid_capture_failed",{code});
    result=e instanceof ProviderFailure?{error:e.kind,resumeAt:e.resumeAt,microUsd:e.microUsd,terminal:e.terminal}:{error:"uncertain"};
  }
  // Persistence failures leave the reservation held. A retry must never buy the page again.
  try {
    await settleConnector(pool,held,result);
  } catch {
    if(held.adapter.provider==="monid") console.warn("monid_capture_failed",{code:"storage",step:"settle"});
    throw Error("connector_persistence_failed");
  }
}

export function startMentionConnectors(options: {
  // Sólo pruebas. El recorrido inyecta un transporte local sin credenciales reales.
  monid?: ReturnType<typeof monidConnector>;
  dispatchMs?: number;
  sourceMs?: number;
  scheduleMs?: number;
} = {}) {
  if(process.env.NOISIA_CONNECTORS_ENABLED!=="true" || process.env.NOISIA_CONNECTOR_TRAFFIC_ENABLED!=="true") return;
  connectorTestLimit(process.env);
  const namespace=process.env.NOISIA_CONNECTOR_QUEUE_NAMESPACE;
  const adapters=[];
  if(process.env.SENTIONE_FREE_API_KEY) adapters.push(listenConnector(process.env.SENTIONE_FREE_API_KEY));
  if(options.monid) adapters.push(options.monid);
  else if(process.env.MONID_API_KEY) adapters.push(monidConnector(process.env.MONID_API_KEY));
  if(!namespace || !adapters.length) throw new Error("connector_configuration_missing");
  const registry:ConnectorRegistry=new Map(adapters.map(adapter=>[adapter.format,adapter]));
  const lanes=new Map<string,{queue:Queue;worker:Worker}>();
  const sources=registry.has("monid-v1")?startSourcePlanTimer(async()=>{
    try {await advanceSourcePlans(pool);} finally {await deleteSettledOutputs(pool);}
  },options.sourceMs):undefined;
  let busy=false, closed=false, nextSchedule=0;
  async function tick() {
    if(busy || closed) return;
    busy=true;
    try {
      const jobs=await dueConnectors(pool);
      for(const data of jobs) {
        if(!lanes.has(data.account)) {
          const name="connector-"+connectorDigest([namespace,data.account]);
          const queue=new Queue(name,{connection:redisConnection});
          const worker=new Worker<ConnectorJob>(name,async job=>{
            if(job.data.account!==data.account) return;
            try {await capture(job.data,registry);}
            catch {throw new Error("connector_capture_unavailable");}
          },{connection:redisConnection,concurrency:2});
          lanes.set(data.account,{queue,worker});
        }
        await lanes.get(data.account)!.queue.add("capture",data,{
          jobId:data.id+"-"+data.generation,attempts:1,removeOnComplete:100,removeOnFail:100
        });
      }
      if(Date.now()>=nextSchedule) {
        nextSchedule=Date.now()+(options.scheduleMs??60_000);
        await scheduleConnectors(pool);
      }
    } catch {console.warn("[connectors] dispatch unavailable");}
    finally {busy=false;}
  }
  const timer=setInterval(()=>void tick(),options.dispatchMs??3000);
  void tick();
  return {async close() {
    closed=true;clearInterval(timer);await sources?.close();
    while(busy) await new Promise(resolve=>setTimeout(resolve,25));
    await Promise.all([...lanes.values()].map(async ({queue,worker})=>{await worker.close();await queue.close();}));
  }};
}

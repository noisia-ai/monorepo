import { createHash } from "node:crypto";

export const connectorDigest = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");

export type ConnectorRecovery = {runId?:string; download?:string; microUsd?:string; stored?:{storage_key:string;sha256:string;size_bytes:number;media_type:string}};
export type ConnectorInput = {
  trackOutput?:(sha256:string,size:number)=>Promise<void>;
  attempt?:{workspace_id:string;execution_id:string};
  backup?:boolean;
  cacheable?:boolean;
  replay?:ConnectorArchive;
  recovery?:ConnectorRecovery;
  recoveryExhausted?:boolean;
  checkpoint?:(cursor:ConnectorRecovery)=>Promise<void>;
  provider: string; format: string; syntax: string; query: string; project: string;
  filters: Record<string,unknown>; enterprise: boolean; fingerprint: string;
  language?: string;
  proxyRegion?: string;
  windowAnchor?: string;
  from: string; until: string; publishedFrom: string; publishedUntil: string;
  axis: "publishedAt" | "collectedAt"; cursor: string | null;
};
export type ConnectorMention = {
  id:string; alias?:string; platform:string; type:string; title?:string; context?:string; text:string;
  published:string; collected?:string; url?:string; language?:string; country?:string;
  author?:string; shares?:number; views?:number; followers?:number; rating?:number;
  sentiment?:string; likes?:number; comments?:number; thread?:string;
};
// The part needed to apply another local date window. Never retain the raw provider response.
export type ConnectorArchive = {rows:ConnectorMention[];places?:string[];placeCountries?:[string,string][];placeContexts?:[string,string][];next?:string|number};
export type ConnectorPage = { usedBackup?:boolean; archive?:ConnectorArchive; rows:ConnectorMention[]; delivered:number; bytes:number; cursor:string|null;
  microUsd?:string; retryAfterSeconds?:number; outcome?:'server'|'rate'; skipped?:number };
export type ConnectorAdapter = {
  provider:string; format:string; adapter:string; syntax:string; days:number|null;
  leaseSeconds?:number; parallel:number; maxRows:number; maxBytes:number; count:false;
  splitCursor?(input:ConnectorInput):{deferred:string;next:string|null};
  backupCursor?(input:ConnectorInput):string | null;
  requestKey?(input:ConnectorInput):string;
  reserveMicroUsd?(input:ConnectorInput):string;
  supports(input:ConnectorInput):boolean;
  fetch(input:ConnectorInput):Promise<ConnectorPage>;
};
export type ConnectorRegistry = ReadonlyMap<string,ConnectorAdapter>;

export function connectorTestLimit(env:NodeJS.ProcessEnv) {
  const raw=env.CONNECTOR_TEST_MAX_MENTIONS_PER_SLOT;
  if (!raw) return null;
  if (env.NODE_ENV==="production" || env.RAILWAY_ENVIRONMENT_NAME==="production" ||
      !/^[1-9]\d*$/.test(raw) || !Number.isSafeInteger(Number(raw))) throw new Error("invalid_connector_test_limit");
  return Number(raw);
}

// Half-open intervals. An expired Free prefix is a gap, never an accepted watermark.
export function connectorWindow(start:number, end:number, now:number, days:number|null, accepted?:number) {
  const overlap=accepted!==undefined && days!==null ? 48*3_600_000 : 0;
  const floor=Math.max(start,(accepted??start)-overlap);
  const from=days===null?floor:Math.max(floor,now-days*86_400_000+60_000);
  const until=Math.min(end,now-600_000);
  if (![from,until].every(Number.isFinite) || from>=until || (accepted!==undefined && until<=accepted)) return null;
  return {from:new Date(from).toISOString(),until:new Date(until).toISOString(),partial:from>Math.max(start,accepted??start),overlap:accepted!==undefined && from<accepted};
}

/** Subscription ceilings apply across every space on the account. Reconciled
 * balances can reduce them. There is no production ceiling per brand. */
export function connectorCycleLimits(account: {
  provider: string; enterprise: boolean; request_limit: string; delivery_limit: string;
}) {
  const requests = BigInt(account.request_limit);
  const deliveries = BigInt(account.delivery_limit);
  if (account.provider !== "sentione" || account.enterprise) return {requests, deliveries};
  return {
    requests: requests < 500n ? requests : 500n,
    deliveries: deliveries < 10_000n ? deliveries : 10_000n,
  };
}

export function reservationDecision(remaining:bigint[], maximum:bigint[], spend:bigint, cost:bigint, ceiling:bigint) {
  if (remaining.length!==maximum.length || maximum.some((n,i)=>n<0n || n>remaining[i]!)) return "quota";
  if (spend+cost>ceiling) return "paused_budget";
  return "reserve";
}

// Canonical delimited stream for the existing parser. Its header seals the scope,
// but never pretends to be the 47-column export. Each page can be replayed alone.
export function monidRecordId(row:ConnectorMention) {
  // Reviews shipped as posts before place context was retained. Keep their original identity.
  const type=row.platform==="maps" && row.type==="review" ? "post" : row.type;
  return "monid-"+connectorDigest([row.platform,type,row.id]);
}

export function connectorPart(rows:ConnectorMention[], scopeHash:string|null, provider:string, language?:string, termIndex?:number) {
  const encode=(cells:(string|number|undefined)[])=>cells.map(value=>'"'+String(value??"").replace(/"/g,'""')+'"').join(",")+"\n";
  const monid=provider==="monid";
  const header=["id","Specific type","Title","Content of posts","Created","Added to system","Link to the source",
    "Language","Country","Sentiment","likes","comments","Thread ID","Platform","Record alias"];
  if(monid) header.push("Author","shares","views","followers","Rating","Provider ID","Brief language");
  return Buffer.from((scopeHash?encode([...header,"scope_"+scopeHash,...(monid?["Context",...(termIndex===undefined?[]:["Capture term"])]:[])]):"")+rows.map(row=>encode([
    provider==="sentione" ? row.alias??row.id : monid?monidRecordId(row):provider+"-"+connectorDigest(row.id), row.type,row.title,row.text,
    row.published,row.collected,row.url,row.language,row.country,row.sentiment,row.likes,row.comments,row.thread,
    row.platform,row.alias?connectorDigest(row.id):undefined,
    ...(monid?[row.author,row.shares,row.views,row.followers,row.rating,row.id,language]:[]),"",...(monid?[row.context,...(termIndex===undefined?[]:[termIndex])]:[])
  ])).join(""),"utf8");
}

export function connectorReceiptOutcome(outcome:string,actual:string,held:string){
  return BigInt(actual)>BigInt(held)?"over_reservation":outcome;
}

export type ListeningBounds = {date_from:string|null;date_to:string|null};

export function lastMonthThrough(last: string) {
  const day = new Date(last+"T00:00:00Z");
  day.setUTCDate(day.getUTCDate()-29);
  return {start:day.toISOString().slice(0,10),end:last};
}

// Keep the period only. Topic handles, search terms and paging tokens belong to the previous view.
export function listeningPeriod(params: URLSearchParams, last?: string|null) {
  const start = params.get("desde") ?? params.get("date_from") ?? params.get("start");
  const end = params.get("hasta") ?? params.get("date_to") ?? params.get("end");
  if (start && end) return {start,end};
  if (!start && !end && last) return lastMonthThrough(last);
  return null;
}

export function defaultListeningRange(query: Record<string, unknown>, end?: string | null) {
  if (!end || ["date_from","date_to","start","end","desde","hasta","mapTopic","cursor","scope_digest","mention"].some(k=>k in query))
    return null;
  return lastMonthThrough(end);
}

export function unavailableListeningRead(error:unknown){
  return error instanceof Error && "code" in error && typeof error.code==="string" &&
    /^(workspace_mentions_|workspace_topics_)/u.test(error.code) &&
    "status" in error && [403,404,409,422,503].includes(Number(error.status));
}

export async function initialListeningCalendar(module:string,view:unknown,load:()=>Promise<ListeningBounds|null>){
  // The non-deferred list resolves dates inside its own guarded read.
  if(module==="mentions" && view!=="all_conversations")return {calendar:null,mentionsUnavailable:false};
  try{
    return {calendar:await load(),mentionsUnavailable:false};
  }catch(error){
    if(module!=="mentions" || !unavailableListeningRead(error))throw error;
    // Do not issue a second, unbounded initial request when the default period cannot be resolved.
    return {calendar:null,mentionsUnavailable:true};
  }
}

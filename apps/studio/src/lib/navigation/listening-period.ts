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

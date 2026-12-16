export function nextBrandAction(approved:boolean|null, waiting:number, collected:number, published:number) {
  if(approved==null)return "write";
  if(!approved)return "review";
  if(waiting)return "upload";
  if(published)return "read";
  return collected ? "listen" : "search";
}

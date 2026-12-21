import { Worker,type Processor,type ConnectionOptions } from "bullmq";

export const shortLaneName=(base:string)=>base+"-short";

export function startShortLane(base:string,connection:ConnectionOptions,process:Processor) {
  return new Worker(shortLaneName(base),process,{connection,concurrency:2,lockDuration:300_000});
}

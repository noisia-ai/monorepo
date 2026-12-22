/** Shared by the file picker and both reads of a manual upload. No server imports. */
export const CSV_BYTES=2_000_000_000;

export function csvMediaType(name:string,mime:string) {
  const allowed=/\.csv\.gz$/iu.test(name)
    ? ["application/gzip","application/x-gzip","application/octet-stream"]
    : ["text/csv","application/csv","application/vnd.ms-excel","application/octet-stream"];
  return /\.csv(?:\.gz)?$/iu.test(name) && allowed.includes(mime.toLowerCase());
}

/** Never buffer the expanded file. Limit input per pull too: one compressed
 * storage part can expand beyond the limit before the next pull. */
export function openGzipCsv(raw:ReadableStream<Uint8Array>,options:{
  stored?:(part:Uint8Array)=>void; limit?:number; cancelled?:()=>boolean;
}={}){
  const reader=raw.getReader();
  const limit=Math.min(options.limit??CSV_BYTES,CSV_BYTES);
  let pending:Uint8Array|undefined;
  let stored=0,expanded=0;
  const chunks=new ReadableStream<Uint8Array<ArrayBuffer>>({
    async pull(controller){
      if(!pending?.length){
        const next=await reader.read();
        if(next.done){controller.close();return;}
        pending=next.value;
      }
      const part=pending.subarray(0,8192);
      pending=pending.subarray(part.length);
      stored+=part.length;
      if(stored>CSV_BYTES || options.cancelled?.()){
        await reader.cancel();
        throw new Error("CSV input rejected");
      }
      options.stored?.(part);
      controller.enqueue(new Uint8Array(part));
    },
    cancel:reason=>reader.cancel(reason)
  });
  const stream=chunks.pipeThrough(new DecompressionStream("gzip")).pipeThrough(new TransformStream<Uint8Array,Uint8Array>({
    transform(chunk,controller){
      expanded+=chunk.length;
      if(expanded>limit)throw new Error("CSV expansion limit exceeded");
      controller.enqueue(chunk);
    },
    flush(){if(!expanded)throw new Error("CSV is empty");}
  }));
  return {stream,storedBytes:()=>stored};
}

export async function inspectGzipCsv(file:Blob,cancelled:()=>boolean){
  if(file.size>CSV_BYTES)throw new Error("CSV input too large");
  if(cancelled())throw new Error("CSV input rejected");
  // Only the optional browser preflight can skip expansion. The worker
  // always uses openGzipCsv and enforces the expanded limit independently.
  if(typeof DecompressionStream!=="function")return;
  const reader=openGzipCsv(file.stream(),{cancelled}).stream.getReader();
  try{while(!(await reader.read()).done){ /* verify without retaining rows */ }}
  finally{reader.releaseLock();}
}

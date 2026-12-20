import { join } from "node:path";
import { Worker } from "node:worker_threads";
import type { Locale } from "../study-spec/format";

const examples = new Map<string,Promise<string>>();
export function galleryDocument(language:Locale, mode:"print"|"read", library:boolean) {
  const key=language+mode+library;
  const pending=examples.get(key);
  if (pending) return pending;
  const result=new Promise<string>((resolve,reject)=>{
    const worker=new Worker(join(process.cwd(),"src/lib/study-page/gallery-worker.mjs"),{
      workerData:{language,mode,library},execArgv:[],env:{NODE_ENV:"production"},
    });
    const timeout=setTimeout(()=>void worker.terminate(),30000);
    worker.once("message",resolve);
    worker.once("error",reject);
    worker.once("exit",()=>{
      clearTimeout(timeout);
      reject(Error("gallery_unavailable"));
    });
  }).catch(error=>{ examples.delete(key); throw error; });
  examples.set(key,result);
  return result;
}

import { join } from "node:path";
import { Worker } from "node:worker_threads";
import { galleryRenderEnabled } from "./policy";
import type { Locale } from "../study-spec/format";

const examples = new Map<string,Promise<string>>();
export function galleryDocument(language:Locale, mode:"print"|"read", library:boolean) {
  if (!galleryRenderEnabled()) return Promise.reject(Error("gallery_disabled"));
  const key=language+mode+library;
  const pending=examples.get(key);
  if (pending) return pending;
  const result=new Promise<string>((resolve,reject)=>{
    const worker=new Worker(join(process.cwd(),"src/lib/study-page/gallery-worker.mjs"),{
      resourceLimits:{maxOldGenerationSizeMb:192, maxYoungGenerationSizeMb:32},
      workerData:{language,mode,library},execArgv:[],env:{NODE_ENV:"production"},
    });
    const timeout=setTimeout(()=>{
      reject(Error("gallery_timeout"));
      void worker.terminate();
    },30_000);
    worker.once("message",resolve);
    worker.once("error",reject);
    worker.once("exit",()=>{
      clearTimeout(timeout);
      reject(Error("gallery_unavailable"));
    });
  }).catch(error=>{
    // Share short-lived failures as well as successes for each of the eight variants.
    setTimeout(() => examples.delete(key), 15_000).unref();
    throw error;
  });
  examples.set(key,result);
  return result;
}

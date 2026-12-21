import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {createHash} from "node:crypto";
import type { WorkspaceEngineStorageV1 } from "./signal-workspace-engine-storage";

export async function readSignalLabelingReceiptV1(args: {
  storage: WorkspaceEngineStorageV1;
  workspace_id: string;
  run_id: string;
  storage_key: string;
  raw_sha256: string;
  size_bytes: number;
}) {
  const directory = await mkdtemp(join(tmpdir(), "noisia-labeling-receipt-"));
  const file = join(directory, "receipt.json");
  try {
    await args.storage.get({ workspace_id: args.workspace_id, execution_id: args.run_id,
      stored: { storage_key: args.storage_key, sha256: args.raw_sha256, size_bytes: args.size_bytes,
        media_type: "application/json" }, destination: file });
    const raw=await readFile(file,"utf8");
    if(Buffer.byteLength(raw)!==args.size_bytes
      ||`sha256:${createHash("sha256").update(raw).digest("hex")}`!==args.raw_sha256)
      throw new Error("labeling_raw_receipt_invalid");
    return raw;
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

import {gzipSync,gunzipSync} from "node:zlib";
const hash=(bytes:Buffer)=>createHash("sha256").update(bytes).digest("hex");

/** One immutable object. A lost PUT acknowledgement is safe to replay because
 * both the object name and its readback are bound to the compressed digest. */
export function createJevPageStorageV1(env=process.env,transport=fetch){
  const url=(env.SUPABASE_URL??"").replace(/\/$/u,"");
  const bucket=env.SUPABASE_STORAGE_BUCKET_IMPORTS??env.SUPABASE_STORAGE_BUCKET_CORPUS_FILES??"corpus-files";
  const key=env.SUPABASE_SERVICE_ROLE_KEY??"";
  const headers={apikey:key,...(key.startsWith("eyJ")?{Authorization:`Bearer ${key}`}:{})};
  const prefix=(workspace:string,run:string)=>`signal-jev/${workspace}/${run}/`;
  let cache:{path:string;rows:Map<string,string>}|undefined;
  async function read(path:string,workspace:string,run:string){
    const base=prefix(workspace,run);
    if(!path.startsWith(base)||!/^([a-f0-9]{64})\.json\.gz$/u.test(path.slice(base.length)))throw Error("labeling_raw_receipt_invalid");
    const response=await transport(`${url}/storage/v1/object/authenticated/${bucket}/${path}`,{headers,redirect:"error",signal:AbortSignal.timeout(60000)});
    if(!response.ok)throw Error("labeling_raw_storage_unavailable");
    const bytes=Buffer.from(await response.arrayBuffer());
    if(path!==base+hash(bytes)+".json.gz")throw Error("labeling_raw_receipt_invalid");
    return bytes;
  }
  return {
    async put(workspace:string,run:string,rows:Array<{id:string;raw:string}>){
      const bytes=gzipSync(JSON.stringify(rows),{level:1});
      const path=prefix(workspace,run)+hash(bytes)+".json.gz";
      const response=await transport(`${url}/storage/v1/object/${bucket}/${path}`,{method:"POST",headers:{...headers,
        "Content-Type":"application/octet-stream","x-upsert":"true"},body:new Uint8Array(bytes),redirect:"error",signal:AbortSignal.timeout(60000)});
      await response.body?.cancel();
      if(!response.ok)throw Error("labeling_raw_storage_unavailable");
      await read(path,workspace,run);
      return path;
    },
    async get(path:string,workspace:string,run:string,id:string,sha256:string,size:number){
      if(!path.startsWith(prefix(workspace,run)))throw Error("labeling_raw_receipt_invalid");
      if(cache?.path!==path){
        const bytes=await read(path,workspace,run);
        const rows=JSON.parse(gunzipSync(bytes,{maxOutputLength:256*1024*1024}).toString()) as Array<{id:string;raw:string}>;
        if(!Array.isArray(rows)||rows.some(row=>!row||typeof row.id!=="string"||typeof row.raw!=="string")
          || new Set(rows.map(row=>row.id)).size!==rows.length)throw Error("labeling_raw_receipt_invalid");
        cache={path,rows:new Map(rows.map(row=>[row.id,row.raw]))};
      }
      const raw=cache.rows.get(id);
      if(!raw||Buffer.byteLength(raw)!==size||"sha256:"+hash(Buffer.from(raw))!==sha256)
        throw Error("labeling_raw_receipt_invalid");
      return raw;
    },
  };
}

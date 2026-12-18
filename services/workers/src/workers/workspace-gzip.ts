import {createHash} from "node:crypto";
import {openGzipCsv} from "@noisia/query-engine/src/workspace-csv";

/** Progress and recovery refer to the stored bytes. The CSV parser also
 * hashes the expanded bytes independently on inspection and ingestion. */
export function uploadedCsv(stream:ReadableStream<Uint8Array>,file:string|null,limit?:number){
  if(!file || !/\.csv\.gz$/iu.test(file))return {stream,digest:undefined,storedBytes:undefined};
  const hash=createHash("sha256");
  const csv=openGzipCsv(stream,{limit,stored:part=>hash.update(part)});
  return {...csv,digest:()=>hash.digest("hex")};
}

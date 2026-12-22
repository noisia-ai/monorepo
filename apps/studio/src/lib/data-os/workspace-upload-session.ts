// In-memory across soft navigation only. Never store the file, signed URLs or
// credentials in a snapshot. The caller derives the scope on the server.
export type UploadSnapshot = {
  key:string; slot:string; name:string; size:number; modified:number; total:number; id?:string; percent:number;
  state:"sending"|"confirming"|"sent"|"error";
};
type Job = {snapshot:UploadSnapshot; cancel:()=>void};
const sessions=new Map<string,Map<string,Job>>();
const readers=new Map<string,Set<()=>void>>();

function emit(scope:string) {
  readers.get(scope)?.forEach(read=>read());
}
export function watchUploads(scope:string, read:(rows:UploadSnapshot[])=>void){
  const notify=()=>read(Array.from(sessions.get(scope)?.values()??[],job=>job.snapshot));
  const listeners=readers.get(scope)??new Set();
  readers.set(scope,listeners);
  listeners.add(notify);
  notify();
  return ()=>{
    listeners.delete(notify);
    if(!listeners.size)readers.delete(scope);
  };
}
export function revokeUploads(scope:string){
  const jobs=sessions.get(scope);
  sessions.delete(scope);
  jobs?.forEach(job=>job.cancel());
  emit(scope);
}

type UploadInput=Omit<UploadSnapshot,"state"|"percent"|"id">;
export function uploadInput(key:string,slot:string,file:File,form:FormData):UploadInput {
  return {key,slot,name:file.name,size:file.size,modified:file.lastModified,total:Number(form.get("preview_records")??0)};
}
const active=(row:UploadSnapshot)=>row.state==="sending" || row.state==="confirming";
export const activeTransfer=(rows:UploadSnapshot[],id:string)=>rows.some(row=>row.id===id && active(row));
export function fileInFlight(rows:UploadSnapshot[],file:Pick<File,"name"|"size"|"lastModified">) {
  return rows.some(row=>active(row) && row.name===file.name && row.size===file.size && row.modified===file.lastModified);
}

export function startUpload(scope:string, input:UploadInput){
  const jobs=sessions.get(scope)??new Map<string,Job>();
  // Recheck synchronously. A second submit can precede React's next render.
  if(fileInFlight(Array.from(jobs.values(),job=>job.snapshot),{...input,lastModified:input.modified}))return null;
  sessions.set(scope,jobs);
  const request={current:null as XMLHttpRequest|null};
  let cancelled=false;
  const cancel=()=>{cancelled=true;request.current?.abort();};
  const job:Job={snapshot:{...input,percent:0,state:"sending"},cancel};
  jobs.set(input.key,job);
  emit(scope);
  const valid=()=>sessions.get(scope)===jobs && jobs.get(input.key)===job;
  function forget(){
    if(!valid())return;
    jobs.delete(input.key);
    if(!jobs.size)sessions.delete(scope);
    emit(scope);
  }
  function update(patch:Partial<Pick<UploadSnapshot,"state"|"id"|"percent">>){
    if(!valid())return;
    job.snapshot={...job.snapshot,...patch};
    emit(scope);
    if(patch.state==="sent" || patch.state==="error"){
      request.current=null;
      // Keep the expected count until the authoritative history catches up.
      window.setTimeout(forget,30*60*1000);
    }
  }
  return {request,cancel,valid,update,forget,get cancelled(){return cancelled;}};
}

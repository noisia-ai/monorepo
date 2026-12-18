// In-memory across soft navigation only. Never store the file, signed URLs or
// credentials in a snapshot. The caller derives the scope on the server.
export type UploadSnapshot = {
  key:string; slot:string; name:string; total:number; id?:string; percent:number;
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

export function startUpload(scope:string, input:Pick<UploadSnapshot,"key"|"slot"|"name"|"total">){
  const jobs=sessions.get(scope)??new Map<string,Job>();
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

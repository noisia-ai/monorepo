type PaidWorker={close():Promise<void>;drainPaidCalls():Promise<void>};

/** Worker.close stops intake immediately; it only resolves after active jobs.
 * The shared limiter must outlive both that queue and its independent pollers. */
export async function stopPaidWork(worker:PaidWorker,release:()=>void){
  const closed=worker.close();
  const results=await Promise.allSettled([closed,worker.drainPaidCalls()]);
  if(results[0].status==="fulfilled")release();
  if(results.some(r=>r.status==="rejected"))throw Error("worker_drain_incomplete");
}

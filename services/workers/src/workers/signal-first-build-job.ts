import {advanceFirstBuild,type FirstBuildStage} from "@noisia/db/signal-first-build";
import {firstBuildDispatch} from "@noisia/db/signal-first-build-dispatch";
import {signalAutomaticProcessingAvailableV1} from "./signal-automatic-processing-job";

export function startFirstBuilds(database:Parameters<typeof advanceFirstBuild>[0],wake:(stage:FirstBuildStage)=>void) {
  const env=process.env;
  const dispatch=firstBuildDispatch(database,{...signalAutomaticProcessingAvailableV1(env),
    map:env.NOISIA_WORKSPACE_INTERPRETATION_ENABLED==="true" &&
      Boolean(env.NOISIA_MASS_LABELING_ANTHROPIC_API_KEY?.trim() || env.ANTHROPIC_API_KEY?.trim())});
  let active:Promise<void>|undefined,closed=false,installed=false;
  async function drain(){
    if(!installed) {
      installed=Boolean((await database.query("SELECT to_regclass('public.signal_first_builds') IS NOT NULL AS ready")).rows[0]?.ready);
      if(!installed) return;
    }
    for(let i=0;!closed && i<8;i++) {
      const result=await advanceFirstBuild(database,dispatch);
      if(!result) break;
      if(result.stopped) console.warn("[first-build]",result.stage,result.stopped);
      else if(!result.waiting) wake(result.stage);
    }
  }
  function start(){
    if(!active && !closed) active=drain().catch(()=>console.warn("[first-build] queue unavailable")).finally(()=>{active=undefined;});
  }
  const timer=setInterval(start,750);
  timer.unref();
  start();
  return {async close(){closed=true;clearInterval(timer);await active;}};
}

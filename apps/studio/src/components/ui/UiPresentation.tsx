"use client";
import {useEffect,useRef,useState} from "react";
import {UiButton} from "./UiButton";
import {UiChipRow} from "./UiTag";
import {UiNotice} from "./UiFeedback";
import {UiStack} from "./UiSheet";

/** Isolate the kit from Studio. The opaque frame may only report a page number. */
export function UiPresentation({src,srcDoc,title,count,index,onPage,words}:{
  src?:string;srcDoc?:string;title:string;count:number;index:number;onPage:(index:number)=>void;
  words:{previous:string;next:string;position:string;error:string}
}){
  const frame=useRef<HTMLIFrameElement>(null);
  const initialPage=useRef(index);
  const [state,set]=useState<"waiting"|"ready"|"failed">("waiting");
  useEffect(()=>{
    const timer=setTimeout(()=>set("failed"),15000);
    function receive(event:MessageEvent){
      const page=event.data?.page;
      if(event.source!==frame.current?.contentWindow || event.origin!=="null" ||
        !Number.isInteger(page) || page<0 || page>=count)return;
      clearTimeout(timer);
      set("ready");onPage(page);
    }
    window.addEventListener("message",receive);
    go(initialPage.current);
    return ()=>{clearTimeout(timer);window.removeEventListener("message",receive);};
  },[count,onPage]);
  function go(page:number){
    frame.current?.contentWindow?.postMessage({page},"*");
  }
  return <UiStack>
    <iframe ref={frame} className="tw:block tw:w-full tw:aspect-video tw:border-0"
      title={title} src={src} srcDoc={srcDoc} sandbox={srcDoc?"allow-scripts allow-popups allow-popups-to-escape-sandbox":"allow-scripts"} referrerPolicy="no-referrer"
      onLoad={()=>go(initialPage.current)}/>
    {state==="failed"?<UiNotice tone="error">{words.error}</UiNotice>:null}
    <UiChipRow>
      <UiButton disabled={state!=="ready" || index===0} onClick={()=>go(index-1)}>{words.previous}</UiButton>
      <span aria-live="polite">{words.position}</span>
      <UiButton disabled={state!=="ready" || index===count-1} onClick={()=>go(index+1)}>{words.next}</UiButton>
    </UiChipRow>
  </UiStack>;
}

"use client";

import { useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import type { ResolvedPage } from "../../lib/study-spec/resolved";
import { StudyBoundary, UiStudySlide } from "./UiStudySlide";
import { UiPanel } from "./UiIndex";
import { deck, type StudyMode } from "../../lib/study-page/blocks";
import { UiButton } from "./UiButton";
import { UiDisclosure } from "./UiSheet";
import { UiChipRow } from "./UiTag";
import { UiPeriodChange } from "./UiMotion";
import { UiEmpty } from "./UiEmpty";

type Props = {
  page: ResolvedPage; mode?: StudyMode;
  onDrill?: (token: string) => void; initialSlide?: string | number; preserveFragment?:boolean;
};
const readingPageSize = 12;

function ReadingSlide({page,index,onDrill}: Pick<Props,"page"|"onDrill"> & {index:number}) {
  const node = useRef<HTMLDivElement>(null);
  const [active,setActive] = useState(false);
  useEffect(() => {
    if (!node.current || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => setActive(!!entry?.isIntersecting));
    observer.observe(node.current);
    return () => observer.disconnect();
  },[]);
  const slide = page.slides[index]!;
  return <div ref={node}><StudyBoundary content={slide}>
    <UiStudySlide slides={page.slides} slide={slide} index={index} total={page.slides.length}
      mode="read" theme={page.theme} onDrill={onDrill} active={active}/>
  </StudyBoundary></div>;
}

function Thumbnail({page,index,select,current}:{page:ResolvedPage;index:number;select:()=>void;current:boolean}) {
  const slide=page.slides[index]!;
  const ref=useRef<HTMLButtonElement>(null);
  const [visible,show]=useState(false);
  useEffect(()=>{
    const node=ref.current!;
    const observer=new IntersectionObserver(([entry])=>show(!!entry?.isIntersecting),{rootMargin:"160px"});
    observer.observe(node);
    if (current) node.scrollIntoView({block:"nearest"});
    return ()=>observer.disconnect();
  },[current]);
  return <button ref={ref} type="button" onClick={select} aria-current={current?"page":undefined}
    style={{display:"grid",gap:"var(--ui-space-2)",background:current?"var(--ui-color-teal-soft)":"var(--ui-color-canvas)",
      border:"1px solid var(--ui-color-line)",borderRadius:"var(--ui-radius-surface)",padding:"var(--ui-space-2)",
      cursor:"pointer",color:"var(--ui-color-ink)",textAlign:"start"}}>
    <span inert aria-hidden style={{display:"block",overflow:"hidden",width:deck.thumb,height:deck.thumb*deck.height/deck.width}}>
      {visible && <span style={{display:"block",width:deck.width,transformOrigin:"top left",transform:"scale("+deck.thumb/deck.width+")"}}>
        <StudyBoundary content={slide}><UiStudySlide slides={page.slides} slide={slide} theme={page.theme}
          index={index} total={page.slides.length} mode="present" thumbnail active={false}/></StudyBoundary>
      </span>}
    </span>
    <span style={{maxWidth:deck.thumb}}>{index+1} · {slide.title}</span>
  </button>;
}

export function UiStudyPage({page,mode:requested,onDrill,initialSlide,preserveFragment}: Props) {
  const [desktop,setDesktop]=useState<boolean>();
  const [list,setList]=useState(false);
  const [drawer,setDrawer]=useState(false);
  useEffect(()=>{
    if (requested) return;
    // Tablets and landscape phones read better stacked than as a scaled-down 16:9 canvas.
    const screen=window.matchMedia("(min-width: 1024px)");
    const update=()=>setDesktop(screen.matches);
    update();
    screen.addEventListener("change",update);
    return ()=>screen.removeEventListener("change",update);
  },[requested]);
  const mode=requested ?? (desktop && !list?"present":"read");
  const t = useTranslations("StudyPage");
  const { slides, theme } = page;
  const host = useRef<HTMLDivElement>(null), canvas = useRef<HTMLDivElement>(null);
  const start = useRef<{ x:number; y:number } | undefined>(undefined);
  const [scale,setScale] = useState(1);
  const [full,setFull] = useState(false);
  const [current,setCurrent] = useState(0);
  const index = Math.min(Math.max(0,current),slides.length-1);
  const slide = slides[index];
  const [ready,setReady] = useState(false);
  const printing=mode==="print";
  useEffect(() => {
    if (printing) return;
    const target = initialSlide ?? (preserveFragment ? 0 : window.location.hash.slice(1));
    const i = typeof target === "string" ? slides.findIndex(s => s.id === target) : target;
    setCurrent(i >= 0 && i < slides.length ? i : 0);
    setReady(true);
  }, [initialSlide, slides, printing, preserveFragment]);
  useEffect(() => {
    if (mode === "print" || !ready || !slide) return;
    if (mode === "read") {
      if (index > 0 || initialSlide === slide.id || window.location.hash === "#" + slide.id)
        host.current?.querySelectorAll("section[data-slide]")[index % readingPageSize]?.scrollIntoView();
      return;
    }
    if(!preserveFragment)history.replaceState(history.state, "", "#" + slide.id);
  },[mode,desktop,ready,slide,index,preserveFragment,initialSlide]);
  useEffect(() => {
    const el = canvas.current;
    if (!el || mode !== "present") return;
    const measure = () => setScale(Math.min(el.clientWidth/deck.width, el.clientHeight/deck.height));
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    measure();
    const toggle = () => setFull(document.fullscreenElement === host.current);
    document.addEventListener("fullscreenchange",toggle);
    return () => { observer.disconnect(); document.removeEventListener("fullscreenchange",toggle); };
  },[mode,desktop]);
  function go(i:number) {
    const target = Math.max(0,Math.min(slides.length-1,i));
    if (mode === "read" && !preserveFragment) history.replaceState(history.state, "", "#" + slides[target]!.id);
    if (mode === "present" && (target === 0 || target === slides.length-1))
      host.current?.focus({preventScroll:true});
    setCurrent(target);
  }
  useEffect(()=>{
    if (requested || mode!=="present" || drawer) return;
    const move=(event:KeyboardEvent)=>{
      if (event.target!==document.body || event.altKey || event.metaKey || event.ctrlKey || document.querySelector("dialog[open]")) return;
      if (event.key!=="ArrowLeft" && event.key!=="ArrowRight") return;
      event.preventDefault();
      setCurrent(i=>Math.min(slides.length-1,Math.max(0,i+(event.key==="ArrowRight"?1:-1))));
    };
    window.addEventListener("keydown",move);
    return ()=>window.removeEventListener("keydown",move);
  },[mode,requested,drawer,slides.length]);
  if (!requested && desktop===undefined) return null;
  if (!slide) return <UiEmpty>{t("empty")}</UiEmpty>;
  if (mode === "print") return <div data-study-mode={mode} className="ui-scope">
    {slides.map((s,i) => <UiStudySlide key={s.id} slides={slides} slide={s} mode={mode} index={i} total={slides.length} theme={theme}/>)}
  </div>;
  if (mode === "read") {
    const first = index - index % readingPageSize;
    const end = Math.min(first + readingPageSize, slides.length);
    const pager = slides.length > readingPageSize && <UiChipRow>
      <UiButton disabled={!first} onClick={() => go(first-readingPageSize)}>{t("previousPage")}</UiButton>
      <span aria-live="polite">{first+1}–{end} / {slides.length}</span>
      <UiButton disabled={end === slides.length} onClick={() => go(end)}>{t("nextPage")}</UiButton>
    </UiChipRow>;
    return <div ref={host} data-study-mode={mode} className="ui-scope">
      {!requested && desktop && <UiButton onClick={()=>setList(false)}>{t("present")}</UiButton>}
      {pager}
      {slides.slice(first,end).map((s,i) =>
        <ReadingSlide key={s.id} page={page} index={first+i} onDrill={onDrill}/>)}
      {pager}
    </div>;
  }
  return <div ref={host} data-study-mode="present" className="ui-scope tw:w-full tw:min-w-0" tabIndex={0}
    style={{backgroundColor:theme.palette.background}}
    onKeyDown={event => {
      if (drawer || event.target !== event.currentTarget || event.altKey || event.ctrlKey || event.metaKey) return;
      const target = { ArrowRight:index+1, PageDown:index+1, ArrowLeft:index-1, PageUp:index-1, Home:0, End:slides.length-1 };
      if (Object.hasOwn(target,event.key)) { event.preventDefault(); go(target[event.key as keyof typeof target]); }
    }}>
    <div ref={canvas} style={{height:full ? "calc(100dvh - 56px)" : "auto",aspectRatio:full?undefined:"16/9",maxHeight:full?undefined:"calc(100dvh - 160px)", overflow:"hidden",position:"relative",touchAction:"pan-y"}}
      onClick={event => {
        if ((event.target as Element).closest("a,button,[data-plot]")) return;
        const rect = event.currentTarget.getBoundingClientRect();
        const x = (event.clientX-rect.left)/rect.width;
        if (x < .09 || x > .91) go(index + (x < .09 ? -1 : 1));
      }}
      onTouchStart={event => {
        const p = event.touches[0];
        start.current = p && event.touches.length === 1 ? {x:p.clientX,y:p.clientY} : undefined;
      }}
      onTouchCancel={() => { start.current = undefined; }}
      onTouchEnd={event => {
        const p = event.changedTouches[0], first = start.current;
        start.current = undefined;
        if (first && p && Math.abs(p.clientX-first.x)>55 && Math.abs(p.clientY-first.y)<45)
          go(index + (p.clientX < first.x ? 1 : -1));
      }}>
      <div style={{width:deck.width,height:deck.height,position:"absolute",left:"50%",top:"50%",transform:`translate(-50%, -50%) scale(${scale})`}}>
        <UiPeriodChange period={slide.id}>
          <StudyBoundary key={slide.id} content={slide}>
            <UiStudySlide slides={slides} jump={go} slide={slide} theme={theme} index={index} total={slides.length} mode="present" active onDrill={onDrill}/>
          </StudyBoundary>
        </UiPeriodChange>
      </div>
    </div>
    <UiChipRow>
      <UiButton disabled={!index} onClick={() => go(index-1)}>{t("previous")}</UiButton>
      <span aria-live="polite">{index+1} / {slides.length}</span>
      <UiButton disabled={index===slides.length-1} onClick={() => go(index+1)}>{t("next")}</UiButton>
      <UiButton onClick={()=>setDrawer(true)}>{t("index")}</UiButton>
      {!requested && <UiButton onClick={()=>{if(full) void document.exitFullscreen(); setList(true);}}>{t("list")}</UiButton>}
      <UiButton onClick={() => { if (full) void document.exitFullscreen(); else void host.current?.requestFullscreen?.(); }}>
        {t(full ? "exit" : "full")}
      </UiButton>
    </UiChipRow>
    {drawer && <UiPanel title={t("index")} onClose={()=>{setDrawer(false);host.current?.focus({preventScroll:true});}}>
      <div style={{display:"grid",justifyItems:"center",gap:"var(--ui-space-3)"}}>
        {slides.map((s,i)=><Thumbnail key={s.id} page={page} index={i} current={i===index}
          select={()=>{go(i);setDrawer(false);host.current?.focus({preventScroll:true});}}/>)}
      </div>
    </UiPanel>}
  </div>;
}

import { syntheticResolvedPage } from "../../lib/study-spec/fixtures";
import { libraryPage } from "../../lib/study-page/samples";

export function StudyPageGallery({allowPrint}: {allowPrint:boolean}) {
  const locale=useLocale();
  const t = useTranslations("StudyPage");
  const [mode,select] = useState<StudyMode>("present");
  const [library,toggle] = useState(false);
  const modes: StudyMode[] = allowPrint ? ["present","read","print"] : ["present","read"];
  return <div className="ui-scope tw:min-w-0">
    <UiDisclosure title={t("canvas")}>
      <p>{t("tokens")}</p>
      <dl>{Object.entries(deck).map(([token,value])=><div key={token}><dt>--ui-study-{token}</dt><dd>{value}</dd></div>)}</dl>
    </UiDisclosure>
    <UiChipRow>
      {modes.map(m =>
        <UiButton key={m} variant={m === mode ? "primary" : "secondary"} onClick={() => select(m)}>{t(m)}</UiButton>)}
      <UiButton onClick={() => toggle(!library)}>{t(library ? "study" : "library")}</UiButton>
    </UiChipRow>
    <div className="tw:overflow-auto">
      {allowPrint && mode === "print" ?
        <iframe title={t("print")} sandbox="" referrerPolicy="no-referrer" width="1920" height="1080"
          className="tw:border-0" src={`/ui/study-page/render?lang=${locale}&mode=print&example=${library ? "library" : "study"}`}/> :
        <UiStudyPage mode={mode} page={library ? libraryPage : syntheticResolvedPage}/>}
    </div>
  </div>;
}

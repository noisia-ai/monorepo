import { createHash } from "node:crypto";

// Installed only on a verified reading copy. Keep the original deck-stage
// element, slots, authored slides, links and keyboard handler. The printing
// document and the signed snapshot never receive the reader stylesheet.
const adapter = String.raw`
(()=>{
 if(parent===window)return;
 const deck=document.querySelector("deck-stage");
 const root=deck.shadowRoot;
 const stage=root.querySelector(".stage"),canvas=root.querySelector(".canvas");
 stage.tabIndex=0;
 const slides=Array.from(deck.children);
 const width=Number(deck.getAttribute("width")),height=Number(deck.getAttribute("height"));
 const style=document.createElement("style");
 style.textContent=[
   ":host{background:var(--reader-surface)}",
   ".stage{display:block;overflow-y:auto;overflow-x:hidden;overscroll-behavior:contain;overflow-anchor:none;touch-action:pan-y pinch-zoom}",
   ".stage:focus{outline:none}",
   ":host(:not([data-touch])) .stage:focus-visible::after{content:'';position:fixed;inset:0;pointer-events:none;box-shadow:inset 0 0 0 calc(var(--reader-gap)/4) var(--reader-focus)}",
   ".canvas{display:grid;transform:none!important;will-change:auto;width:100%!important;height:auto!important;overflow:clip;background:transparent;gap:var(--reader-gap);justify-content:center}",
   "slot{display:contents}",
   "::slotted(*){position:relative!important;width:var(--deck-design-w)!important;height:var(--deck-design-h)!important;inset:auto!important;visibility:visible;opacity:1;pointer-events:auto;transform:scale(var(--reader-scale));transform-origin:top left;align-self:start;justify-self:start;background-color:var(--canvas)}",
   ":host([data-grid]) ::slotted(*){cursor:pointer}",
   ":host([data-grid]) ::slotted([data-deck-active]){outline:var(--reader-outline) solid var(--reader-focus);outline-offset:calc(-1 * var(--reader-outline))}",
   ".overlay,.tapzones,.rail,.rail-resize{display:none!important}"
 ].join("\n");
 root.append(style);
 let grid=false,gap=0,step=1,cols=1,scrolling=false,touch;
 let layoutWidth=0,layoutHeight=0;
 const jump=()=>{stage.scrollTop=Math.floor(deck.index/cols)*step};
 function layout(){
   const available=stage.clientWidth;
   layoutWidth=available;
   layoutHeight=stage.clientHeight;
   if(!available || !layoutHeight)return;
   cols=grid?Math.max(2,Math.min(5,Math.floor(available/(width/8)))):1;
   const cell=Math.min((available-gap*(cols-1))/cols,stage.clientHeight*width/height);
   const scale=cell/width;
   step=height*scale+gap;
   canvas.style.gridTemplateColumns="repeat("+cols+","+cell+"px)";
   canvas.style.gridAutoRows=(height*scale)+"px";
   canvas.style.paddingBottom=grid?"0":Math.max(0,stage.clientHeight-height*scale)+"px";
   canvas.style.setProperty("--reader-scale",scale);
   canvas.style.setProperty("--reader-outline",gap/(scale*4)+"px");
   jump();
 }
 function mode(next){
   grid=next;
   deck.toggleAttribute("data-grid",grid);
   layout();
 }
 deck.addEventListener("slidechange",()=>{if(!scrolling)jump()});
 stage.addEventListener("scroll",()=>{
   // A collapsed frame can restore its viewport and dispatch a clamped
   // scroll before ResizeObserver has restored the slide geometry.
   if(grid || scrolling || !layoutHeight || !layoutWidth ||
     stage.clientHeight!==layoutHeight || stage.clientWidth!==layoutWidth)return;
   const n=Math.max(0,Math.min(slides.length-1,Math.round(stage.scrollTop/step)));
   if(n===deck.index)return;
   scrolling=true;
   deck.goTo(n);
   scrolling=false;
 },{passive:true});
 window.addEventListener("message",event=>{
   if(event.source!==parent)return;
   const data=event.data;
   if(!Number.isInteger(data?.page)||data.page<0||data.page>=slides.length)return;
   if(Number.isFinite(data.gap) && data.gap>0 && data.gap<=64){
     gap=data.gap;deck.style.setProperty("--reader-gap",gap+"px");
   }
   for(const key of ["surface","focus"])if(/^rgba?\([\d., ]+\)$/.test(data[key]))deck.style.setProperty("--reader-"+key,data[key]);
   mode(data.grid===true);
 });
 function select(event){
   if(!grid)return;
   const n=slides.findIndex(s=>event.composedPath().includes(s));
   if(n<0)return;
   event.preventDefault();event.stopImmediatePropagation();mode(false);deck.goTo(n);jump();
   parent.postMessage({page:n,selected:true},"*");
 }
 window.addEventListener("click",select,true);
 window.addEventListener("keydown",e=>{
   deck.removeAttribute("data-touch");
   if(e.key==="Escape"){parent.postMessage({page:deck.index,escape:true},"*");return;}
   if(grid && e.key==="Enter"){mode(false);parent.postMessage({page:deck.index,selected:true},"*");}
   if(e.key==="ArrowDown"||e.key==="ArrowUp"){
     e.preventDefault();deck.goTo(deck.index+(e.key==="ArrowDown"?cols:-cols));
   }
 },true);
 stage.addEventListener("touchstart",e=>{deck.setAttribute("data-touch","");touch=e.touches.length===1?e.touches[0]:null},{passive:true});
 stage.addEventListener("touchend",e=>{
   if(!touch)return;
   const end=e.changedTouches[0],dx=end.clientX-touch.clientX;
   if(grid){
     if(Math.abs(dx)<=gap && Math.abs(end.clientY-touch.clientY)<=gap)select(e);
     touch=null;return;
   }
   if(Math.abs(dx)<=gap && Math.abs(end.clientY-touch.clientY)<=gap && !e.composedPath().some(node=>node.tagName==="A"))stage.focus({preventScroll:true});
   if(Math.abs(dx)>stage.clientWidth/6 && Math.abs(dx)>2*Math.abs(end.clientY-touch.clientY))
     deck.goTo(deck.index+(dx<0?1:-1));
   touch=null;
 },{passive:false});
 new ResizeObserver(layout).observe(stage);
 layout();
})();
`;
const hash = createHash("sha256").update(adapter).digest("base64");
export function framePolicy(policy: string) {
  return policy.replace("script-src 'sha256-", `script-src 'sha256-${hash}' 'sha256-`);
}
export function readingCopy(html: string, header = false) {
  if ((!header && !html.includes("script-src 'sha256-")) || !html.includes("</body>"))
    throw Error("invalid_reader_policy");
  return (header ? html : framePolicy(html)).replace("</body>", () => `<script>${adapter}</script></body>`);
}

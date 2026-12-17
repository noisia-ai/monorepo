import type {Slide} from "./document";
import {sourceLink} from "./evidence";

const esc=(v:string)=>v.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;")
  .replaceAll('"',"&quot;").replaceAll("'","&#39;");
type Tile=Slide["tiles"][number];
const value=(tile:Tile)=>tile.metric?tile.metric.value+"%":"";
const number=(tile:Tile)=>tile.metric?`<div class="rec-stat"><b>${value(tile)}</b><span>${esc(tile.metric.baseLabel)}</span></div>`:"";
function evidence(tile:Tile){
  const q=tile.quote;
  if(!q)return "";
  if(!sourceLink(q.url))throw Error("invalid_source_link");
  return `<div class="qmini"><div class="qt">“${esc(q.text)}”</div><div class="mt"><a href="${esc(q.url)}" rel="noreferrer noopener" target="_blank">${esc(q.network)} · ${esc(q.date)} ↗</a></div></div>`;
}
function curve(points:NonNullable<Slide["curve"]>){
  const month=(s:string)=>Number(s.slice(0,4))*12+Number(s.slice(5));
  const first=month(points[0]!.period),span=month(points.at(-1)!.period)-first;
  const coords=points.map(p=>[span?80+820*(month(p.period)-first)/span:490,290-2.1*p.value] as const);
  const line=coords.length===1?"":`<polyline points="${coords.map(x=>x.join(",")).join(" ")}" stroke="var(--teal)" stroke-width="5" fill="none"/>`;
  return `<svg viewBox="0 0 980 375" xmlns="http://www.w3.org/2000/svg">
    <path d="M60 290h860" stroke="var(--border-subtle)" stroke-width="3"/>${line}
    ${coords.map(([x,y],i)=>{
      const p=points[i]!;
      const label=i===points.length-1 || (i%Math.ceil(points.length/6)===0 && points.length-1-i>=Math.ceil(points.length/10));
      return `<circle cx="${x}" cy="${y}" r="8" fill="var(--teal)"/>`+
        (label?`<g text-anchor="middle" font-size="21" fill="var(--ink)"><text x="${x}" y="${y-22}">${p.value}%</text><text x="${x}" y="330">${p.period}</text></g>`:"");
    }).join("")}<text x="490" y="367" text-anchor="middle" font-size="18">${esc(points[0]!.baseLabel)}</text></svg>`;
}

// Data-only variants of the XL fragments. Missing brand assets, gallery rights
// or precedents never turn into fictitious logos, photos or endorsements.
function middle(page:Slide,cover:string){
  const {layout,tiles}=page;
  const title=esc(page.title);
  const heading=`<h2 class="hl">${title}</h2>`;
  const first=tiles[0]!;
  const card=(t:Tile)=>`<div class="card"><div class="ph">${esc(t.label)}</div><p class="body">${esc(t.body)}</p></div>`;
  switch(layout){
    case "cover-study":
      return `<img class="cover-art" src="${cover}" alt=""><div class="cover-copy"><span class="eb">Triggers &amp; Barriers</span>
        <h1 class="title">${title}</h1><p class="sub">${esc(first.body)}</p>
        <p class="cover-meta-line">${esc(first.label)} · ${esc(tiles[1]!.label)} · ${esc(tiles[1]!.body)}</p></div>`;
    case "index":
      return heading+`<div class="idx toc">${tiles.map((t,i)=>`<div class="idxc"><div class="rec-stat"><b>0${i+1}</b></div>
        <h4>${esc(t.label)}</h4><p>${esc(t.body)}</p></div>`).join("")}</div>`;
    case "subcover":
      return `<div class="dash-boxes"><div class="subcover-copy"><span class="eb">${esc(first.label)}</span>
        <h2 class="title">${title}</h2><p class="sub">${esc(first.body)}</p></div>
        <div class="dash-side">${tiles.slice(1).map(card).join("")}</div></div>`;
    case "chapter-dashboard":
      return heading+`<div class="dash-kpis">${tiles.slice(0,4).map(t=>`<div class="kpi"><div class="kn">${value(t)}</div>
        <div class="kl">${esc(t.label)}</div><div class="kbase">${esc(t.body)}</div></div>`).join("")}</div>
        <div class="dash"><div class="dash-main"><div class="card"><div class="cslot">${curve(page.curve!)}</div></div></div>
        <div class="dash-side">${tiles.slice(4).map(card).join("")}</div></div>`;
    case "journey":
      return heading+`<div class="jm-wrap"><div class="jm-top">${tiles.map(t=>`<div class="card jm-card"><h4>${esc(t.label)}</h4><p>${esc(t.body)}</p></div>`).join("")}</div>
        <div class="jm" style="max-width:1250px;align-self:center;width:100%">${curve(page.curve!)}</div></div>`;
    case "three-readings":
      return heading+`<div class="read3">${tiles.map(t=>`<div class="reading"><div class="reading-top">${t.metric?`<div class="reading-fig">${value(t)}</div><div class="reading-base">${esc(t.metric.baseLabel)}</div>`:""}</div>
        <h4>${esc(t.label)}</h4><p>${esc(t.body)}</p><div></div><div class="reading-quotes">${evidence(t)}</div></div>`).join("")}</div>`;
    case "campaign-panel":
      return heading+`<div class="camp"><div class="camp-panel"><div class="camp-kicker">${esc(first.label)}</div>
        <div class="camp-q">${esc(first.body)}</div></div>${tiles.slice(1).map(t=>`<div class="rec">${number(t)}<h4>${esc(t.label)}</h4><p>${esc(t.body)}</p></div>`).join("")}</div>`;
    case "brand-cards":
      return heading+`<div class="bcards" style="--n:2">${tiles.map(t=>`<div class="card bcard"><div class="bcard-head"><h3 class="hl">${esc(t.label)}</h3></div>
        ${number(t)}<div class="bcard-row"><p class="body">${esc(t.body)}</p></div></div>`).join("")}</div>`;
    case "brand-heatmap":
      return heading+`<table class="tbl"><thead><tr><th></th>${tiles.slice(0,3).map(t=>`<th>${esc(t.body)}</th>`).join("")}</tr></thead>
        <tbody>${[0,3].map(i=>`<tr><th>${esc(tiles[i]!.label)}</th>${tiles.slice(i,i+3).map(t=>`<td style="background:color-mix(in srgb,var(--teal) ${t.metric!.value/3}%,var(--canvas))"><div class="wact-big">${value(t)}</div><p class="wact-small">${esc(t.metric!.baseLabel)}</p></td>`).join("")}</tr>`).join("")}</tbody></table>`;
    case "where-to-act":
      return heading+`<div class="dash-boxes">${tiles.map(t=>`<div class="card"><div class="eb">${esc(t.label)}</div>${number(t)}<p class="body">${esc(t.body)}</p></div>`).join("")}</div>`;
    case "next-phase":
      return heading+`<table class="tbl"><tbody>${tiles.map(t=>`<tr><th>${esc(t.label)}</th><td>${esc(t.body)}</td></tr>`).join("")}</tbody></table>`;
    case "closing-light":
      return `<div class="closing-copy"><span class="eb">${esc(first.label)}</span><h2 class="title">${title}</h2><p class="sub">${esc(first.body)}</p></div>`;
    default:throw Error("unknown_study_fragment");
  }
}

export function studyFragment(page:Slide,index:number,total:number,kit:{logo:string;cover:string;icon?:string}){
  return `<section class="slide" data-label="${esc(page.title)}"><div class="atmos plain"></div><div class="frame">
    <div class="slide-header"><div class="left"><img class="logo" src="${kit.logo}" alt="Noisia"></div><div class="right">${kit.icon?`<svg class="ic" width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7">${kit.icon}</svg>`:"<span>noisia.ai</span>"}</div></div>
    <div class="mid">${middle(page,kit.cover)}</div>
    <div class="slide-footer"><span>noisia · social intelligence architects</span><span>${index+1} / ${total}</span></div>
    </div></section>`;
}

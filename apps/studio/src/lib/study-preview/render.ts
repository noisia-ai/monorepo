import {editionSchema} from "./author";
import {compileStudy} from "./document";
import type {Facts} from "./evidence";
import {studyFragment} from "./slides";
import {createHash} from "node:crypto";
import {readFileSync} from "node:fs";
import {join} from "node:path";
import {z} from "zod";
import lock from "./kit.lock.json";
import {example,recipe,type Language} from "./example";

// All customer choices are data. Paths, markup, fonts and semantic colors
// belong to the pinned kit. No renderer input is interpreted as CSS or code.
const options=z.object({
  logo:z.enum(["noisia","faro"]),
  accent:z.enum(["teal","ink"]),
  icons:z.enum(["research","delivery"])
}).strict();
const layer=z.object({revision:z.number().int().positive(),values:options.partial()}).strict();
export function resolveStudyTheme(...layers:unknown[]){
  const revisions:number[]=[];
  const values={logo:"noisia",accent:"teal",icons:"research"};
  for(const raw of layers){
    const parsed=layer.parse(raw);
    revisions.push(parsed.revision);
    Object.assign(values,parsed.values);
  }
  return {...options.parse(values),revisions};
}

// The caller selects the permitted layers. HTTP accepts only these two demo names.
const themes={
  kit:[],
  faro:[{revision:1,values:{logo:"faro",accent:"ink",icons:"delivery"}}]
};
const field=z.string().trim().min(1).max(300).regex(/^[^{}\u0000-\u001f]+$/u);
const document=z.object({
  revision:z.number().int().positive(),language:z.enum(["es-MX","en-US"]),
  pages:z.array(z.object({
    title:field,text:z.array(field).min(1).max(12),fields:z.record(z.string().regex(/^[A-Z0-9_]+$/u),field)
  }).strict()).length(recipe.length)
}).strict();
const icons={
  research:["map","brain","wallet","group","home-simple"],
  delivery:["package","heart","clock","chat-bubble","shop"]
};
const hash=(data:string|Buffer)=>createHash("sha256").update(data).digest("hex");
function checked(path:string,expected:string){
  const value=readFileSync(path);
  if(hash(value)!==expected)throw Error("study_kit_version_mismatch");
  return value;
}
const uri=(type:string,data:Buffer|string)=>"data:"+type+";base64,"+Buffer.from(data).toString("base64");
export function fillFragment(template:string,values:Record<string,string>){
  return template.replace(/\{\{([A-Z0-9_]+)\}\}/gu,(_,key:string)=>{
    const value=values[key];
    if(!Object.hasOwn(values,key) || typeof value!=="string" || value.length>300 || /[{}]/u.test(value))
      throw Error("invalid_study_field");
    return value.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;")
      .replaceAll('"',"&quot;").replaceAll("'","&#39;");
  });
}

function resources(studio:string,xl=false){
  const root=join(studio,"study-kit");
  const file=(key:keyof typeof lock.files)=>checked(join(root,key),lock.files[key].sha256);
  const fonts=(Object.keys(lock.fonts) as (keyof typeof lock.fonts)[]).map((key,i)=>{
    const src=uri("font/woff2",checked(join(studio,"public/fonts",key),lock.fonts[key].sha256));
    return `@font-face{font-family:"Google Sans";font-weight:${[400,500,700][i]};src:url("${src}") format("woff2")}`;
  }).join("\n");
  const catalog=JSON.parse(file("slides/catalog.json").toString()).slides as {id:string;file:string}[];
  const fragments=recipe.map(id=>{
    const path=`slides/${id}/${id}.html`;
    if(!catalog.some(entry=>entry.id===id && entry.file===path))throw Error("unknown_study_fragment");
    return file(path as keyof typeof lock.files).toString();
  });
  const glyphs=JSON.parse(file("assets/icons.json").toString()).ic as Record<string,string>;
  const glyph=(key:string)=>{
    const value=glyphs[key];
    if(!value || /<script|href=|on\w+=/iu.test(value))throw Error("unknown_study_icon");
    return value;
  };
  const tokenSheet=file("engine/noisia-tokens.css").toString().replace(/^@import .*;$/mu,fonts);
  const css=[tokenSheet,file("engine/deck.css"),file(xl?"engine/study-xl.css":"engine/deck-components.css")];
  const engine=file("engine/deck-stage.js").toString();
  return {fragments,css,glyph,engine,shell:file("engine/deck-template.html").toString(),
    cover:uri("image/png",file("assets/cover-illustration.png")),map:uri("image/png",file("assets/tb-map.png")),
    logo:uri("image/svg+xml",file("assets/logo_norm.svg"))};
}

// The sandbox only exchanges a page number with its parent. The kit handles
// fitting, keyboard navigation, touch, and slide visibility.
const bridge=`
const deck=document.querySelector("deck-stage");
window.postMessage({__omelette_presenting:true},"*");
const report=()=>{if(parent!==window)parent.postMessage({page:deck.index},"*")};
let connected=false;
deck.addEventListener("slidechange",()=>{if(connected)report()});
window.addEventListener("message",event=>{
  const page=event.data?.page;
  if(event.source===parent && Number.isInteger(page) && page>=0 && page<deck.children.length){
    deck.goTo(page);
    connected=true;
    report();
  }
});
`;
export function renderExample(language:Language,variant:keyof typeof themes,studio=process.cwd()){
  return renderTriggersAndBarriers({revision:1,language,pages:example(language)},themes[variant],studio);
}

export function renderTriggersAndBarriers(raw:unknown,layers:unknown[],studio=process.cwd()){
  const {revision,language,pages}=document.parse(raw);
  const theme=resolveStudyTheme(...layers);
  const kit=resources(studio);
  const mark=studyLogo(kit,theme.logo);
  const htmlPages=pages.map((page,i)=>{
    let template=kit.fragments[i]!;
    const placeholders=new Set(Array.from(template.matchAll(/\{\{([A-Z0-9_]+)\}\}/gu),match=>match[1]));
    if(Object.keys(page.fields).some(key=>!placeholders.has(key) || ["FOOTER_NN","FOOTER_TOTAL","HEADER_RIGHT"].includes(key)))
      throw Error("unexpected_study_field");
    let position=0;
    template=template.replace(/<!-- iconoir[^>]*-->/gu,()=>kit.glyph(icons[theme.icons][position++]!))
      .replace(/<!--[\s\S]*?-->/gu,"").replace('src="logo_norm.svg" alt="Noisia"',
        `src="${mark}" alt="${theme.logo==="noisia"?"Noisia":"Faro Nueve"}"`)
      .replace("assets/cover-illustration.png",kit.cover).replace("assets/tb-map.png",kit.map)
      .replace(/data-label="[^"]*"/u,'data-label="{{PAGE_TITLE}}"');
    if(language==="en-US" && recipe[i]==="tb-layers"){
      template=template.replace("Psicológico","Psychological")
        .replaceAll("una marca lo mueve","a brand can change it").replace("influencia parcial","partial influence")
        .replace("solo alinear","align with it");
    }
    if(theme.accent==="ink" && i===0)
      template=template.replace('<section class="slide"','<section class="slide" style="--teal:var(--ink);--teal-soft:var(--surface-03)"');
    return fillFragment(template,{...page.fields,HEADER_RIGHT:"noisia.ai",PAGE_TITLE:page.title,
      FOOTER_NN:String(i+1).padStart(2,"0"),FOOTER_TOTAL:String(pages.length).padStart(2,"0")});
  });
  return assemble(kit,htmlPages,theme,revision,language,pages[0]!.title,recipe,hash(JSON.stringify(pages)));
}

export function renderStudy(facts:Facts,revision:unknown,studio=process.cwd()){
  const doc=compileStudy(facts,revision);
  const kit=resources(studio,true);
  const frozen=editionSchema.parse(revision).theme;
  const theme=frozen?{...frozen,accent:doc.accent}:resolveStudyTheme({revision:doc.revision,values:{accent:doc.accent}});
  const logo=studyLogo(kit,theme.logo);
  const htmlPages=doc.pages.map((page,i)=>{
    const icon=frozen && page.layout==="subcover"?kit.glyph(icons[theme.icons][i%5]!):undefined;
    return studyFragment(page,i,doc.pages.length,{...kit,logo,icon});
  });
  const built=assemble(kit,htmlPages,theme,doc.revision,doc.language,doc.pages[0]!.title,doc.pages.map(page=>page.layout),hash(JSON.stringify(doc)));
  const pages=doc.pages.map(({title,text,tiles})=>({title,text,links:tiles.flatMap(t=>t.quote?[t.quote]:[])}));
  const {from,until}=facts.volume.cut;
  const period=from && until && Number.isFinite(Date.parse(from)) && Date.parse(until)>Date.parse(from)?
    new Date(from).toISOString().slice(0,10)+" – "+new Date(Date.parse(until)-1).toISOString().slice(0,10):undefined;
  return {...built,pages,period,manifest:{...built.manifest,version:2,xl:lock.studyXL.commit,resources:hash(JSON.stringify(lock))}};
}

function assemble(kit:ReturnType<typeof resources>,htmlPages:string[],theme:ReturnType<typeof resolveStudyTheme>,
  revision:number,language:Language,title:string,order:readonly string[],documentHash:string){
  const script=kit.engine.replace(/<\/script/giu,"<\\/script")+"\n"+bridge;
  const digest=createHash("sha256").update(script).digest("base64");
  const policy=`default-src 'none'; frame-ancestors 'self'; sandbox allow-scripts; base-uri 'none'; form-action 'none'; script-src 'sha256-${digest}'; style-src 'unsafe-inline' data:; font-src data:; img-src data:`;
  let style=0;
  const shell=kit.shell.replace('lang="es"',`lang="${language}"`).replace("<deck-stage ","<deck-stage no-rail ")
    .replace(/<link rel="stylesheet" [^>]+>/gu,()=>`<link rel="stylesheet" href="${uri("text/css",kit.css[style++]!)}">`)
    .replace("</style>",(theme.accent==="ink"?":root{--signal-dark:var(--ink);--teal:var(--ink);--teal-soft:var(--surface-03)}":"")+"</style>")
    .replace(/<script type="application\/json"[\s\S]*?<\/script>/u,"")
    .replace("<!-- SLIDES -->",()=>htmlPages.join("\n")).replace(/<!--[\s\S]*?-->/gu,"");
  const html=fillFragment(shell,{DECK_TITLE:title}).replace('<script src="deck-stage.js"></script>',()=>"<script>"+script+"</script>");
  return {html,policy,manifest:{version:1,revision,kit:lock.commit,theme,language,recipe:order,document:documentHash,html:hash(html)}};
}

function studyLogo(kit:ReturnType<typeof resources>,logo:string){
  return logo==="noisia"?kit.logo:uri("image/svg+xml",
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.7">${kit.glyph("flash")}</svg>`);
}

export function motionAssets(studio:string,theme:{logo:string}){
 const kit=resources(studio,true);
 return {mark:studyLogo(kit,theme.logo),noisia:uri("image/svg+xml",readFileSync(join(studio,"study-kit/motion/noisia.svg"))),
   fonts:kit.css[0]!.toString().match(/@font-face\{[^}]+\}/gu)!.join("\n")};
}

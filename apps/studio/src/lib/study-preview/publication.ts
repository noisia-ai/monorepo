import {createHash} from "node:crypto";
import {gzipSync,gunzipSync} from "node:zlib";
import {z} from "zod";
import {example,type Language} from "./example";
import {renderExample,type renderStudy} from "./render";
import {editSchema} from "./author";
import {sourceLink} from "./evidence";
import type {Edition,PublicationResult} from "@noisia/db/study-publication";

const token=z.string().regex(/^[\w-]{43}$/u);
const study=z.string().uuid();
const language=z.enum(["en-US","es-MX"]).optional();
const parent={study,revision:z.string().uuid()};
export const command=z.discriminatedUnion("op",[
  z.object({op:z.literal("catalog")}).strict(),
  z.object({op:z.literal("publication"),publicationStudy:study.optional(),storyId:z.string().regex(/^[a-f0-9]{32}$/).optional(),
    format:z.enum(["pdf","pptx","clip"]).optional()}).strict(),
  z.object({op:z.literal("read"),token:z.string().regex(/^[\w-]{43}$/u).optional()}).strict(),
  z.object({op:z.literal("select"),study,language}).strict(),
  z.object({op:z.literal("write"),study,language,resume:z.boolean(),offer:z.string().regex(/^[a-f0-9]{64}$/u)}).strict(),
  z.object({op:z.literal("edit"),...parent,changes:editSchema}).strict(),
  z.object({op:z.literal("publish"),...parent}).strict(),
  z.object({op:z.literal("download"),token:token.optional(),format:z.enum(["pdf","pptx","clip"]).optional()}).strict(),
  z.object({op:z.literal("clip"),publicationStudy:study.optional(),source:z.string().regex(/^[0-9a-f]{64}$/u),voice:z.boolean()}).strict(),
  z.object({op:z.literal("clipStatus"),publicationStudy:study.optional(),source:z.string().regex(/^[0-9a-f]{64}$/u)}).strict(),
  z.object({op:z.literal("share"),publicationStudy:study.optional(),clip:z.string().regex(/^[0-9a-f]{64}$/u).optional(),email:z.string().trim().max(254).email()}).strict(),
  z.object({op:z.literal("revoke"),publicationStudy:study.optional(),email:z.string().trim().max(254).email()}).strict(),
  z.object({op:z.literal("withdraw"),publicationStudy:study.optional()}).strict()
]);
export type StudyCommand=z.infer<typeof command>;
const hash=(value:Buffer|string)=>createHash("sha256").update(value).digest("hex");
const content=z.object({period:z.string().regex(/^\d{4}-\d{2}-\d{2} – \d{4}-\d{2}-\d{2}$/u).optional(),pages:z.array(z.object({title:z.string(),text:z.array(z.string()),links:z.array(z.object({
    text:z.string(),date:z.string(),network:z.string(),url:z.string().refine(sourceLink)
  }).strict()).optional()}).strict()).min(1).max(100),
  html:z.string(),policy:z.string()}).strict();

export function freezeStudy({manifest,html,policy,pages,period}:ReturnType<typeof renderStudy>):Edition{
  const snapshot=gzipSync(JSON.stringify({pages,html,policy,period}));
  return {manifest,snapshot,fingerprint:hash(snapshot)};
}

// The gallery fixture is never called by the publication action.
export function freezeExample(lang:Language,theme:"kit"|"faro",studio=process.cwd()):Edition{
  const {manifest,html,policy}=renderExample(lang,theme,studio);
  const pages=example(lang).map(({title,text})=>({title,text}));
  const snapshot=gzipSync(JSON.stringify({pages,html,policy}));
  return {manifest,snapshot,fingerprint:hash(snapshot)};
}

export function present(result:PublicationResult|null){
  if(!result)return null;
  if(result.kind!=="reader")return result;
  const {manifest,snapshot,fingerprint}=result.edition;
  if(hash(snapshot)!==fingerprint)return null;
  const {pages,html,policy,period}=content.parse(JSON.parse(gunzipSync(snapshot,{maxOutputLength:32*1024*1024}).toString()));
  if(!Array.isArray(manifest.recipe) || manifest.recipe.length!==pages.length || hash(html)!==manifest.html || !html.includes("<head>"))return null;
  // srcdoc has an opaque origin. Retain the fixed script hash in a meta CSP.
  const csp=policy.replace(" frame-ancestors 'self'; sandbox allow-scripts;","").replaceAll('"',"&quot;");
  return {kind:"reader" as const,pages,...(result.legacyStudy?{publicationStudy:result.legacyStudy}:{}),...(period?{period}:{}),...(result.clip?{clip:{...result.clip,canVoice:false}}:{}),...(result.hasPresentation?{hasPresentation:true as const}:{}),html:html.replace("<head>",()=>`<head><meta http-equiv="Content-Security-Policy" content="${csp}">`)};
}
export type Reader=Extract<NonNullable<ReturnType<typeof present>>,{kind:"reader"}>;
export type StudyView=ReturnType<typeof present>
 | {kind:"spec";page:import("../study-spec/resolved").ResolvedPage;studyId:string;publicationStudy?:string;stories?:boolean}
 | {kind:"catalog";studies:{id:string;name:string;published:boolean}[]}
 | {kind:"offer";language:Language;problem?:import("./author").Rule;study:string;offer:string;estimate?:number;paused:boolean}
 | {kind:"preview";study:string;revision:string;number:number;questions:string[];changes:import("./author").Edit;reader:Reader}
 | {kind:"unavailable";problem?:import("./author").Rule;retry?:string;reason:"refused"|"unknown"|"hardLimit"|"insufficient"|"reserved"|"configuration"|"changed"|"invalid"}
 | {kind:"failure";reason:StudyFailure}
 | {kind:"clipStatus";state:import("@noisia/db/study-publication").ClipState}
 | {kind:"download";format:"pdf"|"pptx"|"clip";file:string};

export type StudyFailure="mapa_reemplazado"|"chromium"|"printError"|"presentationError"|"conflict"|"database"|"invalidEdit"|"service";
export function reportStudyFailure(error:unknown,op:StudyCommand["op"],team:boolean){
  const code=typeof error==="object" && error!==null && "code" in error?String(error.code):"";
  const reason:StudyFailure=error instanceof Error && error.message==="mapa_reemplazado"?"mapa_reemplazado":
    error instanceof Error && error.message==="chromium_unavailable"?"chromium":
    error instanceof Error && error.message==="invalid_print"?"printError":
    error instanceof Error && error.message==="invalid_presentation"?"presentationError":
    code==="23505"?"conflict":/^(?:[0-9A-Z]{5}|ECONNREFUSED|ETIMEDOUT|ECONNRESET)$/.test(code)?"database":
    op==="edit" && (error instanceof z.ZodError || (error instanceof Error && ["unsupported_finding","private_prose","duplicate_reading"].includes(error.message)))?"invalidEdit":"service";
  // Only fixed categories. Never serialize messages, provider bodies, SQL or identifiers.
  console.error("study_action",op,reason);
  return team?{kind:"failure" as const,reason}:null;
}

import {createHash} from "node:crypto";
import {gzipSync,gunzipSync} from "node:zlib";
import {z} from "zod";
import {example,type Language} from "./example";
import {renderExample} from "./render";
import type {Edition,PublicationResult} from "@noisia/db/study-publication";

export const command=z.discriminatedUnion("op",[
  z.object({op:z.literal("read"),token:z.string().regex(/^[\w-]{43}$/u).optional()}).strict(),
  z.object({op:z.literal("publish"),theme:z.enum(["kit","faro"])}).strict(),
  z.object({op:z.literal("share"),email:z.string().trim().max(254).email()}).strict(),
  z.object({op:z.literal("revoke"),email:z.string().trim().max(254).email()}).strict(),
  z.object({op:z.literal("withdraw")}).strict()
]);
export type StudyCommand=z.infer<typeof command>;
const hash=(value:Buffer|string)=>createHash("sha256").update(value).digest("hex");
const content=z.object({pages:z.array(z.object({title:z.string(),text:z.array(z.string())}).strict()).length(4),
  html:z.string(),policy:z.string()}).strict();

// Only this closed synthetic source can produce an edition. Freeze the fully
// self-contained render, including the kit script, styles, fonts and imagery.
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
  const {pages,html,policy}=content.parse(JSON.parse(gunzipSync(snapshot,{maxOutputLength:32*1024*1024}).toString()));
  if(hash(html)!==manifest.html || !html.includes("<head>"))return null;
  // srcdoc has an opaque origin. Retain the fixed script hash in a meta CSP.
  const csp=policy.replace(" frame-ancestors 'self'; sandbox allow-scripts;","").replaceAll('"',"&quot;");
  return {kind:"reader" as const,pages,html:html.replace("<head>",()=>`<head><meta http-equiv="Content-Security-Policy" content="${csp}">`)};
}
export type StudyView=ReturnType<typeof present>;

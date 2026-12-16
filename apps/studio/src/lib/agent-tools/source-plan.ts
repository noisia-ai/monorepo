import {z} from "zod";

const term=z.string().trim().min(1).max(240)
  .transform(value=>value.normalize("NFC").replace(/[^\p{L}\p{M}\p{N}&.' -]+/gu," ").replace(/\s+/gu," ").trim())
  .refine(value=>/[\p{L}\p{N}]/u.test(value));
const query=z.string().max(500).regex(/^"[^"]+"(?: OR "[^"]+")*$/u);
type Slot={slot_key:string;scope:string;desired_state:string;label:string};
type Identity={name:string;aliases:unknown;competitors:{label:string;aliases:string[]}[];
  categories:{canonical_name:string;aliases:string[]}[]};

// Only literal, bounded identity phrases enter the provider grammar. Neither a
// transcript nor a model-authored query can alter the filters or project.
export function sourceQueries(identity:Identity,slots:Slot[]){
  return slots.flatMap(slot=>{
    if(slot.desired_state!=="active" || !["primary_brand","competitor","category"].includes(slot.scope))return [];
    const primary=slot.scope==="primary_brand";
    const aliases=primary?identity.aliases:slot.scope==="competitor"
      ?identity.competitors.find(c=>c.label===slot.label)?.aliases
      :identity.categories.find(c=>c.canonical_name===slot.label)?.aliases;
    const label=primary?identity.name:slot.label;
    const terms=new Map<string,string>();
    for(const raw of [label,...(Array.isArray(aliases)?aliases:[])]){
      const parsed=term.safeParse(raw);
      if(!parsed.success)continue;
      const key=parsed.data.toLowerCase();
      if(terms.has(key))continue;
      const value='"'+parsed.data+'"';
      if([...terms.values(),value].join(" OR ").length<=500)terms.set(key,value);
    }
    return [{slot:slot.slot_key,label,query:query.parse([...terms.values()].join(" OR "))}];
  });
}

export async function planCapture(files:ReturnType<typeof sourceQueries>,mayStart:boolean,
  start:(slot:string)=>Promise<boolean>){
  const waiting:typeof files=[];
  for(const file of files)if(!mayStart || !await start(file.slot))waiting.push(file);
  return waiting;
}

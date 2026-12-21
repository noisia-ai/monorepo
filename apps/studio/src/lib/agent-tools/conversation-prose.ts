import type {Facts} from "../study-preview/evidence";

// Serialization owns data access. Check the whole string for private data
// before allowing any numeric evidence or quoted motive name.
const opaque=/^[{[]|```|[\u0000-\u0008\u000b-\u001f\u007f\u200b-\u200f\u202a-\u202e\ufeff]|https?:\/\/|\b(?:api[_ -]?key|prompts?|tokens?|sk-[\w-]+|[0-9a-f-]{32,}|(?:run|job|execution|corrida)[ _-]?ids?|id de corrida)\b/iu;
const editorial=/[{}<>@κ]|https?:|www\.|\b(?:kappa|ids?|identificador|(?:model|request|workspace|batch)[ _-]?ids?|internal model|modelo interno)\b/iu;
const provider=/\b(?:anthropic|claude|opus|sonnet|haiku|voyage|typesafe|jev|openai|gpt|gemini|sentione|rapidapi)\b/giu;
const operational=/\b(?:internal coverage|cobertura interna|sample size|tamaño de (?:la )?muestra|(?:samples? of|muestras? de)\s*[\d.,]+|(?:internal|processing) funnel|embudo (?:interno|de procesamiento)|analysis count|(?:total|records?|mentions?) (?:analy[sz]ed|processed)|(?:total|registros?|menciones?) (?:analizad[ao]s?|procesad[ao]s?)|(?:processed|analy[sz]ed) (?:records?|mentions?|total)|[\d.,]+\s+(?:cases? sampled|casos de muestra|muestras?|samples?|processed|analy[sz]ed|procesad[ao]s?|analizad[ao]s?)|(?:processed|analy[sz]ed|procesad[ao]s?|analizad[ao]s?)\s*[:=]?\s*\d+)\b/iu;
const currency=/\p{Sc}|\b(?:usd|mxn|eur|micro[_ -]?usd)\b|\d\s*(?:dollars?|cents?|centavos?|d[oó]lares?|euros?|pesos?|gbp|cad|brl|cop|ars|clp|pen)\b|\b(?:gbp|cad|brl|cop|ars|clp|pen)\s*\d/iu;
const money=String.raw`(?:pesos?|prices?|estimates?|estimated|estimaci[oó]n|estimad[oa]s?|cuestan?|costar[aá]?|gastos?|tarifas?|precios?|cost[oe]?s?|budgets?|presupuestos?|cotiza\w*|spend|spent|importe|monto|topes?|caps?|ceiling)`;
// Counts, percentages and promotions (2x1) are not monetary amounts.
const amount=new RegExp(String.raw`\b${money}\b[^\n.;!?]{0,16}?\d*[.,]\d+|\d*[.,]\d+[^\n;!?]{0,12}?\b${money}\b`,"iu");
function sharedRule(text:string){
  if(opaque.test(text))return "internal_detail";
  if(currency.test(text)||amount.test(text))return "amount";
}
const numericTokens=(text:string)=>text.match(/[\p{L}\p{N}]+(?:[.,:/×-][\p{L}\p{N}]+)*(?:\s*%)?|%/gu)?.filter(t=>/[\p{N}%]/u.test(t))??[];
// Sealed pages no longer have the private Facts packet. Recover only
// source slots, never arbitrary authored text, as evidence for a provider.
export function sealedTerms(pages:{text:string[];links?:{text:string}[]}[],recipe:unknown[]){
  return pages.flatMap((page,i)=>{
    const data=recipe[i]==="cover-study"?[page.text[0]]:recipe[i]==="brand-cards"?[page.text[0],page.text[3]]:
      recipe[i]==="subcover"?[page.text[1]]:[];
    return [...data.filter((s):s is string=>!!s),...(page.links??[]).map(q=>q.text)];
  });
}
export function proseRule(raw:string,facts?:Facts,authored=true,sealed:string[]=[]){
  const text=raw.normalize("NFKC");
  const common=sharedRule(text);
  if(common)return common;
  if(editorial.test(text)||operational.test(text))return "internal_detail";
  const names=facts?.chapters.map(c=>c.name)??[];
  const sources=facts?[facts.subject,...names,...facts.questions,...facts.chapters.flatMap(c=>c.quotes.map(q=>q.text))]:sealed;
  const providers=new Set(sources.flatMap(s=>s.match(provider)??[]));
  if(text.match(provider)?.some(name=>!providers.has(name)))return "internal_detail";
  if(!facts||!authored)return;
  const allowed=new Set(sources.flatMap(numericTokens));
  if(numericTokens(raw).some(t=>!allowed.has(t)))return "unsupported_number";
  const unquoted=text.replace(/"([^"]+)"|“([^”]+)”|«([^»]+)»/gu,(span,a,b,c)=>
    names.includes(a??b??c)?"":span);
  if(/["“”«»]/u.test(unquoted))return "unsupported_quote";
}
export const visibleProse=(s:string,facts?:Facts|string[])=>Array.isArray(facts)?!proseRule(s,undefined,false,facts):!proseRule(s,facts,false);
export const modelProse=(s:string,facts:Facts)=>!proseRule(s,facts);
export const TEAM_PROSE_MAX=6000;
export function teamProse(raw:string) {
  const text=raw.trim().normalize("NFKC");
  if(!text || text.length>TEAM_PROSE_MAX || sharedRule(text))return;
  return text;
}

// A recipient sees a conversational introduction plus separately verified
// results. Allow complete editorial sentences only. Filtering digits alone
// would miss spelled-out quantities, implied comparisons and invented quotes.
const intros=[
  "Encontré el apartado que responde a tu pregunta.",
  "Te muestro el hallazgo publicado.",
  "Aquí tienes el resultado con los filtros que elegiste.",
  "¿Quieres que revisemos otro apartado?",
  "I found the section that answers your question.",
  "Here is the published finding.",
  "Here is the result for your selected filters.",
  "Would you like to explore another section?",
];
export function readerProse(raw:string,language:string,surface:"study"|"questions",verified?:string){
  const text=raw.trim();
  // A complete line from the authorized page can stand alone. Do not
  // accept substrings, recombinations, added punctuation or extrapolation.
  if(surface==="study" && text.length>=20 && text.length<=360 &&
     verified?.split(" · ").includes(text) && teamProse(text)===text)return text;
  const choices=surface==="study"?[0,1,4,5]:[2,6];
  for(const index of choices){
    const opening=intros[index]!;
    if(text===opening || (surface==="study" && text===opening+" "+intros[index<4?3:7]))return text;
  }
  return intros[(language==="es-MX" || language==="es"?0:4)+(surface==="study"?1:2)]!;
}

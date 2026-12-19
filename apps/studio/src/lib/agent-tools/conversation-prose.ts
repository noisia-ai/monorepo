// Text is never parsed as a tool call. Reject opaque ids, provider diagnostics
// and Noisia's own billing vocabulary as a whole, including Unicode
// compatibility forms. Price, cost and budget are also ordinary listening
// topics, so those words only reject a reply when a decimal amount sits next
// to them; no model receives an amount, so this is a second guard.
const opaque=/^[{[]|```|\p{Sc}|[\u0000-\u0008\u000b-\u001f\u007f\u200b-\u200f\u202a-\u202e\ufeff]|(?:https?:\/\/)|\b(?:USD|MXN|EUR|dollars?|cents?|centavos?|d[oó]lares?|micro_usd|api[_ -]?key|prompt|tokens?|sk-[\w-]+|[0-9a-f-]{32,})\b/iu;
const money="(?:pesos?|price[sd]?|estimates?|estimated|estimaci[oó]n|estimad[oa]s?|cuesta[n]?|costar[aá]?|gastos?|tarifas?|precios?|cost[oes]?s?|budget|presupuesto|cotiza\\w*|spend|spent|importe|monto|tope)";
const amount=new RegExp(`\\b${money}\\b[^\\n.;!?]{0,16}?\\d*[.,]\\d+|\\d*[.,]\\d+[^\\n;!?]{0,12}?\\b${money}\\b`,"iu");
export const TEAM_PROSE_MAX=6000;
export function teamProse(raw:string) {
  const text=raw.trim().normalize("NFKC");
  // Length is not a safety rule: a full account of a turn is welcome. The cap only stops a runaway reply.
  if(!text || text.length>TEAM_PROSE_MAX || opaque.test(text) || amount.test(text))return;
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

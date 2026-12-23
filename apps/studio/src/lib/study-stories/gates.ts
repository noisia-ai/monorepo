import { networkData, sceneMedia } from "./media";
import { isDeepStrictEqual } from "node:util";
import tokens from "../../../../../packages/ui-tokens/tokens.json";
import { mobileChart } from "./mobile-chart";
import { charts, validateChart, type ChartSpec } from "../study-spec/chart";
import { validateResolvedChart } from "../study-page/gates-chart";
import { columnSchema, type Dataset } from "../study-spec/dataset";
import type { Gate, Finding, gatesByGroup } from "../study-spec/gates";
import { storiesSchema, type Scene, type StudyDocument } from "../study-spec/layers";
import { markers, parsePointer, printPointer, strayDigits, toPointer, type RefValue } from "../study-spec/ref";
import { resolvedStoriesSchema, type ResolvedChart, type ResolvedPage, type ResolvedScene, type ResolvedTable, type ResolvedValue } from "../study-spec/resolved";

type Id = typeof gatesByGroup.historias[number];
type Bindings = ReturnType<typeof bindings>;

function bindings(document: StudyDocument, resolved: ResolvedPage, id: string) {
  const tables = new Map<string, ResolvedTable[]>();
  const points = new Map<string, { value: ResolvedValue; footnote: string }[]>();
  const charts = new Map<string, ChartSpec>();
  // A figure written into a slide's text with a reference marker is on the page too:
  // the page and the story resolve the same pointer from the same refs.
  const written = new Set<string>();
  const scan = (text: unknown) => {
    if (typeof text !== "string") return;
    try {
      for (const m of markers(text)) written.add(samePointer(m.pointer));
    } catch {
      // A malformed marker is reported by the page gates, not here.
    }
  };
  let footnote = "";
  const quotes = resolved.slides.filter(s => s.id === id).flatMap(s => s.blocks.flatMap(b => Object.values(b.quotes).flat()));
  const add = (ref: string, table?: ResolvedTable) => {
    if (table) tables.set(ref, [...(tables.get(ref) ?? []), table]);
  };
  for (const slide of document.page.slides) {
    if (slide.id !== id) continue;
    const page = resolved.slides.find(s => s.id === slide.id);
    if (!page) continue;
    footnote = page.footnote;
    scan(slide.title);
    scan(slide.footnote?.extra);
    for (const block of slide.blocks) {
      const b = page.blocks.find(item => item.id === block.id);
      if (!b || b.component !== block.component) continue;
      if ("text" in block && block.text) for (const text of Object.values(block.text)) scan(text);
      if ("chart" in block && b.chart) {
        charts.set(slide.id + "/" + block.id, block.chart);
        if ("ref" in block.chart.data) add(block.chart.data.ref, b.chart.table);
      } else if ("data" in block) {
        for (const [key, ptr] of Object.entries(block.data)) {
          if (typeof ptr !== "string") continue;
          if (ptr.includes(".") && b.values[key]) points.set(ptr, [...(points.get(ptr) ?? []), { value: b.values[key]!, footnote: page.footnote }]);
          else add(ptr, b.tables[key]);
        }
      }
    }
  }
  return { tables, points, charts, quotes, written, footnote };
}
function samePointer(pointer: string) {
  try {
    return printPointer(parsePointer(pointer));
  } catch {
    return pointer;
  }
}

function values<T extends Scene | ResolvedScene>(scene: T) {
  if (scene.type === "split") return [scene.left.value, scene.right.value];
  if (scene.type === "answers") return scene.items.map(i => i.value);
  return "value" in scene && scene.value ? [scene.value] : [];
}
function same(a: ResolvedValue, b: ResolvedValue) { return a.value === b.value && a.text === b.text; }
function present({ tables, points, written, footnote }: Bindings, item: RefValue, value: ResolvedValue, note?: string) {
  const pointer = toPointer(item);
  if (points.get(pointer)?.some(v => same(v.value, value) && (!note || v.footnote.includes(note)))) return true;
  if (written.has(samePointer(pointer))) return !note || footnote.includes(note);
  const { ref, selector, column } = parsePointer(pointer);
  return tables.get(ref)?.some(table => {
    if (note && table.base !== note) return false;
    const rows = table.rows.filter(row => Object.entries(selector).every(([key, expected]) => {
      const cell = row[key];
      return cell && "k" in cell && cell.k === expected;
    }));
    const cell = rows[0]?.[column];
    return rows.length === 1 && cell && "value" in cell && same(value, cell);
  });
}

// The public projection is sufficient for display checks only. Composition
// needs the original column formats to enforce percentage and small-base rules.
function mobile(spec: ChartSpec, chart: ResolvedChart, document: StudyDocument, adapted: boolean, datasets?: Record<string, Dataset>) {
  if (!("ref" in spec.data) || validateResolvedChart(chart, "story") !== "ok") return false;
  const source = datasets?.[spec.data.ref];
  if (!source || !chart.table.columns.every(c => {
    const column = source.columns.find(item => item.name === c.name);
    return column && column.type === c.type && column.role === c.role && column.unit === c.unit && columnSchema.safeParse(column).success;
  })) return false;
  return validateChart(spec, source, { surface: adapted ? "page" : "story", literals: document.plan.literals }) === "ok";
}

function copyFields(s: Scene | ResolvedScene) {
  switch (s.type) {
    case "split": return [s.left.label, s.right.label, s.caption, s.left.suffix, s.right.suffix];
    case "answers": return s.items.flatMap(i => [i.label, i.suffix]);
    case "hook": case "takeaway": return [s.text];
    case "bet": return [s.text, s.precedent];
    case "stat": return [s.label, s.context, s.suffix];
    case "cover": return [s.title, s.subtitle];
    case "closing": return [s.answer, s.signature, s.contact];
    case "empty": return s.bubbles;
    case "tension": return [s.want, s.but];
    case "chart": return [s.focus];
    case "post": case "quote": return [s.meta];
    case "base": return s.networks;
  }
}
function prose(s: Scene | ResolvedScene) {
  return [...copyFields(s), "note" in s ? s.note : undefined];
}

function mobileProblem(chart:ResolvedChart,es:boolean) {
  const limits=charts[chart.type].mobile;
  const {rows,columns}=chart.table;
  const count=(field?:string)=>new Set(rows.flatMap(row=>{
    const value=field && row[field];
    return value && "k" in value ? [value.k] : [];
  })).size;
  const {time,series,panel,x,y}=chart.encoding;
  const tests:[number,number|undefined,string,string][]=[
    [rows.length,limits?.rows,"categorías","categories"],
    [columns.length,limits?.columns,"columnas","columns"],
    [count(time),limits?.points,"periodos","periods"],
    [count(series),limits?.series,"series","series"],
    [count(panel),limits?.panels,"paneles","panels"],
    [count(x),limits?.x,"columnas","columns"],
    [count(y),limits?.y,"filas","rows"],
  ];
  const over=tests.find(([n,max])=>max!==undefined && n>max);
  if (over) return es ? `${over[0]} ${over[2]}. Máximo en móvil, ${over[1]}. Reduce el desglose.` :
    `${over[0]} ${over[3]}. Mobile maximum is ${over[1]}. Reduce the breakdown.`;
  return es ? `Revisa ${chart.type} con ${rows.length} filas. Comprueba el formato y la base o usa barras.` :
    `Check ${chart.type} with ${rows.length} rows. Verify the format and base or use bars.`;
}

function fieldOf(obj:unknown, text:string):string|undefined {
  if (!obj || typeof obj!=="object") return;
  for (const [k,v] of Object.entries(obj)) {
    if (v===text) return k;
    const inner=fieldOf(v,text);
    if (inner) return k+"."+inner;
  }
}

// A draft note can differ typographically from the server-formatted base.
// Recognize only calendar expressions here. Other copy keeps the numeric gate.
function withoutDates(note:string) {
  return note.replace(/(?<![\p{L}\p{N}])(?:0?[1-9]|[12]\d|3[01]) de (?:enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)(?: de \d{4})?(?![\p{L}\p{N}])/giu," ")
    .replace(/\b(?:January|February|March|April|May|June|July|August|September|October|November|December) (?:0?[1-9]|[12]\d|3[01])(?:,? \d{4})?\b/giu," ");
}
function extraNumber(text: string, literals: string[]) {
  try { return text.includes("{{ref:") || strayDigits(text, literals).length > 0; }
  catch { return true; }
}

const callToAction = /\b(?:swipe|tap here|click here|learn more|view (?:the )?(?:full )?study|desliza|toca aqu[ií]|haz clic|ver (?:el |en el )?estudio|ver m[aá]s|volver al inicio)\b|https?:\/\//iu;

function limitation(document: StudyDocument, texts: string[]) {
  const normalize = (s: string) => s.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu," ").trim();
  const limits = [document.findings.three.cannot, ...document.plan.empty.flatMap(e=>[e.question,e.reason])].map(normalize);
  return texts.some(text=>{
    const value=normalize(text);
    return limits.some(limit => limit && (value === limit || (" " + value + " ").includes(" " + limit + " ")));
  });
}

type Input = Parameters<Gate>[0] & { datasets?: Record<string, Dataset> };
export const storyGates = ({ document, resolved, stories, datasets }: Input): Finding[] => {
  if (!stories && !document.stories) return [];
  const findings: Finding[] = [];
  const es = document.edition.language === "es-MX";
  const kind = (k:string) => ({
    apertura: es?"apertura":"opening",capitulo:es?"capítulo":"chapter",
    climax:es?"clímax":"climax",cierre:es?"cierre":"closing",
  })[k] ?? k;
  function fail(id: Id, arreglo: string, slide = "", block?: string, detail = id as string) {
    findings.push({ id, grupo: "historias", severidad: "bloquea", lamina: slide, bloque: block, detalle: detail, arreglo });
  }
  const raw = storiesSchema.safeParse(document.stories);
  const result = resolvedStoriesSchema.safeParse(stories);
  if (!result.success || !raw.success || !resolved) {
    const issues = [...(result.error?.issues ?? []), ...(raw.error?.issues ?? [])];
    for (const issue of issues) {
      const [, i, , j] = issue.path;
      const scene = stories?.stories?.[Number(i)]?.scenes?.[Number(j)];
      if (issue.path.includes("note")) fail("nota_con_base", "Add the source base.", scene?.from_slide);
      fail("limites_escena", "Check the scene contract.", scene?.from_slide, undefined, issue.path.join("."));
    }
    if (!resolved) fail("from_slide_existe", "Resolve the study page first.");
    return findings;
  }
  const items = result.data.stories;
  const bySlide = new Map<string, Bindings>();
  const scenes = items.flatMap(item => item.scenes);
  const ms = scenes.reduce((n, s) => n + parseInt(tokens.scene[s.type]), 0);
  if (items.length < 6 || items.length > 8 || items.some(s => s.scenes.length < 3 || s.scenes.length > 5)
    || ms < 90000 || ms > 150000) fail("conteo", "Use 6–8 stories of 3–5 scenes totaling 90–150 seconds.", "", undefined, String(ms) + " ms");
  if (items.length !== raw.data.stories.length || new Set(items.map(item => item.id)).size !== items.length)
    fail("limites_escena", "Resolve every story once.");
  if (scenes.filter(s => s.type === "base").length !== 1 || items[0]?.scenes[2]?.type !== "base")
    fail("base_una_vez", "Show the complete base once, after the opening hook.");
  for (const [i, item] of items.entries()) {
    const expected = i === 0 ? "apertura" : i === items.length - 1 ? "cierre" : i === items.length - 2 ? "climax" : "capitulo";
    const types = item.scenes.map(s => s.type);
    const slide = item.scenes[0]!.from_slide;
    const where = (j:number) => es ? `Historia ${i+1}, escena ${j+1}. ` : `Story ${i+1}, scene ${j+1}. `;
    if (item.kind !== expected ||
      (expected === "apertura" && !/^cover,hook,base(,answers)?(,quote)?$/.test(types.join(","))) ||
      (expected === "climax" && !types.includes("empty")) ||
      (expected === "cierre" && types.slice(-2).join(",") !== "bet,closing") ||
      types.some(type => ((type === "cover" || type === "answers") && i !== 0) ||
        (type === "empty" && expected !== "climax") || (["bet","closing"].includes(type) && expected !== "cierre")))
    {
      const pattern = expected==="apertura" ? ["cover","hook","base","answers"] :
        expected==="cierre" ? [...types.slice(0,-2),"bet","closing"] : [];
      const wrong = types.findIndex((t,j) => (pattern[j] && pattern[j]!==t) ||
        (["cover","answers"].includes(t) && i!==0) || (["bet","closing"].includes(t) && expected!=="cierre") ||
        (t==="empty" && expected!=="climax"));
      const j = Math.max(0,wrong);
      const order=expected==="apertura"?"cover → hook → base (→ answers) (→ quote)":expected==="cierre"?"bet → closing":
        expected==="climax"?"empty":"hook → stat/chart → quote → takeaway";
      const message=where(j)+(es ? `Se esperaba ${kind(expected)} con ${order}. Llegó ${kind(item.kind)} con ` :
        `Expected ${kind(expected)} with ${order}. Received ${kind(item.kind)} with `)+types.join(" → ")+".";
      fail("orden",message,item.scenes[j]!.from_slide,item.id+"/"+(j+1),message);
    }
    if (expected === "capitulo" && (!types.some(t => t === "hook" || t === "tension")
      || !types.some(t => t === "stat" || t === "split" || t === "chart")
      || !types.some(t => t === "post" || t === "quote") || types.filter(t=>t==="takeaway").length!==1))
    {
      const missing=[
        !types.some(t=>t==="hook"||t==="tension") && "hook/tension",
        !types.some(t=>["stat","split","chart"].includes(t)) && "stat/split/chart",
        !types.some(t=>t==="post"||t==="quote") && (es?"voz (post/quote)":"voice (post/quote)"),
        types.filter(t=>t==="takeaway").length!==1 && `takeaway × 1 (${types.filter(t=>t==="takeaway").length})`,
      ].filter(Boolean);
      const message=where(0)+(es?"Completa el capítulo con ":"Complete the chapter with ")+missing.join(", ")+".";
      fail("capitulo_completo",message,slide,item.id,message);
    }
    const source = raw.data.stories[i];
    const visual = item.scenes.some(scene=>{
      if (scene.type==="chart") return !["table","kpi"].includes(scene.spec.type);
      const media=sceneMedia(resolved,scene);
      return media.cover || media.capture || media.networks?.length;
    });
    if (item.scenes.some(s=>s.type==="base" && networkData(resolved,s) === null))
      fail("historia_visual","En base usa los nombres del desglose por red publicado, con el mismo periodo y mercado del total.",slide,item.id);
    else if (!visual && expected !== "apertura") fail("historia_visual","Usa una foto de la lámina o una gráfica de la página. Un fondo de tema o una cifra sola no bastan.",slide,item.id);
    if (expected==="climax") {
      const plan=document.story_list?.items.find(s=>s.id===item.id);
      const claim=document.findings.claims.find(c=>c.id===plan?.claim);
      const invalid=source?.scenes.some(scene=>{
        const page=resolved.slides.find(p=>p.id===scene.from_slide);
        const rawSlide=document.page.slides.find(p=>p.id===scene.from_slide);
        if (!page || !rawSlide || [...page.blocks,...rawSlide.blocks].some(b=>b.component==="method") ||
          limitation(document,[page.title,rawSlide.title,...copyFields(scene).filter((s):s is string=>!!s),
            ...page.blocks.flatMap(b=>Object.values(b.text))])) return true;
        return scene.type==="empty" && !claim?.refs.some(ref=>samePointer(ref)===samePointer(toPointer(scene.value)));
      });
      if (!document.story_list)
        fail("falta_lista_historias", "Guarda story_list antes de vincular el clímax a un hallazgo.", slide, item.id);
      else if (!claim || claim.kind==="contexto" || invalid || types.filter(t=>t==="empty").length!==1 || limitation(document,[item.title,claim?.text ?? "",plan?.question ?? ""]))
        fail("climax_hallazgo","Elige un hallazgo de la lista y en empty usa una de sus cifras publicada en la página. Excluye el método y las limitaciones.",slide,item.id);
    }
    if (expected==="cierre") {
      const bets=source?.scenes.filter(s=>s.type==="bet") ?? [];
      const recommendations=document.page.slides.flatMap(slide=>slide.blocks.flatMap(b=>{
        if (b.component!=="recommendations" || !("data" in b)) return [];
        const keys=new Set(Object.keys({...b.text,...b.data}).flatMap(k=>k.match(/_(\d+)$/)?.[1] ?? []));
        if (!keys.size) keys.add("1");
        return [...keys].sort((a,b)=>Number(a)-Number(b)).map(k=>({slide:slide.id,ref:b.data["figure_"+k]}));
      }));
      if (bets.some(b=>!!b.precedent===!!b.open_field) || new Set(bets.map(b=>b.text)).size!==bets.length || (recommendations.length &&
          (bets.length!==recommendations.length || recommendations.some(({slide,ref},n)=>{
            const bet=bets[n];
            return !bet || bet.from_slide!==slide || typeof ref==="string" && ref!==toPointer(bet.value);
          }))))
        fail("apuesta_completa","Usa una bet por recomendación, en orden, con su cifra y precedent u open_field=true.",slide,item.id);
    }
    if (source?.id !== item.id || source.kind !== item.kind || source.scenes.length !== item.scenes.length)
      fail("limites_escena", "Match the composed story.", slide);
    for (const [j, s] of item.scenes.entries()) {
      const issue = (id: Id, fix: string) => fail(id, where(j)+fix, s.from_slide, item.id + "/" + (j + 1), where(j)+fix);
      const original = source?.scenes[j];
      const sources = bySlide.get(s.from_slide) ?? bindings(document, resolved, s.from_slide);
      bySlide.set(s.from_slide, sources);
      if (!resolved.slides.some(p => p.id === s.from_slide) || !document.page.slides.some(p => p.id === s.from_slide))
        issue("from_slide_existe", "Choose a slide on the study page.");
      if (!original || original.type !== s.type || original.from_slide !== s.from_slide) {
        issue("limites_escena", "Match the source scene and slide.");
        continue;
      }
      if ([...prose(s), ...prose(original)].some(text => text && callToAction.test(text))) issue("sin_cta_en_lienzo", "Move navigation outside the canvas.");
      const refs = values(original) as RefValue[];
      const shown = values(s) as ResolvedValue[];
      // A split is one comparison, answers are one list. Never add another metric in prose.
      // Dates in an exact published base or quote are evidence, not added claims.
      const page = resolved.slides.find(p => p.id === s.from_slide);
      const published = new Set([page?.footnote, ...[...sources.tables.values()].flat().map(t => t.base)]);
      const unbound = (item: Scene | ResolvedScene) => {
        const note = "note" in item && item.note && !published.has(item.note) ? item.note : undefined;
        const copy = copyFields(item);
        if ((item.type === "post" || item.type === "quote") && sources.quotes.some(q => q.date === item.meta)) return [];
        return [...copy, note];
      };
      const extra = [original,s].flatMap(item=>unbound(item).filter(text=>text &&
        extraNumber("note" in item && text===item.note ? withoutDates(text) : text,document.plan.literals)))[0];
      if (extra || (s.type !== "split" && s.type !== "answers" && shown.length > 1)) {
        const field = extra ? fieldOf(original,extra) ?? fieldOf(s,extra) ?? "text" : "value";
        const resolvedText = field.split(".").reduce<unknown>((v,k)=>v && typeof v==="object" ? (v as Record<string,unknown>)[k] : undefined,s);
        const n=String(resolvedText ?? extra ?? "").match(/[+-]?\d+(?:[.,]\d+)*%?/)?.[0] ?? "ref";
        issue("una_cifra_por_pantalla", field==="note" ? (es ? "Deja en el pie sólo la base y las fechas de la lámina. Coloca la cantidad en el campo de valor." : "Keep only the slide base and dates in the footnote. Put the number in the value field.") : es ? `Quita la cifra ${n} de ${field}. Usa sólo los campos de valor y la base exacta de la lámina.` :
          `Remove the number ${n} from ${field}. Use only the value slots and the exact slide base.`);
      }
      for (const text of unbound(original)) {
        if (!text || !text.includes("{{ref:")) continue;
        try {
          for (const m of markers(text)) {
            const p=parsePointer(m.pointer);
            if (!sources.written.has(samePointer(m.pointer)) && !sources.points.has(samePointer(m.pointer)) &&
              !sources.tables.get(p.ref)?.some(t=>t.rows.some(row=>{
                const n=row[p.column];
                return n && "value" in n && n.value!=null && Object.entries(p.selector).every(([k,v])=>{
                  const cell=row[k]; return cell && "k" in cell && cell.k===v;
                });
              })))
              issue("cifra_en_pagina",es?"Vincula la cifra del texto a su lámina.":"Link the figure in the text to its slide.");
          }
        } catch { issue("cifra_en_pagina",es?"Revisa la referencia del texto.":"Check the text reference."); }
      }
      if (refs.length !== shown.length || refs.some((v, k) => !present(sources, v, shown[k]!)))
        issue("cifra_en_pagina", s.type === "base"
          ? "The base scene shows the collected-conversation total. Write that total with its {{ref:…}} marker in the text of the source slide (pagina.guardar), or choose a slide that already shows it."
          : "Show the same pointer on the source slide: in a data slot, a chart, or written in its text with the {{ref:…}} marker. Then use that pointer here.");
      else if ("note" in s && s.note && refs.some((v, k) => !present(sources, v, shown[k]!, s.note)))
        issue("nota_con_base", "Use the base of the page value.");
      if (s.type === "quote" || s.type === "post") {
        const meta = "meta" in original ? original.meta : undefined;
        if (!sources.quotes.some(q => q.text.trim() === s.text.trim() && q.network === s.platform &&
          (!meta || meta === q.date) && (!s.meta || s.meta === q.date) &&
          (!s.translation || q.translation === s.translation) && (s.type !== "post" || !s.url || s.url === q.url)))
          issue("cita_en_pagina", "Use a published quotation and source from the page.");
      }
      if (s.type === "chart" && original.type === "chart") {
        const spec = "block" in original.spec ? sources.charts.get(original.spec.block) : original.spec;
        const ref = spec && "ref" in spec.data ? spec.data.ref : undefined;
        // Recompute the only permitted reduction from the visible slide, never
        // trust submitted totals or labels, including on a degraded save.
        const adapted=!!spec && !!ref && sources.tables.get(ref)?.some(table=>{
          const full={...s.spec,type:spec.type,encoding:spec.encoding,table};
          const expected=mobileChart(full,document.edition.language);
          return expected!==full && isDeepStrictEqual(expected,s.spec);
        })===true;
        if (!ref || !datasets?.[ref] || (!adapted && !sources.tables.get(ref)?.some(table =>
          isDeepStrictEqual(table.rows, s.spec.table.rows) && isDeepStrictEqual(table.columns, s.spec.table.columns) && table.base === s.spec.table.base)))
          issue("cifra_en_pagina", es?"Usa una gráfica vinculada a los datos de la lámina.":"Use a chart backed by a page reference.");
        if (!spec || (!adapted && (spec.type !== s.spec.type || !isDeepStrictEqual(spec.encoding, s.spec.encoding))) ||
            !mobile(spec, s.spec, document, adapted, datasets)) {
          issue("limites_moviles", !ref || !datasets?.[ref] ? (es?"Falta la tabla original.":"Missing source dataset.") :
            mobileProblem(s.spec,es));
        }
        if (s.note !== s.spec.table.base) issue("nota_con_base", "Use the chart base.");
      }
    }
  }
  return findings;
};

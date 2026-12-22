import type { StudyDocument } from "../study-spec/layers";
import type { Slide, Block } from "../study-spec/page";
import type { ResolvedPage } from "../study-spec/resolved";
import type { Finding } from "../study-spec/gates";
import { markers, parsePointer, resolvePointer } from "../study-spec/ref";
import { datasetFor } from "../study-data/gates-numbers";
import { quoteForRole } from "../study-data/project";
import { components } from "../study-spec/components";
import { editorialWords } from "../study-style/rules";
import type { Sources } from "./gates";

const fixes = {
  R2: [
    "Quita el rótulo sobre el título del cuerpo. Conserva el número sólo en la subportada.",
    "Remove the eyebrow above the body title. Keep the number on the divider.",
  ],
  R4: [
    "Añade chart con ref, conversation_total con total o un tablero con cifras por puntero.",
    "Add a chart with a ref, conversation_total with total or a dashboard with bound figures.",
  ],
  R5: [
    "Sustituye la proporción verbal por una cifra {{ref:…}} en la misma frase. Para cada base pequeña cita su tamaño con una referencia de esa tabla e indica que la lectura es direccional.",
    "Add a referenced figure in the same sentence. Label each small base as directional and reference its size from the same table.",
  ],
  R6: [
    "Vincula cada capítulo a una pregunta distinta del brief. Usa de tres a cinco capítulos, o uno por pregunta si hay menos de tres. Añade dos láminas de contenido por capítulo. Integra las fuentes dentro de la pregunta.",
    "Use three to five chapters, or one per question for shorter briefs. Give each a distinct question and two content slides. Treat channels as sources.",
  ],
  R7: [
    "Abre cada capítulo con su número y pregunta. Añade dos cifras distintas en subtitle con {{ref:…}}, la foto del capítulo y la misma miniatura en el índice.",
    "Open each chapter with its number, question and two referenced figures. Use its photo on the divider and index.",
  ],
  R8: [
    "Añade la foto de portada con desvanecido y luminancia comprobada. Tras un fallo usa el fondo de tema.",
    "Use a baked cover photo with verified luminance. Use the theme background after a failed shot.",
  ],
  R10: [
    "Pide estudio.motivo_por_marca con los nombres de los competidores en marcas. Anota cada ausencia y su causa en plan.empty.",
    "Request the motive by brand matrix for each competitor or document the named gap and cause in the plan.",
  ],
  R11: [
    "Mueve free a side como nota de dos líneas sin encabezados. Usa un componente de datos como pieza principal.",
    "Keep free in side as a two-line note without headings. Use a data component as the main block.",
  ],
  R12: [
    "Describe el hallazgo directamente. Explica las limitaciones una sola vez en método.",
    "State the finding directly. Explain limitations once in the method.",
  ],
  R13: [
    "Retira las tres frases internas. Usa la respuesta en el cierre y el alcance en método.",
    "Remove the three internal statements. Put the answer in the closing and scope in the method.",
  ],
  R15: [
    "Vincula la cifra o gráfica a su tabla para mostrar la base en palabras en el pie. Quita la línea de marca.",
    "Bind a figure or chart to the data to show a descriptive base. Remove the brand footer.",
  ],
  R16: [
    "Elige citas verificadas del mercado y la fuente correctos. Usa una tarjeta de post o captura, decodifica entidades y evita pies duplicados.",
    "Use verified quotes matching the market and source. Show post cards or captures, decode entities and remove duplicate credits.",
  ],
  R17: [
    "Separa recomendaciones del cierre. En cada fila incluye acción y cómo en frases completas, cifra vinculada, página, precedente investigado o búsqueda documentada e ilustración.",
    "Give recommendations a separate slide. Include an action, implementation, figure, page, documented precedent or search, and illustration per row.",
  ],
  R18: [
    "Cierra con la firma exacta del tema, el contacto y el logo configurado.",
    "Close with the exact theme signature, contact and configured logo.",
  ],
  R19: [
    "Quita la lámina de siguiente fase. Deja los límites en método y el alcance futuro en el cierre.",
    "Remove the next-phase slide. Put limits in the method and future scope in the closing.",
  ],
  R21: [
    "En una muestra usa al menos cinco láminas por capítulo exigido por R6 (mínimo de 5, 10 o 15). Máximo de 22 láminas y cinco subportadas. Combina los bloques de texto con evidencia.",
    "For a sample, use at least five slides per chapter required by R6 (minimum 5, 10 or 15). Use at most 22 slides and five dividers. Pair plain text with evidence.",
  ],
  R23: [
    "Cambia las etiquetas de dirección por el par de verbos de la edición.",
    "Use the edition's direction verbs for all direction labels.",
  ],
};
type RuleId = keyof typeof fixes;
export function designLabel(id: string, es: boolean) {
  const key = id.slice(6) as RuleId;
  if (id.startsWith("regla:") && Object.hasOwn(fixes, key)) return fixes[key][es ? 0 : 1];
}
function issue(id: RuleId, lamina: string, bloque?: string): Finding {
  return {
    id: ("regla:" + id) as Finding["id"],
    grupo: "reglas",
    lamina,
    ...(bloque ? { bloque } : {}),
    severidad: "bloquea",
    detalle: fixes[id][0]!,
    arreglo: fixes[id][0]!,
  };
}
const norm = (v: string) => v.normalize("NFKC").toLowerCase().trim().replace(/\s+/gu, " ");
const has = (s: Slide, name: Block["component"]) => s.blocks.some((b) => b.component === name);
const structural = (s: Slide) =>
  has(s, "cover") || has(s, "contents") || has(s, "chapter_divider") || has(s, "method") || has(s, "closing");
function bindings(b: Block) {
  return "data" in b
    ? Object.values(b.data).filter((v): v is string => typeof v === "string" && v.startsWith("q_"))
    : [];
}
export function quantitative(s: Slide) {
  return s.blocks.some((b) =>
    "chart" in b
      ? "ref" in b.chart.data
      : (components[b.component].preset ||
          b.component === "chapter_dashboard" ||
          b.component === "conversation_total" ||
          b.component === "answers" ||
          b.component === "layers_frame" ||
          b.component === "three_readings" ||
          b.component === "recommendations") &&
        bindings(b).some(
          (v) => v.includes(".") || !!components[b.component].preset || b.component === "chapter_dashboard",
        ),
  );
}
export function designMetrics(slides: Slide[]) {
  const content = slides.filter((s) => !structural(s));
  return {
    content: content.length,
    quantitative: content.filter(quantitative).length,
    memos: slides.filter((s) => s.blocks.length === 1 && has(s, "free")).length,
  };
}
type Plan = StudyDocument["plan"];
function aliases(value: string) {
  return norm(value)
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .split(/[()]/u)
    .map((name) => name.trim())
    .filter((name) => name && !/^(?:ningun[oa]|none|n\s*\/\s*a|no aplica)\.?$/u.test(name));
}

export function briefCompetitors(...fields: (string | string[] | undefined)[]) {
  return [
    ...new Set(
      fields
        .flat()
        .flatMap((v) => v?.split(/[,;\n|]+/u) ?? [])
        .map((name) => name.trim())
        .filter((name) => aliases(name).length),
    ),
  ];
}

function minimumChapters(plan: Plan, brief: Set<string>) {
  return Math.min(3, brief.size || plan.questions.length || 3);
}

export function planDesign(plan: Plan, src: Sources, slides?: Slide[]) {
  const out: Finding[] = [];
  const linked = new Set<string>();
  const { chapters, questions } = plan;
  const brief = new Set(src.questions?.map(norm).filter(Boolean));
  const minimum = minimumChapters(plan, brief);
  if (chapters.length < minimum || chapters.length > 5 || new Set(questions.map((q) => q.id)).size !== questions.length)
    out.push(issue("R6", "chapters"));
  for (const c of chapters) {
    const q = questions.find((q) => q.id === c.question || norm(q.text) === norm(c.question));
    const invalid =
      !q ||
      (brief.size > 0 && !brief.has(norm(q.text))) ||
      linked.has(norm(q.text)) ||
      /^(reseñas|reviews|redes|social media|canales|channels|tiktok|facebook|instagram|x|web|fuentes|sources)$/u.test(
        norm(q.text),
      );
    if (invalid || (slides && slides.filter((s) => s.chapter === c.id && !structural(s)).length < 2))
      out.push(issue("R6", c.id));
    if (q) linked.add(norm(q.text));
  }
  const requests = chapters
    .flatMap((c) =>
      c.proof
        .filter((p) => p.tool === "estudio.motivo_por_marca" && p.params.estudio === "actual")
        .flatMap((p) => (Array.isArray(p.params.marcas) ? p.params.marcas.map(String) : [])),
    )
    .flatMap(aliases);
  for (const [i, name] of briefCompetitors(src.competitors).entries()) {
    const names = aliases(name);
    if (names.some((alias) => requests.includes(alias))) continue;
    const gap = plan.empty.some(
      (e) =>
        aliases(e.question).some((alias) => names.includes(alias)) &&
        e.reason.trim().length >= 8 &&
        !/^(?:no disponible|sin datos|not available|unavailable|no data)[.!]?$/iu.test(e.reason.trim()),
    );
    if (!gap) out.push(issue("R10", "competitors." + i));
  }
  return out;
}
function copy(s: Slide) {
  return [
    s.title,
    s.footnote?.extra ?? "",
    ...s.blocks.flatMap((b) =>
      "html" in b
        ? [b.html.replace(/<[^>]*>/gu, " ")]
        : "chart" in b
          ? [b.chart.title.text]
          : Object.values(b.text ?? {}),
    ),
  ];
}
// A presentation format or a different ordering of selectors does not change the cell.
function measure(raw: string, refs: Sources["refs"]) {
  try {
    const pointer = markers(raw)[0]?.pointer;
    if (!pointer) return;
    const { ref, column, selector } = parsePointer(pointer);
    if (typeof resolvePointer(pointer, datasetFor(ref, refs)) !== "number") return;
    return { ref, column, key: JSON.stringify([ref, column, Object.entries(selector).sort()]) };
  } catch {
    // The number gates report invalid pointers. They cannot serve as evidence here.
    return;
  }
}
function recommendations(s: Slide, slides: Slide[], page?: ResolvedPage) {
  const b = s.blocks.find((b) => b.component === "recommendations");
  if (!b || !("data" in b) || s.blocks.length !== 1) return false;
  const ids = new Set([...Object.keys(b.text ?? {}), ...Object.keys(b.data)].map((k) => k.split("_").at(-1)!));
  return (
    ids.size > 0 &&
    [...ids].every((i) => {
      const action = b.text?.["label_" + i] ?? "",
        how = b.text?.["body_" + i] ?? "";
      const pages = [...how.matchAll(/\b(?:p\.|pág\.|page)\s*(\d+)\b/giu)];
      const valid = pages.length && pages.every((m) => slides[Number(m[1]) - 1] && slides[Number(m[1]) - 1] !== s);
      const open = /territorio abierto|terreno libre|open territory/iu.test(how);
      const proof = open
        ? /(?:buscamos|búsqueda|searched|search)\s+.{12,}/iu.test(how)
        : /(?:precedente|precedent|caso|case)\s+.{10,}/iu.test(how);
      const figure = b.data["figure_" + i];
      const row = page?.slides.find((r) => r.id === s.id)?.blocks.find((block) => block.id === b.id);
      return (
        valid &&
        proof &&
        action.trim().split(/\s+/u).length >= 3 &&
        /[.!]$/u.test(action) &&
        how.split(/[.!]/u)[0]!.trim().split(/\s+/u).length >= 4 &&
        typeof figure === "string" &&
        figure.includes(".") &&
        !!row?.assets["image_" + i] &&
        row.values["figure_" + i]?.value != null
      );
    })
  );
}
// Preserve explicit chapter keys even if another card is missing. Older
// plans assigned free-form keys to the remaining chapters in document order.
export function dividerCards(plan: Plan) {
  const cards = plan.image_style.scenes.filter((s) => typeof s !== "string").filter((s) => s.shape === "divider");
  const other = cards.filter((card) => !plan.chapters.some((c) => c.id === card.key));
  return plan.chapters.map((chapter) => cards.find((c) => c.key === chapter.id) ?? other.shift());
}

export function photoForSlide(plan: Plan, slide: Slide, src: Sources) {
  const divider = has(slide, "chapter_divider");
  if (!divider && !has(slide, "cover")) return;
  const scene = divider
    ? dividerCards(plan)[plan.chapters.findIndex((c) => c.id === slide.chapter)]
    : plan.image_style.scenes.filter((s) => typeof s !== "string").find((s) => s.shape === "cover");
  const fact = scene && src.photos?.[scene.key];
  const fallback =
    !fact?.asset &&
    (fact?.failed ||
      (divider && !scene) ||
      src.photosUnavailable ||
      src.theme.image.no_photos ||
      !src.theme.image.count);
  return { asset: fact?.asset, fallback };
}
export function pageDesign(doc: StudyDocument, src: Sources, page?: ResolvedPage) {
  const { slides } = doc.page,
    { chapters, questions } = doc.plan;
  const out = planDesign(doc.plan, src, slides);
  const amounts = editorialWords(src.rules, "proporciones").map(norm);
  const meta = editorialWords(src.rules, "metadiscurso").map(norm);
  const covers = slides.filter((s) => has(s, "chapter_divider"));
  const index = slides.find((s) => has(s, "contents"));
  const thumbnails = index?.blocks.find((b) => b.component === "contents");
  const cover = slides[0];
  const art = (s: Slide, shape: "divider" | "cover") => {
    const fact = photoForSlide(doc.plan, s, src);
    if (!s.image && s.background === "tema" && fact?.fallback) {
      out.push({
        ...issue(shape === "cover" ? "R8" : "R7", s.id),
        severidad: "aviso",
        detalle: "Se usó fondo de tema porque no hay foto aprobada.",
      });
      return true;
    }
    return !!s.image && fact?.asset === s.image && !!page?.slides.find((p) => p.id === s.id)?.image;
  };
  if (!cover || !has(cover, "cover") || !art(cover, "cover")) out.push(issue("R8", cover?.id ?? "pagina"));
  if (!index || covers.length !== chapters.length || covers.length > questions.length)
    out.push(issue("R7", index?.id ?? "pagina"));
  chapters.forEach((chapter, i) => {
    const slide = covers[i],
      q = questions.find((q) => q.id === chapter.question || norm(q.text) === norm(chapter.question));
    const block = slide?.blocks.find((b) => b.component === "chapter_divider");
    const caption = block && "data" in block ? (block.text?.subtitle ?? "") : "";
    const figures = new Set(
      (caption.match(/\{\{ref:[^}]+\}\}/gu) ?? []).map((raw) => measure(raw, src.refs)?.key).filter(Boolean),
    );
    const title = norm((slide?.title ?? "") + " " + caption);
    if (
      !slide ||
      slide.chapter !== chapter.id ||
      !q ||
      !title.includes(norm(q.text)) ||
      !new RegExp("\\b0?" + (i + 1) + "\\b").test(slide.title) ||
      figures.size < 2 ||
      !art(slide, "divider") ||
      !thumbnails ||
      !("data" in thumbnails) ||
      thumbnails.data["image_" + (i + 1)] !== slide.image
    )
      out.push(issue("R7", slide?.id ?? chapter.id));
  });
  const minimumSlides = 5 * minimumChapters(doc.plan, new Set(src.questions?.map(norm).filter(Boolean)));
  if (src.sample !== false && (slides.length < minimumSlides || slides.length > 22 || covers.length > 5))
    out.push(issue("R21", "pagina"));
  const last = slides.at(-1),
    closing = last?.blocks.find((b) => b.component === "closing");
  if (
    !closing ||
    !("data" in closing) ||
    closing.text?.signature !== src.theme.firma ||
    !/@|https?:\/\/|www\./iu.test([src.theme.firma, closing.text?.answer].join(" ")) ||
    !page?.theme.logo ||
    page.theme.logo === "ninguno"
  )
    out.push(issue("R18", last?.id ?? "pagina"));
  if (!slides.some((s) => has(s, "recommendations"))) out.push(issue("R17", "pagina"));
  const verbs = doc.edition.verbs;
  const expected = doc.edition.language === "es-MX" ? ["motiva", "desmotiva"] : ["motivates", "discourages"];
  if (norm(verbs.up) !== expected[0] || norm(verbs.down) !== expected[1]) out.push(issue("R23", "edition"));
  for (const s of slides) {
    const fail = (id: RuleId, block?: Block) => out.push(issue(id, s.id, block?.id));
    const strings = copy(s);
    const content = !structural(s);
    const data =
      s.title_kind === "datos" ||
      !!s.claims?.length ||
      strings.some((t) => t.includes("{{ref:")) ||
      s.blocks.some((b) => bindings(b).length || "chart" in b);
    if (!has(s, "cover") && !has(s, "chapter_divider") && strings.some((t) => /^\p{Lu}[\p{Lu} ]{2,}\s*\n/u.test(t)))
      fail("R2");
    if ((s.title_kind === "datos" || s.claims?.length || (content && data)) && !quantitative(s)) fail("R4");
    const foot = page?.slides.find((r) => r.id === s.id)?.footnote;
    const refs = [
      ...new Set(
        [
          ...strings,
          ...s.blocks.flatMap((b) => ("chart" in b && "ref" in b.chart.data ? [b.chart.data.ref] : bindings(b))),
        ].flatMap((t) => t.match(/q_[0-9a-f]{12}/gu) ?? []),
      ),
    ];
    const sizes = new Set<string>();
    const prose = strings.map((t) =>
      t.replace(/\{\{ref:[^}]+\}\}/gu, (raw) => {
        const value = measure(raw, src.refs);
        if (!value) return " ";
        if (/^(?:mentions|count|n|base)$/u.test(value.column)) sizes.add(value.ref);
        return "\u0000";
      }),
    );
    const directional = prose.some((t) => /\b(?:direccional|directional)\b/iu.test(t));
    if (
      refs.some((ref) => {
        const table = src.refs[ref];
        return (
          typeof table === "object" &&
          "rows" in table &&
          table.flags?.includes("base_chica") &&
          (!directional || !sizes.has(ref))
        );
      })
    )
      fail("R5");
    if (/^(?:(?:qué|que|what) )?(?:frena|empuja|frenan|empujan|pushes|holds back)\b/iu.test(s.title)) fail("R23");
    if (
      data &&
      (!refs.length ||
        !foot ||
        !/\p{L}/u.test(foot) ||
        norm(s.footnote?.extra ?? "") === "noisia" ||
        norm(foot) === norm(src.theme.firma))
    )
      fail("R15");
    if (!has(s, "method") && strings.some((t) => meta.some((word) => norm(t).includes(word)))) fail("R12");
    if (
      prose.some((t) =>
        t
          .split(/[.!?;\n]/u)
          .some((sentence) => !sentence.includes("\u0000") && amounts.some((word) => norm(sentence).includes(word))),
      )
    )
      fail("R5");
    if (has(s, "next_phase") || /^(?:siguiente fase|próxima fase|next phase|lo que falta)\b/iu.test(s.title))
      fail("R19");
    if (has(s, "recommendations") && !recommendations(s, slides, page)) fail("R17");
    const single = s.blocks[0];
    if (
      content &&
      s.blocks.length === 1 &&
      single &&
      !quantitative(s) &&
      !bindings(single).length &&
      !("data" in single && Object.values(single.data).some(Array.isArray))
    )
      fail("R21");
    const seen = new Set<string>();
    for (const b of s.blocks) {
      if ("html" in b) {
        if (
          b.area !== "side" ||
          !s.blocks.some((x) => x.area === "main" && x.component !== "free") ||
          /<(?:strong|b|ul|ol|h\d)\b/iu.test(b.html) ||
          b.html.replace(/<[^>]+>/gu, "").length > 100 ||
          b.html.split(/<br\s*\/?>|<\/p>\s*<p>|\n/iu).length > 2
        )
          fail("R11", b);
        continue;
      }
      if (!("data" in b)) continue;
      const plain = Object.values(b.text ?? {}).map(norm);
      if (
        b.component === "three_readings" &&
        plain.some(
          (t) =>
            Object.values(doc.findings.three).map(norm).includes(t) ||
            /ya (?:se sabía|parecía obvio)|se repetirá|aún no se puede decir|already (?:knew|obvious)/u.test(t),
        )
      )
        fail("R13", b);
      if (
        Object.entries(b.text ?? {}).some(
          ([key, t]) =>
            /^(?:label|direction|up|down)/u.test(key) &&
            /^(?:frena|empuja|frenan|empujan|pushes|holds back|drives|deters)\b/iu.test(t.trim()),
        )
      )
        fail("R23", b);
      const chapter = chapters.find((c) => c.id === s.chapter);
      const reviews =
        b.component === "review_card" ||
        (chapter?.sources.includes("resenas") &&
          !chapter.sources.some((source) => ["corpus", "menciones", "estudio"].includes(source)));
      const networks =
        chapter?.proof
          .flatMap((p) => [p.params.red, p.params.redes].flat())
          .filter((v): v is string => typeof v === "string") ?? [];
      for (const ids of Object.values(b.data))
        if (Array.isArray(ids))
          for (const id of ids) {
            const q = src.refs[id];
            if (!q || typeof q === "string" || !("network" in q)) {
              fail("R16", b);
              continue;
            }
            const visible = quoteForRole(q, "client");
            const credit = norm(q.network + " " + q.date + " " + (q.author ?? ""));
            if (
              !q.verified ||
              (doc.edition.markets.length && (!q.country || !doc.edition.markets.includes(q.country))) ||
              (reviews && !/review|reseña|app store|google play|trustpilot/iu.test(q.network)) ||
              (networks.length && !networks.some((n) => norm(n) === norm(q.network))) ||
              /&(?:\w+|#\d+|#x[\da-f]+);/iu.test([visible.text, visible.network, visible.translation].join(" ")) ||
              ![
                "quote_capture",
                "quote_bubble",
                "review_card",
                "in_real_life",
                "three_readings",
                "brand_cards",
              ].includes(b.component) ||
              seen.has(credit)
            )
              fail("R16", b);
            seen.add(credit);
          }
    }
  }
  return out;
}

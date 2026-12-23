import type { ResolvedSlide } from "../study-spec/resolved";
import type { Reader } from "../study-preview/publication";
import { publishedCopy } from "./client-reading";
import { check, digest } from "./contract";
import type { StudyAnswer, StudyCall } from "./studies";
import type { StudyMemory } from "./study-service";

// Return excerpts from the immutable share, never an answer invented by the
// orchestrator. Page numbers are the only navigation handles it can supply.
export function readPage(
  reader: Reader,
  recipe: unknown,
  call: Extract<StudyCall, { op: "leer" }>,
): StudyAnswer {
  check(Array.isArray(recipe) && recipe.length === reader.pages.length, "sin_datos");
  const chapters = recipe.flatMap((layout, i) => (layout === "subcover" ? [i] : []));
  const page =
    call.parte === "conclusion"
      ? reader.pages.length - 1
      : call.parte === "apertura"
        ? 0
        : call.parte === "encuesta"
          ? reader.pages.findIndex((p) => /^(Survey ·|Encuesta ·)/u.test(p.title))
          : call.parte === "acciones"
            ? recipe.indexOf("where-to-act")
            : chapters[(call.capitulo ?? 1) - 1];
  check(page !== undefined && page >= 0 && reader.pages[page], "sin_datos");
  const p = reader.pages[page]!;
  return excerpt(p.title, p.text, page + 1);
}

export function readSlide(slide: ResolvedSlide, pagina: number): StudyAnswer {
  const fragments = slide.blocks.flatMap(b => [
    ...Object.values(b.text), ...Object.values(b.values).map(v => v.text),
  ]);
  return excerpt(slide.title, [...fragments, slide.footnote], pagina);
}

function excerpt(title: string, fragments: string[], pagina: number): StudyAnswer {
  const body = fragments.filter(s => s.trim());
  const publicBody = body.filter(publishedCopy);
  // A title alone must not stand in for an entirely restricted answer.
  check(!body.length || publicBody.length, "sin_acceso");
  const parts = publishedCopy(title) ? [title, ...publicBody] : publicBody;
  const joined = parts.join(" · ");
  const texto = joined.length > 2000 ? joined.slice(0, 1999).trimEnd() + "…" : joined;
  check(publishedCopy(texto), "sin_acceso");
  return { estado: "lectura", texto, pagina };
}

export function currentStudyOffer(
  m: StudyMemory | undefined,
  attempts?: Record<string, { final?: { estado: string } }>,
) {
  const price = m?.price;
  if (!price || price.expires <= Date.now() || !Number.isFinite(price.expires)) return;
  const final = attempts?.[price.turn]?.final;
  if (!final || final.estado === "pausa" || m?.result?.turn !== price.turn || m.result.answer.estado !== "cotizado") return;
  return price.action;
}

export function consumeStudyQuote(
  m: StudyMemory,
  turn: string,
  action: NonNullable<StudyMemory["price"]>["action"],
  bound: string,
  attempts: Record<string, { final?: { estado: string } }>,
) {
  const price = m.price;
  check(
    price &&
      currentStudyOffer(m, attempts) === action &&
      price.bound === bound &&
      price.turn !== turn,
    "requiere_envio",
  );
  delete m.price;
}

// Two starts against one quote have the same key. A canceled/discarded
// predecessor changes the attempt even if the whole cut stays identical.
export function studyAttempt<T extends { id: string; status: string; discarded: boolean }>(
  scope: unknown[],
  matches: T[],
) {
  const ended = (row: T) => row.status === "canceled" || row.discarded;
  const previous = matches
    .filter(ended)
    .map((v) => v.id)
    .sort();
  return {
    existing: matches.find((row) => !ended(row)),
    key: digest(previous.length ? [...scope, previous] : scope),
  };
}

import type { Revision } from "@noisia/db/study-book/composition-revisions";
import type { Unit } from "@noisia/db/study-book/composition-units";
import type { Decision } from "./study-intent";

type Request = {
  study: string;
  selected?: string;
  previous?: string;
  seen?: string;
  chain?: { base: number; head: string };
  resume: boolean;
  review(): Promise<Decision | undefined>;
  read(): Promise<Revision | undefined>;
  units(): Promise<Pick<Unit, "name" | "status">[]>;
  authorize(): Promise<void>;
};

export async function chatEdit(req: Request) {
  if (req.resume || (req.selected ?? req.previous) !== req.study) throw Error("no_disponible");
  const units = await req.units();
  if (units.some(u => u.status === "running")) throw Error("composicion_en_curso");
  const last = units.at(-1);
  if (!(last?.status === "approval" || last?.status === "done" && last.name === "listo"))
    throw Error("no_disponible");
  const decision = await req.review();
  if (!decision || !["corregir", "escribir", "titulo", "lectura", "tema"].includes(decision.action))
    throw Error("no_disponible");
  const head = await req.read();
  if (!head || (req.seen && req.seen !== head.id)) throw Error("revision_cambio");
  // An explicit revision can authorize multiple saves only along this turn's own chain.
  const base = req.chain?.head === head.id ? req.chain.base : head.revision;
  if (decision.revision && decision.revision !== base) throw Error("revision_cambio");
  await req.authorize();
  return { origin: "persona" as const, chatBase: head.revision };
}

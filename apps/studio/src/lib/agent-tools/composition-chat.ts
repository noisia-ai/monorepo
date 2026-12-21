import type { Revision } from "@noisia/db/study-book/composition-revisions";
import type { Unit } from "@noisia/db/study-book/composition-units";
import type { Decision } from "./study-intent";

type Request = {
  study: string;
  selected?: string;
  previous?: string;
  seen?: string;
  resume: boolean;
  review(): Promise<Decision | undefined>;
  read(): Promise<Revision | undefined>;
  units(): Promise<Pick<Unit, "name" | "status">[]>;
  authorize(): Promise<void>;
};

export async function chatEdit(req: Request) {
  if (req.resume || req.previous !== req.study) throw Error("no_disponible");
  const decision = await req.review();
  if (!decision || !["escribir", "titulo", "lectura", "tema"].includes(decision.action))
    throw Error("no_disponible");
  const head = await req.read();
  const last = (await req.units()).at(-1);
  if (!head || req.seen !== head.id || (decision.revision && decision.revision !== head.revision) ||
    !(last?.status === "approval" || last?.status === "done" && last.name === "listo"))
    throw Error("no_disponible");
  await req.authorize();
  return { origin: "persona" as const };
}

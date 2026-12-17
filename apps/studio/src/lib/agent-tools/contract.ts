import { createHash } from "node:crypto";
import { z } from "zod";
import type { BrandOnboardingSheetV1 } from "@noisia/db";
import type { SignalWorkspaceStoreRow } from "@/lib/data-os/signal-workspace";

export type Actor = { id: string; primaryRole: string; userType: string; organizationId: string | null; status: string };
export type Grant = { insight?: import("./insights/tools").InsightGrant; review?: import("./reviews").ReviewGrant; actorId: string; organizationId: string; thread: string; edit: boolean; shared: boolean;
  // Increment on a grant, sharing or citation change, including revocation and re-grant.
  epoch: number; directory: (SignalWorkspaceStoreRow & { name: string; countries: string[]; industry: string })[];
  study?: import("./studies").StudyGrant;
  survey?: import("./surveys").SurveyGrant;
  query?: import("./query").QueryGrant;
  materials: { title: string; lines: string[]; version: number; mayQuote: boolean; transcript?:boolean }[] };
export type Draft = {
  reviews?: import("./reviews").ReviewState;
  thread: string; organizationId: string; revision: number; sheet: BrandOnboardingSheetV1;
  brief: string; template: string; version: number; form?: string[];
  monitoring?: { workspace: string; brand: string };
  gaps: Record<string, string>; created?: string;
  // Only the server handling a person's send can populate this. Never a model argument.
  submission?: { actorId: string; thread: string; revision: number; fingerprint: string };
};
export type Context = { actor: Actor; client: boolean; grant: Grant; draft: Draft };
export const name = z.string().trim().min(1).max(120);
export const revision = z.number().int().nonnegative().safe();
export const value = z.union([z.string().max(100000), z.array(z.string().max(4000)).max(100), z.boolean(), z.null()]);
export const page = z.number().int().positive().max(10000).default(1);
export const list = z.array(z.string());
const mode = z.enum(["conciso", "detallado"]).default("conciso");
export const messages = {
  enlace_caducado: "Este enlace caducó. Pide al equipo que vuelva a compartir la revisión.",
  sin_acceso: "No está disponible en esta marca. Elige una opción de la lista.",
  revision_cambio: "La ficha cambió. Vuelve a leer la versión actual.",
  entrada_invalida: "Revisa los campos y las opciones de la tarjeta.",
  requiere_envio: "La persona puede enviar la ficha desde la conversación.",
  sin_datos: "No hay texto disponible. Elige otro material.",
  estado_incierto: "Recupera el estado de la conversación antes de repetir."
} as const;
export class Refusal extends Error {
  constructor(readonly code: keyof typeof messages) { super(code); }
}
export function check(ok: unknown, code: keyof typeof messages = "entrada_invalida"): asserts ok {
  if (!ok) throw new Refusal(code);
}

export function digest(data: unknown) {
  return createHash("sha256").update(JSON.stringify(data, (_, v) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]])) : v)).digest("hex");
}

export const tool = <I extends z.ZodRawShape, C extends z.ZodRawShape, D extends z.ZodRawShape>(
  title: string, permission: "read" | "material" | "edit" | "send", event: "step" | "form" | "sheet",
  input: I, concise: C, detail: D,
  run: (ctx: Context, input: z.infer<z.ZodObject<I>>) => unknown
) => {
  const entrada = z.object(input).extend({ modo: mode }).strict();
  const conciso = z.object(concise).strict();
  const detallado = conciso.extend(detail).strict();
  return {
    title, permission, event, entrada, conciso, detallado, costMicroUsd: 0 as const,
    writes: permission === "edit" || permission === "send",
    async invoke(ctx: Context, data: unknown) {
      const parsed = z.object(input).parse(data);
      // Both views are allowlists. Unknown transport metadata cannot enter a receipt or a visible event.
      const full = detallado.strip().parse(await run(ctx, parsed));
      const short = conciso.strip().parse(full);
      return { short: conciso.parse(short), full: detallado.parse(full) };
    }
  };
};

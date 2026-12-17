import { digest, check } from "./contract";

export function sourceThread(brand: string, engagement: string, revision: number) {
  return digest(["approved-sources", brand, engagement, revision]);
}

type Snapshot = {
  attempts?: Record<string, { final?: { estado: string } }>;
  tools?: { prepare?: string };
  paused?: boolean;
  pausedAt?: string;
};

// A redelivery follows the existing chain. Only a click on the exact failed
// result creates a new turn, inside the original session and ceiling.
export function sourceTurn(root: string, data?: Snapshot, action?: string) {
  let key = root;
  const attempts = data?.attempts ?? {};
  for (let i = 0; i <= Object.keys(attempts).length; i++) {
    const turn = digest(key);
    const next = digest([root, turn]);
    if (attempts[digest(next)]) { key = next; continue; }
    const final = attempts[turn]?.final;
    const pause = data?.paused && data.pausedAt === turn;
    const retry = final && final.estado !== "pausa" && data?.tools?.prepare !== turn;
    const token = pause ? turn : retry ? "retry:" + turn : undefined;
    if (action) check(token === action, "revision_cambio");
    return { key: action ? next : key, token, resume: !!action && !!pause };
  }
  throw Error("source_history_invalid");
}

// Approval has no free-form user text. Use the originating conversation's
// language, including when another operator resumes the same proposal.
export function sourceRequest(language: "es-MX" | "en-US") {
  return {language, message:language==="es-MX" ? "Prepara las fuentes del brief aprobado." : "Prepare approved sources"};
}

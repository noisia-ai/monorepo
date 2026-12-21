// Shared by the session journal, the locked unit claim and the team view.
export const turnWaitMs = 15 * 60 * 1000;
export type TurnWait = { key: string; since: number };
export function canRestartStage(pending?: string[]) {
  return (
    pending?.some(
      (reason) =>
        reason === "entrega_fallida" || reason === "turno_agotado" || reason === "turno_sin_reserva",
    ) ?? false
  );
}

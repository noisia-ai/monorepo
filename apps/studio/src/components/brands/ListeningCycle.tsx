"use client";
import { UiChipRow } from "../ui/UiTag";
import { UiSheet, UiSection, UiStack } from "../ui/UiSheet";
import { UiButton, UiLinkButton } from "../ui/UiButton";

import { useLocale, useTranslations } from "next-intl";
import { signalPublishedDayV1 } from "../signal-v2/signal-display-text";
import type { SignalListeningCycleStateV1 } from "@noisia/db";
import { listeningCycleButtonKeyV1, signalListeningStopReasonV1 } from "@/lib/data-os/signal-listening-stop-reason";
import { useMfpMutation, useMfpResource } from "./useMfpResource";

/** What the screen says about the last loop: one of the states it has words for. */
export function listeningCycleStateKeyV1(latest: NonNullable<SignalListeningCycleStateV1["latest"]>): "queued" | "running" | "paused" | "completed" | "failed" | "canceled" {
  return latest.paused ? "paused" : latest.status;
}
/** Why a finished loop stopped, in the words the screen has; anything else is said plainly as finished. */
export function listeningCycleStopKeyV1(stop_reason: string | null): "map_unchanged" | "budget" | "other" {
  return stop_reason === "map_unchanged" || stop_reason === "budget" ? stop_reason : "other";
}

/**
 * The loop that reviews the topic map: it reads what the listening answered, looks for topics in what no topic
 * explains, checks each topic against its own mentions, and leaves a reviewed map that a person can then correct.
 * It is started here with one button. Nobody types a ceiling: the server sets one against a runaway, and a loop that
 * reaches it is paused and goes on with one click. The workers do the rest.
 */
export function ListeningCycle({
  workspaceId,
  topicsHref,
  onAccessDenied,
}: {
  workspaceId: string;
  topicsHref?: string;
  onAccessDenied?: () => void;
}) {
  const t = useTranslations("Listening.cycle"), locale = useLocale();
  const endpoint = `/api/data-os/signal/${encodeURIComponent(workspaceId)}/listening/cycle`;
  const resource = useMfpResource<SignalListeningCycleStateV1>(endpoint, "signal-listening-cycle-state-v1", undefined, true);
  const command = useMfpMutation(endpoint, onAccessDenied);
  const state = resource.data?.workspace_id === workspaceId ? resource.data : null;
  // The feature being off, or a person who is not of the team, shows nothing.
  if (!state) return resource.loading ? <p role="status">{t("loading")}</p> : null;
  const money = (micro: number) => new Intl.NumberFormat(locale, { style: "currency", currency: "USD" }).format(micro / 1e6);
  const latest = state.latest, key = latest ? listeningCycleStateKeyV1(latest) : null;
  const active = key === "queued" || key === "running";
  const send = (body: Record<string, unknown>) => void command.send(command.pending ? undefined : body).then(result => { if (result) void resource.read(); });
  return (
    <div aria-busy={resource.loading || command.busy}>
      <UiSheet label={t("title")}>
        <UiSection
          title={t("title")}
          description={t("body")}
          actions={
            <UiButton type="button" disabled={resource.loading} onClick={() => void resource.read()}>
              {t("refresh")}
            </UiButton>
          }
        >
          <UiStack>
            {latest && key ? (
              <p role="status">
                {t(key === "failed" ? `stopped.${signalListeningStopReasonV1(latest.error_code)}` : `state.${key}`,
        { rounds: latest.rounds, spent: money(latest.spent_micro_usd), ceiling: money(latest.cap_micro_usd), date: signalPublishedDayV1(latest.completed_at ?? latest.created_at, locale) ?? (latest.completed_at ?? latest.created_at).slice(0, 10) })}
                {key === "completed" ? (
                  <>
                    {" "}
                    {t(`stop.${listeningCycleStopKeyV1(latest.stop_reason)}`)}
                    {topicsHref ? (
                      <>
                        {" "}
                        <UiLinkButton href={topicsHref}>{t("openMap")}</UiLinkButton>
                      </>
                    ) : null}
                  </>
                ) : null}
              </p>
            ) : (
              <p>{t("never")}</p>
            )}
            {state.can_run ? (
              <>
                {state.blocked && !active ? <p>{t(`blocked.${state.blocked}`)}</p> : null}
                <UiChipRow>
                  {key === "paused" && latest ? (
                    <UiButton
                      variant="primary"
                      type="button"
                      disabled={command.busy || state.blocked === "run_active"}
                      onClick={() => send({ action: "continue", cycle_id: latest.id })}
                    >
                      {t(command.pending ? "retry" : "continue")}
                    </UiButton>
                  ) : (
                    <UiButton
                      variant="primary"
                      type="button"
                      disabled={command.busy || active || state.blocked !== null}
                      onClick={() => send({ action: "start" })}
                    >
                      {t(listeningCycleButtonKeyV1({ active, resend: command.pending, state: key }))}
                    </UiButton>
                  )}
                </UiChipRow>
                {!active ? <p>{t("cost", { ceiling: money(state.ceiling_micro_usd) })}</p> : null}
              </>
            ) : null}
            {command.error ? (
              <p role="alert">
                {t(command.error === "listening_run_active" ? "blocked.run_active" : "error")}
              </p>
            ) : null}
          </UiStack>
        </UiSection>
      </UiSheet>
    </div>
  );
}

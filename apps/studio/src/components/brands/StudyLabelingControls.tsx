"use client";
import { UiSheet, UiSection, UiStack } from "../ui/UiSheet";
import { UiButton, UiLinkButton } from "../ui/UiButton";

import {providerBlock} from "@/lib/data-os/signal-listening-stop-reason";
import { useTranslations } from "next-intl";
import { useMfpMutation, useMfpResource } from "./useMfpResource";

type Status = {
  contract_version: "mass-labeling-product-status-v2"; workspace_id: string; enabled: boolean; can_request_processing: boolean; provider_available: boolean;
  /** The most recent map. After a load is added it is the extended one, while the brand is still served from `selected_map_id`. */
  map: { id: string; root_count: number; topic_count: number; extends_map_id?: string | null;
    /** What adding the load left: how many mentions of the extended map still have no result. */
    extension?: { classification?: { pending?: number | null } | null } | null } | null;
  selected_map_id?: string | null;
  /** A load that arrived after the map and nobody has added to it yet. The counts are null while it is not prepared. */
  new_data?: { input_revision: string; prepared: boolean; copied: number | null; new: number | null; changed: number | null; retired: number | null;
    pending: number | null; pending_characters: number | null; estimate_available: boolean } | null;
  /** A load somebody asked to add and a worker has not finished adding: waiting, being added, or failed with the code of what refused it. */
  load_request?: { status: "queued" | "running" | "failed"; error_code: string | null; requested_at: string; started_at: string | null } | null;
  run: { id: string; status: string; error_code?:string|null; smoke_root_limit: number | null; smoke_metrics: { technical_failure: boolean } | null;
    counts: Record<string, number>;
    paused: boolean; paused_by: "ceiling" | "daily" | null } | null;
  estimate_available: boolean;
};

/**
 * What the screen says about a load that arrived after the brand's map.
 * - `preparing`: it arrived and its text is not prepared yet; nothing to offer.
 * - `offer`: it can be added to the map with one button, with what it would bring and cost.
 * - `queued`: somebody asked to add it and a worker is doing it (it can take long); nothing to click meanwhile.
 * - `adding`: it was added; what is new is being classified and the brand is still served from the map it had.
 * - `unclassified`: it was added and what is new was never sent to classify (the request that added it was cut before
 *   it got there). The same button asks again: the load is found added and only the classification is requested.
 * - `nothing_new`: it was added and brought nothing to classify; the brand stays on the map it had.
 * - `none`: the map is the one of today's corpus.
 */
export function studyLabelingLoadStateV2(data: Pick<Status, "map" | "selected_map_id" | "new_data" | "run" | "load_request">): "none" | "preparing" | "offer" | "queued" | "adding" | "unclassified" | "nothing_new" {
  // A request that failed leaves the load where it was: the button is offered again, with what refused it.
  if (data.load_request && data.load_request.status !== "failed") return "queued";
  if (data.new_data) return data.new_data.prepared ? "offer" : "preparing";
  if (data.map?.extends_map_id && data.selected_map_id && data.map.id !== data.selected_map_id) {
    if (data.run) return "adding";
    return (data.map.extension?.classification?.pending ?? 0) > 0 ? "unclassified" : "nothing_new";
  }
  return "none";
}
/** The errors of adding a load that have words of their own; any other is said as a general failure. */
const LOAD_ERRORS = ["mass_labeling_context_changed", "mass_labeling_vectors_incomplete", "mass_labeling_extension_preparation_required",
  "listening_run_active", "mass_labeling_run_active", "mass_labeling_extension_not_needed"] as const;

export function StudyLabelingControls({
  workspaceId,
  signalHref,
  refreshSignal,
  onAccessDenied,
  clockActive = false,
  disabled = false,
}: {
  workspaceId: string;
  signalHref: string;
  refreshSignal?: string;
  onAccessDenied?: () => void;
  clockActive?: boolean;
  disabled?: boolean;
}) {
  const t = useTranslations("StudyLabeling");
  const endpoint = `/api/data-os/signal/${encodeURIComponent(workspaceId)}/labeling`;
  const resource = useMfpResource<Status>(endpoint, "mass-labeling-product-status-v2", onAccessDenied, true, refreshSignal);
  const mutation = useMfpMutation(endpoint, onAccessDenied);
  const clock=useTranslations("AdminWorkspace.topics.clock");
  const data = resource.data?.workspace_id === workspaceId ? resource.data : null;
  const stop=providerBlock(data?.run?.error_code);
  const active = ["queued", "running"].includes(data?.run?.status ?? "");
  const smokeReady = data?.run?.status === "completed" && data.run.smoke_root_limit !== null;
  // A previous completed receipt can outlive the start of the next classification.
  const ready = data?.run?.status === "completed" && data.run.smoke_root_limit === null;
  const blocked = disabled || !data?.enabled || !data.can_request_processing || !data.provider_available || mutation.busy || resource.loading || Boolean(resource.error);
  const send = async (body?: Record<string, unknown>) => { if (await mutation.send(body)) await resource.read(); };
  const load = data ? studyLabelingLoadStateV2(data) : "none", fresh = data?.new_data ?? null;
  return (
    <div aria-busy={resource.loading || mutation.busy}>
      <UiSheet label={t("title")}>
        <UiSection
          title={t("title")}
          description={t("body")}
          actions={
            <UiButton
              type="button"
              disabled={resource.loading || mutation.busy}
              onClick={() => void resource.read()}
            >
              {t("refresh")}
            </UiButton>
          }
        >
          <UiStack>
            {!data && resource.loading ? <p role="status">{t("loading")}</p> : null}
            {data && !data.map ? <p>{t("prepareMap")}</p> : null}
            {data && !clockActive && !data.provider_available ? <p role="status">{t("providerUnavailable")}</p> : null}
            {data?.map && !(clockActive && ready) ? (
              <>
                <p>{t("population", { roots: data.map.root_count, topics: data.map.topic_count })}</p>
                {load === "preparing" ? <p role="status">{t("load.preparing")}</p> : null}
                {load === "offer" && fresh ? (
                  <>
                    <p role="status">{t("load.arrived", { fresh: fresh.new ?? 0, changed: fresh.changed ?? 0, retired: fresh.retired ?? 0, kept: fresh.copied ?? 0 })}</p>
                    <p>{!fresh.estimate_available ? t("load.pendingNoEstimate", { pending: fresh.pending ?? 0 })
            : t("load.pending", { pending: fresh.pending ?? 0 })}</p>
                    <UiButton
                      variant="primary"
                      type="button"
                      disabled={blocked || mutation.pending}
                      onClick={() => void send({ action: "add_load" })}
                    >
                      {t(mutation.busy ? "load.adding" : "load.add")}
                    </UiButton>
                    <p>{t("load.help")}</p>
                  </>
                ) : null}
                {load === "queued" ? <p role="status">{t("load.queued")}</p> : null}
                {data.load_request?.status === "failed" ? (
                  <p role="alert">
                    {t((LOAD_ERRORS as readonly string[]).includes(data.load_request.error_code ?? "") ? `load.errors.${data.load_request.error_code}` : "load.failed")}
                  </p>
                ) : null}
                {load === "adding" ? <p role="status">{t("load.inProgress")}</p> : null}
                {load === "unclassified" ? (
                  <>
                    <p role="status">{!data.estimate_available ? t("load.unclassifiedNoEstimate", { pending: data.map.extension?.classification?.pending ?? 0 })
            : t("load.unclassified", { pending: data.map.extension?.classification?.pending ?? 0 })}</p>
                    <UiButton
                      variant="primary"
                      type="button"
                      disabled={blocked || mutation.pending}
                      onClick={() => void send({ action: "add_load" })}
                    >
                      {t(mutation.busy ? "load.classifying" : "load.classify")}
                    </UiButton>
                    <p>{t("load.classifyHelp")}</p>
                  </>
                ) : null}
                {load === "nothing_new" ? <p role="status">{t("load.nothingNew")}</p> : null}
                {!data.run && !data.map.extends_map_id ? (
                  <>
                    <UiButton
                      variant="primary"
                      type="button"
                      disabled={blocked || mutation.pending || !data.estimate_available}
                      onClick={() => void send({ action: "start", map_id: data.map!.id })}
                    >
                      {t("start")}
                    </UiButton>
                    <p>{t("budgetHelp")}</p>
                  </>
                ) : null}
                {active ? <p role="status">{t("running")}</p> : null}
                {smokeReady ? (
                  <>
                    <p role="status">{t(data.run!.smoke_metrics?.technical_failure === false ? "smokeReady" : "smokeBlocked")}</p>
                    <UiButton
                      variant="primary"
                      type="button"
                      disabled={blocked || mutation.pending || data.run!.smoke_metrics?.technical_failure !== false}
                      onClick={() => void send({ action: "continue", run_id: data.run!.id })}
                    >
                      {t("continue")}
                    </UiButton>
                  </>
                ) : null}
                {ready ? (
                  <p role="status">
                    {t("completed")}
                    <UiLinkButton href={signalHref}>{t("openSignal")}</UiLinkButton>
                  </p>
                ) : null}
                {data.run?.status === "failed" && stop ? (
                  <p role="alert">{clock(`pause.${stop}`,{stage:clock("classification")})}</p>
                ) : data.run?.status === "failed" ? (
                  <>
                    {data.run.paused ? (
                      <p role="status">{t(data.run.paused_by === "daily" ? "pausedDaily" : "paused")}</p>
                    ) : (
                      <p role="alert">{t("failed")}</p>
                    )}
                    <UiButton
                      variant={data.run.paused ? "primary" : "secondary"}
                      type="button"
                      disabled={blocked || mutation.pending}
                      onClick={() => void send({ action: "retry", run_id: data.run!.id })}
                    >
                      {t(data.run.paused ? "continuePaused" : "resume")}
                    </UiButton>
                  </>
                ) : null}
              </>
            ) : null}
            {mutation.pending ? (
              <>
                <p role="status">{t("pending")}</p>
                <UiButton type="button" disabled={mutation.busy} onClick={() => void send()}>
                  {t("retry")}
                </UiButton>
              </>
            ) : null}
            {resource.error || mutation.error ? (
              <p role="alert">
                {t(mutation.error === "mass_labeling_receipt_recovery_required" ? "receiptRecovery"
          : (LOAD_ERRORS as readonly string[]).includes(mutation.error ?? "") ? `load.errors.${mutation.error}` : "error")}
              </p>
            ) : null}
          </UiStack>
        </UiSection>
      </UiSheet>
    </div>
  );
}

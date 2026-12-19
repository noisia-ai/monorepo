"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { UiLinkButton, UiButton } from "../ui/UiButton";
import { UiProperty,UiProperties,UiDisclosure, UiFormGrid, UiStack, UiSheet, UiSection } from "../ui/UiSheet";
import { UiSkeleton } from "../ui/UiEmpty";
import { UiNotice } from "../ui/UiFeedback";
import { UiChipRow } from "../ui/UiTag";
import { UiField, UiTextInput } from "../ui/UiField";
import type { WorkspaceManualImportSetupV1 } from "@/lib/data-os/workspace-manual-import-setup";

import {revokeUploads} from "@/lib/data-os/workspace-upload-session";
import { AcquisitionPlanManager } from "@/components/admin/AcquisitionPlanManager";

type Setup = WorkspaceManualImportSetupV1;

type Props = {
  surface?: "imports" | "searches";
  brandId: string;
  workspaceId: string;
  timezone: string;
  requestScope?: string;
  topicsHref?: string;
  canImport?: boolean;
  canProcess?: boolean;
  onAccessDenied?: () => void;
};
export function SelfServiceImportManager(props: Props) {
  return props.canImport === false ? null : (
    <ScopedImportManager key={`${props.workspaceId}:${props.requestScope ?? "internal"}`} {...props} />
  );
}
function ScopedImportManager({
  brandId,
  workspaceId,
  timezone,
  topicsHref,
  surface,
  requestScope,
  canProcess = true,
  onAccessDenied,
}: Props) {
  const t = useTranslations("AdminWorkspace.data.selfService");
  const plan = useTranslations("AdminWorkspace.data.acquisition");
  // What still keeps the plan of searches from receiving files, when a setup is refused for that.
  const [blockers, setBlockers] = useState<string[]>([]);
  const [setup, setSetup] = useState<Setup | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draftSource,setDraftSource]=useState<string|null>(null);
  const [addingSource, setAddingSource] = useState(false);
  const [revision, setRevision] = useState(0);
  const [configurationRequest, setConfigurationRequest] = useState(0);
  const [category, setCategory] = useState("");
  const alive = useRef(true),
    epoch = useRef(0);
  const reader = useRef<AbortController | null>(null),
    writer = useRef<AbortController | null>(null);
  const accessCallback = useRef(onAccessDenied);
  accessCallback.current = onAccessDenied;
  const denied = useRef(false);
  const clearAccess = useCallback(() => {
    epoch.current++;
    denied.current = true;
    if(requestScope)revokeUploads(workspaceId+":"+requestScope);
    reader.current?.abort();
    writer.current?.abort();
    setSetup(null);
    setDraftSource(null);
    setAddingSource(false);
    setCategory("");
    setBusy(false);
    setLoading(false);
    setError(t("errors.forbidden"));
    accessCallback.current?.();
  }, [t,workspaceId,requestScope]);
  const configured = setup?.configured ?? false;
  const hasPreparedSource = Boolean(setup?.sources.length);
  const endpoint = `/api/data-os/signal/${workspaceId}/imports/setup`;

  const load = useCallback(async () => {
    reader.current?.abort();
    const controller = new AbortController();
    reader.current = controller;
    const ticket = epoch.current;
    setLoading(true);
    setError(null);
    try {
      const response = await fetch(endpoint, { cache: "no-store", signal: controller.signal });
      if (!alive.current || controller.signal.aborted || ticket !== epoch.current) return;
      if ([401, 403, 404].includes(response.status)) {
        clearAccess();
        return;
      }
      if (!response.ok) throw new Error();
      const next = (await response.json()) as Setup;
      if (!alive.current || controller.signal.aborted || ticket !== epoch.current) return;
      if (
        next.contract_version !== "signal-workspace-manual-import-setup-v1" ||
        !Array.isArray(next.sources) ||
        next.import_url !== `/api/data-os/signal/${workspaceId}/acquisition-plan/imports`
      )
        throw new Error();
      // Match the single draft connector the setup service can reuse. Never
      // pick an arbitrary source or submit its key as authority.
      let existing:string|null=null;
      if(!next.sources.length && (next.plan_state==="draft" || next.plan_state==="ready")){
        const response=await fetch(`/api/data-os/signal/${workspaceId}/sources`,{cache:"no-store",signal:controller.signal});
        if(!alive.current || controller.signal.aborted || ticket!==epoch.current)return;
        if([401,403,404].includes(response.status)){clearAccess();return;}
        if(!response.ok)throw Error();
        const payload=await response.json();
        if(!alive.current || controller.signal.aborted || ticket!==epoch.current)return;
        if(payload.workspace_id!==workspaceId || !Array.isArray(payload.sources))throw Error();
        const manual=payload.sources.filter((row:Record<string,unknown>)=>
          row.source_contract_version==="signal-data-source-connector-v1" && row.provider==="sentione"
          && row.connection_method==="manual-csv" && row.status==="active");
        if(manual.length===1 && typeof manual[0].name==="string")existing=manual[0].name.trim();
      }
      setDraftSource(existing);
      denied.current = false;
      setSetup(next);
      setCategory(next.category_name ?? next.category_name_suggested ?? "");
    } catch {
      if (alive.current && !controller.signal.aborted && ticket === epoch.current) setError(t("errors.load"));
    } finally {
      if (alive.current && !controller.signal.aborted && ticket === epoch.current) setLoading(false);
    }
  }, [clearAccess, endpoint, t, workspaceId]);
  useEffect(() => {
    const fence = epoch;
    alive.current = true;
    void load();
    return () => {
      alive.current = false;
      fence.current++;
      reader.current?.abort();
      writer.current?.abort();
    };
  }, [load]);

  async function prepare(form: FormData) {
    if (busy || denied.current || !setup) return;
    const ticket = epoch.current,
      controller = new AbortController();
    writer.current = controller;
    setBusy(true);
    setError(null);
    const retentionDate = String(form.get("retention_until") ?? "").trim();
    const body = JSON.stringify({
      contract_version: "signal-workspace-manual-import-setup-v1",
      provider: "sentione",
      source_name: (!addingSource && draftSource) || String(form.get("source_name") ?? "").trim(),
      category_name: category.trim(),
      // The permissions are the organization's by default; only the date to keep the data until is asked, and it is optional.
      rights: {
        retention_until: retentionDate ? new Date(`${retentionDate}T23:59:59.999`).toISOString() : null,
      },
    });
    try {
      const digest = await crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(`${workspaceId}:${body}`),
      );
      const key = `manual-import-setup:${Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
      if (!alive.current || ticket !== epoch.current) return;
      const response = await fetch(endpoint, {
        method: "POST",
        body,
        signal: controller.signal,
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": key,
        },
      });
      if (!alive.current || ticket !== epoch.current || controller.signal.aborted) return;
      if ([401, 403, 404].includes(response.status)) {
        clearAccess();
        return;
      }
      const payload = (await response.json().catch(() => ({}))) as { error?: string; blockers?: unknown };
      if (!alive.current || ticket !== epoch.current || controller.signal.aborted) return;
      setBlockers(!response.ok && Array.isArray(payload.blockers) ? payload.blockers.filter((item): item is string => typeof item === "string").slice(0, 8) : []);
      if (!response.ok) throw new Error(payload.error ?? "unknown");
      // Re-read durable state, including after a retry of an acknowledged setup.
      await load();
      if (!alive.current || ticket !== epoch.current) return;
      setAddingSource(false);
      setRevision((value) => value + 1);
    } catch (failure) {
      if (!alive.current || ticket !== epoch.current || controller.signal.aborted) return;
      const code = failure instanceof Error ? failure.message : "unknown";
      setError(
        t(
          code === "forbidden" || code.includes("forbidden")
            ? "errors.forbidden"
            : code === "acquisition_setup_blocked"
              ? "errors.blocked"
            : code.includes("rights")
              ? "errors.rights"
              : code.includes("category")
                ? "errors.category"
                : "errors.save",
        ),
      );
    } finally {
      if (alive.current && ticket === epoch.current) setBusy(false);
    }
  }

  return (
    <>
      {surface !== "imports" || !hasPreparedSource ? <UiSheet>
        <UiSection title={t("title")} description={t("body")}>
          {loading && !setup ? <UiSkeleton label={t("loading")} lines={10} /> : null}
          {error ? (
            <UiNotice tone="error">
              {error} {!setup ? <UiButton onClick={() => void load()}>{t("retry")}</UiButton> : null}
              {blockers.length ? <ul>{blockers.map(code => <li key={code}>{plan.has(`blockers.items.${code}`) ? plan(`blockers.items.${code}`, { count: 1 }) : plan("blockers.items.unknown")}</li>)}</ul> : null}
            </UiNotice>
          ) : null}
          {setup && (!hasPreparedSource || addingSource) ? (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void prepare(new FormData(event.currentTarget));
              }}
            >
              <UiStack>
                <p>{t("format")}</p>
                <UiFormGrid>
                  {draftSource && !addingSource
                    ? <UiProperties><UiProperty label={t("source")}>{draftSource}</UiProperty></UiProperties>
                    : <UiField label={t("source")} htmlFor="import-source" required hint={t("sourceHelp")}>
                    <UiTextInput
                      id="import-source"
                      disabled={busy}
                      name="source_name"
                      required
                      minLength={2}
                      maxLength={160}
                      defaultValue={t("sourceDefault")}
                    />
                  </UiField>}
                  <UiField label={t("category")} htmlFor="import-category" required hint={t("categoryHelp")}>
                    <UiTextInput
                      id="import-category"
                      disabled={busy}
                      name="category_name"
                      required
                      minLength={2}
                      maxLength={160}
                      value={category}
                      onChange={setCategory}
                    />
                  </UiField>
                </UiFormGrid>
                <UiDisclosure title={t("retention.title")}>
                  <UiField label={t("retention.date")} htmlFor="import-retention" hint={t("retention.help")}>
                    <UiTextInput id="import-retention" disabled={busy} type="date" name="retention_until" />
                  </UiField>
                </UiDisclosure>
                <UiChipRow>
                  <UiButton
                    variant="primary"
                    disabled={loading || !category.trim()}
                    busy={busy}
                    type="submit"
                  >
                    {t(busy ? "saving" : "prepare")}
                  </UiButton>
                  {addingSource ? (
                    <UiButton disabled={busy} onClick={() => setAddingSource(false)}>
                      {t("cancel")}
                    </UiButton>
                  ) : null}
                </UiChipRow>
              </UiStack>
            </form>
          ) : setup ? (
            <UiStack>
              <UiNotice tone={setup.ready_for_import ? "success" : "warning"}>
                <strong>
                  {t(
                    setup.ready_for_import
                      ? "ready"
                      : !configured
                        ? "contextChanged.title"
                        : "storageBlocked.title",
                  )}
                </strong>{" "}
                {t(
                  setup.ready_for_import
                    ? "readyBody"
                    : !configured
                      ? "contextChanged.body"
                      : "storageBlocked.body",
                )}
              </UiNotice>
              <UiChipRow>
                {setup.needs_plan_update ? (
                  <UiButton
                    disabled={loading}
                    onClick={() => {
                      setConfigurationRequest((value) => value + 1);
                      document
                        .getElementById("brand-import-configuration")
                        ?.scrollIntoView({ block: "start" });
                    }}
                  >
                    {t("contextChanged.action")}
                  </UiButton>
                ) : null}
                {!setup.ready_for_import ? (
                  <UiButton busy={loading} onClick={() => void load()}>
                    {t("retry")}
                  </UiButton>
                ) : null}
                <UiButton disabled={loading} onClick={() => setAddingSource(true)}>
                  {t("addSource")}
                </UiButton>
              </UiChipRow>
            </UiStack>
          ) : null}
        </UiSection>
      </UiSheet> : null}
      {setup && hasPreparedSource ? (
        <div id="brand-import-configuration">
          <AcquisitionPlanManager
            surface={surface}
            requestScope={requestScope}
            canProcess={canProcess}
            onAccessDenied={clearAccess}
            configurationRequest={configurationRequest}
            refreshRevision={revision}
            importsOnly
            preparedSourceKeys={setup.sources.map((source) => source.source_key)}
            timezone={setup.timezone || timezone}
            workspaceId={workspaceId}
          />
        </div>
      ) : null}
      {!surface && <UiSheet>
        <UiSection
          title={t("next.title")}
          description={t("next.body")}
          actions={
            <UiLinkButton href={topicsHref ?? `/go/brand/${encodeURIComponent(brandId)}/topics`}>
              {t("next.action")}
            </UiLinkButton>
          }
        />
      </UiSheet>}
    </>
  );
}

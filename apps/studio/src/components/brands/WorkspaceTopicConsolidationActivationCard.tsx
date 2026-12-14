"use client";
import { UiScrollArea } from "../ui/UiScrollArea";
import { UiSheet, UiSection, UiStack, UiProperty, UiProperties } from "../ui/UiSheet";
import { UiChipRow, UiTag } from "../ui/UiTag";
import { UiLabeledInput } from "../ui/UiField";
import { UiNotice } from "../ui/UiFeedback";
import { Toggle } from "../ui/primitives/inputs";
import { Button as UiButton } from "../ui/primitives/button";

import { CheckCircle, CircleNotch, RocketLaunch } from "@phosphor-icons/react";
import { UiLinkButton } from "../ui/UiButton";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";

import {
  parseWorkspaceTopicConsolidationActivationStatusV1,
  submitWorkspaceTopicConsolidationActivationIntentV1,
  workspaceTopicConsolidationSelectedConceptKeysV1,
  workspaceTopicConsolidationActivationIntentV1,
  WorkspaceTopicConsolidationActivationRequestError,
  type WorkspaceTopicConsolidationActivationIntentV1,
  type WorkspaceTopicConsolidationActivationStatusV1,
} from "@/lib/data-os/workspace-topic-consolidation-activation";

export function WorkspaceTopicConsolidationActivationCard({
  value,
  selectedConceptKeys,
  signalHref,
  loading = false,
  busy = false,
  pending = false,
  loadError = false,
  requestError = false,
  accessDenied = false,
  editing = null,
  editionError = false,
  onToggle,
  onSelectPublished,
  onToggleAll,
  onPrepare,
  onActivate,
  onReplay,
  onRefresh,
  onBeginEdit,
  onEditChange,
  onCancelEdit,
  onSaveEdit,
}: {
  value: WorkspaceTopicConsolidationActivationStatusV1 | null;
  selectedConceptKeys: string[];
  signalHref: string;
  loading?: boolean;
  busy?: boolean;
  pending?: boolean;
  loadError?: boolean;
  requestError?: boolean;
  accessDenied?: boolean;
  editing?: { conceptKey: string; label: string; definition: string } | null;
  editionError?: boolean;
  onToggle?: (conceptKey: string) => void;
  onSelectPublished?: (conceptKey: string, selected: boolean) => void;
  onToggleAll?: (selected: boolean) => void;
  onPrepare?: () => void;
  onActivate?: () => void;
  onReplay?: () => void;
  onRefresh?: () => void;
  onBeginEdit?: (conceptKey: string, label: string, definition: string) => void;
  onEditChange?: (value: { conceptKey: string; label: string; definition: string }) => void;
  onCancelEdit?: () => void;
  onSaveEdit?: () => void;
}) {
  const t = useTranslations("AdminWorkspace.topics.consolidation.activation");
  const locale = useLocale();
  const latest = value?.revisions[0] ?? null;
  const catalog = latest?.catalog ?? [];
  const selected = new Set(selectedConceptKeys);
  const topicCount = catalog.filter((item) => item.kind === "topic").length;
  const narrativeCount = catalog.filter((item) => item.kind === "narrative").length;
  const active = Boolean(latest?.snapshot_id && latest.snapshot_id === value?.binding.snapshot_id);
  const sourceStale = latest?.source_valid === false;
  const canMutate = Boolean(
    value?.can_activate && !sourceStale && !loadError && !requestError && !accessDenied,
  );
  const state =
    loading && !value
      ? "loading"
      : accessDenied
        ? "access_required"
        : loadError || requestError
          ? "error"
          : sourceStale
            ? "stale"
            : active
              ? "active"
              : latest?.snapshot_id
                ? "ready"
                : latest
                  ? "prepare"
                  : "waiting";
  const tone =
    state === "active"
      ? "positive"
      : ["access_required", "error", "stale"].includes(state)
        ? "warning"
        : "neutral";
  const validatedAt = latest
    ? new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" }).format(
        new Date(latest.validated_at),
      )
    : null;

  return (
    <section data-topic-activation-state={state}>
      <UiSheet>
        <UiSection
          title={t(active ? "activeTitle" : "title")}
          description={t(active ? "activeDescription" : "body")}
          actions={<UiTag tone={tone}> {t(`states.${state}`)}</UiTag>}
        >
          <UiStack>
            {loading && !value ? (
              <UiNotice>
                <CircleNotch aria-hidden size={16} />
                {t("loading")}
              </UiNotice>
            ) : null}
            {accessDenied ? <UiNotice tone="error">{t("access")}</UiNotice> : null}
            {!loading && !accessDenied && !latest ? <UiNotice>{t("waiting")}</UiNotice> : null}
            {latest ? (
              <>
                <UiStack>
                  <span>{t("version", { revision: latest.revision })}</span>
                  <time dateTime={latest.validated_at}>{validatedAt}</time>
                  {value?.active_revision && !active ? (
                    <span>{t("currentVersion", { revision: value.active_revision })}</span>
                  ) : null}
                </UiStack>
                {latest.snapshot_id && catalog.length > 0 ? (
                  <>
                    <UiProperties>
                      <UiProperty label={t("topics")}>{topicCount.toLocaleString(locale)}</UiProperty>
                      <UiProperty label={t("narratives")}>{narrativeCount.toLocaleString(locale)}</UiProperty>
                      <UiProperty label={t("selected")}>{selected.size.toLocaleString(locale)}</UiProperty>
                    </UiProperties>
                    {!active ? (
                      <>
                        <UiStack>
                          <Toggle
                            checked={selected.size === catalog.length}
                            disabled={!canMutate || busy || pending}
                            onChange={(event) => onToggleAll?.(event)}
                            label={
                              <>
                                {" "}
                                <span>{t("selectAll")}</span>
                              </>
                            }
                          />
                          <span>{t("selectionHint")}</span>
                        </UiStack>
                      </>
                    ) : (
                      <UiNotice>
                        <CheckCircle aria-hidden size={18} />
                        {t("activeBody", { count: selected.size, revision: latest.revision })}
                      </UiNotice>
                    )}
                    <UiScrollArea bounded role="region" tabIndex={0} aria-label={t(active ? "activeTitle" : "title")}>
                      <UiStack as="ul">
                        {catalog.map((concept, index) => (
                          <li key={concept.concept_key}>
                            <Toggle
                              checked={selected.has(concept.concept_key)}
                              disabled={!canMutate || busy || pending || Boolean(editing)}
                              onChange={() =>
                                active
                                  ? onSelectPublished?.(concept.concept_key, !selected.has(concept.concept_key))
                                  : onToggle?.(concept.concept_key)
                              }
                              label={
                                <UiStack as="span" gap={2}>
                                  <span>{index + 1}. {t(`kinds.${concept.kind}`)} · <strong>{concept.label}</strong></span>
                                  <span>{concept.definition}</span>
                                </UiStack>
                              }
                            />
                            {canMutate && onBeginEdit ? (
                              <UiButton
                                variant="secondary"
                                type="button"
                                disabled={busy || pending || Boolean(editing)}
                                onClick={() =>
                                  onBeginEdit(concept.concept_key, concept.label, concept.definition)
                                }
                              >
                                {t("edit")}
                              </UiButton>
                            ) : null}
                            {editing?.conceptKey === concept.concept_key ? (
                              <UiStack>
                                <UiNotice>{t("editHint")}</UiNotice>
                                <UiLabeledInput
                                  label={t("name")}
                                  type="text"
                                  maxLength={120}
                                  value={editing.label}
                                  onChange={(event) => onEditChange?.({ ...editing, label: event })}
                                />
                                <UiLabeledInput
                                  label={t("definition")}
                                  maxLength={500}
                                  rows={4}
                                  value={editing.definition}
                                  onChange={(event) => onEditChange?.({ ...editing, definition: event })}
                                />
                                {editionError ? <UiNotice tone="error">{t("editError")}</UiNotice> : null}
                                <UiChipRow>
                                  <UiButton
                                    variant="secondary"
                                    type="button"
                                    disabled={busy}
                                    onClick={onCancelEdit}
                                  >
                                    {t("cancelEdit")}
                                  </UiButton>
                                  <UiButton
                                    variant="primary"
                                    type="button"
                                    disabled={
                                      busy ||
                                      editionError ||
                                      !editing.label.trim() ||
                                      !editing.definition.trim() ||
                                      (editing.label.trim() === concept.label &&
                                        editing.definition.trim() === concept.definition)
                                    }
                                    onClick={onSaveEdit}
                                  >
                                    {t("saveEdit")}
                                  </UiButton>
                                </UiChipRow>
                              </UiStack>
                            ) : null}
                          </li>
                        ))}
                      </UiStack>
                    </UiScrollArea>
                    {active ? <UiNotice>{t("activeSelectionHint")}</UiNotice> : null}
                  </>
                ) : null}
                {sourceStale ? <UiNotice tone="error">{t("stale")}</UiNotice> : null}
                {!value?.can_activate && !active && !sourceStale ? (
                  <UiNotice>{t("readOnly")}</UiNotice>
                ) : null}
                {!latest.snapshot_id && canMutate ? <UiNotice>{t("prepareHint")}</UiNotice> : null}
              </>
            ) : null}
            {loadError ? <UiNotice tone="error">{t("loadError")}</UiNotice> : null}
            {requestError ? <UiNotice tone="error">{t("requestError")}</UiNotice> : null}
            <UiChipRow>
              {pending ? (
                <UiButton variant="primary" disabled={busy || !onReplay} onClick={onReplay} type="button">
                  {busy ? <CircleNotch aria-hidden size={15} /> : null}
                  {t("replay")}
                </UiButton>
              ) : latest && !latest.snapshot_id && canMutate ? (
                <UiButton variant="primary" disabled={busy || !onPrepare} onClick={onPrepare} type="button">
                  {busy ? <CircleNotch aria-hidden size={15} /> : <RocketLaunch aria-hidden size={15} />}
                  {t("prepare")}
                </UiButton>
              ) : latest?.snapshot_id && !active && canMutate ? (
                <UiButton
                  variant="primary"
                  disabled={busy || selected.size === 0 || !onActivate}
                  onClick={onActivate}
                  type="button"
                >
                  {busy ? <CircleNotch aria-hidden size={15} /> : <RocketLaunch aria-hidden size={15} />}
                  {t("publish", { count: selected.size })}
                </UiButton>
              ) : null}
              {active ? <UiLinkButton href={signalHref}>{t("openSignal")}</UiLinkButton> : null}
              {(loadError || sourceStale || requestError || editionError) && !pending ? (
                <UiButton variant="secondary" disabled={busy || !onRefresh} onClick={onRefresh} type="button">
                  {t("refresh")}
                </UiButton>
              ) : null}
            </UiChipRow>
          </UiStack>
        </UiSection>
      </UiSheet>
    </section>
  );
}

export function WorkspaceTopicConsolidationActivationControls({ workspaceId, signalHref, disabled = false, onServingChange }: {
  workspaceId: string;
  signalHref: string;
  disabled?: boolean;
  onServingChange?: (serving: boolean | null) => void;
}) {
  const [value, setValue] = useState<WorkspaceTopicConsolidationActivationStatusV1 | null>(null);
  const [selectedConceptKeys, setSelectedConceptKeys] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [requestError, setRequestError] = useState(false);
  const [accessDenied, setAccessDenied] = useState(false);
  const [editing, setEditing] = useState<{ conceptKey: string; label: string; definition: string } | null>(null);
  const [editionError, setEditionError] = useState(false);
  const readController = useRef<AbortController | null>(null);
  const submitController = useRef<AbortController | null>(null);
  const intent = useRef<WorkspaceTopicConsolidationActivationIntentV1 | null>(null);
  const selectionSnapshot = useRef<string | null>(null);
  const mounted = useRef(true);
  const scope = useRef(workspaceId);
  scope.current = workspaceId;

  const read = useCallback(async () => {
    readController.current?.abort();
    const controller = new AbortController(); readController.current = controller;
    try {
      const response = await fetch(`/api/data-os/signal/${encodeURIComponent(workspaceId)}/topics/consolidation/activation`,
        { cache: "no-store", signal: controller.signal });
      const body: unknown = await response.json().catch(() => null);
      if (controller.signal.aborted || !mounted.current || scope.current !== workspaceId) return;
      if ([401, 403, 404].includes(response.status)) {
        setValue(null); setSelectedConceptKeys([]); setAccessDenied(true); setLoadError(false); setEditing(null);
        onServingChange?.(null); return null;
      }
      const parsed = response.ok ? parseWorkspaceTopicConsolidationActivationStatusV1(body, workspaceId) : null;
      if (!parsed) throw new Error("topic_consolidation_activation_status_invalid");
      setValue(parsed); setAccessDenied(false); setLoadError(false);
      onServingChange?.(parsed.binding.snapshot_id !== null);
      const latest = parsed.revisions[0] ?? null;
      const snapshotKey = latest?.snapshot_id ?? null;
      if (latest && snapshotKey && (selectionSnapshot.current !== snapshotKey || snapshotKey === parsed.binding.snapshot_id)) {
        selectionSnapshot.current = snapshotKey;
        setSelectedConceptKeys(workspaceTopicConsolidationSelectedConceptKeysV1(parsed, latest));
      }
      const pendingIntent = intent.current;
      let observed = false;
      if (pendingIntent?.body.action === "prepare") {
        const revisionId = pendingIntent.body.revision_id;
        observed = parsed.revisions.some(revision => revision.revision_id === revisionId && revision.snapshot_id !== null);
      }
      else if (pendingIntent?.body.action === "activate") observed = parsed.binding.snapshot_id === pendingIntent.body.snapshot_id;
      if (observed) { intent.current = null; setPending(false); setRequestError(false); }
      return parsed;
    } catch {
      if (!controller.signal.aborted && mounted.current && scope.current === workspaceId) setLoadError(true);
      return null;
    } finally {
      if (readController.current === controller) readController.current = null;
      if (!controller.signal.aborted && mounted.current && scope.current === workspaceId) setLoading(false);
    }
  }, [workspaceId, onServingChange]);

  useEffect(() => {
    mounted.current = true; intent.current = null; selectionSnapshot.current = null;
    setValue(null); setSelectedConceptKeys([]); setLoading(true); setBusy(false); setPending(false);
    setLoadError(false); setRequestError(false); setAccessDenied(false); setEditing(null); setEditionError(false); void read();
    onServingChange?.(null);
    return () => { mounted.current = false; readController.current?.abort(); submitController.current?.abort(); };
  }, [read, onServingChange]);

  const submit = async (replay = false, selection?: { conceptKey: string; selected: boolean }) => {
    if (disabled || busy || editing || submitController.current || !value || accessDenied) return;
    const latest = value.revisions[0];
    if (!latest) return;
    let next = intent.current;
    if (!replay) {
      const selectedConcept = selection && latest.snapshot_id === value.binding.snapshot_id
        ? latest.catalog?.find(concept => concept.concept_key === selection.conceptKey) : null;
      const body = selection ? selectedConcept && latest.source_valid ? {
        action: "select" as const, term_key: selectedConcept.term_key,
        definition_digest: selectedConcept.definition_digest, selected: selection.selected,
        expected_binding_revision: value.binding.binding_revision,
        expected_selection_revision: value.binding.selection_revision,
        expected_snapshot_id: value.binding.snapshot_id,
        expected_legacy_generation_id: value.binding.legacy_generation_id
      } : null : !latest.snapshot_id ? { action: "prepare" as const, revision_id: latest.revision_id,
        revision_digest: latest.revision_digest }
        : latest.source_valid && selectedConceptKeys.length > 0 ? { action: "activate" as const,
          snapshot_id: latest.snapshot_id, snapshot_digest: latest.snapshot_digest!, revision_digest: latest.revision_digest,
          selected_concept_keys: selectedConceptKeys, expected_binding_revision: value.binding.binding_revision,
          expected_selection_revision: value.binding.selection_revision, expected_snapshot_id: value.binding.snapshot_id,
          expected_legacy_generation_id: value.binding.legacy_generation_id } : null;
      if (!body) return;
      next = workspaceTopicConsolidationActivationIntentV1({ workspace_id: workspaceId, body,
        previous: intent.current, createKey: () => crypto.randomUUID() });
    }
    if (!next || next.workspace_id !== workspaceId) return;
    intent.current = next; setBusy(true); setRequestError(false);
    readController.current?.abort();
    const controller = new AbortController(); submitController.current = controller;
    try {
      await submitWorkspaceTopicConsolidationActivationIntentV1(next, fetch, controller.signal);
      if (controller.signal.aborted || !mounted.current || scope.current !== workspaceId) return;
      intent.current = null; setPending(false); await read();
    } catch (error) {
      if (!controller.signal.aborted && mounted.current && scope.current === workspaceId) {
        if (error instanceof WorkspaceTopicConsolidationActivationRequestError) {
          if (error.accessDenied) { setAccessDenied(true); setValue(null); setSelectedConceptKeys([]); intent.current = null; setPending(false); }
          else if (error.stale) { intent.current = null; setPending(false); setRequestError(true); await read(); }
          else { setPending(error.ambiguous); setRequestError(true); if (!error.ambiguous) { intent.current = null; await read(); } }
        } else { setPending(true); setRequestError(true); }
      }
    } finally {
      if (submitController.current === controller) submitController.current = null;
      if (!controller.signal.aborted && mounted.current && scope.current === workspaceId) setBusy(false);
    }
  };

  const saveEdition = async () => {
    const latest = value?.revisions[0];
    if (disabled || busy || pending || editionError || submitController.current || !latest?.snapshot_id || !editing
      || !editing.label.trim() || !editing.definition.trim() || latest.source_valid !== true) return;
    const original = latest.catalog?.find(concept => concept.concept_key === editing.conceptKey);
    if (!original || (editing.label.trim() === original.label && editing.definition.trim() === original.definition)) return;
    const draft = { ...editing };
    const controller = new AbortController(); submitController.current = controller;
    setBusy(true); setEditionError(false);
    try {
      const response = await fetch(`/api/data-os/signal/${encodeURIComponent(workspaceId)}/topics/consolidation/edition`, {
        method: "POST", cache: "no-store", signal: controller.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ expected_revision_id: latest.revision_id,
          expected_revision_digest: latest.revision_digest, concept_key: draft.conceptKey,
          label: draft.label.trim(), definition: draft.definition.trim() })
      });
      const body: unknown = await response.json().catch(() => null);
      if (!response.ok || !body || typeof body !== "object" || !("revision_id" in body)) throw new Error("edition_rejected");
      if (controller.signal.aborted || !mounted.current || scope.current !== workspaceId) return;
      setEditing(null); await read();
    } catch {
      if (!controller.signal.aborted && mounted.current && scope.current === workspaceId) {
        // A lost response is reconciled from the durable successor before the user can retry.
        const current = await read();
        const successor = current?.revisions[0];
        const match = successor && successor.revision > latest.revision && successor.catalog?.some(concept =>
          concept.concept_key === draft.conceptKey && concept.label === draft.label.trim()
          && concept.definition === draft.definition.trim());
        if (match) setEditing(null);
        else setEditionError(true);
      }
    } finally {
      if (submitController.current === controller) submitController.current = null;
      if (!controller.signal.aborted && mounted.current && scope.current === workspaceId) setBusy(false);
    }
  };

  const allKeys = useMemo(() => value?.revisions[0]?.catalog?.map(item => item.concept_key) ?? [], [value]);
  return <WorkspaceTopicConsolidationActivationCard value={value} selectedConceptKeys={selectedConceptKeys}
    signalHref={signalHref} loading={loading} busy={disabled || busy} pending={pending} loadError={loadError}
    requestError={requestError} accessDenied={accessDenied} editing={editing} editionError={editionError}
    onToggle={conceptKey => setSelectedConceptKeys(current => current.includes(conceptKey)
      ? current.filter(key => key !== conceptKey) : allKeys.filter(key => current.includes(key) || key === conceptKey))}
    onSelectPublished={(conceptKey, selected) => void submit(false, { conceptKey, selected })}
    onBeginEdit={(conceptKey, label, definition) => { setEditing({ conceptKey, label, definition }); setEditionError(false); }}
    onEditChange={setEditing} onCancelEdit={() => { setEditing(null); setEditionError(false); }}
    onSaveEdit={() => void saveEdition()}
    onToggleAll={checked => setSelectedConceptKeys(checked ? allKeys : [])}
    onPrepare={() => void submit()} onActivate={() => void submit()} onReplay={() => void submit(true)} onRefresh={() => {
      intent.current = null; setPending(false); setRequestError(false); setEditing(null); setEditionError(false); void read();
    }} />;
}

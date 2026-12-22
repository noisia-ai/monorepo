"use client";
import { UiSheet, UiSection, UiFieldset, UiDisclosure } from "../ui/UiSheet";
import { UiChipRow, UiTag } from "../ui/UiTag";
import { UiLabeledInput } from "../ui/UiField";
import { UiNotice } from "../ui/UiFeedback";
import { Toggle, UiSelectField } from "../ui/primitives/inputs";
import { Button as UiButton } from "../ui/primitives/button";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { UiStack } from "../ui/UiSheet";
import { UiLinkButton } from "../ui/UiButton";
import { UiTabs } from "../ui/UiTabs";
import { localizedSignalTopic, matchesSignalTopic } from "../signal-v2/signal-topic-localization";
import { formatSignalEvidenceDateV1 } from "../signal-v2/signal-evidence-date";
import { DataTable } from "../ui/UiControls";
import { useDesktopWidth } from "../ui/useUiIndexSelection";
import { UiPageRange } from "../ui/UiTrail";
import { UiList } from "../ui/UiList";
import type { SignalTopicsManagementProductV1 } from "@/lib/data-os/signal-topics-management";
import { ArrowClockwise, MagnifyingGlass, Archive, Check, FloppyDisk, Plus, X } from "@phosphor-icons/react";
import { useLocale, useTranslations } from "next-intl";

import { TopicCandidateEvidence } from "@/components/brands/TopicCandidateEvidence";
import { useWorkspaceTopicComputation } from "./useWorkspaceTopicComputation";
import { WorkspaceAnalysisControls } from "./WorkspaceAnalysisControls";
import { TopicSignalControls } from "./TopicSignalControls";
import { DefinedInterestSignalControls } from "./DefinedInterestSignalControls";
import { DefinedInterestDecisionControls } from "./DefinedInterestDecisionControls";
import { MfpFacetWorkspace } from "./MfpFacetWorkspace";
import { MfpMembershipControls } from "./MfpMembershipControls";
import { MfpDiscoveryAdoption } from "./MfpDiscoveryAdoption";
import { LabelingStudySettings } from "./LabelingStudySettings";
import { ListeningCycle } from "./ListeningCycle";
import { ListeningQuestions } from "./ListeningQuestions";
import { StudyLabelingControls } from "./StudyLabelingControls";
import { WorkspaceTopicConsolidationControls } from "./WorkspaceTopicConsolidationCard";
import { WorkspaceTopicConsolidationActivationControls } from "./WorkspaceTopicConsolidationActivationCard";
import type { WorkspaceTopicComputationStatus } from "@/lib/data-os/signal-workspace-topic-computation-ui";
import {
  SIGNAL_TOPIC_EDITOR_SCOPES_V1,
  emptyTopicEditorV1 as emptyEditor,
  topicEditorFromDefinitionV1 as editorFromTopic,
  topicEditorPayloadV1 as editorPayload,
  topicDefinitionEditorPayloadV1 as topicPayload,
  type SignalTopicEditorV1 as Editor,
} from "@/lib/data-os/signal-topic-editor-ui";

type Management = SignalTopicsManagementProductV1;
type Topic = Management["topics"][number];
type Candidate = Management["discovered"]["items"][number];
type ResultItem = { canonical_root_id: string; text: string; platform: string; published_at: string;
  term_key: string; term_label: string; disposition: "relevant" | "doubt" | "excluded";
  method: string; semantic_score: number | null; correction: "belongs" | "excluded" | null;
  correction_updated_at: string | null; definition_revision: number };

type TopicsManagerProps = { brandId: string; initial: Management; workspaceId: string; actorId: string;
  mfpEnabled?: boolean; massLabelingEnabled?: boolean; initialComputation?: WorkspaceTopicComputationStatus | null; requestScope?: string;
  navigation?: { dataHref: string; signalHref: string; brandOsHref?: string | null;
    /** Where the team starts and follows the calculation of a brand's topics. A notice that says something waits to
     * be calculated links there. */
    processingHref?: string | null };
  /** Whether the team's processing is mounted here. Whoever renders this decides it on the server, from what the
   * person may do. Left out, it is as it was: only where no navigation is given. */
  showProcessing?: boolean;
};
function preferredTopic(topics: Topic[]) {
  return topics.find((item) => item.lifecycle !== "archived" && item.origin === "manual")
    ?? topics.find((item) => item.lifecycle !== "archived");
}
export function TopicsManager(props: TopicsManagerProps) {
  return <ScopedTopicsManager key={`${props.actorId}:${props.workspaceId}:${props.requestScope ?? "internal"}`} {...props} />;
}
function ScopedTopicsManager({ brandId, initial, workspaceId, actorId, initialComputation = null, navigation, showProcessing,
  mfpEnabled: legacyMfpEnabled = false, massLabelingEnabled = false }: TopicsManagerProps) {
  const mfpEnabled = legacyMfpEnabled && !massLabelingEnabled;
  const t = useTranslations("AdminWorkspace.topics");
  const sourceName=useTranslations("SignalV2.cards.topics");
  const tEvidence = useTranslations("AdminWorkspace.brandOs.fullEvidenceTopicCandidates");
  const locale = useLocale();
  const [data, setData] = useState(initial);
  const [labelingRefresh, setLabelingRefresh] = useState(0);
  const [labelingSettingsReady, setLabelingSettingsReady] = useState(false);
  const [tab, setTab] = useState<"topics" | "discovered" | "archived">("topics");
  const [query, setQuery] = useState("");
  const [discoveryLimit, setDiscoveryLimit] = useState(20);
  const [candidateScopes, setCandidateScopes] = useState<Record<string, Topic["scope"]>>({});
  const [selectedKey, setSelectedKey] = useState<string | null>(preferredTopic(initial.topics)?.term_key ?? null);
  const [creating, setCreating] = useState(false);
  const [editor, setEditor] = useState<Editor>(() => {
    const topic = preferredTopic(initial.topics);
    return topic ? editorFromTopic(topic) : emptyEditor();
  });
  const [results, setResults] = useState<ResultItem[]>([]);
  const [resultsStatus, setResultsStatus] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [resultState, setResultState] = useState<"relevant" | "doubt" | "excluded">("relevant");
  const [busy, setBusy] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  // Wait for the serving binding before reading a legacy topic selection. A
  // consolidated Signal has a different catalog, so its old term keys can 404.
  const [consolidatedServing, setConsolidatedServing] = useState<boolean | null>(null);
  const [consolidationGroupCount, setConsolidationGroupCount] = useState<number | null>(null);
  const selected = data.topics.find((item) => item.term_key === selectedKey) ?? null;
  const selectedIsDiscovery = selected?.origin === "workspace_discovery";
  // A stale grant must never mount the team's processing hooks in a client's shell: it is mounted only where the
  // server said so. A page that says nothing keeps the rule there was: only without the client navigation.
  const processingVisible = showProcessing ?? !navigation;
  const computation = useWorkspaceTopicComputation({ workspaceId, enabled: processingVisible && !mfpEnabled && !massLabelingEnabled,
    termKey: !mfpEnabled && !massLabelingEnabled && processingVisible && !selectedIsDiscovery ? selectedKey : null,
    catalogVersion: `${data.profile?.id ?? "empty"}:${data.profile?.version ?? 0}`, initial: initialComputation });
  const workspaceSearch = processingVisible && !mfpEnabled && !massLabelingEnabled && computation.data?.mode === "workspace";
  const legacySearch = processingVisible && !mfpEnabled && !massLabelingEnabled && computation.data?.mode === "legacy";

  const editorDirty = selected ? stableClientJson(editorPayload(editor)) !== stableClientJson(topicPayload(selected)) : creating && stableClientJson(editorPayload(editor)) !== stableClientJson(editorPayload(emptyEditor()));
  const requiresRecompute = data.requires_recompute;
  const catalogContext = useRef({ workspaceId, data, selectedKey, creating, editorDirty, busy });
  catalogContext.current = { workspaceId, data, selectedKey, creating, editorDirty, busy };
  const progressReader = useRef<AbortController | null>(null);
  const refreshReader = useRef<AbortController | null>(null);
  const live = useRef(true);
  const clearAccess = useCallback(() => {
    progressReader.current?.abort(); refreshReader.current?.abort();
    setData(current => ({ ...current, topics: [], discovered: { ...current.discovered, items: [] },
      capabilities: { can_view: false, can_edit: false, can_execute: false, can_adopt: false,
        can_request_processing: false } }));
    setSelectedKey(null); setCreating(false); setEditor(emptyEditor()); setResults([]); setResultsStatus("idle");
    setBusy(null); setFeedback({ tone: "error", text: t("requestErrors.forbidden") });
  }, [t]);
  const dataHref = navigation?.dataHref ?? `/go/brand/${encodeURIComponent(brandId)}/data`;
  const signalHref = navigation?.signalHref ?? `/signal/${encodeURIComponent(data.workspace.slug)}/topics-narratives`;

  const visibleTopics = useMemo(() => data.topics.filter((item) => {
    if (tab === "archived" ? item.lifecycle !== "archived" : item.lifecycle === "archived") return false;
    return matchesSignalTopic(item,locale,query);
  }).sort((left, right) => Number(right.origin === "manual") - Number(left.origin === "manual")), [data.topics, query, tab, locale]);
  const definedTopics = visibleTopics.filter((item) => item.origin === "manual");
  const previousTopics = visibleTopics.filter((item) => item.origin !== "manual");
  const foldPreviousCatalog = consolidatedServing === true && tab === "topics"
    && definedTopics.length > 0 && !query.trim();
  const workspaceDiscoveries = useMemo(() => data.topics.filter((item) => item.origin === "workspace_discovery"
    && matchesSignalTopic(item,locale,query)), [data.topics, query, locale]);
  const visibleCandidates = useMemo(() => data.discovered.items.filter((item) => !query.trim()
    || `${item.title} ${item.description}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())), [data.discovered.items, query]);
  const canEdit = data.capabilities.can_edit;
  const canExecute = data.capabilities.can_execute;
  const canSearch = legacySearch && selected?.origin !== "workspace_discovery" && canExecute && data.readiness.state === "ready";
  const awaitingImport = data.readiness.state === "awaiting_import";
  const running = legacySearch && data.execution && ["queued", "running"].includes(data.execution.status);
  const hasUnsupportedSignalScope = data.topics.some((item) => item.lifecycle !== "archived"
    && item.scope !== "primary_brand");
  const privateProcessingStatus = (topic: Topic) => !processingVisible
    && ["searching", "updating", "failed"].includes(topic.status);
  const topicStatusLabel = (topic: Topic) => t(privateProcessingStatus(topic) ? "states.draft"
    : topic.origin === "workspace_discovery" && topic.lifecycle !== "archived"
    ? "states.discovered" : processingVisible && workspaceSearch && topic.lifecycle !== "archived"
    ? computation.data?.active_run ? "states.searching"
      : computation.data?.latest_ready ? computation.data.is_current ? "computation.available" : "computation.outdated"
        : "states.draft"
    : `states.${topic.status}`);
  const topicStatusTone = (topic: Topic) => privateProcessingStatus(topic) ? "neutral" as const
    : topic.origin === "workspace_discovery" && topic.lifecycle !== "archived"
    ? "neutral" as const : processingVisible && workspaceSearch && topic.lifecycle !== "archived"
    ? computation.data?.latest_ready || computation.data?.active_run ? "warning" as const : "neutral" as const
    : statusTone(topic.status);

  const [associationReceipt, setAssociationReceipt] = useState<string | null>(null);
  const [facetsReceipt,setFacetsReceipt]=useState<string|null>(null);
  const scopedFacetsReceipt=facetsReceipt?.startsWith(`${workspaceId}:`)?facetsReceipt:null;

  const refresh = useCallback(async () => {
    refreshReader.current?.abort(); const controller = new AbortController(); refreshReader.current = controller;
    const response = await fetch(`/api/data-os/signal/${workspaceId}/topics`, { cache: "no-store", signal: controller.signal });
    if (!live.current || controller.signal.aborted) throw new Error("catalog_refresh_deferred");
    if ([401, 403, 404].includes(response.status)) { clearAccess(); throw new Error(t("requestErrors.forbidden")); }
    if (!response.ok) throw new Error(t("errors.load"));
    const next = await response.json() as Management;
    if (!live.current || controller.signal.aborted || next.workspace.id !== workspaceId) throw new Error("catalog_refresh_deferred");
    setData(next);
    if (selectedKey && !next.topics.some((item) => item.term_key === selectedKey)) setSelectedKey(preferredTopic(next.topics)?.term_key ?? null);
    return next;
  }, [clearAccess, selectedKey, t, workspaceId]);

  // Progressive receipt refreshes never replace unsaved edits or a catalog saved while the read was in flight.
  const refreshAvailableCatalog = useCallback(async (signal: AbortSignal) => {
    const before = catalogContext.current;
    if (signal.aborted || before.workspaceId !== workspaceId || before.editorDirty || before.busy) throw new Error("catalog_refresh_deferred");
    progressReader.current?.abort();
    const controller = new AbortController(); progressReader.current = controller;
    const abort = () => controller.abort(); signal.addEventListener("abort", abort, { once: true });
    const loadError = t("errors.load");
    try {
      const response = await fetch(`/api/data-os/signal/${encodeURIComponent(workspaceId)}/topics`, { cache: "no-store", signal: controller.signal });
      if (controller.signal.aborted || catalogContext.current.workspaceId !== workspaceId) throw new Error("catalog_refresh_deferred");
      if ([401, 403, 404].includes(response.status)) {
        clearAccess();
        throw new Error(loadError);
      }
      if (!response.ok) throw new Error(loadError);
      const next = await response.json() as Management;
      const now = catalogContext.current;
      if (controller.signal.aborted || now.workspaceId !== workspaceId || now.editorDirty || now.busy
        || before.data.profile?.id !== now.data.profile?.id || before.data.profile?.version !== now.data.profile?.version) throw new Error("catalog_refresh_deferred");
      if (next.workspace.id !== workspaceId || !Array.isArray(next.topics)) throw new Error(loadError);
      setData(next);
      setLabelingRefresh(value => value + 1);
      if (!now.creating) {
        const topic = next.topics.find(item => item.term_key === now.selectedKey)
          ?? preferredTopic(next.topics);
        setSelectedKey(topic?.term_key ?? null); setEditor(topic ? editorFromTopic(topic) : emptyEditor());
      }
      setFeedback(current => current?.text === loadError ? null : current);
      return next;
    } catch (error) {
      if (!controller.signal.aborted && catalogContext.current.workspaceId === workspaceId
        && error instanceof Error && error.message !== "catalog_refresh_deferred") setFeedback({ tone: "error", text: loadError });
      throw error;
    } finally {
      signal.removeEventListener("abort", abort);
      if (progressReader.current === controller) progressReader.current = null;
    }
  }, [clearAccess, t, workspaceId]);
  useEffect(() => { live.current = true; return () => { live.current = false; progressReader.current?.abort(); refreshReader.current?.abort(); }; }, []);

  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => void refresh().catch(() => undefined), 2_500);
    return () => window.clearInterval(timer);
  }, [refresh, running]);

  useEffect(() => {
    if (!legacySearch || !selected || !data.search_execution_id) { setResults([]); setResultsStatus("idle"); return; }
    const controller = new AbortController();
    setResultsStatus("loading");
    const params = new URLSearchParams({ term_key: selected.term_key, state: resultState, limit: "60" });
    fetch(`/api/data-os/signal/${workspaceId}/topics/executions/${data.search_execution_id}/results?${params}`,
      { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error();
        const payload = await response.json() as { items: ResultItem[] };
        if (!controller.signal.aborted) { setResults(payload.items); setResultsStatus("ready"); }
      }).catch(() => { if (!controller.signal.aborted) { setResults([]); setResultsStatus("error"); } });
    return () => controller.abort();
  }, [data.search_execution_id, legacySearch, resultState, selected, workspaceId]);

  useEffect(() => {
    if (!editorDirty) return;
    const unload = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    const navigate = (event: MouseEvent) => {
      const link = event.target instanceof Element ? event.target.closest("a[href]") : null;
      if (!(link instanceof HTMLAnchorElement) || link.target === "_blank" || event.metaKey || event.ctrlKey
        || event.shiftKey || event.altKey || new URL(link.href).href === window.location.href) return;
      if (!window.confirm(t("unsaved.confirm"))) { event.preventDefault(); event.stopPropagation(); }
    };
    window.addEventListener("beforeunload", unload);
    document.addEventListener("click", navigate, true);
    return () => { window.removeEventListener("beforeunload", unload); document.removeEventListener("click", navigate, true); };
  }, [editorDirty, t]);

  function canLeaveEditor() { return busy === null && (!editorDirty || window.confirm(t("unsaved.confirm"))); }

  function editTopic(topic: Topic) {
    setCreating(false); setSelectedKey(topic.term_key);
    setEditor(editorFromTopic(topic));
  }

  async function createTopic() {
    await act("create", async () => {
      const body = { action: "create", input: editorPayload(editor) };
      const idempotency = await deterministicKey("create", { workspaceId, profile: data.profile?.id ?? null,
        topic_count: data.topics.length, body });
      await jsonRequest(`/api/data-os/signal/${workspaceId}/topics`, "POST", body, idempotency);
      const next = await refresh();
      const newest = next.topics.at(-1);
      setCreating(false); setSelectedKey(newest?.term_key ?? null);
      if (newest) editTopic(newest);
    }, t("feedback.created"));
  }

  async function saveTopic() {
    if (!selected) return;
    await act("save", async () => {
      const body = { ...editorPayload(editor), expected_definition_revision: selected.definition_revision,
        expected_definition_digest: selected.definition_digest };
      const idempotency = await deterministicKey("save", { workspaceId, term_key: selected.term_key,
        updated_at: selected.updated_at, body });
      await jsonRequest(`/api/data-os/signal/${workspaceId}/topics/${selected.term_key}`,
        "POST", body, idempotency);
      await refresh();
    }, t("feedback.saved"));
  }

  async function adoptCandidate(candidate: Candidate) {
    if (!data.discovered.run_key || (!candidate.scope && !candidateScopes[candidate.candidate_key]) || !canLeaveEditor()) return;
    await act(`adopt:${candidate.candidate_key}`, async () => {
      const body = {
        action: "adopt", input: { run_key: data.discovered.run_key,
          candidate_key: candidate.candidate_key,
          ...(candidate.scope ? {} : { scope: candidateScopes[candidate.candidate_key] }) }
      };
      const idempotency = await deterministicKey("adopt", { workspaceId, profile: data.profile?.id ?? null, body });
      await jsonRequest(`/api/data-os/signal/${workspaceId}/topics`, "POST", body, idempotency);
      const next = await refresh();
      const adopted = next.topics.find((item) => item.source?.candidate_key === candidate.candidate_key);
      setTab("topics"); setSelectedKey(adopted?.term_key ?? null);
      if (adopted) editTopic(adopted);
    }, t("feedback.adopted"));
  }

  async function command(action: "search" | "follow" | "archive" | "restore" | "retry") {
    if (!selected) return;
    await act(action, async () => {
      const startsSearch = action === "search" || (action === "retry" && data.execution?.intent !== "publish");
      const embeddingReference = startsSearch && data.embedding_preflight.requires_paid_call
        ? data.embedding_reference : undefined;
      const idempotency = await deterministicKey(`command-${action}`, { workspaceId,
        profile: data.profile?.id ?? null, execution: data.execution?.id ?? null,
        execution_status: data.execution?.status ?? null, term_key: selected.term_key,
        revision: selected.definition_revision,
        definition_digest: selected.definition_digest,
        embedding_reference: embeddingReference ?? null });
      await jsonRequest(`/api/data-os/signal/${workspaceId}/topics/${selected.term_key}/commands`, "POST",
        { action, idempotency_key: idempotency,
          ...(["archive", "restore"].includes(action) ? {
            expected_definition_revision: selected.definition_revision,
            expected_definition_digest: selected.definition_digest
          } : {}),
          ...(embeddingReference ? { embedding_reference: embeddingReference } : {}) }, null);
      await refresh();
    }, action === "follow" ? t("feedback.following") : action === "archive"
      ? t("feedback.archived") : action === "restore" ? t("feedback.restored") : t("feedback.searching"));
  }

  async function correct(item: ResultItem, disposition: "belongs" | "excluded") {
    if (!data.search_execution_id) return;
    await act(`correct:${item.canonical_root_id}:${disposition}`, async () => {
      const body = { disposition, expected_definition_revision: item.definition_revision };
      const idempotency = await deterministicKey("correct", { workspaceId,
        execution_id: data.search_execution_id, term_key: item.term_key,
        root_id: item.canonical_root_id, correction_updated_at: item.correction_updated_at, body });
      await jsonRequest(`/api/data-os/signal/${workspaceId}/topics/executions/${data.search_execution_id}/results/${item.canonical_root_id}?term_key=${encodeURIComponent(item.term_key)}`,
        "POST", body, idempotency);
      await refresh();
    }, disposition === "belongs" ? t("feedback.belongs") : t("feedback.excluded"));
  }

  async function act(name: string, action: () => Promise<void>, success: string) {
    setBusy(name); setFeedback(null);
    try { await action(); if (live.current) setFeedback({ tone: "ok", text: success }); }
    catch (error) { if (!live.current) return; if (error instanceof TopicRequestError && error.code === "topic_catalog_forbidden") clearAccess(); else setFeedback({ tone: "error", text: requestErrorMessage(t, error) }); }
    finally { setBusy(null); }
  }

  function topicList(items: Topic[]) {
    return <TopicCatalog key={tab+":"+query} items={items} selectedKey={selectedKey} busy={busy!==null}
      timeZone={data.workspace.timezone ?? "UTC"}
      onOpen={topic=>{if (!canLeaveEditor()) return false; editTopic(topic); return true;}}
      status={topic=><UiTag tone={topicStatusTone(topic)}>{topicStatusLabel(topic)}</UiTag>}
      counts={processingVisible && !workspaceSearch ? topic=>topic.origin==="workspace_discovery" ? "—"
        : ["searching","updating"].includes(topic.status) ? "…"
        : topic.status==="draft" ? t("list.notSearched") : t("list.mentions",{count:topic.counts.relevant}) : undefined}
    />;
  }

  if (!data.capabilities.can_view) return <UiNotice tone="error">{t("requestErrors.forbidden")}</UiNotice>;
  if (massLabelingEnabled && processingVisible) return <UiStack>
    <LabelingStudySettings workspaceId={workspaceId} onAccessDenied={clearAccess}
      onReadyChange={setLabelingSettingsReady} onSaved={() => setLabelingRefresh(value => value + 1)} />
    {data.capabilities.can_request_processing ? <WorkspaceAnalysisControls brandId={brandId} workspaceId={workspaceId}
      catalogVersion={`${data.profile?.id ?? "empty"}:${data.profile?.version ?? 0}`}
      disabled={!labelingSettingsReady}
      onCatalogAvailable={refreshAvailableCatalog} onAssociationsAvailable={setAssociationReceipt} signalHref={signalHref} /> : null}
    <StudyLabelingControls workspaceId={workspaceId} signalHref={signalHref}
      disabled={!labelingSettingsReady} refreshSignal={String(labelingRefresh)} onAccessDenied={clearAccess} />
    <ListeningQuestions refreshSignal={String(labelingRefresh)} workspaceId={workspaceId} onAccessDenied={clearAccess} />
    <ListeningCycle workspaceId={workspaceId} onAccessDenied={clearAccess} />
  </UiStack>;
  return (
    <UiStack>
      {processingVisible && mfpEnabled ? (
        <MfpFacetWorkspace
          workspaceId={workspaceId}
          dataHref={dataHref}
          signalHref={signalHref}
          onAccessDenied={clearAccess}
          onFacetsChanged={setFacetsReceipt}
        />
      ) : null}
      {processingVisible &&
      data.readiness.state !== "ready" &&
      (legacySearch || data.readiness.state === "awaiting_import") ? (
        <UiSheet>
          <UiSection>
            <UiStack>
              <div>
                <strong>{t(`readiness.${data.readiness.state}.title`)}</strong>
                <p>{t(`readiness.${data.readiness.state}.body`)}</p>
              </div>
              {data.readiness.next_action === "prepare_mentions" ? (
                <UiLinkButton href={`${dataHref}#corpus-readiness`}>{t("actions.viewReceived")}</UiLinkButton>
              ) : data.readiness.next_action === "import_mentions" ? (
                <UiLinkButton href={dataHref}>{t("actions.import")}</UiLinkButton>
              ) : null}
            </UiStack>
          </UiSection>
        </UiSheet>
      ) : null}
      {!canEdit ? <p role="status">{t("permissions.readOnly")}</p> : null}
      {data.topics.some((item) => item.origin === "manual" && item.lifecycle !== "archived") ? (
        <UiLinkButton href="#defined-interests">{t("consolidation.definedCatalogJump")}</UiLinkButton>
      ) : null}
      {mfpEnabled ? (
        <MfpDiscoveryAdoption
          workspaceId={workspaceId}
          canAdopt={data.capabilities.can_adopt}
          sources={data.topics.map((topic) => topic.source)}
          onAdopted={refresh}
          onAccessDenied={clearAccess}
        />
      ) : null}
      {consolidatedServing ? <p role="status">{t("consolidation.previousCatalogNotice")}</p> : null}
      <UiSheet>
        <UiSection actions={
            <UiButton
              variant="primary"
              disabled={!canEdit || busy !== null}
              onClick={() => {
                if (!canLeaveEditor()) return;
                setCreating(true);
                setSelectedKey(null);
                setEditor(emptyEditor());
                setTab("topics");
              }}
              type="button"
            >
              <Plus aria-hidden size={15} />
              {t("actions.create")}
            </UiButton>
        }>
          <UiStack>
            <UiTabs
              label={t("tabs.label")}
              value={tab}
              onChange={setTab}
              items={(["topics", "discovered", "archived"] as const).map((id) => ({
                id,
                label: t(`tabs.${id}`),
                panelId: "topic-panel",
              }))}
            />
            <UiLabeledInput
              label={t("search")}
              onChange={(event) => {
                setQuery(event);
                setDiscoveryLimit(20);
              }}
              placeholder={t("search")}
              value={query}
            />

          </UiStack>
        </UiSection>
      </UiSheet>
      {processingVisible ? (
        <WorkspaceAnalysisControls
          brandId={brandId}
          workspaceId={workspaceId}
          facetsReceipt={scopedFacetsReceipt}
          catalogVersion={`${data.profile?.id ?? "empty"}:${data.profile?.version ?? 0}`}
          suppressLegacyActions={consolidationGroupCount === null || consolidationGroupCount > 0}
          disabled={editorDirty || busy !== null}
          onCatalogAvailable={refreshAvailableCatalog}
          onAssociationsAvailable={setAssociationReceipt}
          signalHref={signalHref}
        />
      ) : null}
      {processingVisible && running ? (
        <div role="status">
          <UiStack>
            <span>
              {data.execution?.intent === "publish" ? t("progress.publishing") : t("progress.searching")}
            </span>
            <progress max="100" value={data.execution?.progress ?? 0} />
            <strong>{data.execution?.progress ?? 0}%</strong>
          </UiStack>
        </div>
      ) : null}
      {processingVisible && legacySearch && data.execution?.status === "failed" ? (
        <div role="alert">
          <UiStack>
            <strong>{t("errors.execution")}</strong>
            <span>{executionErrorMessage(t, data.execution.error_code)}</span>
          </UiStack>
        </div>
      ) : null}
      {feedback ? <p role="status">{feedback.text}</p> : null}
      <div role="tabpanel" aria-label={t(`tabs.${tab}`)} id="topic-panel">
        {tab === "discovered" ? (
          <UiSheet>
            <UiSection>
              <UiStack>
                <header>
                  <div>
                    <UiSection title={t("discovered.title")} />
                    <p>{t("discovered.body")}</p>
                  </div>
                  <span>{workspaceDiscoveries.length + visibleCandidates.length}</span>
                </header>
                {workspaceDiscoveries.length ? (
                  <>
                    <UiStack>
                      {workspaceDiscoveries.slice(0, discoveryLimit).map((topic) => (
                        <article key={topic.term_key}>
                          <div>
                            <span>
                              {t("origin.workspace_discovery")}· {t(`scopes.${topic.scope}`)}
                            </span>
                            <UiSection title={localizedSignalTopic(topic,locale).label} />
                            <p>{localizedSignalTopic(topic,locale).definition}</p>
                            {!topic.localization && <UiTag>{t.has("list.original") ? t("list.original") : sourceName("original")}</UiTag>}
                            <UiTag tone={topicStatusTone(topic)}> {topicStatusLabel(topic)}</UiTag>
                          </div>
                          <UiButton
                            variant="secondary"
                            disabled={busy !== null}
                            onClick={() => {
                              if (!canLeaveEditor()) return;
                              editTopic(topic);
                              setTab(topic.lifecycle === "archived" ? "archived" : "topics");
                            }}
                            type="button"
                          >
                            {t("discovered.editTopic")}
                          </UiButton>
                        </article>
                      ))}
                    </UiStack>
                    {workspaceDiscoveries.length > discoveryLimit ? (
                      <UiButton
                        variant="secondary"
                        onClick={() => setDiscoveryLimit((limit) => limit + 20)}
                        type="button"
                      >
                        {t("discovered.moreTopics")}
                      </UiButton>
                    ) : null}
                  </>
                ) : null}
                {visibleCandidates.length ? (
                  <UiStack>
                    {visibleCandidates.map((candidate) => (
                      <article key={candidate.candidate_key}>
                        <div>
                          <span>
                            {t(`origin.${candidate.origin}`)}·{" "}
                            {t("discovered.evidence", { count: candidate.evidence_count })}
                          </span>
                          <UiSection title={candidate.title} />
                          <p>{candidate.description}</p>
                          {candidate.evidence_source === "v2" && data.discovered.run_key ? (
                            <UiDisclosure title={t("discovered.openEvidence")}>
                              <TopicCandidateEvidence
                                endpoint={`/api/data-os/signal/${workspaceId}/topic-evaluation/full-evidence/candidates`}
                                runKey={data.discovered.run_key}
                                candidateKey={candidate.candidate_key}
                                collection="candidate"
                                t={tEvidence}
                              />
                            </UiDisclosure>
                          ) : (
                            <CandidateRules candidate={candidate} t={t} />
                          )}
                        </div>
                        {candidate.scope ? (
                          <p>
                            {t("fields.scope")}: {t(`scopes.${candidate.scope}`)}
                          </p>
                        ) : (
                          <UiSelectField
                            label={t("discovered.chooseScope")}
                            disabled={
                              !data.capabilities.can_adopt || candidate.used_as_topic || busy !== null
                            }
                            onChange={(event) =>
                              setCandidateScopes({
                                ...candidateScopes,
                                [candidate.candidate_key]: event as Topic["scope"],
                              })
                            }
                            value={candidateScopes[candidate.candidate_key] ?? ""}
                            options={[
                              { value: "", label: t("discovered.scopePlaceholder") },
                              ...SIGNAL_TOPIC_EDITOR_SCOPES_V1.map((scope) => ({
                                value: scope,
                                label: t(`scopes.${scope}`),
                              })),
                            ]}
                          />
                        )}
                        <UiButton
                          variant="secondary"
                          disabled={
                            !data.capabilities.can_adopt ||
                            candidate.used_as_topic ||
                            busy !== null ||
                            (!candidate.scope && !candidateScopes[candidate.candidate_key])
                          }
                          onClick={() => void adoptCandidate(candidate)}
                          type="button"
                        >
                          {candidate.used_as_topic ? (
                            <Check aria-hidden size={15} />
                          ) : (
                            <Plus aria-hidden size={15} />
                          )}
                          {candidate.used_as_topic ? t("discovered.used") : t("discovered.use")}
                        </UiButton>
                      </article>
                    ))}
                  </UiStack>
                ) : null}
                {!workspaceDiscoveries.length && !visibleCandidates.length ? (
                  <UiStack>
                    <strong>{t("discovered.empty")}</strong>
                    <p>{t("discovered.emptyBody")}</p>
                  </UiStack>
                ) : null}
              </UiStack>
            </UiSection>
          </UiSheet>
        ) : (
          <UiStack>
            <UiSheet as="aside" id="defined-interests">
              <UiSection>
                <UiStack>
                  <header>
                    <div>
                      <UiSection
                        title={
                          tab === "archived"
                            ? t("archived.title")
                            : foldPreviousCatalog
                              ? t("consolidation.definedCatalogTitle")
                              : consolidatedServing
                                ? t("consolidation.previousCatalogTitle")
                                : t("list.title")
                        }
                      />
                      <p>
                        {foldPreviousCatalog
                          ? t("consolidation.definedCatalogBody")
                          : consolidatedServing && tab !== "archived"
                            ? t("consolidation.previousCatalogBody")
                            : t("list.body")}
                      </p>
                    </div>
                    <span>{foldPreviousCatalog ? definedTopics.length : visibleTopics.length}</span>
                  </header>
                  {visibleTopics.length ? (
                    foldPreviousCatalog ? (
                      <>
                        {topicList(definedTopics)}
                        {previousTopics.length ? (
                          <UiDisclosure
                            title={t("consolidation.previousCatalogToggle", { count: previousTopics.length })}
                          >
                            {topicList(previousTopics)}
                          </UiDisclosure>
                        ) : null}
                      </>
                    ) : (
                      topicList(visibleTopics)
                    )
                  ) : (
                    <UiStack>
                      <strong>{t(tab === "archived" ? "archived.empty" : "list.empty")}</strong>
                    </UiStack>
                  )}
                </UiStack>
              </UiSection>
            </UiSheet>
            <UiSheet>
              <UiSection>
                <UiStack>
                  {creating || selected ? (
                    <>
                      <header>
                        <div>
                          <span>
                            {creating ? t("editor.newEyebrow") : t(`origin.${selected?.origin ?? "manual"}`)}
                          </span>
                          <UiSection title={creating ? t("editor.newTitle") : selected ? localizedSignalTopic(selected,locale).label : undefined}
                            description={!creating && selected?.localization ? localizedSignalTopic(selected,locale).definition : undefined} />
                          {!creating && selected?.source ? (
                            <p>
                              {selected.origin === "workspace_discovery"
                                ? t("editor.workspaceSource")
                                : t("editor.source", { candidate: selected.source.candidate_key })}
                            </p>
                          ) : null}
                        </div>
                        {!creating && selected ? (
                          <UiTag tone={topicStatusTone(selected)}> {topicStatusLabel(selected)}</UiTag>
                        ) : null}
                      </header>
                      <UiFieldset title={t("tabs.topics")} disabled={!canEdit || busy !== null}>
                        <UiLabeledInput
                          label={t("fields.name")}
                          maxLength={160}
                          onChange={(event) => setEditor({ ...editor, label: event })}
                          value={editor.label}
                        />
                        <UiLabeledInput
                          label={t(selectedIsDiscovery ? "editor.discoveredDefinition" : "fields.definition")}
                          maxLength={1500}
                          onChange={(event) => setEditor({ ...editor, definition: event })}
                          rows={4}
                          value={editor.definition}
                        />
                        <UiSelectField
                          disabled={!canEdit || busy !== null}
                          label={t(selectedIsDiscovery ? "editor.discoveredScope" : "fields.scope")}
                          onChange={(event) => setEditor({ ...editor, scope: event as Topic["scope"] })}
                          value={editor.scope}
                          options={[
                            ...SIGNAL_TOPIC_EDITOR_SCOPES_V1.map((scope) => ({
                              value: scope,
                              label: t(`scopes.${scope}`),
                            })),
                          ]}
                        />
                        <UiDisclosure open={mfpEnabled || undefined} title={t("advanced.title")}>
                          <UiStack>
                            <Toggle
                              disabled={!canEdit || busy !== null}
                              checked={editor.discovery_guidance}
                              onChange={(event) => setEditor({ ...editor, discovery_guidance: event })}
                              label={
                                <UiStack gap={2}>
                                  <span>{t("fields.discoveryGuidance")}</span>
                                  <span>{t("fields.discoveryGuidanceHelp")}</span>
                                </UiStack>
                              }
                            />
                            <LineField
                              label={t("fields.inclusion")}
                              onChange={(value) => setEditor({ ...editor, inclusion: value })}
                              value={editor.inclusion}
                            />
                            <LineField
                              label={t("fields.exclusion")}
                              onChange={(value) => setEditor({ ...editor, exclusion: value })}
                              value={editor.exclusion}
                            />
                            <LineField
                              label={t("fields.positive")}
                              onChange={(value) => setEditor({ ...editor, positive_examples: value })}
                              value={editor.positive_examples}
                            />
                            <LineField
                              label={t("fields.negative")}
                              onChange={(value) => setEditor({ ...editor, negative_examples: value })}
                              value={editor.negative_examples}
                            />
                          </UiStack>
                        </UiDisclosure>
                      </UiFieldset>
                      {editorDirty ? <p role="status">{t("unsaved.notice")}</p> : null}
                      <UiChipRow>
                        {creating ? (
                          <>
                            <UiButton
                              variant="primary"
                              disabled={
                                !canEdit || !editor.label.trim() || !editor.definition.trim() || busy !== null
                              }
                              onClick={() => void createTopic()}
                              type="button"
                            >
                              <Plus aria-hidden size={15} />
                              {t("actions.saveDraft")}
                            </UiButton>
                            <UiButton
                              variant="secondary"
                              disabled={busy !== null}
                              onClick={() => {
                                if (canLeaveEditor()) setCreating(false);
                              }}
                              type="button"
                            >
                              <X aria-hidden size={15} />
                              {t("actions.cancel")}
                            </UiButton>
                          </>
                        ) : selected ? (
                          <>
                            <UiButton
                              variant="secondary"
                              disabled={
                                !canEdit ||
                                busy !== null ||
                                !editorDirty ||
                                !editor.label.trim() ||
                                !editor.definition.trim()
                              }
                              onClick={() => void saveTopic()}
                              type="button"
                            >
                              <FloppyDisk aria-hidden size={15} />
                              {t("actions.save")}
                            </UiButton>
                            {selected.lifecycle === "archived" ? (
                              <>
                                {processingVisible &&
                                !selectedIsDiscovery &&
                                legacySearch &&
                                selected.status === "failed" ? (
                                  <UiButton
                                    variant="primary"
                                    disabled={!canEdit || busy !== null || Boolean(running) || editorDirty}
                                    onClick={() => {
                                      if (canExecute) void command("retry");
                                    }}
                                    type="button"
                                  >
                                    <ArrowClockwise aria-hidden size={15} />
                                    {t("actions.retry")}
                                  </UiButton>
                                ) : null}
                                <UiButton
                                  variant="secondary"
                                  disabled={!canEdit || busy !== null || Boolean(running) || editorDirty}
                                  onClick={() => void command("restore")}
                                  type="button"
                                >
                                  <ArrowClockwise aria-hidden size={15} />
                                  {t("actions.restore")}
                                </UiButton>
                              </>
                            ) : (
                              <>
                                {processingVisible && !selectedIsDiscovery && workspaceSearch ? (
                                  <UiButton
                                    variant="primary"
                                    disabled={
                                      !computation.canStart ||
                                      computation.submitting ||
                                      busy !== null ||
                                      editorDirty
                                    }
                                    onClick={() => void computation.start()}
                                    type="button"
                                  >
                                    <MagnifyingGlass aria-hidden size={15} />
                                    {t(
                                      computation.pending && !computation.data?.active_run
                                        ? "computation.recover"
                                        : "actions.search",
                                    )}
                                  </UiButton>
                                ) : !mfpEnabled &&
                                  processingVisible &&
                                  !selectedIsDiscovery &&
                                  selected.status !== "updating" &&
                                  (selected.status !== "in_signal" || !data.search_is_current) ? (
                                  <UiButton
                                    variant="primary"
                                    disabled={!canSearch || busy !== null || Boolean(running) || editorDirty}
                                    onClick={() =>
                                      void command(data.execution?.status === "failed" ? "retry" : "search")
                                    }
                                    type="button"
                                  >
                                    <MagnifyingGlass aria-hidden size={15} />
                                    {data.execution?.status === "failed"
                                      ? t("actions.retry")
                                      : t("actions.search")}
                                  </UiButton>
                                ) : null}
                                {processingVisible &&
                                legacySearch &&
                                selected.origin !== "workspace_discovery" &&
                                selected.status === "ready" &&
                                data.search_is_current ? (
                                  <UiButton
                                    variant="secondary"
                                    disabled={
                                      !canExecute ||
                                      busy !== null ||
                                      Boolean(running) ||
                                      !data.search_execution_id ||
                                      editorDirty ||
                                      hasUnsupportedSignalScope
                                    }
                                    onClick={() => void command("follow")}
                                    type="button"
                                  >
                                    <Check aria-hidden size={15} />
                                    {t("actions.follow")}
                                  </UiButton>
                                ) : null}
                                <UiButton
                                  variant="danger"
                                  disabled={!canEdit || busy !== null || editorDirty}
                                  onClick={() => void command("archive")}
                                  type="button"
                                >
                                  <Archive aria-hidden size={15} />
                                  {t("actions.archive")}
                                </UiButton>
                              </>
                            )}
                          </>
                        ) : null}
                        {!mfpEnabled && processingVisible && !creating && !selectedIsDiscovery ? (
                          <UiButton
                            variant="secondary"
                            disabled={computation.reading || computation.submitting}
                            onClick={() => void computation.read()}
                            type="button"
                          >
                            <ArrowClockwise aria-hidden size={15} />
                            {t("computation.refresh")}
                          </UiButton>
                        ) : null}
                      </UiChipRow>
                      {processingVisible && mfpEnabled && (creating || selected?.lifecycle !== "archived") ? (
                        <MfpMembershipControls
                          key={selectedKey ?? "new-concept"}
                          workspaceId={workspaceId}
                          concept={{
                            ...editorPayload(editor),
                            concept_key: selected?.term_key ?? "preview-definition",
                            definition_digest: selected?.definition_digest ?? `sha256:${"0".repeat(64)}`,
                          }}
                          dirty={Boolean(creating || editorDirty)}
                          canEdit={canEdit}
                          mentionHref=""
                          signalHref={signalHref}
                          onAccessDenied={clearAccess}
                          facetsReceipt={scopedFacetsReceipt}
                        />
                      ) : null}
                      {!mfpEnabled && requiresRecompute ? (
                        <div role="status">
                          <UiStack>
                            <strong>{t("editor.pendingTitle")}</strong>
                            <p>{t("editor.pendingBody")}</p>
                            {navigation?.processingHref ? (
                              <UiLinkButton href={navigation.processingHref}>{t("editor.pendingAction")}</UiLinkButton>
                            ) : null}
                            {signalHref ? (
                              <UiLinkButton href={signalHref}>{t("signalSelection.openSignal")}</UiLinkButton>
                            ) : null}
                          </UiStack>
                        </div>
                      ) : null}
                      {/* A mass-labeling discovery has no legacy selection generation. */}
                      {!mfpEnabled && !massLabelingEnabled &&
                      consolidatedServing === false &&
                      !creating &&
                      selected &&
                      selected.origin !== "manual" &&
                      (selected.origin === "workspace_discovery" || Boolean(navigation)) &&
                      selected.lifecycle !== "archived" ? (
                        <TopicSignalControls
                          workspaceId={workspaceId}
                          termKey={selected.term_key}
                          definitionRevision={selected.definition_revision}
                          definitionDigest={selected.definition_digest}
                          dirty={editorDirty}
                          disabled={busy !== null}
                          refreshKey={associationReceipt}
                          signalHref={signalHref}
                          onAccessDenied={clearAccess}
                        />
                      ) : null}
                      {!mfpEnabled &&
                      !creating &&
                      selected?.origin === "manual" &&
                      selected.lifecycle !== "archived" ? (
                        <DefinedInterestDecisionControls
                          actorId={actorId}
                          workspaceId={workspaceId}
                          termKey={selected.term_key}
                          dirty={editorDirty}
                          disabled={busy !== null || !canExecute}
                          onAccessDenied={clearAccess}
                        />
                      ) : null}
                      {!mfpEnabled &&
                      !creating &&
                      selected?.origin === "manual" &&
                      selected.lifecycle !== "archived" ? (
                        <DefinedInterestSignalControls
                          actorId={actorId}
                          workspaceId={workspaceId}
                          termKey={selected.term_key}
                          definitionDigest={selected.definition_digest}
                          dirty={editorDirty}
                          disabled={busy !== null}
                          signalHref={signalHref}
                          onAccessDenied={clearAccess}
                          legacyControl={
                            consolidatedServing === false && Boolean(navigation) ? (
                              <TopicSignalControls
                                workspaceId={workspaceId}
                                termKey={selected.term_key}
                                definitionRevision={selected.definition_revision}
                                definitionDigest={selected.definition_digest}
                                dirty={editorDirty}
                                disabled={busy !== null}
                                refreshKey={associationReceipt}
                                signalHref={signalHref}
                                onAccessDenied={clearAccess}
                              />
                            ) : null
                          }
                        />
                      ) : null}
                      {!mfpEnabled &&
                      processingVisible &&
                      !creating &&
                      !selectedIsDiscovery &&
                      computation.error ? (
                        <UiNotice tone="error">
                          {t(`computation.errors.${computationErrorKey(computation.error)}`)}
                        </UiNotice>
                      ) : null}
                      {processingVisible &&
                      !creating &&
                      !selectedIsDiscovery &&
                      workspaceSearch &&
                      computation.data ? (
                        <>
                          {computation.data.preflight.state !== "ready" ? (
                            <p role="status">
                              {t(`computation.preflight.${computation.data.preflight.state}`, {
                                count: computation.data.preflight.missing_prototypes ?? 0,
                              })}
                              {["missing_embeddings", "needs_preparation", "awaiting_import"].includes(
                                computation.data.preflight.state,
                              ) ? (
                                <>
                                  {" "}
                                  <UiLinkButton href={`${dataHref}#corpus-readiness`}>
                                    {t("actions.viewReceived")}
                                  </UiLinkButton>
                                </>
                              ) : null}
                            </p>
                          ) : (
                            <p>{t("computation.readyBody")}</p>
                          )}
                          {computation.data.active_run ? (
                            <div role="status">
                              <UiStack>
                                <span>
                                  {t("computation.progress", {
                                    done: computation.data.active_run.processed_roots,
                                    total: computation.data.active_run.denominator,
                                  })}
                                </span>
                                <progress max="100" value={computation.data.active_run.progress} />
                                <strong>{computation.data.active_run.progress}%</strong>
                              </UiStack>
                            </div>
                          ) : null}
                          {computation.data.latest_run?.status === "failed" ? (
                            <UiNotice tone="error">
                              {t(
                                `computation.errors.${computationErrorKey(computation.data.latest_run.error_code ?? "failed")}`,
                              )}
                            </UiNotice>
                          ) : null}
                        </>
                      ) : null}
                      {processingVisible &&
                      legacySearch &&
                      !creating &&
                      !selectedIsDiscovery &&
                      selected &&
                      selected.status === "ready" &&
                      hasUnsupportedSignalScope ? (
                        <p>{t("scopeNotice")}</p>
                      ) : null}
                      {processingVisible &&
                      legacySearch &&
                      !creating &&
                      !selectedIsDiscovery &&
                      selected &&
                      selected.lifecycle !== "archived" &&
                      selected.status !== "updating" &&
                      (selected.status !== "in_signal" || !data.search_is_current) &&
                      data.embedding_preflight.requires_paid_call ? (
                        <p>
                          {t("cost.notice", {
                            count: data.embedding_preflight.missing_inputs,
                          })}
                        </p>
                      ) : null}
                      {processingVisible &&
                      !creating &&
                      !selectedIsDiscovery &&
                      selected &&
                      workspaceSearch &&
                      computation.data?.latest_ready ? (
                        <UiSheet>
                          <UiSection>
                            <UiStack>
                              <header>
                                <div>
                                  <span>{t("computation.resultsEyebrow")}</span>
                                  <UiSection title={t("computation.resultsTitle")} />
                                  <p>{t("computation.resultsBody")}</p>
                                  <p>
                                    {t("computation.coverage", {
                                      roots: computation.data.latest_ready.denominator,
                                      chunks: computation.data.latest_ready.processed_chunks,
                                      pairs: computation.data.latest_ready.evaluated_topic_pairs,
                                      retained: computation.data.latest_ready.retained_candidate_pairs,
                                      omitted: computation.data.latest_ready.omitted_candidate_pairs,
                                    })}
                                  </p>
                                  {!computation.data.is_current || computation.data.active_run ? (
                                    <p role="status">{t("computation.previous")}</p>
                                  ) : null}
                                  {computation.error === "load" ? (
                                    <p role="status">{t("computation.freshnessUnknown")}</p>
                                  ) : null}
                                </div>
                              </header>
                              <UiStack>
                                {computation.results?.items.map((item) => (
                                  <article key={item.root_id}>
                                    <div>
                                      <UiStack>
                                        <span>{t("computation.candidate")}</span>
                                        <span>
                                          {t("computation.ranking", {
                                            score: formatScore(item.ranking_score, locale),
                                          })}
                                        </span>
                                        <span>
                                          {t("computation.similarity", {
                                            score: formatScore(item.semantic_score, locale),
                                          })}
                                        </span>
                                      </UiStack>
                                      <p>{item.text_excerpt}</p>
                                      <span>
                                        {t(
                                          item.scope_status === "unknown"
                                            ? "computation.scopeUnknown"
                                            : "computation.scopeAuthorized",
                                        )}
                                      </span>
                                      <p>
                                        <span>
                                          {t("computation.chunkEvidence", {
                                            index: item.evidence.best_chunk.chunk_index + 1,
                                            total: item.evidence.evaluated_chunk_count,
                                          })}
                                        </span>
                                      </p>
                                    </div>
                                    <span />
                                  </article>
                                ))}
                                {computation.resultsStatus === "loading" ? (
                                  <p role="status">{t("results.loading")}</p>
                                ) : null}
                                {computation.resultsStatus === "error" ? (
                                  <UiNotice tone="error">
                                    {t(
                                      computation.resultsErrorCode === "stale"
                                        ? "computation.evidenceStale"
                                        : "computation.resultsError",
                                    )}
                                  </UiNotice>
                                ) : null}
                                {computation.resultsStatus === "ready" &&
                                !computation.results?.items.length ? (
                                  <p>{t("computation.empty")}</p>
                                ) : null}
                              </UiStack>
                              {computation.results?.next_cursor || computation.resultsStatus === "error" ? (
                                <UiButton
                                  variant="secondary"
                                  disabled={computation.resultsStatus === "loading"}
                                  onClick={() =>
                                    void computation.readResults(computation.results?.next_cursor ?? null)
                                  }
                                  type="button"
                                >
                                  {t(
                                    computation.resultsStatus === "error"
                                      ? "computation.retryResults"
                                      : "computation.more",
                                  )}
                                </UiButton>
                              ) : null}
                            </UiStack>
                          </UiSection>
                        </UiSheet>
                      ) : processingVisible &&
                        legacySearch &&
                        !creating &&
                        selected &&
                        selected.origin !== "workspace_discovery" &&
                        data.search_execution_id ? (
                        <UiSheet>
                          <UiSection>
                            <UiStack>
                              <header>
                                <div>
                                  <span>{t("results.eyebrow")}</span>
                                  <UiSection title={t("results.title")} />
                                  <p>{t("results.body")}</p>
                                </div>
                                <nav aria-label={t("results.filters")}>
                                  {(["relevant", "doubt", "excluded"] as const).map((state) => (
                                    <UiButton
                                      aria-pressed={resultState === state}
                                      variant="secondary"
                                      key={state}
                                      onClick={() => setResultState(state)}
                                      type="button"
                                    >
                                      {t(`results.${state}`)}
                                      <span>{selected.counts[state]}</span>
                                    </UiButton>
                                  ))}
                                </nav>
                              </header>
                              <UiStack>
                                {resultsStatus === "loading" ? (
                                  <div role="status">
                                    <UiStack>
                                      <strong>{t("results.loading")}</strong>
                                    </UiStack>
                                  </div>
                                ) : resultsStatus === "error" ? (
                                  <div role="alert">
                                    <UiStack>
                                      <strong>{t("results.error")}</strong>
                                    </UiStack>
                                  </div>
                                ) : results.length ? (
                                  results.map((item) => (
                                    <article key={`${item.term_key}:${item.canonical_root_id}`}>
                                      <div>
                                        <UiStack>
                                          <span>{item.platform}</span>
                                          <time>
                                            {new Date(item.published_at).toLocaleDateString(locale)}
                                          </time>
                                          {item.semantic_score !== null ? (
                                            <span>{Math.round(item.semantic_score * 100)}%</span>
                                          ) : null}
                                        </UiStack>
                                        <p>{item.text}</p>
                                        <span>{t(`methods.${item.method}`)}</span>
                                      </div>
                                      <div>
                                        <UiButton
                                          aria-pressed={item.correction === "belongs"}
                                          variant={item.correction === "belongs" ? "primary" : "secondary"}
                                          disabled={!canEdit || busy !== null}
                                          onClick={() => void correct(item, "belongs")}
                                          type="button"
                                        >
                                          <Check aria-hidden size={14} />
                                          {t("results.belongs")}
                                        </UiButton>
                                        <UiButton
                                          aria-pressed={item.correction === "excluded"}
                                          variant={item.correction === "excluded" ? "primary" : "secondary"}
                                          disabled={!canEdit || busy !== null}
                                          onClick={() => void correct(item, "excluded")}
                                          type="button"
                                        >
                                          <X aria-hidden size={14} />
                                          {t("results.notBelongs")}
                                        </UiButton>
                                      </div>
                                    </article>
                                  ))
                                ) : (
                                  <UiStack>
                                    <strong>{t("results.empty")}</strong>
                                  </UiStack>
                                )}
                              </UiStack>
                            </UiStack>
                          </UiSection>
                        </UiSheet>
                      ) : processingVisible && !creating && !selectedIsDiscovery && selected ? (
                        <UiStack>
                          <MagnifyingGlass aria-hidden size={22} />
                          <div>
                            <strong>
                              {t(
                                workspaceSearch
                                  ? "computation.startTitle"
                                  : awaitingImport
                                    ? "readiness.awaiting_import.title"
                                    : "start.title",
                              )}
                            </strong>
                            <p>
                              {t(
                                workspaceSearch
                                  ? "computation.startBody"
                                  : awaitingImport
                                    ? "readiness.awaiting_import.body"
                                    : "start.body",
                              )}
                            </p>
                          </div>
                        </UiStack>
                      ) : null}
                    </>
                  ) : (
                    <UiStack>
                      <strong>{t("editor.select")}</strong>
                    </UiStack>
                  )}
                </UiStack>
              </UiSection>
            </UiSheet>
          </UiStack>
        )}
      </div>
      {processingVisible ? (
        <WorkspaceTopicConsolidationControls
          disabled={editorDirty || busy !== null}
          workspaceId={workspaceId}
          actorId={actorId}
          mentionsHref={`/signal/${encodeURIComponent(data.workspace.slug)}/mentions`}
          onCatalogAvailable={refreshAvailableCatalog}
          onGroupCount={setConsolidationGroupCount}
        />
      ) : null}
      <WorkspaceTopicConsolidationActivationControls
        disabled={editorDirty || busy !== null}
        signalHref={signalHref}
        workspaceId={workspaceId}
        onServingChange={setConsolidatedServing}
      />
    </UiStack>
  );
}

function LineField({
  label,
  onChange,
  value,
}: {
  label: string;
  onChange: (value: string) => void;
  value: string;
}) {
  return <UiLabeledInput label={label} onChange={(event) => onChange(event)} rows={3} value={value} />;
}
function formatScore(score: number, locale: string) {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 3, minimumFractionDigits: 3 }).format(score);
}
function computationErrorKey(code: string) {
  if (["forbidden", "workspace_topic_forbidden"].includes(code)) return "forbidden";
  if (["load", "request", "storage"].includes(code)) return code;
  if (
    [
      "workspace_topic_context_changed",
      "workspace_topic_inputs_changed",
      "workspace_topic_embedding_changed",
    ].includes(code)
  )
    return "changed";
  if (code === "workspace_topic_prototypes_missing") return "prototypes";
  return "failed";
}
function CandidateRules({ candidate, t }: { candidate: Candidate; t: ReturnType<typeof useTranslations> }) {
  if (!candidate.inclusion.length && !candidate.exclusion.length)
    return <p>{t("discovered.legacyEvidenceUnavailable")}</p>;
  return (
    <UiDisclosure title={t("discovered.openEvidence")}>
      {candidate.inclusion.length ? (
        <>
          <strong>{t("discovered.legacyExamples")}</strong>
          <ul>
            {candidate.inclusion.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </>
      ) : null}
      {candidate.exclusion.length ? (
        <>
          <strong>{t("discovered.legacyExclusions")}</strong>
          <ul>
            {candidate.exclusion.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </>
      ) : null}
    </UiDisclosure>
  );
}
async function deterministicKey(prefix: string, value: unknown) {
  const bytes = new TextEncoder().encode(`${prefix}:${stableClientJson(value)}`);
  const digest = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)))
    .map((item) => item.toString(16).padStart(2, "0"))
    .join("");
  return `topic-ui:${prefix}:${digest}`;
}
function stableClientJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableClientJson).join(",")}]`;
  if (value && typeof value === "object") return `{${Object.entries(value as Record<string, unknown>)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([name, item]) => `${JSON.stringify(name)}:${stableClientJson(item)}`).join(",")}}`;
  return JSON.stringify(value);
}
async function jsonRequest(url: string, method: string, body: unknown, idempotency: string | null,
  extraHeaders: Record<string, string> = {}) {
  const response = await fetch(url, { method, headers: { "Content-Type": "application/json",
    ...(idempotency ? { "Idempotency-Key": idempotency } : {}), ...extraHeaders }, body: JSON.stringify(body) });
  if ([401, 403, 404].includes(response.status)) throw new TopicRequestError("topic_catalog_forbidden");
  const payload = await response.json().catch(() => ({})) as { message?: string; error?: string };
  if (!response.ok) throw new TopicRequestError(payload.error ?? "unknown");
  return payload;
}
class TopicRequestError extends Error {
  constructor(readonly code: string) { super(code); }
}
function requestErrorMessage(t: ReturnType<typeof useTranslations>, error: unknown) {
  if (!(error instanceof TopicRequestError)) return t("errors.command");
  const known: Record<string, string> = {
    topic_catalog_busy: "busy",
    topic_population_not_available: "population",
    topic_population_watermark_missing: "population",
    topic_search_result_not_ready: "searchNotReady",
    topic_revision_conflict: "revision",
    topic_queue_unavailable: "queue",
    topic_catalog_forbidden: "forbidden",
    forbidden: "forbidden",
    topic_not_found: "notFound",
    topic_candidate_definition_invalid: "invalidCandidate",
    topic_embedding_cost_confirmation_required: "costConfirmation",
    topic_embedding_hard_cap_exceeded: "costExceeded",
    topic_signal_scope_unsupported: "scopeUnsupported",
    topic_embedding_preflight_failed: "preflight"
  };
  return t(`requestErrors.${known[error.code] ?? "unknown"}`);
}
function statusTone(status: Topic["status"]): "positive" | "warning" | "barrier" | "neutral" {
  if (status === "in_signal" || status === "ready") return "positive";
  if (status === "failed") return "barrier";
  if (status === "searching" || status === "updating") return "warning";
  return "neutral";
}
function executionErrorMessage(t: ReturnType<typeof useTranslations>, code: string | null) {
  if (code === "topic_mention_embeddings_incomplete" || code === "topic_definition_embedding_unavailable"
    || code === "topic_embedding_hard_cap_missing" || code === "topic_embedding_hard_cap_invalid"
    || code === "topic_embedding_outcome_unknown" || code === "topic_embedding_cost_confirmation_required"
    || code === "topic_embedding_hard_cap_exceeded" || code === "topic_embedding_pricing_changed"
    || code === "topic_embedding_estimate_changed" || code === "topic_definition_changed"
    || code === "topic_corrections_changed" || code === "topic_population_changed"
    || code === "topic_publication_source_is_incomplete"
    || code === "topic_signal_scope_unsupported"
    || code === "topic_queue_unavailable") {
    return t(`executionErrors.${code}`);
  }
  return t("executionErrors.unknown");
}

function TopicCatalog({items,selectedKey,busy,timeZone,onOpen,status,counts}:{
  items:Topic[];selectedKey:string|null;busy:boolean;timeZone:string;
  onOpen:(topic:Topic)=>boolean;status:(topic:Topic)=>React.ReactNode;counts?: (topic:Topic)=>string;
}) {
  const t=useTranslations("AdminWorkspace.topics.list");
  const locale=useLocale();
  const desktop=useDesktopWidth();
  const labels=useTranslations();
  const [page,setPage]=useState(0);
  const [open,setOpen]=useState<string>();
  const size=25;
  const offset=Math.max(0,Math.min(page,Math.ceil(items.length/size)-1))*size;
  const rows=items.slice(offset,offset+size);
  const shown=(topic:Topic)=>localizedSignalTopic(topic,locale);
  const expanded=(topic:Topic)=>open===topic.term_key && selectedKey===open;
  function toggle(topic:Topic){
    if(expanded(topic)) setOpen(undefined);
    else if(topic.term_key===selectedKey || onOpen(topic)) setOpen(topic.term_key);
  }
  const updated=(topic:Topic)=>formatSignalEvidenceDateV1(topic.updated_at,locale,timeZone);
  const original=(topic:Topic)=>!topic.localization && <UiTag>{t.has("original") ? t("original") : labels("SignalV2.cards.topics.original")}</UiTag>;
  function description(topic:Topic){
    const source=topic.localization?.original;
    const label=shown(topic);
    return [label.definition,source && (source.definition!==label.definition || source.name!==label.label)
      ? source.name+" · "+source.definition : null].filter(Boolean).join(" · ");
  }
  return <UiStack>
    {desktop ? <DataTable data={rows} label={t("title")} columns={[
      {id:"topic",header:labels("TopicsV4.topic"),cell:({row:{original:topic}})=><UiStack>
        <UiButton type="button" disabled={busy} variant="quiet" aria-expanded={expanded(topic)} onClick={()=>toggle(topic)}>{shown(topic).label}</UiButton>
        {original(topic)}
        {expanded(topic) && <p>{description(topic)}</p>}
      </UiStack>},
      {id:"status",header:labels("Controls.status"),cell:({row})=>status(row.original)},
      ...(counts?[{id:"count",header:labels("Controls.count"),cell:({row}:{row:{original:Topic}})=>counts(row.original)}]:[]),
      {id:"updated",header:t.has("date") ? t("date") : labels("UiSystem.charts.date"),cell:({row})=>updated(row.original)}
    ]}/> : <UiList label={t("title")} items={rows.map(topic=>({
      id:topic.term_key, title:shown(topic).label,disabled:busy,expanded:expanded(topic),onToggle:()=>toggle(topic),
      tag:<>{status(topic)}{original(topic)}</>,
      description:[t("updated",{date:updated(topic)}),counts?.(topic),expanded(topic)?description(topic):null].filter(Boolean).join(" · ")
    }))}/>}
    {items.length>size && <UiPageRange offset={offset} count={rows.length} total={items.length} busy={busy}
      previous={offset ? ()=>setPage(offset/size-1):undefined}
      next={offset+size<items.length ? ()=>setPage(offset/size+1):undefined}/>}
  </UiStack>;
}

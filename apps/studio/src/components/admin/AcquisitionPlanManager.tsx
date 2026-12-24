"use client";
import { isPrimaryBrandSlot } from "@/lib/data-os/workspace-acquisition-slot-view";
import {previewImport, workspaceToday} from "../../lib/data-os/workspace-import-preview";
import {UiFileDrop} from "../ui/UiFileDrop";
import {UiHiddenField} from "../ui/UiField";
import {UiPeriod} from "../ui/UiPeriod";
import {ConnectorStatus,type Slot as Capture} from "./ConnectorStatus";
import {startUpload, fileInFlight, activeTransfer, uploadInput, revokeUploads, watchUploads, type UploadSnapshot} from "../../lib/data-os/workspace-upload-session";
import {UiTable} from "../ui/UiTable";
import {UiLinkButton} from "../ui/UiButton";
import {UiHelp} from "../ui/primitives/surfaces";
import {ImportStep,ImportNumbers,ImportReceipt,importCount} from "./ImportReceipt";
import {SignalSourceIcon} from "../ui/SignalSourceIcon";
import {
  UiSheet,
  UiSection,
  UiStack,
  UiProperty,
  UiProperties,
  UiFieldset,
  UiFormGrid,
  UiDisclosure,
} from "../ui/UiSheet";
import { UiChipRow, UiTag } from "../ui/UiTag";
import { UiLabeledInput } from "../ui/UiField";
import { UiSkeleton } from "../ui/UiEmpty";
import { Radios, Toggle, UiSelectField } from "../ui/primitives/inputs";
import { Overlay } from "../ui/primitives/surfaces";
import { Button as UiButton } from "../ui/primitives/button";
import { statusTone } from "../admin/AdminWorkspacePrimitives";

import { UiReadingList } from "../ui/UiTable";
import { useDesktopWidth, useWideDetail } from "../ui/useUiIndexSelection";
import { UiMessage, UiNotice } from "../ui/UiFeedback";
import {
  ArrowsClockwise,
  BookmarkSimple,
  CheckCircle,
  ClockCounterClockwise,
  FileCsv,
  MagicWand,
  PencilSimple,
  Plug,
  Plus,
  Stack,
  Target,
  UploadSimple,
  UsersThree,
  WarningCircle,
} from "@phosphor-icons/react";
import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
  AdminFeedbackState,
  formatAdminDate,
  formatAdminNumber,
} from "@/components/admin/AdminWorkspacePrimitives";
import { WorkspaceTimezoneField } from "@/components/admin/WorkspaceTimezoneField";
import {
  canConfirmImportUpload,
  confirmWorkspaceImportUpload,
  isImportTerminal,
  pollWorkspaceImport,
  refreshAfterImportCompletion,
  replaceMonitoredImport,
  reportWorkspaceImportUploadFailure,
  shouldRefreshAfterImportSummary,
  type ImportTerminalCounts,
} from "@/lib/data-os/workspace-import-monitor";
import {
  acquisitionSlotActions,
  buildAcquisitionSlotViews,
  groupAcquisitionBlockers,
} from "@/lib/data-os/workspace-acquisition-slot-view";
import { buildAdminWorkspaceConnectorInput } from "@/lib/data-os/admin-workspace-source-contract";
import { DEFAULT_WORKSPACE_TIMEZONE, isIanaTimezone } from "@/lib/timezone-catalog";

type PlanSummary = {
  version: number;
  status: string;
  draft_revision: number;
  draft_digest: string;
  effective_from: string | null;
  brand_os_revision: number;
  blockers: string[];
};

type QuerySummary = {
  provider: "sentione";
  version: number;
  source_key: string;
  cadence: "manual" | "ad-hoc" | "daily" | "weekly" | "monthly";
  status: string;
  default_period: { start: string;end: string;timezone: string } | null;
  timezone: string;
  origin: "operator" | "legacy-query-pack" | "engine-generated";
  generation_state: "generated" | "generated_with_fallback";
  fallback: { used: boolean;reason: string | null } | null;
  review: { status: "pending" | "approved" | "rejected";reviewed_at: string | null };
};

type QueryGenerationPreflight = {
  readiness:"ready"|"blocked";blockers:string[];plan_version:number|null;
  required_slots:Array<{slot_key:string;scope:"primary_brand"|"category"|"competitor";
    label:string;state:"not_generated"|"generated"|"generated_with_fallback"}>;
  slot_count:number;maximum_provider_calls:number;
  provider:{key:string;model:string;pricing_version:string};
  limit_reference:string;
  runtime:{provider_configured:boolean};
};

type QueryDetail = {
  authored?:boolean;
  slot_key:string;query_version:number;query_text:string;status:string;
  origin:"operator"|"legacy-query-pack"|"engine-generated";
  generation_state:"generated"|"generated_with_fallback";
  validation_summary:{fallback_used:boolean;fallback_reason:string|null};
  lineage:{model:string|null;pipeline_version:string|null;generated_at:string|null};
  structured_terms:{include:string[];exclude:string[];aliases:string[]};
  cadence:string;default_period:{start:string;end:string;timezone:string}|null;
  review:{status:"pending"|"approved"|"rejected";reviewed_at:string|null};
  previous_query_text?:string|null;
};

type PlanSlot = {
  slot_key: string;
  scope: "primary_brand" | "competitor" | "category" | "reference";
  label: string;
  desired_state: "active" | "retired";
  plan_status: "current" | "draft" | "retired";
  plan_version: number;
  query_versions: QuerySummary[];
  blockers: string[];
  warnings: string[];
};

type ReferenceCandidate = {
  identity_key: string;
  label: string;
  decision: "include" | "exclude" | "revert" | "undecided";
};

type PlanPayload = {
  content_revisions_enabled?: boolean;
  contract_version: string;
  live_brand_os_revision: number;
  state: "missing" | "draft" | "ready" | "current" | "stale" | string;
  current_plan: PlanSummary | null;
  draft_plan: PlanSummary | null;
  slots: PlanSlot[];
  current_slots?: PlanSlot[];
  reference_candidates: ReferenceCandidate[];
  readiness: { ready_to_promote: boolean;ready_for_import:boolean;
    query_playbook_complete:boolean;blockers: string[];warnings:string[] };
};

type AcquisitionBriefContext = {
  contract_version:"signal-acquisition-brief-management-v1";
  status:"missing"|"sealed"|"stale";
  revision_token:string;
  values:{
    suggested_brand?:string;objective:string;purpose:string;market_country:string|null;countries:string[];languages:string[];
    default_capture_period:{start:string;end:string}|null;target_window_months:number|null;
    construction_mode:"exploratory"|"detection";include_knowledge_context:boolean;
  };
  options:{countries:Array<{code:string}>;languages:Array<{key:string;label:string}>;
    construction_modes:Array<"exploratory"|"detection">};
  knowledge_context:{available:boolean;source_count:number;included:boolean};
  timezone:string;blockers:string[];
};

type Connector = {
  source_key: string;
  source_contract_version: string;
  name: string;
  provider: string;
  source_type: string;
  connection_method: string;
  governance_readiness: string;
  status: string;
};

type SlotView = {
  slotKey: string;
  label: string;
  scope: PlanSlot["scope"];
  current: PlanSlot | null;
  draft: PlanSlot | null;
};

type ImportItem = {
  id: string;
  status: string;
  phase: string;
  source_file_name: string | null;
  source_key?: string;
  source_name?: string;
  resolved?:boolean;
  supersedes_import_batch_id: string | null;
  acquisition: {
    slot_key: string;
    query_version: number|null;
    query_evidence:{class:"provider_verified"|"operator_attested"|"unavailable";
      reason:"historical_export"|"provider_did_not_embed_query"|"source_context_unavailable"|"other"|null;
      attested_at:string|null};
    period: { start: string;end: string;timezone: string } | null;
  } | null;
  progress: {
    total?:number;records_processed: number;bytes_processed: number;bytes_total: number | null;percent: number | null;
  };
  final_counts: {
    record_count: number;included_count: number;excluded_count: number;duplicate_count: number;
  } | null;
  observed:{period:{start:string;end:string}|null;languages:string[];countries:string[];
    platforms:string[];warnings:string[]}|null;
  failure: { code: string;recoverable: boolean } | null;
  recovery?: { recoverable_from_storage: boolean };
  created_at: string;
  duplicate_of_import_id?: string | null;
};

type ImportSummaryCounts = { already_imported_count?: number; attempt_count: number; completed_count: number; failed_count: number;
  processing_count: number; uploading_count?: number; records: number; included: number; excluded: number;
  duplicates: number; last_import_at: string | null };
type ImportHistoryPayload = { imports: ImportItem[]; next_cursor: string | null;
  summary: { slots: Array<ImportSummaryCounts & { slot_key: string | null }>; totals: ImportSummaryCounts } };

type DrawerState =
  | { mode: "brief" }
  | { mode: "connector" }
  | { mode: "query";slot: SlotView }
  | { mode: "generate" }
  | { mode: "review";slot: SlotView;query: QuerySummary }
  | { mode: "import";slot: SlotView }
  | { mode: "history";slot: SlotView }
  | { mode: "promote" }
  | { mode: "discard"; draft: PlanSummary; key: ReturnType<typeof crypto.randomUUID> }
  | { mode: "reference";reference: ReferenceCandidate }
  | null;

export function AcquisitionPlanManager({
  brandName, processingHref,
  timezone,
  workspaceId,
  requestScope,
  surface,
  searchLinks,
  importsOnly = false,
  preparedSourceKeys,
  refreshRevision = 0,
  configurationRequest = 0,
  onAccessDenied,
  canProcess = true
}: {
  timezone: string;
  workspaceId: string;
  brandName?:string;
  processingHref?:string;
  requestScope?:string;
  surface?: "imports" | "searches";
  searchLinks?: {imports:string;briefs:string;connectors:boolean};
  importsOnly?: boolean;
  preparedSourceKeys?: string[];
  refreshRevision?: number;
  configurationRequest?: number;
  onAccessDenied?: () => void;
  canProcess?: boolean;
}) {
  const t = useTranslations("AdminWorkspace.data.acquisition");
  const spaces=useTranslations("SearchSpaces");
  const receiptsText=useTranslations("ImportReceipts");
  const common = useTranslations("AdminWorkspace");
  const locale = useLocale();
  const router = useRouter();
  const [plan,setPlan] = useState<PlanPayload | null>(null);
  const [brief,setBrief] = useState<AcquisitionBriefContext | null>(null);
  const [connectors,setConnectors] = useState<Connector[]>([]);
  const canConfigure = surface !== "imports" && ((!importsOnly && !searchLinks) || canProcess);
  const [configurationOpen,setShowConfiguration] = useState(!importsOnly);
  const showConfiguration = canConfigure && (surface === "searches" || configurationOpen);
  const [loading,setLoading] = useState(true);
  const [busy,setBusy] = useState<string | null>(null);
  const [error,setError] = useState<string | null>(null);
  const [drawer,setDrawer] = useState<DrawerState>(null);
  const [serverFiles,setRecent]=useState<ImportItem[]>([]);
  const [imports,setImports] = useState<ImportItem[] | null>(null);
  const [importResult,setImportResult] = useState<ImportItem | null>(null);
  const [importSummary, setImportSummary] = useState<ImportHistoryPayload["summary"] | null>(null);
  const [summaryError, setSummaryError] = useState(false);
  const [historyCursor, setHistoryCursor] = useState<string | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyRevision, setHistoryRevision] = useState(0);
  const [monitorImportId, setMonitorImportId] = useState<string | null>(null);
  const [monitorRevision, setMonitorRevision] = useState(0);
  const [localScope]=useState(()=>crypto.randomUUID());
  const scope=workspaceId+":"+(requestScope??localScope);
  const selectedTransfer=useRef<ReturnType<typeof startUpload>|null>(null);
  const [uploads,setUploads]=useState<UploadSnapshot[]>([]);
  useEffect(()=>watchUploads(scope,setUploads),[scope]);
  const receipts=uploads.map(row=>[row.key,row.id,row.state].join(":")).join(",");
  useEffect(()=>{if(receipts)setHistoryRevision(value=>value+1);},[receipts]);
  const [uploadTransferActive, setUploadTransferActive] = useState(false);
  const historyController = useRef<AbortController | null>(null);
  const historyHasMorePages = useRef(false);
  const summaryPrevious = useRef<ImportTerminalCounts | null>(null);
  const [generationPreflight,setGenerationPreflight] = useState<QueryGenerationPreflight | null>(null);
  const [generationSourceKey,setGenerationSourceKey] = useState("");
  const desktop = useDesktopWidth();
  const wideDetail = useWideDetail();
  const [preview, setPreview] = useState<{slot:string; version:number; text?:string; failed?:boolean} | null>(null);
  const [queryDetail,setQueryDetail] = useState<QueryDetail | null>(null);
  const requestRef = useRef<AbortController | null>(null);
  const previousRefreshRevision = useRef(refreshRevision);
  const live = useRef(true), revoked = useRef(false), deniedCallback = useRef(onAccessDenied);
  deniedCallback.current = onAccessDenied;
  const [accessDenied, setAccessDenied] = useState(false);
  const planConflict = spaces("planConflict"), briefConflict = spaces("briefConflict");
  const guardedFetch = useCallback(async (url:RequestInfo|URL, options?:RequestInit, transfer?:NonNullable<ReturnType<typeof startUpload>>) => {
    const withdrawn=()=>revoked.current || (transfer ? !transfer.valid() : !live.current);
    if (withdrawn()) throw new DOMException("Access withdrawn", "AbortError");
    const response = await fetch(url, options);
    if (withdrawn() || options?.signal?.aborted) throw new DOMException("Superseded", "AbortError");
    if ([401, 403, 404].includes(response.status)) {
      revoked.current = true; revokeUploads(scope); requestRef.current?.abort(); historyController.current?.abort();
      setPlan(null); setBrief(null); setConnectors([]); setDrawer(null); setImports(null); setImportResult(null); setImportSummary(null); setQueryDetail(null);
      setAccessDenied(true); deniedCallback.current?.();
      throw new DOMException("Access withdrawn", "AbortError");
    }
    if (response.status === 409 && /\/acquisition-plan(?:\/(?:brief|promote))?$/.test(String(url))) {
      const payload = await response.json().catch(() => null);
      if (withdrawn() || options?.signal?.aborted) throw new DOMException("Superseded", "AbortError");
      const code = typeof payload?.error === "string" ? payload.error : "";
      const version = ["draft_cas_conflict", "current_plan_version_conflict", "brand_os_revision_conflict", "draft_authority_stale"].includes(code);
      const brief = String(url).endsWith("/brief") || code.startsWith("acquisition_brief_");
      throw new Error(brief && !version ? briefConflict : planConflict);
    }
    return response;
  }, [scope,planConflict,briefConflict]);
  const scopedFetch=useCallback<typeof fetch>((url,options)=>guardedFetch(url,options),[guardedFetch]);
  const postJson = useCallback(<T,>(url: string, body: unknown, key = crypto.randomUUID(),send=scopedFetch) => requestJson<T>(url, body, key, send), [scopedFetch]);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  const planLoadError = t("errors.load"), sourceLoadError = t("errors.sources"), briefLoadError = t("errors.briefLoad"), statusReadError = t("errors.statusRead");

  const loadState = useCallback(async (quiet = false) => {
    setPreview(null);
    requestRef.current?.abort();
    const controller = new AbortController();
    requestRef.current = controller;
    if (!quiet) setLoading(true);
    if (!quiet) setError(null);
    try {
      const [planResponse,sourceResponse] = await Promise.all([
        scopedFetch(`/api/data-os/signal/${workspaceId}/acquisition-plan`,{
          cache: "no-store",signal: controller.signal
        }),
        scopedFetch(`/api/data-os/signal/${workspaceId}/sources`,{
          cache: "no-store",signal: controller.signal
        })
      ]);
      const planPayload = await planResponse.json() as PlanPayload & { message?: string };
      const sourcePayload = await sourceResponse.json() as { sources?: Connector[];message?: string };
      if (!planResponse.ok) throw new Error(planPayload.message ?? planLoadError);
      if (!sourceResponse.ok) throw new Error(sourcePayload.message ?? sourceLoadError);
      if (controller.signal.aborted || revoked.current) return;
      setPlan(planPayload);
      setConnectors((sourcePayload.sources ?? []).filter((source) => (
        source.source_contract_version === "signal-data-source-connector-v1"
      )));
      if(canConfigure && planPayload.draft_plan){
        const briefResponse=await scopedFetch(`/api/data-os/signal/${workspaceId}/acquisition-plan/brief`,{
          cache:"no-store",signal:controller.signal
        });
        const briefPayload=await briefResponse.json() as AcquisitionBriefContext&{message?:string};
        if(!briefResponse.ok)throw new Error(briefPayload.message??briefLoadError);
        if (controller.signal.aborted || revoked.current) return;
        setBrief(briefPayload);
      }else setBrief(null);
    } catch (loadError) {
      if (!isAbort(loadError)) setError(message(loadError,planLoadError));
    } finally {
      if (!quiet) setLoading(false);
    }
  },[canConfigure,planLoadError,sourceLoadError,briefLoadError,scopedFetch,workspaceId]);

  useEffect(() => {
    void loadState();
  return () => { requestRef.current?.abort(); };
  },[loadState]);

  // Screens without an authenticated continuity scope never share transfers.
  useEffect(()=>()=>{if(!requestScope)revokeUploads(scope);},[scope,requestScope]);

  useEffect(() => {
    if (previousRefreshRevision.current === refreshRevision) return;
    previousRefreshRevision.current = refreshRevision;
    void loadState(true); setHistoryRevision((value) => value + 1);
  }, [loadState, refreshRevision]);

  useEffect(() => { if (canConfigure && configurationRequest > 0) setShowConfiguration(true); }, [canConfigure, configurationRequest]);

  const importEndpoint = `/api/data-os/signal/${workspaceId}/acquisition-plan/imports`;
  const historySlot = drawer?.mode === "history" ? drawer.slot.slotKey : null;

  useEffect(() => {
    if (surface === "searches" && !searchLinks) return;
    const controller = new AbortController(); let timer: number | null = null;
    const load = async () => {
      try {
        const response = await scopedFetch(`${importEndpoint}?limit=${surface==="imports"?50:1}`, { cache: "no-store", signal: controller.signal });
        if (!response.ok) throw new Error();
        const payload = await response.json() as ImportHistoryPayload;
        if (controller.signal.aborted) return;
        if(surface==="imports")setRecent(payload.imports??[]);
        setImportSummary(payload.summary); setSummaryError(false);
        const next = payload.summary.totals;
        const refreshPage = shouldRefreshAfterImportSummary(summaryPrevious.current, next);
        summaryPrevious.current = { completed_count: next.completed_count, failed_count: next.failed_count,
          already_imported_count: next.already_imported_count };
        if (refreshPage) router.refresh();
        if (payload.summary.totals.processing_count + (payload.summary.totals.uploading_count ?? 0) > 0)
          timer = window.setTimeout(() => void load(), 2_500);
      } catch { if (!controller.signal.aborted) setSummaryError(true); }
    };
    void load();
    return () => { controller.abort(); if (timer !== null) window.clearTimeout(timer); };
  }, [historyRevision, importEndpoint, router, scopedFetch, surface,searchLinks]);

  useEffect(() => {
    if (!historySlot) return;
    const controller = new AbortController(); let timer: number | null = null;
    historyController.current = controller; historyHasMorePages.current = false;
    setHistoryLoading(true);
    const load = async () => {
      try {
        const params = new URLSearchParams({ slot_key: historySlot, limit: "50" });
        const response = await scopedFetch(`${importEndpoint}?${params}`, { cache: "no-store", signal: controller.signal });
        const payload = await response.json() as ImportHistoryPayload;
        if (!response.ok) throw new Error(t("errors.history"));
        if (controller.signal.aborted) return;
        setImports((current) => mergeHistory(current, payload.imports));
        if (!historyHasMorePages.current) setHistoryCursor(payload.next_cursor);
        setHistoryLoading(false);
        if (payload.summary.totals.processing_count + (payload.summary.totals.uploading_count ?? 0) > 0)
          timer = window.setTimeout(() => void load(), 2_500);
      } catch (failure) { if (!controller.signal.aborted) { setHistoryLoading(false); setError(message(failure, t("errors.history"))); } }
    };
    void load();
    return () => { controller.abort(); if (timer !== null) window.clearTimeout(timer); };
  }, [historySlot, historyRevision, importEndpoint, scopedFetch, t]);

  useEffect(() => {
    if (drawer?.mode !== "import" || !monitorImportId) return;
    const controller = new AbortController();
    void pollWorkspaceImport<ImportItem>({ transport: scopedFetch, url: `${importEndpoint}/${monitorImportId}`, importId: monitorImportId,
      signal: controller.signal, onProgress: (next) => setImportResult((current) => replaceMonitoredImport(current, next)) })
      .then(async (terminal) => {
        if (controller.signal.aborted) return;
        setHistoryRevision((value) => value + 1);
        await refreshAfterImportCompletion({ signal: controller.signal, refreshState: () => loadState(true), refreshPage: () => {
          setMonitorImportId((current) => current === terminal.id ? null : current);
          router.refresh();
        } });
      }).catch(() => { if (!controller.signal.aborted) setError(statusReadError); });
    return () => controller.abort();
  }, [drawer?.mode, monitorImportId, monitorRevision, importEndpoint, loadState, router, scopedFetch, statusReadError]);

  const slotViews = useMemo(() => buildSlotViews(plan?.slots ?? [], plan?.current_slots)
    .map(slot=>isPrimaryBrandSlot(slot.scope) && brandName ? {...slot,label:brandName}
      : slot.scope==="category" && /^category$/i.test(slot.label.trim()) ? {...slot,label:t("scopes.category")} : slot),
    [plan?.slots, plan?.current_slots,brandName,t]);
  const activeConnectors = useMemo(
    () => connectors.filter((source) => source.status === "active" && (!preparedSourceKeys || preparedSourceKeys.includes(source.source_key))),
    [connectors, preparedSourceKeys]
  );

  // Only the list receives provisional rows. History actions always use API receipts.
  const pending=uploads.filter(row=>row.state==="sending"||row.state==="confirming"||
    (row.state==="error" && !serverFiles.some(file=>file.id===row.id)));
  const recent=[
    ...pending.map(row=>({
      id:row.key,source_file_name:row.name,acquisition:{slot_key:row.slot},
      phase:"uploading",status:row.state==="error"?"failed":"queued",
      failure:row.state==="error"?{code:"upload_transport_failed"}:null,
      progress:{percent:row.percent,records_processed:0,total:row.total},final_counts:null
    })),
    ...serverFiles.filter(file=>!pending.some(row=>row.id===file.id)).map(file=>({
      ...file,progress:{...file.progress,total:uploads.find(row=>row.id===file.id)?.total}
    }))
  ];
  const initialSlot=useRef(false);
  useEffect(()=>{
    if(surface!=="imports"||initialSlot.current||!plan?.readiness.ready_for_import||!activeConnectors.length)return;
    const key=new URLSearchParams(location.search).get("slot");
    const slot=slotViews.find(row=>row.slotKey===key&&row.current?.desired_state==="active");
    initialSlot.current=true;
    if(slot)setDrawer({mode:"import",slot});
  },[surface,slotViews,plan,activeConnectors]);
  const closeDrawer = () => {
    if (busy && busy!=="import") return;
    if (busy==="import") setBusy(null);
    selectedTransfer.current=null;
    setUploadTransferActive(false);
    setDrawer(null);
    setImports(null);
    setImportResult(null);
    setMonitorImportId(null);
    setGenerationPreflight(null);
    setQueryDetail(null);
    setError(null);
  };

  const reconcile = async () => {
    setBusy("reconcile");setError(null);
    try {
      const result = await postJson<PlanPayload>(
        `/api/data-os/signal/${workspaceId}/acquisition-plan`,
        {
          expected_current_version: plan?.current_plan?.version ?? null,
          expected_brand_os_revision: plan?.live_brand_os_revision ?? null
        }
      );
      setPlan(result);
      return result;
    } catch (operationError) {
      setError(message(operationError,t("errors.reconcile")));
      return null;
    } finally { setBusy(null); }
  };

  const openQuery = async (slot: SlotView) => {
    if (plan?.draft_plan && slot.draft) {
      setDrawer({ mode: "query",slot });
      return;
    }
    const next = await reconcile();
    const nextSlot = buildSlotViews(next?.slots ?? []).find((item) => item.slotKey===slot.slotKey);
    if (nextSlot?.draft) setDrawer({ mode: "query",slot: nextSlot });
  };

  const loadGenerationPreflight = async (sourceKey=generationSourceKey) => {
    if(!sourceKey)return;
    setBusy("generation-preflight");setError(null);
    try{
      const params=new URLSearchParams({source_key:sourceKey});
      const response=await scopedFetch(`/api/data-os/signal/${workspaceId}/acquisition-plan/query-generation?${params}`,{cache:"no-store"});
      const payload=await response.json() as QueryGenerationPreflight&{message?:string};
      if(!response.ok)throw new Error(payload.message??t("errors.generationPreflight"));
      setGenerationPreflight(payload);
    }catch(operationError){setError(message(operationError,t("errors.generationPreflight")));}
    finally{setBusy(null);}
  };

  const openGeneration = async () => {
    if (!canProcess) return;
    let next=plan;
    if(!plan?.draft_plan)next=await reconcile();
    if(!next?.draft_plan)return;
    const sourceKey=activeConnectors[0]?.source_key??"";
    setGenerationSourceKey(sourceKey);setGenerationPreflight(null);
    setError(null);setDrawer({mode:"generate"});
    if(sourceKey)window.setTimeout(()=>void loadGenerationPreflight(sourceKey),0);
  };

  const loadBrief = async () => {
    const response=await scopedFetch(`/api/data-os/signal/${workspaceId}/acquisition-plan/brief`,{cache:"no-store"});
    const payload=await response.json() as AcquisitionBriefContext&{message?:string};
    if(!response.ok)throw new Error(payload.message??t("errors.briefLoad"));
    setBrief(payload);return payload;
  };

  const openBrief = async () => {
    setBusy("brief-load");setError(null);
    try{
      if (brief?.options.countries.length === 0) { setDrawer({mode:"brief"}); return; }
      let next=plan;
      if(!next?.draft_plan)next=await reconcile();
      if(!next?.draft_plan)return;
      await loadBrief();setDrawer({mode:"brief"});
    }catch(operationError){setError(message(operationError,t("errors.briefLoad")));}
    finally{setBusy(null);}
  };

  const saveBrief = async (form:FormData) => {
    if (!brief?.options.countries.length) return;
    const start=String(form.get("period_start")??"");
    const end=String(form.get("period_end")??"");
    if((start&&!end)||(!start&&end)||start>end){setError(t("errors.periodPair"));return;}
    setBusy("brief");setError(null);
    try{
      const result=await postJson<AcquisitionBriefContext>(
        `/api/data-os/signal/${workspaceId}/acquisition-plan/brief`,{
          revision_token:brief.revision_token,
          objective:String(form.get("objective")??""),purpose:String(form.get("purpose")??""),
          market_country:String(form.get("market_country")??"")||null,
          countries:form.getAll("countries").map(String),languages:form.getAll("languages").map(String),
          default_capture_period:start&&end?{start,end}:null,
          target_window_months:Number(form.get("target_window_months")??12),
          construction_mode:String(form.get("construction_mode")??"exploratory"),
          include_knowledge_context:form.get("include_knowledge_context")==="on"
        }
      );
      setBrief(result);await loadState(true);router.refresh();
      const sourceKey=activeConnectors[0]?.source_key??"";
      if(sourceKey){
        setGenerationSourceKey(sourceKey);
        setDrawer({mode:"generate"});
        window.setTimeout(()=>void loadGenerationPreflight(sourceKey),0);
      }else setDrawer(null);
    }catch(operationError){setError(message(operationError,t("errors.briefSave")));}
    finally{setBusy(null);}
  };

  const generateQueries = async () => {
    if (!canProcess) return;
    if(!generationPreflight?.runtime.provider_configured||generationPreflight.readiness!=="ready")return;
    setBusy("generate");setError(null);
    try{
      await postJson(`/api/data-os/signal/${workspaceId}/acquisition-plan/query-generation`,{
        source_key:generationSourceKey,limit_reference:generationPreflight.limit_reference
      });
      setDrawer(null);setGenerationPreflight(null);
      await loadState(true);router.refresh();
    }catch(operationError){setError(message(operationError,t("errors.generate")));}
    finally{setBusy(null);}
  };

  // Query text is private. Only request the chosen version through its management route.
  const viewQuery = async (slot: string, version: number) => {
    if (preview?.slot === slot && preview.version === version && !preview.failed) return setPreview(null);
    const request = {slot, version};
    setPreview(request);
    try {
      const response = await scopedFetch(`/api/data-os/signal/${workspaceId}/acquisition-plan/slots/${encodeURIComponent(slot)}/query-versions/${version}`, {cache:"no-store"});
      const value = await response.json() as QueryDetail;
      if (!response.ok || value.slot_key !== slot || value.query_version !== version || typeof value.query_text !== "string") throw Error();
      setPreview(s => s === request ? {...request, text: value.query_text} : s);
    } catch {
      setPreview(s => s === request ? {...request, failed:true} : s);
    }
  };

  const openReview = async (slot:SlotView,query:QuerySummary) => {
    setDrawer({mode:"review",slot,query});setQueryDetail(null);setBusy("review-detail");setError(null);
    try{
      const path=(version:number)=>`/api/data-os/signal/${workspaceId}/acquisition-plan/slots/${encodeURIComponent(slot.slotKey)}/query-versions/${version}`;
      const previous=activeQuery(slot.current);
      const [detailResponse,previousResponse]=await Promise.all([
        scopedFetch(path(query.version),{cache:"no-store"}),
        previous&&previous.version!==query.version?scopedFetch(path(previous.version),{cache:"no-store"}):Promise.resolve(null)
      ]);
      const detail=await detailResponse.json() as QueryDetail&{message?:string};
      if(!detailResponse.ok)throw new Error(detail.message??t("errors.queryDetail"));
      let previousText:string|null=null;
      if(previousResponse?.ok){const prior=await previousResponse.json() as QueryDetail;previousText=prior.query_text;}
      setQueryDetail({...detail,previous_query_text:previousText});
    }catch(operationError){setError(message(operationError,t("errors.queryDetail")));}
    finally{setBusy(null);}
  };

  const reviewQuery = async (slot:SlotView,query:QuerySummary,form:FormData) => {
    setBusy("review-query");setError(null);
    try{
      await postJson(`/api/data-os/signal/${workspaceId}/acquisition-plan/slots/${encodeURIComponent(slot.slotKey)}/query-versions/${query.version}`,{
        decision:String(form.get("decision")??"approved"),evidence:String(form.get("evidence")??"")
      });
      setDrawer(null);setQueryDetail(null);
      const decision=form.get("decision")==="rejected"?"rejected" as const:"approved" as const;
      setPlan(previous=>previous && {...previous,slots:previous.slots.map(item=>
        item.slot_key!==slot.slotKey?item:{...item,query_versions:item.query_versions.map(candidate=>
          candidate.version!==query.version?candidate:{...candidate,review:{...candidate.review,status:decision}})})});
      await loadState(true);
    }catch(operationError){setError(message(operationError,t("errors.review")));}
    finally{setBusy(null);}
  };

  const createConnector = async (form: FormData) => {
    setBusy("connector");setError(null);
    try {
      await postJson(`/api/data-os/signal/${workspaceId}/sources`,buildAdminWorkspaceConnectorInput({
        name: String(form.get("name") ?? ""),provider: "sentione"
      }));
      setDrawer(null);
      await loadState(true);
      router.refresh();
    } catch (operationError) {
      setError(message(operationError,t("errors.connector")));
    } finally { setBusy(null); }
  };

  const saveQuery = async (slot: SlotView,form: FormData) => {
    const start = String(form.get("period_start") ?? "");
    const end = String(form.get("period_end") ?? "");
    if ((start && !end) || (!start && end)) {
      setError(t("errors.periodPair"));
      return;
    }
    setBusy("query");setError(null);
    try {
      await postJson(
        `/api/data-os/signal/${workspaceId}/acquisition-plan/slots/${encodeURIComponent(slot.slotKey)}/query-versions`,
        {
          source_key: String(form.get("source_key") ?? ""),
          provider: "sentione",
          provider_syntax_version: "sentione-query-v1",
          provider_schema_version: "sentione-csv-47-v1",
          query_text: String(form.get("query_text") ?? ""),
          structured_terms: {
            include: termList(form.get("include_terms")),
            exclude: termList(form.get("exclude_terms")),
            aliases: termList(form.get("aliases"))
          },
          cadence: String(form.get("cadence") ?? "manual"),
          default_period: start && end ? { start,end,timezone } : null
        }
      );
      setDrawer(null);
      await loadState(true);
      router.refresh();
    } catch (operationError) {
      setError(message(operationError,t("errors.query")));
    } finally { setBusy(null); }
  };

  const registerExecutedQuery = async (slot:SlotView) => {
    setBusy("query-draft");setError(null);
    try{
      let target=slot;
      if(!plan?.draft_plan){
        const next=await postJson<PlanPayload>(
          `/api/data-os/signal/${workspaceId}/acquisition-plan`,{
            expected_current_version:plan?.current_plan?.version??null,
            expected_brand_os_revision:plan?.current_plan?.brand_os_revision??null
          });
        setPlan(next);
        target=buildSlotViews(next.slots).find((candidate)=>candidate.slotKey===slot.slotKey)??slot;
      }
      setQueryDetail(null);setDrawer({mode:"query",slot:target});
    }catch(operationError){setError(message(operationError,t("errors.query")));}
    finally{setBusy(null);}
  };

  const discard = async ({draft,key}: Extract<DrawerState,{mode:"discard"}>) => {
    setBusy("discard");setError(null);
    try {
      await postJson(`/api/data-os/signal/${workspaceId}/acquisition-plan`, {
        action: "discard",
        expected_draft_version: draft.version,
        expected_draft_revision: draft.draft_revision,
        expected_draft_digest: draft.draft_digest,
      },key);
      setDrawer(null);
      await loadState(true);
      router.refresh();
    } catch (failure) {
      setError(failure instanceof Error && failure.message===planConflict ? planConflict : spaces("discardError"));
    } finally { setBusy(null); }
  };

  const promote = async (form: FormData) => {
    if (!plan?.draft_plan) return;
    setBusy("promote");setError(null);
    try {
      await postJson(`/api/data-os/signal/${workspaceId}/acquisition-plan/promote`,{
        expected_draft_version: plan.draft_plan.version,
        expected_draft_revision: plan.draft_plan.draft_revision,
        expected_draft_digest: plan.draft_plan.draft_digest,
        effective_from: new Date().toISOString(),
        evidence: String(form.get("evidence") ?? "")
      });
      setDrawer(null);
      await loadState(true);
      router.refresh();
    } catch (operationError) {
      setError(message(operationError,t("errors.promote")));
    } finally { setBusy(null); }
  };

  const decideReference = async (reference: ReferenceCandidate,form: FormData) => {
    setBusy("reference");setError(null);
    try {
      await postJson(`/api/data-os/signal/${workspaceId}/acquisition-plan/reference-decisions`,{
        identity_key: reference.identity_key,
        action: String(form.get("action") ?? "include"),
        evidence: String(form.get("evidence") ?? ""),
        effective_from: new Date().toISOString()
      });
      await postJson<PlanPayload>(`/api/data-os/signal/${workspaceId}/acquisition-plan`,{
        expected_current_version: plan?.current_plan?.version ?? null,
        expected_brand_os_revision:
          plan?.draft_plan?.brand_os_revision ?? plan?.current_plan?.brand_os_revision ?? null
      });
      setDrawer(null);
      await loadState(true);
    } catch (operationError) {
      setError(message(operationError,t("errors.reference")));
    } finally { setBusy(null); }
  };

  const importCsv = async (slot: SlotView,form: FormData) => {
    const file = form.get("file");
    if (!(file instanceof File) || file.size===0) {
      setError(t("errors.fileRequired"));return;
    }
    const start=String(form.get("period_start")??"");
    const end=String(form.get("period_end")??"");
    if (!start || !end || start>end) { setError(t("errors.period"));return; }
    const fileTimezone=String(form.get("timezone")??"").trim();
    try {
      if (!fileTimezone) throw new RangeError("Empty time zone");
      new Intl.DateTimeFormat("en-US", { timeZone: fileTimezone });
    } catch {
      setError(t("importFailures.source_timezone_invalid"));return;
    }
    const sourceKey=String(form.get("source_key")??"");
    const evidenceClass=String(form.get("query_evidence_class")??"");
    // Choosing how the file relates to its query is the statement: no box is ticked on top of it.
    const queryRef=String(form.get("query_ref")??"");
    const [querySourceKey,queryVersionRaw]=queryRef.split(":");
    const queryVersion=Number(queryVersionRaw);
    const unavailableReason=String(form.get("unavailable_reason")??"historical_export") as
      "historical_export"|"provider_did_not_embed_query"|"source_context_unavailable"|"other";
    const queryEvidence=evidenceClass==="operator_attested"
      ? {class:"operator_attested" as const,query_version:queryVersion,reason:null,
          operator_confirmed:true as const}
      : {class:"unavailable" as const,query_version:null,
          reason:unavailableReason,
          operator_confirmed:true as const};
    if(evidenceClass==="operator_attested"
      && (!Number.isSafeInteger(queryVersion)||queryVersion<1||querySourceKey!==sourceKey)){
      setError(t("errors.queryEvidence"));return;
    }
    const key=crypto.randomUUID();
    const input=uploadInput(key,slot.slotKey,file,form);
    const job=startUpload(scope,input);
    if(!job)return;
    const {total}=input;
    setBusy("import");setError(null);setImportResult(null);
    let pollingUrl:string|null=null;
    let trackedImportId: string | null = null;
    let transferComplete = false;
    setUploadTransferActive(true);
    setMonitorImportId(null);
    selectedTransfer.current=job;
    const selected=()=>job.valid() && live.current && selectedTransfer.current===job;
    const transport:typeof fetch=(url,options)=>guardedFetch(url,options,job);
    const uploadCancelled={get current(){return job.cancelled;}};
    try {
      const compressed=/\.csv\.gz$/iu.test(file.name);
      const created=await postJson<ImportCreatePayload>(
        `/api/data-os/signal/${workspaceId}/acquisition-plan/imports`,{
          source_key:sourceKey,slot_key:slot.slotKey,query_evidence:queryEvidence,
          period:{start,end,timezone:fileTimezone},file_name:file.name,file_size_bytes:file.size,
          content_type:compressed?"application/gzip":file.type||"text/csv",supersedes_import_key:null,
          content_revision_mode:form.get("content_revision_mode") === "revise_existing" ? "revise_existing" : "append_only"
        },key,transport
      );
      pollingUrl=created.polling_url;
      trackedImportId=created.import.id;
      job.update({id:created.import.id});
      if(selected())setImportResult({...created.import,progress:{...created.import.progress,total}});
      if(uploadCancelled.current)throw new DOMException("Upload aborted","AbortError");
      if(created.upload)await uploadMultipart(file,created.upload,percent=>{
        job.update({percent});
        if(selected())setImportResult(current=>current?.id===created.import.id
          ? {...current,progress:{...current.progress,percent}} : current);
      },job.request,()=>job.cancelled);
      if(uploadCancelled.current)throw new DOMException("Upload aborted","AbortError");
      transferComplete=true;
      job.update({state:"confirming"});
      if(selected())setUploadTransferActive(false);
      const finalized=await confirmWorkspaceImportUpload<ImportItem>({transport,url:created.polling_url,importId:created.import.id});
      job.update({state:"sent"});
      if(selected()){
        setImportResult(current=>replaceMonitoredImport(current,finalized));
        setMonitorImportId(created.import.id);
      }
    } catch (operationError) {
      if(pollingUrl && trackedImportId && !transferComplete && job.valid()){
        const failed=await reportWorkspaceImportUploadFailure<ImportItem>({transport,url:pollingUrl,importId:trackedImportId,
          key,code:isAbort(operationError)?"upload_aborted":"upload_transport_failed"}).catch(()=>null);
        if(selected()){
          if(failed)setImportResult(current=>replaceMonitoredImport(current,failed));
          setMonitorImportId(trackedImportId);
        }
      }
      if(trackedImportId)job.update({state:"error"});
      if(selected())setError(isAbort(operationError)?t("errors.uploadCancelled"):
        transferComplete?t("errors.finalizeUncertain"):message(operationError,t("errors.import")));
    } finally {
      if(!trackedImportId && job.valid())job.update({state:"error"});
      if(selected()){setUploadTransferActive(false);setBusy(null);}
    }
  };

  const openHistory = (slot: SlotView) => {
    setImports(null); setHistoryCursor(null);setPreview(null);
    setDrawer({ mode: "history", slot }); setError(null);
  };

  const loadMoreHistory = async () => {
    if (!historySlot || !historyCursor || historyLoading) return;
    setHistoryLoading(true); setError(null);
    const signal = historyController.current?.signal;
    try {
      const params = new URLSearchParams({ slot_key: historySlot, cursor: historyCursor, limit: "50" });
      const response = await scopedFetch(`${importEndpoint}?${params}`, { cache: "no-store", signal });
      if (!response.ok) throw new Error();
      const payload = await response.json() as ImportHistoryPayload;
      if (signal?.aborted) return;
      historyHasMorePages.current = true;
      setImports((current) => {
        const byId = new Map((current ?? []).map((item) => [item.id, item]));
        for (const item of payload.imports) if (!byId.has(item.id)) byId.set(item.id, item);
        return [...byId.values()];
      });
      setHistoryCursor(payload.next_cursor);
    } catch { if (!signal?.aborted) setError(t("errors.history")); }
    finally { if (!signal?.aborted) setHistoryLoading(false); }
  };

  const refreshImportStatus = async (item: ImportItem) => {
    if (busy || activeTransfer(uploads,item.id)) return;
    setError(null);
    if (canConfirmImportUpload(item)) {
      setBusy(`finalize:${item.id}`);
      try {
        const result = await confirmWorkspaceImportUpload<ImportItem>({ transport: scopedFetch,
          url: `${importEndpoint}/${item.id}`, importId: item.id
        });
        setImportResult((current) => replaceMonitoredImport(current, result));
        setImports((current) => current?.map((entry) => entry.id === result.id
          ? replaceMonitoredImport(entry, result)! : entry) ?? current);
      } catch (failure) {
        setError(t(failure instanceof Error && ["upload_not_ready", "upload_size_mismatch"].includes(failure.message)
          ? "errors.uploadIncomplete" : "errors.finalizeUncertain"));
        return;
      } finally {
        setBusy(null); setHistoryRevision((value) => value + 1);
      }
    }
    if (drawer?.mode === "import") {
      setMonitorImportId(item.id); setMonitorRevision((value) => value + 1);
    }
  };

  const retryImport = async (item:ImportItem) => {
    setBusy(`retry:${item.id}`);setError(null);
    try{
      const result=await postJson<ImportPollPayload>(
        `/api/data-os/signal/${workspaceId}/acquisition-plan/imports/${item.id}`,
        {action:"retry-from-storage"}
      );
      setImports((current)=>replaceImport(current,result.import));
      setHistoryRevision((value) => value + 1);
      await loadState(true); router.refresh();
    }catch(operationError){setError(message(operationError,t("errors.retry")));}
    finally{setBusy(null);}
  };

  const board=(captures:Capture[],details:(s:Capture)=>React.ReactNode,prepared=false)=>{
    if(!searchLinks)return null;
    const rows=slotViews.filter(entry=>(entry.draft??entry.current)?.desired_state==="active").map(entry=>{
      const version=activeQuery(entry.draft)??activeQuery(entry.current);
      const capture=captures.find(c=>c.slot_key ? c.slot_key===entry.slotKey&&c.version===version?.version : c.id===entry.slotKey&&!entry.draft);
      const summary=importSummary?.slots.find(i=>i.slot_key===entry.slotKey);
      const source=activeConnectors.find(c=>c.source_key===version?.source_key);
      const count=summary?.included??summary?.records??capture?.records??0;
      const draft=activeQuery(entry.draft);
      const status=draft?.review && draft.review.status!=="pending"?draft.review.status
        :searchState(!!version||!!capture?.query,capture,summary,count,!!draft);
      return {entry,version,capture,source,count,status};
    });
    const current=rows.find(r=>r.entry.slotKey===historySlot);
    const assigned=rows.filter(r=>r.version || r.capture?.query);
    const missing=rows.filter(r=>!r.version && !r.capture?.query);
    const channels=[...new Set(assigned.map(r=>r.source?.name??"CSV"))];
    const shared=channels.length===1?channels[0]:null;
    const action=(row:typeof rows[number])=>{
      const {entry,capture,status,version}=row;
      if(!version&&!capture?.query)return <UiButton variant="quiet" onClick={()=>void openQuery(entry)}>{spaces("write")}</UiButton>;
      if(version&&entry.draft&&activeQuery(entry.draft))return <UiButton variant="quiet" onClick={()=>void openReview(entry,version)}>{spaces("review")}</UiButton>;
      if(!capture?.quote&&(status==="upload"||status==="failed"))return <UiLinkButton href={searchLinks.imports+"?slot="+encodeURIComponent(entry.slotKey)}>{spaces("uploadFile")}</UiLinkButton>;
      return null;
    };
    const date=(s:string)=>searchDate(s,locale,timezone);
    return <UiStack>
      <UiSheet><UiSection title={spaces("purpose")} description={spaces("summary",{
        total:rows.length,withData:rows.filter(r=>r.count>0).length,running:rows.filter(r=>r.status==="running").length,
        waiting:rows.filter(r=>r.status==="upload").length})+
          (plan?.current_plan?.effective_from?" · "+spaces(prepared?"prepared":"since",{date:date(plan.current_plan.effective_from)}):"")}
        actions={canProcess?<UiButton variant="primary" disabled={!!busy} onClick={()=>void openGeneration()}>{spaces("suggest")}</UiButton>:null}>
        {shared?<UiChipRow><SignalSourceIcon platform={assigned[0]?.source?.provider??null}/>{spaces("channel")} · {shared}</UiChipRow>:null}
        {error?<UiNotice tone="error">{error===planConflict || error===briefConflict ? error : spaces("error")}</UiNotice>:null}
        <UiChipRow>
          {canConfigure && canProcess && <UiButton variant="quiet" disabled={!!busy} onClick={()=>void openBrief()}>
            {brief && brief.status!=="missing"?t("actions.updateBrief"):t("actions.prepareBrief")}
          </UiButton>}
          <UiLinkButton variant="quiet" href={searchLinks.briefs}>{spaces("brief")}</UiLinkButton>
          {!activeConnectors.length?<UiButton variant="quiet" onClick={()=>setDrawer({mode:"connector"})}>{spaces("source")}</UiButton>:null}
          {canProcess && plan?.draft_plan ? <>
            <UiButton disabled={!!busy || !plan.readiness.ready_to_promote}
              onClick={()=>{setError(null);setDrawer({mode:"promote"});}}>{spaces("publishDraft")}</UiButton>
            <UiButton variant="quiet" disabled={!!busy} onClick={()=>{
              if (plan.draft_plan) {setError(null);setDrawer({mode:"discard",draft:plan.draft_plan,key:crypto.randomUUID()});}
            }}>{spaces("discard")}</UiButton>
          </> : null}
        </UiChipRow>
        {canProcess && plan?.draft_plan && !plan.readiness.ready_to_promote ?
          <UiNotice>{blockers.length ? groupAcquisitionBlockers(blockers).map(({code,count}) =>
            code==="newer_plan_published"?spaces("newerPlan"):blockerLabel(t,code,count)).join(" ") : spaces("reviewDraft")}</UiNotice> : null}
      </UiSection></UiSheet>
      {canConfigure && plan?.reference_candidates.length ? <UiSheet>
        <UiSection title={t("references.title")} description={t("references.subtitle")}>
          <UiProperties>{plan.reference_candidates.map(reference=>
            <UiProperty key={reference.identity_key} label={reference.label} action={
              <UiButton disabled={!!busy} onClick={()=>setDrawer({mode:"reference",reference})}>{t("actions.decide")}</UiButton>}>
              <UiTag>{t(`references.states.${reference.decision}`)}</UiTag>
            </UiProperty>)}
          </UiProperties>
        </UiSection>
      </UiSheet> : null}
      {missing.length?<UiSheet><UiSection><UiDisclosure title={spaces("missing",{count:missing.length})}>
        <UiProperties>{missing.map(row=><UiProperty key={row.entry.slotKey} label={row.entry.label} action={action(row)}>
          {spaces("states.empty")}</UiProperty>)}</UiProperties>
      </UiDisclosure></UiSection></UiSheet>:null}
      <UiFormGrid cards>
      {(["primary_brand","competitor","category","reference"] as const).map(scope=>{
        const group=assigned.filter(r=>r.entry.scope===scope);
        if(!group.length)return null;
        const prepared=group;
        return <UiSheet key={scope}><UiSection title={spaces(scope)}>
          {prepared.length?<UiTable label={spaces(scope)} columns={["subject",...(shared?[]:["channel"]),"period","state"].map(k=>({label:spaces(k),summary:k==="state"}))}
            rows={prepared.map(row=>{
              const {entry,version,capture,source,status,count}=row;
              const period=version?.default_period;
              return {key:entry.slotKey,onOpen:()=>openHistory(entry),cells:[
                entry.label,
                ...(shared?[]:[<UiChipRow key="source"><SignalSourceIcon platform={source?.provider??null}/>{source?.name??"CSV"}</UiChipRow>]),
                period?date(period.start)+" – "+date(period.end):"—",
                <UiTag key="state">{spaces("states."+status)}{status==="data"?" · "+count.toLocaleString(locale):status==="running"&&capture?.page?" · "+spaces("pages",{count:capture.page}):""}</UiTag>]};
            })}/>:null}
        </UiSection></UiSheet>;
      })}
      </UiFormGrid>
      {current&&drawer?.mode==="history"?<Overlay kind="sheet" open title={current.entry.label} onOpenChange={show=>{if(!show)closeDrawer();}}>
        <UiStack>
          <UiProperty label={spaces("channel")}>{current.source?.name??"CSV"}</UiProperty>
          {current.version?.default_period && <UiProperty label={spaces("period")}>
            {date(current.version.default_period.start)} – {date(current.version.default_period.end)}
          </UiProperty>}
          {current.capture?details(current.capture):null}
          {action(current)}
          <UiChipRow>{[...new Set([...(current.entry.draft?.query_versions??[]),...(current.entry.current?.query_versions??[])].map(v=>v.version))].map(version=>
            <UiButton key={version} onClick={()=>void viewQuery(current.entry.slotKey,version)}>{spaces("version",{version})}</UiButton>)}</UiChipRow>
          {preview?.slot===historySlot?<UiStack>{preview.failed?spaces("error"):preview.text?<UiDisclosure title={spaces("query")}><UiMessage literal>{preview.text}</UiMessage></UiDisclosure>:<UiSkeleton/>}
            {preview.text?<CopySearch text={preview.text}/>:null}</UiStack>:null}
          <UiButton variant="quiet" onClick={()=>void openQuery(current.entry)}>{spaces("write")}</UiButton>
          {historyLoading?<UiSkeleton/>:null}
          {imports?.map(file=><UiProperty key={file.id} label={file.source_file_name??t("history.unnamed")}>
            {importCount(file,locale)}
          </UiProperty>)}
          {historyCursor?<UiButton onClick={()=>void loadMoreHistory()}>{t("history.more")}</UiButton>:null}
          {error?<UiNotice tone="error">{spaces("error")}</UiNotice>:null}
        </UiStack>
      </Overlay>:null}
    </UiStack>;
  };
  const inspected = surface === "searches" && preview && slotViews.find(slot =>
    slot.slotKey === preview.slot && (slot.draft ?? slot.current)?.desired_state !== "retired"
    && (activeQuery(slot.draft) ?? activeQuery(slot.current))?.version === preview.version);
  const searchPreview = inspected && preview && (preview.failed ? <UiNotice tone="error">{t("errors.queryDetail")}</UiNotice>
    : preview.text !== undefined ? <UiDisclosure title={spaces("query")}><UiMessage literal>{preview.text}</UiMessage></UiDisclosure> : <AcquisitionSkeleton compact />);
  const currentSlots=slotViews.filter((slot)=>slot.current?.desired_state==="active").length;
  const draftSlots=slotViews.filter((slot)=>slot.draft?.desired_state==="active").length;
  const configuredSlots=slotViews.filter((slot)=>activeQuery(slot.draft??slot.current)).length;
  const blockers=plan?.state==="current"?[]:plan?.readiness.blockers??[];

  if (loading && !plan && surface === "searches") return <AcquisitionSkeleton />;
  if (accessDenied) return <UiNotice tone="error">{common("data.selfService.errors.forbidden")}</UiNotice>;
  return (
    <>
      {searchLinks ? searchLinks.connectors?<ConnectorStatus workspace={workspaceId}>{board}</ConnectorStatus>:board([],()=>null) :
      <UiSheet>
        <UiSection
          title={t(importsOnly && surface !== "searches" ? "manualImport.title" : "title")}
          description={t(importsOnly && surface !== "searches" ? "manualImport.body" : "subtitle")}
          actions={
            <UiChipRow>
              <UiButton
                variant="secondary"
                aria-label={t("actions.refresh")}
                disabled={Boolean(busy)}
                onClick={() => {
                  void loadState();
                  setHistoryRevision((value) => value + 1);
                }}
                type="button"
              >
                <ArrowsClockwise aria-hidden size={14} />
                {t("actions.refresh")}
              </UiButton>
              {surface !== "imports" && importsOnly && canProcess ? (
                <UiButton
                  variant="secondary"
                  disabled={Boolean(busy) || !activeConnectors.length}
                  onClick={() => void openGeneration()}
                  type="button"
                >
                  <MagicWand aria-hidden size={15} />
                  {t("manualImport.prepareQueries")}
                </UiButton>
              ) : null}
              {!surface && importsOnly && canConfigure ? (
                <UiButton
                  variant="secondary"
                  onClick={() => setShowConfiguration((value) => !value)}
                  type="button"
                >
                  {t("manualImport.configuration")}
                </UiButton>
              ) : null}
              {showConfiguration ? (
                <>
                  <UiButton
                    variant="secondary"
                    disabled={Boolean(busy)}
                    onClick={() => void reconcile()}
                    type="button"
                  >
                    {plan?.draft_plan
                      ? t("actions.sync")
                      : plan?.current_plan
                        ? t("actions.newDraft")
                        : t("actions.prepare")}
                  </UiButton>
                  {canProcess && plan?.draft_plan ? (
                    <UiButton
                      variant="secondary"
                      disabled={Boolean(busy) || !activeConnectors.length}
                      onClick={() => void openGeneration()}
                      type="button"
                    >
                      <MagicWand aria-hidden size={15} />
                      {configuredSlots ? t("actions.regenerate") : t("actions.generate")}
                    </UiButton>
                  ) : null}
                  {plan?.draft_plan ? (
                    <UiButton
                      variant="primary"
                      disabled={!plan.readiness.ready_to_promote || Boolean(busy)}
                      onClick={() => setDrawer({ mode: "promote" })}
                      type="button"
                    >
                      <CheckCircle aria-hidden size={15} />
                      {t("actions.promote")}
                    </UiButton>
                  ) : null}
                </>
              ) : null}
            </UiChipRow>
          }
        >
          <UiStack>
            {loading ? <AcquisitionSkeleton /> : null}
            {!loading && error && !plan ? (
              <AdminFeedbackState
                actions={
                  <UiButton variant="secondary" onClick={() => void loadState()} type="button">
                    {t("actions.retry")}
                  </UiButton>
                }
                body={error}
                icon={<WarningCircle size={22} />}
                title={t("errors.title")}
                tone="danger"
              />
            ) : null}
            {summaryError ? <p role="status">{t("history.summaryError")}</p> : null}
            {importSummary ? (
              <div aria-live="polite">
                <UiStack>
                  <strong>
                    {t("history.uploadSummary", {
                      files: importSummary.totals.completed_count,
                      rows: importSummary.totals.records,
                    })}
                  </strong>
                  {surface!=="imports"?<p>{t("history.notClassification")}</p>:null}
                  {importSummary.totals.duplicates > 0 && <small>{receiptsText("why")}</small>}
                </UiStack>
              </div>
            ) : null}
            {!loading && plan ? (
              <>
                {showConfiguration ? (
                  <>
                    <UiProperties>
                      <UiProperty label={t("overview.current")}>
                        <strong>
                          {plan.current_plan
                            ? t("overview.version", { version: plan.current_plan.version })
                            : t("states.none")}
                        </strong>
                      </UiProperty>
                      <UiProperty label={t("overview.draft")}>
                        <strong>
                          {plan.draft_plan
                            ? t("overview.revision", {
                                version: plan.draft_plan.version,
                                revision: plan.draft_plan.draft_revision,
                              })
                            : t("states.none")}
                        </strong>
                      </UiProperty>
                      <UiProperty label={t("overview.slots")}>
                        <strong>{draftSlots || currentSlots}</strong>
                      </UiProperty>
                      <UiProperty label={t("overview.configured")}>
                        <strong>{configuredSlots}</strong>
                      </UiProperty>
                      <UiProperty label={t("overview.state")}>
                        <UiTag tone={statusTone(planTone(plan.state))}> {t(`states.${plan.state}`)}</UiTag>
                      </UiProperty>
                    </UiProperties>

                    <UiStack>
                      <UiChipRow>
                        <Plug aria-hidden size={17} />
                        <UiChipRow>
                          <strong>{t("connectors.title")}</strong>
                          <span>
                            {activeConnectors.length
                              ? t("connectors.count", { count: activeConnectors.length })
                              : t("connectors.empty")}
                          </span>
                        </UiChipRow>
                      </UiChipRow>
                      <UiChipRow>
                        {activeConnectors.slice(0, 2).map((source) => (
                          <span key={source.source_key}>{source.name}</span>
                        ))}
                        <UiButton
                          variant="secondary"
                          onClick={() => setDrawer({ mode: "connector" })}
                          type="button"
                        >
                          <Plus aria-hidden size={14} />
                          {t("actions.addConnector")}
                        </UiButton>
                      </UiChipRow>
                    </UiStack>

                    {plan.draft_plan ? (
                      <UiStack>
                        <UiStack>
                          <BookmarkSimple aria-hidden size={17} />
                          <div>
                            <strong>{t("brief.title")}</strong>
                            <span>{t(`brief.states.${brief?.status ?? "missing"}`)}</span>
                          </div>
                        </UiStack>
                        <UiChipRow>
                          <UiTag
                            tone={statusTone(
                              brief?.status === "sealed"
                                ? "good"
                                : brief?.status === "stale"
                                  ? "danger"
                                  : "warning",
                            )}
                          >
                            {" "}
                            {t(`brief.badges.${brief?.status ?? "missing"}`)}
                          </UiTag>
                          <UiButton
                            variant="secondary"
                            disabled={Boolean(busy)}
                            onClick={() => void openBrief()}
                            type="button"
                          >
                            {brief?.status === "missing"
                              ? t("actions.prepareBrief")
                              : t("actions.updateBrief")}
                          </UiButton>
                        </UiChipRow>
                      </UiStack>
                    ) : null}
                  </>
                ) : null}
                {error && !drawer ? (
                  <div role="alert">
                    <UiStack>
                      <WarningCircle aria-hidden size={17} />
                      <span>{error}</span>
                    </UiStack>
                  </div>
                ) : null}

                {blockers.length ? (
                  <div role="status">
                    <UiStack>
                      <WarningCircle aria-hidden size={17} />
                      <div>
                        <strong>{t("blockers.title", { count: blockers.length })}</strong>
                        <ul>
                          {groupAcquisitionBlockers(blockers)
                            .slice(0, 6)
                            .map((blocker) => (
                              <li key={blocker.code}>{blockerLabel(t, blocker.code, blocker.count)}</li>
                            ))}
                        </ul>
                      </div>
                    </UiStack>
                  </div>
                ) : null}
                {showConfiguration && !plan.readiness.query_playbook_complete ? (
                  <div role="status">
                    <UiStack>
                      <WarningCircle aria-hidden size={17} />
                      <div>
                        <strong>{t("queryPlaybook.incompleteTitle")}</strong>
                        <p>{t("queryPlaybook.incompleteBody")}</p>
                      </div>
                    </UiStack>
                  </div>
                ) : null}

                {slotViews.length === 0 ? (
                  <UiStack>
                    <Target aria-hidden size={24} />
                    <strong>{t("empty.title")}</strong>
                    <p>{t("empty.body")}</p>
                    {canConfigure ? (
                      <UiButton variant="primary" onClick={() => void reconcile()} type="button">
                        {t("actions.prepare")}
                      </UiButton>
                    ) : null}
                  </UiStack>
                ) : (
                  <UiReadingList preview={wideDetail && inspected && (
                    <UiSheet><UiSection title={inspected.label}>{searchPreview}</UiSection></UiSheet>
                  )}>
                  <UiStack>
                  {!showConfiguration && <strong>{t("manualImport.conversations")}</strong>}
                  <UiFormGrid cards>
                    {slotViews.map((slot) => {
                      const working = slot.draft ?? slot.current;
                      const draftQuery = activeQuery(slot.draft);
                      const currentQuery = activeQuery(slot.current);
                      const connector = activeConnectors.find(
                        (source) => source.source_key === (draftQuery ?? currentQuery)?.source_key,
                      );
                      const query = draftQuery ?? currentQuery;
                      const shown = preview?.slot === slot.slotKey && preview?.version === query?.version ? preview : null;
                      const isRetired = working?.desired_state === "retired";
                      const slotImports = importSummary?.slots.find((item) => item.slot_key === slot.slotKey);
                      const actions = acquisitionSlotActions({
                        current: slot.current,
                        importAttempts: slotImports?.attempt_count ?? 0,
                        readyForImport: plan.readiness.ready_for_import,
                        hasActiveSource: activeConnectors.length > 0,
                      });
                      const contents=(
                          <UiStack>
                            <UiStack>
                              <UiChipRow>{scopeIcon(slot.scope)}<UiTag>{t(`scopes.${slot.scope}`)}</UiTag></UiChipRow><UiStack gap={2}>{desktop || showConfiguration?<strong>{slot.label}</strong>:null}
                                {recent.filter(file=>file.acquisition?.slot_key===slot.slotKey && !isImportTerminal(file))
                                  .map(file=><UiStack gap={2} key={file.id}>
                                    <UiChipRow><FileCsv size={16} aria-hidden/><ImportFileName name={file.source_file_name}/>
                                      {file.phase==="uploading"?" · "+importCount(file,locale):null}</UiChipRow>
                                    <UiChipRow><ImportStep item={file}/></UiChipRow>
                                  </UiStack>)}
                                {slotImports?.completed_count ? <UiStack gap={2}>
                                  <strong>{receiptsText("summary",{files:slotImports.completed_count,records:slotImports.records})}</strong>
                                  {slotImports.duplicates || slotImports.excluded ? <ImportNumbers included={slotImports.included}
                                    duplicates={slotImports.duplicates} excluded={slotImports.excluded}/> : null}
                                </UiStack> : null}
                                {slotImports?.already_imported_count ? <span>{receiptsText("duplicateFile",{count:slotImports.already_imported_count})}</span>:null}
                                {slotImports?.failed_count ? <UiChipRow><UiTag tone="barrier">{t("importStates.failed")} · {slotImports.failed_count}</UiTag></UiChipRow>:null}
                                {importSummary && !slotImports?.attempt_count && !recent.some(file=>file.acquisition?.slot_key===slot.slotKey)
                                  ? <span>{t("history.noFiles")}</span>:null}
                              </UiStack>
                            </UiStack>
                            {showConfiguration ? (
                              <>
                                <UiStack>
                                  {(draftQuery ?? currentQuery) ? (
                                    <>
                                      <strong>{connector?.name ?? t("connectors.unavailable")}</strong>
                                      <span>
                                        {t("query.summary", {
                                          version: (draftQuery ?? currentQuery)!.version,
                                          cadence: t(`cadence.${(draftQuery ?? currentQuery)!.cadence}`),
                                        })}
                                      </span>
                                      {(draftQuery ?? currentQuery)?.origin === "engine-generated" ? (
                                        <span>
                                          {(draftQuery ?? currentQuery)?.fallback?.used
                                            ? t("query.generatedFallback")
                                            : t("query.generated")}
                                        </span>
                                      ) : null}
                                    </>
                                  ) : (
                                    <>
                                      <strong>{t("query.missing")}</strong>
                                      <span>{t("query.missingHelp")}</span>
                                    </>
                                  )}
                                </UiStack>
                                <UiStack>
                                  <UiChipRow><UiTag
                                    tone={statusTone(
                                      isRetired
                                        ? "not_available"
                                        : draftQuery?.review.status === "approved"
                                          ? "good"
                                          : draftQuery?.review.status === "rejected"
                                            ? "danger"
                                            : draftQuery
                                              ? "warning"
                                              : currentQuery
                                                ? "good"
                                                : "warning",
                                    )}
                                  >
                                    {" "}
                                    {isRetired
                                      ? t("states.retired")
                                      : draftQuery
                                        ? t(`review.states.${draftQuery.review.status}`)
                                        : currentQuery
                                          ? t("states.current")
                                          : t("states.pending")}
                                  </UiTag></UiChipRow>
                                  {slot.draft && slot.current ? (
                                    <span>
                                      {t("states.currentPreserved", { version: slot.current.plan_version })}
                                    </span>
                                  ) : null}
                                </UiStack>
                              </>
                            ) : null}
                            <UiChipRow>
                              {surface === "searches" && query && !isRetired ? (
                                <UiButton variant="secondary" onClick={() => void viewQuery(slot.slotKey, query.version)}>
                                  {t(shown && !shown.failed ? "actions.hideText" : "actions.showText")}
                                </UiButton>
                              ) : null}
                              {showConfiguration && slot.draft && draftQuery && !isRetired ? (
                                <UiButton
                                  variant="secondary"
                                  disabled={Boolean(busy)}
                                  onClick={() => void openReview(slot, draftQuery)}
                                  type="button"
                                >
                                  <CheckCircle aria-hidden size={14} />
                                  {t("actions.review")}
                                </UiButton>
                              ) : null}
                              {showConfiguration && slot.draft&&!draftQuery&&!isRetired ? (
                                <UiButton
                                  variant="secondary"
                                  disabled={Boolean(busy)}
                                  onClick={() => void openQuery(slot)}
                                  type="button"
                                >
                                  <PencilSimple aria-hidden size={14} />
                                  {t("actions.manualQuery")}
                                </UiButton>
                              ) : null}
                              {surface !== "searches" && actions.showImport ? (
                                <UiButton
                                  variant="secondary"
                                  disabled={Boolean(busy) || !actions.canImport}
                                  onClick={() => {
                                    setMonitorImportId(null);
                                    setImportResult(null);
                                    setDrawer({ mode: "import", slot });
                                  }}
                                  type="button"
                                >
                                  <UploadSimple aria-hidden size={14} />
                                  {t("actions.import")}
                                </UiButton>
                              ) : null}
                              {surface !== "searches" && actions.showHistory ? (
                                <UiButton
                                  variant="quiet"
                                  aria-label={t("actions.history")}
                                  disabled={Boolean(busy)}
                                  onClick={() => openHistory(slot)}
                                  type="button"
                                >
                                  <ClockCounterClockwise aria-hidden size={15} />
                                  {t("actions.history")}
                                </UiButton>
                              ) : null}
                            </UiChipRow>
                            {!wideDetail && shown && searchPreview}
                          </UiStack>
                      );
                      if(desktop===null && !showConfiguration && surface==="imports")return <UiSkeleton key={slot.slotKey}/>;
                      if(!desktop && !showConfiguration && surface==="imports")return <UiDisclosure key={slot.slotKey}
                        title={<UiStack gap={2}><strong>{slot.label}</strong>
                          {slotImports?.completed_count?<span>{receiptsText("summary",{files:slotImports.completed_count,records:slotImports.records})}</span>:null}
                          {slotImports?.failed_count?<UiTag tone="barrier">{t("importStates.failed")}</UiTag>:null}
                          {slotImports?.processing_count || slotImports?.uploading_count?<UiTag>{receiptsText("reading")}</UiTag>:null}
                        </UiStack>}>{contents}</UiDisclosure>;
                      return <UiSheet key={slot.slotKey}><UiSection>{contents}</UiSection></UiSheet>;
                    })}
                  </UiFormGrid>
                  </UiStack>
                  </UiReadingList>
                )}

                {showConfiguration && plan.reference_candidates.length ? (
                  <UiStack>
                    <header>
                      <div>
                        <h3>{t("references.title")}</h3>
                        <p>{t("references.subtitle")}</p>
                      </div>
                    </header>
                    {plan.reference_candidates.map((reference) => (
                      <UiStack key={reference.identity_key}>
                        <div>
                          <strong>{reference.label}</strong>
                          <span>{t(`references.states.${reference.decision}`)}</span>
                        </div>
                        <UiTag
                          tone={statusTone(
                            reference.decision === "include"
                              ? "good"
                              : reference.decision === "exclude"
                                ? "not_available"
                                : "warning",
                          )}
                        >
                          {" "}
                          {t(`references.states.${reference.decision}`)}
                        </UiTag>
                        <UiButton
                          variant="secondary"
                          onClick={() => setDrawer({ mode: "reference", reference })}
                          type="button"
                        >
                          {t("actions.decide")}
                        </UiButton>
                      </UiStack>
                    ))}
                  </UiStack>
                ) : null}
              </>
            ) : null}
          </UiStack>
        </UiSection>
      </UiSheet>}

      {surface==="imports"&&recent.length>0?<UiSheet><UiSection title={spaces("files")}>
        <UiTable label={spaces("files")} columns={[{label:receiptsText("file")},{label:spaces("space")},
          {label:receiptsText("records"),numeric:true},{label:spaces("state"),summary:true}]}
          rows={recent.map(file=>{
            const slot=slotViews.find(row=>row.slotKey===file.acquisition?.slot_key);
            return {key:file.id,cells:[<UiChipRow key="name"><FileCsv size={16} aria-hidden/><span title={file.source_file_name??undefined}>{shortFileName(file.source_file_name??t("history.unnamed"))}</span></UiChipRow>,
              slot?.label??"—",importCount(file,locale),<ImportStep key="step" item={file} compact/>],
              tags:file.source_file_name && file.source_file_name!==shortFileName(file.source_file_name)
                ? <UiHelp content={{title:receiptsText("file"),body:file.source_file_name}}/> : undefined,
              ...(slot?{onOpen:()=>openHistory(slot)}:{})};
          })}/>
      </UiSection></UiSheet>:null}
      {surface==="imports" && canProcess && processingHref && Boolean(importSummary?.totals.completed_count) ?
        <UiChipRow><UiLinkButton href={processingHref}>{receiptsText("continue")}</UiLinkButton></UiChipRow> : null}
      {canConfigure && drawer?.mode === "connector" ? (
        <Overlay
          kind="sheet"
          open
          title={t("drawers.connector.title")}
          onOpenChange={(open) => { if (!open) closeDrawer(); }}
        >
          <UiStack>
            <p>{t("eyebrow")}</p>
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void createConnector(new FormData(event.currentTarget));
              }}
            >
              <UiStack>
                <p>{t("drawers.connector.body")}</p>
                <UiLabeledInput
                  label={t("fields.connectorName")}
                  maxLength={160}
                  name="name"
                  placeholder={t("fields.connectorPlaceholder")}
                  required
                />
                <UiStack>
                  <UiStack>
                    <div>
                      <strong>{t("fields.provider")}</strong>
                      <span>{t("fields.providerHelp")}</span>
                    </div>
                    <UiStack>SentiOne</UiStack>
                  </UiStack>
                  <UiStack>
                    <div>
                      <strong>{t("fields.connection")}</strong>
                      <span>{t("fields.connectionHelp")}</span>
                    </div>
                    <UiStack>CSV</UiStack>
                  </UiStack>
                </UiStack>
                {error ? <UiNotice tone="error">{error}</UiNotice> : null}
                <UiButton variant="primary" disabled={busy === "connector"} type="submit">
                  {busy === "connector" ? t("actions.saving") : t("actions.createConnector")}
                </UiButton>
              </UiStack>
            </form>
          </UiStack>
        </Overlay>
      ) : null}

      {canConfigure && drawer?.mode === "brief" && brief ? (
        <Overlay
          kind="sheet"
          open
          title={t("drawers.brief.title")}
          onOpenChange={(open) => { if (!open) closeDrawer(); }}
        >
          <UiStack>
            <p>{t("eyebrow")}</p>
            <AcquisitionBriefForm
              brief={brief}
              busy={busy === "brief"}
              error={error}
              locale={locale}
              onSubmit={(form) => void saveBrief(form)}
              t={t}
            />
          </UiStack>
        </Overlay>
      ) : null}

      {canProcess && drawer?.mode === "generate" ? (
        <Overlay
          kind="sheet"
          open
          title={t("drawers.generate.title")}
          onOpenChange={(open) => { if (!open) closeDrawer(); }}
        >
          <UiStack>
            <p>{t("eyebrow")}</p>
            <UiStack>
              <p>{t("drawers.generate.body")}</p>
              <UiStack>
                <UiSelectField
                  label={t("fields.connector")}
                  onChange={(event) => {
                    setGenerationSourceKey(event);
                    setGenerationPreflight(null);
                  }}
                  value={generationSourceKey}
                  options={[
                    ...activeConnectors.map((source) => ({ value: source.source_key, label: source.name })),
                  ]}
                />
                <UiButton
                  variant="secondary"
                  disabled={
                    busy === "generation-preflight" || !generationSourceKey
                  }
                  onClick={() => void loadGenerationPreflight()}
                  type="button"
                >
                  {busy === "generation-preflight" ? t("generation.calculating") : t("generation.calculate")}
                </UiButton>
              </UiStack>
              {error ? <UiNotice tone="error">{error}</UiNotice> : null}
              {generationPreflight ? (
                <QueryGenerationFlightCard
                  locale={locale}
                  preflight={generationPreflight}
                  t={t}
                />
              ) : (
                <UiStack>
                  <MagicWand aria-hidden size={20} />
                  <strong>{t("generation.emptyTitle")}</strong>
                  <p>{t("generation.emptyBody")}</p>
                </UiStack>
              )}
              <UiStack>
                <UiButton
                  variant="secondary"
                  disabled={busy === "generate"}
                  onClick={closeDrawer}
                  type="button"
                >
                  {common("actions.close")}
                </UiButton>
                <UiButton
                  variant="primary"
                  disabled={
                    busy === "generate" ||
                    generationPreflight?.readiness !== "ready" ||
                    !generationPreflight.runtime.provider_configured
                  }
                  onClick={() => void generateQueries()}
                  type="button"
                >
                  <MagicWand aria-hidden size={15} />
                  {busy === "generate" ? t("generation.generating") : t("generation.confirm")}
                </UiButton>
              </UiStack>
            </UiStack>
          </UiStack>
        </Overlay>
      ) : null}

      {canConfigure && drawer?.mode === "review" ? (
        <Overlay
          kind="sheet"
          open
          title={t("drawers.review.title", { slot: drawer.slot.label })}
          onOpenChange={(open) => { if (!open) closeDrawer(); }}
        >
          <UiStack>
            <p>{`${t(`scopes.${drawer.slot.scope}`)} · ${drawer.slot.label}`}</p>
            {busy === "review-detail" && !queryDetail ? <AcquisitionSkeleton compact /> : null}
            {queryDetail ? (
              <QueryReview
                detail={queryDetail}
                error={error}
                locale={locale}
                onAdvancedEdit={() => setDrawer({ mode: "query", slot: drawer.slot })}
                onSubmit={(form) => void reviewQuery(drawer.slot, drawer.query, form)}
                t={t}
                busy={busy === "review-query"}
              />
            ) : null}
            {error && !queryDetail ? <UiNotice tone="error">{error}</UiNotice> : null}
          </UiStack>
        </Overlay>
      ) : null}

      {canConfigure && drawer?.mode === "query" ? (
        <Overlay
          kind="sheet"
          open
          title={t("drawers.query.title", { slot: drawer.slot.label })}
          onOpenChange={(open) => { if (!open) closeDrawer(); }}
        >
          <UiStack>
            <p>{`${t(`scopes.${drawer.slot.scope}`)} · ${drawer.slot.label}`}</p>
            <QueryForm
              busy={busy === "query"}
              connectors={activeConnectors}
              error={error}
              initial={queryDetail}
              onSubmit={(form) => void saveQuery(drawer.slot, form)}
              t={t}
              timezone={timezone}
            />
          </UiStack>
        </Overlay>
      ) : null}

      {canConfigure && canProcess && drawer?.mode === "discard" ? (
        <Overlay kind="sheet" open title={spaces("discardTitle",{version:drawer.draft.version})}
          onOpenChange={(open) => { if (!open && !busy) closeDrawer(); }}>
          <UiStack>
            <p>{spaces("discardBody")}</p>
            {error ? <UiNotice tone="error">{error}</UiNotice> : null}
            <UiButton disabled={!!busy} onClick={()=>void discard(drawer)}>{spaces("confirmDiscard")}</UiButton>
          </UiStack>
        </Overlay>
      ) : null}
      {canConfigure && canProcess && drawer?.mode === "promote" && plan?.draft_plan ? (
        <Overlay
          kind="sheet"
          open
          title={t("drawers.promote.title")}
          onOpenChange={(open) => { if (!open) closeDrawer(); }}
        >
          <UiStack>
            <p>{t("eyebrow")}</p>
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void promote(new FormData(event.currentTarget));
              }}
            >
              <UiStack>
                <p>{t("drawers.promote.body", { version: plan.draft_plan.version, slots: draftSlots })}</p>
                <UiLabeledInput
                  label={t("fields.evidence")}
                  hint={t("fields.evidenceHelp")}
                  maxLength={500}
                  name="evidence"
                  required
                  rows={4}
                />
                {error ? <UiNotice tone="error">{error}</UiNotice> : null}
                <UiButton variant="primary" disabled={busy === "promote"} type="submit">
                  {busy === "promote" ? t("actions.promoting") : t("actions.confirmPromote")}
                </UiButton>
              </UiStack>
            </form>
          </UiStack>
        </Overlay>
      ) : null}

      {canConfigure && drawer?.mode === "reference" ? (
        <Overlay
          kind="sheet"
          open
          title={drawer.reference.label}
          onOpenChange={(open) => { if (!open) closeDrawer(); }}
        >
          <UiStack>
            <p>{t("references.title")}</p>
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void decideReference(drawer.reference, new FormData(event.currentTarget));
              }}
            >
              <UiStack>
                <p>{t("drawers.reference.body")}</p>
                <UiSelectField
                  label={t("fields.referenceDecision")}
                  defaultValue={
                    drawer.reference.decision === "undecided" ? "include" : drawer.reference.decision
                  }
                  name="action"
                  options={[
                    { value: "include", label: t("references.actions.include") },
                    { value: "exclude", label: t("references.actions.exclude") },
                    { value: "revert", label: t("references.actions.revert") },
                  ]}
                />
                <UiLabeledInput
                  label={t("fields.evidence")}
                  maxLength={500}
                  name="evidence"
                  required
                  rows={4}
                />
                {error ? <UiNotice tone="error">{error}</UiNotice> : null}
                <UiButton variant="primary" disabled={busy === "reference"} type="submit">
                  {busy === "reference" ? t("actions.saving") : t("actions.saveDecision")}
                </UiButton>
              </UiStack>
            </form>
          </UiStack>
        </Overlay>
      ) : null}

      {drawer?.mode === "import" ? (
        <Overlay
          kind="sheet"
          open
          title={t("drawers.import.title", { slot: drawer.slot.label })}
          onOpenChange={(open) => { if (!open) closeDrawer(); }}
        >
          <UiStack>
            <p>{`${t(`scopes.${drawer.slot.scope}`)} · ${drawer.slot.label}`}</p>
            <ImportForm
              uploads={uploads}
              allowContentRevisions={plan?.content_revisions_enabled === true}
              canCancelUpload={uploadTransferActive}
              onCancelUpload={() => {
                selectedTransfer.current?.cancel();
              }}
              onRefreshStatus={() => {
                if (importResult) void refreshImportStatus(importResult);
              }}
              simple={importsOnly && !showConfiguration}
              busy={busy === "import" || busy === "query-draft" || Boolean(busy?.startsWith("finalize:"))}
              connectors={activeConnectors}
              error={error}
              locale={locale}
              onRegisterQuery={canConfigure ? () => void registerExecutedQuery(drawer.slot) : undefined}
              onSubmit={(form) => void importCsv(drawer.slot, form)}
              queries={(drawer.slot.current?.query_versions ?? []).filter(
                (query) => query.status === "current" && query.review.status === "approved",
              )}
              readyForImport={plan?.readiness.ready_for_import??false}
              result={importResult ? {...importResult,progress:{...importResult.progress,total:uploads.find(row=>row.id===importResult.id)?.total}} : null}
              t={t}
              timezone={timezone}
            />
          </UiStack>
        </Overlay>
      ) : null}

      {!searchLinks && drawer?.mode === "history" ? (
        <Overlay
          kind="sheet"
          open
          title={t("drawers.history.title", { slot: drawer.slot.label })}
          onOpenChange={(open) => { if (!open) closeDrawer(); }}
        >
          <UiStack>
            <p>{`${t(`scopes.${drawer.slot.scope}`)} · ${drawer.slot.label}`}</p>
            {historyLoading && !imports ? <AcquisitionSkeleton compact /> : null}
            <UiButton
              variant="secondary"
              disabled={historyLoading}
              onClick={() => setHistoryRevision((value) => value + 1)}
              type="button"
            >
              {t("actions.refresh")}
            </UiButton>
            <p>{t("history.allSources")}</p>
            {error ? <UiNotice tone="error">{error}</UiNotice> : null}
            {imports?.length === 0 ? (
              <UiStack>
                <FileCsv aria-hidden size={22} />
                <strong>{t("history.empty")}</strong>
              </UiStack>
            ) : null}
            {imports && imports.length ? (
              <UiStack>
                {imports.map((item) => (
                  <UiStack key={item.id}>
                    <UiStack gap={2}><ImportFileName name={item.source_file_name}/>
                      <span>{item.source_name}</span>
                      <span>{formatAdminDate(item.created_at, locale)}</span>
                      <ImportReceipt item={item}/>
                      {item.acquisition?.query_evidence ? (
                        <UiTag
                          tone={statusTone(
                            item.acquisition.query_evidence.class === "unavailable" ? "warning" : "good",
                          )}
                        >
                          {" "}
                          {t(`queryEvidence.badges.${item.acquisition.query_evidence.class}`)}
                        </UiTag>
                      ) : null}
                      {!item.resolved?<ImportFailureNotice item={item} t={t} compact />:null}
                      {item.observed ? <span>{observedSummary(item, locale, t)}</span> : null}
                      {item.observed?.warnings.map((warning) => (
                        <span key={warning}>{t(`observed.warnings.${warning}`)}</span>
                      ))}
                    </UiStack>
                    <div>
                      {canConfirmImportUpload(item) && !activeTransfer(uploads,item.id) ? (
                        <UiButton
                          variant="quiet"
                          disabled={Boolean(busy)}
                          onClick={() => void refreshImportStatus(item)}
                          type="button"
                        >
                          {t("actions.confirmUpload")}
                        </UiButton>
                      ) : null}
                      {item.status === "failed" && !item.resolved &&
                      item.failure?.code !== "content_already_accepted" &&
                      item.recovery?.recoverable_from_storage ? (
                        <UiButton
                          variant="quiet"
                          disabled={Boolean(busy)}
                          onClick={() => void retryImport(item)}
                          type="button"
                        >
                          {t("actions.retryStorage")}
                        </UiButton>
                      ) : null}
                    </div>
                  </UiStack>
                ))}
              </UiStack>
            ) : null}
            {historyCursor ? (
              <UiButton
                variant="secondary"
                disabled={historyLoading}
                onClick={() => void loadMoreHistory()}
                type="button"
              >
                {t("history.more")}
              </UiButton>
            ) : null}
          </UiStack>
        </Overlay>
      ) : null}
    </>
  );
}

function QueryGenerationFlightCard({
  locale,
  preflight,
  t,
}: {
  locale: string;
  preflight: QueryGenerationPreflight;
  t: ReturnType<typeof useTranslations<"AdminWorkspace.data.acquisition">>;
}) {
  return (
    <UiStack>
      <UiStack>
        <UiTag
          tone={statusTone(
            preflight.readiness === "ready" && preflight.runtime.provider_configured ? "good" : "danger",
          )}
        >
          {" "}
          {preflight.readiness === "ready" && preflight.runtime.provider_configured
            ? t("generation.ready")
            : t("generation.blocked")}
        </UiTag>
        <span>{t("generation.freePreflight")}</span>
      </UiStack>
      <UiProperties>
        <UiProperty label={t("generation.slots")}>
          {formatAdminNumber(preflight.slot_count, locale)}
        </UiProperty>
        <UiProperty label={t("generation.calls")}>
          {formatAdminNumber(preflight.maximum_provider_calls, locale)}
        </UiProperty>
      </UiProperties>
      <UiStack>
        {preflight.required_slots.map((slot) => (
          <div key={slot.slot_key}>
            {scopeIcon(slot.scope)}
            <span>{slot.label}</span>
            <UiTag tone={statusTone(slot.state === "not_generated" ? "warning" : "good")}>
              {" "}
              {t(`generation.slotStates.${slot.state}`)}
            </UiTag>
          </div>
        ))}
      </UiStack>
      <UiStack>
        <div>
          <span>{t("generation.model")}</span>
          <strong>{preflight.provider.model}</strong>
        </div>
        <div>
          <span>{t("generation.provider")}</span>
          <strong>
            {preflight.runtime.provider_configured ? t("generation.available") : t("generation.notAvailable")}
          </strong>
        </div>
      </UiStack>
      {preflight.blockers.length || !preflight.runtime.provider_configured ? (
        <div role="alert">
          <UiStack>
            <WarningCircle aria-hidden size={17} />
            <div>
              <strong>{t("generation.blockersTitle")}</strong>
              <ul>
                {[
                  ...preflight.blockers,
                  ...(!preflight.runtime.provider_configured ? ["provider_unavailable"] : []),
                ].map((blocker) => (
                  <li key={blocker}>{generationBlockerLabel(t, blocker)}</li>
                ))}
              </ul>
            </div>
          </UiStack>
        </div>
      ) : null}
    </UiStack>
  );
}

export function AcquisitionBriefForm({
  brief,
  busy,
  error,
  locale,
  onSubmit,
  t,
}: {
  brief: AcquisitionBriefContext;
  busy: boolean;
  error: string | null;
  locale: string;
  onSubmit: (form: FormData) => void;
  t: ReturnType<typeof useTranslations<"AdminWorkspace.data.acquisition">>;
}) {
  const search=useTranslations("SearchSpaces");
  const suggestion=brief.status==="missing" && brief.values.suggested_brand;
  if (!brief.options.countries.length) return <UiNotice>{t("errors.globalAcquisition")}</UiNotice>;
  const regionNames = new Intl.DisplayNames([locale], { type: "region" });
  const market =
    (brief.options.countries.some((item) => item.code === brief.values.market_country)
      ? brief.values.market_country
      : brief.options.countries[0]?.code) ?? "";
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit(new FormData(event.currentTarget));
      }}
    >
      <UiStack>
        <p>{t("drawers.brief.body")}</p>
        {brief.status === "stale" ? (
          <div role="alert">
            <UiStack>
              <WarningCircle aria-hidden size={17} />
              <div>
                <strong>{t("brief.staleTitle")}</strong>
                <p>{t("brief.staleBody")}</p>
              </div>
            </UiStack>
          </div>
        ) : null}
        <UiLabeledInput
          label={t("brief.fields.objective")}
          hint={t("brief.fields.objectiveHelp")}
          defaultValue={suggestion?search("objective",{brand:suggestion}):brief.values.objective}
          maxLength={1000}
          name="objective"
          required
          rows={3}
        />
        <UiLabeledInput
          label={t("brief.fields.purpose")}
          defaultValue={suggestion?search("suggestedPurpose"):brief.values.purpose}
          maxLength={500}
          name="purpose"
          required
          rows={2}
        />
        <UiSelectField
          label={t("brief.fields.market")}
          hint={t("brief.fields.marketHelp")}
          defaultValue={market}
          name="market_country"
          required
          options={[
            ...brief.options.countries.map((country) => ({
              value: country.code,
              label: regionNames.of(country.code) ?? country.code,
            })),
          ]}
        />
        <UiFieldset title={t("brief.fields.countries")}>
          <UiChipRow>
            {brief.options.countries.map((country) => (
              <Toggle
                key={country.code}
                defaultChecked={brief.values.countries.includes(country.code)}
                name="countries"
                value={country.code}
                label={
                  <>
                    {" "}
                    <span>{regionNames.of(country.code) ?? country.code}</span>
                  </>
                }
              />
            ))}
          </UiChipRow>
        </UiFieldset>
        <UiFieldset title={t("brief.fields.languages")}>
          <UiChipRow>
            {brief.options.languages.map((language) => (
              <Toggle
                key={language.key}
                defaultChecked={brief.values.languages.includes(language.key)}
                name="languages"
                value={language.key}
                label={
                  <>
                    {" "}
                    <span>{language.label}</span>
                  </>
                }
              />
            ))}
          </UiChipRow>
          <span>{t("brief.fields.languagesHelp")}</span>
        </UiFieldset>
        <UiFormGrid>
          <UiLabeledInput
            label={t("brief.fields.periodStart")}
            defaultValue={brief.values.default_capture_period?.start ?? ""}
            name="period_start"
            type="date"
          />
          <UiLabeledInput
            label={t("brief.fields.periodEnd")}
            defaultValue={brief.values.default_capture_period?.end ?? ""}
            name="period_end"
            type="date"
          />
        </UiFormGrid>
        <UiLabeledInput
          label={t("brief.fields.window")}
          hint={t("brief.fields.windowHelp")}
          defaultValue={String(brief.values.target_window_months ?? 12)}
          max={120}
          min={1}
          name="target_window_months"
          required
          type="number"
        />
        <UiSelectField
          label={t("brief.fields.mode")}
          defaultValue={brief.values.construction_mode}
          name="construction_mode"
          options={[
            ...brief.options.construction_modes.map((mode) => ({
              value: mode,
              label: t(`brief.modes.${mode}`),
            })),
          ]}
        />
        <UiStack>
          <span>{t("fields.timezone")}</span>
          <strong>{brief.timezone}</strong>
        </UiStack>
        {brief.knowledge_context.available ? (
          <Toggle
            defaultChecked={brief.values.include_knowledge_context}
            name="include_knowledge_context"
            label={
              <>
                {" "}
                <span>{t("brief.fields.knowledge", { count: brief.knowledge_context.source_count })}</span>
              </>
            }
          />
        ) : null}
        {error ? <UiNotice tone="error">{error}</UiNotice> : null}
        <UiButton variant="primary" disabled={busy} type="submit">
          <CheckCircle aria-hidden size={15} />
          {busy
            ? t("actions.saving")
            : brief.status === "missing"
              ? t("actions.prepareBrief")
              : t("actions.updateBrief")}
        </UiButton>
      </UiStack>
    </form>
  );
}

function QueryReview({
  busy,
  detail,
  error,
  locale,
  onAdvancedEdit,
  onSubmit,
  t,
}: {
  busy: boolean;
  detail: QueryDetail;
  error: string | null;
  locale: string;
  onAdvancedEdit: () => void;
  onSubmit: (form: FormData) => void;
  t: ReturnType<typeof useTranslations<"AdminWorkspace.data.acquisition">>;
}) {
  const [decision,decide]=useState(detail.review.status==="rejected"?"rejected":"approved");
  const changed = detail.previous_query_text && detail.previous_query_text !== detail.query_text;
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit(new FormData(event.currentTarget));
      }}
    >
      <UiStack>
        <UiStack>
          <UiTag
            tone={statusTone(
              detail.review.status === "approved"
                ? "good"
                : detail.review.status === "rejected"
                  ? "danger"
                  : "warning",
            )}
          >
            {" "}
            {t(`review.states.${detail.review.status}`)}
          </UiTag>
          <span>{t("review.version", { version: detail.query_version })}</span>
          {detail.origin === "engine-generated" ? (
            <span>{t("query.generated")}</span>
          ) : (
            <span>{t("review.manual")}</span>
          )}
        </UiStack>
        {detail.validation_summary.fallback_used ? (
          <div role="alert">
            <UiStack>
              <WarningCircle aria-hidden size={17} />
              <div>
                <strong>{t("review.fallbackTitle")}</strong>
                <p>{t("review.fallbackBody")}</p>
              </div>
            </UiStack>
          </div>
        ) : null}
        <section>
          <header>
            <div>
              <h3>{t("review.proposal")}</h3>
              <p>
                {detail.lineage.generated_at
                  ? t("review.generatedAt", { date: formatAdminDate(detail.lineage.generated_at, locale) })
                  : t("review.operatorVersion")}
              </p>
            </div>
            <UiButton variant="secondary" onClick={onAdvancedEdit} type="button">
              <PencilSimple aria-hidden size={14} />
              {t("actions.advancedEdit")}
            </UiButton>
          </header>
          <UiDisclosure open title={t("review.version",{version:detail.query_version})}><UiMessage literal>{detail.query_text}</UiMessage></UiDisclosure>
        </section>
        {changed ? (
          <UiDisclosure title={t("review.comparePrevious")}>
            <UiMessage literal>{detail.previous_query_text ?? ""}</UiMessage>
          </UiDisclosure>
        ) : null}
        <UiStack>
          <div>
            <strong>{t("fields.includeTerms")}</strong>
            <p>{detail.structured_terms.include.join(" · ") || t("review.none")}</p>
          </div>
          <div>
            <strong>{t("fields.excludeTerms")}</strong>
            <p>{detail.structured_terms.exclude.join(" · ") || t("review.none")}</p>
          </div>
          <div>
            <strong>{t("fields.aliases")}</strong>
            <p>{detail.structured_terms.aliases.join(" · ") || t("review.none")}</p>
          </div>
        </UiStack>
        <UiSelectField
          label={t("review.decision")}
          hint={t("review.decisionHelp")}
          value={decision} onChange={decide}
          name="decision"
          options={[
            { value: "approved", label: t("review.actions.approve") },
            { value: "rejected", label: t("review.actions.reject") },
          ]}
        />
        {(!detail.authored || decision!=="approved") && <UiLabeledInput
          label={t("fields.evidence")}
          hint={t("review.evidenceHelp")}
          maxLength={500}
          name="evidence"
          required
          rows={3}
        />}
        {error ? <UiNotice tone="error">{error}</UiNotice> : null}
        <UiButton variant="primary" disabled={busy} type="submit">
          <CheckCircle aria-hidden size={15} />
          {busy ? t("actions.saving") : t("review.actions.save")}
        </UiButton>
      </UiStack>
    </form>
  );
}

function QueryForm({
  busy,
  connectors,
  error,
  initial,
  onSubmit,
  t,
  timezone,
}: {
  busy: boolean;
  connectors: Connector[];
  error: string | null;
  initial: QueryDetail | null;
  onSubmit: (form: FormData) => void;
  t: ReturnType<typeof useTranslations<"AdminWorkspace.data.acquisition">>;
  timezone: string;
}) {
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit(new FormData(event.currentTarget));
      }}
    >
      <UiStack>
        <p>{t("drawers.query.body")}</p>
        {connectors.length ? (
          <>
            <UiSelectField
              label={t("fields.connector")}
              hint={t("fields.connectorHelp")}
              name="source_key"
              required
              options={[...connectors.map((source) => ({ value: source.source_key, label: source.name }))]}
            />
            <UiLabeledInput
              label={t("fields.queryText")}
              hint={t("fields.queryTextHelp")}
              defaultValue={initial?.query_text ?? ""}
              maxLength={50000}
              name="query_text"
              literal
              required
              rows={7}
            />
            <UiChipRow>
              <UiLabeledInput
                label={t("fields.includeTerms")}
                defaultValue={initial?.structured_terms.include.join("\n") ?? ""}
                name="include_terms"
                rows={3}
              />
              <UiLabeledInput
                label={t("fields.excludeTerms")}
                defaultValue={initial?.structured_terms.exclude.join("\n") ?? ""}
                name="exclude_terms"
                rows={3}
              />
            </UiChipRow>
            <UiLabeledInput
              label={t("fields.aliases")}
              hint={t("fields.termsHelp")}
              defaultValue={initial?.structured_terms.aliases.join("\n") ?? ""}
              name="aliases"
              rows={2}
            />
            <UiSelectField
              label={t("fields.cadence")}
              defaultValue={initial?.cadence ?? "manual"}
              name="cadence"
              options={[
                { value: "manual", label: t("cadence.manual") },
                { value: "ad-hoc", label: t("cadence.ad-hoc") },
                { value: "weekly", label: t("cadence.weekly") },
                { value: "monthly", label: t("cadence.monthly") },
              ]}
            />
            <UiFormGrid>
              <UiLabeledInput
                label={t("fields.periodStart")}
                defaultValue={initial?.default_period?.start ?? ""}
                name="period_start"
                type="date"
              />
              <UiLabeledInput
                label={t("fields.periodEnd")}
                defaultValue={initial?.default_period?.end ?? ""}
                name="period_end"
                type="date"
              />
            </UiFormGrid>
            <UiStack>
              <span>{t("fields.timezone")}</span>
              <strong>{timezone}</strong>
            </UiStack>
          </>
        ) : (
          <UiStack>
            <Plug aria-hidden size={22} />
            <strong>{t("connectors.required")}</strong>
            <p>{t("connectors.requiredHelp")}</p>
          </UiStack>
        )}
        {error ? <UiNotice tone="error">{error}</UiNotice> : null}
        <UiButton variant="primary" disabled={busy || !connectors.length} type="submit">
          {busy ? t("actions.saving") : t("actions.saveQuery")}
        </UiButton>
      </UiStack>
    </form>
  );
}

export function ImportForm({
  uploads = [],
  allowContentRevisions = false,
  canCancelUpload,
  onCancelUpload,
  onRefreshStatus,
  simple = false,
  busy,
  connectors,
  error,
  locale,
  onRegisterQuery,
  onSubmit,
  queries,
  readyForImport,
  result,
  t,
  timezone,
}: {
  uploads?: UploadSnapshot[];
  allowContentRevisions?: boolean;
  canCancelUpload: boolean;
  onCancelUpload: () => void;
  onRefreshStatus: () => void;
  simple?: boolean;
  busy: boolean;
  connectors: Connector[];
  error: string | null;
  locale: string;
  onRegisterQuery?: () => void;
  onSubmit: (form: FormData) => void;
  queries: QuerySummary[];
  readyForImport: boolean;
  result: ImportItem | null;
  t: ReturnType<typeof useTranslations<"AdminWorkspace.data.acquisition">>;
  timezone: string;
}) {
  const spaces=useTranslations("SearchSpaces");
  const [evidenceClass, setEvidenceClass] = useState<"operator_attested" | "unavailable">(
    !simple && queries.length ? "operator_attested" : "unavailable",
  );
  const [fileTimezone, setFileTimezone] = useState(
    isIanaTimezone(timezone) ? timezone : DEFAULT_WORKSPACE_TIMEZONE,
  );
  const selected = queries[0] ?? null;
  const [file,setFile] = useState<File|null>(null);
  const [coverage,setCoverage] = useState<Awaited<ReturnType<typeof previewImport>>|null>(null);
  const [unreadable,setUnreadable] = useState(false);
  useEffect(()=>{
    if(!file)return;
    const controller=new AbortController();
    void previewImport(file,fileTimezone,controller.signal).then(value=>{
      if(!controller.signal.aborted)setCoverage(value);
    },()=>{
      if(!controller.signal.aborted)setUnreadable(true);
    });
    return ()=>controller.abort();
  },[file,fileTimezone]);
  const duplicate=Boolean(file && fileInFlight(uploads,file));
  const progressPercent =
    result?.failure?.code === "content_already_accepted" ? null : result?.progress.percent;
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if(!coverage?.from || !coverage.to || duplicate || busy || !readyForImport)return;
        const data=new FormData(event.currentTarget);
        if(coverage.records)data.set("preview_records",String(coverage.records));
        onSubmit(data);
      }}
    >
      <UiStack>
        <p>{t(simple ? "manualImport.intro" : "drawers.import.bodyV2")}</p>
        <UiSelectField
          label={t(simple ? "manualImport.source" : "fields.connector")}
          defaultValue={selected?.source_key ?? connectors[0]?.source_key}
          name="source_key"
          required
          options={[...connectors.map((source) => ({ value: source.source_key, label: source.name }))]}
        />
        {allowContentRevisions ? (
          <Toggle
            name="content_revision_mode"
            value="revise_existing"
            disabled={busy}
            label={
              <>
                {" "}
                <span>
                  <strong>{t("contentRevisions.label")}</strong>
                  <span>{t("contentRevisions.help")}</span>
                </span>
              </>
            }
          />
        ) : null}
        <UiDisclosure open={!simple} title={t(simple ? "manualImport.optionalQuery" : "queryEvidence.title")}>
          <UiFieldset title={t("queryEvidence.title")}>
            <Radios
              name="query_evidence_class"
              label={t("queryEvidence.title")}
              items={[t("queryEvidence.attested"), t("queryEvidence.unavailable")]}
              values={["operator_attested", "unavailable"]}
              disabledItems={queries.length ? [] : ["operator_attested"]}
              value={evidenceClass}
              change={(v) =>
                setEvidenceClass(v === "operator_attested" ? "operator_attested" : "unavailable")
              }
            />
            <p>{t("queryEvidence.attestedHelp")}</p>
            {evidenceClass === "operator_attested" && queries.length ? (
              <UiSelectField
                label={t("queryEvidence.registeredQuery")}
                name="query_ref"
                required
                options={[
                  ...queries.map((query) => ({
                    value: `${query.source_key}:${query.version}`,
                    label: t("queryEvidence.queryVersion", { version: query.version }),
                  })),
                ]}
              />
            ) : null}
            {onRegisterQuery ? (
              <UiButton variant="secondary" onClick={onRegisterQuery} type="button">
                <PencilSimple aria-hidden size={14} />
                {t("queryEvidence.registerExecuted")}
              </UiButton>
            ) : null}
            <p>{t("queryEvidence.unavailableHelp")}</p>
            {evidenceClass === "unavailable" ? (
              <UiSelectField
                label={t("queryEvidence.reason")}
                defaultValue={simple ? "source_context_unavailable" : "provider_did_not_embed_query"}
                name="unavailable_reason"
                required
                options={[
                  { value: "historical_export", label: t("queryEvidence.reasons.historical_export") },
                  {
                    value: "provider_did_not_embed_query",
                    label: t("queryEvidence.reasons.provider_did_not_embed_query"),
                  },
                  {
                    value: "source_context_unavailable",
                    label: t("queryEvidence.reasons.source_context_unavailable"),
                  },
                  { value: "other", label: t("queryEvidence.reasons.other") },
                ]}
              />
            ) : null}
          </UiFieldset>
        </UiDisclosure>
        {!readyForImport ? (
          <div role="status">
            <UiStack>
              <WarningCircle aria-hidden size={17} />
              <div>
                <strong>{t("importReadiness.blockedTitle")}</strong>
                <p>{t("importReadiness.blockedBody")}</p>
              </div>
            </UiStack>
          </div>
        ) : null}
        <UiFileDrop
          label={t("fields.file")}
          hint={t(simple ? "manualImport.fileHelp" : "fields.fileHelp")}
          idle={spaces("drop")} active={spaces("releaseFile")}
          accept=".csv,.csv.gz,text/csv,application/gzip,application/x-gzip"
          disabled={busy||!readyForImport}
          name="file" required
          onFile={value=>{if(value!==file){setCoverage(null);setUnreadable(false);setFile(value);}}}
        />
        <UiHiddenField name="period_start" value={coverage?.from ?? ""}/>
        <UiHiddenField name="period_end" value={coverage?.to ?? ""}/>
        {unreadable ? <UiNotice tone="error">{spaces(file?.name.endsWith(".gz")?"invalidGzip":"invalidDates")}</UiNotice>
          : coverage ? <UiStack>
            <span>{coverage.records ? spaces("fileCoverage",{count:coverage.records}) : spaces("manualDates")}</span>
            <UiPeriod value={coverage} earliest={coverage.from} today={workspaceToday(isIanaTimezone(timezone) ? timezone : DEFAULT_WORKSPACE_TIMEZONE)}
              timezone={fileTimezone} exactDates phone={window.matchMedia("(max-width: 800px)").matches}
              onApply={period=>setCoverage({...coverage,...period})}/>
          </UiStack> : file ? <span role="status">{spaces("readingDates")}</span> : null}
        <WorkspaceTimezoneField
          ariaLabel={t("fields.fileTimezone")}
          disabled={busy}
          hint={t("fields.fileTimezoneHelp")}
          label={t("fields.fileTimezone")}
          onChange={zone=>{if(zone!==fileTimezone){setCoverage(null);setUnreadable(false);setFileTimezone(zone);}}}
          value={fileTimezone}
        />
        {result ? (
          <div aria-live="polite">
            <UiStack>
              <ImportReceipt item={{...result,progress:{...result.progress,percent:progressPercent??null}}}/>
              <ImportFailureNotice item={result} t={t} />
              {result.observed ? <span>{observedSummary(result, locale, t)}</span> : null}
            </UiStack>
          </div>
        ) : null}
        {canCancelUpload ? (
          <UiButton variant="secondary" onClick={onCancelUpload} type="button">
            {t("actions.cancelUpload")}
          </UiButton>
        ) : result && !activeTransfer(uploads,result.id) && !isImportTerminal(result) ? (
          <UiButton variant="secondary" disabled={busy} onClick={onRefreshStatus} type="button">
            {t(canConfirmImportUpload(result) ? "actions.confirmUpload" : "actions.refreshStatus")}
          </UiButton>
        ) : null}
        {error ? <UiNotice tone="error">{error}</UiNotice> : null}
        <UiButton variant="primary" disabled={busy||duplicate||!readyForImport||!coverage?.from||!coverage.to} type="submit">
          <UploadSimple aria-hidden size={15} />
          {busy ? t("actions.uploading") : t("actions.importCsv")}
        </UiButton>
      </UiStack>
    </form>
  );
}

export function ImportFailureNotice({
  item,
  t,
  compact = false,
}: {
  item: Pick<ImportItem, "failure" | "recovery">;
  t: ReturnType<typeof useTranslations<"AdminWorkspace.data.acquisition">>;
  compact?: boolean;
}) {
  if (!item.failure || item.failure.code === "content_already_accepted") return null;
  const actionable = [
    "source_timezone_required",
    "source_timezone_invalid",
    "source_timestamp_required",
    "source_timestamp_invalid",
    "source_timestamp_ambiguous",
    "source_timestamp_nonexistent",
  ];
  const label = item.failure.code.startsWith("content_revision_")
    ? t("contentRevisions.conflict")
    : actionable.includes(item.failure.code)
      ? t(`importFailures.${item.failure.code}`)
      : t(
          item.recovery?.recoverable_from_storage ? "history.retryExplanation" : "history.failureExplanation",
        );
  return compact ? <span>{label}</span> : <UiNotice tone="error">{label}</UiNotice>;
}

function AcquisitionSkeleton({ compact = false }: { compact?: boolean }) {
  const t = useTranslations("AdminWorkspace");
  return <UiSkeleton label={t("data.corpusReadiness.loading")} lines={compact ? 3 : 4} />;
}

function buildSlotViews(slots: PlanSlot[], currentSlots: PlanSlot[] = []): SlotView[] {
  return buildAcquisitionSlotViews(slots, currentSlots);
}

function activeQuery(slot:PlanSlot|null){
  if(!slot)return null;
  return [...slot.query_versions].filter((query)=>!["retired","superseded"].includes(query.status))
    .sort((left,right)=>right.version-left.version)[0]??null;
}

function scopeIcon(scope:PlanSlot["scope"]){
  if(scope==="primary_brand")return <Target aria-hidden size={19}/>;
  if(scope==="category")return <Stack aria-hidden size={19}/>;
  if(scope==="competitor")return <UsersThree aria-hidden size={19}/>;
  return <BookmarkSimple aria-hidden size={19}/>;
}
function planTone(state:string){if(state==="current")return "good" as const;if(state==="ready"||state==="draft")return "warning" as const;if(state==="stale")return "danger" as const;return "not_available" as const;}
function termList(value:FormDataEntryValue|null){return [...new Set(String(value??"").split(/[\n,]/gu).map((term)=>term.trim()).filter(Boolean))];}
function blockerLabel(t:ReturnType<typeof useTranslations<"AdminWorkspace.data.acquisition">>,blocker:string,count=1){
  const [code]=blocker.split(":");
  const known=["draft_required","authority_drift","primary_slot_required","query_required","query_source_unavailable","query_review_required","query_rejected","category_identity_required","category_identity_ambiguous","governance_unavailable"];
  if(code === "slot_reconcile_required" || code === "slot_authority_stale") return t(`blockers.items.${code}`,{count});
  return known.includes(code!)?t(`blockers.items.${code}`):t("blockers.items.unknown");
}
function generationBlockerLabel(t:ReturnType<typeof useTranslations<"AdminWorkspace.data.acquisition">>,blocker:string){
  const known=["hard_cap_insufficient","connector_unavailable","primary_slot_required","category_slot_required","competitor_slot_drift","retired_competitor_slot_present","acquisition_brief_required","acquisition_brief_drift","acquisition_provider_contract_unavailable","knowledge_context_drift","provider_unavailable"];
  return known.includes(blocker)?t(`generation.blockers.${blocker}`):t("generation.blockers.unknown");
}
function observedSummary(item:ImportItem,locale:string,
  t:ReturnType<typeof useTranslations<"AdminWorkspace.data.acquisition">>){
  if(!item.observed)return "";
  const period=item.observed.period;
  if(!period)return t("observed.notAvailable");
  const dates=new Intl.DateTimeFormat(locale,{dateStyle:"medium",timeZone:"UTC"});
  return dates.formatRange(new Date(period.start),new Date(period.end));
}
function isAbort(error:unknown){return error instanceof DOMException&&error.name==="AbortError";}
function message(error:unknown,fallback:string){return error instanceof Error&&error.message?error.message:fallback;}

async function requestJson<T=unknown>(url:string,body:unknown,key=crypto.randomUUID(),transport:typeof fetch=fetch):Promise<T>{
  const response=await transport(url,{body:JSON.stringify(body),cache:"no-store",headers:{"Content-Type":"application/json","Idempotency-Key":key},method:"POST"});
  const payload=await response.json() as T&{message?:string;error?:string};
  if(!response.ok)throw new Error(payload.message??payload.error??"Request failed.");
  return payload;
}

type ImportCreatePayload={import:ImportItem;polling_url:string;upload:{parts:Array<{part_number:number;expected_size_bytes:number;upload_url:string}>}|null};
type ImportPollPayload={import:ImportItem;polling_url?:string};

async function uploadMultipart(file:File,authority:NonNullable<ImportCreatePayload["upload"]>,onProgress:(percent:number)=>void,requestRef:{current:XMLHttpRequest|null},cancelled:()=>boolean){
  let offset=0;
  for(const part of authority.parts){
    if(cancelled())throw new DOMException("Upload aborted","AbortError");
    const slice=file.slice(offset,offset+part.expected_size_bytes,file.type);
    await new Promise<void>((resolve,reject)=>{
      const request=new XMLHttpRequest();requestRef.current=request;
      request.open("PUT",part.upload_url,true);request.setRequestHeader("x-upsert","false");
      request.upload.onprogress=(event)=>onProgress(Math.min(99,Math.floor(((offset+event.loaded)/file.size)*100)));
      request.onerror=()=>reject(new Error("Signed upload transport failed."));
      request.onabort=()=>reject(new DOMException("Upload aborted.","AbortError"));
      request.onload=()=>request.status>=200&&request.status<300?resolve():reject(new Error(`Signed upload failed (${request.status}).`));
      const body=new FormData();body.append("cacheControl","3600");body.append("",new File([slice],`${file.name}.part-${String(part.part_number).padStart(5,"0")}`,{type:file.type||"text/csv"}));request.send(body);
    });
    offset+=part.expected_size_bytes;onProgress(Math.min(99,Math.floor((offset/file.size)*100)));
  }
  requestRef.current=null;if(offset!==file.size)throw new Error("Multipart upload size mismatch.");
}

function mergeHistory(current: ImportItem[] | null, next: ImportItem[]) {
  const byId = new Map((current ?? []).map((item) => [item.id, item]));
  for (const item of next) byId.set(item.id, replaceMonitoredImport(byId.get(item.id) ?? null, item) ?? item);
  return [...byId.values()].sort((left, right) => right.created_at.localeCompare(left.created_at) || right.id.localeCompare(left.id));
}

function replaceImport(current:ImportItem[]|null,next:ImportItem){
  if(!current)return [next];const found=current.some((item)=>item.id===next.id);
  return found?current.map((item)=>item.id===next.id?next:item):[next,...current];
}

/** A calendar date has no UTC offset. Only instants follow the workspace zone. */
export function searchDate(value:string,locale:string,zone:string){
  const timeZone=/^\d{4}-\d{2}-\d{2}$/u.test(value)?"UTC":zone;
  return new Intl.DateTimeFormat(locale,{dateStyle:"medium",timeZone}).format(new Date(value));
}

export function searchState(hasQuery:boolean,capture:Pick<Capture,"status"|"quote">|undefined,summary:Partial<ImportSummaryCounts>|undefined,count:number,draft:boolean){
  if(!hasQuery)return "empty";
  if(draft)return "ready";
  if(capture?.status==="paused_budget")return "paused";
  if(["queued","sending","importing"].includes(capture?.status??"")||summary?.processing_count||summary?.uploading_count)return "running";
  if(["failed","partial"].includes(capture?.status??"")||(!count&&summary?.failed_count))return "failed";
  if(count>0)return "data";
  return capture?.quote?"ready":"upload";
}

function CopySearch({text}:{text:string}){
  const t=useTranslations("SearchSpaces");
  const [label,set]=useState("copy");
  return <UiButton variant="quiet" onClick={async()=>{
    try{await navigator.clipboard.writeText(text);set("copied");}catch{set("error");}
  }}>{t(label)}</UiButton>;
}

function shortFileName(name:string) {
  const characters=Array.from(name);
  return characters.length>24 ? characters.slice(0,13).join("")+"…"+characters.slice(-9).join("") : name;
}

function ImportFileName({name}:{name:string|null}) {
  const t=useTranslations("AdminWorkspace.data.acquisition");
  const words=useTranslations("ImportReceipts");
  if(!name) return <span>{t("history.unnamed")}</span>;
  const label=shortFileName(name);
  return <UiChipRow><span title={name}>{label}</span>
    {name!==label && <UiHelp content={{title:words("file"),body:name}}/>}
  </UiChipRow>;
}

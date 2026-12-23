"use client";
import { UiHiddenField } from "@/components/ui/UiField";
import { UiSection, UiStack, UiProperty, UiProperties, UiDisclosure } from "../ui/UiSheet";
import { UiChipRow, UiTag } from "../ui/UiTag";
import { UiLabeledInput } from "../ui/UiField";
import { UiSkeleton } from "../ui/UiEmpty";
import { Toggle, UiSelectField } from "../ui/primitives/inputs";
import { Overlay } from "../ui/primitives/surfaces";
import { Button as UiButton } from "../ui/primitives/button";

import {
  ArrowLeft,
  ArrowRight,
  ArrowsMerge,
  Check,
  CircleNotch,
  Eye,
  NotePencil,
  PencilSimple,
  Plus,
  ShieldCheck,
  Warning,
  X,
} from "@phosphor-icons/react";
import { useLocale, useTranslations } from "next-intl";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { formatAdminDate, formatAdminNumber } from "@/components/admin/AdminWorkspacePrimitives";
import {
  SIGNAL_SEMANTIC_CONTEXT_ANNOTATION_TYPES_UI,
  SIGNAL_SEMANTIC_CONTEXT_REVIEW_REASONS_UI,
  createSignalSemanticContextMutationLockV1,
  handleSignalSemanticContextCreationKeyV1,
  handleSignalSemanticContextDecisionKeyV1,
  signalSemanticContextAnnotationResolutionsV1,
  signalSemanticContextBoundedPendingSelectionV1,
  signalSemanticContextReviewRangeV1,
  signalSemanticContextSelectionWithinVisiblePageV1,
  submitSignalSemanticContextBulkApprovalFormUiV2,
  submitSignalSemanticContextDeliberateApprovalFormUiV2,
  submitSignalSemanticContextAnnotationResolutionFormUiV1,
  submitSignalSemanticContextGuidedRejectUiV1,
  submitSignalSemanticContextLocaleAuthorityFormUiV1,
  submitSignalSemanticContextMergeUiV1,
  parseSignalSemanticContextOrdinaryEditFormV1,
  parseSignalSemanticContextCreateFormV1,
  signalSemanticContextCreationGuidanceUrlV1,
  signalSemanticContextOrdinaryApplicabilityOptionsV1,
  submitSignalSemanticContextCreateUiV1,
  submitSignalSemanticContextOrdinaryCommandUiV1,
  type SignalSemanticContextAnnotationResolutionUi,
  type SignalSemanticContextAnnotationResolutionIntentUi,
  type SignalSemanticContextAnnotationTypeUi,
  type SignalSemanticContextReviewReasonUi,
} from "@/lib/data-os/signal-semantic-context-review-ui";

type Disposition = "pending" | "approved" | "rejected" | "merged" | "archived";
type DetailMode =
  | "view"
  | "approve"
  | "correct"
  | "reject"
  | "annotate"
  | "resolve_annotation"
  | "locale_authority";
type CreationGuidance = {
  exact_collision: {
    element_key: string;
    display_text: string;
    element_kind: string;
    scope: string | null;
    locale: string | null;
    applicability_state: string;
  } | null;
  suggestions: Array<{
    element_key: string;
    display_text: string;
    element_kind: string;
    scope: string | null;
    locale: string | null;
    applicability_state: string;
  }>;
  writes_performed: false;
  provider_calls: 0;
};

type ReviewElement = {
  element_key: string;
  element_version: number;
  state_token: string;
  lifecycle_state: "active" | "archived";
  undo_target_version: number | null;
  element_kind: string;
  canonical_key: string;
  display_text: string;
  scope: string | null;
  entity_type: string | null;
  locale: string | null;
  relation_kind: string | null;
  relation_target_key: string | null;
  disposition: Disposition;
  review_state: "ready" | "exception" | "resolved";
  automatic_policy: {
    contract_version: string;
    outcome: "ready" | "exception";
    reasons: string[];
    authority: "server_owned";
    provider_prose_used_as_evidence: false;
  } | null;
  origin: string;
  provenance: { proposed_at: string; decided_at: string | null };
  applicability: {
    contract_version: "signal-semantic-context-effective-applicability-v1";
    effective_state: "workspace_inherited" | "explicit_global" | "explicit_locale" | "unresolved";
    locale_state: "explicit" | "global_unassigned" | "global_resolved" | "workspace_inherited";
    locale: string | null;
    market_state: "sealed" | "global_unassigned";
    generation_locales: string[];
    generation_markets: string[];
    source: string | null;
  };
  locale_authority: {
    state: "global" | "locale_specific" | "sealed_existing_locale" | "workspace_inherited" | "unresolved";
    locale: string | null;
    lifecycle: "pending_reapproval" | "reviewed" | "not_decided";
    basis: {
      reason: SignalSemanticContextReviewReasonUi | null;
      rationale: string;
      reviewer: "authenticated_operator";
    } | null;
  };
  evidence_summary: {
    count: number;
    distinct_sources: number;
    relations: { supports: number; limits: number; contradicts: number };
  };
  attention: {
    authoritative: false;
    needs_locale_review: boolean;
    locale_reasons: string[];
    needs_evidence_review: boolean;
    evidence_reasons: string[];
    duplicates: {
      authoritative: false;
      exact: boolean;
      exact_count: number;
      display: boolean;
      display_count: number;
    };
  };
};

type EvidenceSource = {
  relation: "supports" | "limits" | "contradicts";
  source_type: string;
  source_kind: string;
  source_title: string;
  section_label: string;
  source_context: {
    label: "context_supplied_to_model" | "operator_authored_input";
    preview: string | null;
    truncated: boolean;
    redacted: boolean;
    pinpoint_citation: false;
  };
  applicability: { locales: string[]; markets: string[]; state: "explicit" | "not_declared" };
  generation_state: "validated_at_generation";
  current_state: "current" | "inactive" | "unavailable";
};

type ReviewAnnotation = {
  annotation_key: string;
  annotation_version: number;
  annotation_type: SignalSemanticContextAnnotationTypeUi;
  state: "open" | "resolved";
  resolution: SignalSemanticContextAnnotationResolutionUi | null;
  reason: SignalSemanticContextReviewReasonUi;
  rationale: string;
  resolution_basis: {
    state: "complete" | "missing_historical" | "not_applicable";
    reason: SignalSemanticContextReviewReasonUi | null;
    rationale: string | null;
    reviewer: "authenticated_operator" | null;
  };
  related_elements: Array<{ element_key: string; element_kind: string; display_text: string }>;
  created_at: string;
};

type AnnotationResolutionDraft = {
  annotation: ReviewAnnotation;
  resolution: SignalSemanticContextAnnotationResolutionUi;
  intent: SignalSemanticContextAnnotationResolutionIntentUi;
};

type ReviewDetail = {
  element: ReviewElement;
  evidence: EvidenceSource[];
  review_annotations: ReviewAnnotation[];
  merge_lineage: Array<{
    role: "source" | "target";
    source_element_key: string;
    target_element_key: string;
    reason: string;
    rationale: string;
    created_at: string;
  }>;
  decision_basis: {
    state: "complete" | "missing_historical" | "not_applicable";
    contract_version: string | null;
    reason: SignalSemanticContextReviewReasonUi | null;
    rationale: string | null;
    decided_at: string | null;
    reviewer: "authenticated_operator" | null;
  };
  lineage: { element_version: number; origin: string; append_only: true };
};

type ReviewPage = {
  generation: {
    generation_key: string;
    generation_version: number;
    primary_locale: string;
    locale_variants: string[];
    markets: string[];
    timezone: string;
  };
  total: number;
  page_size: 20 | 40;
  next_cursor: string | null;
  elements: ReviewElement[];
  facets: {
    element_kinds: Record<string, number>;
    scopes: Record<string, number>;
    dispositions: Record<string, number>;
    review_states: { ready: number; exception: number; resolved: number };
  };
};

const EMPTY_REVIEW_STATE_COUNTS: ReviewPage["facets"]["review_states"] = {
  ready: 0,
  exception: 0,
  resolved: 0,
};

type PublicationPreflight = {
  generation_key: string;
  generation_version: number;
  counts: Record<string, number>;
  collisions: string[][];
  blockers: string[];
  publishable: boolean;
  digest_refs: { candidate: string; evidence: string; review: string; authority: string; pack: string };
  writes_performed: false;
  provider_calls: 0;
};

type Filters = {
  disposition: Disposition | "all";
  kind: string;
  scope: string;
  locale: "all" | "explicit" | "unassigned" | "global" | "needs_review";
  evidence:
    | "all"
    | "needs_review"
    | "one_source_only"
    | "supports_only"
    | "has_limits"
    | "has_contradictions";
  duplicate: "all" | "exact" | "display";
};

const initialFilters: Filters = {
  disposition: "all",
  kind: "all",
  scope: "all",
  locale: "all",
  evidence: "all",
  duplicate: "all",
};

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { cache: "no-store", ...init });
  const payload = (await response.json().catch(() => null)) as
    | ({ error?: string; message?: string } & T)
    | null;
  if (!response.ok) throw new Error(payload?.message ?? payload?.error ?? "request_failed");
  return payload as T;
}

function idempotencyKey(action: string) {
  return `semantic-context:${action}:${crypto.randomUUID()}`;
}

function annotationKey(action: string) {
  return `${action}:${crypto.randomUUID()}`;
}

export function SemanticContextReviewWorkbench({
  automaticMode = false,
  draftWritable = true,
  generationKey,
  onMutation,
  reviewWritable,
  workspaceId
}: {
  automaticMode?: boolean;
  draftWritable?: boolean;
  generationKey: string;
  onMutation: () => Promise<void>;
  reviewWritable: boolean;
  workspaceId: string;
}) {
  const t = useTranslations("AdminWorkspace.brandOs.semanticContext");
  const locale = useLocale();
  const base = `/api/data-os/signal/${workspaceId}/semantic-context`;
  const [page, setPage] = useState<ReviewPage | null>(null);
  const [detail, setDetail] = useState<ReviewDetail | null>(null);
  const [detailKey, setDetailKey] = useState<string | null>(null);
  const [detailMode, setDetailMode] = useState<DetailMode>("view");
  const [creationOpen,setCreationOpen]=useState(false);
  const [creationGuidance,setCreationGuidance]=useState<CreationGuidance|null>(null);
  const [creationGuidanceLoading,setCreationGuidanceLoading]=useState(false);
  const [annotationResolutionDraft, setAnnotationResolutionDraft] =
    useState<AnnotationResolutionDraft | null>(null);
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [filters, setFilters] = useState<Filters>(initialFilters);
  const [cursor, setCursor] = useState<string | null>(null);
  const [cursorHistory, setCursorHistory] = useState<Array<string | null>>([]);
  const [selected, setSelected] = useState<Map<string, ReviewElement>>(new Map());
  const [mergeOpen, setMergeOpen] = useState(false);
  const [bulkApproveOpen, setBulkApproveOpen] = useState(false);
  const [localeAuthorityOpen, setLocaleAuthorityOpen] = useState(false);
  const [preflight, setPreflight] = useState<PublicationPreflight | null>(null);
  const [preflightLoading, setPreflightLoading] = useState(false);
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [errorRecovery, setErrorRecovery] = useState<"page" | "preflight" | "none">("none");
  const reviewOpenerRef = useRef<HTMLButtonElement | null>(null);
  const creationOpenerRef=useRef<HTMLButtonElement|null>(null);
  const activeFormRef = useRef<HTMLFormElement | null>(null);
  const mutationLockRef = useRef(createSignalSemanticContextMutationLockV1());

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(query.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    setCursor(null);
    setCursorHistory([]);
    setSelected(new Map());
    setMergeOpen(false);
    setBulkApproveOpen(false);
    setLocaleAuthorityOpen(false);
  }, [debouncedQuery, filters]);

  useEffect(() => {
    setSelected(new Map());
    setMergeOpen(false);
    setBulkApproveOpen(false);
    setLocaleAuthorityOpen(false);
  }, [cursor]);

  function beginMutation(label: string) {
    if (!mutationLockRef.current.begin()) return false;
    setBusy(label);
    setError(null);
    setErrorRecovery("none");
    return true;
  }

  function endMutation() {
    mutationLockRef.current.end();
    setBusy(null);
  }

  const loadPage = useCallback(async (signal?: AbortSignal) => {
    const params = new URLSearchParams({ page_size: "20" });
    if (debouncedQuery) params.set("search", debouncedQuery);
    if (filters.disposition !== "all") params.set("disposition", filters.disposition);
    if (filters.kind !== "all") params.set("element_kind", filters.kind);
    if (filters.scope !== "all") params.set("scope", filters.scope);
    if (filters.locale !== "all") params.set("locale", filters.locale);
    if (filters.evidence !== "all") params.set("evidence", filters.evidence);
    if (filters.duplicate !== "all") params.set("duplicate", filters.duplicate);
    if (cursor) params.set("cursor", cursor);
    setLoading(true);
    setError(null);
    setErrorRecovery("none");
    try {
      setPage(await requestJson<ReviewPage>(`${base}/review?${params}`, { signal }));
    } catch (loadError) {
      if ((loadError as { name?: string }).name !== "AbortError") {
        setError(loadError instanceof Error ? loadError.message : t("reviewWorkbench.errors.load"));
        setErrorRecovery("page");
      }
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [base, cursor, debouncedQuery, filters, t]);

  useEffect(() => {
    const controller = new AbortController();
    void loadPage(controller.signal);
    return () => controller.abort();
  }, [loadPage]);

  const loadDetail = useCallback(async (elementKey: string) =>
    requestJson<ReviewDetail>(`${base}/review/${encodeURIComponent(elementKey)}`), [base]);

  async function openDetail(elementKey: string, opener: HTMLButtonElement) {
    setCreationOpen(false);
    reviewOpenerRef.current = opener;
    setDetailKey(elementKey);
    setDetailMode("view");
    setAnnotationResolutionDraft(null);
    setDetail(null);
    setDetailError(null);
    setDetailLoading(true);
    setError(null);
    try {
      setDetail(await loadDetail(elementKey));
    } catch (loadError) {
      setDetailError(loadError instanceof Error ? loadError.message : t("reviewWorkbench.errors.detail"));
    } finally {
      setDetailLoading(false);
    }
  }

  async function retryDetail() {
    if (!detailKey) return;
    setDetail(null);
    setDetailError(null);
    setDetailLoading(true);
    try {
      setDetail(await loadDetail(detailKey));
    } catch (loadError) {
      setDetailError(loadError instanceof Error ? loadError.message : t("reviewWorkbench.errors.detail"));
    } finally {
      setDetailLoading(false);
    }
  }

  function closeDetail() {
    setDetailKey(null);
    setDetail(null);
    setDetailError(null);
    setDetailMode("view");
    setAnnotationResolutionDraft(null);
  }

  function openCreation(opener:HTMLButtonElement){creationOpenerRef.current=opener;closeDetail();
    setCreationGuidance(null);setCreationOpen(true);setError(null);}
  function closeCreation(){setCreationOpen(false);setCreationGuidance(null);}
  async function previewCreation(form:FormData){
    const locales=page?.generation.locale_variants??[];
    const values=parseSignalSemanticContextCreateFormV1(form,locales);if(!values){setCreationGuidance(null);return;}
    setCreationGuidanceLoading(true);try{setCreationGuidance(await requestJson<CreationGuidance>(
      signalSemanticContextCreationGuidanceUrlV1({base,generationKey,values})));}
    catch(loadError){setError(loadError instanceof Error?loadError.message:t("reviewWorkbench.creation.invalid"));}
    finally{setCreationGuidanceLoading(false);}
  }
  async function createElement(form:FormData){
    const locales=page?.generation.locale_variants??[];
    const values=parseSignalSemanticContextCreateFormV1(form,locales);if(!values){setError(t("reviewWorkbench.creation.invalid"));return;}
    if(!beginMutation("create"))return;
    try{const result=await submitSignalSemanticContextCreateUiV1({request:requestJson,base,generationKey,values,
      idempotencyKey:idempotencyKey("create-element")}) as {collision?:boolean;element_key?:string};
      closeCreation();await Promise.all([loadPage(),onMutation()]);
      if(result.element_key&&result.collision){const button=creationOpenerRef.current;if(button)await openDetail(result.element_key,button);}}
    catch(mutationError){setError(mutationError instanceof Error?mutationError.message:t("reviewWorkbench.creation.invalid"));}
    finally{endMutation();}
  }

  async function refreshAfterMutation() {
    setPreflight(null);
    closeDetail();
    setSelected(new Map());
    setBulkApproveOpen(false);
    setLocaleAuthorityOpen(false);
    await Promise.all([loadPage(), onMutation()]);
  }

  async function approve(form: FormData) {
    if (!detail) return;
    const elementKey = detail.element.element_key;
    if (!beginMutation("approve")) return;
    try {
      const submitted = await submitSignalSemanticContextDeliberateApprovalFormUiV2({
        form, request: requestJson, base, generationKey, elementKey,
        idempotencyKey: idempotencyKey(`approve:${elementKey}`)
      });
      if (!submitted) { setError(t("errors.decision")); return; }
      await refreshAfterMutation();
    } catch (mutationError) {
      setError(mutationError instanceof Error ? mutationError.message : t("errors.decision"));
    } finally { endMutation(); }
  }

  async function bulkApprove(form: FormData) {
    const elements = page?.elements ?? [];
    const keys = [...selected.keys()];
    if (!signalSemanticContextBoundedPendingSelectionV1({ selectedKeys: keys, elements })) {
      setError(t("reviewWorkbench.bulk.invalid"));
      return;
    }
    if (form.get("confirmation") !== "apply_shared_decision_basis_to_all_selected_elements") {
      setError(t("reviewWorkbench.bulk.confirmationRequired"));
      return;
    }
    if (!beginMutation("bulk")) return;
    try {
      const submitted = await submitSignalSemanticContextBulkApprovalFormUiV2({
        form, request: requestJson, base, generationKey, elementKeys: keys,
        idempotencyKey: idempotencyKey("bulk-approve")
      });
      if (!submitted) { setError(t("reviewWorkbench.bulk.invalid")); return; }
      await refreshAfterMutation();
    } catch (mutationError) {
      setError(mutationError instanceof Error ? mutationError.message : t("errors.decision"));
    } finally { endMutation(); }
  }

  async function decideLocaleAuthority(form: FormData, elementKeys: string[], permittedLocales: string[]) {
    if (!beginMutation("locale-authority")) return;
    try {
      const submitted = await submitSignalSemanticContextLocaleAuthorityFormUiV1({
        form, request: requestJson, base, generationKey, elementKeys, permittedLocales,
        idempotencyKey: idempotencyKey("locale-authority")
      });
      if (!submitted) { setError(t("reviewWorkbench.localeAuthority.invalid")); return; }
      await refreshAfterMutation();
    } catch (mutationError) {
      setError(mutationError instanceof Error ? mutationError.message : t("reviewWorkbench.localeAuthority.invalid"));
    } finally { endMutation(); }
  }

  async function reject(form: FormData) {
    if (!detail) return;
    const reason = String(form.get("reason")) as SignalSemanticContextReviewReasonUi;
    const rationale = String(form.get("rationale") ?? "").trim();
    const elementKey = detail.element.element_key;
    if (!beginMutation("reject")) return;
    try {
      await submitSignalSemanticContextGuidedRejectUiV1({
        request: requestJson,
        base,
        generationKey,
        elementKey,
        reason,
        rationale,
        idempotencyKey: idempotencyKey(`reject:${elementKey}`)
      });
      await refreshAfterMutation();
    } catch (mutationError) {
      setError(mutationError instanceof Error ? mutationError.message : t("reviewWorkbench.errors.reject"));
    } finally { endMutation(); }
  }

  async function correct(form: FormData) {
    if (!detail) return;
    const values=parseSignalSemanticContextOrdinaryEditFormV1(form,detail.element.applicability.generation_locales);
    if(!values){setError(t("reviewWorkbench.errors.correct"));return;}
    if (!beginMutation("correct")) return;
    try {
      await submitSignalSemanticContextOrdinaryCommandUiV1({request:requestJson,base,generationKey,
        elementKey:detail.element.element_key,elementVersion:detail.element.element_version,
        stateToken:detail.element.state_token,action:"save",values,idempotencyKey:idempotencyKey("ordinary-save")});
      await refreshAfterMutation();
    } catch (mutationError) {
      setError(mutationError instanceof Error ? mutationError.message : t("reviewWorkbench.errors.correct"));
    } finally { endMutation(); }
  }
  async function ordinaryAction(action:"undo"|"archive"|"restore"){
    if(!detail||!beginMutation(action))return;
    try{await submitSignalSemanticContextOrdinaryCommandUiV1({request:requestJson,base,generationKey,
      elementKey:detail.element.element_key,elementVersion:detail.element.element_version,
      stateToken:detail.element.state_token,action,...(action==="undo"?{targetVersion:detail.element.undo_target_version??undefined}:{}),
      idempotencyKey:idempotencyKey(`ordinary-${action}`)});
      await refreshAfterMutation();}
    catch(mutationError){setError(mutationError instanceof Error?mutationError.message:t("reviewWorkbench.errors.correct"));}
    finally{endMutation();}
  }

  async function annotate(form: FormData) {
    if (!detail) return;
    const annotationType = String(form.get("annotation_type")) as SignalSemanticContextAnnotationTypeUi;
    const related = String(form.get("related_element_key") ?? "").trim();
    if (!beginMutation("annotate")) return;
    try {
      await requestJson(`${base}/annotations`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": idempotencyKey("annotate") },
        body: JSON.stringify({
          generation_key: generationKey,
          element_key: detail.element.element_key,
          annotation_key: annotationKey("review"),
          annotation_type: annotationType,
          reason: String(form.get("reason")),
          rationale: String(form.get("rationale") ?? "").trim(),
          related_element_keys: related ? [related] : []
        })
      });
      setDetail(await loadDetail(detail.element.element_key));
      setDetailMode("view");
      setPreflight(null);
    } catch (mutationError) {
      setError(mutationError instanceof Error ? mutationError.message : t("reviewWorkbench.errors.annotate"));
    } finally { endMutation(); }
  }

  function beginAnnotationResolution(annotation: ReviewAnnotation,
    resolution: SignalSemanticContextAnnotationResolutionUi,
    intent: SignalSemanticContextAnnotationResolutionIntentUi) {
    setAnnotationResolutionDraft({ annotation, resolution, intent });
    setDetailMode("resolve_annotation");
  }

  async function resolveAnnotation(form: FormData) {
    if (!detail || !annotationResolutionDraft) return;
    const draft=annotationResolutionDraft;
    if (!beginMutation(`${draft.intent}:${draft.annotation.annotation_key}`)) return;
    try {
      const submitted=await submitSignalSemanticContextAnnotationResolutionFormUiV1({
        form,intent:draft.intent,request:requestJson,base,generationKey,
        elementKey:detail.element.element_key,annotationKey:draft.annotation.annotation_key,
        resolution:draft.resolution,idempotencyKey:idempotencyKey(`${draft.intent}-annotation`)
      });
      if(!submitted){setError(t("reviewWorkbench.annotations.deliberate.invalid"));return;}
      setDetail(await loadDetail(detail.element.element_key));
      setPreflight(null);
      setDetailMode("view");setAnnotationResolutionDraft(null);
    } catch (mutationError) {
      setError(mutationError instanceof Error ? mutationError.message : t("reviewWorkbench.errors.annotate"));
    } finally { endMutation(); }
  }

  async function merge(form: FormData) {
    const elements = [...selected.values()];
    const targetKey = String(form.get("target_element_key") ?? "");
    const target = selected.get(targetKey);
    const sources = elements.filter((element) => element.element_key !== targetKey);
    const visibleElementKeys=(page?.elements??[]).map((element)=>element.element_key);
    if (!signalSemanticContextSelectionWithinVisiblePageV1({selectedKeys:[...selected.keys()],visibleElementKeys})
      ||!target || !sources.length || elements.some((element) => element.element_kind !== target.element_kind)) {
      setError(t("reviewWorkbench.merge.sameKindRequired"));
      return;
    }
    if (!beginMutation("merge")) return;
    try {
      const sourceDetails = await Promise.all(sources.map((source) => loadDetail(source.element_key)));
      const missingAnnotationKeys: Record<string, string> = {};
      sourceDetails.forEach((sourceDetail) => {
        const matching = sourceDetail.review_annotations.some((annotation) =>
          annotation.state === "open" && annotation.annotation_type === "near_duplicate"
          && annotation.related_elements.some((related) => related.element_key === targetKey));
        if (!matching) missingAnnotationKeys[sourceDetail.element.element_key] = annotationKey("merge-candidate");
      });
      await submitSignalSemanticContextMergeUiV1({
        request: requestJson,
        base,
        generationKey,
        targetElementKey: targetKey,
        sourceElementKeys: sources.map((source) => source.element_key),
        missingAnnotationKeys,
        reason: String(form.get("reason")) as SignalSemanticContextReviewReasonUi,
        rationale: String(form.get("rationale") ?? "").trim(),
        targetCorrection: {
          canonical_key: String(form.get("canonical_key") ?? "").trim(),
          display_text: String(form.get("display_text") ?? "").trim(),
          scope: String(form.get("scope") ?? "").trim() || null,
          relation_kind: target.relation_kind,
          relation_target_key: target.relation_target_key
        },
        idempotencyKey: idempotencyKey("merge")
      });
      setMergeOpen(false);
      await refreshAfterMutation();
    } catch (mutationError) {
      setError(mutationError instanceof Error ? mutationError.message : t("reviewWorkbench.errors.merge"));
    } finally { endMutation(); }
  }

  async function loadPublicationPreflight() {
    setPreflightLoading(true); setError(null); setErrorRecovery("none");
    try {
      setPreflight(await requestJson<PublicationPreflight>(
        `${base}/publish/preflight?generation_key=${encodeURIComponent(generationKey)}`));
    } catch (preflightError) {
      setError(preflightError instanceof Error ? preflightError.message : t("reviewWorkbench.errors.preflight"));
      setErrorRecovery("preflight");
    } finally { setPreflightLoading(false); }
  }

  const range = signalSemanticContextReviewRangeV1({
    total: page?.total ?? 0,
    visible: page?.elements.length ?? 0,
    pageIndex: cursorHistory.length,
    pageSize: page?.page_size ?? 20
  });
  const filterOptions = useMemo(() => ({
    kinds: Object.keys(page?.facets.element_kinds ?? {}).sort(),
    scopes: Object.keys(page?.facets.scopes ?? {}).sort()
  }), [page]);
  const selectedElements = [...selected.values()];
  const selectedKinds = new Set(selectedElements.map((element) => element.element_kind));
  const selectedPending = signalSemanticContextBoundedPendingSelectionV1({
    selectedKeys: [...selected.keys()], elements: page?.elements ?? []
  });
  const selectedLocaleEligible = selectedElements.length >= 1 && selectedElements.length <= 15
    && selectedElements.every((element) => element.disposition === "approved"
      && element.locale === null && element.locale_authority.state === "unresolved");
  const selectedPermittedLocales = page?.generation.locale_variants ?? [];
  const reviewStateCounts=page?page.facets.review_states:EMPTY_REVIEW_STATE_COUNTS;

  return (
    <div data-loading={loading || undefined}>
      <UiStack>
        <UiStack>
          <div>
            <strong>{t("reviewWorkbench.title")}</strong>
            <p>{t("reviewWorkbench.body")}</p>
          </div>
          <UiChipRow>
            <UiTag tone={"positive"}>
              {t("reviewWorkbench.readyCount", { count: reviewStateCounts.ready })}
            </UiTag>
            <UiTag tone={reviewStateCounts.exception > 0 ? "warning" : "positive"}>
              {t("reviewWorkbench.exceptionCount", { count: reviewStateCounts.exception })}
            </UiTag>
            <UiTag tone={"neutral"}>
              {t("reviewWorkbench.resolvedCount", { count: reviewStateCounts.resolved })}
            </UiTag>
            {draftWritable ? (
              <UiButton
                variant="primary"
                disabled={Boolean(busy)}
                onClick={(event) => openCreation(event.currentTarget)}
                type="button"
              >
                <Plus aria-hidden size={14} />
                {t("reviewWorkbench.creation.action")}
              </UiButton>
            ) : null}
          </UiChipRow>
        </UiStack>
        <div role="search">
          <UiStack>
            <UiLabeledInput
              label={t("filters.search")}
              onChange={(event) => setQuery(event)}
              placeholder={t("reviewWorkbench.searchPlaceholder")}
              type="search"
              value={query}
            />
            <UiDisclosure open={!automaticMode || undefined} title={t("automatic.filters")}>
              <UiStack>
                <UiSelectField
                  label={t("filters.status")}
                  onChange={(value) =>
                    setFilters((current) => ({ ...current, disposition: value as Filters["disposition"] }))
                  }
                  value={filters.disposition}
                  options={[
                    { value: "all", label: t("filters.allStatuses") },
                    ...["pending", "approved", "rejected", "merged", "archived"].map((state) => ({
                      value: state,
                      label: t(`states.${state}`),
                    })),
                  ]}
                />
                <UiSelectField
                  label={t("filters.type")}
                  onChange={(value) => setFilters((current) => ({ ...current, kind: value }))}
                  value={filters.kind}
                  options={[
                    { value: "all", label: t("filters.allTypes") },
                    ...filterOptions.kinds.map((kind) => ({ value: kind, label: kindLabel(kind, t) })),
                  ]}
                />
                <UiSelectField
                  label={t("reviewWorkbench.filters.scope")}
                  onChange={(value) => setFilters((current) => ({ ...current, scope: value }))}
                  value={filters.scope}
                  options={[
                    { value: "all", label: t("reviewWorkbench.filters.allScopes") },
                    ...filterOptions.scopes.map((scope) => ({ value: scope, label: scope })),
                  ]}
                />
                <UiSelectField
                  label={t("reviewWorkbench.filters.locale")}
                  onChange={(value) =>
                    setFilters((current) => ({ ...current, locale: value as Filters["locale"] }))
                  }
                  value={filters.locale}
                  options={[
                    { value: "all", label: t("reviewWorkbench.filters.allLocales") },
                    { value: "explicit", label: t("reviewWorkbench.filters.explicitLocale") },
                    { value: "global", label: t("reviewWorkbench.filters.globalLocale") },
                    { value: "unassigned", label: t("reviewWorkbench.filters.unassignedLocale") },
                    { value: "needs_review", label: t("reviewWorkbench.filters.localeAttention") },
                  ]}
                />
                <UiSelectField
                  label={t("reviewWorkbench.filters.evidence")}
                  onChange={(value) =>
                    setFilters((current) => ({ ...current, evidence: value as Filters["evidence"] }))
                  }
                  value={filters.evidence}
                  options={[
                    { value: "all", label: t("reviewWorkbench.filters.allEvidence") },
                    { value: "needs_review", label: t("reviewWorkbench.filters.evidenceAttention") },
                    { value: "one_source_only", label: t("reviewWorkbench.filters.oneSource") },
                    { value: "supports_only", label: t("reviewWorkbench.filters.supportsOnly") },
                    { value: "has_limits", label: t("reviewWorkbench.filters.hasLimits") },
                    { value: "has_contradictions", label: t("reviewWorkbench.filters.hasContradictions") },
                  ]}
                />
                <UiSelectField
                  label={t("reviewWorkbench.filters.duplicates")}
                  onChange={(value) =>
                    setFilters((current) => ({ ...current, duplicate: value as Filters["duplicate"] }))
                  }
                  value={filters.duplicate}
                  options={[
                    { value: "all", label: t("reviewWorkbench.filters.allDuplicates") },
                    { value: "exact", label: t("reviewWorkbench.filters.exactDuplicate") },
                    { value: "display", label: t("reviewWorkbench.filters.displayDuplicate") },
                  ]}
                />
              </UiStack>
            </UiDisclosure>
          </UiStack>
        </div>
        {error ? (
          <Feedback
            message={error}
            onRetry={
              errorRecovery === "page"
                ? () => void loadPage()
                : errorRecovery === "preflight"
                  ? () => void loadPublicationPreflight()
                  : undefined
            }
            retryLabel={t("actions.retry")}
          />
        ) : null}
        {loading ? <ReviewSkeleton label={t("reviewWorkbench.loading")} /> : null}
        {!loading && page ? (
          <>
            <UiStack>
              <span aria-live="polite">
                {t("reviewWorkbench.resultRange", { start: range.start, end: range.end, total: page.total })}
              </span>
              {!automaticMode &&
              reviewWritable &&
              page.elements.some((element) => element.disposition === "pending") ? (
                <UiButton
                  variant="secondary"
                  disabled={Boolean(busy)}
                  onClick={() => {
                    const next = new Map<string, ReviewElement>();
                    page.elements
                      .filter((element) => element.disposition === "pending")
                      .forEach((element) => next.set(element.element_key, element));
                    setSelected(next);
                  }}
                  type="button"
                >
                  {t("selection.allVisible")}
                </UiButton>
              ) : null}
            </UiStack>
            {!automaticMode && selected.size ? (
              <div aria-live="polite">
                <UiStack>
                  <strong>{t("selection.count", { count: selected.size })}</strong>
                  <span>{t("reviewWorkbench.bulk.explicitOnly")}</span>
                  <div>
                    <UiButton
                      variant="secondary"
                      disabled={Boolean(busy)}
                      onClick={() => setSelected(new Map())}
                      type="button"
                    >
                      {t("selection.clear")}
                    </UiButton>
                    <UiButton
                      variant="secondary"
                      disabled={selected.size < 2 || Boolean(busy)}
                      onClick={() => setMergeOpen(true)}
                      type="button"
                    >
                      <ArrowsMerge aria-hidden size={14} />
                      {t("reviewWorkbench.merge.action")}
                    </UiButton>
                    <UiButton
                      variant="secondary"
                      disabled={!selectedLocaleEligible || Boolean(busy)}
                      onClick={() => setLocaleAuthorityOpen(true)}
                      type="button"
                    >
                      <ShieldCheck aria-hidden size={14} />
                      {t("reviewWorkbench.localeAuthority.action")}
                    </UiButton>
                    <UiButton
                      variant="primary"
                      disabled={!selectedPending || Boolean(busy)}
                      onClick={() => setBulkApproveOpen(true)}
                      type="button"
                    >
                      <Check aria-hidden size={14} />
                      {t("selection.approve")}
                    </UiButton>
                  </div>
                </UiStack>
              </div>
            ) : null}
            {bulkApproveOpen ? (
              <BulkApprovalPanel
                busy={busy}
                elements={selectedElements}
                onCancel={() => setBulkApproveOpen(false)}
                onSubmit={(form) => void bulkApprove(form)}
                t={t}
              />
            ) : null}
            {localeAuthorityOpen ? (
              <LocaleAuthorityPanel
                busy={busy}
                elements={selectedElements}
                permittedLocales={selectedPermittedLocales}
                onCancel={() => setLocaleAuthorityOpen(false)}
                onSubmit={(form) =>
                  void decideLocaleAuthority(form, [...selected.keys()], selectedPermittedLocales)
                }
                t={t}
              />
            ) : null}
            {!automaticMode && mergeOpen ? (
              <MergePanel
                busy={busy}
                elements={selectedElements}
                onCancel={() => setMergeOpen(false)}
                onSubmit={(form) => void merge(form)}
                sameKind={selectedKinds.size === 1}
                t={t}
              />
            ) : null}
            <UiStack>
              {page.elements.map((element) => (
                <article key={element.element_key}>
                  {!automaticMode ? (
                    <Toggle
                      checked={selected.has(element.element_key)}
                      disabled={!reviewWritable || element.disposition === "merged" || Boolean(busy)}
                      onChange={(event) => {
                        const next = new Map(selected);
                        if (event) next.set(element.element_key, element);
                        else next.delete(element.element_key);
                        setSelected(next);
                      }}
                      label={t("selection.one", { name: element.display_text })}
                    />
                  ) : null}
                  <UiStack gap={2}>
                    <UiButton variant="secondary" onClick={(event) => void openDetail(element.element_key, event.currentTarget)}
                      type="button">{element.display_text}</UiButton>
                    <span>{element.canonical_key}</span>
                    <UiChipRow><span>{kindLabel(element.element_kind, t)}</span>
                      <span>{element.scope ?? t("values.workspaceScope")}</span>
                      <span>{applicabilityLabel(element, t)}</span>

                      <DispositionStatus element={element} t={t} />
                      <span>{t("values.evidenceCount", { count: element.evidence_summary.count })}</span>
                      {element.attention.needs_locale_review ? (
                        <AttentionChip>{t("reviewWorkbench.attention.locale")}</AttentionChip>
                      ) : null}
                      {element.attention.needs_evidence_review ? (
                        <AttentionChip>{t("reviewWorkbench.attention.evidence")}</AttentionChip>
                      ) : null}
                    </UiChipRow>
                  </UiStack>
                </article>
              ))}
              {!page.elements.length ? (
                <UiStack>
                  <strong>{t("filters.emptyTitle")}</strong>
                  <p>{t("reviewWorkbench.emptyBody")}</p>
                </UiStack>
              ) : null}
            </UiStack>
            <nav aria-label={t("reviewWorkbench.pagination.label")}><UiChipRow>
              <UiButton
                variant="secondary"
                disabled={!cursorHistory.length}
                onClick={() => {
                  setSelected(new Map());
                  setCursorHistory((history) => {
                    const previous = history.slice(0, -1);
                    setCursor(history.at(-1) ?? null);
                    return previous;
                  });
                }}
                type="button"
              >
                <ArrowLeft aria-hidden size={15} />
                {t("reviewWorkbench.pagination.previous")}
              </UiButton>
              <span>{t("reviewWorkbench.pagination.page", { page: cursorHistory.length + 1 })}</span>
              <UiButton
                variant="secondary"
                disabled={!page.next_cursor}
                onClick={() => {
                  setSelected(new Map());
                  setCursorHistory((history) => [...history, cursor]);
                  setCursor(page.next_cursor);
                }}
                type="button"
              >
                {t("reviewWorkbench.pagination.next")}
                <ArrowRight aria-hidden size={15} />
              </UiButton>
            </UiChipRow></nav>
          </>
        ) : null}
        {!automaticMode ? (
          <PublicationBoundary
            loading={preflightLoading}
            locale={locale}
            onLoad={() => void loadPublicationPreflight()}
            preflight={preflight}
            t={t}
          />
        ) : null}
        {creationOpen ? (
          <Overlay
            kind="sheet" returnFocusRef={creationOpenerRef}
            open
            title={t("reviewWorkbench.creation.title")}
            onOpenChange={(open) => {
              if (!open) (() => !busy && closeCreation())();
            }}
          >
            <UiStack>
              <p>{t("reviewWorkbench.creation.eyebrow")}</p>
              <CreateElementForm
                busy={busy}
                generationLocales={page?.generation.locale_variants ?? []}
                generationMarkets={page?.generation.markets ?? []}
                guidance={creationGuidance}
                guidanceLoading={creationGuidanceLoading}
                onCancel={closeCreation}
                onOpenExisting={(key) => {
                  const opener = creationOpenerRef.current;
                  closeCreation();
                  if (opener) void openDetail(key, opener);
                }}
                onPreview={(form) => void previewCreation(form)}
                onSubmit={(form) => void createElement(form)}
                t={t}
              />
            </UiStack>
          </Overlay>
        ) : null}
        {detailKey ? (
          <Overlay
            kind="sheet" returnFocusRef={reviewOpenerRef}
            open
            title={detail?.element.display_text ?? t("reviewWorkbench.loadingDetail")}
            onOpenChange={(open) => {
              if (!open) (() => !busy && closeDetail())();
            }}
          >
            <UiStack>
              <p>
                {detail
                  ? `${kindLabel(detail.element.element_kind, t)} · ${t(signalSemanticContextElementStateKeyV1(detail.element))}`
                  : t("reviewWorkbench.loadingDetail")}
              </p>
              <div
                onKeyDown={(event) => {
                  if (
                    handleSignalSemanticContextDecisionKeyV1({
                      key: event.key,
                      busy: Boolean(busy),
                      mode: detailMode,
                      cancel: () => {
                        setDetailMode("view");
                        setAnnotationResolutionDraft(null);
                      },
                    })
                  ) {
                    event.preventDefault();
                    event.stopPropagation();
                    return;
                  }
                  if (
                    (event.metaKey || event.ctrlKey) &&
                    event.key.toLowerCase() === "s" &&
                    activeFormRef.current
                  ) {
                    event.preventDefault();
                    activeFormRef.current.requestSubmit();
                  }
                }}
              >
                {error ? (
                  <div role="alert">
                    <UiStack>
                      <Warning aria-hidden size={16} />
                      <span>{error}</span>
                    </UiStack>
                  </div>
                ) : null}
                {detailError ? (
                  <Feedback
                    message={detailError}
                    onRetry={() => void retryDetail()}
                    retryLabel={t("actions.retry")}
                  />
                ) : detailLoading || !detail ? (
                  <ReviewSkeleton label={t("reviewWorkbench.loadingDetail")} />
                ) : (
                  <ElementReviewDetail
                    automaticMode={automaticMode}
                    activeFormRef={activeFormRef}
                    busy={busy}
                    detail={detail}
                    draftWritable={draftWritable}
                    locale={locale}
                    mode={detailMode}
                    annotationResolutionDraft={annotationResolutionDraft}
                    onAnnotate={(form) => void annotate(form)}
                    onApprove={(form) => void approve(form)}
                    onCorrect={(form) => void correct(form)}
                    onOrdinaryAction={(action) => void ordinaryAction(action)}
                    onMode={setDetailMode}
                    onReject={(form) => void reject(form)}
                    onBeginResolution={beginAnnotationResolution}
                    onCancelResolution={() => {
                      setDetailMode("view");
                      setAnnotationResolutionDraft(null);
                    }}
                    onLocaleAuthority={(form) =>
                      void decideLocaleAuthority(
                        form,
                        [detail.element.element_key],
                        detail.element.applicability.generation_locales,
                      )
                    }
                    onResolve={(form) => void resolveAnnotation(form)}
                    reviewWritable={reviewWritable}
                    t={t}
                  />
                )}
              </div>
            </UiStack>
          </Overlay>
        ) : null}
      </UiStack>
    </div>
  );
}

function ReviewSkeleton({ label }: { label: string }) {
  return <UiSkeleton label={label} />;
}

function Feedback({
  message,
  onRetry,
  retryLabel,
}: {
  message: string;
  onRetry?: () => void;
  retryLabel: string;
}) {
  return (
    <div role="alert">
      <UiStack>
        <Warning aria-hidden size={18} />
        <span>{message}</span>
        {onRetry ? (
          <UiButton variant="secondary" onClick={onRetry} type="button">
            {retryLabel}
          </UiButton>
        ) : null}
      </UiStack>
    </div>
  );
}

function AttentionChip({ children }: { children: React.ReactNode }) {
  return (
    <span>
      <Warning aria-hidden size={13} />
      {children}
    </span>
  );
}

function applicabilityLabel(element: ReviewElement, t: ReturnType<typeof useTranslations>) {
  if (element.applicability.effective_state === "workspace_inherited") {
    return t("values.inheritedWorkspaceCoverage", {
      markets: element.applicability.generation_markets.join(" + "),
      locales: element.applicability.generation_locales.join(" + "),
    });
  }
  if (element.applicability.effective_state === "explicit_global") {
    return t("reviewWorkbench.localeAuthority.dispositions.global");
  }
  return element.applicability.locale ?? element.locale ?? t("values.noLocale");
}

/** @internal Keeps lifecycle state authoritative over the semantic disposition in UI labels. */
export function signalSemanticContextElementStateKeyV1(
  element: Pick<ReviewElement, "disposition" | "lifecycle_state">,
) {
  return element.lifecycle_state === "archived" ? "states.archived" : `states.${element.disposition}`;
}

function DispositionStatus({
  element,
  t,
}: {
  element: ReviewElement;
  t: ReturnType<typeof useTranslations>;
}) {
  const disposition = element.disposition;
  if (element.lifecycle_state !== "archived" && element.automatic_policy?.outcome === "exception") {
    return <UiTag tone={"warning"}>{t("states.exception")}</UiTag>;
  }
  if (element.lifecycle_state !== "archived" && element.automatic_policy?.outcome === "ready") {
    return <UiTag tone={"positive"}>{t("states.ready")}</UiTag>;
  }
  return (
    <UiTag
      tone={
        element.lifecycle_state === "archived"
          ? "neutral"
          : disposition === "approved"
            ? "positive"
            : disposition === "rejected"
              ? "barrier"
              : disposition === "merged"
                ? "neutral"
                : "warning"
      }
    >
      {t(signalSemanticContextElementStateKeyV1(element))}
    </UiTag>
  );
}

/** @internal Exported for the browser-representative deliberate-decision interaction contract test. */
export function ElementReviewDetail({
  automaticMode = false,
  activeFormRef,
  annotationResolutionDraft,
  busy,
  detail,
  draftWritable = true,
  locale,
  mode,
  onAnnotate,
  onApprove,
  onBeginResolution,
  onCancelResolution,
  onCorrect,
  onOrdinaryAction = () => undefined,
  onLocaleAuthority,
  onMode,
  onReject,
  onResolve,
  reviewWritable,
  t,
}: {
  automaticMode?: boolean;
  activeFormRef: React.MutableRefObject<HTMLFormElement | null>;
  annotationResolutionDraft: AnnotationResolutionDraft | null;
  busy: string | null;
  detail: ReviewDetail;
  draftWritable?: boolean;
  locale: string;
  mode: DetailMode;
  onAnnotate: (form: FormData) => void;
  onApprove: (form: FormData) => void;
  onBeginResolution: (
    annotation: ReviewAnnotation,
    resolution: SignalSemanticContextAnnotationResolutionUi,
    intent: SignalSemanticContextAnnotationResolutionIntentUi,
  ) => void;
  onCancelResolution: () => void;
  onCorrect: (form: FormData) => void;
  onOrdinaryAction?: (action: "undo" | "archive" | "restore") => void;
  onLocaleAuthority: (form: FormData) => void;
  onMode: (mode: DetailMode) => void;
  onReject: (form: FormData) => void;
  onResolve: (form: FormData) => void;
  reviewWritable: boolean;
  t: ReturnType<typeof useTranslations>;
}) {
  const element = detail.element;
  if (mode === "approve")
    return (
      <MutationForm
        busy={busy}
        formRef={activeFormRef}
        onCancel={() => onMode("view")}
        onSubmit={onApprove}
        submitLabel={t("actions.approve")}
        t={t}
        title={t("reviewWorkbench.approve.title")}
      >
        <p>{t("reviewWorkbench.approve.body")}</p>
        <UiHiddenField name="confirmation" value="approve_selected_semantic_context_element" />
        <ReasonFields autoFocusRationale t={t} />
      </MutationForm>
    );
  if (mode === "correct")
    return (
      <MutationForm
        busy={busy}
        formRef={activeFormRef}
        onCancel={() => onMode("view")}
        onSubmit={onCorrect}
        submitLabel={t("actions.saveCorrection")}
        t={t}
        title={t("reviewWorkbench.correction.title")}
      >
        <p>{t("reviewWorkbench.ordinaryEditing.body")}</p>
        <CorrectionFields element={element} t={t} />
      </MutationForm>
    );
  if (mode === "reject")
    return (
      <MutationForm
        busy={busy}
        danger
        formRef={activeFormRef}
        onCancel={() => onMode("view")}
        onSubmit={onReject}
        submitLabel={t("actions.reject")}
        t={t}
        title={t("reviewWorkbench.reject.title")}
      >
        <p>{t("reviewWorkbench.reject.body")}</p>
        <ReasonFields autoFocusRationale t={t} />
      </MutationForm>
    );
  if (mode === "annotate")
    return (
      <MutationForm
        busy={busy}
        formRef={activeFormRef}
        onCancel={() => onMode("view")}
        onSubmit={onAnnotate}
        submitLabel={t("reviewWorkbench.annotations.save")}
        t={t}
        title={t("reviewWorkbench.annotations.title")}
      >
        <UiSelectField
          label={t("reviewWorkbench.annotations.type")}
          name="annotation_type"
          required
          options={[
            ...SIGNAL_SEMANTIC_CONTEXT_ANNOTATION_TYPES_UI.map((type) => ({
              value: type,
              label: t(`reviewWorkbench.annotations.types.${type}`),
            })),
          ]}
        />
        <UiLabeledInput
          label={t("reviewWorkbench.annotations.related")}
          hint={t("reviewWorkbench.annotations.relatedHelp")}
          name="related_element_key"
          pattern="[a-z0-9]+(?:[._:-][a-z0-9]+)*"
        />
        <ReasonFields autoFocusRationale t={t} />
      </MutationForm>
    );
  if (mode === "resolve_annotation" && annotationResolutionDraft) {
    const repair = annotationResolutionDraft.intent === "repair";
    return (
      <MutationForm
        busy={busy}
        danger={repair}
        formRef={activeFormRef}
        onCancel={onCancelResolution}
        onSubmit={onResolve}
        submitLabel={t(
          repair
            ? "reviewWorkbench.annotations.deliberate.repairSubmit"
            : "reviewWorkbench.annotations.deliberate.resolveSubmit",
        )}
        t={t}
        title={t(
          repair
            ? "reviewWorkbench.annotations.deliberate.repairTitle"
            : "reviewWorkbench.annotations.deliberate.resolveTitle",
        )}
      >
        <p>
          {t(
            repair
              ? "reviewWorkbench.annotations.deliberate.repairBody"
              : "reviewWorkbench.annotations.deliberate.resolveBody",
          )}
        </p>
        <UiProperties>
          <UiProperty label={t("reviewWorkbench.annotations.deliberate.resolution")}>
            {t(`reviewWorkbench.annotations.resolutions.${annotationResolutionDraft.resolution}`)}
          </UiProperty>
        </UiProperties>
        <ReasonFields autoFocusRationale t={t} />
        <Toggle
          name="confirmation"
          required
          value={
            repair
              ? "repair_semantic_context_annotation_resolution_basis"
              : "resolve_semantic_context_annotation_with_deliberate_basis"
          }
          label={
            <>
              {" "}
              <span>
                {t(
                  repair
                    ? "reviewWorkbench.annotations.deliberate.repairConfirmation"
                    : "reviewWorkbench.annotations.deliberate.resolveConfirmation",
                )}
              </span>
            </>
          }
        />
      </MutationForm>
    );
  }
  if (mode === "locale_authority")
    return (
      <MutationForm
        busy={busy}
        formRef={activeFormRef}
        onCancel={() => onMode("view")}
        onSubmit={onLocaleAuthority}
        submitLabel={t("reviewWorkbench.localeAuthority.confirm")}
        t={t}
        title={t("reviewWorkbench.localeAuthority.title")}
      >
        <LocaleAuthorityFields permittedLocales={element.applicability.generation_locales} t={t} />
      </MutationForm>
    );

  return (
    <UiStack>
      <UiStack>
        <DispositionStatus element={element} t={t} />
        <p>
          {t("review.proposedAt", {
            date: formatAdminDate(element.provenance.proposed_at, locale, {
              dateStyle: "medium",
              timeStyle: "short",
            }),
          })}
        </p>
        <span>
          {t("reviewWorkbench.lineage", {
            version: detail.lineage.element_version,
            origin: originLabel(detail.lineage.origin, t),
          })}
        </span>
      </UiStack>
      <UiProperties>
        <UiProperty label={t("fields.canonicalKey")}>{element.canonical_key}</UiProperty>
        <UiProperty label={t("fields.locale")}>{applicabilityLabel(element, t)}</UiProperty>
        <UiProperty label={t("fields.scope")}>{element.scope ?? t("values.workspaceScope")}</UiProperty>
        <UiProperty label={t("fields.relation")}>
          {element.relation_kind
            ? `${t(`relations.${element.relation_kind}`)}${element.relation_target_key ? ` → ${element.relation_target_key}` : ""}`
            : t("values.noRelation")}
        </UiProperty>
      </UiProperties>
      {detail.decision_basis.state !== "not_applicable" ? (
        <DecisionBasisHistory basis={detail.decision_basis} locale={locale} t={t} />
      ) : null}
      {element.locale_authority.basis || element.locale_authority.state === "workspace_inherited" ? (
        <section>
          <UiSection title={t("reviewWorkbench.localeAuthority.history")} />
          <UiStack gap={2}>
            <UiChipRow>
              <ShieldCheck aria-hidden size={14} />
              <span>{t(`reviewWorkbench.localeAuthority.dispositions.${element.locale_authority.state}`)}</span>
            </UiChipRow>
            {element.locale_authority.basis ? (
              <span>{element.locale_authority.basis.rationale}</span>
            ) : (
              <span>
                {t("reviewWorkbench.localeAuthority.inheritedBody", {
                  markets: element.applicability.generation_markets.join(" + "),
                  locales: element.applicability.generation_locales.join(" + "),
                })}
              </span>
            )}
          </UiStack>
        </section>
      ) : null}
      {element.automatic_policy?.outcome === "exception" && element.automatic_policy.reasons.length > 0 ? (
        <section>
          <UiSection title={t("reviewWorkbench.automaticReasons.title")} />
          {element.automatic_policy.reasons.map((reason) => (
            <UiChipRow key={reason}>
              <Warning aria-hidden size={14} />
              <span>{t(`reviewWorkbench.automaticReasons.${knownAutomaticReason(reason)}`)}</span>
            </UiChipRow>
          ))}
        </section>
      ) : null}
      <AnnotationsList
        busy={busy}
        items={detail.review_annotations}
        onBeginResolution={onBeginResolution}
        t={t}
        writable={draftWritable}
      />
      {detail.merge_lineage.length ? (
        <section>
          <UiSection title={t("reviewWorkbench.merge.lineage")} />
          {detail.merge_lineage.map((entry) => (
            <div key={`${entry.source_element_key}:${entry.target_element_key}`}>
              <ArrowsMerge aria-hidden size={14} />
              <span>
                {entry.source_element_key} → {entry.target_element_key}
              </span>
              <span>{entry.rationale}</span>
            </div>
          ))}
        </section>
      ) : null}
      <section>
        <div>
          <UiSection title={t("reviewWorkbench.evidence.title")} />
          <p>{t("reviewWorkbench.evidence.body")}</p>
        </div>
        {detail.evidence.map((source, index) => (
          <article key={`${source.source_type}-${source.section_label}-${index}`}>
            <header>
              <div>
                <span>{sourceKindLabel(source.source_type, t)}</span>
                <strong>{source.source_title}</strong>
                <span>{source.section_label}</span>
              </div>
              <UiTag
                tone={
                  source.current_state === "current"
                    ? "positive"
                    : source.current_state === "inactive"
                      ? "warning"
                      : "neutral"
                }
              >
                {t(`reviewWorkbench.evidence.states.${source.current_state}`)}
              </UiTag>
            </header>
            <UiStack>
              <span>
                {t("reviewWorkbench.evidence.relation", {
                  relation: t(`evidenceRelations.${source.relation}`),
                })}
              </span>
              <span>{t("reviewWorkbench.evidence.generationValidated")}</span>
            </UiStack>
            <UiStack>
              <strong>
                {t(
                  source.source_context.label === "operator_authored_input"
                    ? "reviewWorkbench.evidence.operatorContextLabel"
                    : "reviewWorkbench.evidence.contextLabel",
                )}
              </strong>
              <p>{source.source_context.preview ?? t("reviewWorkbench.evidence.contextUnavailable")}</p>
              <span>
                {t(
                  source.source_context.label === "operator_authored_input"
                    ? "reviewWorkbench.evidence.operatorNotCitation"
                    : "reviewWorkbench.evidence.notCitation",
                )}
              </span>
            </UiStack>
          </article>
        ))}
        {!detail.evidence.length ? <p>{t("review.noEvidence")}</p> : null}
      </section>
      {reviewWritable && element.disposition !== "merged" ? (
        <UiChipRow>
          {draftWritable && element.disposition === "pending" ? (
            <UiButton
              variant="secondary"
              disabled={Boolean(busy)}
              onClick={() => onMode("annotate")}
              type="button"
            >
              <NotePencil aria-hidden size={14} />
              {t("reviewWorkbench.annotations.action")}
            </UiButton>
          ) : null}
          {draftWritable &&
          element.disposition === "approved" &&
          element.locale === null &&
          element.locale_authority.state === "unresolved" ? (
            <UiButton
              variant="secondary"
              disabled={Boolean(busy)}
              onClick={() => onMode("locale_authority")}
              type="button"
            >
              <ShieldCheck aria-hidden size={14} />
              {t("reviewWorkbench.localeAuthority.action")}
            </UiButton>
          ) : null}
          {element.lifecycle_state === "active" &&
          (element.disposition === "approved" ||
            (automaticMode &&
              element.automatic_policy?.outcome === "exception" &&
              element.disposition === "pending")) ? (
            <>
              <UiButton
                variant="secondary"
                disabled={Boolean(busy)}
                onClick={() => onMode("correct")}
                type="button"
              >
                <PencilSimple aria-hidden size={14} />
                {t("actions.edit")}
              </UiButton>
              {element.undo_target_version !== null ? (
                <UiButton
                  variant="secondary"
                  disabled={Boolean(busy)}
                  onClick={() => onOrdinaryAction("undo")}
                  type="button"
                >
                  {t("actions.undo")}
                </UiButton>
              ) : null}
              <UiButton
                variant="secondary"
                disabled={Boolean(busy)}
                onClick={() => onOrdinaryAction("archive")}
                type="button"
              >
                {t("actions.archive")}
              </UiButton>
            </>
          ) : element.lifecycle_state === "archived" ? (
            <UiButton
              variant="secondary"
              disabled={Boolean(busy)}
              onClick={() => onOrdinaryAction("restore")}
              type="button"
            >
              {t("actions.restore")}
            </UiButton>
          ) : null}
          {!automaticMode && element.disposition === "pending" ? (
            <>
              <UiButton
                variant="danger"
                disabled={Boolean(busy)}
                onClick={() => onMode("reject")}
                type="button"
              >
                <X aria-hidden size={14} />
                {t("actions.reject")}
              </UiButton>
              <UiButton
                variant="primary"
                disabled={Boolean(busy)}
                onClick={() => onMode("approve")}
                type="button"
              >
                <Check aria-hidden size={14} />
                {t("actions.approve")}
              </UiButton>
            </>
          ) : null}
        </UiChipRow>
      ) : null}
    </UiStack>
  );
}

function DecisionBasisHistory({
  basis,
  locale,
  t,
}: {
  basis: ReviewDetail["decision_basis"];
  locale: string;
  t: ReturnType<typeof useTranslations>;
}) {
  return (
    <section>
      <UiSection title={t("reviewWorkbench.decisionBasis.title")} />
      {basis.state === "complete" ? (
        <div>
          <ShieldCheck aria-hidden size={14} />
          <span>
            {basis.reason
              ? t(`reviewWorkbench.reasons.${basis.reason}`)
              : t("reviewWorkbench.decisionBasis.unavailable")}
          </span>
          <span>{basis.rationale}</span>
          {basis.decided_at ? (
            <span>
              {t("reviewWorkbench.decisionBasis.decidedAt", {
                date: formatAdminDate(basis.decided_at, locale),
              })}
            </span>
          ) : null}
        </div>
      ) : (
        <div>
          <Warning aria-hidden size={14} />
          <span>{t("reviewWorkbench.decisionBasis.historicalMissing")}</span>
        </div>
      )}
    </section>
  );
}

/** @internal Browser-representative simple creation surface. */
export function CreateElementForm({
  busy,
  generationLocales,
  generationMarkets,
  guidance,
  guidanceLoading,
  onCancel,
  onOpenExisting,
  onPreview,
  onSubmit,
  t,
}: {
  busy: string | null;
  generationLocales: string[];
  generationMarkets: string[];
  guidance: CreationGuidance | null;
  guidanceLoading: boolean;
  onCancel: () => void;
  onOpenExisting: (key: string) => void;
  onPreview: (form: FormData) => void;
  onSubmit: (form: FormData) => void;
  t: ReturnType<typeof useTranslations>;
}) {
  const formRef = useRef<HTMLFormElement | null>(null);
  const timerRef = useRef<number | null>(null);
  function schedulePreview() {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      if (formRef.current) onPreview(new FormData(formRef.current));
    }, 250);
  }
  useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    },
    [],
  );
  const exact = guidance?.exact_collision ?? null;
  return (
    <form
      aria-busy={Boolean(busy) || guidanceLoading}
      onInput={schedulePreview}
      onKeyDown={(event) => {
        if (
          handleSignalSemanticContextCreationKeyV1({ key: event.key, busy: Boolean(busy), cancel: onCancel })
        )
          event.preventDefault();
      }}
      onSubmit={(event) => {
        event.preventDefault();
        if (!busy && !exact) onSubmit(new FormData(event.currentTarget));
      }}
      ref={formRef}
    >
      <UiStack>
        <p>{t("reviewWorkbench.creation.body")}</p>
        <UiSelectField
          label={t("filters.type")}
          autoFocus
          defaultValue=""
          name="element_kind"
          required
          options={[
            { value: "", disabled:true, label: t("reviewWorkbench.creation.chooseType") },
            ...[
              "identity_term",
              "alias",
              "product",
              "feature",
              "surface",
              "category",
              "need",
              "benefit",
              "friction",
              "usage_occasion",
              "competitor_term",
              "locale_variant",
              "exclusion",
              "homonym",
              "ambiguous_term",
              "abstention_rule",
              "positive_anchor",
              "negative_anchor",
              "boundary_anchor",
              "typed_relation",
            ].map((kind) => ({ value: kind, label: kindLabel(kind, t) })),
          ]}
        />
        <UiLabeledInput label={t("fields.displayText")} maxLength={500} name="display_text" required />
        <UiLabeledInput
          label={t("fields.canonicalKey")}
          maxLength={200}
          name="canonical_key"
          pattern="[a-z0-9]+(?:[._:-][a-z0-9]+)*"
          required
        />
        <UiLabeledInput label={t("fields.scope")} maxLength={200} name="scope" />
        <UiSelectField
          label={t("fields.relation")}
          defaultValue=""
          name="relation_kind"
          options={[
            { value: "", label: t("values.noRelation") },
            ...["is_a", "part_of", "surface_of", "competes_with", "associated_with"].map((kind) => ({
              value: kind,
              label: t(`relations.${kind}`),
            })),
          ]}
        />
        <UiLabeledInput
          label={t("fields.relationTarget")}
          name="relation_target_key"
          pattern="[a-z0-9]+(?:[._:-][a-z0-9]+)*"
        />
        <OrdinaryApplicabilityField
          generationLocales={generationLocales}
          generationMarkets={generationMarkets}
          mode="create"
          t={t}
        />
        {guidanceLoading ? (
          <div aria-live="polite" role="status">
            <CircleNotch aria-hidden size={14} />
            {t("reviewWorkbench.creation.checking")}
          </div>
        ) : null}
        {exact ? (
          <div role="status">
            <UiStack>
              <Warning aria-hidden size={16} />
              <div>
                <strong>{t("reviewWorkbench.creation.exactTitle")}</strong>
                <span>
                  {exact.display_text} · {kindLabel(exact.element_kind, t)} ·{" "}
                  {exact.applicability_state === "explicit_global"
                    ? t("reviewWorkbench.localeAuthority.dispositions.global")
                    : (exact.locale ??
                      t("values.inheritedWorkspaceCoverage", {
                        markets: generationMarkets.join(" + "),
                        locales: generationLocales.join(" + "),
                      }))}
                </span>
                <UiButton variant="secondary" onClick={() => onOpenExisting(exact.element_key)} type="button">
                  {t("reviewWorkbench.creation.openExisting")}
                </UiButton>
              </div>
            </UiStack>
          </div>
        ) : null}
        {guidance?.suggestions.length ? (
          <section>
            <UiSection title={t("reviewWorkbench.creation.suggestionsTitle")} />
            {guidance.suggestions.map((item) => (
              <div key={item.element_key}>
                <span>
                  {item.display_text} · {kindLabel(item.element_kind, t)} ·{" "}
                  {item.applicability_state === "explicit_global"
                    ? t("reviewWorkbench.localeAuthority.dispositions.global")
                    : (item.locale ??
                      t("values.inheritedWorkspaceCoverage", {
                        markets: generationMarkets.join(" + "),
                        locales: generationLocales.join(" + "),
                      }))}
                </span>
                <UiButton variant="secondary" onClick={() => onOpenExisting(item.element_key)} type="button">
                  {t("reviewWorkbench.creation.openExisting")}
                </UiButton>
              </div>
            ))}
          </section>
        ) : null}
        <UiChipRow>
          <UiButton variant="secondary" disabled={Boolean(busy)} onClick={onCancel} type="button">
            {t("actions.cancel")}
          </UiButton>
          <UiButton variant="primary" disabled={Boolean(busy) || Boolean(exact)} type="submit">
            {t("actions.saveCorrection")}
          </UiButton>
        </UiChipRow>
      </UiStack>
    </form>
  );
}

function MutationForm({
  busy,
  children,
  danger,
  formRef,
  onCancel,
  onSubmit,
  submitLabel,
  t,
  title,
}: {
  busy: string | null;
  children: React.ReactNode;
  danger?: boolean;
  formRef: React.MutableRefObject<HTMLFormElement | null>;
  onCancel: () => void;
  onSubmit: (form: FormData) => void;
  submitLabel: string;
  t: ReturnType<typeof useTranslations>;
  title: string;
}) {
  return (
    <form
      aria-busy={Boolean(busy)}
      onSubmit={(event) => {
        event.preventDefault();
        if (!busy) onSubmit(new FormData(event.currentTarget));
      }}
      ref={formRef}
    >
      <UiStack>
        <UiStack>
          <strong>{title}</strong>
          <span>{t("reviewWorkbench.shortcuts")}</span>
        </UiStack>
        {children}
        <UiChipRow>
          <UiButton variant="secondary" disabled={Boolean(busy)} onClick={onCancel} type="button">
            {t("actions.cancelEdit")}
          </UiButton>
          <UiButton variant="primary" disabled={Boolean(busy)} type="submit">
            {submitLabel}
          </UiButton>
        </UiChipRow>
      </UiStack>
    </form>
  );
}

function CorrectionFields({ element, t }: { element: ReviewElement; t: ReturnType<typeof useTranslations> }) {
  return (
    <>
      <UiLabeledInput
        label={t("fields.displayText")}
        autoFocus
        defaultValue={element.display_text}
        maxLength={500}
        name="display_text"
        required
      />
      <UiLabeledInput
        label={t("fields.canonicalKey")}
        defaultValue={element.canonical_key}
        maxLength={200}
        name="canonical_key"
        pattern="[a-z0-9]+(?:[._:-][a-z0-9]+)*"
        required
      />
      <UiLabeledInput
        label={t("fields.scope")}
        defaultValue={element.scope ?? ""}
        maxLength={200}
        name="scope"
      />
      <UiSelectField
        label={t("fields.relation")}
        defaultValue={element.relation_kind ?? ""}
        name="relation_kind"
        options={[
          { value: "", label: t("values.noRelation") },
          ...["is_a", "part_of", "surface_of", "competes_with", "associated_with"].map((kind) => ({
            value: kind,
            label: t(`relations.${kind}`),
          })),
        ]}
      />
      <UiLabeledInput
        label={t("fields.relationTarget")}
        defaultValue={element.relation_target_key ?? ""}
        name="relation_target_key"
        pattern="[a-z0-9]+(?:[._:-][a-z0-9]+)*"
      />
      <OrdinaryApplicabilityField
        currentLabel={applicabilityLabel(element, t)}
        generationLocales={element.applicability.generation_locales}
        generationMarkets={element.applicability.generation_markets}
        mode="edit"
        t={t}
      />
    </>
  );
}

function OrdinaryApplicabilityField({
  currentLabel,
  generationLocales,
  generationMarkets,
  mode,
  t,
}: {
  currentLabel?: string;
  generationLocales: string[];
  generationMarkets: string[];
  mode: "create" | "edit";
  t: ReturnType<typeof useTranslations>;
}) {
  const options = signalSemanticContextOrdinaryApplicabilityOptionsV1({
    mode,
    permittedLocales: generationLocales,
  });
  return (
    <UiSelectField
      label={t("reviewWorkbench.ordinaryEditing.coverage")}
      hint={t("reviewWorkbench.ordinaryEditing.coverageHelp", {
        markets: generationMarkets.join(" + "),
        locales: generationLocales.join(" + "),
      })}
      defaultValue={mode === "edit" ? "preserve" : "workspace_inherited"}
      name="applicability"
      options={[
        ...options.map((value) => ({
          value: value,
          label:
            value === "preserve"
              ? t("reviewWorkbench.ordinaryEditing.keepCurrent", { coverage: currentLabel ?? "" })
              : value === "workspace_inherited"
                ? t("reviewWorkbench.ordinaryEditing.inheritParent")
                : t("reviewWorkbench.ordinaryEditing.onlyLocale", { locale: value.slice("locale:".length) }),
        })),
      ]}
    />
  );
}

function ReasonFields({
  autoFocusRationale = false,
  t,
}: {
  autoFocusRationale?: boolean;
  t: ReturnType<typeof useTranslations>;
}) {
  return (
    <>
      <UiSelectField
        label={t("reviewWorkbench.reason")}
        defaultValue=""
        name="reason"
        required
        options={[
          { value: "", disabled:true, label: t("reviewWorkbench.reasonPlaceholder") },
          ...SIGNAL_SEMANTIC_CONTEXT_REVIEW_REASONS_UI.map((reason) => ({
            value: reason,
            label: t(`reviewWorkbench.reasons.${reason}`),
          })),
        ]}
      />
      <UiLabeledInput
        label={t("reviewWorkbench.rationale")}
        autoFocus={autoFocusRationale}
        maxLength={2000}
        minLength={1}
        name="rationale"
        onInput={(event) =>
          event.currentTarget.setCustomValidity(
            [...event.currentTarget.value.trim().normalize("NFC")].length > 1000 ? t("reviewWorkbench.rationaleLimit") : "",
          )
        }
        required
        rows={4}
      />
    </>
  );
}

function LocaleAuthorityFields({
  permittedLocales,
  t,
}: {
  permittedLocales: string[];
  t: ReturnType<typeof useTranslations>;
}) {
  return (
    <>
      <p>{t("reviewWorkbench.localeAuthority.body")}</p>
      <UiSelectField
        label={t("reviewWorkbench.localeAuthority.disposition")}
        autoFocus
        defaultValue=""
        name="disposition"
        required
        options={[
          { value: "", disabled:true, label: t("reviewWorkbench.localeAuthority.chooseDisposition") },
          { value: "global", label: t("reviewWorkbench.localeAuthority.dispositions.global") },
          {
            value: "locale_specific",
            label: t("reviewWorkbench.localeAuthority.dispositions.locale_specific"),
          },
        ]}
      />
      <UiSelectField
        label={t("reviewWorkbench.localeAuthority.locale")}
        hint={t("reviewWorkbench.localeAuthority.localeHelp")}
        defaultValue=""
        name="locale"
        options={[
          { value: "", label: t("reviewWorkbench.localeAuthority.noLocale") },
          ...permittedLocales.map((value) => ({ value: value, label: value })),
        ]}
      />
      <ReasonFields t={t} />
      <Toggle
        name="confirmation"
        required
        value="apply_semantic_context_locale_authority_decision"
        label={
          <>
            {" "}
            <span>{t("reviewWorkbench.localeAuthority.confirmation")}</span>
          </>
        }
      />
    </>
  );
}

/** @internal Exported for the governed batch interaction contract test. */
export function LocaleAuthorityPanel({
  busy,
  elements,
  permittedLocales,
  onCancel,
  onSubmit,
  t,
}: {
  busy: string | null;
  elements: ReviewElement[];
  permittedLocales: string[];
  onCancel: () => void;
  onSubmit: (form: FormData) => void;
  t: ReturnType<typeof useTranslations>;
}) {
  return (
    <form
      aria-busy={Boolean(busy)}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          if (!busy) onCancel();
        }
      }}
      onSubmit={(event) => {
        event.preventDefault();
        if (!busy) onSubmit(new FormData(event.currentTarget));
      }}
    >
      <UiStack>
        <div>
          <strong>{t("reviewWorkbench.localeAuthority.batchTitle")}</strong>
          <p>{t("reviewWorkbench.localeAuthority.batchBody", { count: elements.length })}</p>
        </div>
        <ul>
          {elements.map((element) => (
            <li key={element.element_key}>
              <UiChipRow>
                <strong>{element.display_text}</strong>
                <span>{kindLabel(element.element_kind, t)}</span>
              </UiChipRow>
            </li>
          ))}
        </ul>
        <LocaleAuthorityFields permittedLocales={permittedLocales} t={t} />
        <UiChipRow>
          <UiButton variant="secondary" disabled={Boolean(busy)} onClick={onCancel} type="button">
            {t("actions.cancel")}
          </UiButton>
          <UiButton variant="primary" disabled={Boolean(busy)} type="submit">
            <ShieldCheck aria-hidden size={14} />
            {t("reviewWorkbench.localeAuthority.confirm")}
          </UiButton>
        </UiChipRow>
      </UiStack>
    </form>
  );
}

function BulkApprovalPanel({
  busy,
  elements,
  onCancel,
  onSubmit,
  t,
}: {
  busy: string | null;
  elements: ReviewElement[];
  onCancel: () => void;
  onSubmit: (form: FormData) => void;
  t: ReturnType<typeof useTranslations>;
}) {
  return (
    <form
      aria-busy={Boolean(busy)}
      onSubmit={(event) => {
        event.preventDefault();
        if (!busy) onSubmit(new FormData(event.currentTarget));
      }}
    >
      <UiStack>
        <div>
          <strong>{t("reviewWorkbench.bulk.title")}</strong>
          <p>{t("reviewWorkbench.bulk.body", { count: elements.length })}</p>
        </div>
        <ul>
          {elements.map((element) => (
            <li key={element.element_key}>
              <UiChipRow>
                <strong>{element.display_text}</strong>
                <span>{kindLabel(element.element_kind, t)}</span>
              </UiChipRow>
            </li>
          ))}
        </ul>
        <ReasonFields t={t} />
        <Toggle
          name="confirmation"
          required
          value="apply_shared_decision_basis_to_all_selected_elements"
          label={
            <>
              {" "}
              <span>{t("reviewWorkbench.bulk.confirmation", { count: elements.length })}</span>
            </>
          }
        />
        <UiChipRow>
          <UiButton variant="secondary" disabled={Boolean(busy)} onClick={onCancel} type="button">
            {t("actions.cancel")}
          </UiButton>
          <UiButton variant="primary" disabled={Boolean(busy)} type="submit">
            <Check aria-hidden size={14} />
            {t("reviewWorkbench.bulk.confirm")}
          </UiButton>
        </UiChipRow>
      </UiStack>
    </form>
  );
}

/** @internal Exported for the deliberate annotation-resolution interaction contract test. */
export function AnnotationsList({
  busy,
  items,
  onBeginResolution,
  t,
  writable = true,
}: {
  busy: string | null;
  items: ReviewAnnotation[];
  onBeginResolution: (
    annotation: ReviewAnnotation,
    resolution: SignalSemanticContextAnnotationResolutionUi,
    intent: SignalSemanticContextAnnotationResolutionIntentUi,
  ) => void;
  t: ReturnType<typeof useTranslations>;
  writable?: boolean;
}) {
  if (!items.length) return null;
  return (
    <section>
      <UiSection title={t("reviewWorkbench.annotations.history")} />
      {items.map((annotation) => (
        <article key={annotation.annotation_key}>
          <div>
            <strong>{t(`reviewWorkbench.annotations.types.${annotation.annotation_type}`)}</strong>
            <UiTag tone={annotation.state === "resolved" ? "positive" : "warning"}>
              {t(`reviewWorkbench.annotations.states.${annotation.state}`)}
            </UiTag>
          </div>
          <p>{annotation.rationale}</p>
          {annotation.related_elements.length ? (
            <span>{annotation.related_elements.map((element) => element.display_text).join(", ")}</span>
          ) : null}
          {annotation.state === "open" ? (
            writable ? (
              <div>
                {signalSemanticContextAnnotationResolutionsV1(annotation.annotation_type).map(
                  (resolution) => (
                    <UiButton
                      variant="secondary"
                      disabled={Boolean(busy)}
                      key={resolution}
                      onClick={() => onBeginResolution(annotation, resolution, "resolve")}
                      type="button"
                    >
                      {t(`reviewWorkbench.annotations.resolutions.${resolution}`)}
                    </UiButton>
                  ),
                )}
              </div>
            ) : null
          ) : (
            <>
              <span>{t(`reviewWorkbench.annotations.resolutions.${annotation.resolution}`)}</span>
              {writable &&
              annotation.resolution_basis.state === "missing_historical" &&
              annotation.resolution ? (
                <UiStack>
                  <Warning aria-hidden size={14} />
                  <span>{t("reviewWorkbench.annotations.deliberate.basisMissing")}</span>
                  <UiButton
                    variant="secondary"
                    disabled={Boolean(busy)}
                    onClick={() => onBeginResolution(annotation, annotation.resolution!, "repair")}
                    type="button"
                  >
                    {t("reviewWorkbench.annotations.deliberate.repairAction")}
                  </UiButton>
                </UiStack>
              ) : annotation.resolution_basis.state === "complete" ? (
                <span>{t("reviewWorkbench.annotations.deliberate.basisComplete")}</span>
              ) : null}
            </>
          )}
        </article>
      ))}
    </section>
  );
}

function MergePanel({
  busy,
  elements,
  onCancel,
  onSubmit,
  sameKind,
  t,
}: {
  busy: string | null;
  elements: ReviewElement[];
  onCancel: () => void;
  onSubmit: (form: FormData) => void;
  sameKind: boolean;
  t: ReturnType<typeof useTranslations>;
}) {
  const [targetKey, setTargetKey] = useState(elements[0]?.element_key ?? "");
  const target = elements.find((element) => element.element_key === targetKey) ?? elements[0];
  return (
    <form
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          if (!busy) onCancel();
        }
        if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
          event.preventDefault();
          if (!busy) event.currentTarget.requestSubmit();
        }
      }}
      onSubmit={(event) => {
        event.preventDefault();
        if (!busy) onSubmit(new FormData(event.currentTarget));
      }}
    >
      <UiStack>
        <UiStack>
          <div>
            <strong>{t("reviewWorkbench.merge.title")}</strong>
            <p>{t("reviewWorkbench.merge.body", { count: elements.length })}</p>
          </div>
          <UiButton
            variant="secondary"
            aria-label={t("actions.close")}
            disabled={Boolean(busy)}
            onClick={onCancel}
            type="button"
          >
            <X aria-hidden size={14} />
          </UiButton>
        </UiStack>
        {!sameKind ? (
          <UiStack>
            <Warning aria-hidden size={16} />
            <span>{t("reviewWorkbench.merge.crossKind")}</span>
          </UiStack>
        ) : null}
        <UiStack>
          <UiSelectField
            label={t("reviewWorkbench.merge.target")}
            autoFocus
            name="target_element_key"
            onChange={(event) => setTargetKey(event)}
            value={targetKey}
            options={[
              ...elements.map((element) => ({ value: element.element_key, label: element.display_text })),
            ]}
          />
          <UiStack>
            <strong>{t("reviewWorkbench.merge.preview")}</strong>
            <p>{t("reviewWorkbench.merge.targetConsequence", { name: target?.display_text ?? "—" })}</p>
            <p>{t("reviewWorkbench.merge.sourceConsequence", { count: Math.max(0, elements.length - 1) })}</p>
          </UiStack>
        </UiStack>
        {target ? (
          <UiStack key={target.element_key}>
            <UiLabeledInput
              label={t("fields.displayText")}
              defaultValue={target.display_text}
              maxLength={500}
              name="display_text"
              required
            />
            <UiLabeledInput
              label={t("fields.canonicalKey")}
              defaultValue={target.canonical_key}
              name="canonical_key"
              pattern="[a-z0-9]+(?:[._:-][a-z0-9]+)*"
              required
            />
            <UiLabeledInput
              label={t("fields.scope")}
              defaultValue={target.scope ?? ""}
              maxLength={200}
              name="scope"
            />
          </UiStack>
        ) : null}
        <ReasonFields t={t} />
        <UiChipRow>
          <UiButton variant="secondary" disabled={Boolean(busy)} onClick={onCancel} type="button">
            {t("actions.cancel")}
          </UiButton>
          <UiButton variant="primary" disabled={!sameKind || Boolean(busy)} type="submit">
            <ArrowsMerge aria-hidden size={14} />
            {t("reviewWorkbench.merge.confirm")}
          </UiButton>
        </UiChipRow>
      </UiStack>
    </form>
  );
}

function PublicationBoundary({
  loading,
  locale,
  onLoad,
  preflight,
  t,
}: {
  loading: boolean;
  locale: string;
  onLoad: () => void;
  preflight: PublicationPreflight | null;
  t: ReturnType<typeof useTranslations>;
}) {
  const counts = preflight
    ? ([
        ["pending", preflight.counts.pending ?? 0],
        ["approved", preflight.counts.approved ?? 0],
        ["rejected", preflight.counts.rejected ?? 0],
        ["merged", preflight.counts.merged ?? 0],
        ["open_annotations", preflight.counts.open_annotations ?? 0],
        ["canonical_collisions", preflight.counts.canonical_collisions ?? 0],
        ["locale_market_required_unresolved", preflight.counts.locale_market_required_unresolved ?? 0],
        ["blockers", preflight.blockers.length],
      ] as const)
    : [];
  return (
    <section>
      <UiStack>
        <div>
          <strong>{t("reviewWorkbench.publication.title")}</strong>
          <p>{t("reviewWorkbench.publication.body")}</p>
        </div>
        <UiButton variant="secondary" disabled={loading} onClick={onLoad} type="button">
          {loading ? <CircleNotch aria-hidden size={14} /> : <ShieldCheck aria-hidden size={14} />}
          {t("reviewWorkbench.publication.preflight")}
        </UiButton>
      </UiStack>
      {preflight ? (
        <>
          <UiStack>
            {counts.map(([key, value]) => (
              <div key={key}>
                <span>{t(`reviewWorkbench.publication.counts.${key}`)}</span>
                <strong>{formatAdminNumber(value, locale)}</strong>
              </div>
            ))}
          </UiStack>
          <UiStack>
            {Object.entries(preflight.digest_refs).map(([key, value]) => (
              <span key={key}>
                {key}: <code>{value}</code>
              </span>
            ))}
          </UiStack>
          {preflight.blockers.length ? (
            <UiStack>
              <Warning aria-hidden size={16} />
              <span>
                {preflight.blockers
                  .map((blocker) =>
                    t(`reviewWorkbench.publication.blockers.${knownPublicationBlocker(blocker)}`),
                  )
                  .join(" · ")}
              </span>
            </UiStack>
          ) : (
            <UiStack>
              <Eye aria-hidden size={16} />
              <span>{t("reviewWorkbench.publication.confirmationBoundary")}</span>
            </UiStack>
          )}
        </>
      ) : null}
    </section>
  );
}

function knownPublicationBlocker(blocker: string) {
  const known = new Set([
    "generation_not_effective_draft",
    "proposal_run_nonterminal",
    "executable_outbox",
    "reserved_budget",
    "pending_elements",
    "unresolved_correction",
    "zero_approved_elements",
    "decision_basis_missing",
    "annotation_resolution_basis_missing",
    "locale_market_required_unresolved",
    "open_uncertainty",
    "open_near_duplicate",
    "locale_unresolved",
    "competitive_unit_unresolved",
    "open_annotation",
    "canonical_collision",
    "invalid_current_evidence",
    "invalid_relation_target",
    "authority_drift",
    "provider_lineage_not_current",
  ]);
  return known.has(blocker) ? blocker : "unknown";
}

function knownAutomaticReason(reason: string) {
  const known = new Set([
    "evidence_missing",
    "evidence_invalid",
    "evidence_limited",
    "evidence_contradictory",
    "semantic_collision",
    "relation_target_unresolved",
    "locale_required",
    "locale_not_in_parent_envelope",
    "locale_specific_requires_operator_review",
  ]);
  return known.has(reason) ? reason : "unknown";
}

function kindLabel(kind: string, t: ReturnType<typeof useTranslations>) {
  const known = new Set([
    "identity_term",
    "alias",
    "product",
    "feature",
    "surface",
    "category",
    "need",
    "benefit",
    "friction",
    "usage_occasion",
    "competitor_term",
    "locale_variant",
    "exclusion",
    "homonym",
    "ambiguous_term",
    "abstention_rule",
    "positive_anchor",
    "negative_anchor",
    "boundary_anchor",
    "typed_relation",
  ]);
  return known.has(kind) ? t(`kinds.${kind}`) : t("kinds.other");
}

function sourceKindLabel(kind: string, t: ReturnType<typeof useTranslations>) {
  const known = new Set([
    "brand_os_profile",
    "brand_os_product",
    "brand_os_competitor",
    "brand_os_seed_term",
    "knowledge_source",
    "knowledge_chunk",
    "knowledge_assertion",
    "semantic_context_operator_input",
  ]);
  return known.has(kind) ? t(`sources.${kind}`) : t("sources.authority");
}

function originLabel(origin: string, t: ReturnType<typeof useTranslations>) {
  const known = new Set([
    "provider_proposal",
    "automatic_policy",
    "operator_correction",
    "operator_decision",
    "operator_merge",
    "operator_created",
  ]);
  return known.has(origin) ? t(`origins.${origin}`) : t("origins.other");
}

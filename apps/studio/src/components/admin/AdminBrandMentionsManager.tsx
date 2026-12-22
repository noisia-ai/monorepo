"use client";

import {
  UiSheet,
  UiChipRow,
  UiDisclosure,
  UiRefresh,
  UiButton,
  UiCardHeader,
  UiTag,
  UiStack,
  UiNotice,
  UiField,
  UiTextArea,
  UiSection,
  UiEmpty,
  UiFilterBar,
} from "../ui";
import { MatrixTable, UiPendingTable } from "../ui/UiTable";
import { Overlay } from "../ui/primitives/surfaces";
import { TextControl, Toggle } from "../ui/primitives/inputs";
import { ChoiceFilter, AdaptiveFilter } from "../ui/UiFilterBar";
import { formatPeriod, UiPeriodEditor } from "../ui/UiPeriod";
import type { SignalDimensionV1, SignalDimensionValuesV1 } from "@noisia/query-engine";
import { useLocale, useTranslations } from "next-intl";
import { usePathname, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
  AdminMentionOperatorPrimaryPanel,
  AdminMentionOperatorTechnicalPanel,
  type AdminMentionOperatorSummaryV1,
  type SignalAdminMentionOperatorV1,
} from "@/components/admin/AdminMentionOperatorPanel";
import { primaryAttribution, type MentionColumnState } from "@/components/mentions/MentionResourcePrimitives";
import { MentionExcerpt, MentionEvidence } from "../signal-v2/SignalV2Mentions";
import {
  type SignalFilterDefinition,
  type SignalFilterFacetValue,
} from "@/components/signal-v2/SignalFilterControls";

import type { SignalMentionRecordV1, SignalMentionsPayloadV1 } from "@/lib/data-os/signal-workspace-serving";
import { formatStudioDate } from "../../lib/studio-date";
import { browserWorkspaceTimezone } from "../../lib/timezone-catalog";
import { fetchSharedSignalJson } from "@/lib/data-os/signal-client-fetch";

type AdminMentionListRecord = SignalMentionRecordV1 & {
  operator_summary: AdminMentionOperatorSummaryV1;
};

type AdminMentionOperatorFacet = {
  dimension: string;
  key: string;
  label: string;
  count: number;
};

type AdminMentionOperatorFacetsV1 = {
  contract_version: "signal-admin-mention-facets-v1";
  scope: "all_workspace_canonical_roots";
  facets: Record<string, AdminMentionOperatorFacet[]>;
};

type MentionListResponse = Omit<SignalMentionsPayloadV1, "records"> & {
  comparison: unknown;
  filter: unknown;
  operator_facets: AdminMentionOperatorFacetsV1;
  operator_filters: Record<string, string | number | null>;
  records: AdminMentionListRecord[];
};

type FocusedMentionResponse = {
  comparison: unknown;
  filter: unknown;
  operator: SignalAdminMentionOperatorV1;
  record: SignalMentionRecordV1;
};

type MentionSortKey =
  | "publishedDesc"
  | "publishedAsc"
  | "platformAsc"
  | "platformDesc"
  | "roleAsc"
  | "roleDesc"
  | "engagementDesc"
  | "engagementAsc";

type MentionFilters = {
  dimensions: SignalDimensionValuesV1;
  end: string;
  operatorFilters: Record<string, string[]>;
  query: string;
  sortKey: MentionSortKey;
  start: string;
};

type GovernanceAction = "include" | "exclude" | "revert" | "send_to_review";

type GovernanceIntent = {
  action: GovernanceAction;
  mentionIds: string[];
  openReviewAfter?: boolean;
};

type AdminBrandMentionsManagerProps = {
  coverageFrom: string | null;
  coverageThrough: string | null;
  reviewHref?: string;
  workspaceId: string;
};

const SORT_KEYS: MentionSortKey[] = [
  "publishedDesc",
  "publishedAsc",
  "platformAsc",
  "platformDesc",
  "roleAsc",
  "roleDesc",
  "engagementDesc",
  "engagementAsc",
];

const ADMIN_SIGNAL_FILTER_DEFINITIONS: SignalFilterDefinition[] = [
  { dimension: "platform", translationKey: "platform" },
  { dimension: "corpus_scope", translationKey: "corpusScope" },
  { dimension: "sentiment_polarity", translationKey: "sentiment" },
  { dimension: "content_format", translationKey: "contentFormat" },
  { dimension: "conversation_role", translationKey: "conversationRole" },
  { dimension: "tb_polarity", translationKey: "tbPolarity" },
  { dimension: "tb_layer", translationKey: "tbLayer" },
];

const ADMIN_OPERATOR_FILTER_DEFINITIONS: SignalFilterDefinition[] = [
  { dimension: "inclusion_status", filterKind: "custom", multiple: false },
  { dimension: "resolution_state", filterKind: "custom", multiple: false },
  { dimension: "review_status", filterKind: "custom", multiple: false },
  { dimension: "eligibility_status", filterKind: "custom", multiple: false },
  { dimension: "minimum_quality_score", filterKind: "custom", multiple: false },
  { dimension: "quality_flag", filterKind: "custom", multiple: false },
  { dimension: "latest_governance_action", filterKind: "custom", multiple: false },
  { dimension: "provenance_source_id", filterKind: "custom", multiple: false },
];

const ADMIN_FILTER_DEFINITIONS: SignalFilterDefinition[] = [
  ...ADMIN_SIGNAL_FILTER_DEFINITIONS,
  ...ADMIN_OPERATOR_FILTER_DEFINITIONS,
];

const ADMIN_FILTER_FACETS: Partial<Record<SignalDimensionV1, SignalFilterFacetValue[]>> = {
  platform: facetValues(["facebook", "instagram", "reddit", "tiktok", "x", "youtube", "news", "web"]),
  corpus_scope: facetValues(["brand", "competitor", "category", "unknown"]),
  sentiment_polarity: facetValues(["positive", "neutral", "negative"]),
  content_format: facetValues(["root_post", "comment", "post", "image", "video", "article"]),
  conversation_role: facetValues(["root_post", "comment"]),
  tb_polarity: facetValues(["trigger", "barrier", "mixed", "irrelevant"]),
  tb_layer: facetValues(["personal", "psicologico", "social", "cultural"]),
};

const ADMIN_QUALITY_FILTER_FACETS: SignalFilterFacetValue[] = [
  { key: "5", count: null },
  { key: "7", count: null },
  { key: "9", count: null },
];

const ADMIN_FILTER_VALUE_KEYS: Partial<Record<SignalDimensionV1, Record<string, string>>> = {
  corpus_scope: {
    brand: "brand",
    competitor: "competitor",
    category: "category",
    unknown: "unknown",
  },
  sentiment_polarity: { positive: "positive", neutral: "neutral", negative: "negative" },
  content_format: {
    root_post: "rootPost",
    comment: "comment",
    post: "post",
    image: "image",
    video: "video",
    article: "article",
  },
  conversation_role: { root_post: "rootPost", comment: "comment" },
  tb_polarity: { trigger: "trigger", barrier: "barrier", mixed: "mixed", irrelevant: "irrelevant" },
  tb_layer: {
    personal: "personal",
    psicologico: "psychological",
    social: "social",
    cultural: "cultural",
  },
};

const OPERATOR_FILTER_VALUE_KEYS: Record<string, Record<string, string>> = {
  inclusion_status: { pending: "pending", included: "included", excluded: "excluded" },
  resolution_state: {
    unresolved: "unresolved",
    pending: "pending",
    approved_by_model: "approvedByModel",
    approved_by_human: "approvedByHuman",
    approved_by_policy: "approvedByPolicy",
    rejected: "rejected",
    superseded: "superseded",
  },
  review_status: {
    unresolved: "unresolved",
    pending: "pending",
    approved: "approved",
    rejected: "rejected",
  },
  eligibility_status: {
    unresolved: "unresolved",
    not_eligible: "notEligible",
    candidate: "candidate",
    eligible: "eligible",
  },
  latest_governance_action: {
    include: "include",
    exclude: "exclude",
    revert: "revert",
    send_to_review: "sendToReview",
  },
};

const DEFAULT_COLUMNS: MentionColumnState[] = [
  { key: "mention", visible: true, locked: true },
  { key: "inclusion", visible: true },
  { key: "operator", visible: true },
  { key: "scope", visible: true },
  { key: "platform", visible: true },
  { key: "role", visible: true },
  { key: "published", visible: true },
  { key: "sentiment", visible: true },
  { key: "engagement", visible: true },
  { key: "topics", visible: true },
  { key: "context", visible: true },
  { key: "multiEntity", visible: false },
];

export function AdminBrandMentionsManager({
  coverageFrom,
  coverageThrough,
  reviewHref,
  workspaceId,
}: AdminBrandMentionsManagerProps) {
  const t = useTranslations("AdminWorkspace.data");
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const timezone = useMemo(() => browserWorkspaceTimezone(), []);
  const defaults = useMemo<MentionFilters>(
    () => ({
      dimensions: {},
      end: dateOnly(coverageThrough) ?? dateOnly(new Date().toISOString()) ?? "2100-01-01",
      operatorFilters: {},
      query: "",
      sortKey: "publishedDesc",
      start: dateOnly(coverageFrom) ?? "2000-01-01",
    }),
    [coverageFrom, coverageThrough],
  );

  const [filters, setFilters] = useState<MentionFilters>(() => filtersFromParams(searchParams, defaults));
  const [filterDraft, setFilterDraft] = useState(filters);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [search, setSearch] = useState(filters.query);
  const [columns, setColumns] = useState<MentionColumnState[]>(DEFAULT_COLUMNS);
  const [limit, setLimit] = useState(() => pageSizeFromParam(searchParams.get("limit")));
  const [offset, setOffset] = useState(() => offsetFromParam(searchParams.get("offset")));
  const [records, setRecords] = useState<AdminMentionListRecord[]>([]);
  const [operatorFacets, setOperatorFacets] = useState<AdminMentionOperatorFacetsV1 | null>(null);
  const [totalCount, setTotalCount] = useState(0);
  const pageKeys = useRef(new Map<string, string>());
  const [nextOffset, setNextOffset] = useState<number | null>(null);
  const [selectedRecords, setSelectedRecords] = useState<Map<string, AdminMentionListRecord>>(new Map());
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeRecord, setActiveRecord] = useState<SignalMentionRecordV1 | null>(null);
  const [activeOperator, setActiveOperator] = useState<SignalAdminMentionOperatorV1 | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [governanceIntent, setGovernanceIntent] = useState<GovernanceIntent | null>(null);
  const [governanceReason, setGovernanceReason] = useState("");
  const [governanceBusy, setGovernanceBusy] = useState(false);
  const [governanceNotice, setGovernanceNotice] = useState<{
    tone: "error" | "success";
    message: string;
  } | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const listRequestRef = useRef<AbortController | null>(null);
  const focusRequestRef = useRef<AbortController | null>(null);
  const searchTimeoutRef = useRef<number | null>(null);
  const requestSequence = useRef(0);
  const initialRequestedMention = useRef(searchParams.get("mention"));

  const visibleColumns = columns.filter((column) => column.visible).map((column) => column.key);
  const selectedIds = [...selectedRecords.keys()];
  const activeFilterCount = countAdvancedFilters(filters);
  const pageStart = totalCount === 0 ? 0 : offset + 1;
  const pageEnd = totalCount === 0 ? 0 : Math.min(offset + records.length, totalCount);
  const adminFilterFacets = useMemo(() => mergeAdminFilterFacets(operatorFacets), [operatorFacets]);
  const adminFilterLabels = useMemo(() => buildAdminFilterLabels(t), [t]);
  const operatorFacetLabels = useMemo(() => buildOperatorFacetLabels(operatorFacets), [operatorFacets]);

  const buildParams = useCallback(
    (activeFilters = filters, activeOffset = offset, activeLimit = limit) => {
      const sort = sortParams(activeFilters.sortKey);
      const params = new URLSearchParams({
        start: activeFilters.start,
        end: activeFilters.end,
        timezone,
        granularity: "day",
        compare: "none",
        limit: String(activeLimit),
        offset: String(activeOffset),
        sort: sort.field,
        direction: sort.direction,
      });
      if (activeFilters.query.trim()) params.set("q", activeFilters.query.trim());
      for (const [dimension, values] of Object.entries(activeFilters.dimensions)) {
        if (values?.length) params.set(`dimension.${dimension}`, values.join(","));
      }
      for (const [key, values] of Object.entries(activeFilters.operatorFilters)) {
        if (values?.[0]) params.set(key, values[0]);
      }
      return params;
    },
    [filters, limit, offset, timezone],
  );

  useEffect(() => {
    const next = new URLSearchParams(window.location.search);
    next.set("start", filters.start);
    next.set("end", filters.end);
    next.set("sort", filters.sortKey);
    next.set("limit", String(limit));
    next.set("offset", String(offset));
    setOrDelete(next, "q", filters.query.trim());
    next.delete("platform");
    next.delete("role");
    for (const key of [...next.keys()]) {
      if (key.startsWith("dimension.")) next.delete(key);
    }
    for (const definition of ADMIN_OPERATOR_FILTER_DEFINITIONS) next.delete(definition.dimension);
    for (const [dimension, values] of Object.entries(filters.dimensions)) {
      if (values?.length) next.set(`dimension.${dimension}`, values.join(","));
    }
    for (const [key, values] of Object.entries(filters.operatorFilters)) {
      if (values?.[0]) next.set(key, values[0]);
    }
    window.history.replaceState(null, "", `${pathname}?${next.toString()}`);
  }, [filters, limit, offset, pathname]);

  useEffect(() => {
    listRequestRef.current?.abort();
    const controller = new AbortController();
    const requestId = ++requestSequence.current;
    listRequestRef.current = controller;
    setIsLoading(true);
    setError(null);

    void (async () => {
      try {
        const params = buildParams();
        const position = Number(params.get("offset"));
        const key = (start: number) => {
          const copy = new URLSearchParams(params);
          copy.delete("cursor");
          copy.set("offset", String(start));
          return workspaceId + ":" + refreshKey + ":" + copy.toString();
        };
        const cursor = pageKeys.current.get(key(position));
        if (cursor) {
          params.set("cursor", cursor);
          params.delete("offset");
        }
        const url = `/api/data-os/signal/${workspaceId}/admin-mentions?${params}`;
        const { body, ok } = await fetchSharedSignalJson<MentionListResponse | { message?: string }>(url);
        if (controller.signal.aborted) return;
        if (!ok || !body || !("records" in body)) {
          throw new Error(body && "message" in body && body.message ? body.message : t("mentions.loadError"));
        }
        if (requestId !== requestSequence.current) return;
        setRecords(body.records);
        setOperatorFacets(body.operator_facets);
        setTotalCount(body.total_count);
        if (!position) pageKeys.current.clear();
        const next = position + body.records.length;
        if (body.page.next_cursor) pageKeys.current.set(key(next), body.page.next_cursor);
        setNextOffset(body.page.next_offset == null ? null : next);
      } catch (loadError) {
        if (controller.signal.aborted || requestId !== requestSequence.current) return;
        setError(loadError instanceof Error ? loadError.message : t("mentions.loadError"));
      } finally {
        if (requestId === requestSequence.current) {
          listRequestRef.current = null;
          setIsLoading(false);
        }
      }
    })();

    return () => controller.abort();
  }, [buildParams, refreshKey, t, workspaceId]);

  useEffect(
    () => () => {
      listRequestRef.current?.abort();
      focusRequestRef.current?.abort();
      if (searchTimeoutRef.current != null) window.clearTimeout(searchTimeoutRef.current);
    },
    [],
  );

  const replaceMentionParam = useCallback(
    (mentionId: string | null) => {
      const next = new URLSearchParams(window.location.search);
      setOrDelete(next, "mention", mentionId ?? "");
      window.history.replaceState(null, "", `${pathname}?${next.toString()}`);
    },
    [pathname],
  );

  const openMention = useCallback(
    async (mentionId: string, updateLocation = true) => {
      setFiltersOpen(false);
      if (updateLocation) replaceMentionParam(mentionId);
      const localRecord =
        records.find((record) => record.subject_id === mentionId) ?? selectedRecords.get(mentionId);
      if (localRecord) setActiveRecord(localRecord);
      setActiveOperator(null);
      setDetailError(null);
      setDetailLoading(true);

      focusRequestRef.current?.abort();
      const controller = new AbortController();
      focusRequestRef.current = controller;
      try {
        const params = buildParams(defaults, 0, limit);
        params.delete("limit");
        params.delete("offset");
        params.delete("sort");
        params.delete("direction");
        params.set("mention", mentionId);
        const url = `/api/data-os/signal/${workspaceId}/admin-mentions?${params}`;
        const { body, ok } = await fetchSharedSignalJson<FocusedMentionResponse | { message?: string }>(url);
        if (controller.signal.aborted) return;
        if (!ok || !body || !("record" in body)) {
          throw new Error(body && "message" in body && body.message ? body.message : t("mentions.loadError"));
        }
        setActiveRecord(body.record);
        setActiveOperator(body.operator);
      } catch {
        if (controller.signal.aborted) return;
        setDetailError(t("mentions.operator.unavailable"));
        if (!localRecord) replaceMentionParam(null);
      } finally {
        if (focusRequestRef.current === controller) focusRequestRef.current = null;
        setDetailLoading(false);
      }
    },
    [buildParams, defaults, limit, records, replaceMentionParam, selectedRecords, t, workspaceId],
  );

  useEffect(() => {
    const mentionId = initialRequestedMention.current;
    if (!mentionId || activeRecord?.subject_id === mentionId) return;
    initialRequestedMention.current = null;
    void openMention(mentionId, false);
  }, [activeRecord?.subject_id, openMention]);

  const applyFilterUpdate = (update: Partial<MentionFilters>) => {
    setFilters((current) => ({ ...current, ...update }));
    setOffset(0);
    setSelectedRecords(new Map());
  };

  const applySearch = (nextSearch = search) => {
    if (searchTimeoutRef.current != null) {
      window.clearTimeout(searchTimeoutRef.current);
      searchTimeoutRef.current = null;
    }
    applyFilterUpdate({ query: nextSearch });
  };

  const exportMentions = () => {
    const rows = selectedRecords.size > 0 ? [...selectedRecords.values()] : records;
    const csv = [
      [
        t("mentions.table.mention"),
        t("mentions.table.inclusion"),
        t("mentions.table.operator"),
        t("mentions.filters.operatorDimensions.minimum_quality_score"),
        t("mentions.filters.operatorDimensions.provenance_source_id"),
        t("mentions.table.platform"),
        t("mentions.table.scope"),
        t("mentions.table.role"),
        t("mentions.table.published"),
        t("mentions.table.sentiment"),
        t("mentions.table.engagement"),
        t("mentions.table.topics"),
        t("mentions.table.multiEntity"),
      ],
      ...rows.map((record) => [
        record.title || record.text_snippet,
        record.operator_summary.inclusion_status,
        record.operator_summary.resolution_state,
        record.operator_summary.quality_score == null ? "" : String(record.operator_summary.quality_score),
        record.operator_summary.provenance.source_names.join(" | "),
        record.platform ?? "",
        primaryAttribution(record).scope,
        record.conversation_role,
        record.occurred_at,
        record.sentiment ?? "",
        String(record.interaction_count),
        record.tags.map((tag) => tag.label).join(" | "),
        isMultiEntity(record) ? "true" : "false",
      ]),
    ]
      .map((row) => row.map(csvCell).join(","))
      .join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `admin-mentions-${filters.start}-${filters.end}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const retry = () => {
    requestSequence.current += 1;
    setFilters((current) => ({ ...current }));
  };

  const openAdvancedFilters = () => {
    if (activeRecord) {
      setActiveRecord(null);
      setActiveOperator(null);
      setDetailError(null);
      replaceMentionParam(null);
    }
    setFilterDraft(filters);
    setFiltersOpen(true);
  };

  const beginGovernance = (intent: GovernanceIntent) => {
    setGovernanceNotice(null);
    setGovernanceReason("");
    setGovernanceIntent(intent);
  };

  const submitGovernance = async () => {
    if (!governanceIntent || governanceReason.trim().length < 3) return;
    setGovernanceBusy(true);
    setGovernanceNotice(null);
    const results: Array<{ mentionId: string; ok: boolean; message?: string }> = [];
    try {
      for (let index = 0; index < governanceIntent.mentionIds.length; index += 4) {
        const batch = governanceIntent.mentionIds.slice(index, index + 4);
        const settled = await Promise.all(
          batch.map(async (mentionId) => {
            const response = await fetch(
              `/api/data-os/signal/${workspaceId}/admin-mentions/${mentionId}/governance`,
              {
                method: "POST",
                headers: {
                  "Content-Type": "application/json",
                  "Idempotency-Key": crypto.randomUUID(),
                },
                body: JSON.stringify({
                  action: governanceIntent.action,
                  reason: governanceReason.trim(),
                }),
              },
            );
            const body = (await response.json().catch(() => null)) as { message?: string } | null;
            return {
              mentionId,
              ok: response.ok,
              message: response.ok ? undefined : (body?.message ?? t("mentions.governance.error")),
            };
          }),
        );
        results.push(...settled);
      }

      const succeeded = results.filter((result) => result.ok).map((result) => result.mentionId);
      const failed = results.filter((result) => !result.ok);
      if (succeeded.length > 0) {
        setSelectedRecords((current) => {
          const next = new Map(current);
          for (const mentionId of succeeded) next.delete(mentionId);
          return next;
        });
        setRefreshKey((current) => current + 1);
        if (activeRecord && succeeded.includes(activeRecord.subject_id)) {
          await openMention(activeRecord.subject_id, false);
        }
      }

      if (failed.length > 0) {
        setGovernanceNotice({
          tone: "error",
          message: t("mentions.governance.partial", {
            failed: failed.length,
            total: results.length,
            reason: failed[0]?.message ?? t("mentions.governance.error"),
          }),
        });
      } else {
        setGovernanceNotice({
          tone: "success",
          message: t("mentions.governance.success", { count: succeeded.length }),
        });
      }

      const openReviewAfter = governanceIntent.openReviewAfter && failed.length === 0;
      const reviewMentionId = succeeded[0] ?? governanceIntent.mentionIds[0];
      setGovernanceIntent(null);
      setGovernanceReason("");
      if (reviewHref && openReviewAfter && reviewMentionId) {
        const reviewUrl = new URL(reviewHref, window.location.origin);
        reviewUrl.searchParams.set("mention", reviewMentionId);
        window.location.assign(`${reviewUrl.pathname}${reviewUrl.search}`);
      }
    } catch (mutationError) {
      setGovernanceNotice({
        tone: "error",
        message: mutationError instanceof Error ? mutationError.message : t("mentions.governance.error"),
      });
    } finally {
      setGovernanceBusy(false);
    }
  };

  const common = useTranslations("SignalV2"),
    controls = useTranslations("Controls"),
    locale = useLocale();
  const pageSelected =
    records.length > 0 && records.every((record) => selectedRecords.has(record.subject_id));
  const select = (items: AdminMentionListRecord[], active: boolean) =>
    setSelectedRecords((previous) => {
      const next = new Map(previous);
      for (const r of items)
        if (active) next.set(r.subject_id, r);
        else next.delete(r.subject_id);
      return next;
    });
  const swap = (i: number, j: number) =>
    setColumns((list) => {
      const next = list.slice();
      next.splice(j, 0, ...next.splice(i, 1));
      return next;
    });
  const cell = (r: AdminMentionListRecord, k: MentionColumnState["key"]) => {
    const summary = r.operator_summary;
    switch (k) {
      case "inclusion":
        return (
          <UiTag
            tone={
              summary.inclusion_status === "included"
                ? "positive"
                : summary.inclusion_status === "excluded"
                  ? "barrier"
                  : "warning"
            }
          >
            {t(`mentions.operator.inclusion.${summary.inclusion_status}`)}
          </UiTag>
        );
      case "operator":
        return <UiTag>{t(`mentions.operator.resolution.${summary.resolution_state}`)}</UiTag>;
      case "scope":
        return r.attribution.map((a) => a.label).join(" · ") || common("mentions.scope.unknown");
      case "platform":
        return r.platform ? prettyPlatform(r.platform) : "—";
      case "published":
        return Number.isFinite(Date.parse(r.occurred_at))
          ? formatStudioDate(r.occurred_at, { locale, timeZone: timezone })
          : "—";
      case "sentiment":
        return r.sentiment
          ? adminFilterValue("sentiment_polarity", r.sentiment, t, operatorFacetLabels)
          : "—";
      case "role":
        return t(`mentions.roles.${r.conversation_role}`);
      case "topics":
        return r.tags.map((tag) => tag.label).join(" · ") || "—";
      case "context":
        return (
          r.tb_classification?.codings
            .map((item) =>
              [
                item.polarity && adminFilterValue("tb_polarity", item.polarity, t, operatorFacetLabels),
                item.layer && adminFilterValue("tb_layer", item.layer, t, operatorFacetLabels),
              ]
                .filter(Boolean)
                .join(" · "),
            )
            .join(", ") || "—"
        );
      case "multiEntity":
        return isMultiEntity(r) ? t("mentions.multipleScopes") : "—";
      case "engagement":
        return r.interaction_count.toLocaleString(locale);
      case "mention":
        return (
          <UiStack gap={2}>
            <UiButton variant="quiet" onClick={() => void openMention(r.subject_id)}>
              {r.title || r.text_snippet || common("mentions.detail.noText")}
            </UiButton>
            <Toggle
              label={t(
                selectedRecords.has(r.subject_id) ? "mentions.selection.remove" : "mentions.selection.add",
              )}
              checked={selectedRecords.has(r.subject_id)}
              onChange={(v) => select([r], v)}
            />
          </UiStack>
        );
    }
  };
  const closeDetail = () => {
    focusRequestRef.current?.abort();
    setActiveRecord(null);
    setActiveOperator(null);
    setDetailError(null);
    replaceMentionParam(null);
  };
  const closeAction = () => {
    if (!governanceBusy) {
      setGovernanceIntent(null);
      setGovernanceReason("");
    }
  };
  return (
    <UiStack>
      <UiFilterBar compact>
        <AdaptiveFilter
          label={controls("period")}
          value={formatPeriod({ from: filters.start, to: filters.end }, locale)}
          disabled={isLoading}
        >
          {(close, phone) => (
            <UiPeriodEditor
              value={{ from: filters.start, to: filters.end }}
              earliest={defaults.start}
              today={defaults.end}
              timezone={timezone}
              phone={phone}
              onCancel={close}
              onApply={(range) => {
                close();
                applyFilterUpdate({ start: range.from, end: range.to });
              }}
            />
          )}
        </AdaptiveFilter>
        <ChoiceFilter
          label={t("mentions.sort.label")}
          value={filters.sortKey}
          disabled={isLoading}
          change={(key) => applyFilterUpdate({ sortKey: key as MentionSortKey })}
          options={SORT_KEYS.map((value) => ({ value, name: t(`mentions.sort.${value}`) }))}
        />
        <AdaptiveFilter label={t("mentions.columns.action")}>
          {() => (
            <UiStack>
              {columns.map((item, i) => (
                <UiChipRow key={item.key}>
                  <Toggle
                    disabled={item.locked}
                    label={t(`mentions.table.${item.key}`)}
                    checked={item.visible}
                    onChange={(visible) =>
                      setColumns((list) => list.map((v) => (v.key === item.key ? { ...v, visible } : v)))
                    }
                  />
                  <UiButton variant="quiet" disabled={!i} onClick={() => swap(i, i - 1)}>
                    {common("mentionFilters.up")}
                  </UiButton>
                  <UiButton
                    variant="quiet"
                    disabled={i === columns.length - 1}
                    onClick={() => swap(i, i + 1)}
                  >
                    {common("mentionFilters.down")}
                  </UiButton>
                </UiChipRow>
              ))}
            </UiStack>
          )}
        </AdaptiveFilter>
        <UiButton onClick={openAdvancedFilters}>
          {t("mentions.filters.action")}
          {activeFilterCount ? " · " + activeFilterCount : ""}
        </UiButton>
      </UiFilterBar>
      {activeFilterCount > 0 && (
        <UiChipRow>
          {Object.entries({ ...filters.dimensions, ...filters.operatorFilters }).flatMap(([k, values]) =>
            (values ?? []).map((value) => (
              <UiButton
                key={k + value}
                onClick={() =>
                  applyFilterUpdate(
                    k in filters.operatorFilters
                      ? { operatorFilters: withoutFilterValue(filters.operatorFilters, k, value) }
                      : {
                          dimensions: withoutDimensionValue(
                            filters.dimensions,
                            k as SignalDimensionV1,
                            value,
                          ),
                        },
                  )
                }
              >
                {adminFilterLabels[k] ?? k} · {adminFilterValue(k, value, t, operatorFacetLabels)} ×
              </UiButton>
            )),
          )}
          <UiButton onClick={() => applyFilterUpdate({ dimensions: {}, operatorFilters: {} })}>
            {t("mentions.filters.clear")}
          </UiButton>
        </UiChipRow>
      )}
      <UiSheet>
        <UiSection>
          <UiCardHeader
            title={t("mentions.showing", { shown: records.length, total: totalCount })}
            help={{ title: t("mentions.title"), body: t("mentions.operationalNotice") }}
            action={<UiButton onClick={exportMentions}>{t("mentions.selection.export")}</UiButton>}
          />
          <UiStack>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                applySearch();
              }}
            >
              <TextControl
                label={t("mentions.search.label")}
                clearLabel={t("mentions.search.clear")}
                placeholder={t("mentions.search.placeholder")}
                value={search}
                change={(value) => {
                  setSearch(value);
                  if (searchTimeoutRef.current != null) window.clearTimeout(searchTimeoutRef.current);
                  searchTimeoutRef.current = window.setTimeout(() => applySearch(value), 500);
                }}
              />
            </form>
            <UiChipRow>
              <Toggle
                label={t(pageSelected ? "mentions.selection.clearPage" : "mentions.selection.selectPage")}
                disabled={!records.length}
                checked={pageSelected}
                onChange={(value) => select(records, value)}
              />
              {selectedIds.length > 0 && (
                <>
                  <UiTag>{t("mentions.selection.count", { count: selectedIds.length })}</UiTag>
                  <UiButton onClick={() => setSelectedRecords(new Map())}>
                    {t("mentions.selection.clear")}
                  </UiButton>
                  <UiButton onClick={() => beginGovernance({ action: "include", mentionIds: selectedIds })}>
                    {t("mentions.selection.include")}
                  </UiButton>
                  <UiButton onClick={() => beginGovernance({ action: "exclude", mentionIds: selectedIds })}>
                    {t("mentions.selection.exclude")}
                  </UiButton>
                  {reviewHref ? <UiButton
                    onClick={() =>
                      beginGovernance({
                        action: "send_to_review",
                        mentionIds: selectedIds,
                        openReviewAfter: true,
                      })
                    }
                  >
                    {t("mentions.selection.reclassify")}
                  </UiButton> : null}
                  <UiButton
                    onClick={() => beginGovernance({ action: "send_to_review", mentionIds: selectedIds })}
                  >
                    {t("mentions.selection.sendReview")}
                  </UiButton>
                </>
              )}
              {governanceNotice && <><UiTag tone={governanceNotice.tone==="error"?"barrier":"positive"}><span role={governanceNotice.tone==="error"?"alert":"status"}>{governanceNotice.message}</span></UiTag>
              <UiButton variant="quiet" onClick={()=>setGovernanceNotice(null)}>{t("mentions.governance.dismiss")}</UiButton></>}
            </UiChipRow>
            {error && (
              <UiNotice tone="error">
                {error} <UiButton onClick={retry}>{t("mentions.retry")}</UiButton>
              </UiNotice>
            )}
          </UiStack>
        </UiSection>
        <UiRefresh busy={isLoading} reserve="results">
          {records.length && !error ? (
            <MatrixTable records>
              <thead>
                <tr>
                  {visibleColumns.map((k) => (
                    <th key={k} scope="col">
                      {t(`mentions.table.${k}`)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {records.map((record) => (
                  <tr key={record.subject_id}>
                    {visibleColumns.map((k) =>
                      k === "mention" ? (
                        <th key={k} scope="row">
                          {cell(record, k)}
                        </th>
                      ) : (
                        <td key={k}>{cell(record, k)}</td>
                      ),
                    )}
                  </tr>
                ))}
              </tbody>
            </MatrixTable>
          ) : isLoading ? (
            <UiPendingTable matrix label={t("mentions.loading")}
              labels={visibleColumns.map(k => t(`mentions.table.${k}`))} />
          ) : !error ? (
            <UiSection>
              <UiEmpty>
                <strong>{t("mentions.empty")}</strong> {t("mentions.emptyHelp")}
              </UiEmpty>
            </UiSection>
          ) : null}
        </UiRefresh>
        <UiSection>
          <UiChipRow>
            {t("mentions.pagination.range", { start: pageStart, end: pageEnd, total: totalCount })}
            <ChoiceFilter
              label={t("mentions.pagination.perPage")}
              value={String(limit)}
              options={[25, 50, 100].map((n) => ({ name: String(n), value: String(n) }))}
              change={(v) => {
                setLimit(Number(v));
                setOffset(0);
                setSelectedRecords(new Map());
              }}
              disabled={isLoading}
            />
            <UiButton disabled={isLoading || !offset} onClick={() => setOffset(Math.max(0, offset - limit))}>
              {t("mentions.pagination.previous")}
            </UiButton>
            <UiButton
              disabled={isLoading || nextOffset == null}
              onClick={() => nextOffset != null && setOffset(nextOffset)}
            >
              {t("mentions.pagination.next")}
            </UiButton>
          </UiChipRow>
        </UiSection>
      </UiSheet>
      {filtersOpen && (
        <Overlay
          kind="sheet"
          title={t("mentions.filters.action")}
          open
          onOpenChange={(open) => !open && setFiltersOpen(false)}
          footer={
            <>
              <UiButton
                onClick={() => setFilterDraft({ ...filterDraft, dimensions: {}, operatorFilters: {} })}
              >
                {t("mentions.filters.clear")}
              </UiButton>
              <UiButton
                variant="primary"
                onClick={() => {
                  applyFilterUpdate({
                    dimensions: filterDraft.dimensions,
                    operatorFilters: filterDraft.operatorFilters,
                  });
                  setFiltersOpen(false);
                }}
              >
                {controls("apply")}
              </UiButton>
            </>
          }
        >
          <UiStack>
            {ADMIN_FILTER_DEFINITIONS.map((d) => {
              const key = d.dimension,
                field = d.filterKind === "custom" ? "operatorFilters" : "dimensions",
                selected = (filterDraft[field] as Record<string, string[]>)[key] ?? [];
              const options = [
                ...new Set([...(adminFilterFacets[key] ?? []).map((entry) => entry.key), ...selected]),
              ];
              return options.length ? (
                <UiDisclosure
                  key={key}
                  title={(adminFilterLabels[key] ?? key) + (selected.length ? " · " + selected.length : "")}
                >
                  {options.map((value) => (
                    <Toggle
                      key={value}
                      checked={selected.includes(value)}
                      label={adminFilterValue(key, value, t, operatorFacetLabels)}
                      onChange={(yes) => {
                        const next = { ...filterDraft[field] } as Record<string, string[]>;
                        const entries = yes
                          ? d.multiple === false
                            ? [value]
                            : [...selected, value]
                          : selected.filter((v) => v !== value);
                        if (entries.length) next[key] = entries;
                        else delete next[key];
                        setFilterDraft({ ...filterDraft, [field]: next });
                      }}
                    />
                  ))}
                </UiDisclosure>
              ) : null;
            })}
          </UiStack>
        </Overlay>
      )}
      {activeRecord && (
        <Overlay
          kind="sheet"
          title={common("mentions.detail.title")}
          open
          onOpenChange={(open) => !open && closeDetail()}
        >
          <UiStack>
            <MentionExcerpt selected={activeRecord} timeZone={timezone} />
            <UiChipRow>
              {activeOperator?.inclusion.status !== "included" ? (
                <UiButton
                  onClick={() =>
                    beginGovernance({ action: "include", mentionIds: [activeRecord.subject_id] })
                  }
                >
                  {t("mentions.selection.include")}
                </UiButton>
              ) : (
                <UiButton
                  variant="danger"
                  onClick={() =>
                    beginGovernance({ action: "exclude", mentionIds: [activeRecord.subject_id] })
                  }
                >
                  {t("mentions.selection.exclude")}
                </UiButton>
              )}
              {activeOperator && activeOperator.governance.history.length > 0 && (
                <UiButton
                  onClick={() => beginGovernance({ action: "revert", mentionIds: [activeRecord.subject_id] })}
                >
                  {t("mentions.governance.revert")}
                </UiButton>
              )}
              <UiButton
                onClick={() =>
                  beginGovernance({
                    action: "send_to_review",
                    mentionIds: [activeRecord.subject_id],
                    openReviewAfter: true,
                  })
                }
              >
                {t(reviewHref ? "mentions.governance.openReview" : "mentions.selection.sendReview")}
              </UiButton>
            </UiChipRow>
            <AdminMentionOperatorPrimaryPanel
              error={detailError}
              loading={detailLoading}
              operator={activeOperator}
            />
            <MentionEvidence record={activeRecord}/>
            <AdminMentionOperatorTechnicalPanel operator={activeOperator} />
          </UiStack>
        </Overlay>
      )}
      {governanceIntent && (
        <Overlay
          kind="dialog"
          open
          onOpenChange={(open) => !open && closeAction()}
          title={governanceTitle(governanceIntent.action, t)}
          footer={
            <>
              <UiButton disabled={governanceBusy} onClick={closeAction}>
                {t("mentions.governance.cancel")}
              </UiButton>
              <UiButton
                variant={governanceIntent.action === "exclude" ? "danger" : "primary"}
                busy={governanceBusy}
                disabled={governanceReason.trim().length < 3}
                onClick={() => void submitGovernance()}
              >
                {governanceConfirmLabel(governanceIntent.action, t)}
              </UiButton>
            </>
          }
        >
          <UiStack>
            {t("mentions.governance.message", { count: governanceIntent.mentionIds.length })}
            <UiField
              label={t("mentions.governance.reason")}
              htmlFor="governance-reason"
              hint={t("mentions.governance.reasonHelp")}
            >
              <UiTextArea
                id="governance-reason"
                disabled={governanceBusy}
                maxLength={1000}
                value={governanceReason}
                placeholder={t("mentions.governance.reasonPlaceholder")}
                onChange={setGovernanceReason}
              />
            </UiField>
          </UiStack>
        </Overlay>
      )}
    </UiStack>
  );
}

function filtersFromParams(
  searchParams: URLSearchParams | Readonly<URLSearchParams>,
  defaults: MentionFilters,
): MentionFilters {
  const sortParam = searchParams.get("sort") as MentionSortKey | null;
  const dimensions: SignalDimensionValuesV1 = {};
  for (const definition of ADMIN_SIGNAL_FILTER_DEFINITIONS) {
    const values = searchParams
      .getAll(`dimension.${definition.dimension}`)
      .flatMap((value) => value.split(","))
      .map((value) => value.trim().toLocaleLowerCase("en-US"))
      .filter(Boolean);
    if (values.length > 0)
      dimensions[definition.dimension as SignalDimensionV1] = Array.from(new Set(values));
  }
  const legacyPlatform = searchParams.get("platform")?.trim();
  const legacyRole = searchParams.get("role")?.trim();
  if (legacyPlatform && legacyPlatform !== "all") dimensions.platform = [legacyPlatform];
  if (legacyRole && legacyRole !== "all") dimensions.conversation_role = [legacyRole];
  const operatorFilters: Record<string, string[]> = {};
  for (const definition of ADMIN_OPERATOR_FILTER_DEFINITIONS) {
    const value = searchParams.get(definition.dimension)?.trim();
    if (value) operatorFilters[definition.dimension] = [value];
  }
  return {
    dimensions,
    end: dateOnly(searchParams.get("end")) ?? defaults.end,
    operatorFilters,
    query: searchParams.get("q") ?? defaults.query,
    sortKey: sortParam && SORT_KEYS.includes(sortParam) ? sortParam : defaults.sortKey,
    start: dateOnly(searchParams.get("start")) ?? defaults.start,
  };
}

function sortParams(sortKey: MentionSortKey): {
  field: "published" | "platform" | "conversation_role" | "engagement";
  direction: "asc" | "desc";
} {
  if (sortKey === "publishedAsc") return { field: "published", direction: "asc" };
  if (sortKey === "platformAsc") return { field: "platform", direction: "asc" };
  if (sortKey === "platformDesc") return { field: "platform", direction: "desc" };
  if (sortKey === "roleAsc") return { field: "conversation_role", direction: "asc" };
  if (sortKey === "roleDesc") return { field: "conversation_role", direction: "desc" };
  if (sortKey === "engagementAsc") return { field: "engagement", direction: "asc" };
  if (sortKey === "engagementDesc") return { field: "engagement", direction: "desc" };
  return { field: "published", direction: "desc" };
}

function countAdvancedFilters(filters: MentionFilters) {
  return [filters.dimensions, filters.operatorFilters].reduce(
    (total, group) =>
      total + Object.values(group).reduce((groupTotal, values) => groupTotal + (values?.length ?? 0), 0),
    0,
  );
}

function pageSizeFromParam(value: string | null) {
  const parsed = Number(value);
  return [25, 50, 100].includes(parsed) ? parsed : 50;
}

function offsetFromParam(value: string | null) {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= 0 && parsed <= 100_000 ? parsed : 0;
}

function setOrDelete(params: URLSearchParams, key: string, value: string) {
  if (value) params.set(key, value);
  else params.delete(key);
}

function dateOnly(value: string | null) {
  const candidate = value?.slice(0, 10) ?? null;
  return candidate && /^\d{4}-\d{2}-\d{2}$/u.test(candidate) ? candidate : null;
}

function isMultiEntity(record: SignalMentionRecordV1) {
  const identities = new Set(record.attribution.map((item) => `${item.scope}:${item.label}`));
  return identities.size > 1 || record.entities.length > 1;
}

function csvCell(value: string) {
  return `"${value.replaceAll('"', '""')}"`;
}

function prettyPlatform(platform: string | null) {
  const normalized = platform?.trim().toLowerCase() ?? "";
  if (normalized === "x" || normalized === "twitter") return "X";
  if (normalized === "tiktok") return "TikTok";
  if (normalized === "youtube") return "YouTube";
  return normalized ? normalized.charAt(0).toUpperCase() + normalized.slice(1) : "Web";
}

function facetValues(values: string[]): SignalFilterFacetValue[] {
  return values.map((key) => ({ key, count: null }));
}

function mergeAdminFilterFacets(operatorFacets: AdminMentionOperatorFacetsV1 | null) {
  const facets: Partial<Record<string, SignalFilterFacetValue[]>> = {
    ...ADMIN_FILTER_FACETS,
    minimum_quality_score: ADMIN_QUALITY_FILTER_FACETS,
  };
  if (!operatorFacets) return facets;
  for (const [dimension, values] of Object.entries(operatorFacets.facets)) {
    const targetDimension = dimension === "provenance_source" ? "provenance_source_id" : dimension;
    facets[targetDimension] = values.map((value) => ({ key: value.key, count: value.count }));
  }
  return facets;
}

function buildOperatorFacetLabels(operatorFacets: AdminMentionOperatorFacetsV1 | null) {
  const labels: Record<string, Record<string, string>> = {};
  if (!operatorFacets) return labels;
  for (const [dimension, values] of Object.entries(operatorFacets.facets)) {
    const targetDimension = dimension === "provenance_source" ? "provenance_source_id" : dimension;
    labels[targetDimension] = Object.fromEntries(values.map((value) => [value.key, value.label]));
  }
  return labels;
}

function buildAdminFilterLabels(t: ReturnType<typeof useTranslations>): Record<string, string> {
  return {
    platform: t("mentions.filters.dimensions.platform"),
    corpus_scope: t("mentions.filters.dimensions.corpus_scope"),
    sentiment_polarity: t("mentions.filters.dimensions.sentiment_polarity"),
    content_format: t("mentions.filters.dimensions.content_format"),
    conversation_role: t("mentions.filters.dimensions.conversation_role"),
    tb_polarity: t("mentions.filters.dimensions.tb_polarity"),
    tb_layer: t("mentions.filters.dimensions.tb_layer"),
    inclusion_status: t("mentions.filters.operatorDimensions.inclusion_status"),
    resolution_state: t("mentions.filters.operatorDimensions.resolution_state"),
    review_status: t("mentions.filters.operatorDimensions.review_status"),
    eligibility_status: t("mentions.filters.operatorDimensions.eligibility_status"),
    minimum_quality_score: t("mentions.filters.operatorDimensions.minimum_quality_score"),
    quality_flag: t("mentions.filters.operatorDimensions.quality_flag"),
    latest_governance_action: t("mentions.filters.operatorDimensions.latest_governance_action"),
    provenance_source_id: t("mentions.filters.operatorDimensions.provenance_source_id"),
  };
}

function adminFilterValue(
  dimension: string,
  value: string,
  t: ReturnType<typeof useTranslations>,
  operatorLabels: Record<string, Record<string, string>>,
) {
  const translationKey = ADMIN_FILTER_VALUE_KEYS[dimension as SignalDimensionV1]?.[value];
  const operatorTranslationKey = OPERATOR_FILTER_VALUE_KEYS[dimension]?.[value];
  if (operatorTranslationKey) return t(`mentions.filters.operatorValues.${operatorTranslationKey}`);
  const operatorLabel = operatorLabels[dimension]?.[value];
  if (operatorLabel) return operatorLabel;
  if (dimension === "minimum_quality_score") return `≥ ${value}`;
  if (translationKey) return t(`mentions.filters.values.${translationKey}`);
  if (dimension === "platform") return prettyPlatform(value);
  return value.replaceAll("_", " ").replace(/^\p{L}/u, (letter) => letter.toLocaleUpperCase());
}

function withoutDimensionValue(
  dimensions: SignalDimensionValuesV1,
  dimension: SignalDimensionV1,
  value: string,
) {
  const next = { ...dimensions };
  const values = (next[dimension] ?? []).filter((item) => item !== value);
  if (values.length > 0) next[dimension] = values;
  else delete next[dimension];
  return next;
}

function withoutFilterValue(filters: Record<string, string[]>, dimension: string, value: string) {
  const next = { ...filters };
  const values = (next[dimension] ?? []).filter((item) => item !== value);
  if (values.length > 0) next[dimension] = values;
  else delete next[dimension];
  return next;
}

function governanceTitle(action: GovernanceAction, t: ReturnType<typeof useTranslations>) {
  return t(`mentions.governance.actions.${action}.title`);
}

function governanceConfirmLabel(action: GovernanceAction, t: ReturnType<typeof useTranslations>) {
  return t(`mentions.governance.actions.${action}.confirm`);
}

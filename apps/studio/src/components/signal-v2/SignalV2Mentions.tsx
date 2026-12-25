"use client";
import { RouteRequest, useRouteRequest, useOwnsPage } from "../ui/useRouteRequest";
import { UiListeningSkeleton, UiMentionGallery } from "../ui/UiListeningSkeleton";
import { UiMention, mentionGroups } from "../ui/UiMention";
import { Button as Control } from "../ui/primitives/button";
import { Actions,UiHelp } from "../ui/primitives/surfaces";
import { ArrowClockwise,Columns, DotsSixVertical, ListChecks } from "@phosphor-icons/react";
import { ConversationExport } from "./ConversationExport";
import { UiPageRange } from "../ui/UiTrail";

import { signalDisplayTextV1 } from "./signal-display-text";
import {UiDisclosure,UiProperties,UiProperty} from "../ui";
import {ListeningMentionBar} from "./ListeningMentionBar";
import { UiTableText } from "../ui/UiTable";
import { useWideDetail } from "../ui/useUiIndexSelection";
import {UiReadingList, UiPendingTable} from "../ui/UiTable";
import {UiButton,UiPage,UiCardHeader,UiChipRow,UiTag,UiSheet,UiSection,UiNotice,UiStack,UiRefresh,UiSkeleton,UiEmpty,UiTable,UiQuote} from "../ui";
import {AdaptiveFilter,ChoiceFilter,UiFilterBar} from "../ui/UiFilterBar";
import {Toggle,Segments} from "../ui/primitives/inputs";
import {Overlay} from "../ui/primitives/surfaces";
import {
  ArrowRight,

  ArrowSquareOut,
  Check,
  ChatTeardropText,
  Copy,
  DownloadSimple,
  Funnel,
  GridFour,
  ListBullets,
  MagnifyingGlass,
  SpinnerGap
} from "@phosphor-icons/react";
import type {
  SignalComparisonV1,
  SignalFilterV1
} from "@noisia/query-engine";
import { useLocale, useTranslations } from "next-intl";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode
} from "react";

import type {
  SignalMentionRecordV1,
  SignalMentionsPayloadV1
} from "@/lib/data-os/signal-workspace-serving";
import {
  AttributionBadge,
  formatCount,
  MentionContext,
  MentionResourceColumns,
  MentionResourcePagination,
  MentionResourceSearch,
  MentionResourceSort,
  MentionResourceTable,
  MentionSelectionBar,
  MentionSentiment,
  MentionsTableSkeleton,
  pretty,
  primaryAttribution,
  type MentionColumn,
  type MentionColumnState
} from "@/components/mentions/MentionResourcePrimitives";

import {
  SignalAnalyticsFilter,
  type SignalAnalyticsFilterSelection
} from "./SignalAnalyticsFilter";
import { SignalMetricHelp } from "./SignalMetricHelp";
import { SignalSourceIcon } from "./SignalSourceIcon";
import { SignalV2ModuleHeader } from "./SignalV2ModuleHeader";
import { WorkspaceDrawer } from "@/components/workspace/WorkspaceShell";

export type SignalNativeMentionsMetadata = {
  source?: "workspace_imported";
  classification_state?: "pending";
  workspace_id: string;
  generation_id: string | null;
  scope_digest: string;
  is_current: boolean;
  is_processing?: boolean;
  observed_at?: string;
  available_dates: { date_from: string | null; date_to: string | null };
  available_topics?: Array<{key:string;name:{en:string;es:string}}>;
  available_languages?: string[];
  available_platforms?: string[];
  can_export?: boolean;
  search_order?: string;
  page_cursor?: string | null;
  filters: { category_focus?: string[]; sentiment?: "positive" | "neutral" | "negative" | "unclassified"; topic?:string; language?:string; author?:string; date_from: string | null; date_to: string | null; timezone?: string; search_query: string | null; platforms: string[];
    conversation_segment?: "all" | "conversation" | "advertising" | "hashtags";
    /** What the person chose in the two per-mention filters: a country code, `none` or nothing; a label, `all` or `default`. */
    country_choice?: string; focus_choice?: string };
  /** Set when the brand has a map the two per-mention filters can be read from. */
  mention_attributes?: { category_focus_asked: boolean; current: boolean } | null;
  /** True when the brand is served from a map: its mentions are classified, and the other pages read that map. */
  served_from_map?: boolean;
  sort_direction: "asc" | "desc";
  metric_denominator?: number;
  collected_version?: string;
  collected_total?: number;
  evidence_visible_total?: number;
  withheld_evidence_count?: number;
  integrity_withheld_count?: number;
};

export type SignalMentionsViewData = SignalMentionsPayloadV1 & {
  filter: SignalFilterV1;
  comparison: SignalComparisonV1;
  native?: SignalNativeMentionsMetadata;
  record?: SignalMentionRecordV1 | null;
};

const DEFAULT_COLUMNS: MentionColumnState[] = [
  { key: "mention", visible: true, locked: true },
  { key: "scope", visible: true },
  { key: "platform", visible: true },
  { key: "role", visible: true },
  { key: "published", visible: true },
  { key: "sentiment", visible: true },
  { key: "engagement", visible: true },
  { key: "context", visible: true }
];

type MentionsLayout = "table" | "cards";
type MentionSortKey =
  | "publishedDesc"
  | "publishedAsc"
  | "platformAsc"
  | "platformDesc"
  | "roleAsc"
  | "roleDesc"
  | "engagementDesc"
  | "engagementAsc";

const MENTION_SORT_KEYS: MentionSortKey[] = [
  "publishedDesc",
  "publishedAsc",
  "platformAsc",
  "platformDesc",
  "roleAsc",
  "roleDesc",
  "engagementDesc",
  "engagementAsc"
];

type MentionTbCoding = NonNullable<SignalMentionRecordV1["tb_classification"]>["codings"][number];

export function SignalV2Mentions({
  teamView=false,brandRoute=false,
  brandName,
  coverage,
  data,
  initialMention,
  loading,
  onApplyFilter,
  onDataChange,
  onInvalidate,
  onOpenControls,
  workspaceId
}: {
  teamView?:boolean;brandRoute?:boolean;
  brandName: string;
  coverage: { date_from: string | null; date_through: string | null };
  data: SignalMentionsViewData;
  initialMention: SignalMentionRecordV1 | null;
  loading: boolean;
  onApplyFilter: (selection: SignalAnalyticsFilterSelection) => Promise<boolean>;
  onDataChange: (data: SignalMentionsViewData) => void;
  onInvalidate?: () => void;
  onOpenControls: () => void;
  workspaceId: string;
}) {
  const t = useTranslations("SignalV2");
  const locale = useLocale();
  const native = data.native;
  const isNative = Boolean(native);
  const [search, setSearch] = useState(data.filter.search_query ?? "");
  const [selecting,setSelecting]=useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [activeRecord, setActiveRecord] = useState<SignalMentionRecordV1 | null>(initialMention);
  const [columns, setColumns] = useState<MentionColumnState[]>(() => [
    ...DEFAULT_COLUMNS, {key:"author",visible:true}, {key:"topics",visible:true},
  ]);
  const inlinePreview = useWideDetail();
  const [preferredLayout, setLayout] = useState<MentionsLayout>(brandRoute?"cards":"table");
  const [phone, setPhone] = useState(false);
  useLayoutEffect(() => {
    const media = window.matchMedia("(max-width: 767px)");
    const sync = () => setPhone(media.matches);
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);
  const layout = phone ? "cards" : preferredLayout;
  const [showColumns,setShowColumns]=useState(false);
  const [pendingRows,setPendingRows]=useState(0);
  const [sortKey, setSortKey] = useState<MentionSortKey>("publishedDesc");
  const [pageLoading, setPageLoading] = useState(false);
  const [showEmptyLoadingState, setShowEmptyLoadingState] = useState(false);
  const [pageError, setPageError] = useState<string | null>(null);
  const [evidenceInvalidated, setEvidenceInvalidated] = useState(false);

  const searchTimeoutRef = useRef<number | null>(null);
  const pageRequestRef = useRef<RouteRequest | null>(null);
  useRouteRequest(pageRequestRef);
  const ownsPage = useOwnsPage();
  const previousFiltersHashRef = useRef(data.filters_hash);
  const cursorHistory = useRef(new Map<number, string | null>([[0, null]]));
  const requestEpoch = useRef(0);
  const refreshRef = useRef<() => void>(() => undefined);

  useEffect(() => {
    const filterChanged = previousFiltersHashRef.current !== data.filters_hash;
    previousFiltersHashRef.current = data.filters_hash;
    setSearch(data.filter.search_query ?? "");
    setSelectedIds([]);
    if (filterChanged) { setActiveRecord(null); cursorHistory.current = new Map([[0, null]]); }
    setSortKey(data.native?.sort_direction === "asc" ? "publishedAsc" : "publishedDesc");
    setPageError(null);
  }, [data.filters_hash, data.filter.search_query, data.native?.sort_direction]);

  useEffect(() => {
    if (native?.is_current && native.page_cursor && data.page.offset > 0) {
      cursorHistory.current.set(data.page.offset, native.page_cursor);
    }
  }, [native?.is_current, native?.page_cursor, data.page.offset, data.filters_hash]);

  useEffect(() => {
    setActiveRecord(initialMention);
  }, [initialMention]);

  useEffect(() => {
    if (native && !native.is_current) { setActiveRecord(null); setSelectedIds([]); setEvidenceInvalidated(true); }
    else if (native) setEvidenceInvalidated(false);
  }, [native]);

  useEffect(() => {
    if (!isNative) return;
    const clear = () => {
      requestEpoch.current++; pageRequestRef.current?.abort(); cursorHistory.current.clear();
      setActiveRecord(null); setSelectedIds([]); setEvidenceInvalidated(true); onInvalidate?.();
    };
    const restore = (event: PageTransitionEvent) => { if (event.persisted) { clear(); refreshRef.current(); } };
    window.addEventListener("pagehide", clear); window.addEventListener("pageshow", restore);
    return () => { window.removeEventListener("pagehide", clear); window.removeEventListener("pageshow", restore); };
  }, [isNative, onInvalidate]);

  useEffect(() => {
    if (!native?.is_processing || loading || pageLoading || pageError) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const schedule = () => {
      clearTimeout(timer);
      if (document.visibilityState === "visible") timer = setTimeout(() => refreshRef.current(), 10_000);
    };
    schedule(); document.addEventListener("visibilitychange", schedule);
    return () => { clearTimeout(timer); document.removeEventListener("visibilitychange", schedule); };
  }, [data, native?.is_processing, loading, pageLoading, pageError]);

  useEffect(() => () => {
    if (searchTimeoutRef.current != null) window.clearTimeout(searchTimeoutRef.current);
    pageRequestRef.current?.abort();
  }, []);

  useEffect(() => {
    if (!loading) return;
    requestEpoch.current++; pageRequestRef.current?.abort(); setPageLoading(false);
    if (searchTimeoutRef.current != null) { window.clearTimeout(searchTimeoutRef.current); searchTimeoutRef.current = null; }
  }, [loading]);

  useEffect(() => {
    if ((!loading && !pageLoading) || data.records.length > 0) {
      setShowEmptyLoadingState(false);
      return;
    }
    const timer = window.setTimeout(() => setShowEmptyLoadingState(true), 220);
    return () => window.clearTimeout(timer);
  }, [data.records.length, loading, pageLoading]);

  const selectedRecords = useMemo(
    () => data.records.filter((record) => selectedIds.includes(record.subject_id)),
    [data.records, selectedIds]
  );
  const allowedColumns = columns.filter(({key}) => {
    if (!native) return key !== "author" && key !== "topics";
    if (key === "author") return data.records.some(row=>row.author);
    if (key === "sentiment") return data.records.some(row=>row.sentiment);
    if (key === "topics") return data.records.some(row=>row.tags.length);
    return ["mention", "platform", "published", "engagement"].includes(key);
  });
  const visibleColumns = allowedColumns.filter((column) => column.visible).map((column) => column.key);
  const activeFilterCount = Object.values(data.filter.dimensions)
    .reduce((total, values) => total + (values?.length ?? 0), 0)
    + Number(Boolean(data.filter.search_query));
  const pageStart = data.total_count === 0 ? 0 : data.page.offset + 1;
  const pageEnd = data.total_count === 0
    ? 0
    : Math.min(pageStart + data.records.length - 1, data.total_count);

  const activateRecord = (record: SignalMentionRecordV1) => {
    setActiveRecord(record);
    if (!ownsPage()) return;
    const next = new URL(window.location.href);
    if (native) { next.searchParams.delete("cursor"); next.searchParams.delete("offset"); }
    next.searchParams.set("mention", record.subject_id);
    window.history.replaceState(null, "", next);
  };

  const closeActiveRecord = () => {
    setActiveRecord(null);
    if (!ownsPage()) return;
    const next = new URL(window.location.href);
    next.searchParams.delete("mention");
    window.history.replaceState(null, "", next);
  };

  const applySearch = async () => {
    if (native) return loadPage({ offset: 0, query: { search_query: search } });
    await onApplyFilter(selectionFromData(data, search));
  };

  const loadPage = async ({
    limit = data.page.limit,
    offset,
    sort = sortKey,
    query,
    fresh = false
  }: {
    limit?: number;
    offset: number;
    sort?: MentionSortKey;
    query?: Partial<SignalNativeMentionsMetadata["filters"]>;
    fresh?: boolean;
  }) => {
    if (!ownsPage()) return false;
    pageRequestRef.current?.abort();
    const controller = new RouteRequest();
    pageRequestRef.current = controller;
    const epoch = ++requestEpoch.current;
    setPageLoading(true);
    setPageError(null);
    try {
      const params = native ? nativeMentionQueryParams(data, query) : mentionQueryParams(data);
      const parsedSort = mentionSortParams(sort);
      if (native) {
        if (!query && native.collected_version && native.collected_total !== undefined)
          params.set("known_collected",native.collected_version);
        if (!fresh && !query && sort === sortKey && limit === data.page.limit) {
          const cursor = offset === data.page.next_offset ? data.page.next_cursor : cursorHistory.current.get(offset);
          if (offset > 0 && !cursor) throw new Error(t("mentions.native.refreshRequired"));
          if (cursor) params.set("cursor", cursor);
          params.set("scope_digest", native.scope_digest);
        }
      } else params.set("offset", String(offset));
      params.set("limit", String(limit));
      params.set("sort", parsedSort.field);
      params.set("direction", parsedSort.direction);
      const response = await fetch(`/api/data-os/signal/${workspaceId}/mentions?${params}`, {
        cache: "no-store",
        signal: controller.signal
      });
      if (controller.stale || epoch !== requestEpoch.current) return false;
      if (!response.ok) {
        if (native && [401, 403, 404, 409].includes(response.status)) {
          setActiveRecord(null); setSelectedIds([]); setEvidenceInvalidated(true); cursorHistory.current.clear(); onInvalidate?.();
          throw new Error(t("mentions.native.refreshRequired"));
        }
        throw new Error(t("mentions.errors.load"));
      }
      const payload = await response.json() as SignalMentionsViewData;
      if (controller.stale || epoch !== requestEpoch.current) return false;
      if (native && (!payload.native || payload.native.workspace_id !== workspaceId
        || (params.has("scope_digest") && payload.native.scope_digest !== native.scope_digest))) {
        setActiveRecord(null); setSelectedIds([]); setEvidenceInvalidated(true); cursorHistory.current.clear(); onInvalidate?.();
        throw new Error(t("mentions.native.refreshRequired"));
      }
      if (native) {
        if (payload.native && payload.native.collected_version && payload.native.collected_version === native.collected_version)
          payload.native.collected_total ??= native.collected_total;
        if (query || fresh || sort !== sortKey || limit !== data.page.limit) cursorHistory.current = new Map([[0, null]]);
        cursorHistory.current.set(payload.page.offset, params.get("cursor"));
        if (payload.page.next_offset != null && payload.page.next_cursor) cursorHistory.current.set(payload.page.next_offset, payload.page.next_cursor);
        const url = new URL(window.location.href);
        const canonical = nativeMentionQueryParams(payload);
        canonical.set("sort", "published"); canonical.set("direction", payload.native!.sort_direction);
        canonical.set("limit", String(payload.page.limit)); url.search = canonical.toString();
        window.history.replaceState(null, "", url);
      }
      onDataChange(payload);
      setEvidenceInvalidated(false);
      setSelectedIds([]);
      setActiveRecord(null);
      return true;
    } catch (error) {
      if (controller.stale || epoch !== requestEpoch.current) return false;
      setPageError(error instanceof Error ? error.message : t("mentions.errors.load"));
      if (native) setSortKey(native.sort_direction === "asc" ? "publishedAsc" : "publishedDesc");
      return false;
    } finally {
      if (pageRequestRef.current === controller) {
        pageRequestRef.current = null;
        setPageLoading(false);
      }
    }
  };

  refreshRef.current = () => { void loadPage({ offset: 0, fresh: true }); };

  useEffect(()=>{
    setPendingRows(0);
    if(!native?.is_current||!brandRoute||loading||pageLoading||evidenceInvalidated||native.is_processing)return;
    const controller=new AbortController();
    let timer:ReturnType<typeof setTimeout>;
    const interval = 60_000;
    let delay = interval;
    const backoff = () => { delay = Math.min(delay * 2, 8 * interval); };
    const schedule=()=>{timer=setTimeout(async()=>{
      if(!controller.signal.aborted&&document.visibilityState==="visible"){
        const params=nativeMentionQueryParams(data);
        params.set("limit","1");
        try {
          const response=await fetch(`/api/data-os/signal/${workspaceId}/mentions?${params}`,{cache:"no-store",signal:controller.signal});
          if(controller.signal.aborted)return;
          const next=response.ok?await response.json() as SignalMentionsViewData:null;
          if(controller.signal.aborted)return;
          if([401,403,404,409].includes(response.status)||next&&(next.native?.workspace_id!==workspaceId||!next.native.is_current)){
            setEvidenceInvalidated(true);setActiveRecord(null);setSelectedIds([]);onInvalidate?.();return;
          }
          if(next){
            delay = interval;
            setPendingRows(Math.max(0,next.total_count-data.total_count));
          } else backoff();
        }catch{ backoff(); }
      }
      if(!controller.signal.aborted)schedule();
    },delay);};
    schedule();
    return ()=>{clearTimeout(timer);controller.abort();};
  },[brandRoute,data,loading,pageLoading,native,evidenceInvalidated,workspaceId,onInvalidate]);

  const updateSearch = (value: string) => native
    ? loadPage({ offset: 0, query: { search_query: value } })
    : onApplyFilter(selectionFromData(data, value));
  const textAvailable = !evidenceInvalidated && (!native || native.is_current);
  const visibleRecords = textAvailable ? data.records : [];

  const goBack = () => {
    void loadPage({
      offset: Math.max(0, data.page.offset - data.page.limit)
    });
  };

  const exportSelection = () => {
    const rows = selectedRecords.length > 0 ? selectedRecords : data.records;
    const csv = [
      [
        t("mentions.table.mention"),
        t("mentions.table.platform"),
        t("mentions.table.scope"),
        t("mentions.table.role"),
        t("mentions.table.published"),
        t("mentions.table.sentiment"),
        t("mentions.table.engagement"),
        t("mentions.table.context")
      ],
      ...rows.map((record) => [
        record.title || record.text_snippet,
        record.platform ?? "",
        t(`mentions.scope.${primaryAttribution(record).scope}`),
        record.conversation_role,
        record.occurred_at,
        record.sentiment ?? "",
        String(record.interaction_count),
        record.tags.map((tag) => tag.label).join(" | ")
      ])
    ].map((row) => row.map(csvCell).join(",")).join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `signal-mentions-${data.filter.date_range.start}-${data.filter.date_range.end}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const copySelectedLinks = async () => {
    const links = selectedRecords.flatMap((record) => record.url ? [record.url] : []);
    if (links.length > 0) await navigator.clipboard.writeText(links.join("\n"));
  };

  const selected = activeRecord && textAvailable ? activeRecord : null;
  // A sheet does not take up table space. Keep the user's choices when it opens.
  const tableColumns = native && inlinePreview && selected
    ? visibleColumns.filter(key => ["mention", "platform", "published"].includes(key))
    : visibleColumns;
  if (!native) return legacy();
  const toggle = (id: string) =>
    setSelectedIds((ids) => (ids.includes(id) ? ids.filter((v) => v !== id) : [...ids, id]));
  const allSelected =
    visibleRecords.length > 0 && visibleRecords.every((item) => selectedIds.includes(item.subject_id));
  const title = (record: SignalMentionRecordV1) =>
    signalDisplayTextV1(record.title || record.text_snippet || t("mentions.detail.noText"));
  const busy = pageLoading || loading;
  const move = (from: number, to: number) => {
    const next = allowedColumns.slice();
    next.splice(to, 0, ...next.splice(from, 1));
    setColumns([...next, ...columns.filter((item) => !allowedColumns.includes(item))]);
  };
  const choose = (record: SignalMentionRecordV1) => (
    <Toggle
      label={
        selectedIds.includes(record.subject_id) ? t("mentions.selectionRemove") : t("mentions.selectionAdd")
      }
      checked={selectedIds.includes(record.subject_id)}
      onChange={() => toggle(record.subject_id)}
    />
  );
  const subtitle =
    native.source === "workspace_imported" ? t("imported.mentionsSubtitle") : t("mentions.native.subtitle");
  const { filters } = native;
  const explicitFilters = Boolean(
    filters.sentiment || filters.author || filters.language || filters.topic || filters.platforms.length ||
    filters.search_query || filters.country_choice ||
    (filters.focus_choice && !["default", "all"].includes(filters.focus_choice)) ||
    (filters.conversation_segment && filters.conversation_segment !== "all")
  );
  const hasListFilters = explicitFilters || Boolean(filters.category_focus?.length);
  const collected = native.collected_total ?? (hasListFilters ? data.total_count : native.metric_denominator ?? data.total_count);
  const note = signalMentionsTotalNoteV1(native);
  const filtered = hasListFilters && data.total_count !== collected;
  const sourceNote=note?t(`mentions.native.${note}`):"";
  const categoryOnly = !explicitFilters && filters.category_focus?.length && filters.focus_choice==="default";
  const filterNote=filtered?t(categoryOnly
    ?"mentions.native.focusList":"mentions.native.filteredList",{count:data.total_count}):"";
  const compactNote = filtered && !categoryOnly ? t("mentions.visibleCount",{n:data.total_count}) : filterNote;
  const card=(record:SignalMentionRecordV1)=><UiMention key={record.subject_id} author={record.author} platform={record.platform}
    date={formatDate(record.occurred_at,data.filter.timezone,locale)} href={record.url}
    context={record.content_type==="review" && record.title ? signalDisplayTextV1(record.title) : undefined}
    text={signalDisplayTextV1(record.text_snippet||title(record))}
    selection={selecting?choose(record):undefined} interactions={record.interaction_count}
    actions={phone?undefined:<Actions items={[
      {label:t("mentions.native.excerpt"),run:()=>activateRecord(record)},
      {label:t(selectedIds.includes(record.subject_id)?"mentions.selectionRemove":"mentions.selectionAdd"),
        run:()=>{setSelecting(true);toggle(record.subject_id);}}
    ]}/>}/>;
  const cards=(selecting?visibleRecords.map(record=>[record]):mentionGroups(visibleRecords)).map(group=>{
    const first=group[0]!;
    return group.length===1 ? card(first) : <UiStack key={first.subject_id}>
      {card(first)}
      <UiDisclosure title={"+ "+t("mentions.countTag",{n:group.length-1})}>
        {group.slice(1).map(card)}
      </UiDisclosure>
    </UiStack>;
  });
  const selectionActions=selectedIds.length>0?<UiChipRow>
    <UiTag>{t("mentions.selection",{count:selectedIds.length})}</UiTag>
    <UiButton onClick={()=>void copySelectedLinks()}>{t("mentions.actions.copyLinks")}</UiButton>
    <UiButton onClick={()=>setSelectedIds([])}>{t("mentions.actions.clearSelection")}</UiButton>
  </UiChipRow>:null;
  const filterBar=textAvailable && (
    <ListeningMentionBar phone={phone}
      brandName={brandName}
      count={data.total_count}
      key={workspaceId}
      native={native}
      workspaceId={workspaceId}
      disabled={busy}
      timezone={data.filter.timezone ?? "UTC"}
      query={nativeMentionQueryParams(data).toString()}
      onDenied={() => {
        setEvidenceInvalidated(true);
        setSelectedIds([]);
        setActiveRecord(null);
        cursorHistory.current.clear();
        onInvalidate?.();
      }}
      change={(query, sort) => {
        void loadPage({ offset: 0, query, sort });
      }}
    />
  );
  const counts=(phone||!brandRoute) && (
    <UiCardHeader title={phone?t("mentions.briefCount",{n:collected}):t("mentions.native.counts",{metrics:collected})}
        help={{title:t("mentions.title"),body:t("mentionFilters.help"),reading:[filterNote,sourceNote].filter(Boolean).join(" ")}}
        subtitle={phone?(compactNote || undefined):[filterNote,sourceNote].filter(Boolean).join(" ")||undefined}/>
  );
  const downloadFilters=nativeMentionQueryParams(data);
  downloadFilters.set("scope_digest",native.scope_digest);
  return (
    <UiPage
      title={t("mentions.title")}
      inlineActions={phone}
      subtitle={phone||brandRoute?undefined:subtitle}
      actions={
        <UiChipRow>
          {native.can_export && native.is_current && <ConversationExport workspace={workspaceId} phone={phone} source="mentions"
            selection={downloadFilters.toString()} order={native.search_order} disabled={busy||!textAvailable}/>}
          {!phone && native.is_processing && <UiTag>{t("workspaceTopics.updating")}</UiTag>}
          {phone && textAvailable && <Control variant="quiet" aria-pressed={selecting}
            title={t(selecting?"mentions.doneSelecting":"mentions.selectRows")}
            aria-label={t(selecting?"mentions.doneSelecting":"mentions.selectRows")}
            onClick={()=>{setSelectedIds([]);setSelecting(!selecting);}}>
            <ListChecks size={20} aria-hidden/>
          </Control>}
          {pendingRows>0&&<UiButton disabled={busy} onClick={()=>refreshRef.current()}>{t("mentions.newRows",{n:pendingRows})}</UiButton>}
          {!phone && brandRoute?<><UiTag>{t("mentions.countTag",{n:collected})}</UiTag>
            <UiHelp content={{title:t("mentions.title"),body:t("mentionFilters.help"),reading:[filterNote,sourceNote].filter(Boolean).join(" ")}}/>
            <Control aria-label={t("workspaceTopics.refresh")} disabled={busy} onClick={()=>refreshRef.current()}><ArrowClockwise aria-hidden/></Control>
          </>:!phone && <UiButton disabled={busy} onClick={() => refreshRef.current()}>
            {t("workspaceTopics.refresh")}
          </UiButton>}
        </UiChipRow>
      }
      filters={phone ? <UiChipRow>{filterBar}{counts}</UiChipRow> : filterBar}
    >
      {!phone && counts}
          {teamView && native.withheld_evidence_count ? (
            <UiNotice>{t("mentions.native.withheld", { count: native.withheld_evidence_count })}</UiNotice>
          ) : null}
          {native.integrity_withheld_count ? (
            <UiNotice>{t("mentions.native.integrity", { count: native.integrity_withheld_count })}</UiNotice>
          ) : null}
      {!textAvailable ? (
        <UiNotice tone="error">{t("mentions.native.refreshRequired")}</UiNotice>
      ) : (
        <>
        {phone?<UiStack>
          {selectionActions}
          {pageError && <UiNotice tone="error">{pageError}</UiNotice>}
          {busy?<UiListeningSkeleton section="mentions" label={t("actions.loading")}/>:visibleRecords.length===0?
            <UiEmpty>{t("mentions.empty.title")}</UiEmpty>:
            cards}
          {data.total_count>0 && <UiPageRange total={data.total_count} count={visibleRecords.length}
            offset={data.page.offset} busy={busy}
            previous={data.page.offset>0 && cursorHistory.current.has(Math.max(0,data.page.offset-data.page.limit))?goBack:undefined}
            next={data.page.next_offset!=null?()=>void loadPage({offset:data.page.next_offset!}):undefined}/>}
        </UiStack>:<UiStack>
          <UiChipRow>
            {selectionActions}
            {selecting&&<Toggle disabled={!visibleRecords.length} label={allSelected?t("mentions.selectionClearAll"):t("mentions.selectionAll")}
              checked={allSelected} onChange={v=>setSelectedIds(v?visibleRecords.map(row=>row.subject_id):[])}/>}
            <Segments label={t("mentions.layout.label")} value={t(`mentions.layout.${layout}`)}
              items={[t("mentions.layout.cards"),t("mentions.layout.table")]}
              change={value=>setLayout(value===t("mentions.layout.table")?"table":"cards")}/>
            {layout==="table"&&teamView&&<Control aria-label={t("mentions.actions.columns")} onClick={()=>setShowColumns(true)}><Columns aria-hidden/></Control>}
            <UiButton onClick={()=>{setSelectedIds([]);setSelecting(!selecting);}}>{t(selecting?"mentions.doneSelecting":"mentions.selectRows")}</UiButton>
          </UiChipRow>
          {layout==="table"&&teamView&&<Overlay kind="sheet" open={showColumns} onOpenChange={setShowColumns} title={t("mentions.actions.columns")}>
            <UiStack>{allowedColumns.map((item,i)=>
              <div key={item.key} className="tw:flex tw:items-center tw:gap-2" onDragOver={e=>e.preventDefault()}
                onDrop={e=>{
                  const from=allowedColumns.findIndex(v=>v.key===e.dataTransfer.getData("application/x-column"));
                  if(from>=0)move(from,i);
                }}>
                <span draggable tabIndex={0} role="button" aria-label={t("mentions.columns.drag")+" "+t(`mentions.table.${item.key}`)}
                  onDragStart={e=>e.dataTransfer.setData("application/x-column",item.key)}
                  onKeyDown={e=>{
                    if(e.key==="ArrowUp"||e.key==="ArrowDown"){
                      e.preventDefault();move(i,Math.max(0,Math.min(allowedColumns.length-1,i+(e.key==="ArrowUp"?-1:1))));
                    }
                  }}><DotsSixVertical aria-hidden/></span>
                <Toggle disabled={item.locked} label={t(`mentions.table.${item.key}`)} checked={item.visible}
                  onChange={visible=>setColumns(list=>list.map(c=>c.key===item.key?{...c,visible}:c))}/>
              </div>)}</UiStack>
          </Overlay>}
          {pageError&&<UiNotice tone="error">{pageError}</UiNotice>}
            <UiReadingList preview={inlinePreview && selected && (
              <UiSheet>
                <UiSection title={t("mentions.native.excerpt")}>
                  <MentionExcerpt selected={selected} timeZone={data.filter.timezone} />
                </UiSection>
              </UiSheet>
            )}>
            <UiRefresh busy={busy} reserve="results">
              {visibleRecords.length === 0 && busy && layout === "table" ? (
                <UiPendingTable label={t("actions.loading")}
                  labels={tableColumns.map(key => t(`mentions.table.${key}`))} />
              ) : visibleRecords.length === 0 ? (
                <UiSection>
                  {busy ? (
                    <UiSkeleton label={t("actions.loading")} />
                  ) : (
                    <UiEmpty>
                      <strong>{t("mentions.empty.title")}</strong> {t("mentions.empty.body")}
                    </UiEmpty>
                  )}
                </UiSection>
              ) : layout === "table" ? (
                <UiTable compact
                  label={t("mentions.title")}
                  columns={tableColumns.map(key=>({label:t(`mentions.table.${key}`),
                    numeric:key==="engagement",
                    order:key==="published" ? (native.sort_direction==="asc" ? "ascending" : "descending") : undefined,
                    sort:key==="published" ? () => {
                      void loadPage({offset:0,fresh:true,sort:native.sort_direction==="asc"?"publishedDesc":"publishedAsc"});
                    } : undefined
                  }))}
                  rows={visibleRecords.map((record) => ({
                    key: record.subject_id,
                    onRowClick: () => activateRecord(record),
                    selected: selectedIds.includes(record.subject_id) || (inlinePreview && record.subject_id === selected?.subject_id),
                    cells: tableColumns.map((key) =>
                      key === "mention" ? (
                        <div key={key} className="ui-cell-preview"><UiChipRow>
                          {selecting&&choose(record)}
                          <UiButton variant="quiet" title={title(record)} onClick={()=>activateRecord(record)}>
                            <span className="tw:truncate">{title(record)}</span>
                          </UiButton>
                        </UiChipRow></div>
                      ) : key === "platform" ? (
                        <UiChipRow key={key}>
                          {record.platform ? <span title={pretty(record.platform)}><SignalSourceIcon platform={record.platform}/></span> : "—"}
                        </UiChipRow>
                      ) : key === "author" || key === "topics" ? (
                        <UiTableText key={key} value={key === "author" ? record.author : record.tags.map(tag=>tag.label).join(", ")} />
                      ) : key === "sentiment" ? t(`mentions.sentiment.${record.sentiment ?? "unclassified"}`)
                        : key === "engagement" ? formatCount(record.interaction_count)
                        : formatDate(record.occurred_at, data.filter.timezone, locale),
                    ),
                  }))}
                />
              ) : (
                <UiMentionGallery>
                  {cards}
                </UiMentionGallery>
              )}
            </UiRefresh>
            </UiReadingList>
            {data.total_count>0 && <UiPageRange total={data.total_count} count={visibleRecords.length} offset={data.page.offset} busy={busy}
              previous={data.page.offset>0 && cursorHistory.current.has(Math.max(0,data.page.offset-data.page.limit))?goBack:undefined}
              next={data.page.next_offset!=null?()=>void loadPage({offset:data.page.next_offset!}):undefined}/>}
          </UiStack>}
          {selected && !inlinePreview && (
            <Overlay
              title={t("mentions.native.excerpt")}
              kind="sheet"
              open
              onOpenChange={(open) => {
                if (!open) closeActiveRecord();
              }}
            >
              <MentionExcerpt selected={selected} timeZone={data.filter.timezone} />
            </Overlay>
          )}
        </>
      )}
    </UiPage>
  );


  function legacy(){
  return (
    <section className="signal-v2-mentions-page">
      {phone ? <UiPage title={t("mentions.title")} filters={
        <UiFilterBar><AdaptiveFilter label={t("filters.more")} value={t("filters.more")+" · "+activeFilterCount}>
          {(close) => <UiStack>
            <SignalAnalyticsFilter comparison={data.comparison} coverage={coverage} filter={data.filter}
              loading={loading || pageLoading} showComparison onApply={onApplyFilter}/>
            <UiButton onClick={()=>{close();onOpenControls();}}>{t("filters.more")}</UiButton>
          </UiStack>}
        </AdaptiveFilter></UiFilterBar>
      }>{null}</UiPage> : <SignalV2ModuleHeader
        controls={<UiFilterBar>
          <SignalAnalyticsFilter
            comparison={data.comparison}
            coverage={coverage}
            filter={data.filter}
            loading={loading || pageLoading}
            showComparison
            onApply={onApplyFilter}
          />
          <UiButton onClick={onOpenControls}>
            <Funnel size={15} />
            {t("filters.more")}
            {activeFilterCount > 0 ? <span>{activeFilterCount}</span> : null}
          </UiButton>
        </UiFilterBar>}
        icon={<ChatTeardropText size={20} weight="fill" />}
        subtitle={t("mentions.subtitle", { brand: brandName })}
        title={t("mentions.title")}
      />}

      <article
        aria-busy={loading || pageLoading}
        className={`signal-v2-mentions-index${loading || pageLoading ? " is-loading" : ""}`}
      >
        <header className="signal-v2-mentions-index__head">
          <div className="signal-v2-mentions-tabs" role="tablist">
            <UiButton variant="secondary" aria-selected="true" role="tab" type="button">
              {t("mentions.views.all")}
              <span>{formatCount(data.total_count)}</span>
            </UiButton>
          </div>
          <div className="signal-v2-mentions-index__summary">
            <span>{t("mentions.summary", { count: data.total_count })}</span>
          </div>
        </header>

        <div className="signal-v2-mentions-toolbar">
          {selectedIds.length > 0 ? (
            <MentionSelectionBar
              clearLabel={t("mentions.actions.clearSelection")}
              label={t("mentions.selection", { count: selectedIds.length })}
              onClear={() => setSelectedIds([])}
            >
              <UiButton onClick={() => void copySelectedLinks()} type="button">
                <Copy size={14} />{t("mentions.actions.copyLinks")}
              </UiButton>
              <UiButton onClick={exportSelection} type="button">
                <DownloadSimple size={14} />{t("mentions.actions.export")}
              </UiButton>
            </MentionSelectionBar>
          ) : (
            <>
              <MentionResourceSearch
                ariaLabel={t("mentions.search.label")}
                clearLabel={t("mentions.search.clear")}
                onChange={(nextSearch) => {
                  setSearch(nextSearch);
                  if (searchTimeoutRef.current != null) {
                    window.clearTimeout(searchTimeoutRef.current);
                  }
                  searchTimeoutRef.current = window.setTimeout(() => {
                    searchTimeoutRef.current = null;
                    void updateSearch(nextSearch);
                  }, 500);
                }}
                onClear={() => {
                  if (searchTimeoutRef.current != null) {
                    window.clearTimeout(searchTimeoutRef.current);
                    searchTimeoutRef.current = null;
                  }
                  setSearch("");
                  void updateSearch("");
                }}
                onSubmit={() => {
                  if (searchTimeoutRef.current != null) {
                    window.clearTimeout(searchTimeoutRef.current);
                    searchTimeoutRef.current = null;
                  }
                  void applySearch();
                }}
                placeholder={t("mentions.search.placeholder")}
                value={search}
              />
              {!phone && <div
                aria-label={t("mentions.layout.label")}
                className="signal-v2-mentions-layout"
                role="group"
              >
                <UiButton variant="quiet"
                  aria-label={t("mentions.layout.table")}
                  aria-pressed={layout === "table"}
                  onClick={() => setLayout("table")}
                  type="button"
                >
                  <ListBullets size={15} />
                </UiButton>
                <UiButton variant="quiet"
                  aria-label={t("mentions.layout.cards")}
                  aria-pressed={layout === "cards"}
                  onClick={() => setLayout("cards")}
                  type="button"
                >
                  <GridFour size={15} />
                </UiButton>
              </div>}
              <MentionResourceSort
                ariaLabel={t("mentions.sort.ariaLabel")}
                disabled={pageLoading}
                label={t("mentions.sort.label")}
                onChange={(key) => {
                  setSortKey(key);
                  void loadPage({ offset: 0, sort: key });
                }}
                options={MENTION_SORT_KEYS.map((key, index) => ({
                  groupStart: index > 1 && index % 2 === 0,
                  key,
                  label: t(`mentions.sort.${key}`)
                }))}
                value={sortKey}
              />
              <MentionResourceColumns
                columns={allowedColumns}
                getLabel={(key) => t(`mentions.table.${key}`)}
                labels={{
                  action: t("mentions.actions.columns"),
                  drag: t("mentions.columns.drag"),
                  hide: (column) => t("mentions.columns.hide", { column }),
                  manual: t("mentions.columns.manual"),
                  order: t("mentions.columns.order"),
                  required: t("mentions.columns.required"),
                  show: (column) => t("mentions.columns.show", { column }),
                  title: t("mentions.columns.title")
                }}
                onChange={setColumns}
              />
              <UiButton onClick={exportSelection} type="button">
                <DownloadSimple size={15} />{t("mentions.actions.export")}
              </UiButton>
            </>
          )}
          {loading || pageLoading ? (
            <span aria-live="polite" className="signal-v2-local-update" role="status">
              <SpinnerGap aria-hidden size={13} />
              {t("actions.loading")}
            </span>
          ) : null}
        </div>

        {pageError ? <p className="signal-v2-mentions-error">{pageError}</p> : null}

        <div className={`signal-v2-mentions-table-wrap signal-v2-mentions-table-wrap--${layout}`}>
          {layout === "table" ? (
            <MentionResourceTable
              columnLabel={(column) => t(`mentions.table.${column}`)}
              columns={tableColumns}
              onActivate={activateRecord}
              onTogglePage={() => {
                const pageIds = data.records.map((record) => record.subject_id);
                const pageSelected = pageIds.length > 0
                  && pageIds.every((id) => selectedIds.includes(id));
                setSelectedIds(pageSelected
                  ? selectedIds.filter((id) => !pageIds.includes(id))
                  : Array.from(new Set([...selectedIds, ...pageIds])));
              }}
              onToggleSelected={(record) => {
                const selected = selectedIds.includes(record.subject_id);
                setSelectedIds((current) => selected
                  ? current.filter((id) => id !== record.subject_id)
                  : [...current, record.subject_id]);
              }}
              records={visibleRecords}
              selectedIds={selectedIds}
              selectionLabels={{
                add: t("mentions.selectionAdd"),
                clearPage: t("mentions.selectionClearAll"),
                remove: t("mentions.selectionRemove"),
                selectPage: t("mentions.selectionAll")
              }}
            />
          ) : (
            <MentionCards

              activeRecord={activeRecord}
              columns={tableColumns}
              onActivate={activateRecord}
              onSelect={(record) => {
                const selected = selectedIds.includes(record.subject_id);
                setSelectedIds((current) => selected
                  ? current.filter((id) => id !== record.subject_id)
                  : [...current, record.subject_id]);
              }}
              records={visibleRecords}
              selectedIds={selectedIds}
            />
          )}
          {visibleRecords.length === 0 && !evidenceInvalidated ? (
            <div className="signal-v2-mentions-empty">
              <MagnifyingGlass size={22} />
              <strong>{t("mentions.empty.title")}</strong>
              <p>{t("mentions.empty.body")}</p>
            </div>
          ) : null}
          {showEmptyLoadingState
            ? layout === "table"
              ? <MentionsTableSkeleton columns={tableColumns.length + 1} />
              : <MentionsCardSkeleton />
            : null}
        </div>

        <MentionResourcePagination
          disabled={pageLoading || evidenceInvalidated}
          labels={{
            next: t("mentions.pagination.next"),
            perPage: t("mentions.pagination.perPage"),
            previous: t("mentions.pagination.previous")
          }}
          nextDisabled={data.page.next_offset == null}
          onNext={() => data.page.next_offset != null && void loadPage({
            offset: data.page.next_offset
          })}
          onPageSize={(size) => void loadPage({ limit: size, offset: 0 })}
          onPrevious={goBack}
          pageSize={data.page.limit}
          previousDisabled={data.page.offset === 0}
          rangeLabel={t("mentions.pagination.range", {
            start: pageStart,
            end: pageEnd,
            total: data.total_count
          })}
        />
      </article>

      {activeRecord && textAvailable ? (
        <SignalMentionDetailDrawer
          onClose={closeActiveRecord}
          record={activeRecord}

          variant="signal"
        />
      ) : null}
    </section>
  );
  }
}

/** The operator keeps the public facts and the separate provenance panel. */
export function MentionEvidence({record}:{record:SignalMentionRecordV1}){
 const t=useTranslations("SignalV2");
 const features=record.features.filter(isPublicMentionFeature);
 const facts=[
  [t("mentions.table.platform"),pretty(record.platform)],
  [t("mentions.table.role"),t(`mentions.roles.${record.conversation_role}`)],
  [t("mentions.detail.language"),record.language?.toUpperCase()||"—"],
  [t("mentions.detail.country"),record.country||"—"],
  [t("mentions.table.scope"),record.attribution.map(a=>a.label).join(" · ")||t("mentions.scope.unknown")],
  [t("mentions.table.engagement"),formatCount(record.interaction_count)],
  ...Object.entries(record.engagement).filter(([,v])=>Number.isFinite(Number(v))&&Number(v)>0).map(([k,v])=>[pretty(k),formatCount(Number(v))])
 ];
 return <UiStack>
  <UiDisclosure title={t("mentions.detail.metadata")}><UiProperties>{facts.map(([label,value],i)=><UiProperty key={i} label={label!}>{value}</UiProperty>)}</UiProperties></UiDisclosure>
  {record.tb_classification&&<UiDisclosure title={t("mentions.detail.tbEnrichment")}>{record.tb_classification.codings.map((c,i)=><UiChipRow key={i}>
  {c.polarity&&<UiTag>{t(`mentions.tb.polarity.${c.polarity}`)}</UiTag>}{c.layer&&t(`mentions.tb.layer.${c.layer}`)}{c.ambiguous&&t("mentions.tb.ambiguous")}{c.emergent_tags.join(" · ")}
  </UiChipRow>)}</UiDisclosure>}
  <UiDisclosure title={t("mentions.detail.enrichment")}>{record.tags.length?record.tags.map(tag=><UiChipRow key={tag.taxonomy_key+tag.term_key}>{tag.taxonomy_name}<UiTag>{tag.label}</UiTag></UiChipRow>):t("mentions.detail.noEnrichment")}</UiDisclosure>
  {features.length>0&&<UiDisclosure title={t("mentions.detail.attributes")}><UiProperties>{features.map(feature=><UiProperty label={pretty(feature.key)} key={feature.key}>{formatFeatureValue(feature.value,t("mentions.detail.present"))}</UiProperty>)}</UiProperties></UiDisclosure>}
  {record.entities.length>0&&<UiDisclosure title={t("mentions.detail.entities")}>{record.entities.map(e=><UiChipRow key={e.type+e.name}>{e.name} · {pretty(e.type)}</UiChipRow>)}</UiDisclosure>}
 </UiStack>
}

export function MentionExcerpt({selected,timeZone}:{selected:SignalMentionRecordV1;timeZone?:string}){
 const t=useTranslations("SignalV2"),locale=useLocale();
 return       <UiStack>
      {selected.title&&<strong>{signalDisplayTextV1(selected.title)}</strong>}
      <UiQuote platform={selected.platform} date={formatDateTime(selected.occurred_at,timeZone,locale)} href={selected.url} source={t("mentions.detail.openOriginal")}>{signalDisplayTextV1(selected.text_snippet||t("mentions.detail.noText"))}</UiQuote>
      </UiStack>
}

function MentionCards({
  activeRecord,
  columns,
  onActivate,
  onSelect,
  records,
  selectedIds,
  timeZone
}: {
  activeRecord: SignalMentionRecordV1 | null;
  columns: MentionColumn[];
  onActivate: (record: SignalMentionRecordV1) => void;
  onSelect: (record: SignalMentionRecordV1) => void;
  records: SignalMentionRecordV1[];
  selectedIds: string[];
  timeZone?: string;
}) {
  const t = useTranslations("SignalV2");
  const locale = useLocale();
  return (
    <div className="signal-v2-mention-cards">
      {records.map((record) => {
        const selected = selectedIds.includes(record.subject_id);
        return (
          <article
            aria-current={activeRecord?.subject_id === record.subject_id ? "true" : undefined}
            className="signal-v2-mention-card"
            key={record.subject_id}
            onClick={() => onActivate(record)}
          >
            <header>
              <span className="signal-v2-source-label">
                <SignalSourceIcon platform={record.platform} size={15} />
                {columns.includes("platform") ? pretty(record.platform) : t("mentions.card.mention")}
              </span>
              <UiButton variant="quiet"
                aria-label={selected ? t("mentions.selectionRemove") : t("mentions.selectionAdd")}
                onClick={(event) => {
                  event.stopPropagation();
                  onSelect(record);
                }}
                type="button"
              >
                {selected ? <Check size={12} weight="bold" /> : null}
              </UiButton>
            </header>
            <div className="signal-v2-mention-card__body">
              {record.title ? <strong>{signalDisplayTextV1(record.title)}</strong> : null}
              <p>{record.text_snippet ? signalDisplayTextV1(record.text_snippet) : t("mentions.detail.noText")}</p>
            </div>
            <div className="signal-v2-mention-card__meta">
              {columns.includes("scope") ? <AttributionBadge record={record} /> : null}
              {columns.includes("role")
                ? <span className="signal-v2-neutral-chip">{t(`mentions.roles.${record.conversation_role}`)}</span>
                : null}
              {columns.includes("sentiment") ? <MentionSentiment value={record.sentiment} /> : null}
              {columns.includes("published") ? <time>{formatDate(record.occurred_at, timeZone, timeZone ? locale : undefined)}</time> : null}
            </div>
            {columns.includes("context") ? <MentionContext record={record} /> : null}
            {columns.includes("engagement") ? (
              <footer>
                <span>{t("mentions.table.engagement")}</span>
                <strong>{formatCount(record.interaction_count)}</strong>
              </footer>
            ) : null}
          </article>
        );
      })}
    </div>
  );
}

export function SignalMentionDetailDrawer({
  footer,
  onClose,
  operatorAction,
  operatorContent,
  record,
  technicalContent,
  timeZone,
  variant = "signal"
}: {
  footer?: ReactNode;
  onClose: () => void;
  operatorAction?: {
    label: string;
    onClick: () => void;
  };
  operatorContent?: ReactNode;
  record: SignalMentionRecordV1;
  technicalContent?: ReactNode;
  timeZone?: string;
  variant?: "operator" | "signal" | "workspace";
}) {
  const t = useTranslations("SignalV2");
  const locale = useLocale();
  const engagement = Object.entries(record.engagement)
    .flatMap(([key, value]) => {
      const numeric = Number(value);
      return Number.isFinite(numeric) && numeric > 0 ? [{ key, value: numeric }] : [];
    })
    .sort((left, right) => right.value - left.value);
  const groupedTags = groupTags(record.tags);
  const visibleFeatures = record.features.filter(isPublicMentionFeature);
  const performanceSection = (
    <DetailSection key="performance" title={t("mentions.detail.performance")}>
      <dl className="signal-v2-mention-drawer__metrics">
        <div><dt>{t("mentions.table.engagement")}</dt><dd>{formatCount(record.interaction_count)}</dd></div>
        {engagement.map((item) => (
          <div key={item.key}><dt>{pretty(item.key)}</dt><dd>{formatCount(item.value)}</dd></div>
        ))}
      </dl>
    </DetailSection>
  );
  const scopeSection = (
    <DetailSection
      help={{
        body: t("mentions.helpers.scope.body"),
        process: t("mentions.helpers.scope.process"),
        title: t("mentions.helpers.scope.title")
      }}
      key="scope"
      title={t("mentions.detail.scope")}
    >
      <div className="signal-v2-mention-drawer__scope">
        <AttributionBadge record={record} />
        {record.attribution.length > 1 ? (
          <small>{t("mentions.scope.multiple", {
            scopes: record.attribution
              .map((item) => t(`mentions.scope.${item.scope}`))
              .filter((item, index, values) => values.indexOf(item) === index)
              .join(", ")
          })}</small>
        ) : null}
      </div>
    </DetailSection>
  );
  const tbSection = record.tb_classification ? (
    <DetailSection
      help={{
        body: t("mentions.helpers.tb.body"),
        process: t("mentions.helpers.tb.process"),
        title: t("mentions.helpers.tb.title")
      }}
      key="tb"
      title={t("mentions.detail.tbEnrichment")}
    >
      <div className="signal-v2-mention-drawer__tb">
        <div className="signal-v2-mention-drawer__tb-head">
          <strong>{t("mentions.tb.title")}</strong>
          <span>{t("mentions.tb.analysisApproved")}</span>
        </div>
        {record.tb_classification.codings.map((coding, index) => (
          <div className="signal-v2-mention-drawer__tb-coding" key={`${coding.finding_id ?? "coding"}:${index}`}>
            <div>
              <TbBadge coding={coding} />
              {coding.layer ? <span>{t(`mentions.tb.layer.${coding.layer}`)}</span> : null}
              {coding.ambiguous ? <span>{t("mentions.tb.ambiguous")}</span> : null}
            </div>
            {coding.emergent_tags.length > 0 ? (
              <div className="signal-v2-mention-drawer__tb-signals">
                <small>
                  <SignalMetricHelp
                    content={{
                      body: t("mentions.helpers.observedSignals.body"),
                      formula: t("mentions.helpers.observedSignals.process"),
                      title: t("mentions.helpers.observedSignals.title")
                    }}
                    label={t("mentions.tb.observedSignals")}
                  />
                </small>
                <ul>{coding.emergent_tags.map((tag) => <li key={tag}>{tag}</li>)}</ul>
              </div>
            ) : null}
          </div>
        ))}
      </div>
    </DetailSection>
  ) : null;
  const enrichmentSection = (
    <DetailSection
      help={{
        body: t("mentions.helpers.enrichment.body"),
        process: t("mentions.helpers.enrichment.process"),
        title: t("mentions.helpers.enrichment.title")
      }}
      key="enrichment"
      title={t("mentions.detail.enrichment")}
    >
      {groupedTags.length > 0 ? groupedTags.map(([taxonomy, tags]) => (
        <div className="signal-v2-mention-drawer__tag-group" key={taxonomy}>
          <strong>{pretty(taxonomy)}</strong>
          <div>{tags.map((tag) => <span key={tag.term_key}>{tag.label}</span>)}</div>
        </div>
      )) : <p className="signal-v2-mention-drawer__empty">{t("mentions.detail.noEnrichment")}</p>}
    </DetailSection>
  );
  const attributesSection = visibleFeatures.length > 0 ? (
    <DetailSection
      help={{
        body: t("mentions.helpers.attributes.body"),
        process: t("mentions.helpers.attributes.process"),
        title: t("mentions.helpers.attributes.title")
      }}
      key="attributes"
      title={t("mentions.detail.attributes")}
    >
      <div className="signal-v2-mention-drawer__features">
        {visibleFeatures.map((feature, index) => (
          <span key={`${feature.key}:${index}`}>
            <strong>{pretty(feature.key)}</strong>
            <small>{formatFeatureValue(feature.value, t("mentions.detail.present"))}</small>
          </span>
        ))}
      </div>
    </DetailSection>
  ) : null;
  const entitiesSection = record.entities.length > 0 ? (
    <DetailSection key="entities" title={t("mentions.detail.entities")}>
      <div className="signal-v2-mention-drawer__entities">
        {record.entities.map((entity) => (
          <span key={`${entity.type}:${entity.name}`}>
            <strong>{entity.name}</strong>
            <small>{pretty(entity.type)}</small>
          </span>
        ))}
      </div>
    </DetailSection>
  ) : null;
  const metadataSection = (
    <DetailSection key="metadata" title={t("mentions.detail.metadata")}>
      <dl className="signal-v2-mention-drawer__metadata">
        <div><dt>{t("mentions.table.platform")}</dt><dd>{pretty(record.platform)}</dd></div>
        <div><dt>{t("mentions.table.role")}</dt><dd>{t(`mentions.roles.${record.conversation_role}`)}</dd></div>
        <div><dt>{t("mentions.detail.language")}</dt><dd>{record.language?.toUpperCase() || "—"}</dd></div>
        <div><dt>{t("mentions.detail.country")}</dt><dd>{record.country || "—"}</dd></div>
      </dl>
    </DetailSection>
  );
  const signalSections = [performanceSection, scopeSection, tbSection, enrichmentSection, attributesSection, entitiesSection, metadataSection];
  const operatorSections = [tbSection, scopeSection, enrichmentSection, attributesSection, metadataSection, performanceSection, entitiesSection];

  return (
    <WorkspaceDrawer
      ariaLabel={t("mentions.detail.title")}
      bodyClassName="signal-v2-mention-drawer__content"
      closeLabel={t("mentions.detail.close")}
      eyebrow={(
        <span className="signal-v2-source-label">
          <SignalSourceIcon platform={record.platform} size={15} />
          {pretty(record.platform)}
        </span>
      )}
      layerClassName="signal-v2-mention-drawer-layer"
      onClose={onClose}
      panelClassName="signal-v2-mention-drawer"
      scrimClassName="signal-v2-mention-drawer-scrim"
      title={t(variant === "workspace" ? "mentions.native.excerpt" : "mentions.detail.title")}
      footer={footer}
    >
          <section className="signal-v2-mention-drawer__verbatim">
            {variant !== "workspace" ? <div>
              <span className="signal-v2-neutral-chip">{t(`mentions.roles.${record.conversation_role}`)}</span>
              <MentionSentiment value={record.sentiment} />
            </div> : null}
            {record.title ? <h2 className="ui-section-title">{signalDisplayTextV1(record.title)}</h2> : null}
            <p>{record.text_snippet ? signalDisplayTextV1(record.text_snippet) : t("mentions.detail.noText")}</p>
            <small>{formatDateTime(record.occurred_at, timeZone, locale)}</small>
            {record.url || operatorAction ? (
              <div className="signal-v2-mention-drawer__verbatim-actions">
                {record.url ? (
                  <a href={record.url} rel="noreferrer" target="_blank">
                    {t("mentions.detail.openOriginal")}<ArrowSquareOut size={14} />
                  </a>
                ) : null}
                {operatorAction ? (
                  <UiButton onClick={operatorAction.onClick} type="button">
                    {operatorAction.label}<ArrowRight size={14} />
                  </UiButton>
                ) : null}
              </div>
            ) : null}
          </section>

          {operatorContent}
          {variant === "workspace" ? null : (variant === "operator" ? operatorSections : signalSections).filter(Boolean)}
          {technicalContent}
    </WorkspaceDrawer>
  );
}

function DetailSection({
  children,
  help,
  title
}: {
  children: ReactNode;
  help?: { body: string; process: string; title: string };
  title: string;
}) {
  return (
    <section className="signal-v2-mention-drawer__section">
      <div className="signal-v2-mention-drawer__section-title">
        <h3 className="ui-card-title">
          {help ? (
            <SignalMetricHelp
              content={{
                body: help.body,
                formula: help.process,
                title: help.title
              }}
              label={title}
            />
          ) : title}
        </h3>
      </div>
      {children}
    </section>
  );
}

function TbBadge({ coding }: { coding: MentionTbCoding }) {
  const t = useTranslations("SignalV2");
  const polarity = coding.polarity ?? "mixed";
  return (
    <span className={`signal-v2-tb-badge signal-v2-tb-badge--${polarity}`}>
      {t(`mentions.tb.polarity.${polarity}`)}
    </span>
  );
}

function MentionsCardSkeleton() {
  return (
    <div className="signal-v2-mention-cards-skeleton" role="status">
      {Array.from({ length: 10 }, (_, index) => (
        <article key={index}>
          <header><span /><i /></header>
          <strong />
          <div><i /><i /><i /></div>
          <small />
          <footer><i /><span /></footer>
        </article>
      ))}
    </div>
  );
}

function selectionFromData(data: SignalMentionsViewData, searchQuery: string): SignalAnalyticsFilterSelection {
  return {
    start: data.filter.date_range.start,
    end: data.filter.date_range.end,
    comparisonMode: data.comparison.mode,
    ...(data.comparison.mode === "custom" && data.comparison.date_range
      ? {
          comparisonStart: data.comparison.date_range.start,
          comparisonEnd: data.comparison.date_range.end
        }
      : {}),
    dimensions: data.filter.dimensions,
    searchQuery
  };
}

/**
 * The line that says why the list's total can differ from Monitoring and Topics, or null when it does not. A brand
 * served from a map is classified, so nothing is «pending»: read for all its content the list also holds advertising
 * and hashtag-only posts; read for one segment it counts what the other pages count. Any other brand keeps its line.
 */
export function signalMentionsTotalNoteV1(native: Pick<SignalNativeMentionsMetadata, "served_from_map" | "filters"> & { classification_state?: string }):
  "allContent" | "pendingTopics" | "unassigned" | null {
  if (native.served_from_map) return !native.filters.conversation_segment || native.filters.conversation_segment === "all" ? "allContent" : null;
  return native.classification_state === "pending" ? "pendingTopics" : "unassigned";
}

export function nativeMentionQueryParams(data: SignalMentionsViewData, overrides?: Partial<SignalNativeMentionsMetadata["filters"]>) {
  const filter = { ...data.native!.filters, ...overrides };
  const params = new URLSearchParams({ view: "all_conversations", sort: "published", direction: data.native!.sort_direction });
  if (filter.date_from) params.set("start", filter.date_from);
  if (filter.date_to) params.set("end", filter.date_to);
  if (filter.sentiment) params.set("sentiment",filter.sentiment);
  if (filter.topic) params.set("topic",filter.topic);
  if (filter.author) params.set("author",filter.author);
  if (filter.language) params.set("language",filter.language);
  if (filter.search_query) params.set("q", filter.search_query);
  if (filter.conversation_segment) params.set("conversation_segment", filter.conversation_segment);
  for (const platform of filter.platforms) params.append("platform", platform);
  if (filter.country_choice) params.set("country", filter.country_choice);
  if (filter.focus_choice && filter.focus_choice !== "default") params.set("focus", filter.focus_choice);
  return params;
}

function mentionQueryParams(data: SignalMentionsViewData) {
  const params = new URLSearchParams({
    start: data.filter.date_range.start,
    end: data.filter.date_range.end,
    timezone: data.filter.timezone,
    granularity: data.filter.granularity,
    compare: data.comparison.mode
  });
  if (data.filter.search_query) params.set("q", data.filter.search_query);
  if (data.comparison.mode === "custom" && data.comparison.date_range) {
    params.set("compareStart", data.comparison.date_range.start);
    params.set("compareEnd", data.comparison.date_range.end);
  }
  for (const [dimension, values] of Object.entries(data.filter.dimensions)) {
    for (const value of values ?? []) params.append(`dimension.${dimension}`, value);
  }
  return params;
}

function mentionSortParams(sort: MentionSortKey): {
  field: "published" | "platform" | "conversation_role" | "engagement";
  direction: "asc" | "desc";
} {
  if (sort === "publishedAsc") return { field: "published", direction: "asc" };
  if (sort === "platformAsc") return { field: "platform", direction: "asc" };
  if (sort === "platformDesc") return { field: "platform", direction: "desc" };
  if (sort === "roleAsc") return { field: "conversation_role", direction: "asc" };
  if (sort === "roleDesc") return { field: "conversation_role", direction: "desc" };
  if (sort === "engagementAsc") return { field: "engagement", direction: "asc" };
  if (sort === "engagementDesc") return { field: "engagement", direction: "desc" };
  return { field: "published", direction: "desc" };
}

function groupTags(tags: SignalMentionRecordV1["tags"]) {
  const groups = new Map<string, SignalMentionRecordV1["tags"]>();
  for (const tag of tags) {
    const values = groups.get(tag.taxonomy_name) ?? [];
    values.push(tag);
    groups.set(tag.taxonomy_name, values);
  }
  return [...groups.entries()];
}

function formatDate(value: string, timeZone?: string, locale?: string) {
  if (!value || !Number.isFinite(Date.parse(value))) return "—";
  return new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", year: "numeric", timeZone }).format(new Date(value));
}

function formatDateTime(value: string, timeZone?: string, locale?: string) {
  if (!value || !Number.isFinite(Date.parse(value))) return "—";
  return new Intl.DateTimeFormat(locale, {
    dateStyle: "long",
    timeStyle: "short", timeZone
  }).format(new Date(value));
}

function csvCell(value: string) {
  return `"${value.replaceAll('"', '""')}"`;
}

function formatFeatureValue(value: unknown, fallback: string) {
  if (value == null || value === true) return fallback;
  if (typeof value === "number") {
    return new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(value);
  }
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.map((item) => String(item)).join(", ");
  return fallback;
}

function isPublicMentionFeature(feature: SignalMentionRecordV1["features"][number]) {
  const key = feature.key.toLowerCase();
  return key !== "mention_operational_context"
    && key !== "tb_coding"
    && !key.startsWith("signal_taxonomy_classification");
}

"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { SignalReviewedTopics } from "./SignalListeningMap";
import { readSelection } from "./topic-filters";
import { RouteRequest, useRouteRequest } from "../ui/useRouteRequest";
import { BrandQuestions, type AskBrand } from "./BrandQuestions";
import { sentimentArc } from "./SignalTopicChartOptions";
import { SignalListeningMetrics } from "./SignalListeningMetrics";
import { signalDisplayTextV1 } from "./signal-display-text";
import { formatSignalEvidenceDateV1 } from "./signal-evidence-date";
import { ListeningFilters,SignalMentionAttributeFilters } from "./SignalMentionAttributeFilters";
import { listeningCut, setSignalMentionAttributeParamsV1, signalCountryChoiceV1, signalFocusChoiceV1 } from "./signal-mention-attribute-choice";
import { localizedSignalTopic } from "./signal-topic-localization";
import type { SignalWorkspaceTopicReadBundleV1 } from "@noisia/db";

import Link from "next/link";
import dynamic from "next/dynamic";
import { createTranslator, useLocale, useTranslations } from "next-intl";
import {
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  CaretDown,
  Database,
  FileText,
  Funnel,
  Gauge,
  List,
  ListMagnifyingGlass,
  MagnifyingGlass,
  Pulse,
  SlidersHorizontal,
  Sparkle,
  SpinnerGap,
  Target,
  Warning
} from "@phosphor-icons/react";
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { EChartsCoreOption } from "echarts/core";
import type {
  SignalComparisonV1,
  SignalFilterV1,
  SignalTopicsNarrativesOverviewV1,
  SignalWorkspaceOverviewV1
} from "@noisia/query-engine";

import type {
  BrandMonitoringBreakdown,
  BrandMonitoringHighlight,
  BrandMonitoringThreadDriver,
  SignalBrandMonitoringV1
} from "@/lib/signal-v2/brand-monitoring";
import type { SignalWorkspaceOption } from "@/lib/data-os/signal-workspace";
import type { SignalMentionRecordV1 } from "@/lib/data-os/signal-workspace-serving";
import { releaseMovements, type SignalStrategicStudyNavigationItem } from "@/lib/signal-v2/workspace-navigation";
import type { SignalTriggersBarriersOverviewV2 } from "@/lib/data-os/signal-triggers-barriers-serving";
import type { SignalClientSettingsV1 } from "@/lib/data-os/signal-client-settings";
import { buildNativeSignalMonitoringV1, isNativeSignalTopicsOverviewV1 } from "@/lib/data-os/signal-workspace-monitoring-native";
import {
  SignalAnalyticsFilter,
  type SignalAnalyticsFilterSelection
} from "@/components/signal-v2/SignalAnalyticsFilter";
import {UiPage, UiRefresh, UiCardHeader, Card, translatedHelp, type MetricHelpContent} from "../ui/primitives/surfaces";
import { monitoringCalendar } from "../../lib/signal-v2/monitoring-calendar";
import { UiTextInput } from "../ui/UiField";
import { UiButton, UiIconButton } from "../ui/UiButton";
import { UiSection, UiSheet } from "../ui/UiSheet";
import { RouteLoadingStatus } from "../workspace/RouteLoadingStatus";
import { UiTable, UiReadingList } from "../ui/UiTable";
import { UiHelp } from "../ui/primitives/surfaces";
import { UiEmpty, UiSkeleton } from "../ui/UiEmpty";
import { UiListeningSkeleton } from "../ui/UiListeningSkeleton";
import { UiNotice } from "../ui/UiFeedback";
import type { MonitoringAvailability } from "../../lib/data-os/signal-consumer-signal-reader";
import {UiChart, isolatedSymbols, chartSeries} from "../ui/UiChart";
import { UiEvidenceRow } from "../ui/UiAnalytics";
import { UiTag } from "../ui/UiTag";
import {UiMetric} from "../ui/UiMetric";
import {UiFilterBar, AdaptiveFilter} from "../ui/UiFilterBar";
import {UiPeriodEditor,listeningLabel} from "../ui/UiPeriod";
import {Button} from "../ui/primitives/button";
import {Segments} from "../ui/primitives/inputs";
import tokens from "../../../../../packages/ui-tokens/tokens.json";
import { SignalDataScopeFilter } from "@/components/signal-v2/SignalDataScopeFilter";
import { SignalFilterControls } from "@/components/signal-v2/SignalFilterControls";
import { TopicDashboardPage } from "./TopicDashboardPage";
import { SignalMapMentions } from "./SignalMapMentions";
import type { SignalMentionsViewData } from "@/components/signal-v2/SignalV2Mentions";
import { MonthlyInsightCarousel } from "@/components/signal-v2/MonthlyInsightCarousel";
import { useNativeMonitoringInsights } from "@/components/signal-v2/useNativeMonitoringInsights";
import { NativeMonitoringInsightControls } from "@/components/signal-v2/NativeMonitoringInsightControls";
import { SignalV2ModuleHeader } from "@/components/signal-v2/SignalV2ModuleHeader";
import { SignalV2Settings } from "@/components/signal-v2/SignalV2Settings";
import { UiDashboardGrid } from "@/components/ui/UiMetric";
import { UiLinkButton } from "@/components/ui/UiButton";
import { StudyActions } from "@/components/brands/StudyActions";
import { SignalFinishedStudies } from "./SignalFinishedStudies";
import { SignalAppShellContext } from "@/components/signal-v2/SignalAppShellContext";
import { ListeningPreviewSwitch } from "./ListeningPreviewSwitch";
import { UiSectionTitleProvider } from "@/components/ui/UiPageTitle";
import { listeningPeriod, type ListeningBounds } from "@/lib/navigation/listening-period";
import { UiTopbar } from "@/components/ui/UiNavigation";
import { AppSidebar,AccountLanguage } from "@/components/workspace/AppSidebar";
import { UiBrandTabs } from "../ui/UiProcess";
import { appBrandPath, type AppBrandSectionKey } from "@/lib/navigation/app-navigation";
import {
  appBrandWorkspaceRoutes,
  isSignalWorkspaceStudyPathname,
  signalWorkspaceModuleFromPathname,
  signalWorkspaceModuleHref,
  signalWorkspaceRoutes
} from "@/lib/signal-v2/workspace-routes";
import { SignalV2ModuleSkeleton } from "@/components/signal-v2/SignalV2RouteSkeleton";
import {
  WorkspaceGlobalSidebar,
  WorkspaceAccount,
  WorkspaceMain,
  WorkspaceNavLink,
  WorkspaceProductBrand,
  WorkspaceSearchTrigger,
  WorkspaceOverlay,
  WorkspaceShell,
  WorkspaceSkipLink,
  WorkspaceTopbar,
  WorkspaceTopbarActions
} from "@/components/workspace/WorkspaceShell";

// Next can stream the fallback and the resolved chunk into the same HTML.
// Only the resolved page owns a heading. A real navigation still has its own title.
export function ModuleChunkPending({ section }: { section: "topics" | "mentions" | "study" }) {
  const t=useTranslations("App");
  if (section === "study") return <UiSheet>
    <UiSection><UiSkeleton label={t("pending.study")} lines={2}/></UiSection>
    <UiSection><UiSkeleton lines={5}/></UiSection>
    <UiSection><UiSkeleton lines={5}/></UiSection>
  </UiSheet>;
  return <UiListeningSkeleton label={t(`pending.${section}`)} section={section}/>;
}

const loadSignalV2WorkspaceTopics = () => import("@/components/signal-v2/SignalV2WorkspaceTopics");
const SignalV2WorkspaceStudy = dynamic(() => loadSignalV2WorkspaceTopics().then(module => module.SignalV2WorkspaceTopics), { loading: () => <ModuleChunkPending section="study"/> });
const SignalV2WorkspaceTopics = dynamic(() => loadSignalV2WorkspaceTopics().then(module => module.SignalV2WorkspaceTopics), { loading: () => <ModuleChunkPending section="topics"/> });
const loadSignalV2Mentions = () => import("@/components/signal-v2/SignalV2Mentions");
const loadSignalV2TopicsNarratives = () => import("@/components/signal-v2/SignalV2TopicsNarratives");
const loadSignalV2TriggersBarriers = () => import("@/components/signal-v2/SignalV2TriggersBarriers");
const SignalV2Mentions = dynamic(
  () => loadSignalV2Mentions().then((module) => module.SignalV2Mentions),
  { loading: () => <ModuleChunkPending section="mentions"/> }
);
const SignalV2TopicsNarratives = dynamic(
  () => loadSignalV2TopicsNarratives().then((module) => module.SignalV2TopicsNarratives),
  { loading: () => <ModuleChunkPending section="topics"/> }
);
const SignalV2TriggersBarriers = dynamic(
  () => loadSignalV2TriggersBarriers().then((module) => module.SignalV2TriggersBarriers),
  {
    loading: () => <ModuleChunkPending section="study"/>
  }
);

type Audience={networks:string[];language:string;author:string};
function audienceParams(params:URLSearchParams,value:Audience) {
  value.networks.forEach(n=>params.append("network",n));
  if(value.author)params.set("author",value.author);
  if(value.language)params.set("language",value.language);
}

export function nativeWorkspaceNavigationQueryV1(filters: {
  date_from?: string | null;
  date_to?: string | null;
  conversation_segment?: "all" | "conversation" | "advertising" | "hashtags";
  countries?: string[]; category_focus?: string[];
} | undefined, target: SignalStandardModule): URLSearchParams {
  const query = new URLSearchParams();
  if (filters?.date_from) query.set("date_from", filters.date_from);
  if (filters?.date_to) query.set("date_to", filters.date_to);
  if ((target === "monitoring" || target === "topics" || target === "mentions") && filters?.conversation_segment) {
    query.set("conversation_segment", filters.conversation_segment);
  }
  // The country and the relevance a page was read with go with the person to the next module that can filter by them.
  if (filters && (target === "monitoring" || target === "topics" || target === "mentions")) setSignalMentionAttributeParamsV1(query, filters);
  return query;
}

const GRID=tokens.color.line,TEXT=tokens.color.text,MUTED=tokens.color.muted;
type ConversationMetric = "mentions" | "conversations" | "root_posts" | "comments";
type SignalStandardModule = "monitoring" | "mentions" | "topics";
type SignalWorkspaceModule = SignalStandardModule | "settings" | "study";
type SignalWorkspaceModulePayload = (
  SignalBrandMonitoringV1
  | SignalMentionsViewData
  | SignalTopicsNarrativesOverviewV1
  | SignalWorkspaceOverviewV1
  | SignalTriggersBarriersOverviewV2
);
export function SignalV2BrandMonitoring({
  activeModule,
  activeStudy,
  brandName,
  canRefreshInsights,
  brandRoute,
  calendar,
  deferredInitialModule,
  emptyWorkspace = false,
  emptyWorkspaceReason = "source_missing",
  initialData,
  initialMention,
  initialMentions,
  initialNativeMentionsUnavailable = false,
  initialSettings,
  initialTopicsNarratives,
  initialNativeTopicBundle = null,
  initialTriggersBarriers,
  legacyOutputId,
  askBrand,
  questionNotice,
  nativeInsightsWorkspaceId = null,
  coverageHelp,
  manageTopicsHref,
  strategicStudies,
  userName, userEmail,
  workspaceOptions,
  workspaceSubjectId,
  viewKey = "brand"
}: {
  activeModule: "monitoring" | "mentions" | "topics" | "settings" | "study";
  activeStudy: SignalStrategicStudyNavigationItem | null;
  brandName: string;
  canRefreshInsights: boolean;
  brandRoute?: string;
  calendar?: ListeningBounds|null;
  deferredInitialModule?: SignalStandardModule;
  emptyWorkspace?: boolean;
  emptyWorkspaceReason?: "source_missing" | "population_unavailable" | "empty_result";
  initialData: SignalBrandMonitoringV1;
  initialMention: SignalMentionRecordV1 | null;
  initialMentions: SignalMentionsViewData | null;
  initialNativeMentionsUnavailable?: boolean;
  initialSettings: SignalClientSettingsV1 | null;
  initialNativeTopicBundle?: SignalWorkspaceTopicReadBundleV1 | null;
  initialTopicsNarratives: SignalTopicsNarrativesOverviewV1 | SignalWorkspaceOverviewV1 | null;
  initialTriggersBarriers: SignalTriggersBarriersOverviewV2 | null;
  legacyOutputId: string | null;
  askBrand?: AskBrand;
  questionNotice?: React.ReactNode;
  nativeInsightsWorkspaceId?: string | null;
  coverageHelp?: { structure: string; attention: string; sentiment: string };
  manageTopicsHref: string | null;
  strategicStudies: SignalStrategicStudyNavigationItem[];
  userName: string;
  userEmail?: string | null;
  workspaceOptions: SignalWorkspaceOption[];
  workspaceSubjectId: string;
  viewKey?: "brand" | "competition" | "category" | "all-governed" | "all_conversations";
}) {
  const controls=useTranslations("Controls");
  const periodLabel=controls("period");
  const t = useTranslations("SignalV2");
  const locale = useLocale();
  const coverageText = useMemo(() => coverageHelp && createTranslator({ locale, messages: coverageHelp }), [locale, coverageHelp]);
  const [data, setData] = useState(initialData);
  const navLabels = useTranslations("App.nav.brand");
  const studyPages = useTranslations("StudyPages");
  const appShell = useContext(SignalAppShellContext);
  const appBrandSlug = brandRoute ?? appShell?.brandSlug ?? null;
  /** In the single app a client is told apart by the navigation the server built; outside it nothing changes. */
  const teamView = !appShell || appShell.navigation.audience === "team";
  const routes = useMemo(() => (
    appBrandSlug ? appBrandWorkspaceRoutes(appBrandSlug) : signalWorkspaceRoutes(data.workspace.slug)
  ), [appBrandSlug, data.workspace.slug]);
  const [mentionsData, setMentionsData] = useState(initialMentions);
  const [nativeMentionsUnavailable, setNativeMentionsUnavailable] = useState(initialNativeMentionsUnavailable);
  const hasNativeMentions = Boolean(mentionsData?.native);
  const [topicsNarrativesData, setTopicsNarrativesData] = useState(initialTopicsNarratives);
  const [nativeTopicBundle, setNativeTopicBundle] = useState(initialNativeTopicBundle);
  const [triggersBarriersData, setTriggersBarriersData] = useState(initialTriggersBarriers);
  const [currentStudy, setCurrentStudy] = useState(activeStudy);
  const [mapQuery, setMapQuery] = useState<string | null>(null);
  const [currentModule, setCurrentModule] = useState<SignalWorkspaceModule>(
    activeStudy ? "study" : activeModule
  );
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [workspaceMenuOpen, setWorkspaceMenuOpen] = useState(false);
  const [phone,setPhone]=useState(false);
  useEffect(()=>{
    const media=window.matchMedia?.("(max-width: 767px)");
    if (!media) return;
    const sync=()=>setPhone(media.matches);
    sync();media.addEventListener?.("change",sync);
    return ()=>media.removeEventListener?.("change",sync);
  },[]);
  const audience=topicsNarrativesData?.contract_version==="signal-workspace-topics-serving-v1" ? (topicsNarrativesData.filters as {audience?:Audience}).audience : undefined;
  const [controlsOpen, setControlsOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [pendingModule, setPendingModule] = useState<SignalStandardModule | "study" | null>(null);
  const [showPendingModuleBody, setShowPendingModuleBody] = useState(false);
  const [contentArriving, setContentArriving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [initialModuleState, setInitialModuleState] = useState<"pending" | "failed" | "complete">(
    deferredInitialModule ? "pending" : "complete"
  );
  const [conversationMetric, setConversationMetric] = useState<ConversationMetric>("mentions");
  const [insightRunState, setInsightRunState] = useState<
    "idle" | "queued" | "running" | "completed" | "failed"
  >("idle");
  const [insightRunError, setInsightRunError] = useState<string | null>(null);
  const nativeInsights = useNativeMonitoringInsights(nativeInsightsWorkspaceId,
    currentModule === "monitoring" && initialModuleState === "complete", t("monthlyInsights.refresh.error"),
    topicsNarrativesData?.contract_version === "signal-workspace-topics-serving-v1"
      ? topicsNarrativesData.filters.conversation_segment ?? "conversation" : "conversation", locale === "en-US" ? "en-US" : "es-MX");
  const searchRef = useRef<HTMLInputElement>(null);
  const workspaceMenuRef = useRef<HTMLDivElement>(null);
  const moduleCacheRef = useRef(new Map<string, SignalWorkspaceModulePayload>());
  const filterRequestRef = useRef<RouteRequest | null>(null);
  useRouteRequest(filterRequestRef);
  const filterSequenceRef = useRef(0);
  const navigationRequestRef = useRef<RouteRequest | null>(null);
  useRouteRequest(navigationRequestRef);
  const navigationSequenceRef = useRef(0);
  const failedNavigationRef = useRef<{ target: SignalStandardModule; query: string }
    | { target: "study"; study: SignalStrategicStudyNavigationItem } | null>(null);
  const contentArrivalTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!appShell && (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setSearchOpen(true);
      }
      if (event.key === "Escape") {
        setSearchOpen(false);
        setSidebarOpen(false);
        setWorkspaceMenuOpen(false);
        setControlsOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [appShell]);

  useEffect(() => {
    if (searchOpen) window.setTimeout(() => searchRef.current?.focus(), 0);
  }, [searchOpen]);

  useEffect(() => {
    if (!workspaceMenuOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!workspaceMenuRef.current?.contains(event.target as Node)) {
        setWorkspaceMenuOpen(false);
      }
    };
    window.addEventListener("pointerdown", onPointerDown);
    return () => window.removeEventListener("pointerdown", onPointerDown);
  }, [workspaceMenuOpen]);

  useEffect(() => {
    // Deliverables is the study page without a study chosen: its address is not one of the three modules, so it is
    // recognised here. Read as «monitoring», the page drew Monitoring over data that was read for the studies.
    setCurrentModule(activeStudy || activeModule === "study" && isSignalWorkspaceStudyPathname(window.location.pathname)
      ? "study" : signalWorkspaceModuleFromPathname(window.location.pathname));
    setCurrentStudy(activeStudy);
    setTriggersBarriersData(initialTriggersBarriers);
    setPendingModule(null);
  }, [activeModule, activeStudy, initialTriggersBarriers]);

  useEffect(() => {
    setShowPendingModuleBody(false);
    if (!pendingModule || pendingModule === currentModule && initialModuleState === "complete") return;
    const timer = window.setTimeout(() => setShowPendingModuleBody(true), 200);
    return () => window.clearTimeout(timer);
  }, [currentModule, initialModuleState, pendingModule]);

  useEffect(() => () => {
    filterRequestRef.current?.abort();
    navigationRequestRef.current?.abort();
    if (contentArrivalTimerRef.current != null) {
      window.clearTimeout(contentArrivalTimerRef.current);
    }
  }, []);

  const beginContentArrival = useCallback(() => {
    if (contentArrivalTimerRef.current != null) {
      window.clearTimeout(contentArrivalTimerRef.current);
    }
    setContentArriving(true);
    contentArrivalTimerRef.current = window.setTimeout(() => {
      setContentArriving(false);
      contentArrivalTimerRef.current = null;
    }, 170);
  }, []);

  const applyModulePayload = useCallback((
    target: SignalWorkspaceModule,
    payload: SignalWorkspaceModulePayload
  ) => {
    beginContentArrival();
    if (target === "study" && payload.contract_version === "signal-workspace-topics-serving-v1") {
      setTopicsNarrativesData(payload as SignalWorkspaceOverviewV1); setCurrentStudy(null); return;
    }
    if (target === "study") {
      const studyPayload = payload as SignalTriggersBarriersOverviewV2;
      setTriggersBarriersData(studyPayload);
      setCurrentStudy(
        strategicStudies.find((study) => study.id === studyPayload.study.id) ?? null
      );
      return;
    }
    setCurrentStudy(null);
    if (target === "mentions") {
      const mentions = payload as SignalMentionsViewData;
      setNativeMentionsUnavailable(false);
      if (mentions.native) {
        setTopicsNarrativesData(current => current?.contract_version === "signal-workspace-topics-serving-v1"
          && current.generation_id !== mentions.native!.generation_id ? { ...current, is_current: false } : current);
      }
      setMentionsData(mentions);
      setData((current) => ({
        ...current,
        filter: mentions.filter,
        comparison: mentions.comparison
      }));
      return;
    }
    if ((target === "monitoring" || target === "topics") && payload.contract_version === "signal-workspace-topics-serving-v1") {
      setMentionsData(current => current?.native && current.native.generation_id !== payload.generation_id
        ? { ...current, records: [], record: null, native: { ...current.native, is_current: false } } : current);
      setTopicsNarrativesData(payload);
      if (target === "monitoring") setData(current => buildNativeSignalMonitoringV1(current, payload));
      const start = payload.filters.date_from ?? payload.available_dates.date_from;
      const end = payload.filters.date_to ?? payload.available_dates.date_to;
      if (target !== "monitoring" && start && end) setData(current => ({ ...current, filter: { ...current.filter,
        date_range: { start, end }, timezone: data.workspace.timezone, granularity: "day", dimensions: {}, search_query: undefined },
        comparison: { ...current.comparison, mode: "none", date_range: null },
        coverage: { date_from: payload.available_dates.date_from, date_through: payload.available_dates.date_to, mentions: payload.denominator } }));
      return;
    }
    if (target === "topics") {
      setTopicsNarrativesData(payload as SignalTopicsNarrativesOverviewV1 | SignalWorkspaceOverviewV1);
      return;
    }
    setData(payload as SignalBrandMonitoringV1);
  }, [beginContentArrival, data.workspace.timezone, strategicStudies]);

  const updateMentionsData = useCallback((next: SignalMentionsViewData) => {
    beginContentArrival();
    setMentionsData(next);
    setData(current => ({ ...current, filter: next.filter, comparison: next.comparison,
      ...(next.native ? { coverage: { date_from: next.native.available_dates.date_from,
        date_through: next.native.available_dates.date_to, mentions: next.native.metric_denominator ?? next.total_count } } : {}) }));
  }, [beginContentArrival]);

  const invalidateNativeTopicEvidence = useCallback(() => {
    setMentionsData(current => current?.native ? { ...current, records: [], record: null,
      native: { ...current.native, is_current: false } } : current);
    setTopicsNarrativesData(current => current?.contract_version === "signal-workspace-topics-serving-v1"
      ? { ...current, is_current: false } : current);
    for (const [key, value] of moduleCacheRef.current) {
      if (value.contract_version === "signal-workspace-topics-serving-v1" || "native" in value) moduleCacheRef.current.delete(key);
    }
  }, []);

  useEffect(() => {
    if (viewKey !== "all_conversations" && !hasNativeMentions) return;
    const clear = () => {
      navigationSequenceRef.current++; navigationRequestRef.current?.abort();
      filterSequenceRef.current++; filterRequestRef.current?.abort();
      flushSync(invalidateNativeTopicEvidence);
    };
    window.addEventListener("pagehide", clear);
    return () => window.removeEventListener("pagehide", clear);
  }, [viewKey, hasNativeMentions, invalidateNativeTopicEvidence]);

  const readNativeTopics = useCallback(async (selection?: SignalAnalyticsFilterSelection, segment?: "all" | "conversation" | "advertising" | "hashtags",
    attributeChoice?: { country?: string; focus?: string; audience?: Audience }) => {
    if (topicsNarrativesData?.contract_version !== "signal-workspace-topics-serving-v1"
      || !["monitoring", "topics", "study"].includes(currentModule) || pendingModule) return false;
    if (routes.kind === "app" && window.location.pathname !== routes[currentModule]) return false;
    filterRequestRef.current?.abort(); const controller = new RouteRequest(); filterRequestRef.current = controller;
    const ticket = ++filterSequenceRef.current; setLoading(true); setError(null);
    const params = new URLSearchParams({ view: "all_conversations", timezone: data.workspace.timezone, granularity: "day", compare: "none" });
    const conversationSegment = segment ?? topicsNarrativesData.filters.conversation_segment;
    if (conversationSegment) params.set("conversation_segment", conversationSegment);
    setSignalMentionAttributeParamsV1(params, topicsNarrativesData.filters, attributeChoice);
    const audience=attributeChoice?.audience??(topicsNarrativesData.filters as {audience?:Audience}).audience;
    if(currentModule==="monitoring"&&audience) audienceParams(params,audience);
    const from = selection?.start ?? topicsNarrativesData.filters.date_from;
    const to = selection?.end ?? topicsNarrativesData.filters.date_to;
    if (from) params.set("date_from", from); if (to) params.set("date_to", to);
    const requestParams = new URLSearchParams(params);
    if (topicsNarrativesData.population_segments) requestParams.set("initial_inspection", "deferred");
    try {
      const monitoringRead = currentModule === "monitoring";
      const endpoint = monitoringRead ? "topics-narratives/monitoring" : "topics-narratives/page";
      if (monitoringRead) requestParams.delete("initial_inspection");
      const response = await fetch(`/api/data-os/signal/${data.workspace.id}/${endpoint}?${requestParams}`, { cache: "no-store", signal: controller.signal });
      if (controller.stale || ticket !== filterSequenceRef.current) return false;
      if (!response.ok) {
        if ([401, 403, 404, 409].includes(response.status)) invalidateNativeTopicEvidence();
        throw new Error(t("errors.load"));
      }
      const loaded = await response.json() as SignalWorkspaceTopicReadBundleV1 | SignalWorkspaceOverviewV1;
      const bundle: SignalWorkspaceTopicReadBundleV1 = monitoringRead
        ? { contract_version: "signal-workspace-topic-read-bundle-v1", overview: loaded as SignalWorkspaceOverviewV1,
          detail: null, evidence: null }
        : loaded as SignalWorkspaceTopicReadBundleV1;
      const payload = bundle.overview;
      if (controller.stale || ticket !== filterSequenceRef.current) return false;
      if (bundle.contract_version !== "signal-workspace-topic-read-bundle-v1" || !payload || payload.contract_version !== "signal-workspace-topics-serving-v1" || payload.workspace_id !== data.workspace.id) {
        invalidateNativeTopicEvidence(); throw new Error(t("errors.load"));
      }
      setNativeTopicBundle(bundle);
      applyModulePayload(currentModule, payload); moduleCacheRef.current.set(moduleCacheKey(currentModule, params), payload);
      const next = new URL(window.location.href); next.search = params.toString(); window.history.replaceState(null, "", next);
      return true;
    } catch (cause) {
      if (!controller.stale && ticket === filterSequenceRef.current) setError(cause instanceof Error ? cause.message : t("errors.load"));
      return false;
    } finally { if (ticket === filterSequenceRef.current) { filterRequestRef.current = null; setLoading(false); } }
  }, [routes, topicsNarrativesData, currentModule, pendingModule, data.workspace.id, data.workspace.timezone, invalidateNativeTopicEvidence, t, applyModulePayload]);

  const loadFilter = useCallback(async (selection: SignalAnalyticsFilterSelection) => {
    if (topicsNarrativesData?.contract_version === "signal-workspace-topics-serving-v1" && ["monitoring", "topics", "study"].includes(currentModule)) return readNativeTopics(selection);
    if (routes.kind === "app" && window.location.pathname !== routes[currentModule]) return false;
    filterRequestRef.current?.abort();
    const controller = new RouteRequest();
    filterRequestRef.current = controller;
    const sequence = filterSequenceRef.current + 1;
    filterSequenceRef.current = sequence;
    setLoading(true);
    setError(null);
    try {
      const nativeMentions = currentModule === "mentions" ? mentionsData?.native : undefined;
      const params = new URLSearchParams({
        start: selection.start,
        end: selection.end,
        timezone: data.workspace.timezone,
        granularity: preferredGranularity(selection.start, selection.end),
        compare: selection.comparisonMode
      });
      if (selection.comparisonMode === "custom") {
        if (selection.comparisonStart) params.set("compareStart", selection.comparisonStart);
        if (selection.comparisonEnd) params.set("compareEnd", selection.comparisonEnd);
      }
      const dimensions = selection.dimensions ?? data.filter.dimensions;
      const searchQuery = selection.searchQuery === undefined
        ? data.filter.search_query
        : selection.searchQuery.trim();
      if (searchQuery) params.set("q", searchQuery);
      for (const [dimension, values] of Object.entries(dimensions)) {
        for (const value of values ?? []) params.append(`dimension.${dimension}`, value);
      }
      if (nativeMentions) {
        if (Object.entries(dimensions).some(([key, values]) => key !== "platform" && values?.length)) throw new Error(t("errors.load"));
        params.set("view", "all_conversations"); params.set("timezone", data.workspace.timezone); params.set("granularity", "day"); params.set("compare", "none");
        params.set("sort", "published"); params.set("direction", nativeMentions.sort_direction);
        params.delete("compareStart"); params.delete("compareEnd"); params.delete("dimension.platform");
        for (const value of dimensions.platform ?? []) params.append("platform", value);
      }
      const endpoint = currentModule === "mentions"
        ? `/api/data-os/signal/${data.workspace.id}/mentions`
        : currentModule === "topics"
          ? `/api/data-os/signal/${data.workspace.id}/topics-narratives`
          : `/api/data-os/signal/${data.workspace.id}/brand-monitoring`;
      if (currentModule === "topics") {
        addTaxonomyComparisonParams(params);
        if (topicsNarrativesData?.contract_version === "signal-workspace-topics-serving-v1") {
          params.set("view", "all_conversations"); params.set("timezone", data.workspace.timezone); params.set("granularity", "day"); params.set("compare", "none");
          params.delete("comparison_start"); params.delete("comparison_end");
        }
      }
      const response = await fetch(`${endpoint}?${params}`, {
        cache: "no-store",
        signal: controller.signal
      });
      if (filterSequenceRef.current !== sequence || controller.stale) return false;
      if (!response.ok && nativeMentions && [401, 403, 404, 409].includes(response.status)) {
        invalidateNativeTopicEvidence(); throw new Error(t("errors.load"));
      }
      const payload = await response.json() as (
        SignalBrandMonitoringV1 | SignalMentionsViewData | SignalTopicsNarrativesOverviewV1 | SignalWorkspaceOverviewV1
      ) & { message?: string };
      if (controller.stale || filterSequenceRef.current !== sequence) return false;
      if (!response.ok) {
        if (currentModule === "topics" && [401, 403, 404, 409].includes(response.status)) invalidateNativeTopicEvidence();
        throw new Error(payload.message ?? t("errors.load"));
      }
      applyModulePayload(currentModule, payload);
      if (currentModule === "topics") {
        setTopicsNarrativesData(payload as SignalTopicsNarrativesOverviewV1 | SignalWorkspaceOverviewV1);
        const parsed = localSignalAnalyticsSelection({
          comparisonMode: selection.comparisonMode,
          comparisonStart: selection.comparisonStart,
          comparisonEnd: selection.comparisonEnd,
          dimensions,
          end: selection.end,
          granularity: preferredGranularity(selection.start, selection.end),
          searchQuery: searchQuery ?? "",
          start: selection.start,
          timezone: data.workspace.timezone
        });
        setData((current) => ({
          ...current,
          filter: parsed.filter,
          comparison: parsed.comparison
        }));
      }
      moduleCacheRef.current.set(moduleCacheKey(currentModule, params), payload);
      const next = new URL(window.location.href);
      next.search = params.toString();
      window.history.replaceState(null, "", next);
      return true;
    } catch (loadError) {
      if (loadError instanceof DOMException && loadError.name === "AbortError") return false;
      if (controller.stale || filterSequenceRef.current !== sequence) return false;
      setError(loadError instanceof Error ? loadError.message : t("errors.load"));
      return false;
    } finally {
      if (filterSequenceRef.current === sequence) {
        filterRequestRef.current = null;
        setLoading(false);
      }
    }
  }, [
    applyModulePayload,
    currentModule,
    data.filter.dimensions,
    data.filter.search_query,
    data.workspace.id,
    data.workspace.timezone,
    invalidateNativeTopicEvidence,
    mentionsData?.native,
    readNativeTopics,
    routes,
    t,
    topicsNarrativesData?.contract_version
  ]);

  const navigateToModule = useCallback(async (
    target: SignalStandardModule,
    historyMode: "push" | "none" = "push",
    requestedQuery?: URLSearchParams
  ) => {
    if (routes.kind === "app" && (historyMode === "none"
      ? window.location.pathname !== routes[target]
      : window.location.pathname !== routes[currentModule] && !pendingModule)) return;
    const restoringTopic = target === "mentions" && requestedQuery?.has("mapTopic");
    const leavingTopic = target === "mentions" && Boolean(mapQuery) && !restoringTopic;
    if ((pendingModule === target && !restoringTopic)
      || (target === currentModule && !pendingModule && historyMode === "push" && !leavingTopic)) return;
    filterRequestRef.current?.abort(); filterSequenceRef.current++; setLoading(false);
    navigationRequestRef.current?.abort();
    const controller = new RouteRequest(historyMode === "push" ? routes[target] : window.location.pathname);
    navigationRequestRef.current = controller;
    const sequence = navigationSequenceRef.current + 1;
    navigationSequenceRef.current = sequence;

    const locationQuery = new URLSearchParams(window.location.search);
    const period = appBrandSlug ? listeningPeriod(requestedQuery ?? locationQuery,calendar?.date_to) : null;
    if (target === "topics" && appBrandSlug) {
      if (historyMode === "push") window.history.pushState(null,"",routes.topics+(period?"?"+new URLSearchParams(period):""));
      setCurrentModule("topics"); setPendingModule(null); setInitialModuleState("complete");
      setMapQuery(null); setError(null); setSidebarOpen(false);
      return;
    }
    // Map membership uses the same permissioned evidence reader as the selected topic.
    // Never silently fall back to an unfiltered corpus if a stale map link has expired.
    if (target === "mentions" && requestedQuery?.has("mapTopic")) {
      const params = new URLSearchParams({ topic: requestedQuery.get("mapTopic") ?? "" });
      for (const key of ["start", "end", "tz", "segment", "country", "focus"]) {
        if (requestedQuery.has(key)) params.set(key, requestedQuery.get(key)!);
      }
      if(requestedQuery.get("dashboard")==="1"){
        for(const key of ["dashboard","desde","hasta","comparar","inicioRef","finRef","red","pais","idioma","autor","paso","sort"])
          for(const value of requestedQuery.getAll(key)) params.append(key,value);
      }
      setMapQuery(params.toString());
      setCurrentModule("mentions");
      setPendingModule(null);
      setInitialModuleState("complete");
      return;
    }
    if (leavingTopic) {
      // Clearing a same-page selection keeps this shell mounted. Hide the old evidence during the new read.
      setMapQuery(null);
      setMentionsData(null);
    }
    const previousModule = currentModule;
    const previousQuery = previousModule === "study"
      ? buildStudyQuery(window.location.search)
      : previousModule === "settings"
        ? new URLSearchParams()
        : (previousModule === "mentions" && mentionsData?.native)
          || (previousModule === "monitoring" || previousModule === "topics") && topicsNarrativesData?.contract_version === "signal-workspace-topics-serving-v1"
          ? new URLSearchParams(window.location.search) : buildModuleQuery(window.location.search, data, previousModule);
    const currentPayload = currentModulePayload(
      previousModule,
      data,
      mentionsData,
      topicsNarrativesData,
      triggersBarriersData
    );
    if (currentPayload) {
      moduleCacheRef.current.set(moduleCacheKey(previousModule, previousQuery), currentPayload);
    }

    const nativeTarget = (target === "monitoring" || target === "topics" || target === "mentions")
      && (viewKey === "all_conversations" || Boolean(mentionsData?.native) || topicsNarrativesData?.contract_version === "signal-workspace-topics-serving-v1");
    const nativeFilters = currentModule === "mentions" ? mentionsData?.native?.filters
      : topicsNarrativesData?.contract_version === "signal-workspace-topics-serving-v1" ? topicsNarrativesData.filters : undefined;
    const query = requestedQuery ?? (nativeTarget ? nativeWorkspaceNavigationQueryV1(nativeFilters, target) : buildModuleQuery(window.location.search, data, target));
    if (nativeTarget) {
      if (period && !requestedQuery?.has("cursor") && !requestedQuery?.has("scope_digest")) {
        if (!requestedQuery) { query.delete("date_from"); query.delete("date_to"); }
        if (!query.has("date_from") && !query.has("date_to")) {
          query.set("start",period.start);query.set("end",period.end);
        }
      }
      if (appBrandSlug && target==="monitoring" && !query.has("conversation_segment")) query.set("conversation_segment","conversation");
      query.set("view", "all_conversations"); query.set("timezone", data.workspace.timezone); query.set("granularity", "day"); query.set("compare", "none");
      query.delete("comparison_start"); query.delete("comparison_end"); query.delete("compareStart"); query.delete("compareEnd");
      if (target !== "mentions" && target !== currentModule) {
        for (const key of ["q", "platform", "sort", "direction", "cursor", "limit", "mention", "scope_digest", "offset", "language", "topic", "author", "sentiment"]) query.delete(key);
      }
    }
    // Native data is never restored from the navigation cache before the
    // workspace contract and current authorization are revalidated.
    const cachedPayload = nativeTarget ? undefined : moduleCacheRef.current.get(moduleCacheKey(target, query));
    setPendingModule(target);
    if (leavingTopic || initialModuleState !== "complete") setInitialModuleState("pending");
    setSidebarOpen(false);
    setError(null);

    if (historyMode === "push") {
      window.history.pushState(null, "", signalWorkspaceModuleHref(routes, target, query));
    }
    if (cachedPayload) {
      applyModulePayload(target, cachedPayload);
      setCurrentModule(target);
    }

    try {
      const endpoint = target === "mentions"
        ? `/api/data-os/signal/${data.workspace.id}/mentions`
        : target === "topics"
          ? `/api/data-os/signal/${data.workspace.id}/topics-narratives`
          : nativeTarget
            ? `/api/data-os/signal/${data.workspace.id}/topics-narratives/monitoring`
            : `/api/data-os/signal/${data.workspace.id}/brand-monitoring`;
      const requestQuery = new URLSearchParams(query);
      requestQuery.delete("mapSelection");
      const focus = nativeTarget && target === "mentions" ? requestQuery.get("mention") : null;
      const { response, payload } = await readSignalModule(`${endpoint}?${requestQuery}`, controller.signal,
        () => preloadSignalWorkspaceModule(target, nativeTarget));
      if (sequence !== navigationSequenceRef.current || controller.stale) return;
      if (!response.ok) {
        if ((target === "topics" || nativeTarget) && [401, 403, 404, 409].includes(response.status)) invalidateNativeTopicEvidence();
        throw new Error(t("errors.load"));
      }
      const modulePayload = payload as SignalWorkspaceModulePayload;
      if (sequence !== navigationSequenceRef.current || controller.stale) return;
      if (nativeTarget && target === "mentions") {
        const mentions = modulePayload as SignalMentionsViewData;
        if (!mentions.native || mentions.native.workspace_id !== data.workspace.id) {
          invalidateNativeTopicEvidence(); throw new Error(t("errors.load"));
        }
        if (focus) {
          if (mentions.record?.subject_id.toLowerCase() !== focus.toLowerCase()) {
            invalidateNativeTopicEvidence(); throw new Error(t("errors.load"));
          }
        }
      }
      if (nativeTarget && target !== "mentions") {
        if (!isNativeSignalTopicsOverviewV1(modulePayload, data.workspace.id)) {
          invalidateNativeTopicEvidence(); throw new Error(t("errors.load"));
        }
      }
      moduleCacheRef.current.set(moduleCacheKey(target, query), modulePayload);
      setMapQuery(null);
      applyModulePayload(target, modulePayload);
      setCurrentModule(target);
      failedNavigationRef.current = null;
      setInitialModuleState("complete");
      if (historyMode === "none") window.history.replaceState(null, "", signalWorkspaceModuleHref(routes, target, query));
    } catch {
      if (controller.stale || sequence !== navigationSequenceRef.current) return;
      failedNavigationRef.current = { target, query: query.toString() };
      controller.abort();
      setError(t("errors.load"));
      // History already points at the requested page. Keep the error and retry
      // there, without rendering the previous page's evidence under its title.
      setCurrentModule(target);
      setCurrentStudy(null);
      setInitialModuleState("failed");
      if (nativeTarget && target === "mentions") setNativeMentionsUnavailable(true);
    } finally {
      if (sequence === navigationSequenceRef.current) {
        setPendingModule(null);
        navigationRequestRef.current = null;
      }
    }
  }, [
    applyModulePayload,
    currentModule,
    initialModuleState,
    data,
    invalidateNativeTopicEvidence,
    routes,
    mentionsData,
    mapQuery,
    appBrandSlug, calendar?.date_to,
    pendingModule,
    t,
    topicsNarrativesData,
    triggersBarriersData,
    viewKey
  ]);

  const initialNavigationRef = useRef(navigateToModule);
  useEffect(() => { initialNavigationRef.current = navigateToModule; }, [navigateToModule]);
  useEffect(() => {
    // Empty brand pages use Next links and search params, with no module to fetch.
    if (emptyWorkspace && routes.kind === "app") return;
    // Next can restore the previous page tree for a listening entry created
    // with pushState. Only trust a matching route of this same brand.
    const restored = routes.kind === "app" && !activeStudy && activeModule !== "study"
      ? (["monitoring", "mentions", "topics"] as const).find(key => routes[key] === window.location.pathname)
      : undefined;
    const target = restored && restored !== activeModule ? restored : deferredInitialModule;
    if (!target) return;
    const timer = window.setTimeout(() => {
      void initialNavigationRef.current(target, "none", new URLSearchParams(window.location.search));
    }, 0);
    return () => window.clearTimeout(timer);
  }, [activeModule, activeStudy, deferredInitialModule, data.workspace.id, emptyWorkspace, routes]);

  const navigateToStudy = useCallback(async (
    study: SignalStrategicStudyNavigationItem,
    historyMode: "push" | "none" = "push"
  ) => {
    // Only the standalone /signal report uses this legacy reader.
    if (routes.kind !== "signal") return;
    if (
      pendingModule === "study"
      || (currentModule === "study" && currentStudy?.id === study.id && !pendingModule)
    ) return;
    navigationRequestRef.current?.abort();
    const controller = new RouteRequest(historyMode === "push" ? routes.study : window.location.pathname);
    navigationRequestRef.current = controller;
    const sequence = navigationSequenceRef.current + 1;
    navigationSequenceRef.current = sequence;

    const previousModule = currentModule;
    const previousQuery = previousModule === "study"
      ? buildStudyQuery(window.location.search)
      : previousModule === "settings"
        ? new URLSearchParams()
        : (previousModule === "monitoring" || previousModule === "topics") && topicsNarrativesData?.contract_version === "signal-workspace-topics-serving-v1"
          ? new URLSearchParams(window.location.search) : buildModuleQuery(window.location.search, data, previousModule);
    const currentPayload = currentModulePayload(
      previousModule,
      data,
      mentionsData,
      topicsNarrativesData,
      triggersBarriersData
    );
    if (currentPayload) {
      moduleCacheRef.current.set(
        moduleCacheKey(previousModule, previousQuery),
        currentPayload
      );
    }

    const query = historyMode === "none"
      ? buildStudyQuery(window.location.search)
      : new URLSearchParams();
    const cachedPayload = moduleCacheRef.current.get(moduleCacheKey("study", query));
    setPendingModule("study");
    if (initialModuleState !== "complete") setInitialModuleState("pending");
    setSidebarOpen(false);
    setError(null);

    if (historyMode === "push") {
      window.history.pushState(null, "", signalWorkspaceModuleHref(routes, "study", query));
    }
    if (cachedPayload) {
      applyModulePayload("study", cachedPayload);
      setCurrentModule("study");
    }

    try {
      const endpoint = `/api/data-os/signal/${data.workspace.id}/triggers-barriers`;
      const result = await readSignalModule(`${endpoint}?${query}`, controller.signal,
        () => preloadSignalWorkspaceModule("study"));
      if (!result.response.ok) throw new Error(t("errors.load"));
      const payload = result.payload as SignalTriggersBarriersOverviewV2;
      if (controller.stale || sequence !== navigationSequenceRef.current) return;
      moduleCacheRef.current.set(moduleCacheKey("study", query), payload);
      applyModulePayload("study", payload);
      setCurrentModule("study");
      failedNavigationRef.current = null;
      setInitialModuleState("complete");
    } catch {
      if (controller.stale || sequence !== navigationSequenceRef.current) return;
      failedNavigationRef.current = { target: "study", study };
      controller.abort();
      setError(t("errors.load"));
      setCurrentModule("study");
      setInitialModuleState("failed");
    } finally {
      if (sequence === navigationSequenceRef.current) {
        setPendingModule(null);
        navigationRequestRef.current = null;
      }
    }
  }, [
    applyModulePayload,
    currentModule,
    initialModuleState,
    currentStudy?.id,
    data,
    mentionsData,
    pendingModule,
    routes,
    t,
    topicsNarrativesData,
    triggersBarriersData
  ]);

  useEffect(() => {
    const onPopState = () => {
      if (routes.kind === "app") {
        if (emptyWorkspace) return;
        // The same component can mount for Studies, but Next owns that segment.
        if (activeModule === "study" || activeStudy) return;
        const target = (["monitoring", "mentions", "topics"] as const)
          .find(key => routes[key] === window.location.pathname);
        if (target) void navigateToModule(target, "none", new URLSearchParams(window.location.search));
        return;
      }
      if (![routes.monitoring, routes.mentions, routes.topics, routes.study, routes.settings].includes(window.location.pathname)) return;
      if (isSignalWorkspaceStudyPathname(window.location.pathname)
        && topicsNarrativesData?.contract_version === "signal-workspace-topics-serving-v1"
        && (topicsNarrativesData.consumer_indicators || topicsNarrativesData.population_segments)) {
        setCurrentModule("study"); setCurrentStudy(null); setPendingModule(null); void readNativeTopics(); return;
      }
      const requestedStudy = isSignalWorkspaceStudyPathname(window.location.pathname)
        ? strategicStudies.find((study) => study.reportKey === "triggers-barriers")
        : null;
      if (requestedStudy) {
        void navigateToStudy(requestedStudy, "none");
        return;
      }
      const requestedModule = signalWorkspaceModuleFromPathname(window.location.pathname);
      if (requestedModule === "settings") {
        setCurrentModule("settings");
        setCurrentStudy(null);
        setPendingModule(null);
        return;
      }
      void navigateToModule(requestedModule, "none", new URLSearchParams(window.location.search));
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [activeModule, activeStudy, emptyWorkspace, navigateToModule, navigateToStudy, readNativeTopics, routes, strategicStudies, topicsNarrativesData]);

  const goToCorpus = useCallback(() => {
    void navigateToModule("mentions");
  }, [navigateToModule]);

  const goToStudyCorpus = useCallback(() => {
    const studyFilter = triggersBarriersData?.filter;
    if (!studyFilter) {
      void navigateToModule("mentions");
      return;
    }
    const query = new URLSearchParams({
      compare: "none",
      end: studyFilter.date_range.end,
      granularity: studyFilter.granularity,
      start: studyFilter.date_range.start,
      timezone: studyFilter.timezone
    });
    void navigateToModule("mentions", "push", query);
  }, [navigateToModule, triggersBarriersData?.filter]);

  const reloadCurrentData = useCallback(async () => {
    const query = new URLSearchParams(window.location.search);
    if (!query.has("start")) query.set("start", data.filter.date_range.start);
    if (!query.has("end")) query.set("end", data.filter.date_range.end);
    if (!query.has("timezone")) query.set("timezone", data.workspace.timezone);
    if (!query.has("granularity")) query.set("granularity", data.filter.granularity);
    if (!query.has("compare")) query.set("compare", data.comparison.mode);
    if (!query.has("q") && data.filter.search_query) query.set("q", data.filter.search_query);
    if (data.comparison.mode === "custom" && data.comparison.date_range) {
      if (!query.has("compareStart")) query.set("compareStart", data.comparison.date_range.start);
      if (!query.has("compareEnd")) query.set("compareEnd", data.comparison.date_range.end);
    }
    for (const [dimension, values] of Object.entries(data.filter.dimensions)) {
      if (query.has(`dimension.${dimension}`)) continue;
      for (const value of values ?? []) query.append(`dimension.${dimension}`, value);
    }
    const response = await fetch(`/api/data-os/signal/${data.workspace.id}/brand-monitoring?${query}`, {
      cache: "no-store"
    });
    const payload = await response.json() as SignalBrandMonitoringV1 & { message?: string };
    if (!response.ok) throw new Error(payload.message ?? t("errors.load"));
    setData(payload);
  }, [data.comparison, data.filter, data.workspace.id, data.workspace.timezone, t]);

  const refreshMonthlyInsights = useCallback(async () => {
    setInsightRunError(null);
    setInsightRunState("queued");
    try {
      if (!legacyOutputId) throw new Error(t("errors.noOperationalOutput"));
      const response = await fetch(`/api/signal-v2/${legacyOutputId}/monthly-insights`, {
        method: "POST",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({})
      });
      const payload = await response.json() as {
        message?: string;
        reused?: boolean;
        run?: { status?: string };
      };
      if (!response.ok) throw new Error(payload.message ?? t("monthlyInsights.refresh.error"));
      if (payload.reused || payload.run?.status === "completed") {
        await reloadCurrentData();
        setInsightRunState("completed");
        return;
      }
      setInsightRunState("running");
    } catch (runError) {
      setInsightRunError(
        runError instanceof Error ? runError.message : t("monthlyInsights.refresh.error")
      );
      setInsightRunState("failed");
    }
  }, [legacyOutputId, reloadCurrentData, t]);

  useEffect(() => {
    if (insightRunState !== "queued" && insightRunState !== "running") return;
    const poll = window.setInterval(async () => {
      try {
        if (!legacyOutputId) throw new Error(t("errors.noOperationalOutput"));
        const response = await fetch(`/api/signal-v2/${legacyOutputId}/monthly-insights`, {
          cache: "no-store"
        });
        const payload = await response.json() as {
          run?: { status?: string };
        };
        const status = payload.run?.status;
        if (status === "completed") {
          window.clearInterval(poll);
          await reloadCurrentData();
          setInsightRunState("completed");
        } else if (status === "failed" || status === "dead_letter") {
          window.clearInterval(poll);
          setInsightRunError(
            t("monthlyInsights.refresh.error")
          );
          setInsightRunState("failed");
        } else if (status === "running") {
          setInsightRunState("running");
        }
      } catch {
        // A transient polling error should not discard a running worker job.
      }
    }, 2_000);
    return () => window.clearInterval(poll);
  }, [insightRunState, legacyOutputId, reloadCurrentData, t]);

  const comparisonFilter = data.comparison_filter;
  const hasComparison = comparisonFilter != null;
  const nativePopulation = data.freshness.data.unit === "canonical_mention";
  /** New data came after the map on screen was made: the page still shows that map and says so. */
  const newDataPending = (data.freshness.data as { new_data_pending?: boolean }).new_data_pending === true;
  const viewUpdating = (data.freshness.data as { view_updating?: boolean }).view_updating === true;
  /** The name a reader sees for each topic of this workspace: the one in the page's language when the map has it. */
  const questionFilters = topicsNarrativesData?.contract_version === "signal-workspace-topics-serving-v1"
    ? topicsNarrativesData.filters : undefined;
  const assistant=askBrand && appBrandSlug && appShell?.navigation.audience==="team"
    ? {ask:askBrand,slug:appBrandSlug} : undefined;
  const visibleMentions=currentModule==="mentions"?mentionsData?.native?.filters:undefined;
  const mapParams=currentModule==="mentions" && mapQuery?new URLSearchParams(mapQuery):null;
  const mapSelection=mapParams?readSelection(mapParams,calendar?.date_to??data.filter.date_range.end):undefined;
  const periodForQuestion=(currentModule==="mentions"?mentionsData?.filter.date_range:undefined)??data.filter.date_range;
  // The legacy calendar covers the brand's entire history. Both of these
  // measures refer to the applied dates and filters.
  const collected = data.volume.current_value ?? data.conversation_structure.summary.mentions;
  const previousCollected = data.volume.previous_value ?? data.conversation_structure.previous_summary?.mentions ?? null;
  // Only the team receives classified counts. Zero is a known, empty base.
  const classified = data.conversation_structure.summary.classified_sentiment;
  const sentimentBase = classified ?? collected;
  const previousSentimentBase = data.conversation_structure.previous_summary?.classified_sentiment ?? previousCollected;
  const cut = listeningCut(collected, data.filter.date_range, questionFilters);
  const nativeTopicNames: Record<string, string> = topicsNarrativesData?.contract_version === "signal-workspace-topics-serving-v1"
    ? Object.fromEntries(topicsNarrativesData.terms.map((term) => [term.term_key, localizedSignalTopic(term, locale).label])) : {};
  const topicTotals = topicsNarrativesData?.contract_version === "signal-workspace-topics-serving-v1"
    ? Object.fromEntries(topicsNarrativesData.terms.filter(term => term.kind === "topic").map(term => [term.term_key, term.mention_count]))
    : {};
  const nativeSourceCoverage = data.freshness.data.source_coverage as {
    content_type_known: number; thread_id_known: number; engagement_known_root_posts: number; views_known_root_posts: number
  } | undefined;
  const availability = data.freshness.data.availability as MonitoringAvailability | undefined;
  const hasInteractionSource = availability?.interactions ?? (!nativeSourceCoverage || nativeSourceCoverage.engagement_known_root_posts > 0);
  const hasViewSource = availability?.views ?? (!nativeSourceCoverage || nativeSourceCoverage.views_known_root_posts > 0);
  const hasRoleSource = availability?.roles ?? nativeSourceCoverage?.content_type_known !== 0;
  function metricHelp(prefix: string, detail?: string): MetricHelpContent {
    const help = translatedHelp(t, prefix);
    return detail ? { ...help, body: [help.body, detail].join(" ") } : help;
  }
  const nativeVolumeOnly = nativePopulation && ["not_available", "pending"].includes(data.conversation_structure.state);
  const nativeSentimentPending = nativePopulation && ["not_available", "pending"].includes(data.sentiment.state);
  const nativeAttentionPending = nativePopulation && ["not_available", "pending"].includes(data.attention.state);
  const networks=data.platforms.buckets.filter(b=>b.sample_size>0).map(b=>({
    name:prettify(b.label),value:b.sample_size,extra:collected ? formatPercent(b.sample_size / collected) : "—"
  }));
  const nativeHighlightsPending = nativePopulation && !data.highlights.positive.length && !data.highlights.negative.length;
  const currentStructure = data.conversation_structure.summary;
  const effectiveConversationMetric: ConversationMetric = nativeVolumeOnly || currentStructure[conversationMetric] === null
    ? "mentions" : conversationMetric;
  const previousStructure = data.conversation_structure.previous_summary;
  const currentConversationValue = nativeVolumeOnly ? data.volume.current_value : currentStructure[effectiveConversationMetric];
  const previousConversationValue = nativeVolumeOnly ? data.volume.previous_value : previousStructure?.[effectiveConversationMetric] ?? null;
  const conversationTrend = currentConversationValue == null || previousConversationValue == null
    ? null
    : comparisonDelta(currentConversationValue, previousConversationValue);
  const kpiAttention = nativePopulation && !nativeAttentionPending ? {
    interactions: hasInteractionSource ? data.attention.total_interactions : null,
    views: hasViewSource ? data.attention.total_views : null,
  } : undefined;
  // One figure, once: a strip needs at least two figures; a single one stays on its chart.
  const figuresStrip = signalFigureCountV1(nativeVolumeOnly, kpiAttention) > 1;

  const volumeCalendar = useMemo(() => monitoringCalendar(
    nativeVolumeOnly
      ? data.volume.points.map(point => ({ day: point.period_start, value: point.value }))
      : data.conversation_structure.points.map(point => ({ day: point.period_start, value: point[effectiveConversationMetric] })),
    nativePopulation && data.filter.granularity === "day" ? data.filter.date_range : undefined
  ), [data.conversation_structure.points, data.volume.points, data.filter, nativePopulation, nativeVolumeOnly, effectiveConversationMetric]);
  const volumeDate = useMemo(() => new Intl.DateTimeFormat(locale, {
    day: "numeric", month: "short", timeZone: "UTC"
  }), [locale]);
  const [gap] = volumeCalendar.gaps;
  const gapMessage = !gap ? null : volumeCalendar.gaps.length > 1
    ? t("cards.volume.gaps", { count: volumeCalendar.gaps.length })
    : gap.start === gap.end ? t("cards.volume.gapDay", { day: formatDate(gap.start, locale) })
    : t("cards.volume.gap", { start: formatDate(gap.start, locale), end: formatDate(gap.end, locale) });

  const volumeOption = useMemo<EChartsCoreOption>(() => ({
    color: [chartSeries.primary, chartSeries.secondary],
    tooltip: {

      trigger: "axis",
      axisPointer: { type: "line", lineStyle: { color: tokens.color["line-strong"], width: 1 } }
    },
    legend: {
      bottom: 2,
      itemGap: 16,
      itemWidth: 8,
      itemHeight: 8,
      icon: "circle",
      textStyle: { color: MUTED, fontFamily: tokens.font.family, fontSize: tokens.plot.label }
    },
    grid: { top: 8, right: parseInt(tokens.space["3"], 10), bottom: 32, left: 0, containLabel:true },
    xAxis: {
      type: "category",
      boundaryGap: false,
      data: volumeCalendar.days.map(day => volumeDate.format(new Date(day.slice(0, 10)))),
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: { color: MUTED, fontFamily: tokens.font.family, fontSize: tokens.plot.label, hideOverlap: true, showMaxLabel: true }
    },
    yAxis: {
      type: "value",
      minInterval: 1,
      splitLine: { lineStyle: { color: GRID } },
      axisLabel: { color: MUTED, fontFamily: tokens.font.family, fontSize: tokens.plot.label },
      axisLine: { show: false },
      axisTick: { show: false }
    },
    series: [
      {
        name: t("charts.current"),
        type: "line",
        smooth: 0.28,
        connectNulls: false,
        ...isolatedSymbols(volumeCalendar.values),
        lineStyle: { width: 2, color: chartSeries.primary },
        emphasis: { disabled: true },
        data: volumeCalendar.values
      },
      ...(hasComparison ? [{
        name: t("charts.previous"),
        type: "line",
        smooth: 0.28,
        showSymbol: false,
        lineStyle: { width: 2, type: "dotted", color: chartSeries.secondary },
        emphasis: { disabled: true },
        data: alignStructuredPrevious(
          data.conversation_structure.previous_points,
          data.conversation_structure.points.length,
          effectiveConversationMetric
        )
      }] : [])
    ]
  }), [
    effectiveConversationMetric,
    volumeCalendar,
    volumeDate,
    data.conversation_structure.points,
    data.conversation_structure.previous_points,
    hasComparison,
    t
  ]);

  const platformOption = useMemo<EChartsCoreOption>(() => {
    const allBuckets = [...data.platforms.buckets].sort(
      (a, b) => b.sample_size - a.sample_size
    );
    const total = collected;
    const buckets = allBuckets.slice(0, 7).reverse();
    return {
      color: [chartSeries.primary],
      tooltip: {

        trigger: "item",
        formatter: (params: unknown) => platformTooltip(params, buckets, total, t)
      },
      grid: { top: 6, right: 20, bottom: 8, left: 82 },
      xAxis: {
        type: "value",
        splitLine: { lineStyle: { color: GRID } },
        axisLabel: { color: MUTED, fontFamily: tokens.font.family, fontSize: tokens.plot.label },
        axisLine: { show: false },
        axisTick: { show: false }
      },
      yAxis: {
        type: "category",
        data: buckets.map((bucket) => prettify(bucket.label)),
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { color: TEXT, fontFamily: tokens.font.family, fontSize: tokens.plot.label, width: 72, overflow: "truncate" }
      },
      series: [{
        type: "bar",
        barWidth: 10,
        itemStyle: { borderRadius: [0, 4, 4, 0] },
        data: buckets.map((bucket) => bucket.sample_size)
      }]
    };
  }, [data.platforms.buckets, collected, t]);

  const compositionOption = useMemo<EChartsCoreOption>(() => ({
    color: [chartSeries.primary, chartSeries.secondary],
    tooltip: {

      trigger: "axis",
      axisPointer: { type: "line", lineStyle: { color: tokens.color["line-strong"], width: 1 } }
    },
    legend: {
      bottom: 2,
      itemGap: 16,
      itemWidth: 8,
      itemHeight: 8,
      icon: "circle",
      textStyle: { color: MUTED, fontFamily: tokens.font.family, fontSize: tokens.plot.label }
    },
    grid: { top: 12, right: 10, bottom: 48, left: 38 },
    xAxis: {
      type: "category",
      boundaryGap: false,
      data: data.conversation_structure.points.map((point) => shortDate(point.period_start, locale)),
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: { color: MUTED, fontFamily: tokens.font.family, fontSize: tokens.plot.label, hideOverlap: true }
    },
    yAxis: {
      type: "value",
      minInterval: 1,
      splitLine: { lineStyle: { color: GRID } },
      axisLabel: { color: MUTED, fontFamily: tokens.font.family, fontSize: tokens.plot.label },
      axisLine: { show: false },
      axisTick: { show: false }
    },
    series: [
      {
        name: t("cards.composition.roots"),
        type: "line",
        stack: "conversation",
        smooth: 0.18,
        showSymbol: false,
        lineStyle: { width: 1.5, color: chartSeries.primary },
        areaStyle: { color: chartSeries.primary, opacity: 0.74 },
        emphasis: { disabled: true },
        data: data.conversation_structure.points.map((point) => point.root_posts)
      },
      {
        name: t("cards.composition.comments"),
        type: "line",
        stack: "conversation",
        smooth: 0.18,
        showSymbol: false,
        lineStyle: { width: 1.5, color: chartSeries.secondary },
        areaStyle: { color: chartSeries.secondary, opacity: 0.72 },
        emphasis: { disabled: true },
        data: data.conversation_structure.points.map((point) => point.comments)
      }
    ]
  }), [data.conversation_structure.points, locale, t]);

  const sentimentTrendOption = useMemo<EChartsCoreOption>(() => ({
    color: [chartSeries.primary],
    tooltip: {

      trigger: "axis",
      axisPointer: { type: "line", lineStyle: { color: tokens.color["line-strong"], width: 1 } },
      valueFormatter: (value: unknown) => `${formatNumber(Number(value))} pp`
    },
    grid: { top: 12, right: 12, bottom: 30, left: 42 },
    xAxis: {
      type: "category",
      boundaryGap: false,
      data: data.conversation_structure.points.map((point) => shortDate(point.period_start, locale)),
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: { color: MUTED, fontFamily: tokens.font.family, fontSize: tokens.plot.label, hideOverlap: true }
    },
    yAxis: {
      type: "value",
      splitLine: { lineStyle: { color: GRID } },
      axisLabel: {
        color: MUTED,
        fontFamily: tokens.font.family,
        fontSize: tokens.plot.label,
        formatter: (value: number) => `${value}%`
      },
      axisLine: { show: false },
      axisTick: { show: false }
    },
    series: [{
      name: t("cards.sentimentTrend.net"),
      type: "line",
      smooth: 0.22,
      showSymbol: false,
      connectNulls: false,
      lineStyle: { width: 2, color: chartSeries.primary },
      areaStyle: { color: chartSeries.primary, opacity: 0.08 },
      data: data.conversation_structure.points.map(monthlySentimentBalance)
    }]
  }), [data.conversation_structure.points, locale, t]);

  const driverOption = useMemo<EChartsCoreOption>(() => {
    const items = [...data.conversation_drivers.items].slice(0, 5).reverse();
    return {
      color: [chartSeries.primary],
      tooltip: {

        trigger: "item",
        formatter: (params: unknown) => driverTooltip(params, items, t, locale)
      },
      grid: { top: 6, right: 24, bottom: 10, left: 108 },
      xAxis: {
        type: "value",
        minInterval: 1,
        splitLine: { lineStyle: { color: GRID } },
        axisLabel: { color: MUTED, fontFamily: tokens.font.family, fontSize: tokens.plot.label },
        axisLine: { show: false },
        axisTick: { show: false }
      },
      yAxis: {
        type: "category",
        data: items.map((item) => driverLabel(item)),
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: {
          color: TEXT,
          fontFamily: tokens.font.family,
          fontSize: tokens.plot.label,
          width: 98,
          overflow: "truncate"
        }
      },
      series: [{
        type: "bar",
        barWidth: 12,
        itemStyle: { borderRadius: [0, 4, 4, 0] },
        label: {
          show: true,
          position: "right",
          color: MUTED,
          fontFamily: tokens.font.family,
          fontSize: tokens.plot.label
        },
        data: items.map((item) => item.mention_count)
      }]
    };
  }, [data.conversation_drivers.items, locale, t]);

  const viewSuffix = viewKey === "brand" || viewKey === "all_conversations" ? "" : `?view=${encodeURIComponent(viewKey)}`;
  const canonicalHome = `${routes.monitoring}${viewSuffix}`;
  const canonicalMentions = `${routes.mentions}${viewSuffix}`;
  const canonicalTopicsNarratives = `${routes.topics}${viewKey === "all_conversations" ? "?view=all_conversations" : viewSuffix}`;
  const canonicalSettings = `${routes.settings ?? routes.monitoring}${viewSuffix}`;
  const studiesHref = routes.study;
  // Both empty surfaces use the same destination and label. Clients only
  // get the map link authorized by the server, never the team's sources.
  const toTopics = !!manageTopicsHref && (!teamView || emptyWorkspaceReason === "population_unavailable");
  const emptyHref = toTopics ? manageTopicsHref
    : teamView && (canRefreshInsights || manageTopicsHref)
      ? appBrandSlug ? appBrandPath(appBrandSlug, "sources") : `/go/brand/${workspaceSubjectId}`
      : null;
  const emptyKey = toTopics ? "population" : emptyWorkspaceReason === "source_missing" ? "source" : "empty";
  const emptyAction = emptyHref ? (
    <UiLinkButton variant="primary" href={emptyHref}>{t(`emptyWorkspace.${emptyKey}.action`)}</UiLinkButton>
  ) : undefined;
  const editingMap = useSearchParams()?.get("map") === "edit" && !teamView && !!manageTopicsHref;
  const firstStrategicStudy = strategicStudies[0] ?? null;
  // A brand served from a map reads its deliverables here: its finished studies, and the signal box when the map has
  // one. The page does not depend on that box: a map that has none yet still shows the studies.
  const nativeConsumers = topicsNarrativesData?.contract_version === "signal-workspace-topics-serving-v1"
    && Boolean(topicsNarrativesData.consumer_indicators || topicsNarrativesData.population_segments);
  const prepareStudy = appBrandSlug && appShell?.navigation.audience === "team" && teamView ? (
    <StudyActions base={appBrandPath(appBrandSlug,"deliverables")} workspaceId={data.workspace.id}
      brandId={workspaceSubjectId} brandName={brandName} timezone={data.workspace.timezone}
      manage={appBrandPath(appBrandSlug,"deliverables")+"/online?prepare=1"} manageLabel={navLabels("deliverables-manage")}/>
  ) : null;
  const navigateAppBrandSection = (key: AppBrandSectionKey) => {
    if (emptyWorkspace || activeModule === "study" || activeStudy) return undefined;
    if (key === "knowledge") return () => void navigateToModule("monitoring");
    if (key === "knowledge-topics") return () => void navigateToModule("topics");
    if (key === "knowledge-mentions") return () => void navigateToModule("mentions");
    return undefined;
  };
  const activeGlobalFilterCount = Object.values(data.filter.dimensions)
    .reduce((total, values) => total + (values?.length ?? 0), 0)
    + Number(Boolean(data.filter.search_query));

  const questions = assistant && !pendingModule && (currentModule==="study" || currentModule==="mentions") &&
          <BrandQuestions team ask={assistant.ask} filters={{
            slug:assistant.slug,screen:currentModule==="study"?"studies":"mentions",
            start:mapSelection?.period.from??visibleMentions?.date_from??periodForQuestion.start,
            end:mapSelection?.period.to??visibleMentions?.date_to??periodForQuestion.end,
            country:mapSelection?.countries[0]??visibleMentions?.country_choice??"",focus:visibleMentions?.focus_choice??"default",
            ...(mapSelection?{countries:mapSelection.countries,passing:mapSelection.passing,map:true}:{}),
            topic:mapParams?.get("topic")??visibleMentions?.topic,search:visibleMentions?.search_query??undefined,sentiment:visibleMentions?.sentiment,
            audience:mapSelection?{networks:mapSelection.networks,language:mapSelection.language,author:mapSelection.author}:visibleMentions?{networks:visibleMentions.platforms,language:visibleMentions.language??"",author:visibleMentions.author??""}:undefined,
            segment:visibleMentions?.conversation_segment??"conversation"
          }}/>;
  return (
    <WorkspaceShell className={[
      "signal-v2-shell",
      appShell ? "ui-frame" : "",
      sidebarOpen ? "signal-v2-shell--nav-open" : "",
      controlsOpen ? "signal-v2-shell--controls-open" : ""
    ].filter(Boolean).join(" ")}>
      <WorkspaceSkipLink className="signal-v2-skip" href="#signal-v2-content">{t("a11y.skip")}</WorkspaceSkipLink>

      {appShell ? <UiTopbar preview={appShell && (appShell.clientPreview !== undefined ||
            (currentModule === "study" && appShell.navigation.audience === "team")) ?
            <ListeningPreviewSwitch workspaceId={data.workspace.id} active={!!appShell.clientPreview} /> : null} language={<AccountLanguage/>} email={userEmail} home={appShell.navigation.global[0]?.href ?? canonicalHome} person={userName} navigation={appShell.navigation} /> : (
      <WorkspaceTopbar className="signal-v2-topbar">
        <Button variant="quiet"
          aria-controls="signal-v2-sidebar"
          aria-expanded={sidebarOpen}
          aria-label={t("nav.open")}
          className="signal-v2-topbar__mobile-menu"
          onClick={() => setSidebarOpen((open) => !open)}
          type="button"
        >
          <List size={19} weight="bold" />
        </Button>
        <WorkspaceProductBrand href={canonicalHome} product="Signal" />
        <WorkspaceSearchTrigger onClick={() => setSearchOpen(true)}>
          {t("search.placeholder")}
        </WorkspaceSearchTrigger>
        <WorkspaceTopbarActions>
          <WorkspaceAccount label={initials(userName)} name={brandName} tone="brand" />
        </WorkspaceTopbarActions>
      </WorkspaceTopbar>)}

        {appShell ? (
          <AppSidebar account={{name:userName, email:userEmail}}
            activeBrandKey={appBrandSectionForModule(pendingModule ?? currentModule)}
            navigation={appShell.navigation}
            onNavigateBrand={navigateAppBrandSection}
            pendingBrandKey={pendingModule ? appBrandSectionForModule(pendingModule) : null}
          />
        ) : (<>
      <WorkspaceGlobalSidebar className="signal-v2-sidebar" aria-label={t("nav.label")} id="signal-v2-sidebar">
        <div className="signal-v2-workspace-picker" ref={workspaceMenuRef}>
          <UiButton row
            aria-expanded={workspaceMenuOpen}
            aria-haspopup="menu"
            onClick={() => setWorkspaceMenuOpen((open) => !open)}
            type="button"
          >
            <span>{initials(brandName)}</span>
            <div>
              <strong>{brandName}</strong>
              <small>{t("nav.workspace")}</small>
            </div>
            <CaretDown className={workspaceMenuOpen ? "signal-v2-caret--open" : ""} size={14} />
          </UiButton>
          {workspaceMenuOpen ? (
            <div className="signal-v2-workspace-menu" role="menu">
              <small>{t("workspaceSwitcher.title")}</small>
              {workspaceOptions.map((workspace) => (
                <Link
                  aria-current={workspace.id === data.workspace.id ? "page" : undefined}
                  href={`/signal/${workspace.slug}`}
                  key={workspace.id}
                  onClick={() => {
                    setWorkspaceMenuOpen(false);
                    setSidebarOpen(false);
                  }}
                  prefetch={false}
                  role="menuitem"
                >
                  <span>{initials(workspace.name)}</span>
                  <span>
                    <strong>{workspace.name}</strong>
                    <small>{workspace.subjectType === "brand"
                      ? t("workspaceSwitcher.brand")
                      : t("workspaceSwitcher.theme")}</small>
                  </span>
                  {workspace.id === data.workspace.id ? <span>✓</span> : null}
                </Link>
              ))}
            </div>
          ) : null}
        </div>
        <nav className="signal-v2-nav">
          <NavLink
            active={(pendingModule ?? currentModule) === "monitoring"}
            href={canonicalHome}
            icon={<Gauge />}
            label={t("nav.monitoring")}
            onNavigate={emptyWorkspace ? undefined : () => void navigateToModule("monitoring")}
            pending={pendingModule === "monitoring"}
          />
          <NavLink
            active={(pendingModule ?? currentModule) === "mentions"}
            href={canonicalMentions}
            icon={<ListMagnifyingGlass />}
            label={t("nav.mentions")}
            onNavigate={emptyWorkspace ? undefined : () => void navigateToModule("mentions")}
            pending={pendingModule === "mentions"}
          />
          <NavLink
            active={(pendingModule ?? currentModule) === "topics"}
            href={canonicalTopicsNarratives}
            icon={<Pulse />}
            label={t("nav.topics")}
            onNavigate={emptyWorkspace ? undefined : () => void navigateToModule("topics")}
            pending={pendingModule === "topics"}
          />
          <NavLink
            active={(pendingModule ?? currentModule) === "study"}
            href={nativeConsumers ? signalWorkspaceModuleHref(routes, "study", new URLSearchParams({ conversation_segment: "conversation" })) : firstStrategicStudy?.href ?? studiesHref}
            icon={<FileText />}
            label={t("nav.reports")}
            onNavigate={!nativeConsumers && firstStrategicStudy
              ? () => void navigateToStudy(firstStrategicStudy)
              : undefined}
            pending={pendingModule === "study"}
          />
        </nav>
        <div className="signal-v2-sidebar__footer">
          <NavLink
            active={(pendingModule ?? currentModule) === "settings"}
            href={canonicalSettings}
            icon={<SlidersHorizontal />}
            label={t("nav.settings")}
          />
        </div>
      </WorkspaceGlobalSidebar>
      <WorkspaceOverlay
        aria-hidden={!sidebarOpen}
        aria-label={t("nav.close")}
        className="signal-v2-nav-scrim"
        onClick={() => setSidebarOpen(false)}
        tabIndex={sidebarOpen ? 0 : -1}
      />

      </>)}
      <WorkspaceMain
        aria-busy={initialModuleState === "pending" || Boolean(pendingModule && pendingModule !== currentModule)}
        className={`signal-v2-main${appShell ? " ui-frame-main" : ""}${pendingModule && pendingModule !== currentModule ? " signal-v2-main--updating" : ""}`}
        id="signal-v2-content"
      >
        {appShell && <UiBrandTabs navigation={appShell.navigation} onNavigateBrand={navigateAppBrandSection} active={appBrandSectionForModule(pendingModule ?? currentModule)} />}
        <UiSectionTitleProvider section={appBrandSlug ? appBrandSectionForModule(pendingModule ?? currentModule) : null}>
        <UiReadingList stack preview={currentModule==="study" && questions}>
        {currentModule==="topics" && appBrandSlug && (!pendingModule || pendingModule === "topics") ? (
          editingMap ? <UiPage title={navLabels("knowledge-topics")}
            actions={<UiLinkButton href={routes.topics}>{t("topicsNarratives.title")}</UiLinkButton>}>
            <SignalReviewedTopics enabled clientView servedFromMap workspaceId={data.workspace.id}
              period={{date_from:null,date_to:null,timezone:data.workspace.timezone}}>{null}</SignalReviewedTopics>
          </UiPage> :
          <TopicDashboardPage assistant={assistant} brandName={brandName} calendar={calendar}
            emptyAction={emptyAction} key={data.workspace.id} workspaceId={data.workspace.id} timezone={data.workspace.timezone} mentionsPath={routes.mentions} />
        ) : initialModuleState === "failed" ? (
          <UiPage actions={currentModule === "study" ? prepareStudy : null} title={t(currentModule === "mentions" ? "mentions.title" : currentModule === "topics"
            ? "topicsNarratives.title" : currentModule === "study" ? "nav.tb" : "title")}>
            <UiNotice tone="error">{t("errors.load")}</UiNotice>
            <UiButton onClick={() => {
              const failed = failedNavigationRef.current;
              if (failed?.target === "study") void navigateToStudy(failed.study, "none");
              else void navigateToModule(failed?.target ?? deferredInitialModule ?? "monitoring", "none",
                new URLSearchParams(failed?.query ?? window.location.search));
            }}>{t("workspaceTopics.refresh")}</UiButton>
          </UiPage>
        ) : initialModuleState === "pending" || pendingModule && currentModule !== pendingModule ? (
          appShell ? <RouteLoadingStatus section={pendingModule ?? deferredInitialModule ?? (currentModule === "study" ? "study" : "monitoring")} />
          : (pendingModule ?? deferredInitialModule ?? currentModule) === "mentions"
            ? <UiPage title={t("mentions.title")}><ModuleChunkPending section="mentions" /></UiPage>
            : <SignalV2ModuleSkeleton
            brandName={brandName}
            showBody={showPendingModuleBody}
            variant={pendingModule === "study" ? "triggersBarriers" : pendingModule ?? deferredInitialModule ?? "monitoring"}
          />
        ) : (
        <div className={`signal-v2-module-content${contentArriving ? " signal-v2-module-content--arriving" : ""}`}>
        {currentModule === "mentions" && mapQuery ? (
          <SignalMapMentions key={mapQuery} workspaceId={data.workspace.id} query={mapQuery}
            onClear={() => void navigateToModule("mentions", "push", new URLSearchParams({ view: "all_conversations" }))} />
        ) : currentModule === "settings" && initialSettings ? (
          <SignalV2Settings data={initialSettings} />
        ) : currentModule === "topics" && topicsNarrativesData?.contract_version === "signal-workspace-topics-serving-v1" ? (
          <SignalV2WorkspaceTopics initialBundle={nativeTopicBundle} brandName={brandName} data={topicsNarrativesData} loading={loading || Boolean(pendingModule)}
            surface="topics" refreshFailed={Boolean(error)} manageTopicsHref={manageTopicsHref} teamView={teamView}
            workspaceTimezone={data.workspace.timezone}
            onApplyFilter={loadFilter} onRefresh={readNativeTopics} onConversationSegment={segment => readNativeTopics(undefined, segment)}
            onAttributeChoice={choice => readNativeTopics(undefined, undefined, choice)} onOpenTopics={() => void navigateToModule("topics")}
            onOpenMentions={() => void navigateToModule("mentions")}
            onOpenMention={mentionId => {
              const params = new URLSearchParams({ view: "all_conversations", mention: mentionId });
              if (topicsNarrativesData.filters.date_from) params.set("start", topicsNarrativesData.filters.date_from);
              if (topicsNarrativesData.filters.date_to) params.set("end", topicsNarrativesData.filters.date_to);
              void navigateToModule("mentions", "push", params);
            }} />
        ) : currentModule === "study" && nativeConsumers && topicsNarrativesData?.contract_version === "signal-workspace-topics-serving-v1" ? (
          <SignalV2WorkspaceStudy brandName={brandName} data={topicsNarrativesData} loading={loading || Boolean(pendingModule)}
            manageStudies={prepareStudy}
            surface="consumers" studyBase={appBrandSlug?appBrandPath(appBrandSlug,"deliverables"):undefined} refreshFailed={Boolean(error)} manageTopicsHref={manageTopicsHref} teamView={teamView} workspaceTimezone={data.workspace.timezone}
            onApplyFilter={loadFilter} onRefresh={readNativeTopics} onOpenMentions={() => void navigateToModule("mentions")} />
        ) : emptyWorkspace && currentModule === "study" && appBrandSlug ? (
          // Studies has its own list and its own empty state: Monitoring's «no data yet» does not speak for it.
          <UiPage title={t("finishedStudies.title")} actions={prepareStudy ?? undefined}>
            <SignalFinishedStudies key={data.workspace.id} workspaceId={data.workspace.id} base={appBrandPath(appBrandSlug,"deliverables")}
              startLabel={prepareStudy ? studyPages("create") : undefined} timezone={data.workspace.timezone} team={teamView}/>
          </UiPage>
        ) : emptyWorkspace ? (
          <SignalV2EmptyWorkspace
            title={t(currentModule === "mentions" ? "mentions.title" : "title")}
            filters={<EmptyListeningFilters calendar={calendar} timezone={data.workspace.timezone}/> }
            action={emptyAction}
            reason={emptyWorkspaceReason}
            toTopics={toTopics}
          />
        ) : currentModule === "study" && currentStudy && triggersBarriersData ? (
          <SignalV2TriggersBarriers
            manageStudies={prepareStudy}
            brandName={brandName}
            data={triggersBarriersData}
            key={`${triggersBarriersData.cut.analysis_id}:${triggersBarriersData.filter.date_range.start}:${triggersBarriersData.filter.date_range.end}`}
            onOpenMentions={goToStudyCorpus}
            workspaceSlug={data.workspace.slug}
          />
        ) : currentModule === "study" && currentStudy ? (
          <StrategicStudyContent studiesHref={studiesHref} manageStudies={prepareStudy} canonicalHome={canonicalHome} study={currentStudy} />
        ) : currentModule === "mentions" && nativeMentionsUnavailable ? (
          <section className="signal-v2-mentions-page">
            <SignalV2ModuleHeader title={t("mentions.title")} subtitle={t("mentions.native.subtitle")} status={t("mentions.native.unavailable")}
              icon={<ListMagnifyingGlass size={20} />} controls={<UiButton type="button" disabled={Boolean(pendingModule)}
                onClick={() => { const params = new URLSearchParams(window.location.search);
                  for (const key of ["mention", "cursor", "scope_digest", "offset"]) params.delete(key);
                  void navigateToModule("mentions", "none", params);
                }}>{t("workspaceTopics.refresh")}</UiButton>} />
            <div className="signal-v2-error" role="alert">{t("mentions.native.unavailableBody")}</div>
          </section>
        ) : currentModule === "mentions" && mentionsData ? (
          <SignalV2Mentions brandRoute={!!appShell}
            teamView={teamView}
            brandName={brandName}
            coverage={data.coverage}
            data={mentionsData}
            initialMention={mentionsData.native ? mentionsData.record ?? null : initialMention}
            loading={loading || Boolean(pendingModule)}
            onApplyFilter={loadFilter}
            onDataChange={updateMentionsData}
            onInvalidate={invalidateNativeTopicEvidence}
            onOpenControls={() => setControlsOpen(true)}
            workspaceId={data.workspace.id}
          />
        ) : currentModule === "topics" && topicsNarrativesData?.contract_version !== "signal-workspace-topics-serving-v1" && topicsNarrativesData ? (
          <SignalV2TopicsNarratives
            brandName={brandName}
            canRefreshInsights={teamView && canRefreshInsights}
            comparison={data.comparison}
            coverage={data.coverage}
            data={topicsNarrativesData}
            filter={data.filter}
            loading={loading}
            manageTopicsHref={manageTopicsHref}
            onApplyFilter={loadFilter}
            onOpenControls={() => setControlsOpen(true)}
            onOpenMentions={goToCorpus}
            workspaceSlug={data.workspace.slug}
          />
        ) : (
          <>
        <UiPage title={t("title")} subtitle={t(topicsNarrativesData?.contract_version === "signal-workspace-topics-serving-v1"
            ? topicsNarrativesData.source === "workspace_imported" ? "imported.classificationPending"
              : topicsNarrativesData.source === "workspace_defined_interest" ? "definedInterest.subtitle" : "subtitle"
            : "subtitle")}
          actions={currentModule === "study" ? prepareStudy : topicsNarrativesData?.contract_version === "signal-workspace-topics-serving-v1" &&
            (topicsNarrativesData.source === "workspace_imported" || topicsNarrativesData.source === "workspace_defined_interest")
            ? <span className="ui-secondary">{t(topicsNarrativesData.source === "workspace_imported"
              ? "imported.status" : "definedInterest.status")}</span> : null}
          filters={nativePopulation && topicsNarrativesData?.contract_version==="signal-workspace-topics-serving-v1"
            ? <ListeningFilters attributes={!!topicsNarrativesData.population_segments} phone={phone} segment={topicsNarrativesData.filters.conversation_segment} networks={data.platforms.buckets.map(row=>row.key)} languages={topicsNarrativesData.available_languages??[]} last={data.coverage.date_through??undefined}
              data={<SignalDataScopeFilter adaptive brandName={brandName} coverageFrom={data.filter.date_range.start} coverageThrough={data.filter.date_range.end} mentionCount={collected} onOpenMentions={goToCorpus}/>}
              workspaceId={data.workspace.id} scope="overview" disabled={loading}
              today={data.coverage.date_through??data.filter.date_range.end}
              earliest={data.coverage.date_from??data.filter.date_range.start} timezone={data.workspace.timezone}
              value={{period:{from:data.filter.date_range.start,to:data.filter.date_range.end},comparison:"none",
                custom:{from:data.filter.date_range.start,to:data.filter.date_range.end},
                networks:audience?.networks??[],countries:[signalCountryChoiceV1(topicsNarrativesData.filters)].filter(Boolean),
                language:audience?.language??"",author:audience?.author??"",focus:signalFocusChoiceV1(topicsNarrativesData.filters),passing:signalFocusChoiceV1(topicsNarrativesData.filters)==="all"}}
              change={v=>void readNativeTopics({start:v.period.from,end:v.period.to,comparisonMode:"none"},undefined,
                {country:v.countries[0]??"",audience:{networks:v.networks,language:v.language,author:v.author.trim()},focus:phone?(v.passing?"all":"default"):v.focus??"default"})}/>
            : <UiFilterBar compact>
          {nativePopulation?<AdaptiveFilter wide label={periodLabel} value={listeningLabel({from:data.filter.date_range.start,to:data.filter.date_range.end},locale,controls("monthShort"))}>
            {(close,phone)=><UiPeriodEditor phone={phone} value={{from:data.filter.date_range.start,to:data.filter.date_range.end}} earliest={data.coverage.date_from??data.filter.date_range.start} today={data.coverage.date_through??data.filter.date_range.end} timezone={data.workspace.timezone}
             onCancel={close} onApply={range=>{close();void loadFilter({start:range.from,end:range.to,comparisonMode:"none"})}}/>}
          </AdaptiveFilter>:
          <SignalAnalyticsFilter
            showComparison={!nativePopulation}
            boundedToCoverage={nativePopulation}
            comparison={data.comparison}
            coverage={data.coverage}
            filter={data.filter}
            loading={loading}
            onApply={loadFilter}
          />}
          {nativePopulation && data.coverage.date_from && data.coverage.date_through &&
            <UiButton disabled={loading || (data.filter.date_range.start===data.coverage.date_from && data.filter.date_range.end===data.coverage.date_through)} onClick={()=>void loadFilter({start:data.coverage.date_from!,end:data.coverage.date_through!,comparisonMode:"none"})}>
              {controls("allPeriod")}
            </UiButton>}
          {/* Monitoring of a brand served from a map can be read for one country and one relevance, as Topics and Mentions. */}
          {nativePopulation && topicsNarrativesData?.contract_version === "signal-workspace-topics-serving-v1" && topicsNarrativesData.population_segments
            ? <SignalMentionAttributeFilters adaptive workspaceId={data.workspace.id} disabled={loading}
              country={signalCountryChoiceV1(topicsNarrativesData.filters)} focus={signalFocusChoiceV1(topicsNarrativesData.filters)}
              onChange={choice => void readNativeTopics(undefined, undefined, choice)} /> : null}

          <SignalDataScopeFilter adaptive
            brandName={brandName}
            coverageFrom={data.coverage.date_from ?? data.filter.date_range.start}
            coverageThrough={data.coverage.date_through ?? data.filter.date_range.end}
            mentionCount={collected}
            onOpenMentions={goToCorpus}
          />
          {!nativePopulation ? <Button
            aria-expanded={controlsOpen}
            className={`signal-v2-filter${controlsOpen ? " signal-v2-filter--active" : ""}`}
            onClick={() => setControlsOpen((open) => !open)}
            type="button"
          >
            <Funnel size={15} />
            {t("filters.more")}
            {activeGlobalFilterCount > 0 ? (
              <span className="signal-v2-filter__count">{activeGlobalFilterCount}</span>
            ) : null}
          </Button> : null}
          {teamView && canRefreshInsights ? (
            <Button
              disabled={insightRunState === "queued" || insightRunState === "running"}
              onClick={refreshMonthlyInsights}
              title={t("monthlyInsights.refresh.help")}
              type="button"
            >
              {insightRunState === "queued" || insightRunState === "running"
                ? <SpinnerGap className="signal-v2-spin" size={15} />
                : <Sparkle size={15} weight="fill" />}
              {insightRunState === "queued"
                ? t("monthlyInsights.refresh.queued")
                : insightRunState === "running"
                  ? t("monthlyInsights.refresh.running")
                  : insightRunState === "completed"
                    ? t("monthlyInsights.refresh.updated")
                    : t("monthlyInsights.refresh.action")}
            </Button>
          ) : null}
          {nativeInsightsWorkspaceId ? <NativeMonitoringInsightControls insights={nativeInsights} mode="action" /> : null}
          {/* One line about how current the data is: new data waiting says so on its own, never next to "up to date". */}
          {newDataPending ? <span className="ui-secondary"
            title={t("freshness.newDataBody")}><span />{t("freshness.newData")}</span>
            : viewUpdating ? <span className="ui-secondary"
              title={t("freshness.updatingBody")}><span />{t("freshness.updating")}</span>
            : <span className="ui-secondary">
              <span />
              {freshnessLabel(data.freshness.state, t)}
            </span>}
          </UiFilterBar>}>
        {error ? (
          <div className="signal-v2-error" role="alert">
            <Warning size={18} />
            <span>{error}</span>
            <UiIconButton icon="close" label={controls("closeError")} onClick={() => setError(null)} />
          </div>
        ) : null}
        {insightRunError ? (
          <div className="signal-v2-error" role="alert">
            <Warning size={18} />
            <span>{insightRunError}</span>
            <UiIconButton icon="close" label={controls("closeError")} onClick={() => setInsightRunError(null)} />
          </div>
        ) : null}
        {nativeInsightsWorkspaceId ? <NativeMonitoringInsightControls insights={nativeInsights} mode="feedback" /> : null}

        {questionNotice}
        {askBrand && appBrandSlug && topicsNarrativesData?.contract_version === "signal-workspace-topics-serving-v1" &&
          data.filter.date_range.start && data.filter.date_range.end ? <BrandQuestions team={appShell?.navigation.audience==="team"} ask={askBrand} filters={{
            slug:appBrandSlug,screen:"overview",
            start:!teamView && calendar?.date_from && calendar.date_from>data.filter.date_range.start?calendar.date_from:data.filter.date_range.start,
            end:!teamView && calendar?.date_to && calendar.date_to<data.filter.date_range.end?calendar.date_to:data.filter.date_range.end,
            country:signalCountryChoiceV1(topicsNarrativesData.filters),focus:signalFocusChoiceV1(topicsNarrativesData.filters),
            audience:cut.audience,
            segment:topicsNarrativesData.filters.conversation_segment??"conversation"
          }}/> : null}
        <MonthlyInsightCarousel
          insights={nativeInsights.view?.monthly_insights ?? data.monthly_insights}
          labels={nativeInsights.view ? { fixedWindow: t("monthlyInsights.native.fixedWindow"),
            openEvidence: t("monthlyInsights.native.explorePopulation") } : undefined}
          secondaryMeta={nativeInsights.view ? t(`workspaceTopics.conversationSegment.${nativeInsights.view.monthly_insights.scope_segment ?? "conversation"}`) : undefined}
          onOpenEvidence={nativeInsights.view ? () => {
            const window = nativeInsights.view?.monthly_insights.window;
            const query = new URLSearchParams({ view: "all_conversations",
              conversation_segment: nativeInsights.view?.monthly_insights.scope_segment ?? "conversation", compare: "none" });
            if (window) { query.set("date_from", window.start); query.set("date_to", window.end); }
            void navigateToModule("mentions", "push", query);
          } : goToCorpus}
        />

        <UiRefresh busy={loading}><div className="signal-v2-dashboard-stage ui-ledger">
          {figuresStrip ? <ConversationKpis
            attention={kpiAttention}
            current={data.conversation_structure.summary}
            hasComparison={hasComparison}
            nativeVolume={nativeVolumeOnly ? {
              current: data.volume.current_value ?? 0,
              previous: data.volume.previous_value
            } : null}
            previous={data.conversation_structure.previous_summary}
          /> : null}
          <UiDashboardGrid label={t("sections.metrics")}>
          <MetricCard
            span="wide"
            dataState={nativeVolumeOnly ? data.volume.state : data.conversation_structure.state}
            eyebrow={t("cards.volume.eyebrow")}
            headingAction={(
              nativeVolumeOnly ? null : <ConversationMetricSwitch
                current={data.conversation_structure.summary}
                onChange={setConversationMetric}
                value={effectiveConversationMetric}
              />
            )}
            help={metricHelp("cards.volume.help", nativeSourceCoverage && coverageText?.("structure", {
              roles: formatNumber(nativeSourceCoverage.content_type_known),
              threads: formatNumber(nativeSourceCoverage.thread_id_known), total: formatNumber(data.volume.current_value ?? 0)
            }))}
            metric={figuresStrip ? undefined : currentConversationValue}
            title={t("cards.volume.titleByUnit", {
              unit: t(`cards.volume.units.${effectiveConversationMetric}`)
            })}
            trend={figuresStrip ? undefined : conversationTrend}
          >
            {(nativeVolumeOnly ? data.volume.points : data.conversation_structure.points).length > 0 ? (
              <UiChart
                label={hasComparison
                  ? t("cards.volume.aria")
                  : t("cards.volume.ariaNoComparison")}
                onPick={goToCorpus}
                tall plot={{kind:"configured",option:volumeOption}}
              />
            ) : (
              <EmptyMetric message={metricEmptyMessage(nativeVolumeOnly ? data.volume.state : data.conversation_structure.state, t)} />
            )}
            {gapMessage && (nativeVolumeOnly ? data.volume.points : data.conversation_structure.points).length > 0
              ? <UiNotice>{gapMessage}</UiNotice> : null}
          </MetricCard>

            {(!nativePopulation || data.sentiment.buckets.length>0) && <MetricCard
              dataState={data.sentiment.state}
              eyebrow={t("cards.sentiment.eyebrow")}
              help={metricHelp(classified != null ? "cards.sentiment.classifiedHelp" : "cards.sentiment.help", nativeSourceCoverage && !nativeSentimentPending && data.conversation_structure.summary.classified_sentiment != null
                ? coverageText?.("sentiment", {
                  classified: formatNumber(data.conversation_structure.summary.classified_sentiment),
                  total: formatNumber(data.conversation_structure.summary.mentions)
                }) : undefined)}
              title={t("cards.sentiment.title")}
            >
              {sentimentBase > 0 && data.sentiment.buckets.length > 0 ? (
                <SentimentDonut
                  collected={sentimentBase}
                  previousCollected={previousSentimentBase}
                  buckets={data.sentiment.buckets}
                  hasComparison={hasComparison}
                  previousBuckets={data.sentiment.previous_buckets}
                />
              ) : (
                <EmptyMetric message={nativeSentimentPending ? t("metricsPending.sentiment") : metricEmptyMessage(data.sentiment.state, t)} />
              )}
            </MetricCard>}

          {!nativePopulation && <>
          <MetricCard
            span="wide"
            dataState={data.conversation_structure.state}
            eyebrow={t("cards.composition.eyebrow")}
            help={translatedHelp(t, "cards.composition.help")}
            title={t("cards.composition.title")}
          >
            {data.conversation_structure.points.some(point => point.root_posts !== null || point.comments !== null) ? (
              <UiChart
                label={t("cards.composition.aria")}
                onPick={goToCorpus}
                plot={{kind:"configured",option:compositionOption}}
              />
            ) : (
              <EmptyMetric message={!hasRoleSource
                ? t("metricsUnavailable.roles") : metricEmptyMessage(data.conversation_structure.state, t)} />
            )}
          </MetricCard>

          <MetricCard
            dataState={data.conversation_structure.state}
            eyebrow={t("cards.sentimentTrend.eyebrow")}
            help={{
              ...translatedHelp(t, "cards.sentimentTrend.help"),
              formula: t(classified != null ? "cards.sentimentTrend.help.classifiedFormula" : "cards.sentimentTrend.help.formula")
            }}
            title={t("cards.sentimentTrend.title")}
          >
            {data.conversation_structure.points.some((point) => sentimentTotal(point.sentiment) > 0) ? (
              <UiChart
                label={t("cards.sentimentTrend.aria")}
                onPick={goToCorpus}
                plot={{kind:"configured",option:sentimentTrendOption}}
              />
            ) : (
              <EmptyMetric message={metricEmptyMessage(data.conversation_structure.state, t)} />
            )}
          </MetricCard>

          </>}
          {nativePopulation ? networks.length>0 && <Card title={t("cards.platforms.title")}
            help={translatedHelp(t,"cards.platforms.help")}>
            <div className="tw:grid tw:gap-4">
              <UiChart label={t("cards.platforms.aria")} plot={{kind:"stacked",rows:networks}} networks={networks}/>
            </div>
          </Card> : <>
          <MetricCard
            dataState={data.platforms.state}
            eyebrow={t("cards.platforms.eyebrow")}
            help={translatedHelp(t, "cards.platforms.help")}
            title={t("cards.platforms.title")}
          >
            {data.platforms.buckets.length > 0 ? (
              <UiChart
                label={t("cards.platforms.aria")}
                onPick={goToCorpus}
                plot={{kind:"configured",option:platformOption}}
              />
            ) : (
              <EmptyMetric message={metricEmptyMessage(data.platforms.state, t)} />
            )}
          </MetricCard>

          <article className="signal-v2-card signal-v2-engagement-card">
            <CardHeading
              dataState={data.attention.state}
              eyebrow={t("cards.attention.eyebrow")}
              help={metricHelp("cards.attention.help", nativeSourceCoverage && coverageText?.("attention", {
                interactions: formatNumber(nativeSourceCoverage.engagement_known_root_posts),
                views: formatNumber(nativeSourceCoverage.views_known_root_posts), total: formatNumber(data.attention.root_posts)
              }))}
              title={t("cards.attention.title")}
            />
            {nativeAttentionPending ? <EmptyMetric message={t("metricsPending.attention")} /> : <>
            <div className="signal-v2-attention-metrics">
              <div>
                <small>{t("cards.attention.totalInteractions")}</small>
                <strong>{hasInteractionSource ? formatCompact(data.attention.total_interactions, locale) : "—"}</strong>
                <AttentionComparison
                  current={data.attention.total_interactions}
                  hasComparison={hasComparison}
                  previous={data.attention.previous?.total_interactions ?? null}
                />
              </div>
              <div>
                <small>{t("cards.attention.median")}</small>
                <strong>{hasInteractionSource ? formatCompact(data.attention.median_interactions, locale) : "—"}</strong>
                <AttentionComparison
                  current={data.attention.median_interactions}
                  hasComparison={hasComparison}
                  previous={data.attention.previous?.median_interactions ?? null}
                />
              </div>
              <div>
                <small>{t("cards.attention.p90")}</small>
                <strong>{hasInteractionSource ? formatCompact(data.attention.p90_interactions, locale) : "—"}</strong>
                <AttentionComparison
                  current={data.attention.p90_interactions}
                  hasComparison={hasComparison}
                  previous={data.attention.previous?.p90_interactions ?? null}
                />
              </div>
              <div>
                <small>{t("cards.attention.active")}</small>
                <strong>{hasInteractionSource ? formatPercent(data.attention.active_ratio) : "—"}</strong>
                <AttentionComparison
                  current={data.attention.active_ratio}
                  hasComparison={hasComparison}
                  mode="points"
                  previous={data.attention.previous?.active_ratio ?? null}
                />
              </div>
              <div>
                <small>{t("cards.attention.views")}</small>
                <strong>{hasViewSource ? formatCompact(data.attention.total_views, locale) : "—"}</strong>
                <AttentionComparison
                  current={data.attention.total_views}
                  hasComparison={hasComparison}
                  previous={data.attention.previous?.total_views ?? null}
                />
              </div>
              {coverageHelp && data.attention.viewed_root_posts != null && <div>
                <small>{t("cards.attention.viewedPosts")}</small>
                <strong>
                  {hasViewSource ? formatNumber(data.attention.viewed_root_posts) : "—"}
                  <span> / {formatNumber(data.attention.root_posts)}</span>
                </strong>
                <CoverageIndicator
                  measured={data.attention.viewed_root_posts}
                  total={data.attention.root_posts}
                />
              </div>}
            </div>
            <p>{t("cards.attention.note", { count: formatNumber(data.attention.root_posts) })}</p>
            </>}
            <Button onClick={goToCorpus}>{t("actions.openMentions")}<ArrowRight size={14} /></Button>
          </article>

          </>}
          {data.emotions.buckets.length > 0 ? <article className="signal-v2-card">
            <CardHeading
              dataState={data.emotions.state}
              eyebrow={t("cards.emotions.eyebrow")}
              help={translatedHelp(t, "cards.emotions.help")}
              title={t("cards.emotions.title")}
            />
            {data.emotions.buckets.length > 0 ? (
              <DistributionBars buckets={data.emotions} />
            ) : (
              <EmptyMetric message={nativePopulation ? t("metricsUnavailable.emotions") : metricEmptyMessage(data.emotions.state, t)} />
            )}
          </article> : null}

          {!nativePopulation && <>
          {mergeTopicBuckets(data.topics, data.narratives).length > 0 ? (
          <article data-span="wide" className="signal-v2-card signal-v2-card--wide signal-v2-topics-card">
            <CardHeading
              dataState={worstBreakdownState(data.topics.state, data.narratives.state)}
              eyebrow={t("cards.topics.eyebrow")}
              help={translatedHelp(t, "cards.topics.help")}
              title={t("cards.topics.title")}
            />
            <TopicTable names={nativeTopicNames}
              originals={topicsNarrativesData?.contract_version === "signal-workspace-topics-serving-v1"
                ? Object.fromEntries(topicsNarrativesData.terms.map(term => [term.term_key, term.localization?.original.name ?? term.label])) : {}} topics={mergeTopicBuckets(data.topics, data.narratives)}
              denominator={collected} />
          </article>
          ) : null}

          <MetricCard
            className="signal-v2-drivers-card"
            dataState={data.conversation_drivers.state}
            eyebrow={t("cards.drivers.eyebrow")}
            help={translatedHelp(t, "cards.drivers.help")}
            title={t("cards.drivers.title")}
          >
            {data.conversation_drivers.items.length > 0 ? (
              <UiChart
                label={t("cards.drivers.aria")}
                onPick={goToCorpus}
                plot={{kind:"configured",option:driverOption}}
              />
            ) : (
              <EmptyMetric message={metricEmptyMessage(data.conversation_drivers.state, t)} />
            )}
          </MetricCard>

          <article data-span="full" className="signal-v2-card signal-v2-card--full signal-v2-conversations">
            <CardHeading
              dataState={nativeHighlightsPending ? "not_available" : "fresh"}
              eyebrow={t("cards.conversations.eyebrow")}
              help={translatedHelp(t, "cards.conversations.help")}
              title={t("cards.conversations.title")}
            />
            {nativeHighlightsPending ? <EmptyMetric message={t("metricsPending.highlights")} /> : <div className="signal-v2-conversation-columns">
              <ConversationColumn
                empty={t("cards.conversations.emptyPositive")}
                items={data.highlights.positive}
                label={t("cards.conversations.positive", { count: data.highlights.positive.length })}
                timeZone={data.workspace.timezone}
                tone="positive"
              />
              <ConversationColumn
                empty={t("cards.conversations.emptyNegative")}
                items={data.highlights.negative}
                label={t("cards.conversations.negative", { count: data.highlights.negative.length })}
                timeZone={data.workspace.timezone}
                tone="negative"
              />
            </div>}
          </article>
          </>}
          </UiDashboardGrid>
          {nativePopulation && !nativeHighlightsPending && <>
            <h2 className="ui-section-title">{t("cards.conversations.title")}</h2>
            <UiDashboardGrid label={t("cards.conversations.title")}>
              {(["positive","negative"] as const).flatMap(tone=>data.highlights[tone].map(item=>
                <Card key={item.id} title={<UiTag tone={tone==="positive"?"positive":"barrier"}>
                  {t("mentions.sentiment."+tone)}</UiTag>} help={translatedHelp(t,"cards.conversations.help")}>
                  <UiEvidenceRow compact timezone={data.workspace.timezone} m={{
                    text:item.text,platform:item.platform,published:item.occurred_at,author:item.author??null,
                    interactions:item.engagement,url:item.url,
                  }}/>
                </Card>))}
            </UiDashboardGrid>
          </>}
          {!nativePopulation && <footer className="signal-v2-data-footer">
            <Database size={17} />
            <p>
              <strong>{t("coverage.title")}</strong>
              {t("coverage.body", {
                count: formatNumber(cut.count),
                start: formatDate(nativePopulation ? cut.start : data.coverage.date_from, locale),
                end: formatDate(nativePopulation ? cut.end : data.coverage.date_through, locale)
              })}
              {newDataPending ? ` ${t("coverage.newData")}` : null}
            </p>
            <Button variant="quiet" onClick={goToCorpus}>{t("coverage.open")}</Button>
          </footer>}
        </div></UiRefresh></UiPage>
          </>
        )}
        {currentModule === "monitoring" ? <SignalListeningMetrics workspaceId={data.workspace.id} topicNames={nativeTopicNames} query={cut.query}
          topicTotals={topicTotals} monthlyVolume={data.filter.granularity === "day" || data.filter.granularity === "month" ? data.volume.points : []}
          collected={collected} key={data.workspace.id + cut.query + data.read_scope?.scope_digest} /> : null}
        </div>
        )}
        {currentModule==="study" && appBrandSlug && !nativeConsumers && !emptyWorkspace ?
          <SignalFinishedStudies key={data.workspace.id} workspaceId={data.workspace.id} base={appBrandPath(appBrandSlug,"deliverables")}
            startLabel={prepareStudy ? studyPages("create") : undefined} timezone={data.workspace.timezone} team={teamView}/> : null}
        </UiReadingList>
        {currentModule==="mentions" && questions}
        </UiSectionTitleProvider>
      </WorkspaceMain>

      <SignalFilterControls
        comparison={data.comparison}
        filter={data.filter}
        loading={loading}
        onApply={loadFilter}
        onClose={() => setControlsOpen(false)}
        open={controlsOpen}
        workspaceId={data.workspace.id}
      />

      {searchOpen ? (
        <div className="signal-v2-command-layer" role="presentation">
          <Button backdrop aria-label={t("search.close")} className="signal-v2-command-scrim" onClick={() => setSearchOpen(false)} type="button" />
          <div aria-label={t("search.label")} aria-modal="true" className="signal-v2-command" role="dialog">
            <div className="signal-v2-command__input">
              <MagnifyingGlass size={19} />
              <UiTextInput type="search" aria-label={t("search.label")} placeholder={t("search.placeholder")} ref={searchRef} />
              <kbd>Esc</kbd>
            </div>
            <div className="signal-v2-command__scope">
              <span>{t("search.quick")}</span>
              <Link href={canonicalMentions} onClick={() => setSearchOpen(false)} prefetch={false}>
                <ListMagnifyingGlass size={16} />{t("nav.mentions")}
              </Link>
              <Link href={nativeConsumers ? signalWorkspaceModuleHref(routes, "study", new URLSearchParams({ conversation_segment: "conversation" })) : appShell ? routes.study : firstStrategicStudy?.href ?? studiesHref} onClick={() => setSearchOpen(false)} prefetch={false}>
                <FileText size={16} />{t("nav.reports")}
              </Link>
            </div>
          </div>
        </div>
      ) : null}
    </WorkspaceShell>
  );
}

function appBrandSectionForModule(module: string): AppBrandSectionKey | null {
  if (module === "monitoring") return "knowledge";
  if (module === "topics") return "knowledge-topics";
  if (module === "mentions") return "knowledge-mentions";
  if (module === "study") return "deliverables";
  return null;
}

function EmptyListeningFilters({calendar, timezone}: {calendar?: ListeningBounds | null; timezone: string}) {
  const controls = useTranslations("Controls");
  const locale = useLocale();
  const router = useRouter();
  const params = new URLSearchParams(useSearchParams()?.toString());
  const today = calendar?.date_to ?? new Intl.DateTimeFormat("sv-SE", {timeZone: timezone}).format(new Date());
  const period = readSelection(params, today).period;
  return <UiFilterBar compact>
    <AdaptiveFilter wide label={controls("period")} value={listeningLabel(period, locale, controls("monthShort"))}>
      {(close, phone) => <UiPeriodEditor phone={phone} value={period} timezone={timezone}
        earliest={calendar?.date_from ?? period.from} today={today}
        onCancel={close} onApply={range => {
          close();
          const url = new URL(window.location.href);
          for (const key of ["desde","hasta","date_from","date_to"]) url.searchParams.delete(key);
          url.searchParams.set("start", range.from);
          url.searchParams.set("end", range.to);
          router.push(url.pathname + url.search + url.hash, { scroll: false });
        }}/>}
    </AdaptiveFilter>
  </UiFilterBar>;
}

function SignalV2EmptyWorkspace({
  title,
  filters,
  action,
  reason,
  toTopics
}: {
  title: string;
  filters: React.ReactNode;
  action?: React.ReactNode;
  reason: "source_missing" | "population_unavailable" | "empty_result";
  toTopics: boolean;
}) {
  const t = useTranslations("SignalV2");
  const contentKey = reason === "source_missing" ? "source" : reason === "empty_result" ? "empty" : "population";
  return <UiPage title={title} filters={filters}>
    <UiSheet><UiSection>
      <UiEmpty icon={<Database aria-hidden size={22}/>} action={action}>
        {action ? t(`emptyWorkspace.${contentKey}.title`) : t(`emptyWorkspace.${contentKey}.readerBody`)}
        {action && !toTopics && reason === "empty_result" ? " " + t("emptyWorkspace.empty.body") : null}
      </UiEmpty>
    </UiSection></UiSheet>
  </UiPage>;
}

function StrategicStudyContent({
  studiesHref,
  manageStudies,
  canonicalHome,
  study
}: {
  canonicalHome: string;
  studiesHref: string;
  manageStudies: React.ReactNode;
  study: SignalStrategicStudyNavigationItem;
}) {
  const t = useTranslations("SignalV2");
  const locale = useLocale();
  const release = study.currentRelease;
  const movementEntries = releaseMovements(release?.movement_counts);

  return (
    <div className="signal-v2-strategic-page">
      <SignalV2ModuleHeader
        controls={manageStudies}
        aside={<Link className="signal-v2-secondary-link" href={canonicalHome} prefetch={false}>
          {t("strategicStudy.backToMonitoring")}
        </Link>}
        icon={<Target size={20} weight="fill" />}
        status={t("strategicStudy.status")}
        subtitle={t("strategicStudy.subtitle")}
        title={study.title}
      />

      {release ? (
        <>
          <section className="signal-v2-strategic-hero">
            <div>
              <small>{t("strategicStudy.currentRelease")}</small>
              <h2>{release.title}</h2>
              <p>
                {t("strategicStudy.period", {
                  start: formatDate(release.period_start, locale),
                  end: formatDate(release.period_end, locale)
                })}
              </p>
            </div>
            {release.temporal_metric_count !== undefined && release.artifact_count !== undefined && release.corpus_revision !== undefined ? (
            <div className="signal-v2-strategic-hero__metrics">
              <div>
                <strong>{formatNumber(release.artifact_count)}</strong>
                <span>{t("strategicStudy.artifacts")}</span>
              </div>
              <div>
                <strong>{formatNumber(release.temporal_metric_count)}</strong>
                <span>{t("strategicStudy.temporalMetrics")}</span>
              </div>
              <div>
                <strong>{formatNumber(release.corpus_revision)}</strong>
                <span>{t("strategicStudy.corpusRevision")}</span>
              </div>
            </div>) : null}
          </section>

          <section className="signal-v2-strategic-grid">
            <article className="signal-v2-strategic-card">
              <div className="signal-v2-strategic-card__heading">
                <div>
                  <small>{t("strategicStudy.analysisContents")}</small>
                  <h2>{t("strategicStudy.reviewedArtifacts")}</h2>
                </div>
                <span>{prettify(release.status)}</span>
              </div>
              {release.artifacts.length > 0 ? (
                <ul className="signal-v2-strategic-artifacts">
                  {release.artifacts.map((artifact) => (
                    <li key={`${artifact.artifact_id}:${artifact.artifact_revision}`}>
                      <FileText size={16} />
                      <div>
                        <strong>{artifact.title ?? prettify(artifact.artifact_type)}</strong>
                        {artifact.summary ? <p>{artifact.summary}</p> : null}
                      </div>
                      {artifact.review_status ? <span>{prettify(artifact.review_status)}</span> : null}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="signal-v2-strategic-empty">{t("strategicStudy.noClientArtifacts")}</p>
              )}
            </article>

            {movementEntries || study.legacyOutputId ? <aside className="signal-v2-strategic-card">
              {movementEntries ? <>
                <div className="signal-v2-strategic-card__heading">
                  <div>
                    <small>{t("strategicStudy.temporalReading")}</small>
                    <h2>{t("strategicStudy.movements")}</h2>
                  </div>
                </div>
                {movementEntries.length > 0 ? (
                  <dl className="signal-v2-strategic-movements">
                    {movementEntries.map(([movement, count]) => (
                      <div key={movement}>
                        <dt>{prettify(movement)}</dt>
                        <dd>{formatNumber(count)}</dd>
                      </div>
                    ))}
                  </dl>
                ) : (
                  <p className="signal-v2-strategic-empty">{t("strategicStudy.noComparison")}</p>
                )}
              </> : null}
              {study.legacyOutputId ? (
                <Link
                  className="signal-v2-primary-link"
                  href={studiesHref}
                  prefetch={false}
                >
                  {t("strategicStudy.openCurrentView")} <ArrowRight size={14} />
                </Link>
              ) : null}
            </aside> : null}
          </section>
        </>
      ) : (
        <section className="signal-v2-strategic-empty-state">
          <Target size={28} />
          <div>
            <small>{t("strategicStudy.linkedStudy")}</small>
            <h2>{t("strategicStudy.pendingTitle")}</h2>
            <p>{t("strategicStudy.pendingBody")}</p>
          </div>
          {study.legacyOutputId ? (
            <Link
              className="signal-v2-primary-link"
              href={studiesHref}
              prefetch={false}
            >
              {t("strategicStudy.openCurrentView")} <ArrowRight size={14} />
            </Link>
          ) : null}
        </section>
      )}
    </div>
  );
}

/** Module reads are GETs. One bounded retry covers a changed network or proxy outage. */
export async function readSignalModule(url: string, signal: AbortSignal, loadModule: () => Promise<unknown>) {
  const read = async () => {
    if (signal.aborted) throw signal.reason ?? new DOMException("Navigation cancelled.", "AbortError");
    const attempt = new AbortController();
    let rejectInterrupted: (reason: unknown) => void = () => undefined;
    const interrupted = new Promise<never>((_resolve, reject) => { rejectInterrupted = reject; });
    const abort = () => {
      attempt.abort(signal.reason);
      rejectInterrupted(signal.reason ?? new DOMException("Navigation cancelled.", "AbortError"));
    };
    signal.addEventListener("abort", abort, { once: true });
    const timeout = window.setTimeout(() => {
      const error = new DOMException("Signal read timed out.", "TimeoutError");
      attempt.abort(error);
      rejectInterrupted(error);
    }, 60_000);
    if (signal.aborted) abort();
    try {
      const request = async () => {
        const response = await fetch(url, { cache: "no-store", signal: attempt.signal });
        const payload: unknown = response.ok ? await response.json() : null;
        if (response.ok) await loadModule();
        return { response, payload };
      };
      return await Promise.race([request(), interrupted]);
    } finally {
      window.clearTimeout(timeout);
      signal.removeEventListener("abort", abort);
    }
  };
  try {
    const result = await read();
    if (signal.aborted || ![502, 503, 504].includes(result.response.status)) return result;
  } catch (error) {
    if (signal.aborted || !(error instanceof TypeError
      || error instanceof DOMException && error.name === "TimeoutError")) throw error;
  }
  await new Promise<void>((resolve, reject) => {
    const abort = () => {
      window.clearTimeout(timer);
      signal.removeEventListener("abort", abort);
      reject(signal.reason ?? new DOMException("Navigation cancelled.", "AbortError"));
    };
    const timer = window.setTimeout(() => {
      signal.removeEventListener("abort", abort);
      resolve();
    }, 1_500);
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) abort();
  });
  return read();
}

function preloadSignalWorkspaceModule(module: SignalWorkspaceModule, native = false): Promise<unknown> {
  if (module === "mentions") return loadSignalV2Mentions();
  if (module === "topics") return native ? loadSignalV2WorkspaceTopics() : loadSignalV2TopicsNarratives();
  if (module === "study") return loadSignalV2TriggersBarriers();
  return Promise.resolve();
}

function currentModulePayload(
  module: SignalWorkspaceModule,
  monitoring: SignalBrandMonitoringV1,
  mentions: SignalMentionsViewData | null,
  topics: SignalTopicsNarrativesOverviewV1 | SignalWorkspaceOverviewV1 | null,
  triggersBarriers: SignalTriggersBarriersOverviewV2 | null
): SignalWorkspaceModulePayload | null {
  if (module === "mentions") return mentions;
  if (module === "topics" || module === "monitoring" && topics?.contract_version === "signal-workspace-topics-serving-v1") return topics;
  if (module === "study") return triggersBarriers;
  if (module === "settings") return null;
  return monitoring;
}

function buildModuleQuery(
  currentSearch: string,
  data: SignalBrandMonitoringV1,
  target: SignalStandardModule
) {
  const query = new URLSearchParams(currentSearch);
  query.delete("study");
  query.delete("mention");
  query.delete("comparison_start");
  query.delete("comparison_end");
  if (!query.has("start")) query.set("start", data.filter.date_range.start);
  if (!query.has("end")) query.set("end", data.filter.date_range.end);
  if (!query.has("timezone")) query.set("timezone", data.workspace.timezone);
  if (!query.has("granularity")) query.set("granularity", data.filter.granularity);
  if (!query.has("compare")) query.set("compare", data.comparison.mode);
  if (!query.has("q") && data.filter.search_query) query.set("q", data.filter.search_query);
  for (const [dimension, values] of Object.entries(data.filter.dimensions)) {
    if (query.has(`dimension.${dimension}`)) continue;
    for (const value of values ?? []) query.append(`dimension.${dimension}`, value);
  }
  if (target === "topics") {
    if (query.get("view") !== "all_conversations") addTaxonomyComparisonParams(query);
  } else if (query.get("view") === "all_conversations") query.delete("view");
  return query;
}

function buildStudyQuery(currentSearch: string) {
  const current = new URLSearchParams(currentSearch);
  const query = new URLSearchParams();
  for (const key of ["start", "end", "timezone"] as const) {
    const value = current.get(key);
    if (value) query.set(key, value);
  }
  return query;
}

function moduleCacheKey(module: SignalWorkspaceModule, query: URLSearchParams) {
  return `${module}:${query.toString()}`;
}

function NavLink({
  active = false,
  href,
  icon,
  label,
  onNavigate,
  pending = false
}: {
  active?: boolean;
  href: string;
  icon: React.ReactNode;
  label: string;
  onNavigate?: () => void;
  pending?: boolean;
}) {
  return (
    <WorkspaceNavLink
      active={active}
      href={href}
      icon={icon}
      label={label}
      onNavigate={onNavigate}
      pending={pending}
      pendingIconClassName="signal-v2-nav__pending"
    />
  );
}

/** How many figures the strip above the charts would draw. */
export function signalFigureCountV1(volumeOnly: boolean,
  attention?: { interactions: number | null; views: number | null }) {
  return (volumeOnly ? 1 : 4) + (attention ? [attention.interactions, attention.views].filter(value => value !== null).length : 0);
}

function ConversationKpis({
  attention,
  current,
  hasComparison,
  nativeVolume,
  previous
}: {
  current: SignalBrandMonitoringV1["conversation_structure"]["summary"];
  hasComparison: boolean;
  attention?:{interactions:number|null;views:number|null};
  nativeVolume: { current: number; previous: number | null } | null;
  previous: SignalBrandMonitoringV1["conversation_structure"]["previous_summary"];
}) {
  const t = useTranslations("SignalV2");
  const items: Array<{
    key: ConversationMetric;
    value: number | null;
    previousValue: number | null;
  }> = nativeVolume ? [
    { key: "mentions", value: nativeVolume.current, previousValue: nativeVolume.previous }
  ] : [
    { key: "mentions", value: current.mentions, previousValue: previous?.mentions ?? null },
    { key: "conversations", value: current.conversations, previousValue: previous?.conversations ?? null },
    { key: "root_posts", value: current.root_posts, previousValue: previous?.root_posts ?? null },
    { key: "comments", value: current.comments, previousValue: previous?.comments ?? null }
  ];
  return (
    <section aria-label={t("kpis.label")} className="ui-figures">
      {items.map((item) => {
        const change = item.value == null || item.previousValue == null
          ? null
          : comparisonDelta(item.value, item.previousValue);
        return (
          <Card key={item.key}>
            <UiMetric label={t(`kpis.${item.key}`)} help={translatedHelp(t,`kpis.help.${item.key}`)}
              headline={item.value==null?"—":formatNumber(item.value)}
              footer={item.value == null ? t("metricsUnavailable.measurement") : hasComparison ? formatDelta(change) : null}/>
          </Card>
        );
      })}
      {attention && (["interactions","views"] as const).map(key=>attention[key]===null?null:
        <Card key={key}><UiMetric label={t(key==="views"?"cards.attention.views":"cards.attention.totalInteractions")}
          help={translatedHelp(t,"cards.attention.help")} headline={formatNumber(attention[key])} footer={null}/></Card>)}
    </section>
  );
}

function ConversationMetricSwitch({
  current,
  onChange,
  value
}: {
  current: SignalBrandMonitoringV1["conversation_structure"]["summary"];
  onChange: (value: ConversationMetric) => void;
  value: ConversationMetric;
}) {
  const t = useTranslations("SignalV2");
  const options: ConversationMetric[] = ["mentions", "conversations", "root_posts", "comments"];
  const name=(key:ConversationMetric)=>t(`cards.volume.units.${key}`);
  return <Segments label={t("cards.volume.selector")} value={name(value)} items={options.map(name)}
    disabledItems={options.filter(key=>current[key]===null).map(name)}
    change={next=>{const key=options.find(k=>name(k)===next);if(key)onChange(key)}}/>;
}

function MetricCard({
  children,
  span,
  className,
  dataState,
  eyebrow,
  headingAction,
  help,
  metric,
  title,
  trend
}: {
  children: React.ReactNode;
  span?: "wide";
  className?: string;
  dataState: string;
  eyebrow: string;
  headingAction?: React.ReactNode;
  help?: MetricHelpContent;
  metric?: number | null;
  title: string;
  trend?: number | null;
}) {
  return (
    <article data-span={span} className={className ? `signal-v2-card ${className}` : "signal-v2-card"}>
      <CardHeading
        action={headingAction}
        dataState={dataState}
        eyebrow={eyebrow}
        help={help}
        title={title}
      />
      {metric != null ? (
        <div className="ui-value-line">
          <strong>{formatNumber(metric)}</strong>
          {trend != null ? (
            <span className={trend >= 0 ? "signal-v2-trend--up" : "signal-v2-trend--down"}>
              {trend >= 0 ? <ArrowUpRight /> : <ArrowDownRight />}
              {formatDelta(trend)}
            </span>
          ) : null}
        </div>
      ) : null}
      {children}
    </article>
  );
}

function CardHeading({
  action,
  dataState,
  eyebrow,
  help,
  title
}: {
  action?: React.ReactNode;
  dataState: string;
  eyebrow: string;
  help?: MetricHelpContent;
  title: string;
}) {
  const t = useTranslations("SignalV2");
  return <UiCardHeader title={title} help={help} action={<UiFilterBar>{action}{dataState !== "partial" && dataState !== "fresh" ? <span className="ui-secondary">{stateShortLabel(dataState,t)}</span> : null}</UiFilterBar>}/>;
}

function AttentionComparison({
  current,
  hasComparison,
  mode = "ratio",
  previous
}: {
  current: number | null;
  hasComparison: boolean;
  mode?: "points" | "ratio";
  previous: number | null;
}) {
  const t = useTranslations("SignalV2");
  if (!hasComparison || current == null || previous == null) {
    return <em className="signal-v2-attention-indicator signal-v2-attention-indicator--neutral">—</em>;
  }
  const delta = mode === "points"
    ? current - previous
    : comparisonDelta(current, previous);
  if (delta == null) {
    return (
      <em className="signal-v2-attention-indicator signal-v2-attention-indicator--neutral">
        {t("cards.attention.noComparableBaseline")}
      </em>
    );
  }
  const tone = delta > 0 ? "up" : delta < 0 ? "down" : "neutral";
  return (
    <em className={`signal-v2-attention-indicator signal-v2-attention-indicator--${tone}`}>
      {delta > 0 ? <ArrowUpRight aria-hidden /> : delta < 0 ? <ArrowDownRight aria-hidden /> : null}
      <span>
        {mode === "points" ? formatPointDelta(delta) : formatDelta(delta)}
        {" "}
        {t("cards.attention.vsPrevious")}
      </span>
    </em>
  );
}

function CoverageIndicator({ measured, total }: { measured: number; total: number }) {
  const t = useTranslations("SignalV2");
  const ratio = total > 0 ? measured / total : null;
  const tone = ratio == null
    ? "neutral"
    : ratio === 1
      ? "up"
      : ratio > 0
        ? "caution"
        : "down";
  return (
    <em className={`signal-v2-attention-indicator signal-v2-attention-indicator--${tone}`}>
      {ratio == null
        ? "—"
        : t("cards.attention.coverage", { value: formatPercent(ratio) })}
    </em>
  );
}

function EmptyMetric({ message }: { message: string }) {
  return (
    <div className="signal-v2-empty">
      <Pulse size={22} />
      <p>{message}</p>
    </div>
  );
}

export function monthlySentimentBalance(point: {
  mentions: number;
  sentiment: { positive: number; negative: number; neutral: number; classified?: number };
}) {
  const total = point.sentiment.classified ?? point.mentions;
  if (!total || !sentimentTotal(point.sentiment)) return null;
  return Math.round(((point.sentiment.positive - point.sentiment.negative) / total) * 1000) / 10;
}

function sentimentTotal({ positive, neutral, negative }: { positive: number; neutral: number; negative: number }) {
  return positive + neutral + negative;
}

export function SentimentDonut({
  collected: total, previousCollected: previousTotal,
  buckets,
  hasComparison,
  previousBuckets
}: {
  collected: number;
  previousCollected: number | null;
  buckets: BrandMonitoringBreakdown["buckets"];
  hasComparison: boolean;
  previousBuckets: BrandMonitoringBreakdown["buckets"];
}) {
  const t = useTranslations("SignalV2");
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const items = useMemo(() => {
    const currentByKey = new Map(buckets.map((bucket) => [bucket.key, bucket]));
    const previousByKey = new Map(previousBuckets.map((bucket) => [bucket.key, bucket]));
    const keys = Array.from(new Set([
      ...buckets.map((bucket) => bucket.key),
      ...previousBuckets.map((bucket) => bucket.key)
    ]));
    const slices = keys.map((key) => {
      const current = currentByKey.get(key);
      const previous = previousByKey.get(key);
      const count = current?.sample_size ?? 0;
      const previousCount = previous?.sample_size ?? 0;
      return {
        key,
        label: sentimentLabel(key, t),
        count,
        previousCount,
        delta: comparisonDelta(count, previousCount),
        color: sentimentColor(key)
      };
    });
    const count = Math.max(0, total - slices.reduce((sum, item) => sum + item.count, 0));
    const previousCount = Math.max(0, (previousTotal ?? 0) - slices.reduce((sum, item) => sum + item.previousCount, 0));
    if (count || (hasComparison && previousCount)) {
      slices.push({ key: "unclear", label: t("sentiment.unclear"), count, previousCount,
        delta: previousTotal === null ? null : comparisonDelta(count, previousCount), color: sentimentColor("unclear") });
    }
    return slices;
  }, [buckets, previousBuckets, t, total, previousTotal, hasComparison]);
  const labelled = items.reduce((sum, item) => sum + item.count, 0);
  const activeKey = hoveredKey ?? selectedKey;
  const activeItem = items.find((item) => item.key === activeKey);
  const activeValue = activeItem?.count ?? total;
  const activeDelta = activeItem ? activeItem.delta : previousTotal == null ? null : comparisonDelta(total, previousTotal);
  const activeLabel = activeItem?.label ?? t("cards.sentiment.total");
  const option = useMemo<EChartsCoreOption>(() => ({
    color: items.map((item) => item.color),
    tooltip: {

      trigger: "item",
      formatter: (params: unknown) => sentimentTooltip(params, items, total, hasComparison, t)
    },
    series: [{
      type: "pie",
      ...sentimentArc(labelled, total),
      radius: ["62%", "83%"],
      center: ["50%", "50%"],
      selectedMode: "single",
      selectedOffset: 5,
      avoidLabelOverlap: true,
      label: { show: false },
      labelLine: { show: false },
      emphasis: { scale: true, scaleSize: 4 },
      itemStyle: { borderColor: tokens.color["canvas"], borderWidth: 2 },
      data: items.map((item) => ({
        name: item.label,
        value: item.count,
        selected: item.key === selectedKey,
        itemStyle: {
          color: item.color,
          opacity: activeKey && activeKey !== item.key ? 0.22 : 1
        }
      }))
    }]
  }), [activeKey, hasComparison, items, selectedKey, t, total, labelled]);
  // UiChart replaces its ECharts option on a new plot. Keep the pie painted across unrelated renders.
  const plot = useMemo(() => ({ kind: "configured" as const, option }), [option]);
  const resolveKey = (name: string) => items.find((item) => item.label === name)?.key ?? null;

  return (
    <div className="signal-v2-sentiment">
      <div className="signal-v2-sentiment__donut">
        <UiChart
          label={t("cards.sentiment.aria")}
          fill
          onPick={(name) => {
            const key = resolveKey(name);
            if (key) setSelectedKey((current) => current === key ? null : key);
          }}
          onHover={(name) => setHoveredKey(name ? resolveKey(name) : null)}
          plot={plot}
        />
        <div className="signal-v2-sentiment__center">
          <span>{activeLabel}</span>
          <strong>{formatNumber(activeValue)}</strong>
          {hasComparison && <small className={sentimentDeltaClass(activeDelta)}>
            {formatSentimentDelta(activeDelta)}
          </small>}
        </div>
      </div>
      <div aria-label={t("cards.sentiment.legend")} className="signal-v2-sentiment__legend">
        {items.map((item) => (
          <UiButton row
            aria-pressed={selectedKey === item.key}
            data-highlighted={activeKey === item.key || undefined}
            key={item.key}
            onBlur={() => setHoveredKey(null)}
            onClick={() => setSelectedKey((current) => current === item.key ? null : item.key)}
            onFocus={() => setHoveredKey(item.key)}
            onMouseEnter={() => setHoveredKey(item.key)}
            onMouseLeave={() => setHoveredKey(null)}
            type="button"
          >
            <i style={{ backgroundColor: item.color }} />
            <span>{item.label}</span>
            <strong>{formatNumber(item.count)}</strong>
            {hasComparison && item.delta!==null && <small className={sentimentDeltaClass(item.delta)}>
              {formatSentimentDelta(item.delta)}
            </small>}
          </UiButton>
        ))}
      </div>
    </div>
  );
}

function DistributionBars({ buckets }: { buckets: BrandMonitoringBreakdown }) {
  const locale = useLocale();
  const maximum = Math.max(...buckets.buckets.map((bucket) => bucket.value ?? 0), 1);
  return (
    <div className="signal-v2-distribution">
      {buckets.buckets.slice(0, 6).map((bucket) => (
        <div className="signal-v2-distribution__row" key={bucket.key}>
          <span>{prettify(bucket.label)}</span>
          <div><i style={{ width: `${Math.max(3, ((bucket.value ?? 0) / maximum) * 100)}%` }} /></div>
          <strong>{formatCompact(bucket.value ?? 0, locale)}</strong>
        </div>
      ))}
    </div>
  );
}

function TopicTable({
  originals,
  topics,
  denominator,
  names
}: {
  topics: Array<{ key: string; label: string; value: number; kind: "topic" | "narrative" }>;
  denominator: number;
  /** Names already written for a reader, by topic key. A topic without one is a bare key and is spelled out. */
  names?: Record<string, string>;
  originals: Record<string, string>;
}) {
  const t = useTranslations("SignalV2");
  if (topics.length === 0) return <EmptyMetric message={t("cards.topics.empty")} />;
  const total = denominator;
  const visible = topics.slice(0, 8);
  const mixed = new Set(visible.map(item => item.kind)).size > 1;
  return <UiTable label={t("cards.topics.title")} columns={[
    {label: mixed ? t("cards.topics.columnName") : t(`cards.topics.${visible[0]!.kind}`)},
    ...(mixed ? [{label:t("cards.topics.columnType")}] : []),
    {label:t("cards.topics.columnMentions"),numeric:true},
    {label:t("cards.topics.columnShare"),numeric:true},
  ]} rows={visible.map(topic => {
    const name = names?.[topic.key] ?? prettify(topic.label);
    const original = originals[topic.key];
    return { key: `${topic.kind}:${topic.key}`, cells: [
      <>{name}{original && original !== name && <UiHelp content={{title:t("cards.topics.original"),body:original}} />}</>,
      ...(mixed ? [t(`cards.topics.${topic.kind}`)] : []),
      formatNumber(topic.value),
      <span key="share">{total > 0 ? `${Math.round((topic.value / total) * 100)}%` : "—"}</span>,
    ] };
  })} />;
}

function ConversationColumn({
  empty,
  items,
  label,
  timeZone,
  tone
}: {
  empty: string;
  items: BrandMonitoringHighlight[];
  label: string;
  timeZone: string;
  tone: "positive" | "negative";
}) {
  const t = useTranslations("SignalV2");
  const locale = useLocale();
  return (
    <section>
      <h3><span className={`signal-v2-tone-dot signal-v2-tone-dot--${tone}`} />{label}</h3>
      {items.length === 0 ? <p className="ui-secondary">{empty}</p> : (
        <div className="signal-v2-conversation-list">
          {items.map((item, index) => (
            <article key={item.id}>
              <span>{index + 1}</span>
              <div>
                <small>{prettify(item.platform)} · {formatDate(item.occurred_at, locale, timeZone)}</small>
                <p>{signalDisplayTextV1(item.text)}</p>
                <em>{localizedHighlightExplanation(item, t)}</em>
              </div>
              {item.url ? (
                <a aria-label={t("cards.conversations.openOriginal")} href={item.url} rel="noreferrer" target="_blank">
                  <ArrowUpRight size={15} />
                </a>
              ) : null}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

function mergeTopicBuckets(topics: BrandMonitoringBreakdown, narratives: BrandMonitoringBreakdown) {
  return [
    ...topics.buckets.map((bucket) => ({
      key: bucket.key,
      label: bucket.label,
      value: bucket.value ?? 0,
      kind: "topic" as const
    })),
    ...narratives.buckets.map((bucket) => ({
      key: bucket.key,
      label: bucket.label,
      value: bucket.value ?? 0,
      kind: "narrative" as const
    }))
  ].sort((a, b) => b.value - a.value);
}

function worstBreakdownState(first: string, second: string) {
  if (first === "not_available" || second === "not_available") {
    const available = first === "not_available" ? second : first;
    return ["not_available", "stale", "pending"].includes(available) ? available : "partial";
  }
  const order = ["fresh", "stale", "partial", "pending", "not_available"];
  return order[Math.max(order.indexOf(first), order.indexOf(second))] ?? "partial";
}

function preferredGranularity(start: string, end: string) {
  const days = Math.round((new Date(`${end}T12:00:00Z`).getTime() - new Date(`${start}T12:00:00Z`).getTime()) / 86_400_000) + 1;
  if (days <= 90) return "day";
  if (days <= 365) return "week";
  return "month";
}

function addTaxonomyComparisonParams(params: URLSearchParams) {
  const comparison = resolveLocalSignalComparison({
    mode: params.get("compare") ?? "previous_period",
    start: params.get("start") ?? "",
    end: params.get("end") ?? "",
    customStart: params.get("compareStart"),
    customEnd: params.get("compareEnd")
  });
  if (!comparison.date_range) return;
  params.set("comparison_start", comparison.date_range.start);
  params.set("comparison_end", comparison.date_range.end);
}

function localSignalAnalyticsSelection(args: {
  comparisonMode: SignalComparisonV1["mode"];
  comparisonStart?: string | null;
  comparisonEnd?: string | null;
  dimensions: SignalFilterV1["dimensions"];
  end: string;
  granularity: SignalFilterV1["granularity"];
  searchQuery: string;
  start: string;
  timezone: string;
}): { filter: SignalFilterV1; comparison: SignalComparisonV1 } {
  const filter: SignalFilterV1 = {
    contract_version: "signal-backend-v1",
    date_range: { start: args.start, end: args.end },
    timezone: args.timezone,
    granularity: args.granularity,
    dimensions: args.dimensions,
    ...(args.searchQuery ? { search_query: args.searchQuery } : {})
  };
  return {
    filter,
    comparison: resolveLocalSignalComparison({
      mode: args.comparisonMode,
      start: args.start,
      end: args.end,
      customStart: args.comparisonStart,
      customEnd: args.comparisonEnd
    })
  };
}

function resolveLocalSignalComparison(args: {
  mode: string;
  start: string;
  end: string;
  customStart?: string | null;
  customEnd?: string | null;
}): SignalComparisonV1 {
  const mode = args.mode as SignalComparisonV1["mode"];
  if (mode === "none") return { mode, date_range: null };
  if (mode === "custom") {
    return {
      mode,
      date_range: args.customStart && args.customEnd
        ? { start: args.customStart, end: args.customEnd }
        : null
    };
  }
  if (mode === "previous_year") {
    const start = shiftCalendarYear(args.start, -1);
    return {
      mode,
      date_range: {
        start,
        end: addCalendarDays(start, inclusiveCalendarDays(args.start, args.end) - 1)
      }
    };
  }
  if (mode === "previous_year_same_weekday") {
    return {
      mode,
      date_range: {
        start: addCalendarDays(args.start, -364),
        end: addCalendarDays(args.end, -364)
      }
    };
  }
  const duration = inclusiveCalendarDays(args.start, args.end);
  const end = addCalendarDays(args.start, -1);
  return {
    mode: "previous_period",
    date_range: {
      start: addCalendarDays(end, -(duration - 1)),
      end
    }
  };
}

function inclusiveCalendarDays(start: string, end: string) {
  return Math.round((epochDay(end) - epochDay(start)) / 86_400_000) + 1;
}

function addCalendarDays(value: string, amount: number) {
  return new Date(epochDay(value) + amount * 86_400_000).toISOString().slice(0, 10);
}

function shiftCalendarYear(value: string, amount: number) {
  const date = new Date(epochDay(value));
  const month = date.getUTCMonth();
  const day = date.getUTCDate();
  const shifted = new Date(Date.UTC(date.getUTCFullYear() + amount, month, 1));
  const lastDay = new Date(Date.UTC(shifted.getUTCFullYear(), month + 1, 0)).getUTCDate();
  shifted.setUTCDate(Math.min(day, lastDay));
  return shifted.toISOString().slice(0, 10);
}

function epochDay(value: string) {
  return Date.parse(`${value}T00:00:00.000Z`);
}

function alignStructuredPrevious(
  points: SignalBrandMonitoringV1["conversation_structure"]["previous_points"],
  length: number,
  metric: ConversationMetric
) {
  const values = points.map((point) => point[metric]);
  if (values.length >= length) return values.slice(values.length - length);
  return [...Array.from({ length: length - values.length }, () => null), ...values];
}

function platformTooltip(
  params: unknown,
  buckets: BrandMonitoringBreakdown["buckets"],
  total: number,
  t: ReturnType<typeof useTranslations>
) {
  if (!params || typeof params !== "object" || !("name" in params)) return "";
  const name = String((params as { name: unknown }).name);
  const bucket = buckets.find((candidate) => prettify(candidate.label) === name);
  if (!bucket) return "";
  const share = total > 0 ? bucket.sample_size / total : 0;
  return name+"\n"+formatNumber(bucket.sample_size)+" "+t("cards.platforms.mentions")+"\t"+formatPercent(share);
}

function driverLabel(item: BrandMonitoringThreadDriver) {
  const candidate = [item.title, item.text]
    .map((value) => value?.replace(/\s+/g, " ").trim() ?? "")
    .find((value) => value.replace(/["'`´“”‘’.,:;!?()[\]{}\-–—_/\\|]/g, "").trim().length >= 8)
    ?? `${prettify(item.platform)} · ${item.comment_count}`;
  return candidate.length > 42 ? `${candidate.slice(0, 39)}…` : candidate;
}

function driverTooltip(
  params: unknown,
  items: BrandMonitoringThreadDriver[],
  t: ReturnType<typeof useTranslations>,
  locale: string
) {
  if (!params || typeof params !== "object" || !("name" in params)) return "";
  const name = String((params as { name: unknown }).name);
  const item = items.find((candidate) => driverLabel(candidate) === name);
  if (!item) return "";
  return [driverLabel(item),t("cards.drivers.mentions")+"\t"+formatNumber(item.mention_count),t("cards.drivers.comments")+"\t"+formatNumber(item.comment_count),
    t("cards.drivers.interactions")+"\t"+formatCompact(item.interaction_count,locale)].join("\n");
}

function sentimentLabel(key: string, t: ReturnType<typeof useTranslations>) {
  const normalized = key.toLowerCase();
  if (normalized === "positive") return t("sentiment.positive");
  if (normalized === "negative") return t("sentiment.negative");
  if (normalized === "neutral") return t("sentiment.neutral");
  return t("sentiment.unknown");
}

function metricEmptyMessage(state: string, t: ReturnType<typeof useTranslations>) {
  if (state === "pending") return t("states.pending");
  if (state === "stale") return t("states.stale");
  if (state === "partial") return t("states.partial");
  return t("states.notAvailable");
}

function freshnessLabel(state: string, t: ReturnType<typeof useTranslations>) {
  if (state === "fresh") return t("freshness.fresh");
  if (state === "stale") return t("freshness.stale");
  if (state === "pending") return t("freshness.pending");
  if (state === "partial") return t("freshness.partial");
  return t("freshness.notAvailable");
}

function stateShortLabel(state: string, t: ReturnType<typeof useTranslations>) {
  if (state === "fresh") return t("stateShort.fresh");
  if (state === "pending") return t("stateShort.pending");
  if (state === "partial") return t("stateShort.partial");
  if (state === "stale") return t("stateShort.stale");
  return t("stateShort.notAvailable");
}

function sentimentColor(key: string) {
  const normalized = key.toLowerCase();
  if (normalized === "positive") return tokens.color["positive"];
  if (normalized === "negative") return tokens.color["danger"];
  if (normalized === "neutral") return tokens.color["muted"];
  return tokens.color["faint"];
}

function comparisonDelta(current: number, previous: number) {
  if (previous === 0) return current === 0 ? 0 : null;
  return (current - previous) / previous;
}

function formatSentimentDelta(delta: number | null) {
  if (delta == null) return "—";
  const percentage = new Intl.NumberFormat("es-MX", {
    maximumFractionDigits: 1
  }).format(Math.abs(delta) * 100);
  if (delta > 0) return `↑ ${percentage}%`;
  if (delta < 0) return `↓ ${percentage}%`;
  return "→ 0%";
}

function sentimentDeltaClass(delta: number | null) {
  if (delta == null || delta === 0) return undefined;
  return delta > 0 ? "signal-v2-trend--up" : "signal-v2-trend--down";
}

function sentimentTooltip(
  params: unknown,
  items: Array<{
    label: string;
    count: number;
    delta: number | null;
  }>,
  total: number,
  hasComparison: boolean,
  t: ReturnType<typeof useTranslations>
) {
  if (!params || typeof params !== "object" || !("name" in params)) return "";
  const name = String((params as { name: unknown }).name);
  const item = items.find((candidate) => candidate.label === name);
  if (!item) return "";
  const share = total > 0 ? (item.count / total) * 100 : 0;
  const shareLabel = new Intl.NumberFormat("es-MX", {
    maximumFractionDigits: 1
  }).format(share);
  return item.label+"\n"+formatNumber(item.count)+" "+t("cards.sentiment.mentions")+"\t"+shareLabel+"%"+
    (hasComparison?"\n"+t("cards.sentiment.vsPrevious")+"\t"+formatSentimentDelta(item.delta):"");
}

function localizedHighlightExplanation(
  item: BrandMonitoringHighlight,
  t: ReturnType<typeof useTranslations>
) {
  const tone = item.sentiment > 0
    ? t("cards.conversations.tonePositive")
    : t("cards.conversations.toneNegative");
  if (item.engagement > 0) {
    return t("cards.conversations.explanationEngagement", {
      tone,
      count: formatNumber(item.engagement)
    });
  }
  if (item.reach && item.reach > 0) {
    return t("cards.conversations.explanationReach", { tone });
  }
  return t("cards.conversations.explanationRecency", { tone });
}

function shortDate(value: string, locale: string) {
  return new Intl.DateTimeFormat(locale, { day: "numeric", month: "short" })
    .format(new Date(`${value.slice(0, 10)}T12:00:00Z`));
}

/**
 * A date in the language of the page. A calendar day is read as written. An instant given with the workspace's zone
 * is read on that clock, so the server and the browser print the same day wherever each one runs.
 */
function formatDate(value: string | null, locale: string, timeZone?: string) {
  if (!value) return "—";
  if (timeZone && value.length !== 10) return formatSignalEvidenceDateV1(value, locale, timeZone);
  return new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", year: "numeric" })
    .format(new Date(value.length === 10 ? `${value}T12:00:00Z` : value));
}

function formatNumber(value: number) {
  return new Intl.NumberFormat("es-MX", { maximumFractionDigits: 0 }).format(value);
}

function formatCompact(value: number, locale: string) {
  return new Intl.NumberFormat(locale, { notation: "compact", maximumFractionDigits: 1 }).format(value);
}

function formatPercent(value: number | null) {
  if (value == null) return "—";
  return new Intl.NumberFormat("es-MX", {
    style: "percent",
    maximumFractionDigits: 1
  }).format(value);
}

function formatDelta(value: number | null) {
  if (value == null) return "—";
  const sign = value > 0 ? "+" : "";
  return `${sign}${new Intl.NumberFormat("es-MX", { style: "percent", maximumFractionDigits: 1 }).format(value)}`;
}

function formatPointDelta(value: number) {
  const sign = value > 0 ? "+" : "";
  return `${sign}${new Intl.NumberFormat("es-MX", { maximumFractionDigits: 1 }).format(value * 100)} pp`;
}

function prettify(value: string) {
  return value.replace(/[_-]+/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function initials(value: string) {
  return value.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join("") || "N";
}

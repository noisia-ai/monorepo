"use client";

import tokens from "../../../../../packages/ui-tokens/tokens.json";
import { seriesColor } from "../ui/UiChart";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import {UiTeamOnly} from "../ui/UiProcess";
import {UiPage,UiRefresh} from "../ui/primitives/surfaces";
import {UiButton} from "../ui/UiButton";
import {UiChipRow, UiTag} from "../ui/UiTag";
import {UiSheet,UiSection,UiDisclosure} from "../ui/UiSheet";
import {UiNotice} from "../ui/UiFeedback";
import {UiMetric,UiMetrics} from "../ui/UiMetric";
import {UiFilterBar,AdaptiveFilter} from "../ui/UiFilterBar";
import {UiPeriodEditor,formatPeriod} from "../ui/UiPeriod";
import Link from "next/link";
import type { SignalWorkspaceTopicReadBundleV1, SignalWorkspaceTopicDetailV1 } from "@noisia/db";
import { ArrowClockwise, Gauge, Quotes } from "@phosphor-icons/react";
import { useLocale, useTranslations } from "next-intl";
import type { SignalFilterV1, SignalWorkspaceOverviewV1, SignalWorkspaceImportedOverviewV1, SignalWorkspaceTopicsOverviewV1, SignalWorkspaceDefinedInterestOverviewV1, SignalWorkspaceTopicEvidencePageV1 } from "@noisia/query-engine";
import { localizedSignalTopic } from "./signal-topic-localization";
import { SignalV2ModuleHeader } from "./SignalV2ModuleHeader";
import {UiStack} from "../ui/UiSheet";
import { SignalFinishedStudies } from "./SignalFinishedStudies";
import { SignalMentionAttributeFilters } from "./SignalMentionAttributeFilters";
import { setSignalMentionAttributeParamsV1, signalCountryChoiceV1, signalFocusChoiceV1 } from "./signal-mention-attribute-choice";
import { SignalReviewedTopics } from "./SignalListeningMap";
import { SignalAnalyticsFilter, type SignalAnalyticsFilterSelection } from "./SignalAnalyticsFilter";
import { SignalDataScopeFilter } from "./SignalDataScopeFilter";
import { SignalEChart } from "./SignalEChart";
import { SignalWorkspaceTopicDetailMetrics, validNativeTopicDetail } from "./SignalWorkspaceTopicDetail";
import { SignalSourceIcon } from "./SignalSourceIcon";
import { SignalEvidenceDrawer } from "./SignalEvidenceDrawer";
import { SignalConsumerEvidence } from "./SignalConsumerEvidence";
import { SignalTopicsKpi, SignalTopicsRankingCard, SignalTopicsRankingList } from "./SignalTopicsPrimitives";
import { buildSignalTopicTrendOption } from "./SignalTopicChartOptions";
import { signalConsumerMessageKeyV1, signalIndicatorsOfPositionV1 } from "./signal-position-wording";

const baseSections = ["topics", "narratives", "noise", "unresolved"] as const;
type NativeTopicSection = typeof baseSections[number] | "interests";
type ConversationSegment = "all" | "conversation" | "advertising" | "hashtags";
type ComputedTopics = SignalWorkspaceTopicsOverviewV1 | SignalWorkspaceDefinedInterestOverviewV1;

/** Whether a reader is serving the last valid map while newer data waits to be processed. */
export function signalNewDataPendingV1(data: { is_current: boolean; limitations?: readonly string[] | null }): boolean {
  return data.is_current && (data.limitations ?? []).includes("new_data_not_processed");
}

/** Older workspace catalogues did not carry a kind. Treat them as Topics while
 * consolidated catalogues preserve the server-owned editorial kind. */
export function workspaceTermsForSectionV1(data: ComputedTopics, section: "topics" | "narratives" | "interests") {
  if (section === "interests") return data.terms.filter(item => item.basis === "defined_interest");
  const kind = section === "narratives" ? "narrative" : "topic";
  return data.terms.filter(item => (item.kind === "narrative" ? "narrative" : "topic") === kind
    && (!data.population_segments || item.basis !== "defined_interest"));
}

/** Relationship links may cross the analyst-interest and topic sections. */
export function selectWorkspaceTermV1(data: ComputedTopics, key: string,
  selectSection: (section: NativeTopicSection) => void, selectKey: (key: string) => void): void {
  const term = data.terms.find(item => item.term_key === key);
  if (!term) return;
  const next = term.basis === "defined_interest" && data.population_segments ? "interests"
    : term.kind === "narrative" ? "narratives" : "topics";
  selectSection(next);
  selectKey(key);
}

type WorkspaceTopicsProps = {
  studyBase?:string;
  manageStudies?: React.ReactNode;
  initialBundle?: SignalWorkspaceTopicReadBundleV1 | null;
  brandName: string;
  data: ComputedTopics; loading: boolean; manageTopicsHref: string | null;
  onApplyFilter: (selection: SignalAnalyticsFilterSelection) => Promise<boolean>;
  onRefresh?: () => Promise<boolean>;
  onConversationSegment?: (segment: ConversationSegment) => Promise<boolean>;
  /** Reads the page again for another country or another relevance. Without it the two filters are not offered. */
  onAttributeChoice?: (choice: { country?: string; focus?: string }) => Promise<boolean>; surface?: "summary" | "topics" | "consumers"; onOpenTopics?: () => void; refreshFailed?: boolean;
  onOpenMention?: (mentionId: string) => void;
  /** False for a client in the single app. The per-mention signal of motivators and barriers stays with the team until it is validated. */
  teamView?: boolean;
  onOpenMentions: () => void;
  workspaceTimezone: string;
};

export function validInitialTopicBundle(bundle: SignalWorkspaceTopicReadBundleV1 | null | undefined, data: ComputedTopics) {
  const term = workspaceTermsForSectionV1(data, "topics")[0];
  if (!bundle || bundle.contract_version !== "signal-workspace-topic-read-bundle-v1" || !data.is_current || !term
    || bundle.overview.workspace_id !== data.workspace_id || bundle.overview.scope_digest !== data.scope_digest
    || bundle.overview.observed_at !== data.observed_at || !bundle.overview.is_current) return null;
  const identity = { workspace_id: data.workspace_id, generation_id: term.interest_generation_id ?? data.generation_id,
    scope_digest: data.scope_digest, kind: "topic" as const, term_key: term.term_key };
  const evidence = bundle.evidence;
  return validNativeTopicDetail(bundle.detail, identity) && evidence?.contract_version === "signal-workspace-topic-evidence-v1"
    && evidence.workspace_id === identity.workspace_id && evidence.generation_id === identity.generation_id
    && evidence.scope_digest === identity.scope_digest && evidence.term_key === identity.term_key && evidence.kind === identity.kind ? bundle : null;
}

export function SignalV2WorkspaceTopics(props: Omit<WorkspaceTopicsProps, "data"> & { data: SignalWorkspaceOverviewV1 }) {
  return props.data.source === "workspace_imported"
    ? <SignalImportedTopics {...props} data={props.data} />
    : <SignalComputedWorkspaceTopics {...props} data={props.data} />;
}

function SignalImportedTopics({ manageStudies, data, loading, manageTopicsHref, onOpenMentions, onRefresh, refreshFailed }: Omit<WorkspaceTopicsProps, "data"> & { data: SignalWorkspaceImportedOverviewV1 }) {
  const t = useTranslations("SignalV2");
  return <div className="signal-v2-tn signal-v2-tn--workspace">
    <SignalV2ModuleHeader icon={<Quotes size={20} weight="fill" />} title={t("workspaceTopics.title")}
      subtitle={t("imported.classificationPending")} status={t("imported.status")}
      aside={manageTopicsHref ? <Link className="signal-v2-filter" href={manageTopicsHref} prefetch={false}>{t("workspaceTopics.manage")}</Link> : null}
      controls={<>{manageStudies}<button className="signal-v2-filter" type="button" disabled={loading} onClick={() => void onRefresh?.()}>
        <ArrowClockwise size={16} />{t("workspaceTopics.refresh")}</button></>} />
    {refreshFailed ? <div className="signal-v2-error" role="alert">{t("workspaceTopics.refreshError")}</div> : null}
    <section className="signal-v2-tn__empty" aria-busy={loading} role="status">
      <Quotes size={24} aria-hidden /><strong>{t("imported.topicsTitle")}</strong>
      <p>{t("imported.topicsBody", { count: data.denominator })}</p>
      <button className="signal-v2-filter" type="button" onClick={onOpenMentions}>{t("coverage.open")}</button>
    </section>
  </div>;
}

function SignalComputedWorkspaceTopics({ studyBase, manageStudies, initialBundle, brandName, data, loading, manageTopicsHref, onApplyFilter, onRefresh, onConversationSegment, onAttributeChoice, surface = "topics", onOpenTopics, onOpenMention, onOpenMentions, refreshFailed = false, teamView = true, workspaceTimezone }: WorkspaceTopicsProps) {
  const periodLabel = useTranslations("Controls");
  const t = useTranslations("SignalV2.workspaceTopics"), locale = useLocale();
  const [selectedKey, setSelectedKey] = useState<string | null>(data.terms[0]?.term_key ?? null);
  const [termLimit, setTermLimit] = useState(50);
  const [section, setSection] = useState<NativeTopicSection>("topics");
  const [rankingView, setRankingView] = useState<"list" | "chart">("list");
  const tabsId = useId();
  const tabButtons = useRef<Array<HTMLButtonElement | null>>([]);

  const refreshCallback = useRef(onRefresh); refreshCallback.current = onRefresh;
  const initial = validInitialTopicBundle(initialBundle, data);
  const [drawer, setDrawer] = useState(false);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState<SignalWorkspaceTopicEvidencePageV1 | null>(initial?.evidence ?? null);
  const [detail, setDetail] = useState<SignalWorkspaceTopicDetailV1 | null>(initial?.detail ?? null);
  const consumedInitial = useRef<SignalWorkspaceTopicReadBundleV1 | null>(null);
  const request = useRef<AbortController | null>(null), sequence = useRef(0);
  const mfp = data.membership_population;
  // The kind of map, read from its counts when the reader has them and from what the server says of them when it kept
  // them for itself.
  const cut = data.reader_cut;
  const membership = Boolean(mfp) || Boolean(cut?.membership);
  const consolidated = cut ? cut.consolidated : data.coverage.noise !== null;
  // The totals of what was processed (put in a topic, left out, pending, the groups of the map) are the team's. Anyone
  // else is shown the collected conversation and its topics, each with its mentions.
  const processedShown = teamView && !cut;
  const everySection: readonly NativeTopicSection[] = data.population_segments
    ? ["topics", "interests", "narratives", "noise", "unresolved"] : baseSections;
  const sections: readonly NativeTopicSection[] = processedShown ? everySection : everySection.filter(key => key !== "noise" && key !== "unresolved");
  const sectionKind = section === "narratives" ? "narrative" : "topic";
  const sectionTerms = useMemo(() => workspaceTermsForSectionV1(data, section === "narratives" ? "narratives" : section === "interests" ? "interests" : "topics")
    .map(item => localizedSignalTopic(item, locale)), [data, section, locale]);
  const term = sectionTerms.find(item => item.term_key === selectedKey) ?? sectionTerms[0] ?? null;
  const termGeneration = term?.interest_generation_id ?? data.generation_id;
  const termKey = term?.term_key ?? null;
  const massPopulation = Boolean(data.population_segments);
  const canReadTerm = Boolean(term && (termGeneration || term.basis === "concept_membership" || massPopulation));
  // The last valid map is being served and newer data waits to be added to it: everything on screen still holds.
  const newDataPending = signalNewDataPendingV1(data);
  const readBlocked = useRef(loading || refreshFailed || !data.is_current);
  readBlocked.current = loading || refreshFailed || !data.is_current;
  const inspectionSnapshot = massPopulation ? null : data.observed_at;
  const evidence = page?.scope_digest === data.scope_digest && page.kind === sectionKind && page.term_key === term?.term_key
    && page.workspace_id === data.workspace_id && data.is_current ? page : null;
  const dateFrom = data.filters.date_from ?? data.available_dates.date_from;
  const dateTo = data.filters.date_to ?? data.available_dates.date_to;
  const filter: SignalFilterV1 | null = dateFrom && dateTo ? { contract_version: "signal-backend-v1", date_range: { start: dateFrom, end: dateTo },
    timezone: workspaceTimezone, granularity: "day", dimensions: {} } : null;
  const number = (value: number) => value.toLocaleString(locale);
  const share = (value: number | null) => value === null ? "—" : new Intl.NumberFormat(locale,
    { style: "percent", maximumFractionDigits: 1 }).format(value);
  const read = useCallback(async (cursor?: string) => {
    if (!termKey || !canReadTerm || !data.is_current || readBlocked.current || request.current?.signal.aborted === false) return;
    request.current?.abort(); const controller = new AbortController(); request.current = controller;
    const version = ++sequence.current; setReading(true); setError(null);
    const params = new URLSearchParams({ view: "all_conversations", scope_digest: data.scope_digest, limit: "25" });
    if (data.filters.conversation_segment) params.set("conversation_segment", data.filters.conversation_segment);
    setSignalMentionAttributeParamsV1(params, { countries: data.filters.countries, category_focus: data.filters.category_focus });
    if (data.filters.date_from) params.set("date_from", data.filters.date_from);
    if (data.filters.date_to) params.set("date_to", data.filters.date_to);
    if (cursor) params.set("cursor", cursor);
    try {
      const response = await fetch(`/api/data-os/signal/${data.workspace_id}/topics-narratives/${sectionKind}/${encodeURIComponent(termKey)}/${cursor ? "evidence" : "inspection"}?${params}`,
        { cache: "no-store", signal: controller.signal });
      if (controller.signal.aborted || version !== sequence.current) return;
      if (!response.ok) {
        if ([401, 403, 404, 409].includes(response.status)) { setPage(null); setDetail(null); }
        throw new Error([401, 403, 404, 409].includes(response.status) ? "evidenceStale" : "evidenceError");
      }
      const payload = await response.json() as SignalWorkspaceTopicEvidencePageV1 | SignalWorkspaceTopicReadBundleV1;
      const body = cursor ? payload as SignalWorkspaceTopicEvidencePageV1 : (payload as SignalWorkspaceTopicReadBundleV1).evidence;
      const inspected = cursor ? null : payload as SignalWorkspaceTopicReadBundleV1;
      if (controller.signal.aborted || version !== sequence.current) return;
      if (!body || body.contract_version !== "signal-workspace-topic-evidence-v1" || body.workspace_id !== data.workspace_id
        || body.generation_id !== termGeneration || body.scope_digest !== data.scope_digest || body.kind !== sectionKind || body.term_key !== termKey) {
        setPage(null); throw new Error("evidenceStale");
      }
      if (inspected) {
        if (inspected.contract_version !== "signal-workspace-topic-read-bundle-v1"
          || inspected.overview.workspace_id !== data.workspace_id || inspected.overview.scope_digest !== data.scope_digest
          || !inspected.overview.is_current || !validNativeTopicDetail(inspected.detail, {
            workspace_id: data.workspace_id, generation_id: termGeneration, scope_digest: data.scope_digest, kind: sectionKind, term_key: termKey })) {
          setDetail(null); setPage(null); throw new Error("evidenceStale");
        }
        setDetail(inspected.detail);
      }
      setPage(previous => cursor && previous?.scope_digest === body.scope_digest && previous.kind === body.kind && previous.term_key === body.term_key
        ? { ...body, items: [...previous.items, ...body.items.filter(item => !previous.items.some(prior => prior.mention_id === item.mention_id))] }
        : body);
    } catch (cause) {
      if (!controller.signal.aborted && version === sequence.current) setError(cause instanceof Error ? cause.message : "evidenceError");
    } finally {
      if (!controller.signal.aborted && version === sequence.current) setReading(false);
      if (request.current === controller) request.current = null;
    }
  }, [canReadTerm, data.filters.conversation_segment, data.filters.date_from, data.filters.date_to, data.filters.countries, data.filters.category_focus, data.is_current, data.scope_digest, data.workspace_id, sectionKind, termKey, termGeneration]);
  useEffect(() => {
    const fence = sequence;
    sequence.current++; request.current?.abort(); setError(null); setReading(false); setDrawer(false);
    if (initial !== consumedInitial.current && initial?.detail && initial.detail.term_key === termKey && initial.detail.kind === sectionKind) {
      consumedInitial.current = initial; setPage(initial.evidence); setDetail(initial.detail);
    } else {
      setPage(null); setDetail(null);
      // Mass pages load detail and examples from their explicit action.
      if (!massPopulation && surface !== "consumers" && (section === "topics" || section === "interests" || section === "narratives" || surface === "summary") && data.is_current) void read();
    }
    return () => { fence.current++; request.current?.abort(); };
  }, [read, inspectionSnapshot, section, surface, initial, termKey, sectionKind, data.is_current, massPopulation]);
  useEffect(() => {
    if (!loading && !refreshFailed) return;
    request.current?.abort(); sequence.current++; setReading(false);
  }, [loading, refreshFailed]);
  useEffect(() => {
    if (!data.is_processing || loading || refreshFailed || !onRefresh) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const schedule = () => {
      if (timer) clearTimeout(timer);
      if (document.visibilityState !== "visible") return;
      timer = setTimeout(() => { void refreshCallback.current?.(); }, 10_000);
    };
    schedule(); document.addEventListener("visibilitychange", schedule);
    return () => { clearTimeout(timer); document.removeEventListener("visibilitychange", schedule); };
  }, [data.workspace_id, data.observed_at, data.is_processing, loading, refreshFailed, onRefresh]);
  const refresh = async () => {
    return onRefresh ? onRefresh() : filter ? onApplyFilter({ start: filter.date_range.start, end: filter.date_range.end,
      comparisonMode: "none", dimensions: {}, searchQuery: "" }) : false;
  };
  const visibleTerms = sectionTerms.slice(0, surface === "summary" ? 10 : termLimit);
  const selectSection = (next: NativeTopicSection) => {
    request.current?.abort(); sequence.current++; setReading(false); setDrawer(false); setSection(next);
  };
  const studyWords = useTranslations("StudyPages");
  const select = (key: string) => selectWorkspaceTermV1(data, key, selectSection, setSelectedKey);
  if (surface === "consumers") {
    const range = dateFrom && dateTo ? {from:dateFrom,to:dateTo} : null;
    return <UiPage crumbs={brandName}
      title={t(teamView ? "consumers.title" : "consumers.clientTitle")}
      subtitle={t("consumers.clientScope")}
      actions={teamView ? manageStudies : undefined}>
      {refreshFailed && <UiNotice tone="error">{t("refreshError")}</UiNotice>}
      <SignalFinishedStudies key={data.workspace_id} workspaceId={data.workspace_id} team={teamView} base={studyBase} timezone={workspaceTimezone}/>
      <UiTeamOnly audience={teamView?"team":"client"} label={studyWords("team")}>{()=>
        <UiDisclosure title={studyWords("classification")}><UiStack>
        <UiChipRow><UiTag tone={data.is_current && !newDataPending ? "positive" : "warning"}>
          {t(data.is_current ? newDataPending ? "newData" : "current" : "stale")}
        </UiTag>{t("consumers.scope")}</UiChipRow>
        <UiFilterBar>
        {range && <AdaptiveFilter label={periodLabel("period")} value={formatPeriod(range,locale)} disabled={loading}>
          {(close,phone)=><UiPeriodEditor phone={phone} value={range} timezone={workspaceTimezone}
            earliest={data.available_dates.date_from ?? range.from} today={data.available_dates.date_to ?? range.to}
            onCancel={close} onApply={({from,to})=>{
              close();
              void onApplyFilter({start:from,end:to,comparisonMode:"none",dimensions:{},searchQuery:""});
            }}/>}
        </AdaptiveFilter>}
        <UiButton disabled={loading} onClick={()=>void refresh()}>{t("refresh")}</UiButton>
      </UiFilterBar>
        <UiRefresh busy={loading}><SignalWorkspaceConsumerIndicators data={data} loading={loading} showHeading={false}
        workspaceTimezone={workspaceTimezone} onOpenMention={onOpenMention}/></UiRefresh></UiStack></UiDisclosure>}</UiTeamOnly>
    </UiPage>;
  }
  return <div className="signal-v2-tn signal-v2-tn--workspace">
    <SignalV2ModuleHeader icon={surface === "summary" ? <Gauge size={20} weight="fill" /> : <Quotes size={20} weight="fill" />} title={t(surface === "summary" ? "summaryTitle" : "title")} subtitle={t("scope")}
      status={t(data.is_processing ? "updating" : data.is_current ? newDataPending ? "newData" : data.interpretation_coverage?.complete === false ? "partialCurrent" : "current" : "stale")}
      aside={manageTopicsHref ? <Link className="signal-v2-filter" href={manageTopicsHref} prefetch={false}>{t("manage")}</Link> : null}
      controls={<>{data.population_segments && onConversationSegment ? <label className="signal-v2-filter">
        <span>{t("conversationSegment.label")}</span>
        <select aria-label={t("conversationSegment.label")} disabled={loading}
          value={data.filters.conversation_segment ?? "all"}
          onChange={event => void onConversationSegment(event.target.value as ConversationSegment)}>
          {(["conversation", "advertising", "hashtags", "all"] as const).map(segment => <option key={segment} value={segment}>
            {t(`conversationSegment.${segment}`)}
          </option>)}
        </select>
      </label> : null}{data.population_segments && onAttributeChoice ? <SignalMentionAttributeFilters workspaceId={data.workspace_id} disabled={loading}
        country={signalCountryChoiceV1(data.filters)} focus={signalFocusChoiceV1(data.filters)} onChange={choice => void onAttributeChoice(choice)} /> : null}{filter ? <SignalAnalyticsFilter boundedToCoverage filter={filter} comparison={{ mode: "none", date_range: null }}
        coverage={{ date_from: data.available_dates.date_from, date_through: data.available_dates.date_to }} loading={loading}
        showComparison={false} onApply={selection => onApplyFilter({ ...selection, comparisonMode: "none", dimensions: {}, searchQuery: "" })} /> : null}
        {dateFrom && dateTo ? <SignalDataScopeFilter brandName={brandName} coverageFrom={dateFrom} coverageThrough={dateTo}
          disabled={loading} mentionCount={data.denominator} onOpenMentions={onOpenMentions} /> : null}
        <button className="signal-v2-filter" type="button" disabled={loading} onClick={() => void refresh()}><ArrowClockwise size={16} />{t("refresh")}</button>
        <span>{t("workspaceTimezone", { timezone: workspaceTimezone })}</span></>} />
    {refreshFailed ? <div className="signal-v2-error" role="alert">{t("refreshError")}</div> : null}
    <SignalReviewedTopics enabled={surface === "topics"} workspaceId={data.workspace_id} segment={data.filters.conversation_segment} filters={data.filters} refreshKey={data.observed_at}
      clientView={!teamView} servedFromMap={Boolean(data.population_segments)}
      period={{ date_from: data.filters.date_from, date_to: data.filters.date_to, timezone: data.filters.timezone ?? workspaceTimezone }}>
    {data.consumer_indicators && teamView ? <SignalWorkspaceConsumerIndicators data={data} loading={loading}
      workspaceTimezone={workspaceTimezone} onOpenMention={onOpenMention} /> : null}
    <div aria-busy={loading} className={`signal-v2-tn__data-stage${loading ? " signal-v2-dashboard-stage--loading" : ""}`}>
    {surface === "topics" ? <div className="signal-v2-tn__switch signal-v2-tn__switch--native" role="tablist" aria-label={t("sections.label")}>
      {sections.map((key, index) => <button key={key} type="button" role="tab" id={`${tabsId}-${key}`}
        aria-controls={`${tabsId}-panel`} aria-selected={section === key} tabIndex={section === key ? 0 : -1}
        ref={element => { tabButtons.current[index] = element; }} onClick={() => selectSection(key)}
        onKeyDown={event => {
          const next = event.key === "Home" ? 0 : event.key === "End" ? sections.length - 1
            : event.key === "ArrowRight" ? (index + 1) % sections.length
            : event.key === "ArrowLeft" ? (index + sections.length - 1) % sections.length : null;
          if (next === null) return;
          event.preventDefault(); selectSection(sections[next]!); tabButtons.current[next]?.focus();
        }}>{t(mfp && key === "noise" ? "mfp.unrelated" : mfp && key === "unresolved" ? "mfp.without_concept" : `sections.${key}`)}<span>{key === "topics" ? number(workspaceTermsForSectionV1(data, "topics").length)
          : key === "interests" ? number(workspaceTermsForSectionV1(data, "interests").length)
          : key === "narratives" ? consolidated || membership ? number(workspaceTermsForSectionV1(data, "narratives").length) : t("sections.unavailable")
          : key === "noise" ? mfp ? number(mfp.unrelated) : data.coverage.noise === null ? t("sections.unavailable") : number(data.coverage.noise)
          : mfp ? number(mfp.without_concept) : data.coverage.unresolved === null ? t("sections.unavailable") : number(data.coverage.unresolved)}</span></button>)}
    </div> : null}
    <div id={`${tabsId}-panel`} role={surface === "topics" ? "tabpanel" : undefined}
      aria-labelledby={surface === "topics" ? `${tabsId}-${section}` : undefined} tabIndex={surface === "topics" ? 0 : undefined}>
    {surface === "topics" && (section === "noise" || section === "unresolved" || section === "narratives" && !consolidated && !membership)
      ? <SignalWorkspaceTopicDisposition section={section} data={data} />
      : !sectionTerms.length ? <section className="signal-v2-tn__empty"><Quotes size={24} />
        <strong>{t(data.is_processing ? "emptyPreparing" : section === "narratives" ? "emptyNarratives" : "empty")}</strong>
        <p>{t(data.is_processing ? "emptyPreparingBody" : section === "narratives" ? "emptyNarrativesBody" : "emptyBody")}</p>
      </section> : <div className="signal-v2-tn__grid">
      <SignalTopicsRankingCard activeView={rankingView} eyebrow={t("rankingEyebrow")} onViewChange={setRankingView}
        title={t(section === "interests" ? "selectedInterests" : sectionKind === "narrative" ? "selectedNarratives" : "selectedTopics")}
        viewLabel={t(sectionKind === "narrative" ? "narrativesRankingView" : "rankingView")} views={[
          { key: "chart", label: t("chart") }, { key: "list", label: t("list") }
        ]}>
        {rankingView === "list" ? <SignalTopicsRankingList labels={{ term: t(sectionKind), count: t("mentions"), share: t("share") }}
          selectedKey={term?.term_key ?? null} onSelect={select} entries={visibleTerms.map(item => ({ key: item.term_key,
            label: item.label, count: item.mention_count, formattedCount: number(item.mention_count), share: share(item.share_of_corpus) }))} />
          : <><p className="signal-v2-tn__evidence-intro">{t(sectionKind === "narrative" ? "narrativesChartHelp" : "chartHelp")}</p>
            <SignalEChart ariaLabel={t(sectionKind === "narrative" ? "selectedNarratives" : "selectedTopics")} onDatumClick={select}
              option={nativeTopicsVolumeChartV1(visibleTerms, term?.term_key ?? null, t("mentions"), locale)} /></>}
        {surface === "topics" && sectionTerms.length > termLimit ? <button className="signal-v2-filter" type="button" onClick={() => setTermLimit(value => value + 50)}>{t("more")}</button> : null}
        {surface === "summary" && onOpenTopics ? <button className="signal-v2-filter" type="button" onClick={onOpenTopics}>{t("openTopics")}</button> : null}
      </SignalTopicsRankingCard>
      <section className="signal-v2-card signal-v2-tn__detail" aria-label={t(sectionKind === "narrative" ? "narrativeDetailTitle" : "detailTitle")}>
        <header className="signal-v2-card__heading"><div><small>{t("definition")}</small><h2>{t(sectionKind === "narrative" ? "narrativeDetailTitle" : "detailTitle")}</h2></div></header>
        <div className="signal-v2-tn__definition"><strong>{term?.label}</strong><p>{term?.definition}</p>
          {term?.localization ? <div className="signal-v2-tn__original">
            <small>{t("corpusOriginal", { language: term.localization.original_language })}</small>
            <strong lang={term.localization.original_language}>{term.localization.original.name}</strong>
            <p lang={term.localization.original_language}>{term.localization.original.definition}</p>
          </div> : null}
        </div>
        <div className="signal-v2-tn__term-metrics">
          <article><small>{t("mentions")}</small><strong>{number(term?.mention_count ?? 0)}</strong></article>
          <article><small>{t("share")}</small><strong>{share(term?.share_of_corpus ?? null)}</strong></article>
          <article><small>{t("definitionVersion")}</small><strong>{number(term?.definition_revision ?? 0)}</strong></article>
        </div>
        <div className="signal-v2-tn__evidence-intro"><p>{t(sectionKind === "narrative" ? "narrativeMembership"
          : term?.basis === "concept_membership" ? "mfp.membership" : term?.basis === "defined_interest" ? "definedMembership" : "membership", { count: term?.mention_count ?? 0 })}</p>
          <p>{term?.basis === "concept_membership" ? t("mfp.quality") : term?.basis === "defined_interest" ? t("definedQuality") : t("traceability")}</p></div>
        <div className="signal-v2-tn__detail-actions"><button className="signal-v2-tn__button" type="button" disabled={loading || refreshFailed || !term || term.evidence_available === false || !data.is_current}
          onClick={() => { if (readBlocked.current) return; setDrawer(true); if (!evidence && !reading) void read(); }}><Quotes size={15} />{t(massPopulation ? "detailsAndEvidence" : "evidence")}</button></div>
        {term?.evidence_available === false ? <p className="signal-v2-tn__evidence-intro">{t("definedEvidencePending")}</p> : null}
        {term && (!massPopulation || detail || reading || error) ? <>{error ? <p role="alert">{t("detailMetrics.error")} <button className="signal-v2-filter" type="button" onClick={() => void read()}>{t("detailMetrics.retry")}</button></p> : null}
          <SignalWorkspaceTopicDetailMetrics terms={data.terms} detail={data.is_current && detail && validNativeTopicDetail(detail, {
            workspace_id: data.workspace_id, generation_id: termGeneration, scope_digest: data.scope_digest, kind: sectionKind, term_key: term.term_key }) ? detail : null}
            loading={reading && !error} onSelect={select} /></> : null}
        {term?.evidence_available !== false && (!massPopulation || evidence || reading || error) ? <div className="signal-v2-tn__preview"><strong>{t(term?.basis !== "computed_cluster" ? "membershipEvidence" : "detailMetrics.evidence")}</strong>
          {evidence?.items.slice(0, 5).map(item => <button key={item.mention_id} type="button" onClick={() => setDrawer(true)}>
            <span><SignalSourceIcon label={item.platform} platform={item.platform} size={15} />{item.platform}</span><p>{item.text}</p>
          </button>)}
          {!evidence?.items.length ? <p>{t(reading ? "loading" : "noEvidence")}</p> : null}
          {error ? <p role="alert">{t(error === "evidenceStale" ? "evidenceStale" : "evidenceError")}</p> : null}
        </div> : null}
      </section>
    </div>}
    </div>
    {processedShown && (section === "topics" || section === "interests" || section === "narratives" || surface === "summary") && data.series.length ? <section className="signal-v2-card"><header className="signal-v2-card__heading"><h2>{t(consolidated ? "editorialTrend" : "trend")}</h2></header>
      <SignalEChart ariaLabel={t(consolidated ? "editorialTrend" : "trend")} option={buildSignalTopicTrendOption(data.series.map(item => ({
        label: formatTopicDate(item.date, locale), value: item.assigned_unique
      })), t(consolidated ? "assignedEditorial" : "assigned"), false)} />
    </section> : null}
    <section aria-label={t(membership ? "mfp.source" : data.source === "workspace_defined_interest" ? "definedSource" : "computed")} className="signal-v2-tn__operations">
      <div className="signal-v2-tn__coverage-note" role="status"><div><strong>{t(membership ? "mfp.source" : data.source === "workspace_defined_interest" ? "definedSource" : "computed")}</strong><p>{t(membership ? "mfp.quality" : data.source === "workspace_defined_interest" ? "definedQuality" : "quality")}</p>
        {!data.is_current ? <p>{t("staleBody")}</p> : null}
        {data.is_current && newDataPending ? <p role="status">{t("newDataBody")}</p> : null}
        {processedShown && data.interpretation_coverage ? <p>{t(data.interpretation_coverage.complete ? "interpretationComplete" : "interpretationPartial", {
          done: data.interpretation_coverage.interpreted_unit_count, total: data.interpretation_coverage.expected_unit_count })}</p>
          : data.generation_id && processedShown ? <p>{t("interpretationUnknown")}</p> : null}
        {processedShown && !mfp && data.coverage.unresolved !== null && data.coverage.unresolved > 0
          ? <p>{t(consolidated ? "unresolvedCoverage" : "pendingCoverage", { count: data.coverage.unresolved })}</p> : null}
        {data.is_processing ? <p>{t("processing")}</p> : null}
      </div></div>
      <div className="signal-v2-tn__kpis">
        {!processedShown ? <SignalTopicsKpi label={t(membership ? "mfp.denominator" : "denominator")} value={number(data.denominator)}
            secondary={t(membership ? "mfp.rootUnit" : "metricCaption.denominator")}
            help={{ title: t(membership ? "mfp.denominator" : "denominator"), body: t(membership ? "mfp.help.denominator" : "metricHelp.denominator") }} />
          : mfp ? ([["denominator", data.denominator], ["selected", data.coverage.assigned_unique],
          ["relevant", mfp.relevant], ["unrelated", mfp.unrelated], ["spam", mfp.spam], ["unknown", mfp.unknown],
          ["without_concept", mfp.without_concept]] as const).map(([key, value]) => <SignalTopicsKpi key={key}
            label={t(`mfp.${key}`)} secondary={t("mfp.rootUnit")} value={value === null ? "—" : number(value)}
            help={{title: t(`mfp.${key}`), body: t(`mfp.help.${key}`)}} />) : ([["denominator", data.denominator], [consolidated ? "assignedEditorial" : "assigned", data.coverage.assigned_unique],
          [consolidated ? "noise" : "abstained", data.coverage.noise ?? data.coverage.abstained],
          [consolidated ? "unresolved" : "pending", data.coverage.unresolved]] as const)
          .map(([label, value]) => <SignalTopicsKpi key={label} label={t(label)} value={value === null ? "—" : number(value)}
            help={{ title: t(label), body: t(`metricHelp.${label}`) }} secondary={t(`metricCaption.${label}`)} />)}
      </div>
      {processedShown ? <p className="signal-v2-tn__evidence-intro">{t(mfp ? "mfp.denominatorHelp" : consolidated ? "denominatorHelpEditorial" : "denominatorHelp")}{data.coverage.withheld > 0 ? ` ${t("withheld", { count: data.coverage.withheld })}` : ""}</p> : null}
    </section>
    {!consolidated && !membership ? <p className="signal-v2-tn__evidence-intro">{t("noNarratives")}</p> : null}
    </div>
    {drawer && term && term.evidence_available !== false ? <SignalEvidenceDrawer ariaLabel={t("evidence")} closeLabel={t("close")} eyebrow={t(term.basis !== "computed_cluster" ? "membershipEvidence" : "computed")} title={term.label} intro={t(term.basis === "concept_membership" ? "mfp.quality" : term.basis === "defined_interest" ? "definedQuality" : "quality")}
      timeZone={workspaceTimezone}
      records={(evidence?.items ?? []).map(item => ({ id: item.mention_id, body: item.text, occurredAt: item.occurred_at,
        platform: item.platform, originalUrl: item.url, quote: "quote" in item && typeof item.quote === "string" ? item.quote : null,
        provenanceLabel: item.evidence_origin === "human_correction" ? t("humanCorrection")
          : item.decision_citation ? t("citedDecision") : null }))}
      loading={reading} loadingLabel={t("loading")} emptyLabel={t("noEvidence")} errorMessage={error ? t(error === "evidenceStale" ? "evidenceStale" : "evidenceError") : null}
      onClose={() => { request.current?.abort(); sequence.current++; setDrawer(false); setReading(false); }}
      onOpenEnriched={onOpenMention ? record => { setDrawer(false); onOpenMention(record.id); } : undefined}
      onLoadMore={evidence?.next_cursor ? () => void read(evidence.next_cursor!) : error && data.is_current ? () => void read() : undefined}
      loadMoreLabel={t(error ? "refresh" : "more")} openOriginalLabel={t("original")} openingEnrichedLabel={t("loading")} viewEnrichedLabel={t("openMention")} /> : null}
    </SignalReviewedTopics>
  </div>;
}

export function SignalWorkspaceConsumerIndicators({ data, loading, showHeading = true, workspaceTimezone = "UTC", onOpenMention }: {
  data: ComputedTopics; loading: boolean; showHeading?: boolean; workspaceTimezone?: string; onOpenMention?: (id: string) => void;
}) {
  const t = useTranslations("SignalV2.workspaceTopics"), locale = useLocale();
  const indicators = data.consumer_indicators, ofPosition = signalIndicatorsOfPositionV1(indicators), title = t(signalConsumerMessageKeyV1("title", ofPosition));
  const base = indicators ? t("consumers.teamBase", {processed: indicators.processed, eligible: indicators.eligible}) : "";
  const keys = ["trigger", "barrier", ...(indicators?.mixed === undefined ? [] : ["mixed" as const]), "none", "intermediate"] as const;
  return <UiSheet label={title}>
    <UiSection title={showHeading ? title : undefined} description={showHeading ? t("consumers.scope") : undefined}>
      {indicators ? <>
        <UiMetrics>{keys.map(key=><UiMetric key={key}
          label={key === "trigger" || key === "barrier" ? t(signalConsumerMessageKeyV1(key, ofPosition)) : t(`consumers.${key}`)}
          value={(indicators[key] ?? 0).toLocaleString(locale)} sharedBase base={base}/>)}</UiMetrics>
        <p role="note">{base}</p>
      </> : <p>{t("consumers.pending")}</p>}
      <SignalConsumerEvidence key={`${data.workspace_id}:${data.scope_digest}`} data={data} loading={loading}
        workspaceTimezone={workspaceTimezone} onOpenMention={onOpenMention} />
    </UiSection>
  </UiSheet>;
}

export function SignalWorkspaceTopicDisposition({ section, data }: {
  section: Exclude<NativeTopicSection, "topics" | "interests">; data: ComputedTopics;
}) {
  const t = useTranslations("SignalV2.workspaceTopics"), locale = useLocale();
  if (data.membership_population && (section === "noise" || section === "unresolved")) {
    const key = section === "noise" ? "unrelated" : "without_concept";
    return <section className="signal-v2-tn__empty" role="status" data-availability="available">
      <Quotes size={24} aria-hidden /><strong>{t(`mfp.${key}`)}</strong>
      <strong>{data.membership_population[key].toLocaleString(locale)}</strong><p>{t(`mfp.help.${key}`)}</p>
    </section>;
  }
  const available = section === "unresolved" ? data.coverage.unresolved !== null : section === "noise" && data.coverage.noise !== null;
  const count = section === "noise" ? data.coverage.noise : section === "unresolved" ? data.coverage.unresolved : null;
  const message = section === "noise" && available ? "noiseAvailable" : section === "unresolved" && data.coverage.noise !== null ? "unresolvedAvailable" : section;
  return <section className="signal-v2-tn__empty" role="status" data-availability={available ? "available" : "not_available"}>
    <Quotes size={24} aria-hidden /><strong>{t(`dispositions.${message}.title`)}</strong>
    {count !== null ? <strong>{count.toLocaleString(locale)}</strong> : null}
    <p>{t(`dispositions.${message}.body`)}</p>
    {section === "noise" && !available && data.coverage.abstained !== null
      ? <p>{t("noiseAbstention", { count: data.coverage.abstained })}</p> : null}
    {section === "unresolved" && data.coverage.unresolved !== null
      ? <p>{t(data.coverage.noise !== null ? "unresolvedCoverage" : "pendingCoverage", { count: data.coverage.unresolved })}</p> : null}
  </section>;
}

/** The chart encodes volume only. It does not infer semantic proximity or sentiment. */
export function nativeTopicsVolumeChartV1(terms: SignalWorkspaceTopicsOverviewV1["terms"], selected: string | null, seriesName: string, locale = "en-US") {
  const labels = new Map(terms.map(term => [term.term_key, localizedSignalTopic(term, locale).label]));
  return { animation: false, grid: { left: 12, right: 35, top: 15, bottom: 35, containLabel: true },
    tooltip: { trigger: "item", renderMode: "richText", formatter: (item: { name: string; value: number }) =>
      `${labels.get(item.name) ?? item.name}: ${item.value}` },
    xAxis: { type: "value", minInterval: 1 },
    yAxis: { type: "category", inverse: true, data: terms.map(term => term.term_key),
      axisLabel: { width: 155, overflow: "truncate", formatter: (key: string) => labels.get(key) ?? key },
      axisTick: { show: false }, axisLine: { show: false } },
    dataZoom: terms.length > 10 ? [{ type: "slider", yAxisIndex: 0, startValue: 0, endValue: 9, right: 0, width: 12 }] : [],
    series: [{ type: "bar", name: seriesName, barMaxWidth: 24,
      data: terms.map(term => ({ name: term.term_key, value: term.mention_count,
        itemStyle: { color: term.term_key === selected ? seriesColor(0) : tokens.color["line-strong"], borderRadius: [0, tokens.plot["bar-radius"], tokens.plot["bar-radius"], 0] } })) }] };
}

function formatTopicDate(value: string, locale: string) {
  return new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", timeZone: "UTC" })
    .format(new Date(`${value}T00:00:00Z`));
}

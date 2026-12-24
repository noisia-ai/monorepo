import { clientMonitoring, clientPublishedStudy, clientTaxonomy } from "@/lib/data-os/legacy-listening-reader";
import { cookies } from "next/headers";
import { previewCookie } from "@/lib/navigation/listening-preview";
import { getLocale } from "next-intl/server";
import { allowImportedSignalFallbackV1 } from "@/lib/data-os/signal-imported-serving";
import { defaultListeningRange, initialListeningCalendar, unavailableListeningRead } from "@/lib/navigation/listening-period";
import { loadInitialSignalMonitoringV1 } from "@/lib/signal-v2/initial-monitoring";
import { loadClientBrandWorkspaceEntryV1 } from "@/lib/data-os/workspace-management-entry";
import { notFound } from "next/navigation";
import {
  SignalBackendContractError,
  canonicalSignalFilterQueryV1,
  normalizeSignalClientGovernedViewKeyV1,
  parseSignalAnalyticsQueryParamsV1,
  resolveSignalComparisonV1
} from "@noisia/query-engine";

import { requirePortalUser } from "@/lib/auth/guards";
import { canManageCorpus } from "@/lib/auth/roles";
import { getSignalOutputForUser } from "@/lib/data/signal";
import { loadSignalWorkspaceHomeV1 } from "@/lib/data-os/signal-workspace-home";
import {
  signalOperationalReadMode
} from "@/lib/data-os/signal-operational-read-scope";
import {
  finalizeSignalModuleServingScopeV1,
  resolveSignalClientEvidenceServingScopeV1,
  resolveSignalModuleServingScopeV1,
  resolveSignalTopicCatalogServingScopeV1
} from "@/lib/data-os/signal-module-serving-scope";
import {
  loadSignalBootstrapV1,
  loadSignalMentionByIdV1,
  loadSignalMentionsV1
} from "@/lib/data-os/signal-workspace-serving";
import {
  listSignalWorkspaceOptionsForUser,
  resolveLegacyOutputSignalWorkspaceForUser,
  resolveSignalWorkspaceForUser
} from "@/lib/data-os/signal-workspace";
import { loadSignalStrategicReleasesV1 } from "@/lib/data-os/signal-strategic-releases";
import { loadSignalTriggersBarriersOverviewV2 } from "@/lib/data-os/signal-triggers-barriers-serving";
import { loadSignalTopicsNarrativesOverviewV1 } from "@/lib/data-os/signal-topics-narratives-serving";
import { loadSignalClientSettingsV1 } from "@/lib/data-os/signal-client-settings";
import {
  buildEmptySignalBrandMonitoringV1,
  loadSignalBrandMonitoringV1
} from "@/lib/signal-v2/brand-monitoring";
import {
  buildSignalStrategicStudyNavigation,
  findSignalStrategicStudy
} from "@/lib/signal-v2/workspace-navigation";
import { SignalV2BrandMonitoring } from "@/components/signal-v2/SignalV2BrandMonitoring";
import { SignalAppShellProvider, type SignalAppShell } from "@/components/signal-v2/SignalAppShellContext";
import { appBrandPath, appSessionAudience, buildAppNavigation } from "@/lib/navigation/app-navigation";
import { loadNativeSignalTopicsPageV1 } from "@/lib/data-os/signal-workspace-topics-native";
import { signalEmptyWorkspaceModule } from "@/lib/signal-v2/workspace-routes";
import { bundleForReaderV1, monitoringBundleForReaderV1, monitoringHelpForReaderV1, readsConsumerSignalV1 } from "@/lib/data-os/signal-consumer-signal-reader";
import { buildNativeSignalMonitoringV1 } from "@/lib/data-os/signal-workspace-monitoring-native";
import { loadNativeSignalMentionsV1 } from "@/lib/data-os/signal-workspace-mentions-native";

type SignalV2WorkspacePageProps = {
  activeModule?: "monitoring" | "mentions" | "topics" | "settings";
  activeReportKey?: "triggers-barriers";
  /** Set by the single app. The page then uses the app's sidebar and addresses. */
  app?: SignalAppShell;
  legacyOutputId?: string;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
  /** The app resolves the brand first and passes the exact workspace; a slug can repeat across organizations. */
  workspaceId?: string;
  workspaceSlug?: string;
};

export async function SignalV2WorkspacePage(props: SignalV2WorkspacePageProps) {
  let app = props.app;
  if (app?.navigation.audience === "team" && props.workspaceId && !props.activeReportKey && props.activeModule !== "settings") {
    const clientPreview = (await cookies()).get(previewCookie(props.workspaceId))?.value === "1";
    const navigation = clientPreview
      ? buildAppNavigation({role:"client_viewer", brand:app.navigation.brand})
      : app.navigation;
    if (!navigation) notFound();
    app = { ...app, clientPreview, navigation };
  }
  const content = await SignalV2WorkspaceContent({...props, app});
  // Remount to discard every cached team payload when the reader changes.
  return app
    ? <SignalAppShellProvider key={app.clientPreview ? "preview" : "normal"} value={app}>{content}</SignalAppShellProvider>
    : content;
}

async function SignalV2WorkspaceContent({
  activeModule = "monitoring",
  activeReportKey,
  app,
  legacyOutputId,
  searchParams,
  workspaceId,
  workspaceSlug
}: SignalV2WorkspacePageProps) {
  const returnPath = app
    ? appBrandPath(app.brandSlug, activeReportKey ? "deliverables" : "knowledge")
    : workspaceSlug
      ? `/signal/${workspaceSlug}`
      : `/signal/${legacyOutputId ?? ""}`;
  const session = await requirePortalUser(returnPath);
  const preview = app?.clientPreview === true;
  // Module changes reuse the mounted dashboard, including when arriving from Topics or Mentions.
  const coverageHelp = monitoringHelpForReaderV1(await getLocale(), !preview && readsConsumerSignalV1(session.appUser));
  const workspace = workspaceId
    ? await resolveSignalWorkspaceForUser(session.appUser, { workspaceId })
    : workspaceSlug
    ? await resolveSignalWorkspaceForUser(session.appUser, { workspaceSlug })
    : legacyOutputId
      ? await resolveLegacyOutputSignalWorkspaceForUser(session.appUser, legacyOutputId)
      : null;
  if (!workspace || workspace.status !== "active") notFound();
  const askBrand = !preview && app?.navigation.questionsEnabled
    ? (await import("@/lib/agent-tools/insights/action")).askBrand : undefined;
  const AgentContinuation = askBrand && app?.navigation.audience === "team" && activeModule === "monitoring"
    ? (await import("@/components/AgentContinuation")).AgentContinuation : null;
  const questionNotice = AgentContinuation && app ? <AgentContinuation slug={app.brandSlug} feature="questions" /> : null;
  const nativeInsightsWorkspaceId = process.env.NOISIA_MONITORING_INSIGHTS_ENABLED === "true" ? workspace.id : null;
  // A client edits only the reader map, never the team's processing settings.
  const clientEntry = !preview && session.appUser.userType === "client"
    && session.appUser.primaryRole === "client_admin" && workspace.subject.type === "brand"
    ? await loadClientBrandWorkspaceEntryV1(session.appUser, workspace.slug) : null;
  const manageTopicsHref = !preview && appSessionAudience(session.appUser) === "team"
    ? app ? appBrandPath(app.brandSlug, "knowledge-setup")
      : workspace.subject.type === "brand" ? `/go/brand/${workspace.subject.id}/topics` : null
    : clientEntry?.capabilities.can_edit_topics && clientEntry.workspaceId === workspace.id
      && clientEntry.brandId === workspace.subject.id
      ? app ? appBrandPath(app.brandSlug, "knowledge-topics") + "?map=edit" : clientEntry.navigation.topicsHref
      : null;
  const query = {...await searchParams};
  // The app's Studies page with nothing to serve from Signal is still the Studies page: it lists the brand's studies
  // and drafts under Studies, instead of drawing Monitoring's empty state and asking for a source the brand may have.
  const studiesPage = Boolean(app && activeReportKey);
  const listening = app && !activeReportKey && ["monitoring","topics","mentions"].includes(activeModule);
  const readStudyLinks = async () => {
    if (preview || listening) return [];
    const releases = await loadSignalStrategicReleasesV1(workspace, !preview && session.appUser.userType === "noisia_internal");
    return buildSignalStrategicStudyNavigation({ workspace, releases: releases.history });
  };
  const loadCalendar = async () => {
    if (!listening || "mention" in query) return null;
    const {listeningBounds} = await import("@noisia/db");
    const {pool} = await import("@/lib/db");
    const bounds = await listeningBounds({database:pool,workspace_id:workspace.id,actor_user_id:session.appUser.id,
      timezone:workspace.timezone,imported_fallback:allowImportedSignalFallbackV1(workspace)});
    Object.assign(query, defaultListeningRange(query,bounds?.date_to));
    return bounds;
  };
  const initial = await initialListeningCalendar(activeModule,query.view,loadCalendar);
  let calendar = initial.calendar;
  if (query.view === "all_conversations" && !activeReportKey
    && (activeModule === "monitoring" || activeModule === "mentions" || activeModule === "topics")) {
    const [workspaceOptions, strategicStudies] = await Promise.all([
      preview ? [] : listSignalWorkspaceOptionsForUser(session.appUser),
      readStudyLinks()
    ]);
    return <SignalV2BrandMonitoring calendar={calendar} key={`${workspace.id}:${activeModule}:${activeModule==="mentions"?firstQueryValue(query.q)??"":""}`} activeModule={activeModule}
      brandRoute={app?.brandSlug} initialNativeMentionsUnavailable={initial.mentionsUnavailable}
      deferredInitialModule={initial.mentionsUnavailable || (app && activeModule === "topics") ? undefined : activeModule} activeStudy={null} brandName={workspace.name}
      coverageHelp={coverageHelp}
      canRefreshInsights={false} askBrand={askBrand} questionNotice={questionNotice} nativeInsightsWorkspaceId={nativeInsightsWorkspaceId} initialData={buildEmptySignalBrandMonitoringV1(workspace)}
      initialMention={null} initialMentions={null} initialSettings={null} initialTopicsNarratives={null}
      initialTriggersBarriers={null} legacyOutputId={null} manageTopicsHref={manageTopicsHref}
      strategicStudies={strategicStudies}
      userEmail={session.appUser.email} userName={session.appUser.fullName ?? session.appUser.email ?? "Noisia"} workspaceOptions={workspaceOptions}
      workspaceSubjectId={workspace.subject.id} viewKey="all_conversations" />;
  }
  if (activeModule === "mentions" && !activeReportKey) {
    const scope = { workspace_id: workspace.id, actor_user_id: session.appUser.id, timezone: workspace.timezone,
      offer_export: !preview,
      team: !preview && appSessionAudience(session.appUser) === "team",
      imported_fallback: allowImportedSignalFallbackV1(workspace) };
    let native = null, focused = null, unavailable = false;
    try {
      calendar = await loadCalendar();
      const params = new URLSearchParams();
      for (const [key, value] of Object.entries(query)) {
        for (const item of Array.isArray(value) ? value : value === undefined ? [] : [value]) params.append(key, item);
      }
      native = await loadNativeSignalMentionsV1(scope, params);
      focused = native?.record ?? null;
    } catch (error) {
      if (!unavailableListeningRead(error)) throw error;
      native = null; focused = null; unavailable = true;
    }
    if (native || unavailable) {
      const [workspaceOptions, strategicStudies] = await Promise.all([
        preview ? [] : listSignalWorkspaceOptionsForUser(session.appUser),
        readStudyLinks()
      ]);
      const empty = buildEmptySignalBrandMonitoringV1(workspace);
      return <SignalV2BrandMonitoring calendar={calendar} activeModule="mentions" activeStudy={null} brandName={workspace.name}
        coverageHelp={coverageHelp}
        canRefreshInsights={false} askBrand={askBrand} questionNotice={questionNotice} nativeInsightsWorkspaceId={nativeInsightsWorkspaceId} initialData={native ? { ...empty, filter: native.filter, comparison: native.comparison,
          coverage: { date_from: native.native.available_dates.date_from, date_through: native.native.available_dates.date_to,
            mentions: native.native.metric_denominator ?? native.total_count } } : empty}
        initialMention={focused} initialMentions={native ? { ...native, record: focused } : null} initialSettings={null}
        initialNativeMentionsUnavailable={unavailable}
        initialTopicsNarratives={null} initialTriggersBarriers={null} legacyOutputId={null} manageTopicsHref={manageTopicsHref}
        strategicStudies={strategicStudies}
        userEmail={session.appUser.email} userName={session.appUser.fullName ?? session.appUser.email ?? "Noisia"} workspaceOptions={workspaceOptions}
        workspaceSubjectId={workspace.subject.id} viewKey="all_conversations" />;
    }
  }
  if (((activeModule === "topics" || activeModule === "monitoring") && !activeReportKey) || activeReportKey === "triggers-barriers") {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) {
      for (const item of Array.isArray(value) ? value : value === undefined ? [] : [value]) params.append(key, item);
    }
    if (!params.has("conversation_segment")) params.set("conversation_segment", "conversation");
    const bundle = await loadNativeSignalTopicsPageV1({
      workspace_id: workspace.id, actor_user_id: session.appUser.id,
      timezone: workspace.timezone, imported_fallback: allowImportedSignalFallbackV1(workspace)
    }, params, {
      defer_mass_inspection: true,
      ...(activeModule === "monitoring" && !activeReportKey ? { surface: "monitoring" as const } : {})
    });
    // What the page sends to the browser is what its reader may have: the consumers' signal box is the team's, and so
    // are the counts of what was processed when the page is Monitoring, which shows the collected conversation.
    const readerBundle = (activeModule === "monitoring" && !activeReportKey ? monitoringBundleForReaderV1 : bundleForReaderV1)(bundle, !preview && readsConsumerSignalV1(session.appUser));
    const native = readerBundle?.overview;
    // Deliverables of a brand served from a map are its finished studies: the page is drawn whether or not the map has
    // the signal box of consumers. Only a brand that is not served from a map goes on to the earlier reports.
    if (native && (!activeReportKey || native.consumer_indicators || native.population_segments)) {
      const [workspaceOptions, strategicStudies] = await Promise.all([
        preview ? [] : listSignalWorkspaceOptionsForUser(session.appUser),
        readStudyLinks()
      ]);
      const empty = buildEmptySignalBrandMonitoringV1(workspace);
      const dateFrom = native.filters.date_from ?? native.available_dates.date_from;
      const dateTo = native.filters.date_to ?? native.available_dates.date_to;
      const filter = dateFrom && dateTo ? { ...empty.filter, timezone: workspace.timezone, date_range: { start: dateFrom, end: dateTo } } : empty.filter;
      const nativeMonitoring = buildNativeSignalMonitoringV1({ ...empty, filter,
        comparison: resolveSignalComparisonV1({ filter, mode: "none" }) }, native);
      return <SignalV2BrandMonitoring calendar={calendar} activeModule={activeReportKey ? "study" : activeModule} activeStudy={null} brandName={workspace.name}
        coverageHelp={coverageHelp}
        canRefreshInsights={false} askBrand={askBrand} questionNotice={questionNotice} nativeInsightsWorkspaceId={nativeInsightsWorkspaceId} initialData={nativeMonitoring}
        initialMention={null} initialMentions={null} initialSettings={null} initialTopicsNarratives={native} initialNativeTopicBundle={readerBundle} initialTriggersBarriers={null}
        legacyOutputId={null} manageTopicsHref={manageTopicsHref}
        strategicStudies={strategicStudies}
        userEmail={session.appUser.email} userName={session.appUser.fullName ?? session.appUser.email ?? "Noisia"} workspaceOptions={workspaceOptions}
        workspaceSubjectId={workspace.subject.id} viewKey="all_conversations" />;
    }
  }
  let viewKey;
  try {
    viewKey = normalizeSignalClientGovernedViewKeyV1(firstQueryValue(query.view) ?? "brand");
  } catch {
    notFound();
  }

  if (activeModule === "settings") {
    const [initialSettings, workspaceOptions, strategicStudies] = await Promise.all([
      loadSignalClientSettingsV1(workspace),
      preview ? [] : listSignalWorkspaceOptionsForUser(session.appUser),
      readStudyLinks()
    ]);
    return (
      <SignalV2BrandMonitoring
        activeModule="settings"
        activeStudy={null}
        brandName={workspace.name}
        coverageHelp={coverageHelp}
        canRefreshInsights={false}
        initialData={buildEmptySignalBrandMonitoringV1(workspace)}
        initialMention={null}
        initialMentions={null}
        initialSettings={initialSettings}
        initialTopicsNarratives={null}
        initialTriggersBarriers={null}
        legacyOutputId={null}
        manageTopicsHref={manageTopicsHref}
        strategicStudies={strategicStudies}
        userEmail={session.appUser.email} userName={session.appUser.fullName ?? session.appUser.email ?? "Noisia"}
        workspaceOptions={workspaceOptions}
        workspaceSubjectId={workspace.subject.id}
        viewKey={viewKey}
      />
    );
  }

  let brandMonitoringServingScope;
  let mentionsServingScope = null;
  let topicsNarrativesServingScope;
  try {
    [
      brandMonitoringServingScope,
      topicsNarrativesServingScope
    ] = await Promise.all([
      resolveSignalModuleServingScopeV1(workspace, "brand-monitoring", { viewKey }),
      resolveSignalTopicCatalogServingScopeV1(workspace, { viewKey })
    ]);
    if (activeModule === "mentions") {
      mentionsServingScope = await resolveSignalModuleServingScopeV1(
        workspace,
        "mentions",
        { viewKey }
      );
    }
  } catch (error) {
    const isUnconfiguredLegacyWorkspace = signalOperationalReadMode() === "legacy"
      && error instanceof SignalBackendContractError
      && error.details.reason === "legacy_serving_corpus_not_available";
    const isUnavailableGovernedView = signalOperationalReadMode() === "governed"
      && error instanceof SignalBackendContractError
      && error.code === "not_available";
    if (!isUnconfiguredLegacyWorkspace && !isUnavailableGovernedView) throw error;
    const workspaceOptions = preview ? [] : await listSignalWorkspaceOptionsForUser(session.appUser);
    return (
      <SignalV2BrandMonitoring
        activeModule={signalEmptyWorkspaceModule(studiesPage, activeModule)}
        activeStudy={null}
        brandName={workspace.name}
        coverageHelp={coverageHelp}
        canRefreshInsights={!preview && canManageCorpus(session.appUser.primaryRole)}
        emptyWorkspace
        calendar={calendar}
        emptyWorkspaceReason={workspace.corpora.some((corpus) => corpus.role === "operational")
          ? "population_unavailable"
          : "source_missing"}
        initialData={buildEmptySignalBrandMonitoringV1(workspace)}
        initialMention={null}
        initialMentions={null}
        initialSettings={null}
        initialTopicsNarratives={null}
        initialTriggersBarriers={null}
        legacyOutputId={null}
        manageTopicsHref={manageTopicsHref}
        strategicStudies={[]}
        userEmail={session.appUser.email} userName={session.appUser.fullName ?? session.appUser.email ?? "Noisia"}
        workspaceOptions={workspaceOptions}
        workspaceSubjectId={workspace.subject.id}
        viewKey={viewKey}
      />
    );
  }
  const readScope = brandMonitoringServingScope.readScope;
  const mentionsReadScope = mentionsServingScope?.readScope ?? null;
  const topicsNarrativesReadScope = topicsNarrativesServingScope.readScope;

  const output = legacyOutputId
    ? await getSignalOutputForUser(session.appUser, legacyOutputId)
    : null;
  if (legacyOutputId && !output) notFound();

  const home = await loadSignalWorkspaceHomeV1(
    workspace,
    !preview && session.appUser.userType === "noisia_internal",
    readScope,
    { topicsNarrativesReadScope }
  );
  if (!home.default_filter) {
    const workspaceOptions = preview ? [] : await listSignalWorkspaceOptionsForUser(session.appUser);
    return (
      <SignalV2BrandMonitoring
        activeModule={signalEmptyWorkspaceModule(studiesPage, activeModule)}
        activeStudy={null}
        brandName={workspace.name}
        coverageHelp={coverageHelp}
        canRefreshInsights={false}
        emptyWorkspace
        calendar={calendar}
        emptyWorkspaceReason={workspace.corpora.some((corpus) => corpus.role === "operational")
          ? "empty_result"
          : "source_missing"}
        initialData={buildEmptySignalBrandMonitoringV1(workspace)}
        initialMention={null}
        initialMentions={null}
        initialSettings={null}
        initialTopicsNarratives={null}
        initialTriggersBarriers={null}
        legacyOutputId={null}
        manageTopicsHref={manageTopicsHref}
        strategicStudies={[]}
        userEmail={session.appUser.email} userName={session.appUser.fullName ?? session.appUser.email ?? "Noisia"}
        workspaceOptions={workspaceOptions}
        workspaceSubjectId={workspace.subject.id}
        viewKey={viewKey}
      />
    );
  }

  const publishedTopicCatalogCoverage = activeModule === "topics"
    && topicsNarrativesServingScope.visible_source === "operational-brand-bridge"
    ? (await loadSignalBootstrapV1(
        workspace,
        !preview && session.appUser.userType === "noisia_internal",
        topicsNarrativesReadScope
      )).coverage
    : null;

  let filter = home.default_filter;
  let comparison = resolveSignalComparisonV1({ filter, mode: "previous_period" });
  const usePublishedTopicCatalogRange = activeModule === "topics"
    && topicsNarrativesServingScope.visible_source === "operational-brand-bridge"
    && query.start == null
    && query.end == null
    && publishedTopicCatalogCoverage?.date_from
    && publishedTopicCatalogCoverage.date_through;
  if (usePublishedTopicCatalogRange) {
    filter = {
      ...filter,
      date_range: {
        start: publishedTopicCatalogCoverage!.date_from!,
        end: publishedTopicCatalogCoverage!.date_through!
      },
      granularity: preferredGranularity(
        publishedTopicCatalogCoverage!.date_from!,
        publishedTopicCatalogCoverage!.date_through!
      )
    };
    comparison = resolveSignalComparisonV1({ filter, mode: "previous_period" });
  }
  const fallbackFilter = filter;
  try {
    const queryParams = new URLSearchParams(canonicalSignalFilterQueryV1(fallbackFilter));
    for (const [key, rawValue] of Object.entries(query)) {
      if (key === "study" || key === "mention" || key === "view") continue;
      queryParams.delete(key);
      for (const value of Array.isArray(rawValue) ? rawValue : [rawValue]) {
        if (value != null) queryParams.append(key, value);
      }
    }
    queryParams.set("timezone", workspace.timezone);
    const requestedStart = queryParams.get("start");
    const requestedEnd = queryParams.get("end");
    if (requestedStart && requestedEnd && query.granularity == null) {
      queryParams.set("granularity", preferredGranularity(requestedStart, requestedEnd));
    }
    ({ filter, comparison } = parseSignalAnalyticsQueryParamsV1(queryParams));
  } catch {
    filter = fallbackFilter;
    comparison = resolveSignalComparisonV1({ filter, mode: "previous_period" });
  }

  const isInternalUser = !preview && readsConsumerSignalV1(session.appUser);
  const requestedMentionId = validUuid(firstQueryValue(query.mention));
  const requestedStudyId = activeReportKey ?? (app ? undefined : firstQueryValue(query.study));
  const requestedTbStart = firstQueryValue(query.start);
  const requestedTbEnd = firstQueryValue(query.end);
  const [brandMonitoringServingDescriptor, mentionsServingDescriptor,
    topicsNarrativesServingDescriptor, monitoringEvidence] = await Promise.all([
    activeModule === "monitoring" && brandMonitoringServingScope.rollout_mode === "governed"
      ? finalizeSignalModuleServingScopeV1({
          scope: brandMonitoringServingScope,
          filter
        })
      : Promise.resolve(null),
    activeModule === "mentions" && mentionsServingScope?.rollout_mode === "governed"
      ? finalizeSignalModuleServingScopeV1({
          scope: mentionsServingScope,
          filter
        })
      : Promise.resolve(null),
    activeModule === "topics" && topicsNarrativesServingScope.rollout_mode === "governed"
      ? finalizeSignalModuleServingScopeV1({
          scope: topicsNarrativesServingScope,
          filter
        })
      : Promise.resolve(null),
    activeModule === "monitoring" && brandMonitoringServingScope.rollout_mode === "governed"
      ? resolveSignalClientEvidenceServingScopeV1({
          workspace,
          filter,
          ...(mentionsServingScope ? { resolvedScope: mentionsServingScope } : {})
        })
      : Promise.resolve(null)
  ]);
  const [
    initialData,
    initialMentions,
    initialMention,
    initialTopicsNarratives,
    workspaceOptions,
    strategicStudies,
    requestedTriggersBarriers
  ] = await Promise.all([
    loadInitialSignalMonitoringV1({
      activeModule,
      buildShellData: () => ({ ...buildEmptySignalBrandMonitoringV1(workspace),
        read_scope: readScope.descriptor,
        corpus: home.corpus ? { id: home.corpus.id, name: home.corpus.name } : null,
        coverage: home.coverage, filter, comparison,
        comparison_filter: comparison.date_range ? { ...filter, date_range: comparison.date_range } : null,
        freshness: { state: home.freshness.overall_state, data: home.freshness.data, interpretation: home.freshness.interpretation }
      }),
      loadMonitoring: () => loadSignalBrandMonitoringV1({
        workspace,
        readScope,
        ...(brandMonitoringServingDescriptor
          ? { evidenceReadScope: monitoringEvidence?.readScope ?? null }
          : {}),
        filter,
        comparison,
        isInternalUser
      })
    }),
    activeModule === "mentions"
      ? loadSignalMentionsV1({
          workspace,
          readScope: mentionsReadScope ?? undefined,
          ...(mentionsServingDescriptor
            ? { servingScope: mentionsServingDescriptor }
            : {}),
          filter,
          limit: 50,
          isInternalUser
        })
      : Promise.resolve(null),
    activeModule === "mentions" && requestedMentionId
      ? loadSignalMentionByIdV1({
          workspace,
          readScope: mentionsReadScope ?? undefined,
          filter,
          mentionId: requestedMentionId,
          isInternalUser
        })
      : Promise.resolve(null),
    activeModule === "topics"
      ? loadSignalTopicsNarrativesOverviewV1({
          workspace,
          readScope: topicsNarrativesReadScope,
          filter,
          comparisonRange: comparison.date_range ?? null,
          isInternalUser
        })
      : Promise.resolve(null),
    preview ? [] : listSignalWorkspaceOptionsForUser(session.appUser),
    readStudyLinks(),
    requestedStudyId
      ? loadSignalTriggersBarriersOverviewV2({
          workspace,
          studyCorpusId: activeReportKey ? undefined : requestedStudyId,
          dateFrom: requestedTbStart && requestedTbEnd ? requestedTbStart : null,
          dateTo: requestedTbStart && requestedTbEnd ? requestedTbEnd : null
        })
      : Promise.resolve(null)
  ]);
  const scopedInitialData = brandMonitoringServingDescriptor
    ? {
        ...initialData,
        serving_scope: brandMonitoringServingDescriptor,
        evidence_serving_scope: monitoringEvidence?.servingScope ?? null
      }
    : initialData;
  const scopedInitialMentions = initialMentions && mentionsServingDescriptor
    ? { ...initialMentions, serving_scope: mentionsServingDescriptor }
    : initialMentions;
  const scopedInitialTopicsNarratives = initialTopicsNarratives
    && topicsNarrativesServingDescriptor
    ? {
        ...initialTopicsNarratives,
        serving_scope: topicsNarrativesServingDescriptor
      }
    : initialTopicsNarratives;
  const activeStudy = findSignalStrategicStudy(strategicStudies, requestedStudyId);
  if (requestedStudyId && !activeStudy) notFound();
  const initialTriggersBarriers = activeStudy ? requestedTriggersBarriers : null;

  const primaryOutputId = workspace.corpora.find((corpus) => (
    corpus.role === "operational" && corpus.outputId
  ))?.outputId
    ?? workspace.corpora.find((corpus) => corpus.outputId)?.outputId
    ?? legacyOutputId
    ?? null;

  return (
    <SignalV2BrandMonitoring
      activeModule={activeModule}
      activeStudy={activeStudy}
      brandName={workspace.name}
      coverageHelp={coverageHelp}
      canRefreshInsights={readScope.visibleSource === "legacy_corpus"
        && Boolean(primaryOutputId)
        && !preview && canManageCorpus(session.appUser.primaryRole)}
      initialData={isInternalUser ? scopedInitialData : clientMonitoring(scopedInitialData)}
      initialMentions={scopedInitialMentions
        ? { ...scopedInitialMentions, filter, comparison }
        : null}
      initialSettings={null}
      initialMention={initialMention}
      initialTopicsNarratives={isInternalUser || !scopedInitialTopicsNarratives ? scopedInitialTopicsNarratives : clientTaxonomy(scopedInitialTopicsNarratives)}
      initialTriggersBarriers={isInternalUser || !initialTriggersBarriers ? initialTriggersBarriers : clientPublishedStudy(initialTriggersBarriers)}
      legacyOutputId={primaryOutputId}
      manageTopicsHref={manageTopicsHref}
      strategicStudies={strategicStudies}
      userEmail={session.appUser.email} userName={session.appUser.fullName ?? session.appUser.email ?? "Noisia"}
        workspaceOptions={workspaceOptions}
        workspaceSubjectId={workspace.subject.id}
        viewKey={viewKey}
    />
  );
}

function firstQueryValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

function validUuid(value: string | undefined) {
  return value && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(value)
    ? value
    : null;
}

function preferredGranularity(start: string, end: string) {
  const startTime = new Date(`${start}T12:00:00Z`).getTime();
  const endTime = new Date(`${end}T12:00:00Z`).getTime();
  const days = Math.round((endTime - startTime) / 86_400_000) + 1;
  if (days <= 90) return "day";
  if (days <= 365) return "week";
  return "month";
}

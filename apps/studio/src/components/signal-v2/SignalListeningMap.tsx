"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import type { ListeningMapView } from "@noisia/db/signal-listening-public";
import type { SignalListeningTopicMentionsV1 } from "@noisia/db";
import { UiButton, UiChipRow, UiEmpty, UiField, UiLinkButton, UiList, UiGroup, UiIndex, UiPageHeader, UiPanel,  UiNotice, UiQuote, UiSection, UiSelectOne, UiSheet, UiSkeleton,
  UiStack, useUiIndexSelection, UiTag, UiTextInput } from "@/components/ui";
import { SignalMapDetail } from "./SignalMapDetail";
import { useMfpMutation } from "../brands/useMfpResource";
import { signalDisplayTextV1, signalPlatformNameV1, signalPublishedDayV1 } from "./signal-display-text";
import { setSignalMentionAttributeParamsV1, signalCountryChoiceV1, signalFocusChoiceV1, type SignalMentionAttributeFilters } from "./signal-mention-attribute-choice";

type Period = { date_from: string | null; date_to: string | null; timezone: string };
/**
 * The body of the Topics page. When the brand has a reviewed map, that map is
 * listed first, for the page's period, and what the page listed before stays
 * underneath, folded, as the previous map. Without a reviewed map the page is
 * shown as it always was. The page's header and period controls stay outside,
 * and the page itself keeps no state for this.
 */
export function SignalReviewedTopics({ enabled, workspaceId, period, segment, filters, refreshKey, clientView = false, servedFromMap = false, children }: { enabled: boolean; workspaceId: string; period: Period;
  /** A client never reads the earlier list of a brand served from a map: it is the team's history. */
  clientView?: boolean; servedFromMap?: boolean;
  /** The country and the relevance the page was read with, so the map counts the mentions the rest of the page counts. */
  filters?: SignalMentionAttributeFilters;
  /** The segment of the conversation the page shows, and a value that changes each time the page is refreshed. */
  segment?: string; refreshKey?: string; children: ReactNode }) {
  const t = useTranslations("Listening.map");
  const [reviewed, setReviewed] = useState(false);
  const [state, setState] = useState<SignalListeningMapStateV1>("loading");
  if (!enabled) return <>{children}</>;
  // Only a brand served from a map is waiting for one: any other shows its list at once, as it always did.
  const below = signalReviewedTopicsBelowV1({ state: !servedFromMap && state === "loading" ? "absent" : state, reviewed, clientView, servedFromMap });
  return <>
    <SignalListeningMap workspaceId={workspaceId} period={period} segment={segment} filters={filters} refreshKey={refreshKey} onAvailable={setReviewed} onState={setState} />
    {below === "loading" || below === "loadingFolded" ? <UiSkeleton label={t("loadingMap")} /> : null}
    {below === "loading" ? null
      : below === "notReady" ? <UiEmpty>{t("mapNotReady")}</UiEmpty>
      : below === "folded" || below === "loadingFolded" ? <UiGroup title={t("previousMap")} collapsed>{children}</UiGroup>
      : below === "open" ? children : null}
  </>;
}

/** Whether the map of a page is still being read, is on screen, or is not there (no topics yet, or it could not be read). */
export type SignalListeningMapStateV1 = "loading" | "shown" | "absent";
/**
 * What goes under the map: the earlier list of the page. While the map is being read a line says so and the earlier
 * list is not on screen, so it is never taken for the map: the team has it folded from the start, a client has only the
 * line. A client of a brand served from a map never reads it: under a map on screen there is nothing, and without one a
 * line says the map is not ready. The team reads it folded under a reviewed map, and open when the map was not reviewed
 * or is not there. A brand that is not served from a map keeps its list.
 */
export function signalReviewedTopicsBelowV1(p: { state: SignalListeningMapStateV1; reviewed: boolean; clientView: boolean; servedFromMap: boolean }):
  "loading" | "loadingFolded" | "notReady" | "folded" | "open" | "none" {
  if (p.state === "loading") return p.clientView ? "loading" : "loadingFolded";
  if (p.clientView && (p.servedFromMap || p.state === "shown")) return p.state === "shown" ? "none" : "notReady";
  return p.state === "shown" && p.reviewed ? "folded" : "open";
}
/**
 * What the button of a theme offers. A theme is left outside, or brought back, through the topics a person can decide
 * on: the ones the loop already read as outside are not touched by either. So the button offers to bring the theme
 * back only when every such topic was left outside by a person, and offers nothing when the loop decided them all:
 * those are brought back one by one.
 */
export function signalListeningThemeScopeV1(topics: ReadonlyArray<{ out_of_subject: { by: "loop" | "person" } | null }>): "outside" | "inside" | null {
  const open = topics.filter(topic => topic.out_of_subject?.by !== "loop");
  return open.length === 0 ? null : open.every(topic => topic.out_of_subject?.by === "person") ? "inside" : "outside";
}

/** Whether there is a map to show: one with at least one topic, whether or not a loop has reviewed it. */
export function signalListeningMapShownV1(map: { themes: ReadonlyArray<{ topics: ReadonlyArray<unknown> }> }): boolean {
  return map.themes.some(theme => theme.topics.length > 0);
}
/** How many topics a person left outside the subject. They stay in sight and in the map's count, marked. */
export function signalListeningLeftOutByPersonV1(map: { themes: ReadonlyArray<{ topics: ReadonlyArray<{ out_of_subject: { by: "loop" | "person" } | null }> }> }): number {
  return map.themes.reduce((sum, theme) => sum + theme.topics.filter(topic => topic.out_of_subject?.by === "person").length, 0);
}
/** Whether a topic is kept out of sight until asked for: only the ones the loop read as outside the subject. */
export function signalListeningHiddenTopicV1(topic: { out_of_subject: { by: "loop" | "person" } | null }): boolean {
  return topic.out_of_subject?.by === "loop";
}
type Topic = ListeningMapView["themes"][number]["topics"][number];
type Group = { key: string; title: string; topics: Topic[]; editable: boolean; collapsed?: boolean };
export function SignalListeningMap({ workspaceId, period, segment, filters, refreshKey, onAvailable, onState }: { workspaceId: string; period?: Period; segment?: string; refreshKey?: string;
  filters?: SignalMentionAttributeFilters;
  onAvailable?: (available: boolean) => void; onState?: (state: SignalListeningMapStateV1) => void }) {
  const t = useTranslations("Listening.map");
  const choice = useTranslations("UiSystem.choice");
  const reasonId = useId(), destinationId = useId();
  const locale = useLocale();
  const [action, setAction] = useState<string | null>(null);
  const language = locale.toLowerCase().startsWith("es") ? "es" : "en";
  const endpoint = `/api/data-os/signal/${encodeURIComponent(workspaceId)}/listening/map`;
  const [map, setMap] = useState<ListeningMapView | null>(null);
  const all = useMemo(() => map?.themes.flatMap(theme => theme.topics) ?? [], [map]);
  const groups: Group[] = (map?.themes ?? []).map(theme => ({
    key: theme.theme_key ?? "ungrouped", title: theme.name?.[language] || t("noTheme"), editable: !!theme.theme_key,
    topics: theme.topics.filter(item => !item.out_of_subject)
  })).filter(item => item.topics.length);
  const count = groups.length;
  const visible = groups.flatMap(item => item.topics);
  for (const by of ["loop", "person"] as const) {
    const topics = all.filter(item => item.out_of_subject?.by === by);
    groups.push({ key: by, title: t(by, { count: topics.length }), topics, editable: false, collapsed: true });
  }
  const [open, choose] = useUiIndexSelection("mapSelection", map ? [...all.map(item => item.topic_key), ...groups.map(item => item.key)] : [],
    (visible[0] ?? all[0])?.topic_key);
  const topic = all.find(item => item.topic_key === open);
  const group = groups.find(item => item.key === open);
  const [mentions, setMentions] = useState<Pick<SignalListeningTopicMentionsV1, "mentions" | "total"> | null>();
  const [retry, setRetry] = useState(0);
  const [revision, setRevision] = useState(0);
  const [destination, setDestination] = useState("");
  const [reason, setReason] = useState("");
  const edit = useMfpMutation(`${endpoint}/edits`);

  const start = period?.date_from ?? null, end = period?.date_to ?? null, timezone = period?.timezone ?? null;
  // The map and the mentions of a topic are read for the same period, the same segment of the conversation and, when the
  // page says them, the same country and relevance. They are kept as plain words so a refresh of the page that changes
  // neither does not read the map as if it were another one.
  const country = filters ? signalCountryChoiceV1(filters) : null, focus = filters ? signalFocusChoiceV1(filters) : null;
  const when = useCallback(() => {
    const query = new URLSearchParams();
    if (start) query.set("start", start);
    if (end) query.set("end", end);
    if (timezone && (start || end)) query.set("tz", timezone);
    if (segment && segment !== "all") query.set("segment", segment);
    if (country !== null && focus !== null) setSignalMentionAttributeParamsV1(query, undefined, { country, focus });
    return query;
  }, [start, end, timezone, segment, country, focus]);
  const readMap = useCallback(async (signal?: AbortSignal) => {
    const query = when();
    const response = await fetch(query.size ? `${endpoint}?${query}` : endpoint, { cache: "no-store", signal });
    if (!response.ok) return;
    const result = await response.json() as ListeningMapView;
    if (!signal?.aborted) { setMap(result); setRevision(previous => previous + 1); }
  }, [endpoint, when]);
  const available = map?.reviewed ?? false;
  useEffect(() => { onAvailable?.(available); }, [available, onAvailable]);
  const [settled, setSettled] = useState(false);
  const state: SignalListeningMapStateV1 = !settled ? "loading" : map && signalListeningMapShownV1(map) ? "shown" : "absent";
  useEffect(() => { onState?.(state); }, [state, onState]);
  // The topic whose mentions are on screen. A reading that comes back for another topic is dropped: its mentions under
  // this topic's buttons would send a correction to the wrong topic.
  const shown = useRef(open);
  shown.current = open;
  const readMentions = useCallback(async (topic: string, signal?: AbortSignal) => {
    const query = when(); query.set("topic", topic);
    const response = await fetch(`${endpoint}/mentions?${query}`, { cache: "no-store", signal });
    const page = response.ok ? await response.json() as SignalListeningTopicMentionsV1 : null;
    if (!signal?.aborted && shown.current === topic) setMentions(page);
  }, [endpoint, when]);
  // A page read again with another country arrives with both things changed at once: what the map is read for, and the
  // value that says the page was refreshed. The first is already a reading of the map, so it also counts as the refresh:
  // without that the map was read twice, half a minute each, for one choice.
  const refreshed = useRef(refreshKey), latestRefresh = useRef(refreshKey);
  latestRefresh.current = refreshKey;
  useEffect(() => {
    const controller = new AbortController();
    setAction(null); setReason("");
    setMap(null); setSettled(false);
    refreshed.current = latestRefresh.current;
    // Read or failed, the page is told: it must not wait for a map that is not coming.
    void readMap(controller.signal).catch(() => undefined).finally(() => { if (!controller.signal.aborted) setSettled(true); });
    return () => controller.abort();
  }, [readMap]);
  // Refreshing the page reads the map again, so a correction by someone else or a cycle that just finished shows up.
  // What is on screen stays until the new reading arrives.
  useEffect(() => {
    if (refreshed.current === refreshKey) return;
    refreshed.current = refreshKey;
    const controller = new AbortController();
    void readMap(controller.signal).catch(() => undefined);
    return () => controller.abort();
  }, [refreshKey, readMap]);
  useEffect(() => {
    setMentions(undefined); setDestination(""); setReason(""); setAction(null);
    if (!topic) return;
    const controller = new AbortController();
    void readMentions(topic.topic_key, controller.signal).catch(() => { if (!controller.signal.aborted) setMentions(null); });
    return () => controller.abort();
  }, [topic, open, readMentions, retry]);
  const choices = useMemo(() => (map?.themes ?? []).flatMap(theme => theme.topics).map(topic => ({ key: topic.topic_key, name: topic.name[language] }))
    .sort((a, b) => a.name.localeCompare(b.name)), [map, language]);
  if (!map || !all.length) return null;
  const others = choices.filter(choice => choice.key !== open);
  const reset = () => { setAction(null); setDestination(""); setReason(""); };
  const select = (key: string | null) => {
    if (key === open) return;
    reset();
    choose(key);
    setMentions(undefined);
  };
  const send = (body?: Record<string, unknown>) => {
    if (!map.can_edit || edit.busy || (edit.pending && body)) return;
    void edit.send(body, "POST", (_, submitted) => {
      reset();
      if (submitted.operation === "merge_topics") choose(String(submitted.target_topic_key));
      void readMap().catch(() => undefined);
    });
  };
  const scope = (target: { topic_key: string } | { theme_key: string }, isOutside: boolean) => send({
    operation: "topic_key" in target ? "set_topic_scope" : "set_theme_scope", ...target, outside: isOutside,
    ...(isOutside && reason.trim() ? { reason: reason.trim().slice(0, 400) } : {}) });
  const begin = (key: string) => { reset(); setAction(key); };
  const confirm = (accept: () => void, needs: "reason" | "destination" | "none", restoring = false) => <UiStack gap={2}>
    {needs === "reason" ? <UiField label={t("scopeReason")} hint={t("scopeHelp")} htmlFor={reasonId}>
      <UiTextInput id={reasonId} maxLength={400} value={reason} disabled={edit.busy} onChange={setReason} />
    </UiField> : needs === "destination" ? <UiField label={t("destination")} htmlFor={destinationId}>
      <UiSelectOne id={destinationId} placeholder={t("choose")} value={destination} disabled={edit.busy}
        onChange={setDestination} options={others.map(item => ({ value: item.key, label: item.name }))}
        words={{ remove: name => choice("remove", { name }), custom: text => choice("custom", { text }), empty: choice("empty") }} />
    </UiField> : null}
    <UiChipRow>
      {needs !== "destination" || others.some(item => item.key === destination)
        ? <UiButton variant={needs === "destination" || restoring ? "primary" : "danger"} busy={edit.busy} onClick={accept}>{t("confirm")}</UiButton> : null}
      <UiButton disabled={edit.busy} onClick={reset}>{t("cancel")}</UiButton>
    </UiChipRow>
  </UiStack>;
  const failure = map.can_edit && edit.error ? <UiNotice tone="error">{t("editError")}
    {edit.pending ? <UiButton onClick={() => send()} busy={edit.busy}>{t("retry")}</UiButton> : null}
  </UiNotice> : null;
  const list = (items: Topic[], label: string) => items.length ? <UiList label={label} items={items.map(item => ({
    id: item.topic_key, title: item.name[language], expanded: open === item.topic_key, onToggle: () => select(item.topic_key),
    disabled: edit.busy, trailing: item.mentions.toLocaleString(locale),
    tag: item.domain === "adjacent" ? <UiTag>{t("adjacent")}</UiTag> : undefined
  }))} /> : <UiEmpty>{t("results", { count: 0 })}</UiEmpty>;
  const query = when();
  const detail = open ? <SignalMapDetail key={open + revision} url={`${endpoint}?${query}&detail=${encodeURIComponent(open)}`}
    start={start} end={end} probable={topic?.probable_mentions} /> : null;
  const back = () => select(null);
  const outsideButton = (name: string) => <UiButton variant="danger" expanded={action === "outside"} disabled={edit.busy}
    onClick={() => action === "outside" ? reset() : begin("outside")}>{name}</UiButton>;
  const panel = topic ? <UiPanel parentTitle={t("title")} key={topic.topic_key} title={topic.name[language]} onBack={back}
    actions={map.can_edit && !edit.pending && (!action || action === "merge" || action === "outside") ? <UiStack gap={2}>
      {topic.out_of_subject
        ? <UiButton variant="primary" disabled={edit.busy} onClick={() => scope({ topic_key: topic.topic_key }, false)}>{t("rowInside")}</UiButton>
        : <>
          {others.length && action !== "outside" ? <UiButton variant={action === "merge" ? "secondary" : "primary"} expanded={action === "merge"} disabled={edit.busy} onClick={() => action === "merge" ? reset() : begin("merge")}>{t("merge")}</UiButton> : null}
          {action === "merge" ? confirm(() => send({ operation: "merge_topics", source_topic_key: topic.topic_key, target_topic_key: destination }), "destination")
            : outsideButton(t("topicOutside"))}
          {action === "outside" ? confirm(() => scope({ topic_key: topic.topic_key }, true), "reason") : null}
        </>}
    </UiStack> : undefined}>
    <UiStack>
      {detail}
      {topic.definition[language]}
      {topic.references?.[language]?.map(key => <UiButton key={key} variant="quiet" onClick={() => select(key)}>
        {t("see", { name: choices.find(item => item.key === key)?.name ?? "" })}
      </UiButton>)}
      {topic.domain === "adjacent" ? <UiNotice>{t("adjacentHelp")}</UiNotice> : null}
      {map.can_edit && topic.out_of_subject?.by === "person" && topic.out_of_subject.reason ?
        <UiNotice>{t("scopeWhy", { reason: topic.out_of_subject.reason })}</UiNotice> : null}
      {map.can_edit && topic.under_floor ? <UiTag evidence={t("underFloorHelp", { yes: topic.under_floor.yes,
        judged: topic.under_floor.judged })}>{t("underFloor")}</UiTag> : null}
      {failure}
      <UiSection title={t("mentions")}>
        {mentions === null ? <UiNotice tone="error">{t("failed")} <UiButton onClick={() => setRetry(n => n + 1)}>{t("retry")}</UiButton></UiNotice>
          : !mentions ? <UiSkeleton label={t("loadingMentions")} /> : !mentions.mentions.length ? <UiEmpty>{t("noMentions")}</UiEmpty>
          : mentions.mentions.map(mention => <UiQuote key={mention.root_id} href={mention.url}
            platform={mention.platform ? signalPlatformNameV1(mention.platform) : null}
            date={mention.published_at ? signalPublishedDayV1(mention.published_at, locale) : null} source={t("source")}
            actions={map.can_edit && !edit.pending ? <UiStack gap={2}>
              {mention.by_person ? <UiTag>{t("byPerson")}</UiTag> : null}
              <UiChipRow>
                {others.length ? <UiButton variant="quiet" disabled={edit.busy} onClick={() => begin(`move:${mention.root_id}`)}>{t("move")}</UiButton> : null}
                <UiButton variant="danger" disabled={edit.busy} onClick={() => begin(`remove:${mention.root_id}`)}>{t("remove")}</UiButton>
              </UiChipRow>
              {action === `move:${mention.root_id}` ? confirm(() => send({ operation: "move_label", root_id: mention.root_id,
                from_topic_key: topic.topic_key, to_topic_key: destination }), "destination") : null}
              {action === `remove:${mention.root_id}` ? confirm(() => send({ operation: "remove_label", topic_key: topic.topic_key, root_id: mention.root_id }), "none") : null}
            </UiStack> : undefined}>{signalDisplayTextV1(mention.text)}</UiQuote>)}
        {mentions && mentions.total > mentions.mentions.length ?
          <UiNotice>{t("showing", { shown: mentions.mentions.length, total: mentions.total.toLocaleString(locale) })}</UiNotice> : null}
        {mentions?.total ? <UiLinkButton href={`${window.location.pathname.replace(/\/topics\/?$/u, "/mentions")}?view=all_conversations&${query}&mapTopic=${encodeURIComponent(topic.topic_key)}`}>
          {t("allMentions")}</UiLinkButton> : null}
      </UiSection>
    </UiStack>
  </UiPanel> : group ? <UiPanel parentTitle={t("title")} key={group.key} title={group.title} onBack={back}
    actions={map.can_edit && !edit.pending && group.editable ? <UiStack gap={2}>
      {outsideButton(t("themeOutside"))}
      {action === "outside" ? confirm(() => scope({ theme_key: group.key }, true), "reason") : null}
    </UiStack> : undefined}>
    <UiStack>{detail}{failure}{list(group.topics, group.title)}</UiStack>
  </UiPanel> : null;
  return <UiIndex busy={edit.busy} panel={panel}
    header={<UiPageHeader title={t("title")} context={t("body", { themes: count, topics: visible.length })} />}>
    <UiSheet label={t("title")}>
      {!panel ? failure : null}
      {groups.map(item => <UiGroup key={item.key} title={item.title} collapsed={item.collapsed}
        selected={open === item.key} onSelect={() => { if (!edit.busy) select(item.key); }}>
        {list(item.topics, item.title)}
      </UiGroup>)}
    </UiSheet>
  </UiIndex>;
}

"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import type { SignalListeningMapV1, SignalListeningTopicMentionsV1 } from "@noisia/db";
import { useMfpMutation } from "../brands/useMfpResource";
import { signalDisplayTextV1 } from "./signal-display-text";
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
    {below === "loading" || below === "loadingFolded" ? <p className="signal-v2-listening__note" role="status">{t("loadingMap")}</p> : null}
    {below === "loading" ? null
      : below === "notReady" ? <p className="signal-v2-listening__note">{t("mapNotReady")}</p>
      : below === "folded" || below === "loadingFolded" ? <details className="signal-v2-listening__previous"><summary>{t("previousMap")}</summary>{children}</details>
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
const themeScope = signalListeningThemeScopeV1;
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
/**
 * Signal: the reviewed topic map in two levels. Topics outside the category stay
 * hidden until asked for. A person who may edit topics can open one, take a
 * mention out of it or move it, and fold a topic into another. None of it is
 * needed for the report to work.
 */
export function SignalListeningMap({ workspaceId, period, segment, filters, refreshKey, onAvailable, onState }: { workspaceId: string; period?: Period; segment?: string; refreshKey?: string;
  filters?: SignalMentionAttributeFilters;
  onAvailable?: (available: boolean) => void; onState?: (state: SignalListeningMapStateV1) => void }) {
  const t = useTranslations("Listening.map");
  const language = useLocale().toLowerCase().startsWith("es") ? "es" : "en";
  const endpoint = `/api/data-os/signal/${encodeURIComponent(workspaceId)}/listening/map`;
  const [map, setMap] = useState<(SignalListeningMapV1 & { reviewed?: boolean }) | null>(null);
  const [outside, setOutside] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [mentions, setMentions] = useState<SignalListeningTopicMentionsV1 | null>(null);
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
    if (response.ok) setMap(await response.json() as SignalListeningMapV1);
  }, [endpoint, when]);
  const available = map?.reviewed ?? Boolean(map?.cycle_id);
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
    if (shown.current === topic) setMentions(page);
  }, [endpoint, when]);
  // A page read again with another country arrives with both things changed at once: what the map is read for, and the
  // value that says the page was refreshed. The first is already a reading of the map, so it also counts as the refresh:
  // without that the map was read twice, half a minute each, for one choice.
  const refreshed = useRef(refreshKey), latestRefresh = useRef(refreshKey);
  latestRefresh.current = refreshKey;
  useEffect(() => {
    const controller = new AbortController();
    setMap(null); setOpen(null); setSettled(false);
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
    setMentions(null); setDestination("");
    if (!open) return;
    const controller = new AbortController();
    void readMentions(open, controller.signal).catch(() => undefined);
    return () => controller.abort();
  }, [open, readMentions]);
  const choices = useMemo(() => (map?.themes ?? []).flatMap(theme => theme.topics).map(topic => ({ key: topic.topic_key, name: topic.name[language] }))
    .sort((a, b) => a.name.localeCompare(b.name)), [map, language]);
  // A map can be corrected before any loop has reviewed it: it is shown as soon as it has topics, and says that nobody
  // reviewed it yet. With no topics there is nothing to show.
  if (!map || !signalListeningMapShownV1(map)) return null;
  const reviewed = map.reviewed ?? (map.cycle_id !== null);

  // What stays hidden until asked for is what the loop read as outside and nobody brought back. A topic a person brought
  // back to the subject is shown with the rest, whatever the loop read; one a person left outside stays in sight, marked.
  const hidden = map.themes.reduce((sum, theme) => sum + theme.topics.filter(signalListeningHiddenTopicV1).length, 0);
  const leftOut = signalListeningLeftOutByPersonV1(map);
  const themes = map.themes.map(theme => ({ ...theme, topics: theme.topics.filter(topic => outside || !signalListeningHiddenTopicV1(topic)) })).filter(theme => theme.topics.length);
  const send = (body: Record<string, unknown>, merged = false) => void edit.send(edit.pending ? undefined : body).then(result => {
    if (!result) return;
    if (merged) setOpen(null); else if (open) void readMentions(open).catch(() => undefined);
    void readMap().catch(() => undefined);
  });
  const others = choices.filter(choice => choice.key !== open);
  // Leaving a topic or a whole theme outside the subject, or bringing it back, is the same correction with the other value:
  // it is undone the way it was done. The reason is sent only when one was written.
  const scope = (target: { topic_key: string } | { theme_key: string }, isOutside: boolean) => send({
    operation: "topic_key" in target ? "set_topic_scope" : "set_theme_scope", ...target, outside: isOutside,
    ...(isOutside && reason.trim() ? { reason: reason.trim().slice(0, 400) } : {}) });

  return <section className="signal-v2-card signal-v2-card--full signal-v2-listening" aria-label={t("title")} aria-busy={edit.busy}>
    <header className="signal-v2-listening__head">
      <div><h3>{t("title")}</h3><p>{t(reviewed ? "body" : "bodyUnreviewed", { themes: themes.filter(theme => theme.theme_key !== null).length, topics: themes.reduce((sum, theme) => sum + theme.topics.length, 0) })}
        {/* What a person left outside stays in sight and in the count above, so the head says how many of them there are. */}
        {leftOut ? ` ${t("leftOutByPerson", { count: leftOut })}` : ""}</p></div>
      {hidden ? <label className="signal-v2-listening__toggle"><input type="checkbox" checked={outside} onChange={event => setOutside(event.target.checked)} />
        {t("showOutside", { count: hidden })}</label> : null}
    </header>
    {map.can_edit ? <div className="signal-v2-listening__edit">
      <p className="signal-v2-listening__note">{t("scopeHelp")}</p>
      <label>{t("scopeReason")}<input maxLength={400} value={reason} placeholder={t("scopeReasonExample")} disabled={edit.busy}
        onChange={event => setReason(event.target.value)} /></label>
    </div> : null}
    {themes.map(theme => <table key={theme.theme_key ?? "none"}>
      <caption>{theme.name ? theme.name[language] : t("noTheme")}
        {map.can_edit && theme.theme_key !== null && themeScope(theme.topics) ? <>{" "}<button type="button" disabled={edit.busy}
          onClick={() => scope({ theme_key: theme.theme_key! }, themeScope(theme.topics) === "outside")}>
          {t(themeScope(theme.topics) === "outside" ? "themeOutside" : "themeInside")}</button></> : null}</caption>
      <thead><tr><th>{t("topic")}</th><th>{t("scope")}</th><th>{t("mentions")}</th>{map.can_edit ? <th>{t("rowScope")}</th> : null}</tr></thead>
      <tbody>{theme.topics.flatMap(topic => [<tr key={topic.topic_key}>
        <th scope="row" title={topic.definition[language]}>
          {/* Anyone who can see the map can open a topic and read its mentions. Only who may edit gets the corrections. */}
          <button type="button" className="signal-v2-listening__topic" aria-expanded={open === topic.topic_key}
            onClick={() => setOpen(current => current === topic.topic_key ? null : topic.topic_key)}>{topic.name[language]}</button>
          {topic.merged_from.length ? <small> · {t("mergedFrom", { count: topic.merged_from.length })}</small> : null}
          {topic.out_of_subject ? <small title={topic.out_of_subject.reason ?? undefined}> · {t(topic.out_of_subject.by === "person" ? "outByPerson" : "outByLoop")}
            {/* The reason a person wrote is read where the mark is, by who may correct the map: it used to show only on hover. */}
            {map.can_edit && topic.out_of_subject.by === "person" && topic.out_of_subject.reason ? ` (${t("scopeWhy", { reason: topic.out_of_subject.reason })})` : ""}</small> : null}
          {/* For the team only: the loop found that the topic's own members do not fit its definition. */}
          {map.can_edit && topic.under_floor ? <small title={t("underFloorHelp", { yes: topic.under_floor.yes, judged: topic.under_floor.judged })}> · {t("underFloor")}</small> : null}</th>
        <td>{t(`domain.${topic.domain}`)}</td>
        <td>{topic.mentions.toLocaleString()}{topic.probable_mentions ? <small title={t("probableHelp")}> · {t("probable", { count: topic.probable_mentions.toLocaleString() })}</small> : null}</td>
        {/* Leaving one topic out, or bringing it back, is done from its row: it used to be found only after opening the
            topic. It is the same correction, with the reason written above, and it is undone with the same button. */}
        {map.can_edit ? <td><button type="button" className="signal-v2-listening__row-scope" disabled={edit.busy}
          title={t(topic.out_of_subject ? "topicInside" : "topicOutside")} onClick={() => scope({ topic_key: topic.topic_key }, !topic.out_of_subject)}>
          {t(topic.out_of_subject ? "rowInside" : "rowOutside")}</button></td> : null}</tr>,
      open === topic.topic_key ? <tr key={`${topic.topic_key}:edit`}><td colSpan={map.can_edit ? 4 : 3} className="signal-v2-listening__edit">
        <p className="signal-v2-listening__note">{topic.definition[language]}</p>
        {map.can_edit ? <><label>{t("destination")}<select value={destination} disabled={edit.busy} onChange={event => setDestination(event.target.value)}>
          <option value="">{t("choose")}</option>{others.map(choice => <option key={choice.key} value={choice.key}>{choice.name}</option>)}</select></label>
        <button type="button" disabled={edit.busy || !destination} onClick={() => send({ operation: "merge_topics", source_topic_key: topic.topic_key, target_topic_key: destination }, true)}>
          {t("merge")}</button>{" "}
        <button type="button" disabled={edit.busy} onClick={() => scope({ topic_key: topic.topic_key }, !topic.out_of_subject)}>
          {t(topic.out_of_subject ? "topicInside" : "topicOutside")}</button></> : null}
        {topic.out_of_subject?.reason ? <p className="signal-v2-listening__note">{t("scopeWhy", { reason: topic.out_of_subject.reason })}</p> : null}
        {!mentions ? <p role="status">{t("loadingMentions")}</p> : mentions.mentions.length === 0 ? <p>{t("noMentions")}</p> : <ul>
          {mentions.mentions.map(mention => <li key={mention.root_id}>
            <span>{signalDisplayTextV1(mention.text)}</span>{" "}
            {mention.url ? <a href={mention.url} target="_blank" rel="noreferrer noopener">{[mention.platform, mention.published_at?.slice(0, 10)].filter(Boolean).join(" · ") || t("source")}</a> : null}
            {mention.by_person && map.can_edit ? <small> · {t("byPerson")}</small> : null}
            {map.can_edit ? <>{" "}<button type="button" disabled={edit.busy} onClick={() => send({ operation: "remove_label", topic_key: topic.topic_key, root_id: mention.root_id })}>{t("remove")}</button>{" "}
            <button type="button" disabled={edit.busy || !destination}
              onClick={() => send({ operation: "move_label", root_id: mention.root_id, from_topic_key: topic.topic_key, to_topic_key: destination })}>{t("move")}</button></> : null}
          </li>)}</ul>}
        {mentions && mentions.total > mentions.mentions.length ? <p className="signal-v2-listening__note">{t("showing", { shown: mentions.mentions.length, total: mentions.total.toLocaleString() })}</p> : null}
        {map.can_edit && edit.error ? <p role="alert">{t("editError")}</p> : null}
      </td></tr> : null])}</tbody>
    </table>)}
  </section>;
}

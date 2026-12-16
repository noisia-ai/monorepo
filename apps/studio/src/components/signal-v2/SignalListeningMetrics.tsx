"use client";

import {ChoiceFilter} from "../ui/UiFilterBar";
import {Card,UiRefresh} from "../ui/primitives/surfaces";
import {MatrixTable} from "../ui/UiTable";
import { useEffect, useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import type { SignalListeningQuestionMetricsV1, SignalListeningStateV1 } from "@noisia/db";
import { listeningDistributionBaseV1, type ClientQuestionTables } from "@/lib/data-os/signal-listening-metrics-reader";
import { signalKeyAsWordsV1 } from "./signal-display-text";

type Metrics = (SignalListeningQuestionMetricsV1 | ClientQuestionTables) & { contract_version: "signal-listening-metrics-v1" };
const share = (part: number, total: number) => total ? `${Math.round(part / total * 1000) / 10}%` : "—";

/** Signal: a generic view of any question with options. Distribution, cross with topics and monthly trend. */
export function SignalListeningMetrics({ workspaceId, query = "", topicNames = {} }: { workspaceId: string; query?: string; topicNames?: Record<string, string> }) {
  const t = useTranslations("Listening.metrics"), locale = useLocale();
  const base = `/api/data-os/signal/${encodeURIComponent(workspaceId)}/listening`;
  const [questions, setQuestions] = useState<SignalListeningStateV1["configuration"]["questions"]>([]);
  const [selected, setSelected] = useState("");
  const [metrics, setMetrics] = useState<Metrics | null>(null);
  const [failed, setFailed] = useState(false);
  // Reading one question of a large brand takes about half a minute. What was read is kept while the page is open, so
  // going back to a question already seen does not wait again. A page opened again reads again: nothing here gets old.
  const answers = useRef(new Map<string, Metrics>());

  useEffect(() => {
    const controller = new AbortController();
    setQuestions([]); setSelected(""); setMetrics(null); answers.current = new Map();
    void fetch(base, { cache: "no-store", signal: controller.signal }).then(async response => {
      if (!response.ok) return;
      const state = await response.json() as SignalListeningStateV1;
      const active = state.configuration.questions.filter(question => question.active);
      setQuestions(active); setSelected(active[0]?.key ?? "");
    }).catch(() => undefined);
    return () => controller.abort();
  }, [base]);
  useEffect(() => {
    if (!selected) return;
    const kept = answers.current.get(selected), read = answers.current;
    setFailed(false); if(kept)setMetrics(kept);
    if (kept) return;
    const controller = new AbortController();
    void fetch(`${base}/metrics?question=${encodeURIComponent(selected)}${query ? "&" + query : ""}`, { cache: "no-store", signal: controller.signal }).then(async response => {
      if (controller.signal.aborted) return;
      if (!response.ok) { setMetrics(null); setFailed(true); return; }
      const body = await response.json() as Metrics;
      if (controller.signal.aborted) return;
      read.set(selected, body); setMetrics(body);
    }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [base, selected, query]);

  const question = questions.find(item => item.key === (metrics?.question_key ?? selected));
  const options = useMemo(() => question?.options.map(option => option.key) ?? [], [question]);
  // An option is stored under its key. A reader gets it as words, with what it means on hover.
  const meaning = useMemo(() => new Map(question?.options.map(option => [option.key, option.definition]) ?? []), [question]);
  const optionName = (key: string) => <span title={meaning.get(key)}>{signalKeyAsWordsV1(key, locale)}</span>;
  const topics = useMemo(() => {
    const rows = new Map<string, Record<string, number>>();
    for (const row of metrics?.by_topic ?? []) rows.set(row.topic_key, { ...rows.get(row.topic_key), [row.option]: row.roots });
    return [...rows].map(([topic_key, counts]) => ({ topic_key, counts, total: Object.values(counts).reduce((sum, value) => sum + value, 0) }))
      .sort((a, b) => b.total - a.total).slice(0, 12);
  }, [metrics]);
  const periods = useMemo(() => {
    const rows = new Map<string, Record<string, number>>();
    for (const row of metrics?.trend ?? []) rows.set(row.period, { ...rows.get(row.period), [row.option]: row.roots });
    return [...rows].map(([period, counts]) => ({ period, counts, total: Object.values(counts).reduce((sum, value) => sum + value, 0) }))
      .sort((a, b) => a.period.localeCompare(b.period)).slice(-18);
  }, [metrics]);
  // Nothing to show until the brand defines a question: the widget stays out of the way.
  if (!questions.length) return null;
  const answered = metrics ? listeningDistributionBaseV1(metrics) : 0;

  return <Card title={t("title")} help={{title:t("title"),body:t("body"),reading:t("sharesHelp")}}
    action={<ChoiceFilter label={t("question")} options={questions.map(q=>({value:q.key,name:q.text}))} value={selected} change={setSelected}/>}>
    <UiRefresh busy={!failed&&!!metrics&&selected!==metrics.question_key}>
    {failed ? <p role="alert">{t("unavailable")}</p> : !metrics ? <p role="status">{t("loading")}</p> : answered === 0 ? <p>{t("empty")}</p> : <>
      {/* The note says how many mentions were answered: that is about the processing, and only the team reads it. */}
      {"answered" in metrics ? <p className="signal-v2-listening__note">{t(question?.scope === "all" ? "scopeAll" : "scopeConsumer", { count: metrics.answered.toLocaleString() })}</p> : null}
      <MatrixTable><caption>{t("distribution")}</caption>
        <thead><tr><th>{t("option")}</th><th>{t("mentions")}</th><th>{t("share")}</th></tr></thead>
        <tbody>{metrics.distribution.map(row => <tr key={row.option}><th scope="row">{optionName(row.option)}</th>
          <td>{row.roots.toLocaleString()}</td><td>{share(row.roots, answered)}</td></tr>)}</tbody></MatrixTable>
      {topics.length ? <MatrixTable><caption>{t("byTopic")}</caption>
        <thead><tr><th>{t("topic")}</th>{options.map(option => <th key={option}>{optionName(option)}</th>)}</tr></thead>
        <tbody>{topics.map(row => <tr key={row.topic_key}><th scope="row">{topicNames[row.topic_key] ?? signalKeyAsWordsV1(row.topic_key, locale)}</th>
          {options.map(option => <td key={option}>{share(row.counts[option] ?? 0, row.total)}</td>)}</tr>)}</tbody></MatrixTable> : null}
      {periods.length > 1 ? <MatrixTable><caption>{t("trend")}</caption>
        <thead><tr><th>{t("period")}</th>{options.map(option => <th key={option}>{optionName(option)}</th>)}</tr></thead>
        <tbody>{periods.map(row => <tr key={row.period}><th scope="row">{row.period}</th>
          {options.map(option => <td key={option}>{share(row.counts[option] ?? 0, row.total)}</td>)}</tr>)}</tbody></MatrixTable> : null}
    </>}
    </UiRefresh>
  </Card>;
}

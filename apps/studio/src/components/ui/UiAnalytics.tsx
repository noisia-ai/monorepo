"use client";
import { UiPageTitle } from "@/components/ui/UiPageTitle";
import { measureMomentum } from "./momentum";
import { signalDisplayTextV1, signalPlatformNameV1 } from "../signal-v2/signal-display-text";

import { useWideDetail } from "./useUiIndexSelection";
import { Fragment, useState, type ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import { ArrowDown, ArrowUp, CaretDown, CaretRight, ArrowUpRight } from "@phosphor-icons/react";
import { addDays, differenceInCalendarDays, parseISO } from "date-fns";
import type {
  TopicGroup,
  TopicDashboard,
  TopicRow,
  Volume,
  DailyVolume,
} from "@noisia/db/signal-topics-dashboard";
import { UiDisclosure } from "./UiSheet";
import { UiTrail, UiPageRange } from "./UiTrail";
import { Actions } from "./primitives/surfaces";
import { UiList } from "./UiList";
import { UiScrollArea } from "./UiScrollArea";
import { UiMetric } from "./UiMetric";
import { UiChart, seriesColor, type Plot } from "./UiChart";
import { UiListeningSkeleton, topicFigures } from "./UiListeningSkeleton";
import { UiLinkButton } from "./UiButton";
import { UiStackScreen, UiPeriodChange } from "./UiMotion";
import { civil, referencePeriod, type Period } from "./UiPeriod";
import type { Selection } from "./UiAudienceFilters";
import { SignalSourceIcon } from "./SignalSourceIcon";
import { Segments } from "./primitives/inputs";
import { UiSkeleton } from "./UiEmpty";
import { UiCardHeader, translatedHelp, Card, Hint, item, surface } from "./primitives/surfaces";
import { Button } from "./primitives/button";
import { cn } from "@/lib/utils";

type Pair = Pick<TopicRow, "current" | "previous">;
export const layout = "tw:grid tw:gap-4 tw:min-w-0 tw:content-start";
export const heading = "ui-section-title";
export const muted = "tw:text-ui-xs tw:text-muted-foreground tw:leading-normal";
const row = "tw:flex tw:items-center tw:min-w-0 tw:gap-2";
export const excluded = (g: TopicGroup) => g.key === "person" || g.key === "loop";
export function useLabels() {
  const t = useTranslations("TopicsV4"),
    locale = useLocale(),
    lang = locale.startsWith("es") ? "es" : "en";
  const number = new Intl.NumberFormat(locale).format;
  const pct = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 1 }).format;
  const groupName = (g: TopicGroup) =>
    g.name?.[lang] ?? t(g.key === "loop" ? "loop" : g.key === "person" ? "person" : "ungrouped");
  return {
    t,
    help: (key: string) => translatedHelp(t, "help." + key),
    locale,
    lang,
    number,
    pct,
    groupName,
  } as const;
}
export function UiDashboardSkeleton({ detail = false }: { detail?: boolean }) {
  const t = useTranslations("App");
  return <UiListeningSkeleton section="topics" detail={detail} label={t("pending.topics")} />;
}
export function UiReadState({ error, retry }: { error?: boolean; retry?: () => void }) {
  const { t } = useLabels();
  return (
    <Card>
      <div role={error ? "alert" : "status"} className={layout}>
        {t(error ? "failed" : "empty")}
        {error && <Button onClick={retry}>{t("retry")}</Button>}
      </div>
    </Card>
  );
}

function Delta({
  a,
  b,
  points = false,
  period,
}: {
  a: number;
  b?: number;
  points?: boolean;
  period?: string;
}) {
  const { t, pct, locale } = useLabels();
  if (b === undefined || (!points && !b))
    return (
      <span className={muted} title={t("noCompare")}>
        —
      </span>
    );
  const diff = a - b;
  const text = points
    ? t("points", { n: (Math.abs(diff) * 100).toLocaleString(locale, { maximumFractionDigits: 1 }) })
    : pct(Math.abs(diff) / b);
  const content = (
    <span
      className={cn(
        "tw:inline-flex tw:items-center tw:font-normal tw:text-ui-xs tw:whitespace-nowrap tw:tabular-nums",
        diff > 0 ? "tw:text-positive" : diff < 0 ? "tw:text-destructive" : "tw:text-muted-foreground",
      )}
    >
      {diff > 0 ? <ArrowUp weight="bold" /> : diff < 0 ? <ArrowDown weight="bold" /> : null}
      {text}
    </span>
  );
  return period ? <Hint label={t("versus", { period })}>{content}</Hint> : content;
}
const spark = (
  name: string,
  daily: DailyVolume[],
  key: "mentions" | "interactions" = "mentions",
  color?: string,
) => (
  <UiChart
    label={name}
    plot={{
      kind: "spark",
      labels: daily.map((d) => d.day),
      tracks: [{ name, data: daily.map((d) => d[key]), color }],
    }}
  />
);
const fraction = (v: number, n: number) => (n ? v / n : 0);
/** Always compare the same platform, even when the previous leader was different. */
export function UiLeadingNetwork({ data: { current, previous }, period }: { data: Pair; period: string }) {
  const { t, help, pct } = useLabels();
  const leaders=current.networks.filter(n=>n.value>0).sort((a,b)=>b.value-a.value).slice(0,3);
  if(!current.mentions||!leaders.length)return null;
  return <div className="tw:grid tw:gap-2 tw:min-w-0">
    <UiCardHeader title={t("leading")} help={help("leading")}/>
    {leaders.map(network=>{
      const share=fraction(network.value,current.mentions);
      const before=previous?.mentions?(previous.networks.find(n=>n.name===network.name)?.value??0)/previous.mentions:undefined;
      return <div key={network.name} className={row}>
        <SignalSourceIcon platform={network.name}/>
        <span className="tw:truncate tw:grow" title={signalPlatformNameV1(network.name)}>{signalPlatformNameV1(network.name)}</span>
        <strong>{pct(share)}</strong>
        {before!==undefined&&<Delta points a={share} b={before} period={period}/>}
      </div>;
    })}
  </div>;
}

function Metrics({ data, groups, period }: { data: Pair; groups?: TopicGroup[]; period: string }) {
  const { t, help, number, pct, lang } = useLabels(),
    { current: c, previous: b } = data;
  const topics = groups
    ?.flatMap((g) => g.topics)
    .filter((v) => v.current.mentions)
    .sort((a, b) => b.current.mentions - a.current.mentions);
  const top = topics?.[0];
  const count = (k: "mentions" | "interactions") => (
    <UiMetric
      help={help(k)}
      label={t(k)}
      headline={number(c[k])}
      spark={groups ? spark(t(k), c.daily, k) : undefined}
      footer={<Delta a={c[k]} b={b?.[k]} period={period} />}
    />
  );
  return (
    <div
      data-summary=""
      className={cn(
        "tw:gap-3 tw:min-w-0 tw:wide:grid",
        topicFigures(!groups),
      )}
    >
      {[
        count("mentions"),
        groups ? (
          count("interactions")
        ) : (
          <UiMetric
            help={help("share")}
            label={t("share")}
            headline={pct(c.share)}
            footer={<Delta a={c.share} b={b?.share} points period={period} />}
          />
        ),
        groups ? (
          <UiMetric
            help={help("active")}
            label={t("active")}
            headline={number(topics?.length ?? 0)}
            footer={t("groupCount", { n: groups.filter((g) => g.current.mentions).length })}
          />
        ) : (
          count("interactions")
        ),
        ...(groups
          ? [
              <UiMetric
                key="top"
                compact
                help={help("largest")}
                label={t("largest")}
                headline={top?.name[lang] ?? "—"}
                footer={top ? t("of", { n: pct(top.current.share) }) : "—"}
              />,
            ]
          : []),
        ...(data.current.mentions && data.current.networks.some(n=>n.value>0)
          ? [<UiLeadingNetwork key="net" data={data} period={period} />] : []),
      ].map((m, i) => (
        <Card
          key={i}
          className={cn(
            "tw:min-h-(--ui-layout-metric)",
            groups && "tw:min-w-0 tw:py-3",
            groups && i === 4 && "tw:col-span-2 tw:wide:col-span-1",
          )}
        >
          {m}
        </Card>
      ))}
    </div>
  );
}

function days(range: Period) {
  const start = parseISO(range.from),
    length = differenceInCalendarDays(parseISO(range.to), start) + 1;
  return Array.from({ length: Math.min(length, 36600) }, (_, i) => civil(addDays(start, i)));
}
function aligned(points: DailyVolume[], range: string[]) {
  const series = new Map(points.map((p) => [p.day, p.mentions]));
  return range.map((day) => series.get(day) ?? 0);
}
function networkRows(volume: Volume, other: string) {
  const first = volume.networks.slice(0, 5).map((n) => ({ ...n, name: signalPlatformNameV1(n.name) })),
    rest = volume.networks.slice(5);
  if (!rest.length) return first;
  const totals = new Map<string, number>();
  for (const net of rest)
    for (const day of net.daily) totals.set(day.day, (totals.get(day.day) ?? 0) + day.mentions);
  return [
    ...first,
    {
      name: other,
      value: rest.reduce((a, n) => a + n.value, 0),
      daily: [...totals].map(([day, mentions]) => ({ day, mentions, interactions: 0 })),
    },
  ];
}
function TouchSeries({ plot, volume }: { plot: Extract<Plot, { tracks: unknown }>; volume: Volume }) {
  const { t, number } = useLabels();
  const [cursor, scrub] = useState<number | null>(null);
  const day = cursor === null ? undefined : plot.labels[cursor];
  return (
    <>
      <div className={row}>
        <strong className="ui-kpi">
          {number(day ? (volume.daily.find((v) => v.day === day)?.mentions ?? 0) : volume.mentions)}
        </strong>
        <span className="ui-secondary">{day && cursor !== null ? plot.ticks?.[cursor] : t("mentions")}</span>
      </div>
      <div className="ui-scrub">
        <UiChart fill label={t("trend")} onCursor={scrub} plot={plot} />
      </div>
    </>
  );
}
export function UiSeriesCard({
  data,
  selection,
  groups,
  network,
  phone,
}: {
  data: Pair;
  selection: Selection;
  groups?: TopicGroup[];
  network?: boolean;
  phone: boolean;
}) {
  const [split, set] = useState(false);
  const { t, help, locale, groupName } = useLabels();

  const labels = days(selection.period),
    ref = referencePeriod(selection.period, selection.comparison, selection.custom);
  const nets = networkRows(data.current, t("others"));
  const fmt = new Intl.DateTimeFormat(locale, { month: "short", day: "numeric" });
  const by = network ? t("byNetwork") : t("byGroup");
  const reference = ref ? aligned(data.previous?.daily ?? [], days(ref)) : [];
  const tracks =
    split && network
      ? nets.map((net) => ({ name: net.name, data: aligned(net.daily, labels) }))
      : split && groups
        ? groups.map((g) => ({ name: groupName(g), data: aligned(g.current.daily, labels) }))
        : [
            { name: t("today"), data: aligned(data.current.daily, labels) },
            ...(data.previous && ref
              ? [{ name: t("previous"), data: labels.map((_, i) => reference[i] ?? null), dashed: true }]
              : []),
          ];
  const plot: Plot = {
    kind: split ? "line" : "area",
    labels,
    ticks: labels.map((d) => fmt.format(parseISO(d))),
    tracks,
  };
  return (
    <Card
      help={help("trend")}
      className={groups ? "tw:wide:col-span-12" : undefined}
      title={t("trend")}
      action={
        (network || groups) && (
          <Segments
            label={t("trend")}
            items={[t("total"), by]}
            value={split ? by : t("total")}
            change={(v) => set(v === by)}
          />
        )
      }
    >
      {phone ? (
        <TouchSeries plot={plot} volume={data.current} />
      ) : (
        <div className="ui-series">
          <UiChart fill label={t("trend")} plot={plot} />
        </div>
      )}
      {
        <div className="tw:flex tw:gap-x-4 tw:gap-y-2 tw:flex-wrap tw:justify-center tw:text-ui-xs tw:mt-2">
          {tracks.map((track, i) => (
            <span className={row} key={i}>
              <span
                className={cn(
                  "tw:w-4 tw:border-x-0 tw:border-b-0 tw:border-t-2",
                  !split && i ? "tw:border-dashed tw:opacity-50" : "tw:border-solid",
                )}
                style={{ borderTopColor: seriesColor(split ? i : 0) }}
              />
              {track.name}
            </span>
          ))}
        </div>
      }
    </Card>
  );
}

function GroupBars({
  data,
  groups,
  pick,
  network = false,
}: {
  data: TopicDashboard;
  groups: TopicGroup[];
  pick: (g: TopicGroup) => void;
  network?: boolean;
}) {
  const { pct, groupName, t } = useLabels();
  const networks = data.current.networks;
  const [selected, select] = useState("X");
  const source = network
    ? (networks.find((n) => signalPlatformNameV1(n.name) === selected) ?? networks[0])
    : undefined;
  return (
    <div className={layout} data-breakdown={network ? undefined : ""}>
      {network && (
        <UiScrollArea axis="x" className={row} role="group" aria-label={t("network")}>
          {networks.map((n) => (
            <Button
              key={n.name}
              aria-label={signalPlatformNameV1(n.name)}
              aria-pressed={n === source}
              variant={n === source ? "primary" : "quiet"}
              onClick={() => select(signalPlatformNameV1(n.name))}
            >
              <SignalSourceIcon platform={n.name} />
            </Button>
          ))}
        </UiScrollArea>
      )}
      {groups.map((g, i) => {
        const share = source
          ? fraction(g.current.networks.find((n) => n.name === source.name)?.value ?? 0, source.value)
          : g.current.share;
        return (
          <button data-ui-control="UiAnalytics"
            type="button"
            key={g.key}
            className={cn(item, "tw:grid tw:p-0 tw:gap-1 tw:w-full tw:text-foreground")}
            onClick={() => pick(g)}
          >
            <span>{groupName(g)}</span>
            <span className={row}>
              <span className="tw:rounded-full tw:bg-secondary tw:h-2 tw:flex-1">
                <span
                  className="tw:block tw:h-full tw:rounded-full"
                  style={{ width: Math.min(100, share * 100) + "%", backgroundColor: seriesColor(i) }}
                />
              </span>
              <span className="tw:text-ui-xs tw:tabular-nums tw:min-w-12 tw:text-right">{pct(share)}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

export function UiOverview({
  children,
  data,
  selection,
  period,
  phone,
  pick,
}: {
  children?: ReactNode;
  data: TopicDashboard;
  selection: Selection;
  period: string;
  phone: boolean;
  pick: (g: TopicGroup, t?: TopicRow) => void;
}) {
  const { t, help, groupName, pct, number, lang } = useLabels();
  const wide = useWideDetail();
  // Move the same subtree in reading order without resetting an open topic.
  const detail = <Fragment key="detail">{children}</Fragment>;
  const groups = data.groups.filter((g) => !excluded(g) && g.current.mentions);
  const networks = data.current.networks.slice(0, 5);
  const points = groups.flatMap((g, i) =>
    g.topics.map((v) => ({
      current: v.current,
      previous: v.previous,
      group: g,
      topic: v,
      name: v.name[lang],
      value: v.current.mentions,
      interactions: v.current.interactions,
      share: v.current.share,
      color: seriesColor(i),
    })),
  );
  const measured = measureMomentum(data, points);
  const small = measured.smallIndices.map(index => {
    const { group, topic, name } = points[index]!;
    return { id: topic.key, title: name, description: groupName(group) };
  });
  const cells = groups.flatMap((g, y) =>
    networks.map((net, x): [number, number, number] => [
      x,
      y,
      Math.round(100 * fraction(g.current.networks.find((n) => n.name === net.name)?.value ?? 0, net.value)),
    ]),
  );
  return (
    <UiPeriodChange period={selection.period.from + selection.period.to + period}>
      <div className={layout}>
        <Metrics data={data} groups={groups} period={period} />
        {wide && detail}
        <div className="tw:grid tw:gap-4 tw:min-w-0 tw:wide:grid-cols-12">
          <Card help={help("split")} title={t("split")} className="tw:wide:col-span-7">
            {phone ? (
              <GroupBars data={data} groups={groups} pick={pick} />
            ) : (
              <>
                <div className="tw:sr-only tw:focus-within:not-sr-only">
                  {groups.map((g) => (
                    <button data-ui-control="UiAnalytics" key={g.key} type="button" className={item} onClick={() => pick(g)}>
                      {groupName(g)} {pct(g.current.share)} · {number(g.current.mentions)}
                    </button>
                  ))}
                </div>
                <div
                  data-breakdown=""
                  style={{ height: `max(11rem,calc(${groups.length} * var(--ui-layout-row)))` }}
                >
                  <UiChart
                    fill
                    label={t("split")}
                    plot={{
                      kind: "bars",
                      compact: phone,
                      rows: groups.map((g) => ({
                        name: groupName(g),
                        value: g.current.mentions,
                        extra: pct(g.current.share) + "  ·  " + number(g.current.mentions),
                      })),
                    }}
                    onPick={(_, i) => {
                      if (groups[i]) pick(groups[i]);
                    }}
                  />
                </div>
              </>
            )}
          </Card>
          {phone ? (
            <Card title={t("matrix")} help={help("matrix")}>
              <GroupBars network data={data} groups={groups} pick={pick} />
            </Card>
          ) : (
            <Card help={help("matrix")} title={t("matrix")} className="tw:wide:col-span-5">
              <div
                className="tw:grid tw:gap-1 tw:items-center"
                style={{
                  gridTemplateColumns: "minmax(0, 1fr) repeat(" + networks.length + ", minmax(0, .28fr))",
                }}
              >
                <span />
                {networks.map((n) => (
                  <span
                    key={n.name}
                    title={signalPlatformNameV1(n.name)}
                    className="tw:flex tw:justify-center"
                  >
                    <SignalSourceIcon platform={n.name} size={16} />
                  </span>
                ))}
                <div
                  className="tw:grid tw:auto-rows-fr tw:min-w-0"
                  style={{ height: `max(10rem,calc(${groups.length} * var(--ui-layout-row) - 1.375rem))` }}
                >
                  {groups.map((g) => (
                    <span
                      key={g.key}
                      title={groupName(g)}
                      className="tw:self-center tw:text-ui-xs tw:leading-tight tw:line-clamp-2"
                    >
                      {groupName(g)}
                    </span>
                  ))}
                </div>
                <div className="tw:col-[2/-1] tw:h-full">
                  <UiChart
                    fill
                    label={t("matrix")}
                    plot={{
                      kind: "heat",
                      cols: networks.map((n) => signalPlatformNameV1(n.name)),
                      rows: groups.map(groupName),
                      cells,
                      compact: true,
                    }}
                  />
                </div>
              </div>
            </Card>
          )}
          <UiSeriesCard data={data} selection={selection} groups={groups} phone={phone} />
          <Card title={t("bubble")} help={help("bubble")} className="tw:wide:col-span-12">
            {measured.available ? (
              <UiChart
                label={t("bubble")}
                plot={{
                  kind: "momentum",
                  points: measured.points,
                  x: t("x"),
                  y: t("y"),
                  quadrants: [t("q1"), t("q2"), t("q3"), t("q4")],
                }}
                onPick={
                  phone
                    ? undefined
                    : (_, i) => {
                        const p = points[measured.points[i]!.index];
                        if (p) pick(p.group, p.topic);
                      }
                }
              />
            ) : (
              <p className="ui-secondary">{t("unavailable")}</p>
            )}
            {small.length > 0 && (
              <UiDisclosure title={t("small", { n: small.length })}>
                <UiList label={t("small", { n: small.length })} items={small} />
              </UiDisclosure>
            )}
          </Card>
        </div>
        {!wide && detail}
      </div>
    </UiPeriodChange>
  );
}

// A directory can have hundreds of rows. A static line needs no chart instance.
function RowTrend({ daily, color }: { daily: DailyVolume[]; color: string }) {
  if (daily.length < 2) return <span data-trend="" aria-hidden />;
  const high = Math.max(...daily.map(day=>day.mentions), 1);
  const points = daily.map((day,i) => [i*60/(daily.length-1), 18-16*day.mentions/high].join(",")).join(" ");
  return <svg data-trend="" viewBox="0 0 60 20" aria-hidden>
    <polyline points={points} fill="none" stroke={color} strokeWidth={1.5} strokeLinejoin="round"/>
  </svg>;
}

export function UiDirectory({
  groups,
  phone,
  selected,
  pick,
  groupOnly = false,
}: {
  groups: TopicGroup[];
  phone: boolean;
  selected?: string;
  pick: (g: TopicGroup, v?: TopicRow) => void;
  groupOnly?: boolean;
}) {
  const { t, help, groupName, pct, number, lang } = useLabels();
  const [collapsed, set] = useState<Record<string, boolean>>({});
  const [prior, last] = useState(selected);
  if (prior !== selected) {
    last(selected);
    const active = groups.find((g) => g.topics.some((t) => t.key === selected));
    if (active) set({ ...collapsed, [active.key]: false });
  }
  return (
    <div className={phone ? layout : "ui-directory"}>
      {!phone && (
        <>
          <UiCardHeader title={t("explore")} help={help("explore")} />
          <div className="ui-counters ui-secondary">
            <span />
            <span data-trend="">{t("trend")}</span>
            {["mentions", "interactions", "change"].map((k) => (
              <span key={k}>{t(k)}</span>
            ))}
          </div>
        </>
      )}
      <UiScrollArea
        axis={phone ? "none" : "y"}
        data-directory=""
        className={cn(layout, "tw:auto-rows-max tw:gap-3 tw:pb-1")}
      >
        {groups.map((g, i) => {
          const quiet = excluded(g),
            closed = collapsed[g.key] ?? quiet;
          const color = quiet ? "var(--ui-color-faint)" : seriesColor(i);
          return (
            <section
              key={g.key}
              data-group={g.key}
              className={cn(surface, "tw:overflow-hidden tw:scroll-mt-14")}
            >
              {!groupOnly && (
                <button data-ui-control="UiAnalytics"
                  type="button"
                  aria-expanded={phone ? undefined : !closed}
                  className={cn(item, "tw:w-full tw:py-3 tw:gap-3")}
                  onClick={() => (phone ? pick(g) : set({ ...collapsed, [g.key]: !closed }))}
                >
                  <span className="tw:rounded-full tw:shrink-0 tw:size-2.5" style={{ background: color }} />
                  <span className="tw:flex-1 tw:min-w-0 tw:grid tw:gap-1">
                    <strong
                      className={cn("tw:font-bold tw:leading-snug", quiet && "tw:text-muted-foreground")}
                    >
                      {groupName(g)}
                    </strong>
                    <span className={muted}>
                      {pct(g.current.share)} · {t("topicCount", { n: g.topics.length })}
                    </span>
                    {quiet && (
                      <span className={muted}>{t(g.key === "loop" ? "loopHelp" : "personHelp")}</span>
                    )}
                  </span>
                  {!quiet && (
                    <span className="tw:w-16 tw:shrink-0">
                      {spark(groupName(g), g.current.daily, "mentions", color)}
                    </span>
                  )}
                  {phone ? (
                    <CaretRight />
                  ) : (
                    <CaretDown
                      className={cn(
                        "tw:transition-transform tw:motion-reduce:transition-none",
                        closed && "tw:-rotate-90",
                      )}
                    />
                  )}
                </button>
              )}
              {(groupOnly || (!phone && !closed)) &&
                g.topics.map((topic) => (
                  <button data-ui-control="UiAnalytics"
                    key={topic.key}
                    type="button"
                    aria-pressed={selected === topic.key}
                    data-topic={topic.key}
                    className={cn(item, phone ? "ui-counter-card" : "ui-counters")}
                    onClick={() => pick(g, topic)}
                  >
                    <span>{topic.name[lang]}</span>
                    {!phone && <RowTrend daily={topic.current.daily} color={color}/>}
                    <span>
                      {number(topic.current.mentions)}
                      {phone && " " + t("mentions").toLocaleLowerCase()}
                    </span>
                    <span>
                      {number(topic.current.interactions)}
                      {phone && " " + t("interactions").toLocaleLowerCase()}
                    </span>
                    <span>
                      {phone && t("change") + " "}
                      <Delta a={topic.current.mentions} b={topic.previous?.mentions} />
                    </span>
                  </button>
                ))}
            </section>
          );
        })}
      </UiScrollArea>
    </div>
  );
}
export function UiReportDetail({
  group,
  topic,
  selection,
  period,
  phone,
  actions,
  children,
}: {
  group: TopicGroup;
  topic?: TopicRow;
  index: number;
  selection: Selection;
  period: string;
  phone: boolean;
  actions?: ReactNode;
  children?: ReactNode;
}) {
  const { t, help, lang, groupName, pct } = useLabels();
  const data = topic ?? group,
    nets = networkRows(data.current, t("others")).map((n) => ({
      ...n,
      extra: pct(fraction(n.value, data.current.mentions)),
    }));
  return (
    <div className={layout} data-detail="">
      {!phone && <UiCardHeader title={topic ? topic.name[lang] : groupName(group)} action={actions}/>}
      {topic && <p className="tw:text-ui-lg tw:leading-normal tw:m-0">{topic.description[lang]}</p>}
      <Metrics data={data} period={period} />
      <UiSeriesCard data={data} selection={selection} network={!!topic} phone={phone} />
      {topic && (
        <Card title={t("networks")} help={help("networks")}>
          <div className={layout}>
            <UiChart label={t("networks")} plot={{ kind: "stacked", rows: nets }} networks={nets} />
          </div>
        </Card>
      )}
      {phone && !topic && <h2 className={heading}>{t("subtopics")}</h2>}
      {children}
      {phone && actions && (
        <div
          className={cn(
            "tw:sticky tw:-bottom-3 tw:z-20 tw:flex tw:gap-3 tw:items-center tw:justify-center tw:pt-5 tw:pb-[max(1.25rem,env(safe-area-inset-bottom))]",
            "tw:bg-linear-to-t tw:from-secondary tw:via-secondary/80 tw:to-transparent tw:backdrop-blur-md",
          )}
        >
          {actions}
        </div>
      )}
    </div>
  );
}
export function UiEvidenceRow({m,timezone,compact=false}:{
  m:Pick<TopicDashboard["mentions"][number],"author"|"platform"|"published"|"text"|"interactions"|"views"|"url">;
  timezone:string;compact?:boolean;
}){
  const { t, number, locale } = useLabels();
  const fmt = new Intl.DateTimeFormat(locale, {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: timezone,
  });
  const content = (
    <>
      <span className={cn(row, muted, "tw:flex-wrap")}>
        <SignalSourceIcon platform={m.platform} />
        {m.author?.trim() && <><strong>{m.author.trim()}</strong> · </>}{fmt.format(new Date(m.published))}
        {(m.interactions > 0 || !!m.views) && (
          <span className="tw:ml-auto">
            {m.interactions > 0
              ? number(m.interactions) + " " + t("interactions").toLowerCase()
              : t("views", { n: m.views! })}
          </span>
        )}
        {m.url && <ArrowUpRight aria-label={t("source")} />}
      </span>
    </>
  );
  return <>
    {m.url ? (
      <a
        className="tw:grid tw:gap-2 tw:min-w-0 tw:text-foreground tw:no-underline"
        target="_blank"
        rel="noreferrer noopener"
        href={m.url}
      >
        {content}
      </a>
    ) : (
      content
    )}
    <span className={cn("tw:break-words tw:[overflow-wrap:anywhere]",compact&&"tw:line-clamp-4")}>
      {signalDisplayTextV1(m.text)
        .split(/(https?:\/\/[^\s<>"']+)/giu)
        .map((part, i) => {
          if (i % 2 === 0) return part;
          try {
            const url = new URL(part);
            if (url.username || url.password) return part;
            return (
              <a
                key={i}
                target="_blank"
                rel="noreferrer noopener"
                className="tw:text-foreground tw:underline"
                href={url.href}
              >
                {url.hostname}
              </a>
            );
          } catch {
            return part;
          }
        })}
    </span>
  </>;
}

export function UiEvidence({
  data,
  href,
  sort,
  change,
  offset, total, changePage,
  correct,
  canMove,
  busy = false,
  timezone,
}: {
  data: Pick<TopicDashboard, "mentions" | "editable" | "more">;
  href: string;
  sort: string;
  change: (next: string) => void;
  offset:number; total:number; changePage:(offset:number)=>void;
  correct?: (operation: "move" | "remove", mention: TopicDashboard["mentions"][number]) => void;
  canMove?: boolean;
  busy?: boolean;
  timezone: string;
}) {
  const { t, help } = useLabels();
  return (
    <Card
      title={t("mentions")}
      help={help("quotes")}
      action={
        <Segments
          label={t("mentions")}
          value={sort === "recent" ? t("recent") : t("popular")}
          items={[t("recent"), t("popular")]}
          change={(s) => change(s === t("recent") ? "recent" : "engagement")}
        />
      }
    >
      <div className="tw:relative">
        {busy && <div className="tw:absolute tw:inset-0 tw:overflow-hidden">
          {Array.from({length:Math.max(1,data.mentions.length)},(_,i)=><UiSkeleton key={i} lines={4}/>)}
        </div>}
        <div aria-hidden={busy} inert={busy} className={cn(layout,busy&&"tw:invisible")}>
          {!data.mentions.length && <span className={muted}>{t("noQuotes")}</span>}
          {data.mentions.map((m, i) => {
            const classes =
              "tw:grid tw:gap-2 tw:min-w-0 tw:text-foreground tw:no-underline tw:py-2 tw:border-x-0 tw:border-b-0 tw:border-t tw:border-solid tw:border-border";
            return (
              <div key={m.editKey ?? i} className={classes}>
                <UiEvidenceRow m={m} timezone={timezone}/>
                {data.editable && correct && m.editKey && (
                  <div className="tw:justify-self-end" data-excerpt-menu="">
                    <Actions menu items={[
                      ...(canMove?[{label:t("moveMention"),run:()=>correct("move",m)}]:[]),
                      {label:t("removeMention"),danger:true,run:()=>correct("remove",m)},
                    ]}/>
                  </div>
                )}
              </div>
            );
          })}
          {(offset>0 || data.more) && <UiPageRange count={data.mentions.length} total={total} offset={offset}
            previous={offset?()=>changePage(Math.max(0,offset-10)):undefined} next={data.more?()=>changePage(offset+10):undefined} busy={busy}/>}
          <UiLinkButton href={href} iconAfter="arrow-right" variant="quiet">{t("allMentions",{n:total})}</UiLinkButton>
        </div>
      </div>
    </Card>
  );
}

export function UiBreadcrumbs({home,group,reset,up,current}:{
  home:string; group:string; reset:()=>void; up:()=>void; current?:string;
}){
  return <UiTrail parents={current?[{title:home,open:reset},{title:group,open:up}]:[{title:home,open:up}]} current={current??group}/>;
}

export function UiAnalysisLayout({
  title,
  subtitle,
  filters,
  phone,
  back,
  screen,
  crumbs,
  backward,
  compact,
  children,
}: {
  title: string;
  subtitle?: string;
  filters?: ReactNode;
  phone: boolean;
  back?: () => void;
  screen: string;
  crumbs?: ReactNode;
  backward: boolean;
  compact: boolean;
  children: ReactNode;
}) {
  const { t } = useLabels();
  return (
    <div
      data-analysis=""
      className={cn(
        "ui-scope tw:bg-secondary tw:font-sans tw:text-ui-sm tw:text-foreground tw:min-w-0 tw:text-left tw:pb-6",
        layout,
      )}
    >
      {phone && (
        <div
          className={cn(
            row,
            "ui-sticky tw:flex-wrap tw:sticky tw:-top-3 tw:-mt-3 tw:pt-4 tw:pb-1 tw:z-30 tw:justify-between tw:bg-secondary tw:w-full",
          )}
        >
          {crumbs}
          {back && !crumbs && (
            <button data-ui-control="UiAnalytics" type="button" onClick={back} className={cn(item, "tw:px-1")}>
              <CaretRight className="tw:rotate-180" />
              {t("back")}
            </button>
          )}
          {crumbs ? null : back ? (
            <strong className={cn("tw:truncate tw:font-bold", !compact && "tw:invisible")}>{title}</strong>
          ) : (
            <h1
              className={cn(
                "tw:truncate tw:transition-all tw:motion-reduce:transition-none",
                compact ? "ui-section-title" : "ui-title",
              )}
            >
              <UiPageTitle>{title}</UiPageTitle>
            </h1>
          )}
          <div className="tw:w-full tw:min-w-0">{filters}</div>
        </div>
      )}
      <UiStackScreen screen={screen} backward={backward} back={back}>
        <div className={layout}>
          {back && (
            <header className="tw:min-w-0">
              <h1 className="ui-title">{title}</h1>
            </header>
          )}
          {!back && (
            <header className={cn(layout, "tw:gap-1")}>
              {!phone && <h1 className="ui-title"><UiPageTitle>{title}</UiPageTitle></h1>}
              <span className="tw:text-muted-foreground tw:leading-normal">{subtitle}</span>
            </header>
          )}
          {!phone && <div className="tw:min-h-touch">{filters}</div>}
          {children}
        </div>
      </UiStackScreen>
    </div>
  );
}
export function UiExplorer({
  list,
  children,
  phone,
}: {
  list: ReactNode;
  children?: ReactNode;
  phone: boolean;
}) {
  const { t } = useLabels();
  return (
    <section
      data-explore=""
      className={cn(
        layout,
        "tw:wide:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] tw:items-start tw:scroll-mt-2",
      )}
    >
      {phone && <h2 className={heading}>{t("explore")}</h2>}
      {list}
      {children}
    </section>
  );
}
export function UiActionRow({ children }: { children: ReactNode }) {
  return <div className={row}>{children}</div>;
}

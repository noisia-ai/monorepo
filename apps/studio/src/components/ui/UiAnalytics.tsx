"use client";
import { signalPlatformNameV1 } from "../signal-v2/signal-display-text";

import { useState, type ReactNode } from "react";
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
import { UiMetric } from "./UiMetric";
import { UiChart, seriesColor, type Plot } from "./UiChart";
import { UiSkeleton } from "./UiEmpty";
import { UiLinkButton } from "./UiButton";
import { UiStackScreen, UiPeriodChange } from "./UiMotion";
import { civil, referencePeriod, type Period } from "./UiPeriod";
import type { Selection } from "./UiAudienceFilters";
import { SignalSourceIcon } from "./SignalSourceIcon";
import { Segments } from "./primitives/inputs";
import { Card, Hint, item, surface } from "./primitives/surfaces";
import { Button } from "./primitives/button";
import { cn } from "@/lib/utils";

type Pair = Pick<TopicRow, "current" | "previous">;
export const layout = "tw:grid tw:gap-4 tw:min-w-0 tw:content-start";
export const heading = "tw:text-ui-lg tw:m-0 tw:tracking-tight tw:font-semibold tw:leading-tight";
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
  return { t, locale, lang, number, pct, groupName } as const;
}
export function UiDashboardSkeleton({ detail = false }: { detail?: boolean }) {
  const t = useTranslations("TopicsV4");
  return (
    <div className={layout}>
      <div
        className={cn(
          "tw:grid tw:grid-cols-2 tw:gap-3",
          detail ? "tw:wide:grid-cols-4" : "tw:wide:grid-cols-5",
        )}
      >
        {Array.from({ length: detail ? 4 : 5 }, (_, i) => (
          <Card key={i}>
            <UiSkeleton label={i ? "" : t("loading")} lines={2} />
          </Card>
        ))}
      </div>
      <div className={cn("tw:grid tw:gap-4", !detail && "tw:wide:grid-cols-12")}>
        {(detail
          ? [""]
          : [
              "tw:wide:col-span-7",
              "tw:hidden tw:wide:block tw:wide:col-span-5",
              "tw:wide:col-span-8",
              "tw:hidden tw:wide:block tw:wide:col-span-4",
            ]
        ).map((c) => (
          <Card key={c} className={c}>
            <UiSkeleton label="" lines={7} />
          </Card>
        ))}
      </div>
    </div>
  );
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
        "tw:inline-flex tw:items-center tw:font-medium tw:text-ui-xs tw:whitespace-nowrap tw:tabular-nums",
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
function Metrics({ data, groups, period }: { data: Pair; groups?: TopicGroup[]; period: string }) {
  const { t, number, pct, lang } = useLabels(),
    { current: c, previous: b } = data;
  const topics = groups
    ?.flatMap((g) => g.topics)
    .filter((v) => v.current.mentions)
    .sort((a, b) => b.current.mentions - a.current.mentions);
  const top = topics?.[0],
    lead = c.networks[0];
  const count = (k: "mentions" | "interactions") => (
    <UiMetric
      label={t(k)}
      headline={number(c[k])}
      spark={groups ? spark(t(k), c.daily, k) : undefined}
      footer={<Delta a={c[k]} b={b?.[k]} period={period} />}
    />
  );
  const leadShare = fraction(lead?.value ?? 0, c.mentions);
  return (
    <div
      data-summary=""
      className={cn(
        "tw:gap-3 tw:min-w-0 tw:wide:grid",
        groups
          ? "tw:flex tw:overflow-x-auto tw:snap-x tw:pb-1 tw:wide:grid-cols-5"
          : "tw:grid tw:grid-cols-2 tw:wide:grid-cols-4",
      )}
    >
      {[
        count("mentions"),
        groups ? (
          count("interactions")
        ) : (
          <UiMetric
            label={t("share")}
            headline={pct(c.share)}
            footer={<Delta a={c.share} b={b?.share} points period={period} />}
          />
        ),
        groups ? (
          <UiMetric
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
                label={t("largest")}
                headline={top?.name[lang] ?? "—"}
                footer={top ? t("of", { n: pct(top.current.share) }) : "—"}
              />,
            ]
          : []),
        <UiMetric
          key="net"
          label={t("leading")}
          headline={
            lead ? (
              <>
                <SignalSourceIcon platform={lead.name} size={20} />
                {pct(leadShare)}
              </>
            ) : (
              "—"
            )
          }
          footer={
            <span className={row}>
              {lead && signalPlatformNameV1(lead.name)}
              {!groups && (
                <Delta
                  points
                  a={leadShare}
                  b={
                    b
                      ? fraction(b.networks.find((p) => p.name === lead?.name)?.value ?? 0, b.mentions)
                      : undefined
                  }
                  period={period}
                />
              )}
            </span>
          }
        />,
      ].map((m, i) => (
        <Card key={i} className={cn(groups && "tw:min-w-48 tw:wide:min-w-0 tw:snap-start tw:py-3")}>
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
  const { t, locale, groupName } = useLabels();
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
      className={groups ? "tw:wide:col-span-8" : undefined}
      title={t("trend")}
      action={
        (network || (groups && !phone)) && (
          <Segments
            label={t("trend")}
            items={[t("total"), by]}
            value={split ? by : t("total")}
            change={(v) => set(v === by)}
          />
        )
      }
    >
      <UiChart label={t("trend")} plot={plot} networks={network && split ? nets : undefined} />
      {(!split || !network) && (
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
      )}
    </Card>
  );
}

export function UiOverview({
  data,
  selection,
  period,
  phone,
  pick,
}: {
  data: TopicDashboard;
  selection: Selection;
  period: string;
  phone: boolean;
  pick: (g: TopicGroup, t?: TopicRow) => void;
}) {
  const { t, groupName, pct, number, lang } = useLabels();
  const groups = data.groups.filter((g) => !excluded(g) && g.current.mentions);
  const networks = data.current.networks.slice(0, 5);
  const points = groups.flatMap((g, i) =>
    g.topics
      .filter((v) => v.current.mentions)
      .map((v) => ({
        group: g,
        topic: v,
        name: v.name[lang],
        value: v.current.mentions,
        interactions: v.current.interactions,
        share: v.current.share,
        color: seriesColor(i),
      })),
  );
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
        <div className="tw:grid tw:gap-4 tw:min-w-0 tw:wide:grid-cols-12">
          <Card title={t("split")} className="tw:wide:col-span-7">
            <div className="tw:sr-only tw:focus-within:not-sr-only">
              {groups.map((g) => (
                <button key={g.key} type="button" className={item} onClick={() => pick(g)}>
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
          </Card>
          {!phone && (
            <Card title={t("matrix")} className="tw:wide:col-span-5">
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
          {!phone && (
            <Card title={t("bubble")} className="tw:wide:col-span-4">
              <UiChart
                label={t("bubble")}
                plot={{ kind: "bubbles", points, x: t("mentions"), y: t("interactions") }}
                onPick={(_, i) => {
                  const p = points[i];
                  if (p) pick(p.group, p.topic);
                }}
              />
            </Card>
          )}
        </div>
      </div>
    </UiPeriodChange>
  );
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
  const { t, groupName, pct, number, lang } = useLabels();
  const [collapsed, set] = useState<Record<string, boolean>>({});
  const [prior, last] = useState(selected);
  if (prior !== selected) {
    last(selected);
    const active = groups.find((g) => g.topics.some((t) => t.key === selected));
    if (active) set({ ...collapsed, [active.key]: false });
  }
  return (
    <div
      data-directory=""
      className={cn(
        layout,
        "tw:gap-3",
        !phone && "tw:sticky tw:top-0 tw:max-h-[85dvh] tw:overflow-y-auto tw:pr-1 tw:pb-1",
      )}
    >
      {!phone && (
        <div className="tw:sticky tw:top-0 tw:z-10 tw:py-2 tw:bg-secondary">
          <h2 className={heading}>{t("explore")}</h2>
        </div>
      )}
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
              <button
                type="button"
                aria-expanded={phone ? undefined : !closed}
                className={cn(item, "tw:w-full tw:py-3 tw:gap-3")}
                onClick={() => (phone ? pick(g) : set({ ...collapsed, [g.key]: !closed }))}
              >
                <span className="tw:rounded-full tw:shrink-0 tw:size-2.5" style={{ background: color }} />
                <span className="tw:flex-1 tw:min-w-0 tw:grid tw:gap-1">
                  <strong
                    className={cn("tw:font-semibold tw:leading-snug", quiet && "tw:text-muted-foreground")}
                  >
                    {groupName(g)}
                  </strong>
                  <span className={muted}>
                    {pct(g.current.share)} · {t("topicCount", { n: g.topics.length })}
                  </span>
                  {quiet && <span className={muted}>{t(g.key === "loop" ? "loopHelp" : "personHelp")}</span>}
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
                <button
                  key={topic.key}
                  type="button"
                  aria-pressed={selected === topic.key}
                  data-topic={topic.key}
                  className={cn(
                    item,
                    "tw:grid tw:w-full tw:wide:h-(--ui-layout-row) tw:grid-cols-[minmax(0,1fr)_auto_auto_auto] tw:px-3 tw:rounded-none tw:tabular-nums tw:text-ui-xs tw:gap-2 tw:aria-pressed:bg-accent tw:aria-pressed:font-semibold",
                    phone && "tw:py-4 tw:text-ui-sm",
                  )}
                  style={{
                    minHeight: "var(--ui-layout-row)",
                    boxShadow:
                      selected === topic.key ? "inset var(--ui-layout-indicator) 0 " + color : undefined,
                  }}
                  onClick={() => pick(g, topic)}
                >
                  <span className="tw:line-clamp-2 tw:leading-tight">{topic.name[lang]}</span>
                  <span className="tw:min-w-12 tw:text-right">{number(topic.current.mentions)}</span>
                  <span className="tw:min-w-12 tw:text-right tw:text-muted-foreground">
                    {pct(topic.current.share)}
                  </span>
                  <span className="tw:min-w-14 tw:text-right">
                    <Delta a={topic.current.mentions} b={topic.previous?.mentions} />
                  </span>
                </button>
              ))}
          </section>
        );
      })}
    </div>
  );
}
export function UiReportDetail({
  group,
  topic,
  index,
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
  const { t, lang, groupName, pct } = useLabels();
  const data = topic ?? group,
    nets = networkRows(data.current, t("others")).map((n) => ({
      ...n,
      extra: pct(fraction(n.value, data.current.mentions)),
    }));
  return (
    <div className={layout} data-detail="">
      <Card>
        <div className="tw:flex tw:gap-3 tw:justify-between tw:items-start tw:flex-wrap">
          <div className="tw:grid tw:gap-3 tw:flex-1 tw:min-w-0">
            {topic && (
              <span
                className={cn(
                  row,
                  "tw:rounded-full tw:bg-secondary tw:py-1 tw:px-3 tw:w-fit tw:text-ui-xs tw:font-medium",
                )}
              >
                <span className="tw:rounded-full tw:size-2" style={{ background: seriesColor(index) }} />
                {groupName(group)}
              </span>
            )}
            <h2 className={heading}>{topic ? topic.name[lang] : groupName(group)}</h2>
          </div>
          {!phone && actions}
        </div>
        {topic && (
          <p className="tw:leading-relaxed tw:mb-0 tw:mt-2 tw:text-muted-foreground">
            {topic.description[lang]}
          </p>
        )}
      </Card>
      <Metrics data={data} period={period} />
      <UiSeriesCard data={data} selection={selection} network={!!topic} phone={phone} />
      {topic && (
        <Card title={t("networks")}>
          <div className={layout}>
            <UiChart label={t("networks")} plot={{ kind: "stacked", rows: nets }} networks={nets} />
          </div>
        </Card>
      )}
      {children}
      {phone && actions && (
        <div
          className={cn(
            surface,
            "tw:sticky tw:-bottom-3 tw:z-20 tw:flex tw:gap-3 tw:items-center tw:justify-center tw:py-3 tw:pb-[max(1.25rem,env(safe-area-inset-bottom))] tw:shadow-float",
          )}
        >
          {actions}
        </div>
      )}
    </div>
  );
}
export function UiEvidence({
  data,
  href,
  sort,
  change,
  more,
  correct,
  canMove,
  timezone,
}: {
  data: Pick<TopicDashboard, "mentions" | "editable" | "more">;
  href: string;
  sort: string;
  change: (next: string) => void;
  more: () => void;
  correct?: (operation: "move" | "remove", mention: TopicDashboard["mentions"][number]) => void;
  canMove?: boolean;
  timezone: string;
}) {
  const { t, number, locale } = useLabels();
  const fmt = new Intl.DateTimeFormat(locale, {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: timezone,
  });
  return (
    <Card title={t("mentions")}>
      <div className={layout}>
        <Segments
          label={t("mentions")}
          value={sort === "recent" ? t("recent") : t("popular")}
          items={[t("recent"), t("popular")]}
          change={(s) => change(s === t("recent") ? "recent" : "engagement")}
        />
        {!data.mentions.length && <span className={muted}>{t("noQuotes")}</span>}
        {data.mentions.map((m, i) => {
          const content = (
            <>
              <span className={cn(row, muted, "tw:flex-wrap")}>
                <SignalSourceIcon platform={m.platform} />
                <strong>{m.author || m.platform}</strong> · {fmt.format(new Date(m.published))}
                <span className="tw:ml-auto">
                  {number(m.interactions)} {t("interactions").toLowerCase()}
                </span>
                {m.url && <ArrowUpRight aria-label={t("source")} />}
              </span>
              <span className="tw:line-clamp-3 tw:leading-relaxed tw:break-words">{m.text}</span>
            </>
          );
          const classes =
            "tw:grid tw:gap-2 tw:min-w-0 tw:text-foreground tw:no-underline tw:py-2 tw:border-x-0 tw:border-b-0 tw:border-t tw:border-solid tw:border-border";
          return (
            <div key={m.editKey ?? i} className={classes}>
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
              {data.editable && correct && m.editKey && (
                <div className={cn(row, "tw:flex-wrap")}>
                  {canMove && (
                    <Button variant="quiet" onClick={() => correct("move", m)}>
                      {t("moveMention")}
                    </Button>
                  )}
                  <Button variant="quiet" onClick={() => correct("remove", m)}>
                    {t("removeMention")}
                  </Button>
                </div>
              )}
            </div>
          );
        })}
        <div className={cn(row, "tw:flex-wrap")}>
          {data.more && <Button onClick={more}>{t("moreQuotes")}</Button>}
          <UiLinkButton href={href}>{t("allMentions")}</UiLinkButton>
        </div>
      </div>
    </Card>
  );
}

export function UiAnalysisLayout({
  title,
  subtitle,
  filters,
  phone,
  back,
  screen,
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
            "tw:sticky tw:-top-3 tw:-mt-3 tw:pt-4 tw:pb-1 tw:z-30 tw:justify-between tw:bg-secondary tw:w-full",
          )}
        >
          {back && (
            <button type="button" onClick={back} className={cn(item, "tw:px-1")}>
              <CaretRight className="tw:rotate-180" />
              {t("back")}
            </button>
          )}
          {back ? (
            <strong className={cn("tw:truncate tw:font-semibold", !compact && "tw:invisible")}>
              {title}
            </strong>
          ) : (
            <h1
              className={cn(
                "tw:m-0 tw:font-semibold tw:tracking-tight tw:truncate tw:transition-all tw:motion-reduce:transition-none",
                compact ? "tw:text-ui-md" : "tw:text-2xl",
              )}
            >
              {title}
            </h1>
          )}
          {filters}
        </div>
      )}
      <UiStackScreen screen={screen} backward={backward} back={back}>
        <div className={layout}>
          {!back && (
            <header className={cn(layout, "tw:gap-1")}>
              {!phone && (
                <h1 className="tw:m-0 tw:text-2xl tw:font-semibold tw:tracking-tight tw:leading-tight">
                  {title}
                </h1>
              )}
              <span className="tw:text-muted-foreground tw:leading-normal">{subtitle}</span>
            </header>
          )}
          {!phone && filters}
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
        "tw:wide:grid-cols-[minmax(20rem,var(--ui-layout-rail))_minmax(0,1fr)] tw:items-start tw:scroll-mt-2",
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

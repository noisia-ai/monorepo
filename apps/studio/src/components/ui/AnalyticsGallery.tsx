"use client";
import { useEffect, useState } from "react";
import type { TopicDashboard, TopicRow, Volume } from "@noisia/db/signal-topics-dashboard";
import {
  UiDashboardSkeleton,
  UiDirectory,
  UiEvidence,
  UiExplorer,
  UiOverview,
  UiReadState,
  UiReportDetail,
  useLabels,
} from "./UiAnalytics";
import { UiAudienceFilters, type Selection } from "./UiAudienceFilters";
import { Segments } from "./primitives/inputs";

export function AnalyticsGallery() {
  const { t, lang } = useLabels();
  const [phone, setPhone] = useState(false);
  useEffect(() => {
    const wide = window.matchMedia("(min-width: 980px)");
    const sync = () => setPhone(!wide.matches);
    sync();
    wide.addEventListener("change", sync);
    return () => wide.removeEventListener("change", sync);
  }, []);
  const [s, set] = useState<Selection>({
    period: { from: "2026-12-10", to: "2026-12-13" },
    custom: { from: "2026-12-06", to: "2026-12-09" },
    comparison: "previous",
    networks: [],
    countries: [],
    author: "",
    language: "",
    passing: false,
  });
  const states = [t("total"), t("loading"), t("empty"), t("failed"), t("noCompare")];
  const [state, change] = useState(states[0]!);
  const [correction, indicate] = useState("");
  const [order, sort] = useState("engagement");
  const daily = [5, 8, 3, 9].map((mentions, i) => ({
    day: "2026-12-" + (10 + i),
    mentions,
    interactions: mentions * 2,
  }));
  const current: Volume = {
    mentions: 25,
    interactions: 50,
    share: 1,
    networks: [{ name: "Web", value: 25, daily }],
    daily,
  };
  const previous =
    state === states[4] || s.comparison === "none"
      ? null
      : { ...current, daily: daily.map((d, i) => ({ ...d, day: "2026-12-0" + (6 + i) })) };
  const topic: TopicRow = {
    key: "example",
    name: { en: "Availability", es: "Disponibilidad" },
    description: { en: "Hours of service", es: "Horarios de atención" },
    current,
    previous,
  };
  const group = {
    key: "example",
    name: { en: "Service", es: "Atención" },
    topics: [topic],
    current,
    previous,
  };
  const data: TopicDashboard = {
    groups: [group],
    current,
    previous,
    mentions: [
      {
        text: topic.description[lang],
        author: null,
        platform: "Web",
        published: "2026-12-12T12:00:00Z",
        interactions: 4,
        url: null,
        editKey: "example",
      },
    ],
    more: false,
    editable: true,
    first: null,
    last: null,
    options: { networks: ["Web"], countries: ["MX"], languages: ["es"] },
  };
  const [detail, show] = useState(false);
  return (
    <div className="tw:grid tw:min-w-0 tw:gap-4 tw:bg-secondary tw:p-3">
      <h2 className="ui-section-title">{t("title")}</h2>
      <div className="tw:overflow-x-auto">
        <Segments label={t("title")} items={states} value={state} change={change} />
      </div>
      <UiAudienceFilters
        value={s}
        change={set}
        phone={phone}
        options={data.options}
        timezone="UTC"
        earliest="2026-01-01"
        today="2026-12-13"
      />
      {state === states[1] ? (
        <UiDashboardSkeleton />
      ) : state === states[2] ? (
        <UiReadState />
      ) : state === states[3] ? (
        <UiReadState error retry={() => change(states[0]!)} />
      ) : (
        <>
          <UiOverview
            data={data}
            phone={phone}
            selection={s}
            period={t("previous")}
            pick={() => show(true)}
          />
          <UiExplorer
            phone={phone}
            list={
              <UiDirectory
                groups={data.groups}
                phone={phone}
                pick={() => show(!detail)}
                selected={detail ? topic.key : undefined}
              />
            }
          >
            {detail && (
              <UiReportDetail
                topic={topic}
                group={group}
                index={0}
                selection={s}
                phone={phone}
                period={t("previous")}
              >
                <UiEvidence
                  data={data}
                  sort={order}
                  href="/ui"
                  change={sort}
                  canMove
                  correct={(action) => indicate(t(action === "move" ? "moveMention" : "removeMention"))}
                  total={data.mentions.length} offset={0} changePage={() => {}}
                  timezone="UTC"
                />
                <span role="status">{correction}</span>
              </UiReportDetail>
            )}
          </UiExplorer>
        </>
      )}
    </div>
  );
}

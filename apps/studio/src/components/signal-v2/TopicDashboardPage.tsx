"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { TopicDashboard, TopicExcerpt, TopicGroup, TopicRow } from "@noisia/db/signal-topics-dashboard";
import {
  UiActionRow,
  UiAnalysisLayout,
  UiDashboardSkeleton,
  UiDirectory,
  UiEvidence,
  UiExplorer,
  UiOverview,
  UiReadState,
  UiReportDetail,
  useLabels,
} from "../ui/UiAnalytics";
import { UiAudienceFilters, type Selection } from "../ui/UiAudienceFilters";
import { UiLinkButton } from "../ui/UiButton";
import { formatPeriod, referencePeriod } from "../ui/UiPeriod";
import { Actions, Overlay } from "../ui/primitives/surfaces";
import { Picker } from "../ui/primitives/inputs";
import { Button } from "../ui/primitives/button";
import { useMfpMutation } from "../brands/useMfpResource";
import { dashboardParams, readSelection, requestedPeriod, selectionParams } from "./topic-filters";

function useRead(url: string | null, revision: number) {
  const [state, set] = useState<{ url: string; revision: number; value: TopicDashboard | null }>();
  const [retry, bump] = useState(0);
  useEffect(() => {
    if (!url) return;
    const c = new AbortController();
    void fetch(url, { signal: c.signal, cache: "no-store" })
      .then(async (response) => {
        const value = response.ok ? ((await response.json()) as TopicDashboard) : null;
        if (!c.signal.aborted) set({ url, revision, value });
      })
      .catch(() => {
        if (!c.signal.aborted) set({ url, revision, value: null });
      });
    return () => c.abort();
  }, [url, revision, retry]);
  return {
    data: state && state.url === url && state.revision === revision ? state.value : undefined,
    retry: () => {
      set(undefined);
      bump((n) => n + 1);
    },
  };
}
const main = () => document.getElementById("signal-v2-content");
const depth = (query: string) => {
  const p = new URLSearchParams(query);
  return p.has("topico") ? 2 : p.has("grupo") ? 1 : 0;
};
function useLocation() {
  const [query, set] = useState<string | null>(null),
    [phone, resize] = useState(false),
    [backward, direction] = useState(false),
    [compact, shrink] = useState(false);
  const restore = useRef<number | null>(null);
  const last = useRef(query);
  last.current = query;
  useEffect(() => {
    const media = window.matchMedia("(min-width: 980px)"),
      root = main();
    const sync = () => resize(!media.matches),
      scroll = () => shrink((root?.scrollTop ?? 0) > 72);
    const pop = () => {
      const next = window.location.search;
      restore.current = window.history.state?.analyticsY ?? 0;
      direction(depth(next) < depth(last.current ?? ""));
      set(next);
    };
    set(window.location.search);
    sync();
    scroll();
    media.addEventListener("change", sync);
    window.addEventListener("popstate", pop);
    root?.addEventListener("scroll", scroll);
    return () => {
      media.removeEventListener("change", sync);
      window.removeEventListener("popstate", pop);
      root?.removeEventListener("scroll", scroll);
    };
  }, []);
  useLayoutEffect(() => {
    if (restore.current !== null) {
      main()?.scrollTo({ top: restore.current, behavior: "instant" });
      restore.current = null;
    }
  }, [query]);
  const write = (p: URLSearchParams, replace = false) => {
    const next = "?" + p;
    if (next === query) return;
    const up = depth(next) < depth(query ?? "");
    direction(up);
    if (phone) restore.current = 0;
    if (!replace)
      window.history.replaceState(
        { ...window.history.state, analyticsY: main()?.scrollTop ?? 0 },
        "",
        window.location.href,
      );
    const state = {
      analyticsFrom: !replace && depth(next) > depth(query ?? "") ? window.location.search : null,
    };
    if (replace) window.history.replaceState(state, "", next);
    else window.history.pushState(state, "", next);
    set(next);
  };
  const back = () => {
    if (typeof window.history.state?.analyticsFrom === "string") {
      window.history.back();
      return;
    }
    const p = new URLSearchParams(query ?? "");
    p.delete(p.has("topico") ? "topico" : "grupo");
    write(p, true);
  };
  return { query, phone, compact, backward, write, back };
}

export function TopicDashboardPage({
  workspaceId,
  timezone,
  mentionsPath,
}: {
  workspaceId: string;
  timezone: string;
  mentionsPath: string;
}) {
  const { locale, lang, t, groupName } = useLabels();
  const { query, phone, compact, backward, write, back } = useLocation();
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: timezone }).format(new Date());
  const p = new URLSearchParams(query ?? "");
  const automatic = !requestedPeriod(p);
  const params = dashboardParams(readSelection(p, today));
  if (automatic) params.set("auto", "1");
  const endpoint = "/api/data-os/signal/" + encodeURIComponent(workspaceId) + "/listening/map";
  const [revision, reload] = useState(0);
  // The entry selection belongs to the overview request. Picking another row
  // afterwards must not reload the entire overview.
  const entry = useRef<string | undefined>(undefined);
  if (query !== null && entry.current === undefined) {
    const hint = p.get("topico") ?? (!phone ? (p.get("grupo") ?? "first") : "");
    entry.current = /^(?:first|[tg][a-f0-9]{32}|loop|person|ungrouped)$/u.test(hint)
      ? hint
      : phone
        ? ""
        : "first";
  }
  if (entry.current) params.set("preview", entry.current);
  const overview = useRead(query === null ? null : endpoint + "?" + params, revision),
    data = overview.data;
  const last = data?.last && data.last < today ? data.last : undefined;
  const s = readSelection(p, last ?? today);
  const groups = data?.groups ?? [];
  const group = groups.find((g) => g.key === p.get("grupo"));
  const chosen =
    groups.flatMap((g) => g.topics).find((t) => t.key === p.get("topico")) ??
    (!phone ? (group ?? groups[0])?.topics[0] : undefined);
  const owner = chosen ? groups.find((g) => g.topics.includes(chosen)) : group;
  const screen = !phone ? "wide" : (chosen?.key ?? owner?.key ?? "overview");
  const period =
    s.comparison === "none"
      ? t("noCompare")
      : s.comparison === "previous"
        ? t("previous")
        : formatPeriod(referencePeriod(s.period, s.comparison, s.custom)!, locale);
  const select = (value: Selection) => {
    write(selectionParams(value));
    main()?.scrollTo({ top: 0 });
  };
  const pick = (g: TopicGroup, v?: TopicRow, replace = false) => {
    const q = selectionParams(s);
    if (automatic) {
      q.delete("desde");
      q.delete("hasta");
    }
    q.set("grupo", g.key);
    const topic = v ?? (phone ? undefined : g.topics[0]);
    if (topic) q.set("topico", topic.key);
    write(q, replace);
    if (!phone)
      requestAnimationFrame(() => {
        const el = document.querySelector<HTMLElement>("[data-explore]");
        el?.scrollIntoView({ block: "start" });
        const target = el?.querySelector<HTMLElement>('[data-group="' + g.key + '"]');
        if (target && target.parentElement)
          target.parentElement.scrollTop = target.offsetTop - target.parentElement.offsetTop - 48;
      });
  };
  const title = phone && owner ? (chosen?.name[lang] ?? groupName(owner)) : t("title");
  const filters = (
    <UiAudienceFilters
      value={s}
      change={select}
      phone={phone}
      last={last}
      earliest={data?.first ?? s.period.from}
      today={today}
      timezone={timezone}
      options={data?.options ?? { countries: [], networks: [], languages: [] }}
    />
  );
  return (
    <UiAnalysisLayout
      title={title}
      subtitle={t("sub")}
      phone={phone}
      screen={screen}
      backward={backward}
      compact={compact}
      back={phone && owner ? back : undefined}
      filters={query === null || (phone && owner) ? null : filters}
    >
      {data === undefined ? (
        <UiDashboardSkeleton />
      ) : data === null ? (
        <UiReadState error retry={overview.retry} />
      ) : !data.current.mentions ? (
        <UiReadState />
      ) : phone && owner && !chosen ? (
        <UiReportDetail group={owner} period={period} phone selection={s} index={groups.indexOf(owner)}>
          <UiDirectory phone groupOnly groups={[owner]} pick={pick} />
        </UiReportDetail>
      ) : (
        <>
          {(!phone || !chosen) && (
            <UiOverview data={data} phone={phone} selection={s} period={period} pick={pick} />
          )}
          <UiExplorer
            phone={phone && !chosen}
            list={
              phone && chosen ? null : (
                <UiDirectory groups={groups} phone={phone} pick={pick} selected={chosen?.key} />
              )
            }
          >
            {chosen && owner && (
              <Focus
                key={chosen.key + params + revision}
                initial={data.preview}
                topic={chosen}
                group={owner}
                groups={groups}
                endpoint={endpoint}
                selection={s}
                phone={phone}
                period={period}
                timezone={timezone}
                mentionsPath={mentionsPath}
                editable={data.editable}
                onEdit={(target) => {
                  const dest = groups.find((g) => g.topics.some((t) => t.key === target));
                  if (dest)
                    pick(
                      dest,
                      dest.topics.find((t) => t.key === target),
                      true,
                    );
                  else write(selectionParams(s), true);
                  reload((n) => n + 1);
                }}
              />
            )}
          </UiExplorer>
        </>
      )}
    </UiAnalysisLayout>
  );
}

function Focus({
  initial,
  topic,
  group,
  groups,
  endpoint,
  selection,
  phone,
  period,
  timezone,
  mentionsPath,
  editable,
  onEdit,
}: {
  initial?: TopicDashboard["preview"];
  topic: TopicRow;
  group: TopicGroup;
  groups: TopicGroup[];
  endpoint: string;
  selection: Selection;
  phone: boolean;
  period: string;
  timezone: string;
  mentionsPath: string;
  editable: boolean;
  onEdit: (target?: string) => void;
}) {
  const { t, lang } = useLabels();
  const [sort, setSort] = useState("recent"),
    [offset, page] = useState(0),
    [action, choose] = useState("");
  const [priorPages, keepPages] = useState<TopicDashboard["mentions"]>([]);
  const evidenceY = useRef<number | null>(null);
  const params = dashboardParams(selection);
  params.set("sort", sort);
  const href = mentionsPath + "?view=all_conversations&mapTopic=" + topic.key + "&" + params;
  const bundled = !offset && sort === "recent" && initial?.topic.key === topic.key ? initial : undefined;
  const { data: fetched, retry } = useRead(
    bundled ? null : endpoint + "?" + params + "&detail=" + topic.key + "&offset=" + offset,
    0,
  );
  const data = bundled ? { ...bundled, editable } : fetched;
  useLayoutEffect(() => {
    if (data && evidenceY.current !== null) {
      main()?.scrollTo({ top: evidenceY.current, behavior: "instant" });
      evidenceY.current = null;
    }
  }, [data]);
  const edit = useMfpMutation(endpoint + "/edits");
  const [pendingAction, remember] = useState("");
  const alternatives = useMemo(
    () => groups.flatMap((g) => g.topics).filter((v) => v.key !== topic.key),
    [groups, topic],
  );
  const [target, setTarget] = useState("");
  const labels = alternatives.map((v, i) => i + 1 + ". " + v.name[lang]);
  const destination = alternatives[labels.indexOf(target)]?.key;
  const restore = group.key === "person" || group.key === "loop";
  const [excerpt, setExcerpt] = useState<TopicExcerpt>();
  const needsTarget = action === "merge" || action === "move";
  const start = (operation: string, mention?: TopicExcerpt) => {
    setTarget("");
    setExcerpt(mention);
    choose(operation);
  };
  const changes = () => {
    switch (action) {
      case "move":
        return {
          operation: "move_label",
          root_id: excerpt?.editKey,
          from_topic_key: topic.key,
          to_topic_key: destination,
        };
      case "remove":
        return { operation: "remove_label", root_id: excerpt?.editKey, topic_key: topic.key };
      case "merge":
        return { operation: "merge_topics", source_topic_key: topic.key, target_topic_key: destination };
      case "scope":
        return { operation: "set_topic_scope", topic_key: topic.key, outside: !restore };
    }
  };
  const submit = () => {
    if ((action === "move" || action === "remove") && !excerpt?.editKey) return;
    remember(action);
    return edit.send(edit.pending ? undefined : changes(), "POST", (_, sent) => {
      const correcting = sent.operation === "move_label" || sent.operation === "remove_label";
      onEdit(correcting ? topic.key : (sent.target_topic_key as string | undefined));
    });
  };
  const actions = (
    <UiActionRow>
      <UiLinkButton variant="primary" href={href}>
        {t("open")}
      </UiLinkButton>
      {editable &&
        data?.editable &&
        (edit.pending ? (
          <Button onClick={() => choose(pendingAction)}>{t("retry")}</Button>
        ) : (
          <Actions
            items={[
              ...(alternatives.length ? [{ label: t("merge"), run: () => start("merge") }] : []),
              { label: t(restore ? "restore" : "outside"), danger: !restore, run: () => start("scope") },
            ]}
          />
        ))}
    </UiActionRow>
  );
  if (data === undefined) return <UiDashboardSkeleton detail />;
  const detail = bundled?.topic ?? fetched?.groups[0]?.topics[0];
  if (!data || detail?.key !== topic.key) return <UiReadState error retry={retry} />;
  return (
    <UiReportDetail
      topic={detail}
      group={group}
      index={groups.indexOf(group)}
      period={period}
      phone={phone}
      selection={selection}
      actions={actions}
    >
      <UiEvidence
        data={{ ...data, mentions: [...priorPages, ...data.mentions] }}
        sort={sort}
        correct={editable && data.editable && !edit.pending ? start : undefined}
        canMove={alternatives.length > 0}
        href={href}
        timezone={timezone}
        change={(v) => {
          evidenceY.current = main()?.scrollTop ?? 0;
          keepPages([]);
          page(0);
          setSort(v);
        }}
        more={() => {
          evidenceY.current = main()?.scrollTop ?? 0;
          keepPages([...priorPages, ...data.mentions]);
          page(offset + 10);
        }}
      />
      {editable && data?.editable && (
        <Overlay
          kind={phone ? "drawer" : "dialog"}
          open={!!action}
          title={t(
            action === "move"
              ? "moveMention"
              : action === "remove"
                ? "removeMention"
                : action === "merge"
                  ? "merge"
                  : restore
                    ? "restore"
                    : "outside",
          )}
          onOpenChange={(open) => {
            if (!open && !edit.busy) choose("");
          }}
          footer={
            <Button
              variant={action === "remove" || (action === "scope" && !restore) ? "danger" : "primary"}
              disabled={edit.busy || (needsTarget && !destination)}
              onClick={() => void submit()}
            >
              {t(edit.pending ? "retry" : "save")}
            </Button>
          }
        >
          {excerpt && <p>{excerpt.text}</p>}
          {needsTarget && edit.pending ? (
            target
          ) : needsTarget ? (
            <Picker label={t("target")} items={labels} value={target} change={setTarget} search />
          ) : (
            topic.name[lang]
          )}
          {edit.error && <span role="alert">{t("editError")}</span>}
        </Overlay>
      )}
    </UiReportDetail>
  );
}

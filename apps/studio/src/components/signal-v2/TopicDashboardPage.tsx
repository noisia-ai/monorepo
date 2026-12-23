"use client";

import { Database } from "@phosphor-icons/react";
import { UiEmpty } from "../ui/UiEmpty";
import {BrandQuestions, type AskBrand} from "./BrandQuestions";
import { ConversationExport } from "./ConversationExport";
import { useSearchParams } from "next/navigation";

import { useOfferCommands } from "../ui/UiCommandEntries";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import type { TopicDashboard, TopicExcerpt, TopicGroup, TopicRow } from "@noisia/db/signal-topics-dashboard";
import {
  UiActionRow,
  UiBreadcrumbs,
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
import { SignalDataScopeFilter } from "./SignalDataScopeFilter";
import { UiAudienceFilters, type Selection } from "../ui/UiAudienceFilters";
import { UiLinkButton } from "../ui/UiButton";
import { formatPeriod, referencePeriod } from "../ui/UiPeriod";
import { Actions, Overlay } from "../ui/primitives/surfaces";
import { Picker } from "../ui/primitives/inputs";
import { Button } from "../ui/primitives/button";
import { useMfpMutation } from "../brands/useMfpResource";
import { dashboardParams, readSelection, requestedPeriod, selectionParams } from "./topic-filters";

import { useOwnsPage } from "../ui/useRouteRequest";
import { useRetainedRead } from "../ui/useRetainedRead";
import { UiRefresh } from "../ui/primitives/surfaces";
const main = () => document.getElementById("signal-v2-content");
const depth = (query: string) => {
  const p = new URLSearchParams(query);
  return p.has("topico") ? 2 : p.has("grupo") ? 1 : 0;
};
function useLocation() {
  const ownsPage = useOwnsPage();
  const [query, set] = useState<string | null>(null),
    [phone, resize] = useState(false),
    [backward, direction] = useState(false),
    [compact, shrink] = useState(false);
  const restore = useRef<number | null>(null);
  const last = useRef(query);
  last.current = query;
  const routeQuery = useSearchParams()?.toString();
  // Next keeps the page mounted on palette navigation and emits no popstate.
  useLayoutEffect(() => {
    const next = window.location.search;
    if (last.current === next) return;
    direction(depth(next) < depth(last.current ?? ""));
    set(next);
  }, [routeQuery]);
  useLayoutEffect(() => {
    const media = window.matchMedia("(min-width: 980px)"),
      root = main();
    const sync = () => resize(!media.matches),
      scroll = () => shrink((root?.scrollTop ?? 0) > 72);
    const pop = () => {
    if (!ownsPage()) return;
      const next = window.location.search;
      restore.current = window.history.state?.analyticsY ?? 0;
      direction(depth(next) < depth(last.current ?? ""));
      set(next);
    };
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
  }, [ownsPage]);
  useLayoutEffect(() => {
    if (restore.current !== null) {
      main()?.scrollTo({ top: restore.current, behavior: "instant" });
      restore.current = null;
    }
  }, [query]);
  const write = (p: URLSearchParams, replace = false) => {
    if (!ownsPage()) return;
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
    if (!ownsPage()) return;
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
  brandName,
  workspaceId,
  timezone,
  mentionsPath,
  emptyAction,
  calendar,
  assistant,
}: {
  assistant?:{ask:AskBrand;slug:string};
  brandName: string;
  calendar?: import("@/lib/navigation/listening-period").ListeningBounds|null;
  workspaceId: string;
  timezone: string;
  mentionsPath: string;
  emptyAction?: React.ReactNode;
}) {
  const { locale, lang, t, groupName } = useLabels();
  const { query, phone, compact, backward, write, back } = useLocation();
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: timezone }).format(new Date());
  const p = new URLSearchParams(query ?? "");
  const automatic = !calendar?.date_to && !requestedPeriod(p);
  const params = dashboardParams(readSelection(p, calendar?.date_to ?? today));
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
  if (entry.current) {
    params.set("preview", entry.current);
    params.set("sort", "engagement");
  }
  const overview = useRetainedRead<TopicDashboard & {can_export?: boolean}>(
      query === null ? null : endpoint + "?" + params,
      endpoint,
      revision,
    ),
    data = overview.data;
  const last = calendar?.date_to ?? (data?.last && data.last < today ? data.last : undefined);
  // Preserve the entire authorized snapshot while a filter is in flight. Do not
  // issue a detail request for a topic chosen from the previous result set.
  const displayed=useRef(query);
  useLayoutEffect(()=>{if(!overview.pending)displayed.current=query},[overview.pending,query]);
  const shown=overview.pending?new URLSearchParams(displayed.current??""):p;
  const s = readSelection(shown, last ?? today);
  const groups = data?.groups ?? [];
  useOfferCommands(groups.flatMap(g=>g.topics.map(topic=>{
    const address=selectionParams(s);
    address.set("grupo",g.key);
    address.set("topico",topic.key);
    return {section:"knowledge-topics" as const,label:topic.name[lang],mentions:topic.current.mentions,suffix:"?"+address};
  })));
  const group = groups.find((g) => g.key === shown.get("grupo"));
  const chosen =
    groups.flatMap((g) => g.topics).find((t) => t.key === shown.get("topico")) ??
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
    // Correcting evidence in place must not scroll back to the topic heading.
    if (!phone && !(replace && topic?.key === chosen?.key))
      requestAnimationFrame(() => {
        const el = document.querySelector<HTMLElement>("[data-explore]");
        el?.scrollIntoView({ block: "start" });
        const target = el?.querySelector<HTMLElement>('[data-group="' + g.key + '"]');
        if (target && target.parentElement)
          target.parentElement.scrollTop = target.offsetTop - target.parentElement.offsetTop - 48;
      });
  };
  const title = phone && owner ? (chosen?.name[lang] ?? groupName(owner)) : t("title");
  const downloadFilters=selectionParams(s);
  for(const k of ["inicioRef","finRef","comparar"])downloadFilters.delete(k);
  for(const k of ["topico","grupo"])if(shown.has(k))downloadFilters.set(k,shown.get(k)!);
  const filters = (
    <UiAudienceFilters inFrame
      data={data&&<SignalDataScopeFilter adaptive brandName={brandName} coverageFrom={s.period.from}
        coverageThrough={s.period.to} mentionCount={data.current.mentions}/>}
      value={readSelection(p,last??today)}
      change={select}
      phone={phone}
      last={last}
      earliest={calendar?.date_from ?? data?.first ?? s.period.from}
      today={last ?? today}
      timezone={timezone}
      options={data?.options ?? { countries: [], networks: [], languages: [] }}
    />
  );
  return (
    <><UiAnalysisLayout
      title={title}
      subtitle={t("sub")}
      crumbs={
        phone && owner ? (
          <UiBreadcrumbs
            home={t("home")}
            group={groupName(owner)}
            current={chosen?.name[lang]}
            reset={() => {
              const root = new URLSearchParams(query ?? "");
              root.delete("grupo");
              root.delete("topico");
              write(root);
            }}
            up={back}
          />
        ) : undefined
      }
      phone={phone}
      screen={screen}
      backward={backward}
      compact={compact}
      back={phone && owner ? back : undefined}
      filters={query === null || (phone && owner) ? null : filters}
    >
      {data?.can_export && <UiActionRow><ConversationExport workspace={workspaceId} phone={phone} source="topics"
        selection={downloadFilters.toString()} disabled={overview.pending||!data.current.mentions}/></UiActionRow>}
      <UiRefresh busy={overview.pending && !!data}>
        {data === undefined ? (
          <UiDashboardSkeleton />
        ) : data === null ? (
          <UiReadState error retry={overview.retry} />
        ) : !data.current.mentions ? (
          <UiEmpty icon={<Database aria-hidden size={22}/>} action={emptyAction}>{t("empty")}</UiEmpty>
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
                  key={endpoint}
                  initial={data.preview}
                  revision={revision}
                  topic={chosen}
                  group={owner}
                  groups={groups}
                  endpoint={endpoint}
                  selection={s}
                  phone={phone}
                  period={period}
                  timezone={timezone}
                  mentionsPath={mentionsPath}
                  editable={data.editable && !overview.pending}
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
      </UiRefresh>
    </UiAnalysisLayout>
    {assistant && data && !overview.pending ? <BrandQuestions team ask={assistant.ask} filters={{
      slug:assistant.slug,screen:"topics",start:s.period.from,end:s.period.to,country:s.countries[0]??"",
      countries:s.countries,passing:s.passing,segment:"conversation",focus:"default",
      topic:shown.has("topico")?chosen?.key:undefined,audience:{networks:s.networks,language:s.language,author:s.author}
    }}/> : null}</>
  );
}

function Focus({
  initial,
  revision,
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
  revision: number;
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
  const [sort, setSort] = useState("engagement"),
    [offset, page] = useState(0),
    [action, choose] = useState("");
  const evidenceY = useRef<number | null>(null);
  const params = dashboardParams(selection);
  const identity = topic.key + params;
  const [prior, rememberIdentity] = useState(identity);
  if (prior !== identity) {
    rememberIdentity(identity);
    page(0);
    setSort("engagement");
    choose("");
  }
  params.set("sort", sort);
  const href = mentionsPath + "?view=all_conversations&mapTopic=" + topic.key + "&" + params;
  const bundled = useMemo(
    () =>
      !offset && sort === "engagement" && initial?.topic.key === topic.key
        ? { ...initial, editable }
        : undefined,
    [offset, sort, initial, topic.key, editable],
  );
  const { data, retry, pending } = useRetainedRead<TopicDashboard | NonNullable<typeof bundled>>(
    endpoint + "?" + params + "&detail=" + topic.key + "&offset=" + offset,
    endpoint,
    revision,
    bundled,
  );
  useLayoutEffect(() => {
    if (!pending && data && evidenceY.current !== null) {
      main()?.scrollTo({ top: evidenceY.current, behavior: "instant" });
      evidenceY.current = null;
    }
  }, [data, pending]);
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
      // A correction can shift every subsequent offset.
      choose("");
      remember("");
      setExcerpt(undefined);
      setTarget("");
      page(0);
      evidenceY.current = null;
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
        !pending &&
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
  const detail = data && ("topic" in data ? data.topic : data.groups[0]?.topics[0]);
  const replacing = pending && detail?.key !== topic.key;
  if (!data || !detail || (!pending && detail.key !== topic.key)) return <UiReadState error retry={retry} />;
  return (
    <UiRefresh busy={replacing}>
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
          busy={pending && !replacing}
          data={data}
          total={detail.current.mentions}
          offset={offset}
          sort={sort}
          correct={editable && data.editable && !pending && !edit.pending ? start : undefined}
          canMove={alternatives.length > 0}
          href={href}
          timezone={timezone}
          change={(v) => {
            evidenceY.current = main()?.scrollTop ?? 0;
            page(0);
            setSort(v);
          }}
          changePage={next => {
            evidenceY.current = main()?.scrollTop ?? 0;
            page(next);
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
    </UiRefresh>
  );
}

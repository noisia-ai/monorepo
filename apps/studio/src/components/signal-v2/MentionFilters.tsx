"use client";
import { useState, useEffect, useRef } from "react";
import { useLocale, useTranslations } from "next-intl";
import { UiButton, UiChipRow, UiStack, UiFilterBar, UiNotice, UiHelp } from "../ui";
import { AdaptiveFilter, ChoiceFilter } from "../ui/UiFilterBar";
import { TextControl, Toggle, Radios, Picker } from "../ui/primitives/inputs";
import { UiPeriodEditor, referencePeriod, listeningLabel, formatPeriod, type Comparison, type Period } from "../ui/UiPeriod";
import { SignalMentionAttributeFilters } from "./SignalMentionAttributeFilters";
import { SIGNAL_FOCUS_CHOICES_V1 } from "./signal-mention-attribute-choice";
import { signalPlatformNameV1 } from "./signal-display-text";
import type { SignalNativeMentionsMetadata as Meta, SignalMentionsViewData } from "./SignalV2Mentions";
type Filters = Meta["filters"];
type Change = (query: Partial<Filters>, sort?: "publishedAsc" | "publishedDesc") => void;
type Props = {
  phone?: boolean;
  native: Meta;
  disabled: boolean;
  workspaceId: string;
  change: Change;
  timezone: string;
  query: string;
  onDenied: () => void;
};

function More({ native, change, close }: { native: Meta; change: Change; close: () => void }) {
  const words = useTranslations("TopicsV4"),
    t = useTranslations("SignalV2"),
    lang = useLocale().startsWith("es") ? "es" : "en";
  const [author, setAuthor] = useState(native.filters.author ?? "");
  const [topic, setTopic] = useState(native.filters.topic ?? "");
  const [focus, setFocus] = useState(native.filters.focus_choice ?? "default");
  const sorts = [t("mentions.sort.publishedDesc"), t("mentions.sort.publishedAsc")];
  const [sort, setSort] = useState(sorts[native.sort_direction === "asc" ? 1 : 0]!);
  const topics = native.available_topics ?? [];
  const names = topics.map((item, i) => String(i + 1) + ". " + item.name[lang]);
  const labels = SIGNAL_FOCUS_CHOICES_V1.map((v) => t(`attributeFilters.focus.${v}`));
  return (
    <UiStack>
      <TextControl label={words("author")} value={author} change={setAuthor} />
      {topics.length > 0 && (
        <>
          <strong>{t("mentionFilters.topic")}</strong>
          <Picker
            search
            label={t("mentionFilters.topic")}
            items={[words("all"), ...names]}
            value={names[topics.findIndex((v) => v.key === topic)] ?? words("all")}
            change={(v) => setTopic(topics[names.indexOf(v)]?.key ?? "")}
          />
        </>
      )}
      {native.mention_attributes && (
        <Radios
          label={t("attributeFilters.focusLabel")}
          items={labels}
          value={t(`attributeFilters.focus.${focus}`)}
          change={(v) => setFocus(SIGNAL_FOCUS_CHOICES_V1[labels.indexOf(v)] ?? "default")}
        />
      )}
      <Radios label={t("mentions.sort.label")} items={sorts} value={sort} change={setSort} />
      <UiChipRow>
        <UiButton
          onClick={() => {
            setAuthor("");
            setTopic("");
            setFocus("default");
            setSort(sorts[0]!);
          }}
        >
          {words("clear")}
        </UiButton>
        <UiButton
          variant="primary"
          disabled={author.length > 120}
          onClick={() => {
            close();
            change(
              { author: author.trim(), topic, focus_choice: focus },
              sort === sorts[0] ? "publishedDesc" : "publishedAsc",
            );
          }}
        >
          {words("apply")}
        </UiButton>
      </UiChipRow>
    </UiStack>
  );
}

function Networks({ native, change, close }: { native: Meta; change: Change; close: () => void }) {
  const words = useTranslations("TopicsV4");
  const [checked, set] = useState(native.filters.platforms);
  return (
    <UiStack>
      {[...new Set([...(native.available_platforms ?? []), ...native.filters.platforms])].map((v) => (
        <Toggle
          key={v}
          label={signalPlatformNameV1(v)}
          checked={checked.includes(v)}
          onChange={(yes) => set(yes ? [...checked, v] : checked.filter((n) => n !== v))}
        />
      ))}
      <UiChipRow>
        <UiButton onClick={() => set([])}>{words("clear")}</UiButton>
        <UiButton
          variant="primary"
          disabled={checked.length > 20}
          onClick={() => {
            close();
            change({ platforms: checked });
          }}
        >
          {words("apply")}
        </UiButton>
      </UiChipRow>
    </UiStack>
  );
}

export function MentionFilters({ phone, native, disabled, workspaceId, change, timezone, query, onDenied }: Props) {
  const locale = useLocale(),
    t = useTranslations("SignalV2"),
    words = useTranslations("TopicsV4"),
    c = useTranslations("Controls");
  const f = native.filters;
  const from = f.date_from || native.available_dates.date_from,
    to = f.date_to || native.available_dates.date_to;
  const [compare, set] = useState<{ mode: Comparison; custom: Period }>();
  const period = from && to ? { from, to } : null;
  const ref = period && compare ? referencePeriod(period, compare.mode, compare.custom) : null;
  const denied = useRef(onDenied);
  denied.current = onDenied;
  const [result, keep] = useState<{ url: string; count: number | null }>();
  const params = new URLSearchParams(query);
  if (ref) {
    params.set("start", ref.from);
    params.set("end", ref.to);
    params.set("limit", "1");
  }
  const url = ref ? `/api/data-os/signal/${encodeURIComponent(workspaceId)}/mentions?${params}` : "";
  useEffect(() => {
    if (!url) {
      keep(undefined);
      return;
    }
    const controller = new AbortController();
    void fetch(url, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        if (controller.signal.aborted) return;
        if ([401, 403, 404, 409].includes(response.status)) {
          denied.current();
          return;
        }
        if (!response.ok) throw new Error();
        const value = (await response.json()) as SignalMentionsViewData;
        if (controller.signal.aborted) return;
        if (value.native?.workspace_id !== workspaceId || !value.native.is_current) {
          denied.current();
          return;
        }
        keep({ url, count: value.total_count });
      })
      .catch(() => {
        if (!controller.signal.aborted) keep({ url, count: null });
      });
    return () => controller.abort();
  }, [url, workspaceId]);
  const active =
    f.author ||
    f.topic ||
    (f.focus_choice && f.focus_choice !== "default") ||
    native.sort_direction === "asc";
  const languages = [
    ...new Set([...(native.available_languages ?? []), ...(f.language ? [f.language] : [])]),
  ];
  const applied = [f.date_from || f.date_to, ref, f.platforms.length, f.country_choice, f.language,
    f.author, f.topic, f.focus_choice && f.focus_choice !== "default"].filter(Boolean).length;
  const fields = (
      <UiFilterBar compact>
        {period ? (
          <>
            <AdaptiveFilter
              wide label={c("period")}
              value={f.date_from || f.date_to ? listeningLabel(period, locale,c("monthShort")) : t("mentions.native.allDates")}
              disabled={disabled}
            >
              {(close, phone) => (
                <UiPeriodEditor
                  phone={phone}
                  value={period}
                  earliest={native.available_dates.date_from ?? period.from}
                  today={native.available_dates.date_to ?? period.to}
                  timezone={timezone}
                  onCancel={close}
                  onApply={(p) => {
                    close();
                    change({ date_from: p.from, date_to: p.to });
                  }}
                />
              )}
            </AdaptiveFilter>
            <AdaptiveFilter
              label={c("compare")}
              value={ref ? formatPeriod(ref, locale) : undefined}
              disabled={disabled}
            >
              {(close, phone) => (
                <UiPeriodEditor
                  phone={phone}
                  value={ref ?? period}
                  compare={compare?.mode ?? "none"}
                  earliest={native.available_dates.date_from ?? period.from}
                  today={native.available_dates.date_to ?? period.to}
                  timezone={timezone}
                  onCancel={close}
                  onApply={(custom, mode) => {
                    close();
                    set({ mode: mode ?? "none", custom });
                  }}
                />
              )}
            </AdaptiveFilter>
          </>
        ) : (
          t("mentions.native.allDates")
        )}
        {Boolean(native.available_platforms?.length || f.platforms.length) && (
          <AdaptiveFilter
            label={words("network")}
            value={f.platforms.length ? f.platforms.map(signalPlatformNameV1).join(", ") : undefined}
            disabled={disabled}
          >
            {(close) => <Networks native={native} change={change} close={close} />}
          </AdaptiveFilter>
        )}
        {native.mention_attributes && (
          <SignalMentionAttributeFilters
            countryOnly
            adaptive
            workspaceId={workspaceId}
            disabled={disabled}
            country={f.country_choice ?? ""}
            focus={f.focus_choice ?? "default"}
            onChange={(v) => change({ country_choice: v.country })}
          />
        )}
        {languages.length > 0 && (
          <ChoiceFilter
            label={words("language")}
            value={f.language ?? ""}
            disabled={disabled}
            options={[
              { value: "", name: words("all") },
              ...languages.map((value) => ({ value, name: value.toUpperCase() })),
            ]}
            change={(language) => change({ language })}
          />
        )}
        <AdaptiveFilter
          label={words("more")}
          value={active ? words("more") + " •" : undefined}
          disabled={disabled}
        >
          {(close) => <More native={native} change={change} close={close} />}
        </AdaptiveFilter>
      </UiFilterBar>
  );
  return (
    <UiStack gap={2}>
      {phone ? <UiFilterBar>
        <AdaptiveFilter label={words("filters")} value={words("filters")+" · "+applied} disabled={disabled}>
          {() => fields}
        </AdaptiveFilter>
      </UiFilterBar> : fields}
      <UiChipRow>
        {(f.date_from || f.date_to) && (
          <UiButton disabled={disabled || (f.date_from===native.available_dates.date_from && f.date_to===native.available_dates.date_to)} onClick={() => change({ date_from: native.available_dates.date_from, date_to: native.available_dates.date_to })}>
            {c("allPeriod")}
          </UiButton>
        )}
        {f.author && (
          <UiButton disabled={disabled} onClick={() => change({ author: "" })}>
            {words("author")} · {f.author} ×
          </UiButton>
        )}
        {f.topic && (
          <UiButton disabled={disabled} onClick={() => change({ topic: "" })}>
            {
              native.available_topics?.find((v) => v.key === f.topic)?.name[
                locale.startsWith("es") ? "es" : "en"
              ]
            }{" "}
            ×
          </UiButton>
        )}
        {native.mention_attributes && (
          <>
            <UiButton
              variant="quiet"
              disabled={disabled}
              onClick={() => change({ focus_choice: f.focus_choice === "all" ? "default" : "all" })}
            >
              {t(`attributeFilters.focus.${f.focus_choice ?? "default"}`)}
            </UiButton>
            <UiHelp content={{ title: t("attributeFilters.focusLabel"), body: t("mentionFilters.note") }} />
          </>
        )}
        {t("workspaceTopics.workspaceTimezone", { timezone })}
      </UiChipRow>
      {ref && (
        <UiNotice>
          {formatPeriod(ref, locale)} ·{" "}
          {result?.url !== url
            ? t("actions.loading")
            : result.count === null
              ? t("mentions.errors.load")
              : t("mentions.summary", { count: result.count })}
        </UiNotice>
      )}
    </UiStack>
  );
}

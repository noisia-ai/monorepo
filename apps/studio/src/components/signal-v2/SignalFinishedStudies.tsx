"use client";

import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";

import { UiEmpty, UiList, UiNotice, UiQuote, UiSection, UiSheet, UiSkeleton, UiStack } from "@/components/ui";
import { signalDisplayTextV1, signalPlatformNameV1, signalPublishedDayV1 } from "./signal-display-text";

type Wording = { name: string; definition: string };
type Motive = { motive_key: string; wording: { original?: Wording; en: Wording; es: Wording }; layer: string; permission: string; mentions: number;
  mentions_with_trigger_signal: number; mentions_with_barrier_signal: number;
  verbatims: Array<{ quote: string; url: string; platform: string | null; published_at: string | null }> };
type ReaderMotive = Omit<Motive, "mentions" | "mentions_with_trigger_signal" | "mentions_with_barrier_signal"> & { lean: "trigger" | "barrier" | null };
type Study = { id: string; name: string; status: string; completed_at: string | null; output?: { motives: (Motive | ReaderMotive)[] } | null };

/** The studies a reader of the deliverables can open: the finished ones, in the order they came (newest first). */
export function signalFinishedStudiesV1<T extends { status: string }>(studies: readonly T[]): T[] {
  return studies.filter(study => study.status === "completed");
}
/** Which way a motive leans, from the two signals the study counted for it. A tie, or no signal, leans neither way. */
export function signalStudyMotiveLeanV1(motive: { mentions_with_trigger_signal: number; mentions_with_barrier_signal: number }): "trigger" | "barrier" | null {
  return motive.mentions_with_trigger_signal > motive.mentions_with_barrier_signal ? "trigger"
    : motive.mentions_with_barrier_signal > motive.mentions_with_trigger_signal ? "barrier" : null;
}

/**
 * Deliverables: the finished studies of the brand, each opened in place. It shows what a study found — its motives, in
 * the order of their weight, with their definition and the quotes that hold them — and none of the counts of the cut it
 * was read from: those are the team's.
 */
export function SignalFinishedStudies({ workspaceId }: { workspaceId: string }) {
  const t = useTranslations("SignalV2.finishedStudies"), labels = useTranslations("Studies");
  const locale = useLocale(), language = locale.toLowerCase().startsWith("es") ? "es" : "en";
  const endpoint = `/api/data-os/signal/${encodeURIComponent(workspaceId)}/studies`;
  const [studies, setStudies] = useState<Study[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [detail, setDetail] = useState<{ id: string; study: Study | null; failed: boolean } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    void fetch(endpoint, { cache: "no-store", signal: controller.signal }).then(async response => {
      // Without the listening feature there are no studies to list, and that is not a failure.
      if (!response.ok) { setFailed(response.status !== 404); setStudies([]); return; }
      setStudies(signalFinishedStudiesV1((await response.json() as { studies: Study[] }).studies));
    }).catch(() => { if (!controller.signal.aborted) { setFailed(true); setStudies([]); } });
    return () => controller.abort();
  }, [endpoint]);
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    void fetch(`${endpoint}/${encodeURIComponent(open)}`, { cache: "no-store", signal: controller.signal }).then(async response => {
      const study = response.ok ? (await response.json() as { studies: Study[] }).studies[0] ?? null : null;
      setDetail({ id: open, study, failed: !study?.output });
    }).catch(() => { if (!controller.signal.aborted) setDetail({ id: open, study: null, failed: true }); });
    return () => controller.abort();
  }, [endpoint, open]);

  const shown = detail && detail.id === open ? detail : null;
  const content = !shown ? <UiSkeleton label={t("loadingStudy")} />
    : shown.failed || !shown.study?.output ? <UiNotice tone="error">{t("unavailable")}</UiNotice>
    : <UiStack>
      <UiNotice>{t("directional")}</UiNotice>
      <UiList label={shown.study.name} items={[...shown.study.output.motives]
        .sort((a, b) => "mentions" in a && "mentions" in b ? b.mentions - a.mentions : 0)
        .map(motive => {
          const lean = "lean" in motive ? motive.lean : signalStudyMotiveLeanV1(motive);
          return { id: motive.motive_key, title: motive.wording[language].name,
            detail: <UiStack>
              <UiSection title={[labels(`layer.${motive.layer}`), labels(`permission.${motive.permission}`),
                lean ? t(`lean.${lean}`) : null].filter(Boolean).join(" · ")}
                description={motive.wording[language].definition} />
              {motive.verbatims.map(item => <UiQuote key={item.url + item.quote} href={item.url} source={labels("source")}
                platform={item.platform ? signalPlatformNameV1(item.platform) : null}
                date={item.published_at ? signalPublishedDayV1(item.published_at, locale) : null}>
                {signalDisplayTextV1(item.quote)}
              </UiQuote>)}
            </UiStack> };
        })} />
    </UiStack>;

  return <div className="ui-scope">
    <UiSheet label={t("title")}>
      <UiSection title={t("title")} description={studies?.length ? t("help") : undefined}>
        {studies === null ? <UiSkeleton label={t("loading")} />
          : failed ? <UiNotice tone="error">{t("unavailable")}</UiNotice>
          : !studies.length ? <UiEmpty>{t("empty")}</UiEmpty>
          : <UiList label={t("title")} items={studies.map(study => ({
            id: study.id, title: study.name,
            description: study.completed_at ? new Date(study.completed_at).toLocaleDateString(locale, { dateStyle: "medium" }) : undefined,
            expanded: open === study.id, onToggle: () => setOpen(current => current === study.id ? null : study.id),
            detail: open === study.id ? content : null
          }))} />}
      </UiSection>
    </UiSheet>
  </div>;
}

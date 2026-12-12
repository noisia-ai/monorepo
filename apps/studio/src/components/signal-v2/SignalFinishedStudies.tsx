"use client";

import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";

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

  if (studies === null) return <section className="signal-v2-card signal-v2-listening" aria-busy="true"><p role="status">{t("loading")}</p></section>;
  if (failed) return <section className="signal-v2-card signal-v2-listening"><p className="signal-v2-error" role="alert">{t("unavailable")}</p></section>;
  const shown = detail && detail.id === open ? detail : null;
  return <section className="signal-v2-card signal-v2-listening" aria-label={t("title")}>
    <header className="signal-v2-listening__head"><div><h3>{t("title")}</h3><p>{t(studies.length ? "help" : "empty")}</p></div></header>
    {studies.map(study => <article key={study.id}>
      <button type="button" className="signal-v2-listening__topic" aria-expanded={open === study.id}
        onClick={() => setOpen(current => current === study.id ? null : study.id)}>
        {study.name}{study.completed_at ? ` · ${new Date(study.completed_at).toLocaleDateString(locale, { dateStyle: "medium" })}` : ""}</button>
      {open === study.id ? !shown ? <p className="signal-v2-listening__note" role="status">{t("loadingStudy")}</p>
        : shown.failed || !shown.study?.output ? <p className="signal-v2-error" role="alert">{t("unavailable")}</p>
        : <div className="signal-v2-listening__edit">
          <p className="signal-v2-listening__note">{t("directional")}</p>
          {[...shown.study.output.motives].sort((a, b) => "mentions" in a && "mentions" in b ? b.mentions - a.mentions : 0).map(motive => {
            const lean = "lean" in motive ? motive.lean : signalStudyMotiveLeanV1(motive);
            return <details key={motive.motive_key}>
              <summary>{motive.wording[language].name}</summary>
              <p className="signal-v2-listening__note">{[labels(`layer.${motive.layer}`), labels(`permission.${motive.permission}`), lean ? t(`lean.${lean}`) : null]
                .filter(Boolean).join(" · ")}</p>
              <p>{motive.wording[language].definition}</p>
              {motive.verbatims.map(item => <blockquote key={item.url + item.quote}>{signalDisplayTextV1(item.quote)} <a href={item.url} target="_blank" rel="noreferrer noopener">
                {[item.platform ? signalPlatformNameV1(item.platform) : null, item.published_at ? signalPublishedDayV1(item.published_at, locale) : null].filter(Boolean).join(" · ") || labels("source")}</a></blockquote>)}
            </details>;
          })}
        </div> : null}
    </article>)}
  </section>;
}

"use client";
import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import type { sourcePanel } from "@noisia/db/source-plans";
import { UiSheet, UiSection, UiProperties, UiProperty, UiDisclosure, UiStack } from "../ui/UiSheet";
import { UiLabeledInput } from "../ui/UiField";
import { UiNotice, UiMessage } from "../ui/UiFeedback";
import { Button } from "../ui/primitives/button";

type View = NonNullable<Awaited<ReturnType<typeof sourcePanel>>>["view"];
const names = {
  x: "X",
  instagram: "Instagram",
  tiktok: "TikTok",
  facebook: "Facebook",
  news: "Google News",
  maps: "Google Maps",
  youtube: "YouTube",
};
export function SourceDiscovery({ workspace, timezone }: { workspace: string; timezone: string }) {
  const t = useTranslations("SourceDiscovery"),
    locale = useLocale();
  const [view, set] = useState<View | null>(null),
    [busy, lock] = useState(false),
    [error, notice] = useState(""),
    [refresh, tick] = useState(0);
  const [text, edit] = useState(""),
    [messages, append] = useState<{ person: string; agent: string }[]>([]);
  const url = "/api/data-os/signal/" + workspace + "/acquisition-plan/sources";
  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function read() {
      try {
        const res = await fetch(url, { cache: "no-store", signal: controller.signal });
        const current: View | null = res.ok ? await res.json() : null;
        if (controller.signal.aborted) return;
        set(current);
        if (current) timer = setTimeout(read, 20000);
      } catch {
        if (!controller.signal.aborted) notice(t("error"));
      }
    }
    void read();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [url, refresh, t]);
  if (!view) return null;
  if (view.issue)
    return (
      <UiSheet>
        <UiSection title={t("title")}>
          {view.replaced ? <UiMessage>{t("replaced")}</UiMessage> : null}
          <UiMessage>{t(view.issue)}</UiMessage>
          {view.channels.map(c => (
            <UiProperty key={c.network} label={names[c.network]}>
              {t("total", { n: view.daily.filter(d => d.network === c.network).reduce((sum,d) => sum + d.count, 0) })}
            </UiProperty>
          ))}
        </UiSection>
      </UiSheet>
    );
  const languages = new Intl.DisplayNames([locale], { type: "language" });
  const date = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: timezone });
  const timestamp = new Intl.DateTimeFormat(locale, {dateStyle:"medium",timeStyle:"short",timeZone:timezone});
  const reason = (value: string) => {
    const [key, n] = value.split(" ");
    if (key === "revert") return t("restored", { n: n ?? "" });
    if (key === "cooccurrence") return t("matched", { n: n ?? "" });
    if (value === "brief" || value === "low_yield" || value === "sample") return t(value);
    return value;
  };
  async function send(action: Record<string, unknown>) {
    lock(true);
    notice("");
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...action, revision: view!.revision }),
      });
      if (!res.ok) throw Error();
      const result = await res.json();
      if (action.action === "chat") {
        append((previous) => [
          ...previous,
          { person: text, agent: result.paused ? t("paused") : result.prose || t("error") },
        ]);
        edit("");
      }
    } catch {
      notice(t("error"));
    } finally {
      lock(false);
      tick((n) => n + 1);
    }
  }
  return (
    <UiSheet>
      <UiSection
        title={t("title")}
        description={t("period", {
          from: date.format(new Date(view.windows.at(-1)!.from)),
          until: date.format(new Date(view.windows[0]!.until)),
        })}
      >
        {view.draftPreserved ? <UiMessage>{t("draftPreserved")}</UiMessage> : null}
        {view.slotNotice ? <UiMessage>{t("slotNotice")}</UiMessage> : null}
        {view.replaced ? <UiMessage>{t("replaced")}</UiMessage> : null}
        {view.review.map(({ id, network, retryable }) => (
          <UiStack key={id}>
            <UiMessage>{t("review", { network: names[network] })}</UiMessage>
            {retryable ? (
              <Button disabled={busy} onClick={() => void send({ action: "retry", id })}>
                {t("retry")}
              </Button>
            ) : null}
            <Button disabled={busy} onClick={() => void send({ action: "close", id })}>
              {t("close")}
            </Button>
          </UiStack>
        ))}
        {view.continueGrant !== null ? (
          <Button
            variant="primary"
            disabled={busy}
            onClick={() => void send({ action: "continue", grant: view.continueGrant })}
          >
            {t("continue")}
          </Button>
        ) : null}
        {error ? <UiNotice tone="error">{error}</UiNotice> : null}
      </UiSection>
      {view.channels.map((c) => {
        const current = c.versions.at(-1)!;
        const captures = view.captures?.filter((d) => d.network === c.network) ?? [];
        const counts = view.daily.filter((d) => d.network === c.network);
        const runs = view.runs.filter((r) => r.network === c.network);
        const active = runs.filter((r) => !["accepted", "empty"].includes(r.status));
        return (
          <UiSection
            key={c.network}
            title={names[c.network]}
            description={t("total", { n: counts.reduce((a, b) => a + b.count, 0) })}
          >
            <UiStack>
              <UiMessage>
                {t("progress." + (c.progress ?? "collecting")) +
                  (c.incomplete ? ` ${date.format(new Date(c.incomplete.from))} – ${date.format(new Date(c.incomplete.until))}` : "")}
              </UiMessage>
              {c.network === "maps" && view.mapsScope ? <UiMessage>{t("mapsScope")}</UiMessage> : null}
              <UiProperties>
                <UiProperty label={t("query")}>{current.terms.join(" · ")}</UiProperty>
                {c.comments ? <UiProperty label={t("comments")}>{t("limit", c.comments)}</UiProperty> : null}
                {c.pending.length ? <UiProperty label={t("testing")}>{c.pending.join(" · ")}</UiProperty> : null}
                {active.map((r, i) => (
                  <UiProperty
                    key={i}
                    label={["partial", "failed"].includes(r.status) ? t("incomplete") : t("status." + r.status)}
                  >
                    {r.term} · {date.format(new Date(r.from))} – {date.format(new Date(r.until))}
                  </UiProperty>
                ))}
              </UiProperties>
              {view.gaps?.filter(g=>g.network===c.network).map((g,i)=>(
                <UiMessage key={i}>{t("incomplete")+" · "+g.term+" · "+date.format(new Date(g.from))+" – "+date.format(new Date(g.until))}</UiMessage>
              ))}
              {captures.length ? (
                <UiDisclosure title={t("captures")}>
                  <UiProperties>
                    {captures.map((capture, i) => (
                      <UiProperty key={i} label={capture.term+" · "+date.format(new Date(capture.from))+" – "+date.format(new Date(capture.until))}>
                        {t("captureCounts", {
                          requested: capture.requested, received: capture.received,
                          fresh: capture.fresh ?? "—", duplicates: capture.duplicates ?? "—",
                          language: capture.language ? languages.of(capture.language) ?? capture.language : "—",
                          matches: capture.language ? capture.matches ?? "—" : "—",
                        })}
                      </UiProperty>
                    ))}
                  </UiProperties>
                </UiDisclosure>
              ) : null}
              {counts.length ? (
                <UiDisclosure title={t("daily")}>
                  <UiProperties>
                    {counts.map((d) => (
                      <UiProperty key={d.day} label={d.day}>
                        {d.count.toLocaleString(locale)}
                      </UiProperty>
                    ))}
                  </UiProperties>
                </UiDisclosure>
              ) : null}
              <UiDisclosure title={t("changes", { n: c.versions.length })}>
                <UiStack>
                  {c.versions.map((v, i) => (
                    <UiSection
                      key={i}
                      title={t("version", { n: i + 1 })}
                      description={[
                        v.changedAt && timestamp.format(new Date(v.changedAt)),
                        v.added?.length ? t("added", {terms:v.added.join(" · ")}) : null,
                        reason(v.reason),
                      ].filter(Boolean).join(" · ")}
                      actions={
                        i < c.versions.length - 1 ? (
                          <Button
                            variant="quiet"
                            disabled={busy}
                            onClick={() =>
                              void send({
                                action: "revert",
                                network: c.network,
                                version: c.versions.length,
                                target: i + 1,
                              })
                            }
                          >
                            {t("restore")}
                          </Button>
                        ) : null
                      }
                    >
                      <UiMessage literal>{v.terms.join(" · ")}</UiMessage>
                    </UiSection>
                  ))}
                </UiStack>
              </UiDisclosure>
            </UiStack>
          </UiSection>
        );
      })}
      <UiSection title={t("chat")}>
        <UiStack>
          {messages.map((m, i) => (
            <UiStack key={i}>
              <UiMessage author="person" literal>
                {m.person}
              </UiMessage>
              <UiMessage author="agent">{m.agent}</UiMessage>
            </UiStack>
          ))}
          <UiLabeledInput
            label={t("request")}
            hint={t("hint")}
            rows={3}
            maxLength={1600}
            disabled={busy}
            value={text}
            onChange={edit}
          />
          <Button
            variant="primary"
            disabled={busy || !text.trim()}
            onClick={() => void send({ action: "chat", message: text, key: crypto.randomUUID(), locale })}
          >
            {t("send")}
          </Button>
        </UiStack>
      </UiSection>
    </UiSheet>
  );
}

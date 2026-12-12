"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useFormatter, useTranslations } from "next-intl";
import { ArrowRight } from "@phosphor-icons/react";

/**
 * Where creating a brand starts: a new conversation, or one this person left open. A conversation is only opened when
 * the person asks for it, so visiting the page leaves nothing behind.
 */
export function OnboardingEntry({ open, path, classicHref, notice = null }: {
  open: ReadonlyArray<{ id: string; name: string | null; updated_at: string }>;
  /** The page's own address; a conversation is opened at `?c=<id>`. */
  path: string; classicHref: string;
  /** Said when the conversation the address named could not be opened. */
  notice?: "not_found" | null;
}) {
  const t = useTranslations("Onboarding"), format = useFormatter(), router = useRouter();
  const [busy, setBusy] = useState(false), [failed, setFailed] = useState(false);
  const start = async () => {
    setBusy(true); setFailed(false);
    const response = await fetch("/api/onboarding/conversations", { method: "POST" }).catch(() => null);
    const body = await response?.json().catch(() => null) as { data?: { conversation?: { id?: string } } } | null;
    const id = body?.data?.conversation?.id;
    if (response?.ok && id) router.push(`${path}?c=${id}`); else { setBusy(false); setFailed(true); }
  };
  return <div className="onboarding onboarding--entry">
    <section className="onboarding__chat" aria-label={t("chatLabel")}>
      {notice ? <p className="team-msg team-msg--warn" role="status">{t("entry.notFound")}</p> : null}
      <p className="onboarding__message onboarding__message--agent">{t("entry.greeting")}</p>
      <section className="onboarding__card onboarding__card--start">
        <h3>{t("entry.startTitle")}</h3><p>{t("entry.startBody")}</p>
        <footer><button className="admin-button admin-button--primary" type="button" disabled={busy} onClick={() => void start()}>
          {t(busy ? "entry.starting" : "entry.start")}<ArrowRight aria-hidden size={14} /></button></footer>
        {failed ? <p className="team-msg team-msg--error" role="alert">{t("errors.generic")}</p> : null}
      </section>
      {open.length ? <section className="onboarding__card onboarding__card--open" aria-label={t("entry.openTitle")}>
        <h3>{t("entry.openTitle")}</h3>
        <ul>{open.map(item => <li key={item.id}>
          <Link href={`${path}?c=${item.id}`} prefetch={false}>{item.name ?? t("entry.unnamed")}</Link>
          <small>{t("entry.updated", { when: format.dateTime(new Date(item.updated_at), { dateStyle: "medium", timeStyle: "short" }) })}</small>
        </li>)}</ul>
      </section> : null}
      <p className="onboarding__aside"><Link href={classicHref} prefetch={false}>{t("classic")}</Link></p>
    </section>
  </div>;
}

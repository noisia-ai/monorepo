"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useFormatter, useTranslations } from "next-intl";

import { UiButton, UiChipRow, UiLinkButton, UiMessage, UiNotice, UiProperties, UiProperty, UiSection, UiSheet, UiStack } from "@/components/ui";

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
  return <div className="ui-scope">
    <UiStack as="section" label={t("chatLabel")} narrow>
      {notice ? <UiNotice tone="warning">{t("entry.notFound")}</UiNotice> : null}
      <UiMessage author="agent">{t("entry.greeting")}</UiMessage>
      <UiSheet>
        <UiSection title={t("entry.startTitle")} description={t("entry.startBody")}>
          <UiButton variant="primary" block busy={busy} iconAfter="arrow-right" onClick={() => void start()}>{t(busy ? "entry.starting" : "entry.start")}</UiButton>
          {failed ? <UiNotice tone="error">{t("errors.generic")}</UiNotice> : null}
        </UiSection>
      </UiSheet>
      {open.length ? <UiSheet label={t("entry.openTitle")}>
        <UiSection title={t("entry.openTitle")}>
          <UiProperties>{open.map(item => <UiProperty key={item.id}
            label={t("entry.updated", { when: format.dateTime(new Date(item.updated_at), { dateStyle: "medium", timeStyle: "short" }) })}>
            <UiLinkButton variant="quiet" href={`${path}?c=${item.id}`}>{item.name ?? t("entry.unnamed")}</UiLinkButton>
          </UiProperty>)}</UiProperties>
        </UiSection>
      </UiSheet> : null}
      <UiChipRow><UiLinkButton variant="quiet" href={classicHref}>{t("classic")}</UiLinkButton></UiChipRow>
    </UiStack>
  </div>;
}

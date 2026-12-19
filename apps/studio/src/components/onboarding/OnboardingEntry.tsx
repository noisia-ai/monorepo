"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useFormatter, useTranslations } from "next-intl";

import { UiButton, UiChipRow, UiLinkButton, UiNotice, UiProperties, UiProperty, UiSection, UiSheet, UiStack } from "@/components/ui";

/**
 * Where creating a brand starts: a new conversation, or one this person left open. A conversation is only opened when
 * the person asks for it, so visiting the page leaves nothing behind.
 */
export function OnboardingEntry({ open, path, notice = null }: {
  open: ReadonlyArray<{ id: string; name: string | null; updated_at: string }>;
  /** The page's own address; a conversation is opened at `?c=<id>`. */
  path: string;
  /** Said when the conversation the address named could not be opened. */
  notice?: "not_found" | null;
}) {
  const t = useTranslations("Onboarding"), format = useFormatter(), router = useRouter();
  const [busy, setBusy] = useState(false), [failed, setFailed] = useState(false);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [discarding, setDiscarding] = useState<string | null>(null);
  const [discarded, setDiscarded] = useState<string[]>([]);
  const remaining = open.filter(item => !discarded.includes(item.id));
  const discard = async (id: string) => {
    setDiscarding(id); setFailed(false);
    const response = await fetch(`/api/onboarding/conversations/${encodeURIComponent(id)}/close`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ outcome: "discarded" })
    }).catch(() => null);
    const result = await response?.json().catch(() => null);
    if (response?.ok && result?.data?.id === id && result.data.status === "discarded") setDiscarded(previous => [...previous, id]);
    else setFailed(true);
    setConfirming(null);
    setDiscarding(null);
  };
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
      <UiSheet>
        <UiSection title={t("entry.startTitle")}>
          <UiButton variant="primary" block busy={busy} disabled={!!discarding} iconAfter="arrow-right" onClick={() => void start()}>{t(busy ? "entry.starting" : "entry.start")}</UiButton>
          {failed ? <UiNotice tone="error">{t("errors.generic")}</UiNotice> : null}
        </UiSection>
      </UiSheet>
      {remaining.length ? <UiSheet label={t("entry.openTitle")}>
        <UiSection title={t("entry.openTitle")}>
          <UiProperties>{remaining.map(item => <UiProperty key={item.id}
            action={confirming !== item.id && <UiButton variant="quiet" disabled={busy || !!discarding}
              onClick={() => setConfirming(item.id)}>{t("entry.discard")}</UiButton>}
            label={t("entry.updated", { when: format.dateTime(new Date(item.updated_at), { dateStyle: "medium", timeStyle: "short" }) })}>
            <UiLinkButton variant="quiet" href={`${path}?c=${item.id}`}>{item.name ?? t("entry.unnamed")}</UiLinkButton>
            {confirming === item.id && <UiStack>
              <UiNotice tone="warning">{t("entry.discardWarning")}</UiNotice>
              <UiChipRow>
                <UiButton variant="quiet" disabled={!!discarding} onClick={() => setConfirming(null)}>{t("entry.keep")}</UiButton>
                <UiButton variant="danger" busy={discarding === item.id} disabled={busy || !!discarding}
                  onClick={() => void discard(item.id)}>{t("entry.discardNow")}</UiButton>
              </UiChipRow>
            </UiStack>}
          </UiProperty>)}</UiProperties>
        </UiSection>
      </UiSheet> : null}
    </UiStack>
  </div>;
}

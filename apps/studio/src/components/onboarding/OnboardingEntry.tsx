"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useFormatter, useTranslations } from "next-intl";

import { Actions } from "@/components/ui/primitives/surfaces";
import { UiDisclosure, UiLabeledInput, UiButton, UiChipRow, UiLinkButton, UiNotice, UiProperties, UiProperty, UiSection, UiSheet, UiStack } from "@/components/ui";

/**
 * Where creating a brand starts: a new conversation, or one this person left open. A conversation is only opened when
 * the person asks for it, so visiting the page leaves nothing behind.
 */
export function OnboardingEntry({ open, path, now, notice = null }: {
  now?: number;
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
  const [name, setName] = useState("");
  const pending = useRef<{id:string;text?:string;key?:string}|undefined>(undefined);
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
    if (busy || discarding) return;
    setBusy(true); setFailed(false);
    try {
      if (!pending.current) {
        const response = await fetch("/api/onboarding/conversations", { method: "POST" });
        const id = (await response.json())?.data?.conversation?.id;
        if (!response.ok || !id) throw Error();
        pending.current = {id};
      }
      const draft = pending.current;
      const text = name.trim();
      if (text) {
        if (draft.text !== text) {
          draft.text = text;
          draft.key = crypto.randomUUID();
        }
        const sent = await fetch(`/api/onboarding/conversations/${encodeURIComponent(draft.id)}/actions`, {
          method:"POST",headers:{"Content-Type":"application/json","Idempotency-Key":draft.key!},
          body:JSON.stringify({type:"message",text}),
        });
        if (!sent.ok) throw Error();
      }
      router.push(`${path}?c=${encodeURIComponent(draft.id)}`);
    } catch {
      setBusy(false);
      setFailed(true);
    }
  };
  const age = (item:typeof open[number]) => now === undefined ? 0 : Math.max(0, Math.floor((now - Date.parse(item.updated_at)) / 86400000));
  const recent = remaining.filter(item => age(item) <= 30);
  const older = remaining.filter(item => age(item) > 30);
  const rows = (items:typeof open) => <UiProperties>{items.map(item => <UiProperty key={item.id}
    action={confirming !== item.id && !busy && !discarding && <Actions menu items={[
      {label:t("entry.discard"),danger:true,run:()=>setConfirming(item.id)}
    ]}/>}
    label={format.relativeTime(new Date(item.updated_at), {now:now ?? Date.parse(item.updated_at),unit:"day"})}>
    <UiLinkButton variant="quiet" href={`${path}?c=${item.id}`}>{item.name ?? t("entry.unnamed")}</UiLinkButton>
    {confirming === item.id && <UiStack>
      <UiNotice tone="warning">{t("entry.discardWarning")}</UiNotice>
      <UiChipRow>
        <UiButton variant="quiet" disabled={!!discarding} onClick={() => setConfirming(null)}>{t("entry.keep")}</UiButton>
        <UiButton variant="danger" busy={discarding === item.id} disabled={busy || !!discarding}
          onClick={() => void discard(item.id)}>{t("entry.discardNow")}</UiButton>
      </UiChipRow>
    </UiStack>}
  </UiProperty>)}</UiProperties>;
  return <div className="ui-scope">
    <UiStack as="section" label={t("chatLabel")} narrow>
      {notice ? <UiNotice tone="warning">{t("entry.notFound")}</UiNotice> : null}
      <form onSubmit={event=>{event.preventDefault(); void start();}}>
        <UiStack>
          <UiLabeledInput label={t("publicName")} name="brand_name" maxLength={120} value={name} disabled={busy} onChange={setName} />
          <UiChipRow>
            <UiButton type="submit" variant="primary" busy={busy} disabled={!!discarding} iconAfter="arrow-right">{t(busy ? "entry.starting" : "entry.start")}</UiButton>
          </UiChipRow>
          {failed ? <UiNotice tone="error">{t("errors.generic")}</UiNotice> : null}
        </UiStack>
      </form>
      {remaining.length ? <UiSheet label={t("entry.openTitle")}>
        <UiSection title={t("entry.openTitle")}>
          {recent.length ? rows(recent) : null}
          {older.length ? <UiDisclosure title={t("entry.older",{count:older.length})}>{rows(older)}</UiDisclosure> : null}
        </UiSection>
      </UiSheet> : null}
    </UiStack>
  </div>;
}

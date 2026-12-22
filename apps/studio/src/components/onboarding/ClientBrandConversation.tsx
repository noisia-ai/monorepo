"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { UiButton, UiChipRow, UiLabeledInput, UiMessage, UiNotice, UiStack } from "@/components/ui";
import { useBrandContextPreparation } from "../brands/BrandContextPreparationNotice";
import { appBrandPath } from "@/lib/navigation/app-navigation";

// Client admins can create a brand only for their own organization. No team
// conversation, organization picker or research endpoint is available here.
export function ClientBrandConversation({ organization }: { organization: string }) {
  const t = useTranslations("BrandOs.form");
  const router = useRouter();
  const preparation = useBrandContextPreparation(false);
  const [name, setName] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function create() {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    const payload = { name: name.trim() };
    const intent = preparation.forUnfundedRequest("create-brand", payload);
    try {
      const response = await fetch("/api/brands", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": intent.idempotency_key },
        body: JSON.stringify({ ...payload, preparation: intent }),
      });
      if (!response.ok) throw Error();
      const { data } = await response.json();
      if (!data?.slug) throw Error();
      router.replace(appBrandPath(data.slug, "knowledge"));
      preparation.accepted("create-brand");
    } catch {
      setFailed(true);
      setBusy(false);
    }
  }

  return <UiStack narrow>
    <UiMessage author="agent" literal>{t("clientName", { organization })}</UiMessage>
    {confirm ? <>
      <UiMessage author="person" literal>{name.trim()}</UiMessage>
      <UiMessage author="agent" literal>{t("clientConfirm", { organization, name: name.trim() })}</UiMessage>
      <UiChipRow>
        <UiButton variant="primary" busy={busy} onClick={() => void create()}>{t("create")}</UiButton>
        <UiButton disabled={busy} onClick={() => { setConfirm(false); setFailed(false); }}>{t("clientEdit")}</UiButton>
      </UiChipRow>
    </> : <form onSubmit={event => { event.preventDefault(); if (name.trim().length >= 2) setConfirm(true); }}>
      <UiStack>
        <UiLabeledInput name="brand_name" label={t("brand")} value={name} onChange={setName} maxLength={160} required />
        <UiChipRow><UiButton type="submit" variant="primary" disabled={name.trim().length < 2}>{t("clientNext")}</UiButton></UiChipRow>
      </UiStack>
    </form>}
    {failed && <UiNotice tone="error">{t("fallbackCreateError")}</UiNotice>}
  </UiStack>;
}

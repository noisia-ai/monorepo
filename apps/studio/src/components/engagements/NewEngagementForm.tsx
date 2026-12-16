"use client";
import { UiFormGrid, UiStack, UiButton, UiLabeledInput, UiNotice, UiSelectField } from "@/components/ui";

import { Overlay } from "@/components/ui/primitives/surfaces";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";

/** Starts an engagement: its type decides which brief it gets. */
export function NewEngagementForm({
  brandId,
  briefsHref,
  kinds,
}: {
  brandId: string;
  briefsHref: string;
  kinds: string[];
}) {
  const t = useTranslations("Engagements.create");
  const briefs = useTranslations("Briefs.templates");
  const router = useRouter();
  const [open,show]=useState(false);
  const [kind, setKind] = useState(kinds[0] ?? "");
  const [title, setTitle] = useState("");
  const [state, setState] = useState<"idle" | "submitting" | "error">("idle");

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!title.trim() || state === "submitting") return;
    setState("submitting");
    try {
      const response = await fetch(`/api/brands/${brandId}/engagements`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind, title })
      });
      if (!response.ok) throw new Error(String(response.status));
      const { data } = (await response.json()) as { data: { id: string } };
      router.push(`${briefsHref}/${data.id}`);
    } catch {
      setState("error");
    }
  }

  return (
    <>
    <UiButton variant="primary" onClick={()=>show(true)}>{t("title")}</UiButton>
    <Overlay title={t("title")} kind="sheet" width="form" open={open}
      onOpenChange={next=>{if(state!=="submitting")show(next);}}>
    <form onSubmit={submit}>
      <UiStack>
        <UiFormGrid>
          <UiSelectField
            label={t("kind")}
            value={kind}
            onChange={setKind}
            options={kinds.map((key) => ({ value: key, label: briefs(`${key}.title`) }))}
          />
          <UiLabeledInput
            label={t("name")}
            maxLength={200}
            onChange={setTitle}
            placeholder={t("namePlaceholder")}
            required
            value={title}
          />
        </UiFormGrid>
        <p>{briefs(`${kind}.subtitle`)}</p>
        {state === "error" ? <UiNotice tone="error">{t("error")}</UiNotice> : null}
        <div>
          <UiButton variant="primary" busy={state === "submitting"} disabled={!title.trim()} type="submit">
            {t(state === "submitting" ? "submitting" : "submit")}
          </UiButton>
        </div>
      </UiStack>
    </form>
    </Overlay>
    </>
  );
}

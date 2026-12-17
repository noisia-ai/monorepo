"use client";
import { UiFormGrid, UiStack, UiButton, UiLabeledInput, UiNotice, UiSelectField } from "@/components/ui";

import { Overlay } from "@/components/ui/primitives/surfaces";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";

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

  const [created, setCreated] = useState<{ from: string; href: string }>();

  useEffect(() => {
    if (!created) return;
    // WebKit can receive the detail stream without committing the transition.
    // Recover only on the original list, with a GET for the already saved brief.
    const timer = window.setTimeout(() => {
      if (window.location.href === created.from && window.location.pathname === briefsHref) {
        window.location.assign(created.href);
      }
    }, 4000);
    const cancel = () => window.clearTimeout(timer);
    // Back can restore the submitting dialog from the browser's page cache.
    const restore = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      show(false);
      setCreated(undefined);
      setTitle("");
      setState("idle");
      router.refresh();
    };
    window.addEventListener("pagehide", cancel);
    window.addEventListener("pageshow", restore);
    return () => {
      cancel();
      window.removeEventListener("pagehide", cancel);
      window.removeEventListener("pageshow", restore);
    };
  }, [briefsHref, created, router]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!title.trim() || state === "submitting") return;
    const form = event.currentTarget;
    const from = window.location.href;
    setState("submitting");
    let href: string;
    try {
      const response = await fetch(`/api/brands/${brandId}/engagements`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind, title })
      });
      if (!response.ok) throw new Error(String(response.status));
      const { data } = (await response.json()) as { data: { id: string } };
      href = `${briefsHref}/${encodeURIComponent(data.id)}`;
    } catch {
      setState("error");
      return;
    }
    setCreated({ from, href });
    if (form.isConnected && window.location.href === from) router.push(href);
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

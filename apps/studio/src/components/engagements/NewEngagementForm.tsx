"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";

/** Starts an engagement: its type decides which brief it gets. */
export function NewEngagementForm({ brandId, briefsHref, kinds }: { brandId: string; briefsHref: string; kinds: string[] }) {
  const t = useTranslations("Engagements.create");
  const briefs = useTranslations("Briefs.templates");
  const router = useRouter();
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
      const { data } = await response.json() as { data: { id: string } };
      router.push(`${briefsHref}/${data.id}`);
    } catch {
      setState("error");
    }
  }

  return (
    <form className="admin-form brief-create" onSubmit={submit}>
      <div className="admin-form__row">
        <label className="admin-form-field">
          <span>{t("kind")}</span>
          <select onChange={(event) => setKind(event.target.value)} value={kind}>
            {kinds.map((key) => <option key={key} value={key}>{briefs(`${key}.title`)}</option>)}
          </select>
        </label>
        <label className="admin-form-field">
          <span>{t("name")}</span>
          <input maxLength={200} onChange={(event) => setTitle(event.target.value)} placeholder={t("namePlaceholder")} required value={title} />
        </label>
      </div>
      <small className="brief-create__hint">{briefs(`${kind}.subtitle`)}</small>
      <div className="admin-form-actions">
        {state === "error" ? <span className="brief-feedback brief-feedback--error" role="alert">{t("error")}</span> : null}
        <button className="admin-button admin-button--primary" disabled={state === "submitting" || !title.trim()} type="submit">
          {state === "submitting" ? t("submitting") : t("submit")}
        </button>
      </div>
    </form>
  );
}

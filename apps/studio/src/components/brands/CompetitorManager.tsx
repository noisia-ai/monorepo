"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { type FormEvent, useState } from "react";

import {
  UiSheet,
  UiSection,
  UiButton,
  UiChipRow,
  UiChip,
  UiNotice,
  UiStack,
  UiLabeledInput,
  UiEmpty,
} from "@/components/ui";
import { useBrandContextPreparation } from "./BrandContextPreparationNotice";

type Competitor = {
  id: string;
  priority: number | null;
  canonicalName: string;
  vertical: string | null;
  subVertical: string | null;
};

export function CompetitorManager({
  brandId,
  workspaceId,
  competitors,
  unfunded = false,
}: {
  brandId: string;
  workspaceId: string | null;
  competitors: Competitor[];
  unfunded?: boolean;
}) {
  const t = useTranslations("CompetitorManager");
  const router = useRouter();
  const preparation = useBrandContextPreparation(false);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [isClearing, setIsClearing] = useState(false);
  const [isAdding, setIsAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function recoverAutomaticKnowledge(action: string, errorCode: unknown) {
    if (errorCode !== "brand_context_knowledge_refresh_unavailable") return true;
    if (unfunded) return false;
    if (!workspaceId) return false;
    const recoveryAction = `recover-competitor-context:${action}`;
    const requestIdentity = { reason: "operator_requested_reconciliation", source_action: action };
    const intent = preparation.forUnfundedRequest(recoveryAction, requestIdentity);
    try {
      const response = await fetch(`/api/data-os/signal/${workspaceId}/semantic-context/reconcile`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": intent.idempotency_key },
        body: JSON.stringify({ reason: requestIdentity.reason, preparation: intent })
      });
      if (!response.ok) return false;
      preparation.accepted(recoveryAction);
      return true;
    } catch { return false; }
  }

  async function addCompetitors(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const targetForm = event.currentTarget;
    setError(null);
    setIsAdding(true);

    const form = new FormData(targetForm);
    const names = splitList(String(form.get("competitors") ?? ""));
    const action = `add-competitors:${brandId}`;
    const intent = preparation.forUnfundedRequest(action, { competitors: names });
    try {
      const res = await fetch(`/api/brands/${brandId}/competitors`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": intent.idempotency_key
        },
        body: JSON.stringify({ competitors: names, preparation: intent })
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.message ?? t("fallbackAddError"));
      preparation.accepted(action);
      if (!(await recoverAutomaticKnowledge(action, json?.brand_context_preparation?.error_code))) {
        setError(t("contextPending"));
      }
      targetForm.reset();
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("fallbackAddError"));
    } finally {
      setIsAdding(false);
    }
  }

  async function removeOne(competitorId: string) {
    setError(null);
    setPendingId(competitorId);
    const action = `remove-competitor:${competitorId}`;
    const intent = preparation.forUnfundedRequest(action, { competitor_id: competitorId });
    try {
      const res = await fetch(`/api/brands/${brandId}/competitors/${competitorId}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json", "Idempotency-Key": intent.idempotency_key },
        body: JSON.stringify({ preparation: intent })
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.message ?? t("fallbackDeleteError"));
      preparation.accepted(action);
      if (!(await recoverAutomaticKnowledge(action, json?.brand_context_preparation?.error_code))) {
        setError(t("contextPending"));
      }
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("fallbackDeleteError"));
    } finally {
      setPendingId(null);
    }
  }

  async function clearAll() {
    if (!window.confirm(t("confirmClear", { count: competitors.length }))) return;

    setError(null);
    setIsClearing(true);
    const action = `clear-competitors:${brandId}`;
    const intent = preparation.forUnfundedRequest(action, { competitor_ids: "all-current" });
    try {
      const res = await fetch(`/api/brands/${brandId}/competitors`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json", "Idempotency-Key": intent.idempotency_key },
        body: JSON.stringify({ preparation: intent })
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.message ?? t("fallbackClearError"));
      preparation.accepted(action);
      if (!(await recoverAutomaticKnowledge(action, json?.brand_context_preparation?.error_code))) {
        setError(t("contextPending"));
      }
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("fallbackClearError"));
    } finally {
      setIsClearing(false);
    }
  }

  return (
    <UiSheet>
      <UiSection
        title={t("title", { count: competitors.length })}
        description={t("subtitle")}
        actions={
          competitors.length > 0 ? (
            <UiButton variant="danger" onClick={clearAll} disabled={isClearing}>
              {t("clear")}
            </UiButton>
          ) : null
        }
      >
        {error && <UiNotice tone="error">{error}</UiNotice>}
        <form onSubmit={addCompetitors}>
          <UiStack>
            <UiLabeledInput
              rows={2}
              name="competitors"
              label={t("addLabel")}
              placeholder={t("addPlaceholder")}
              hint={t("hint")}
            />
            <UiChipRow>
              <UiButton type="submit" disabled={isAdding}>
                {t("add")}
              </UiButton>
            </UiChipRow>
          </UiStack>
        </form>
        {competitors.length ? (
          <UiChipRow>
            {competitors.map((competitor) => (
              <UiChip
                key={competitor.id}
                removeLabel={t("deleteAria", { name: competitor.canonicalName })}
                disabled={pendingId === competitor.id || isClearing}
                onRemove={() => void removeOne(competitor.id)}
              >{`#${competitor.priority ?? "—"} · ${competitor.canonicalName}`}</UiChip>
            ))}
          </UiChipRow>
        ) : (
          <UiEmpty>{t("empty")}</UiEmpty>
        )}
      </UiSection>
    </UiSheet>
  );
}

function splitList(value: string) {
  return value
    .split(/\n|,/)
    .map((item) => item.trim().replace(/\s+/g, " ").slice(0, 240))
    .filter((item) => item.length >= 2 && item.length <= 240);
}

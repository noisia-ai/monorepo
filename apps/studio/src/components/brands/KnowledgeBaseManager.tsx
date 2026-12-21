"use client";

import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";

import { useBrandContextPreparation } from "./BrandContextPreparationNotice";
import {
  UiSheet,
  UiSection,
  UiButton,
  UiChipRow,
  UiNotice,
  UiDisclosure,
  UiFormGrid,
  UiStack,
  UiLabeledInput,
  UiEmpty,
  UiSelectField,
  UiField,
  UiSelectOne,
} from "@/components/ui";

import { AUTOMATIC_BRAND_KNOWLEDGE_TITLES, BRAND_KNOWLEDGE_SOURCE_MAX_CHARS } from "@/lib/data-os/brand-automatic-knowledge";

type KnowledgeSource = {
  id: string;
  sourceKind: string;
  title: string;
  rawText: string | null;
  status: string;
};

export function KnowledgeBaseManager({
  brandId,
  sources,
}: {
  brandId: string;
  sources: KnowledgeSource[];
  unfunded?: boolean;
}) {
  const t = useTranslations("KnowledgeBaseManager");
  const router = useRouter();
  const preparation = useBrandContextPreparation(false);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [isAdding, setIsAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draftKinds, setDraftKinds] = useState<Record<string, string>>({});
  const [sourceKind, setSourceKind] = useState("brand_brief");
  const [addingOpen, setAddingOpen] = useState(false);
  const addFormId = useId(), titleInput = useRef<HTMLInputElement | null>(null);
  const sourceKinds = ["brand_brief", "campaign_brief", "market_notes", "competitive_notes", "always_on_context"] as const;
  const sourceOptions = sourceKinds.map((value) => ({ value, label: t(`types.${value}`) }));
  useEffect(() => { if (addingOpen) titleInput.current?.focus(); }, [addingOpen]);

  async function addSource(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isAdding) return;
    const targetForm = event.currentTarget;
    setError(null);
    setIsAdding(true);

    const form = new FormData(targetForm);
    const payload = payloadFromForm(form);
    const action = `add-knowledge:${brandId}`;
    const intent = preparation.forUnfundedRequest(action, payload);
    try {
      const res = await fetch(`/api/brands/${brandId}/knowledge`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": intent.idempotency_key },
        body: JSON.stringify({ ...payload, preparation: intent })
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.message ?? t("fallbackAddError"));
      preparation.accepted(action);
      targetForm.reset();
      setSourceKind("brand_brief");
      setAddingOpen(false);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("fallbackAddError"));
    } finally {
      setIsAdding(false);
    }
  }

  async function saveSource(event: FormEvent<HTMLFormElement>, sourceId: string) {
    event.preventDefault();
    setError(null);
    setPendingId(sourceId);

    const form = new FormData(event.currentTarget);
    const action = `edit-knowledge:${sourceId}`;
    const payload = payloadFromForm(form);
    const intent = preparation.forUnfundedRequest(action, payload);
    try {
      const res = await fetch(`/api/brands/${brandId}/knowledge/${sourceId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "Idempotency-Key": intent.idempotency_key },
        body: JSON.stringify({ ...payload, preparation: intent })
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.message ?? t("fallbackSaveError"));
      preparation.accepted(action);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("fallbackSaveError"));
    } finally {
      setPendingId(null);
    }
  }

  async function deleteSource(sourceId: string) {
    if (!window.confirm(t("confirmDelete"))) return;
    setError(null);
    setPendingId(sourceId);

    const action = `delete-knowledge:${sourceId}`;
    const intent = preparation.forUnfundedRequest(action, { source_id: sourceId });
    try {
      const res = await fetch(`/api/brands/${brandId}/knowledge/${sourceId}`, { method: "DELETE",
        headers: { "Content-Type": "application/json", "Idempotency-Key": intent.idempotency_key },
        body: JSON.stringify({ preparation: intent }) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.message ?? t("fallbackDeleteError"));
      preparation.accepted(action);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("fallbackDeleteError"));
    } finally {
      setPendingId(null);
    }
  }

  return (
    <UiSheet>
      <UiSection
        title={t("title")}
        description={t("multipleHelp")}
        actions={
          <UiButton
            variant="primary"
            expanded={addingOpen}
            disabled={isAdding}
            onClick={() => setAddingOpen(true)}
          >
            {t("addNew")}
          </UiButton>
        }
      >
        {error && <UiNotice tone="error">{error}</UiNotice>}
        <UiNotice>{t("sourceCount", { count: sources.length })}</UiNotice>
        <UiDisclosure
          id={addFormId}
          title={t("newTitle")}
          open={addingOpen}
          onToggle={(e) => setAddingOpen(e.currentTarget.open)}
        >
          <form onSubmit={addSource}>
            <UiStack>
              <UiFormGrid>
                <UiLabeledInput
                  ref={titleInput}
                  name="title"
                  maxLength={180}
                  required
                  label={t("fieldTitle")}
                  placeholder={t("fieldTitlePlaceholder")}
                />
                <UiSelectField
                  name="source_kind"
                  label={t("type")}
                  value={sourceKind}
                  onChange={setSourceKind}
                  options={sourceOptions}
                />
              </UiFormGrid>
              <UiLabeledInput
                label={t("content")}
                name="raw_text"
                required
                maxLength={BRAND_KNOWLEDGE_SOURCE_MAX_CHARS}
                placeholder={t("contentPlaceholder")}
                rows={4}
              />
              <UiChipRow>
                <UiButton variant="primary" type="submit" disabled={isAdding}>
                  {t("add")}
                </UiButton>
              </UiChipRow>
            </UiStack>
          </form>
        </UiDisclosure>
        {sources.length === 0 ? (
          <UiEmpty>{t("empty")}</UiEmpty>
        ) : (
          sources.map((source) => {
            const automatic = source.sourceKind === "brand_os_context";
            const known = sourceOptions.find((option) => option.value === source.sourceKind);
            const kindLabel = automatic ? t("types.brand_os_context") : (known?.label ?? t("types.other"));
            const options = known
              ? sourceOptions
              : [{ label: kindLabel, value: source.sourceKind }, ...sourceOptions];
            // The automatic entry is stored with a fixed title: until someone renames it, the screen words it.
            const title = automatic && AUTOMATIC_BRAND_KNOWLEDGE_TITLES.includes(source.title) ? t("automaticTitle") : source.title;
            return (
              <UiDisclosure key={source.id} title={`${title} · ${kindLabel}`}>
                <UiNotice>{source.rawText ? compactText(source.rawText) : t("emptySource")}</UiNotice>
                <form onSubmit={(e) => saveSource(e, source.id)}>
                  <UiStack>
                    <UiFormGrid>
                      <UiLabeledInput
                        label={t("fieldTitle")}
                        name="title"
                        defaultValue={title}
                        maxLength={180}
                        required
                      />
                      {automatic ? (
                        <UiField label={t("type")}>
                          <UiSelectOne
                            name="source_kind"
                            disabled
                            value={source.sourceKind}
                            onChange={() => {}}
                            options={options}
                            words={{ remove: () => kindLabel, custom: (x) => x, empty: kindLabel }}
                          />
                        </UiField>
                      ) : (
                        <UiSelectField
                          name="source_kind"
                          label={t("type")}
                          options={options}
                          value={draftKinds[source.id] ?? source.sourceKind}
                          onChange={(kind) => setDraftKinds((old) => ({ ...old, [source.id]: kind }))}
                        />
                      )}
                    </UiFormGrid>
                    <UiLabeledInput
                      label={t("content")}
                      name="raw_text"
                      defaultValue={source.rawText ?? ""}
                      required
                      maxLength={BRAND_KNOWLEDGE_SOURCE_MAX_CHARS}
                      rows={5}
                    />
                    <UiChipRow>
                      <UiButton
                        variant="danger"
                        disabled={pendingId === source.id}
                        onClick={() => void deleteSource(source.id)}
                      >
                        {t("delete")}
                      </UiButton>
                      <UiButton variant="primary" type="submit" disabled={pendingId === source.id}>
                        {t("save")}
                      </UiButton>
                    </UiChipRow>
                  </UiStack>
                </form>
              </UiDisclosure>
            );
          })
        )}
      </UiSection>
    </UiSheet>
  );
}

function compactText(value: string) {
  return value.trim().replace(/\s+/g, " ").slice(0, 380);
}

function payloadFromForm(form: FormData) {
  return {
    title: String(form.get("title") ?? "").trim(),
    source_kind: String(form.get("source_kind") ?? "brand_brief").trim(),
    raw_text: String(form.get("raw_text") ?? "").trim()
  };
}

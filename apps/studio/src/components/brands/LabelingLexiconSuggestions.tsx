"use client";
import { UiDisclosure } from "../ui/UiSheet";
import { UiButton } from "../ui/UiButton";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { useMfpMutation, useMfpResource } from "./useMfpResource";

type Suggestions = {
  contract_version: "mass-labeling-lexicon-suggestions-v1";
  workspace_id: string; revision: number; available: boolean;
  items: Array<{ term: string; roots: number; trigger_roots: number; barrier_roots: number }>;
};

export function LabelingLexiconSuggestions({
  workspaceId,
  revision,
  terms,
  disabled,
  onAccept,
  onAccessDenied,
}: {
  workspaceId: string;
  revision: number;
  terms: string[];
  disabled: boolean;
  onAccept: (term: string) => void;
  onAccessDenied?: () => void;
}) {
  const t = useTranslations("LabelingStudySettings");
  const [open, setOpen] = useState(false);
  return (
    <UiDisclosure onToggle={event => setOpen(event.currentTarget.open)} title={t("suggestionsTitle")}>
      {open ? (
        <LexiconSuggestionList {...{ workspaceId, revision, terms, disabled, onAccept, onAccessDenied }} />
      ) : null}
    </UiDisclosure>
  );
}

function LexiconSuggestionList({
  workspaceId,
  revision,
  terms,
  disabled,
  onAccept,
  onAccessDenied,
}: {
  workspaceId: string;
  revision: number;
  terms: string[];
  disabled: boolean;
  onAccept: (term: string) => void;
  onAccessDenied?: () => void;
}) {
  const t = useTranslations("LabelingStudySettings");
  const endpoint = `/api/data-os/signal/${encodeURIComponent(workspaceId)}/labeling/settings/suggestions`;
  const resource = useMfpResource<Suggestions>(endpoint, "mass-labeling-lexicon-suggestions-v1", onAccessDenied, false, String(revision));
  const mutation = useMfpMutation(endpoint, onAccessDenied);
  const current = resource.data?.workspace_id === workspaceId && resource.data.revision === revision ? resource.data : null;
  const existing = new Set(terms.map(term => term.trim().toLocaleLowerCase()));
  const items = current?.items.filter(item => !existing.has(item.term.toLocaleLowerCase())) ?? [];
  const dismiss = async (term?: string) => {
    const result = await mutation.send(term ? { expected_revision: revision, term } : undefined);
    if (result) await resource.read();
  };
  return (
    <div>
      <p>{t("suggestionsHelp")}</p>
      <UiButton
        type="button"
        disabled={resource.loading || mutation.busy}
        onClick={() => void resource.read()}
      >
        {t("suggestionsRefresh")}
      </UiButton>
      {resource.loading ? <p role="status">{t("suggestionsLoading")}</p> : null}
      {current && !current.available ? <p>{t("suggestionsUnavailable")}</p> : null}
      {current?.available && !resource.loading && !items.length ? <p>{t("suggestionsEmpty")}</p> : null}
      {items.map((item) => (
        <div key={item.term}>
          <span>
            <strong>{item.term}</strong> ·{" "}
            {t("suggestionCounts", { roots: item.roots,
        triggers: item.trigger_roots, barriers: item.barrier_roots })}
          </span>
          <UiButton
            type="button"
            disabled={disabled || resource.loading || Boolean(resource.error) || mutation.busy || mutation.pending || terms.length >= 256}
            onClick={() => onAccept(item.term)}
          >
            {t("suggestionAccept")}
          </UiButton>
          <UiButton
            type="button"
            disabled={disabled || resource.loading || Boolean(resource.error) || mutation.busy || mutation.pending}
            onClick={() => void dismiss(item.term)}
          >
            {t("suggestionDismiss")}
          </UiButton>
        </div>
      ))}
      {mutation.pending ? (
        <UiButton type="button" disabled={mutation.busy} onClick={() => void dismiss()}>
          {t("suggestionRetry")}
        </UiButton>
      ) : null}
      {resource.error || mutation.error ? <p role="alert">{t("suggestionsError")}</p> : null}
    </div>
  );
}

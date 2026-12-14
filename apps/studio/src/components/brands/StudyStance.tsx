"use client";
import { UiNotice } from "../ui/UiFeedback";
import { UiStack } from "../ui/UiSheet";
import { UiSelectField } from "../ui/primitives/inputs";

import { useTranslations } from "next-intl";
import { STUDY_STANCE_KINDS_V1, studyStanceNoteKeyV1, type StudyStanceStateV1 } from "@/lib/data-os/signal-study-stance-api";
import { useMfpMutation, useMfpResource } from "./useMfpResource";

/**
 * Brand OS: whether the brand's subject is something people consume or a matter they take a position on. The agent that
 * reads the brief may have proposed it; a person changes it here, and what a person says is what stays.
 */
export function StudyStance({
  workspaceId,
  disabled = false,
  onAccessDenied,
}: {
  workspaceId: string;
  disabled?: boolean;
  onAccessDenied?: () => void;
}) {
  const t = useTranslations("StudyStance");
  const endpoint = `/api/data-os/signal/${encodeURIComponent(workspaceId)}/study-stance`;
  const resource = useMfpResource<StudyStanceStateV1>(endpoint, "signal-study-stance-v1", onAccessDenied);
  const mutation = useMfpMutation(endpoint, onAccessDenied);
  const state = resource.data?.workspace_id === workspaceId ? resource.data : null;
  // A brand without this part of the setup shows nothing: the rest of the settings does not depend on it.
  if (!state) return null;
  const choose = async (stance_kind: string) => {
    if (stance_kind === state.stance_kind && state.provenance === "human") return;
    if (await mutation.send({ stance_kind }, "PUT")) await resource.read();
  };
  return (
    <UiStack gap={2}>
      <UiSelectField
        label={t("label")}
        value={state.stance_kind}
        disabled={disabled || resource.loading || mutation.busy}
        onChange={(kind) => void choose(kind)}
        options={STUDY_STANCE_KINDS_V1.map((kind) => ({ value: kind, label: t(`kind.${kind}`) }))}
      />
      <p>
        {t(studyStanceNoteKeyV1(state.provenance))} {t("help")}
      </p>
      {mutation.error ? <UiNotice tone="error">{t("error")}</UiNotice> : null}
    </UiStack>
  );
}

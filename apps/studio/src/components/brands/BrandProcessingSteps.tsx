"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { UiNotice } from "../ui/UiFeedback";
import { UiStack } from "../ui/UiSheet";
import { LabelingStudySettings } from "./LabelingStudySettings";
import { ListeningCycle } from "./ListeningCycle";
import { ListeningQuestions } from "./ListeningQuestions";
import { StudyLabelingControls } from "./StudyLabelingControls";
import { WorkspaceAnalysisControls } from "./WorkspaceAnalysisControls";

/**
 * What turns a brand's mentions into its topics, in the order it is done: what the study is about, the analysis that
 * finds the conversations, their classification (start it, add a load, classify what is new, continue after a pause),
 * the listening questions, and the loop that reviews the map.
 *
 * It is for the team. Whoever mounts it decides that on the server, from what the person may do; the page it is on
 * says nothing about it. Each step is the component the product already had: this only puts them one after another.
 */
export function BrandProcessingSteps({ brandId, workspaceId, catalogVersion, signalHref, onAccessDenied, onCatalogAvailable, onAssociationsAvailable }: {
  brandId: string; workspaceId: string;
  /** The version of the brand's catalog of topics the analysis is asked for. */
  catalogVersion: string; signalHref: string;
  onAccessDenied?: () => void;
  onCatalogAvailable?: (signal: AbortSignal) => Promise<unknown>;
  onAssociationsAvailable?: (receipt: string) => unknown;
}) {
  const t = useTranslations("AdminWorkspace.topics");
  const [settingsReady, setSettingsReady] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [denied, setDenied] = useState(false);
  const deny = () => { setDenied(true); onAccessDenied?.(); };
  // The server answered that this person may no longer do this: nothing of it stays on screen.
  if (denied) return <UiNotice tone="error">{t("requestErrors.forbidden")}</UiNotice>;
  return <UiStack>
    <LabelingStudySettings workspaceId={workspaceId} onAccessDenied={deny}
      onReadyChange={setSettingsReady} onSaved={() => setRefresh(value => value + 1)} />
    <WorkspaceAnalysisControls brandId={brandId} workspaceId={workspaceId} catalogVersion={catalogVersion} disabled={!settingsReady}
      onCatalogAvailable={onCatalogAvailable} onAssociationsAvailable={onAssociationsAvailable} signalHref={signalHref} />
    <StudyLabelingControls workspaceId={workspaceId} signalHref={signalHref}
      disabled={!settingsReady} refreshSignal={String(refresh)} onAccessDenied={deny} />
    <ListeningQuestions refreshSignal={String(refresh)} workspaceId={workspaceId} onAccessDenied={deny} />
    <ListeningCycle workspaceId={workspaceId} onAccessDenied={deny} />
  </UiStack>;
}

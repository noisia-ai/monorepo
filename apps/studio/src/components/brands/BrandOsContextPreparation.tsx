"use client";

import { UiSheet, UiSection, UiLinkButton } from "@/components/ui";
import { useTranslations } from "next-intl";
import { SemanticContextPackManager } from "./SemanticContextPackManager";

/** MFP reads the saved Brand OS directly; corpus preparation lives in Data. */
export function BrandOsContextPreparation({
  brandId,
  workspaceId,
  mfpEnabled,
  allowProcessingAuthorization,
}: {
  brandId: string;
  workspaceId: string;
  mfpEnabled: boolean;
  allowProcessingAuthorization: boolean;
}) {
  const t = useTranslations("AdminWorkspace.brandOs.mfpContext");
  if (!mfpEnabled)
    return (
      <SemanticContextPackManager workspaceId={workspaceId}
    allowProcessingAuthorization={allowProcessingAuthorization} />
    );
  return (
    <UiSheet>
      <UiSection
        title={t("title")}
        description={t("body")}
        actions={
          <UiLinkButton href={`/studio/brands/${encodeURIComponent(brandId)}/data`}>
            {t("openData")}
          </UiLinkButton>
        }
      >
        {null}
      </UiSection>
    </UiSheet>
  );
}

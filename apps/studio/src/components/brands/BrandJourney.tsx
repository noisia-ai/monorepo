import { getTranslations } from "next-intl/server";
import { UiSheet, UiSection } from "@/components/ui/UiSheet";
import { UiChipRow } from "@/components/ui/UiTag";
import { UiLinkButton } from "@/components/ui/UiButton";
import { appBrandPath, type AppBrandSectionKey } from "@/lib/navigation/app-navigation";
export async function brandJourney(slug: string) {
  const t = await getTranslations("AdminWorkspace");
  const path = (key: AppBrandSectionKey) => appBrandPath(slug, key);
  return (
    <UiSheet>
      <UiSection
        title={t("monitoringJourney.title")}
        description={t("monitoringJourney.body")}
        actions={
          <UiChipRow>
            <UiLinkButton href={path("brand-context")}>
              1. {t("monitoringJourney.steps.brand-os")}
            </UiLinkButton>
            <UiLinkButton href={path("knowledge-setup")}>
              2. {t("monitoringJourney.steps.topics")}
            </UiLinkButton>
            <UiLinkButton href={path("sources")}>3. {t("monitoringJourney.steps.data")}</UiLinkButton>
          </UiChipRow>
        }
      />
    </UiSheet>
  );
}

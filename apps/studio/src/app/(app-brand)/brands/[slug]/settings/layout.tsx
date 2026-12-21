import type {ReactNode} from "react";
import {getTranslations} from "next-intl/server";
import {UiLinkButton} from "@/components/ui/UiButton";
import {UiChipRow} from "@/components/ui/UiTag";
import {brandFrame,sectionDictionary} from "../brand-frame";

const Dictionary=sectionDictionary("settings");
export default async function BrandSettingsLayout({params,children}:{params:Promise<{slug:string}>;children:ReactNode}) {
  const {slug}=await params;
  const {navigation}=await brandFrame(slug);
  const t=await getTranslations("StudyStyle");
  return <Dictionary params={params}>
    {navigation.audience==="team" && <UiChipRow>
      <UiLinkButton href={`/brands/${slug}/settings/operations`} variant="quiet">{t("general")}</UiLinkButton>
      <UiLinkButton href={`/brands/${slug}/settings/studies`} variant="quiet">{t("title")}</UiLinkButton>
    </UiChipRow>}
    {children}
  </Dictionary>;
}

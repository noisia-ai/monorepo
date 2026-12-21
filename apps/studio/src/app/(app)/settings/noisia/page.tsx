import {getTranslations} from "next-intl/server";
import {UiLinkButton} from "@/components/ui/UiButton";
import {UiStack} from "@/components/ui/UiSheet";
import {loadSettings,switchStep,saveBrandProcessing,saveSetting} from "./actions";
import {AccountFeatures} from "@/components/team-pages/AccountFeatures";

import {requireTeamUser} from "@/lib/auth/app-guards";

export const dynamic = "force-dynamic";

export default async function AccountPage(){
  await requireTeamUser("/settings/noisia");
  const t=await getTranslations("StudyStyle");
  return <UiStack><UiLinkButton href="/settings/noisia/studies">{t("title")}</UiLinkButton>
    <AccountFeatures initial={await loadSettings()} save={saveSetting} saveBrand={saveBrandProcessing} toggle={switchStep}/></UiStack>;
}

import StudioNewBrandPage from "@/app/studio/brands/new/page";
import { requireTeamUser } from "@/lib/auth/app-guards";
import { APP_NEW_BRAND_PATH } from "@/lib/navigation/app-navigation";

export const dynamic = "force-dynamic";

/**
 * Lives outside `/brands/…` on purpose: every word under it is a brand's
 * address, and a brand may well be called "new".
 */
export default async function NewBrandPage() {
  await requireTeamUser(APP_NEW_BRAND_PATH);
  return StudioNewBrandPage();
}

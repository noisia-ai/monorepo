import StudioNewBrandPage from "@/app/studio/brands/new/page";
import { requireTeamUser } from "@/lib/auth/app-guards";

export const dynamic = "force-dynamic";

export default async function NewBrandPage() {
  await requireTeamUser("/brands/new");
  return StudioNewBrandPage();
}

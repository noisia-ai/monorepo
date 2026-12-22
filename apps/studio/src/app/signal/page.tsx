import { redirect } from "next/navigation";
import { requirePortalUser } from "@/lib/auth/guards";
import { clientBrandLinks } from "@/lib/data/app-brand";
import { clientBrandDestination } from "@/lib/navigation/app-navigation";

export const dynamic = "force-dynamic";

export default async function SignalPage() {
  const { appUser } = await requirePortalUser("/signal");
  if (appUser.userType === "noisia_internal") redirect("/brands");
  const brands = await clientBrandLinks(appUser);
  redirect(clientBrandDestination(brands) ?? "/brands");
}

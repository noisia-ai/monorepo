"use server";
import { notFound } from "next/navigation";
import { revalidatePath } from "next/cache";
import { ingestionTeam, readIngestion, setIngestion } from "@noisia/db";
import { pool } from "@/lib/db";
import { requireBrandSection } from "@/lib/auth/app-guards";

export async function changeIngestion(slug: string, enabled: boolean) {
  const { session, brand, navigation } = await requireBrandSection(slug, "brand-settings");
  if (
    navigation.audience !== "team" ||
    !ingestionTeam(session.appUser, brand.organizationId) ||
    typeof enabled !== "boolean"
  )
    notFound();
  const scope = { actor: session.appUser.id, brand: brand.id, organization: brand.organizationId };
  await setIngestion(pool, scope, enabled);
  revalidatePath(`/brands/${brand.slug}`, "layout");
  return readIngestion(pool, scope);
}

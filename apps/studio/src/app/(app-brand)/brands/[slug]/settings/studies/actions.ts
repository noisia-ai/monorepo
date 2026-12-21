"use server";
import { notFound } from "next/navigation";
import { getLocale } from "next-intl/server";
import { requireBrandSection } from "@/lib/auth/app-guards";
import { pool } from "@/lib/db";
import { act } from "@/lib/study-style/settings";

async function scope(slug: string) {
  const { session, brand, navigation } = await requireBrandSection(slug, "brand-settings");
  if (navigation.audience !== "team") notFound();
  return { actorId: session.appUser.id, organizationId: brand.organizationId, brandId: brand.id };
}
export async function editStyle(slug: string, input: unknown) {
  return act(pool, await scope(slug), await getLocale(), input);
}

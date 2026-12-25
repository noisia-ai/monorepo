import type { BrandSearch } from "@/lib/auth/app-guards";
import { requireBrandSection } from "@/lib/auth/app-guards";
import { notFound } from "next/navigation";
import { loadScreen } from "@/lib/study-style/settings";
import { pool } from "@/lib/db";
import { getLocale, getMessages } from "next-intl/server";
import { StyleSettings } from "@/lib/study-style/StyleSettings";
import { editStyle } from "./actions";
export const dynamic = "force-dynamic";

export default async function StudySettingsPage({ searchParams, params }: { searchParams: BrandSearch; params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const {session, brand, navigation} = await requireBrandSection(slug, "brand-settings", searchParams, ["settings", "studies"]);
  if (navigation.audience !== "team") notFound();
  const initial = await loadScreen(pool, {
    actorId: session.appUser.id, organizationId: brand.organizationId, brandId: brand.id
  });
  return (
    <StyleSettings
      timeZone={brand.workspace?.timezone}
      initial={initial}
      action={editStyle.bind(null, slug)}
      locale={await getLocale()}
      words={(await getMessages()).StudyStyle as Record<string, string>}
    />
  );
}

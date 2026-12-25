import type { BrandSearch } from "@/lib/auth/app-guards";
import StudioBrandSettingsPage from "@/components/team-pages/BrandSettings";
import { requireBrandSection } from "@/lib/auth/app-guards";

export const dynamic = "force-dynamic";

export default async function BrandSettingsPage({ searchParams, params }: { searchParams: BrandSearch; params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { brand } = await requireBrandSection(slug, "brand-settings", searchParams);
  return StudioBrandSettingsPage({ params: Promise.resolve({ id: brand.id }) });
}

import type { BrandSearch } from "@/lib/auth/app-guards";
import StudioBrandOsPage from "@/components/team-pages/BrandProfile";
import { requireBrandSection } from "@/lib/auth/app-guards";

export const dynamic = "force-dynamic";

export default async function BrandContextPage({ searchParams, params }: { searchParams: BrandSearch; params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { brand } = await requireBrandSection(slug, "brand-context", searchParams);
  return StudioBrandOsPage({ params: Promise.resolve({ id: brand.id }) });
}

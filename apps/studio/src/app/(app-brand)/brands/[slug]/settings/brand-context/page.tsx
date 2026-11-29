import StudioBrandOsPage from "@/app/studio/brands/[id]/brand-os/page";
import { requireBrandSection } from "@/lib/auth/app-guards";

export const dynamic = "force-dynamic";

export default async function BrandContextPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { brand } = await requireBrandSection(slug, "brand-context");
  return StudioBrandOsPage({ params: Promise.resolve({ id: brand.id }) });
}

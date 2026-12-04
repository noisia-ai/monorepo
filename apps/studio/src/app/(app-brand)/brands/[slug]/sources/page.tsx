import StudioBrandDataPage from "@/app/studio/brands/[id]/data/page";
import { requireBrandSection } from "@/lib/auth/app-guards";

export const dynamic = "force-dynamic";

export default async function BrandSourcesPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { brand } = await requireBrandSection(slug, "sources");
  return StudioBrandDataPage({ params: Promise.resolve({ id: brand.id }) });
}

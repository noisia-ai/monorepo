import StudioBrandReportsPage from "@/app/studio/brands/[id]/reports/page";
import { requireBrandSection } from "@/lib/auth/app-guards";

export const dynamic = "force-dynamic";

export default async function BrandDeliverablesManagePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { brand } = await requireBrandSection(slug, "deliverables-manage");
  return StudioBrandReportsPage({ params: Promise.resolve({ id: brand.id }) });
}

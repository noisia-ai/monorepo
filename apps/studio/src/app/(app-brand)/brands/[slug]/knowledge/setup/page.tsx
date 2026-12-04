import StudioBrandTopicsPage from "@/app/studio/brands/[id]/topics/page";
import { requireBrandSection } from "@/lib/auth/app-guards";

export const dynamic = "force-dynamic";

export default async function BrandKnowledgeSetupPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { brand } = await requireBrandSection(slug, "knowledge-setup");
  return StudioBrandTopicsPage({ params: Promise.resolve({ id: brand.id }) });
}

import StudioBrandMentionsPage from "@/app/studio/brands/[id]/data/mentions/page";
import { requireBrandSection } from "@/lib/auth/app-guards";

export const dynamic = "force-dynamic";

export default async function BrandSourceMentionsPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { brand } = await requireBrandSection(slug, "sources-mentions");
  return StudioBrandMentionsPage({ params: Promise.resolve({ id: brand.id }) });
}

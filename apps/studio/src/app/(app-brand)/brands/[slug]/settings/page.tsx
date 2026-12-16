import StudioBrandSettingsPage from "@/components/team-pages/BrandSettings";
import { requireBrandSection } from "@/lib/auth/app-guards";

export const dynamic = "force-dynamic";

export default async function BrandSettingsPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { brand } = await requireBrandSection(slug, "brand-settings");
  return StudioBrandSettingsPage({ params: Promise.resolve({ id: brand.id }) });
}

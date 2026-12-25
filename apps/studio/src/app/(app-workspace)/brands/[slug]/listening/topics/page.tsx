import { notFound } from "next/navigation";

import { SignalV2WorkspacePage } from "@/components/signal-v2/SignalV2WorkspacePage";
import { requireBrandSection } from "@/lib/auth/app-guards";

import "@/app/signal-v2/signal-v2.css";

export const dynamic = "force-dynamic";

export default async function BrandKnowledgeTopicsPage({
  params,
  searchParams
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { slug } = await params;
  const { brand, navigation } = await requireBrandSection(slug, "knowledge-topics", searchParams);
  if (!brand.workspace) notFound();
  const filters = { ...await searchParams };
  // Authorize the workspace and render the lightweight shell. The dashboard reads its own cut.
  filters.view = "all_conversations";
  delete filters.mapSelection;
  return (
    <SignalV2WorkspacePage
      activeModule="topics"
      app={{ brandSlug: brand.slug, navigation }}
      searchParams={Promise.resolve(filters)}
      workspaceId={brand.workspace.id}
    />
  );
}

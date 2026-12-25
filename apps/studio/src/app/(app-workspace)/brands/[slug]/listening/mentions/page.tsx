import { notFound } from "next/navigation";

import { SignalV2WorkspacePage } from "@/components/signal-v2/SignalV2WorkspacePage";
import { requireBrandSection } from "@/lib/auth/app-guards";

import "@/app/signal-v2/signal-v2.css";

export const dynamic = "force-dynamic";

export default async function BrandKnowledgeMentionsPage({
  params,
  searchParams
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { slug } = await params;
  const { brand, navigation } = await requireBrandSection(slug, "knowledge-mentions", searchParams);
  if (!brand.workspace) notFound();
  return (
    <SignalV2WorkspacePage
      activeModule="mentions"
      app={{ brandSlug: brand.slug, navigation }}
      searchParams={searchParams}
      workspaceId={brand.workspace.id}
    />
  );
}

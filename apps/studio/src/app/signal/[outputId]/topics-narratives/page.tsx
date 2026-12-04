import { SignalV2WorkspacePage } from "@/components/signal-v2/SignalV2WorkspacePage";
import { redirectLegacySignalWorkspace } from "@/lib/navigation/legacy-redirects";

import "../../../signal-v2/signal-v2.css";

export const dynamic = "force-dynamic";

export default async function SignalTopicsNarrativesPage({
  params,
  searchParams
}: {
  params: Promise<{ outputId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { outputId } = await params;
  await redirectLegacySignalWorkspace(outputId, "/topics-narratives", searchParams);
  return (
    <SignalV2WorkspacePage
      activeModule="topics"
      searchParams={searchParams}
      workspaceSlug={outputId}
    />
  );
}

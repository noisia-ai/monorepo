import { notFound, redirect } from "next/navigation";
import { requirePortalUser } from "@/lib/auth/guards";
import { redirectLegacyBrand } from "@/lib/navigation/legacy-redirects";
import { resolveSignalWorkspaceForUser } from "@/lib/data-os/signal-workspace";
import { getSignalOutputForUser } from "@/lib/data/signal";

export const dynamic = "force-dynamic";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;

export default async function SignalOutputPage({
  params,
  searchParams,
}: {
  params: Promise<{ outputId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { outputId } = await params;
  const session = await requirePortalUser(`/signal/${encodeURIComponent(outputId)}`);
  if (!UUID_PATTERN.test(outputId)) {
    const workspace = await resolveSignalWorkspaceForUser(session.appUser, { workspaceSlug: outputId });
    if (!workspace) notFound();
    if (workspace.subject.type !== "brand") redirect("/brands");
    const query = await searchParams;
    if (query.study) {
      const target = new URLSearchParams();
      for (const [key, raw] of Object.entries(query)) {
        if (key === "study") continue;
        for (const value of Array.isArray(raw) ? raw : [raw]) if (value != null) target.append(key, value);
      }
      redirect(`/signal/${encodeURIComponent(outputId)}/reports/triggers-barriers${target.size ? "?" + target : ""}`);
    }
    await redirectLegacyBrand(session.appUser, workspace.subject.id, "knowledge", query);
    notFound();
  }
  const output = await getSignalOutputForUser(session.appUser, outputId);
  if (!output) {
    const workspace = await resolveSignalWorkspaceForUser(session.appUser, { workspaceId: outputId });
    if (workspace && workspace.subject.type !== "brand") redirect("/brands");
    if (workspace?.subject.type === "brand") {
      await redirectLegacyBrand(session.appUser, workspace.subject.id, "knowledge");
    }
    notFound();
  }
  if (output.brandId) {
    // Older strategic report bookmarks used a fragment invisible to the server.
    if (output.tbAnalysisId) {
      await redirectLegacyBrand(session.appUser, output.brandId, "deliverables");
      notFound();
    }
    await redirectLegacyBrand(session.appUser, output.brandId, "knowledge");
    notFound();
  }

  redirect("/brands");
}

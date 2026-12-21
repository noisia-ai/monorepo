import type { requireBrandSection } from "@/lib/auth/app-guards";
import { canApproveAnalysis } from "@/lib/auth/roles";
import { notFound } from "next/navigation";

export function scope(access: Awaited<ReturnType<typeof requireBrandSection>>) {
  const { brand, session, navigation } = access;
  if (!brand.workspace) notFound();
  return {
    user: session.appUser,
    s: {
      workspace: brand.workspace.id,
      brand: brand.id,
      organization: brand.organizationId,
      actor: session.appUser.id,
      team: navigation.audience === "team" && canApproveAnalysis(session.appUser.primaryRole),
    },
  };
}

import { digest } from "@/lib/agent-tools/contract";
import { pendingSourceApproval, retryApprovedSourcesV1 } from "@noisia/db";
import { clientPause } from "@noisia/db/study-agent";
import { requireBrandSection } from "@/lib/auth/app-guards";
import { canApproveAnalysis } from "@/lib/auth/roles";
import { featureEnabled } from "@/lib/business-features";
import { pool } from "@/lib/db";
import {
  sourcesEnabled,
  prepareApprovedSources,
  proposeApprovedSources,
} from "@/lib/agent-tools/approved-sources";
import { sourcePause } from "@/lib/agent-tools/brand-skills";
import { ContinueAgentNotice } from "./ContinueAgentNotice";

type Feature = "connectors" | "questions";

async function current(slug: string, feature: Feature) {
  if (process.env.NOISIA_AGENT_ENABLED !== "true" || (feature === "connectors" && !sourcesEnabled())) return;
  const { brand, session, navigation } = await requireBrandSection(
    slug,
    feature === "questions" ? "knowledge" : "imports",
  );
  const user = session.appUser;
  if (
    !brand.workspace ||
    !brand.organizationId ||
    navigation.audience !== "team" ||
    user.userType !== "noisia_internal" ||
    !canApproveAnalysis(user.primaryRole) ||
    !(await featureEnabled(feature, brand.organizationId))
  )
    return;
  const scope = {
    team: true,
    actor: user.id,
    workspace: brand.workspace.id,
    organization: brand.organizationId,
    brand: brand.id,
  };
  if (feature === "questions") {
    const s = { ...scope, skill: "questions" as const };
    const pause = await clientPause(pool, s);
    if (pause) return { pause, run: () => clientPause(pool, s, pause) };
    return;
  }
  const pending = await pendingSourceApproval(pool, scope.workspace, user.id);
  if (!pending || pending.brand_id !== scope.brand) return;
  const pause = await sourcePause(scope, pending.engagement_id, pending.revision);
  if (pause)
    return {
      pause,
      run: () =>
        retryApprovedSourcesV1({
          ...pending,
          database: pool,
          actor_user_id: user.id,
          prepareSources: prepareApprovedSources,
          proposeSources: (input) => proposeApprovedSources(input, pause),
        }),
    };
}

// Only the exact pause shown on this page may be released. Resolve access
// again on submit and never pass a session handle to a client component.
export async function AgentContinuation({ slug, feature }: { slug: string; feature: Feature }) {
  const observed = await current(slug, feature).catch(() => undefined);
  if (!observed) return null;
  const { pause: expected } = observed;
  async function resume() {
    "use server";
    const next = await current(slug, feature);
    if (!next || next.pause !== expected) return false;
    await next.run();
    const remaining = await current(slug, feature);
    if (remaining?.pause === expected) return false;
    return true;
  }
  return <ContinueAgentNotice key={digest(expected)} feature={feature} resume={resume} />;
}

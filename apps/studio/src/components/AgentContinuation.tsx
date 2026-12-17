import {UiMessage} from "./ContinueAgentNotice";
import { digest } from "@/lib/agent-tools/contract";
import { sourceApprovalForDisplay, retryApprovedSourcesV1 } from "@noisia/db";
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
import { managedSettings } from "@/lib/agent-tools/managed-transport";
import { sourcePause } from "@/lib/agent-tools/brand-skills";
import { SourceProgress, ContinueAgentNotice } from "./ContinueAgentNotice";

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
  const cents = managedSettings(feature === "questions" ? "cliente" : "fuentes").cents;
  if (feature === "questions") {
    const s = { ...scope, skill: "questions" as const };
    const pause = await clientPause(pool, s);
    if (pause) return { pause, cents, run: () => clientPause(pool, s, pause) };
    return;
  }
  const pending = await sourceApprovalForDisplay(pool, scope.workspace, user.id);
  if (!pending || pending.brand_id !== scope.brand) return;
  const pause = await sourcePause(scope, pending.engagement_id, pending.revision);
  if (typeof pause==="object") return pause;
  if (pending.ready) return;
  if (pause)
    return {
      pause,
      cents,
      run: () =>
        retryApprovedSourcesV1({
          ...pending,
          database: pool,
          actor_user_id: user.id,
          prepareSources: prepareApprovedSources,
          proposeSources: (input) => proposeApprovedSources(input, pause),
        }),
    };
  // The page may win the race with after(). Poll only while this exact
  // approval has no result. Never enqueue paid work from a read.
  return { waiting: true as const, engagement: pending.engagement_id, revision: pending.revision };
}

// Only the exact pause shown on this page may be released. Resolve access
// again on submit and never pass a session handle to a client component.
export async function AgentContinuation({ slug, feature }: { slug: string; feature: Feature }) {
  const observed = await current(slug, feature).catch(() => undefined);
  if (!observed) return null;
  if ("prose" in observed) return observed.prose?<UiMessage author="agent">{observed.prose}</UiMessage>:null;
  if ("waiting" in observed) {
    const { engagement, revision } = observed;
    async function changed() {
      "use server";
      const next = await current(slug, "connectors");
      return !next || !("waiting" in next) || next.engagement !== engagement || next.revision !== revision;
    }
    return <SourceProgress changed={changed} />;
  }
  const { pause: expected, cents } = observed;
  async function resume() {
    "use server";
    const next = await current(slug, feature);
    if (!next || !("pause" in next) || next.cents !== cents || next.pause !== expected) return false;
    await next.run();
    const remaining = await current(slug, feature);
    if (remaining && "pause" in remaining) return remaining.pause === expected ? false : { refresh: true as const };
    return remaining && "prose" in remaining && remaining.prose ? { prose: remaining.prose } : true;
  }
  return <ContinueAgentNotice key={digest(expected)} retry={expected.startsWith("retry:")} feature={feature} resume={resume} />;
}

import Link from "next/link";
import { ArrowLeft, Buildings } from "@phosphor-icons/react/dist/ssr";
import { BrandOnboardingError, listOpenBrandOnboardingConversationsV1 } from "@noisia/db";
import { getTranslations } from "next-intl/server";

import StudioNewBrandPage from "@/app/studio/brands/new/page";
import { AdminWorkspaceHeader } from "@/components/admin/AdminWorkspacePrimitives";
import { OnboardingConversation } from "@/components/onboarding/OnboardingConversation";
import { OnboardingEntry } from "@/components/onboarding/OnboardingEntry";
import { requireTeamUser } from "@/lib/auth/app-guards";
import { listOrganizationsForPicker } from "@/lib/data/team";
import { pool } from "@/lib/db";
import { APP_NEW_BRAND_PATH } from "@/lib/navigation/app-navigation";
import { readWholeOnboardingConversation } from "@/lib/onboarding/conversation-service";
import { isConversationalOnboardingEnabled, onboardingDeps } from "@/lib/onboarding/onboarding-api";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu;
const CLASSIC = `${APP_NEW_BRAND_PATH}?classic=1`;

/**
 * Lives outside `/brands/…` on purpose: every word under it is a brand's
 * address, and a brand may well be called "new".
 *
 * With the conversation switched on, a brand is created in a conversation: `?c=<id>` opens one, and without it the
 * page offers to start one or to go back to one left open. The creation form is still there at `?classic=1`.
 * Switched off, this page is the creation form, as before.
 */
export default async function NewBrandPage({ searchParams }: { searchParams: Promise<{ c?: string; classic?: string }> }) {
  const session = await requireTeamUser(APP_NEW_BRAND_PATH);
  const query = await searchParams;
  if (!isConversationalOnboardingEnabled() || query.classic === "1") return StudioNewBrandPage();

  const actor = { actor_user_id: session.appUser.id };
  const tBrandOs = await getTranslations("BrandOs");
  // A conversation that is not this person's to open answers like one that does not exist, and the page says so.
  const opened = typeof query.c === "string" && UUID.test(query.c)
    ? await readWholeOnboardingConversation({ ...actor, conversation_id: query.c.toLowerCase() }, onboardingDeps(session.appUser))
      .catch((error: unknown) => { if (error instanceof BrandOnboardingError && [403, 404].includes(error.status)) return null; throw error; })
    : null;

  return (
    <div className="admin-workspace-page admin-workspace-page--form">
      <AdminWorkspaceHeader
        actions={<Link className="admin-button" href="/brands" prefetch={false}><ArrowLeft aria-hidden size={14} />{tBrandOs("new.back")}</Link>}
        // The conversation says what this page is for in its first line: the header is the title and the way back.
        eyebrow={null}
        icon={<Buildings aria-hidden size={21} weight="fill" />}
        subtitle={null}
        title={tBrandOs("new.title")}
      />
      {opened
        ? <OnboardingConversation key={opened.conversation.id} classicHref={CLASSIC}
            initial={{ conversation: opened.conversation, events: opened.events }}
            organizationNames={(await listOrganizationsForPicker()).map(organization => organization.name ?? organization.legalName)} />
        : <OnboardingEntry classicHref={CLASSIC} path={APP_NEW_BRAND_PATH} notice={query.c ? "not_found" : null}
            open={await listOpenBrandOnboardingConversationsV1({ database: pool, ...actor })} />}
    </div>
  );
}

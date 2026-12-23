import { UiPage } from "@/components/ui/primitives/surfaces";
import { UiLinkButton } from "@/components/ui/UiButton";
import { BrandOnboardingError, listOpenBrandOnboardingConversationsV1 } from "@noisia/db";
import { getTranslations } from "next-intl/server";

import { notFound } from "next/navigation";
import { OnboardingConversation } from "@/components/onboarding/OnboardingConversation";
import { OnboardingEntry } from "@/components/onboarding/OnboardingEntry";
import { ClientBrandConversation } from "@/components/onboarding/ClientBrandConversation";
import { loadClientBrandCreationContextV1 } from "@/lib/auth/client-brand-self-service-server";
import { requireAppUser, requireTeamUser } from "@/lib/auth/app-guards";
import { listOrganizationsForPicker } from "@/lib/data/team";
import { pool } from "@/lib/db";
import { APP_NEW_BRAND_PATH } from "@/lib/navigation/app-navigation";
import { readWholeOnboardingConversation } from "@/lib/onboarding/conversation-service";
import { agentEnabled, isConversationalOnboardingEnabled, onboardingDeps } from "@/lib/onboarding/onboarding-api";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu;
export default async function NewBrandPage({
  searchParams,
}: {
  searchParams: Promise<{ c?: string; }>;
}) {
  const session = await requireAppUser(APP_NEW_BRAND_PATH);
  const query = await searchParams;
  if (!isConversationalOnboardingEnabled()) notFound();

  const tBrandOs = await getTranslations("BrandOs");
  if (session.appUser.userType === "client") {
    const context = await loadClientBrandCreationContextV1(session.appUser);
    if (!context || query.c !== undefined) notFound();
    return <UiPage measure="conversation" title={tBrandOs("new.title")}
      actions={<UiLinkButton href="/brands">{tBrandOs("new.back")}</UiLinkButton>}>
      <ClientBrandConversation organization={context.organizationName}/>
    </UiPage>;
  }
  await requireTeamUser(APP_NEW_BRAND_PATH);
  const actor = { actor_user_id: session.appUser.id };
  // A conversation that is not this person's to open answers like one that does not exist, and the page says so.
  const opened = typeof query.c === "string" && UUID.test(query.c)
    ? await readWholeOnboardingConversation({ ...actor, conversation_id: query.c.toLowerCase() }, onboardingDeps(session.appUser))
      .catch((error: unknown) => { if (error instanceof BrandOnboardingError && [403, 404].includes(error.status)) return null; throw error; })
    : null;

  const managed = opened?.conversation.status==="open" ? await agentEnabled(session.appUser.id,opened.conversation.id) : false;
  return (
    <UiPage measure={opened ? "conversation" : "form"}
      title={tBrandOs("new.title")}
      actions={<UiLinkButton href="/brands">{tBrandOs("new.back")}</UiLinkButton>}
    >
      {opened ? (
        <OnboardingConversation agent={managed} key={opened.conversation.id}
            initial={{ conversation: opened.conversation, events: opened.events.map(event => { const payload={...event.payload}; delete payload.estimated_micro_usd; delete payload.cost_micro_usd; return {...event,payload}; }) }}
            organizationNames={(await listOrganizationsForPicker()).map(organization => organization.name ?? organization.legalName)} />
      ) : (
        <OnboardingEntry now={Date.now()} path={APP_NEW_BRAND_PATH} notice={query.c ? "not_found" : null}
            open={await listOpenBrandOnboardingConversationsV1({ database: pool, ...actor })} />
      )}
    </UiPage>
  );
}

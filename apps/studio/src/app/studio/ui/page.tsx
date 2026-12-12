import { UiGallery } from "@/components/ui/UiGallery";
import { requireStudioUser } from "@/lib/auth/guards";

export const dynamic = "force-dynamic";

/**
 * The interface system's page: every component in every state, and what is still to be chosen about its look.
 * For the team only. It draws nothing of any brand.
 */
export default async function UiSystemPage() {
  await requireStudioUser("/studio/ui");
  return <UiGallery />;
}

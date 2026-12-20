import { requireTeamUser } from "@/lib/auth/app-guards";
import { StudyPageGallery } from "@/components/ui/UiStudyPage";

export const dynamic = "force-dynamic";

export default async function StudyExamplePage() {
  await requireTeamUser("/ui/study-page");
  return <StudyPageGallery/>;
}

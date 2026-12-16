import {requireTeamUser} from "@/lib/auth/app-guards";
import {StudyExample} from "@/components/ui/StudyExample";

export const dynamic = "force-dynamic";
export default async function StudyPage(){
  await requireTeamUser("/ui/study");
  return <StudyExample/>;
}

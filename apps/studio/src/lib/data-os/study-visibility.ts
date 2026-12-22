import { previewRequested } from "../navigation/listening-preview";

export function teamStudyRead(request: Request, workspace: string, team: boolean) {
  return team && !previewRequested(request, workspace);
}

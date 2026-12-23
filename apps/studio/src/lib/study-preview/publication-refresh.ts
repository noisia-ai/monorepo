import type { StudyCommand } from "./publication";

export async function refreshPublication<T>(
  act: (request: StudyCommand) => Promise<T | null>,
  selected?: string
) {
  // The chat reports both publication and withdrawal as publication changes.
  // After withdrawal only the draft of this same study can keep the conversation open.
  const reader = await act({ op: "publication", publicationStudy: selected });
  if (reader !== null || !selected) return reader;
  return act({ op: "select", study: selected });
}

export function canOpenStudyChat(team:boolean, view:{kind:string;studies?:readonly {published:boolean}[]}) {
  if (!team) return view.kind === "reader" || view.kind === "spec";
  // Unpublished drafts must not prevent the team from starting another study.
  return view.kind !== "catalog" || !view.studies?.some(study => study.published);
}

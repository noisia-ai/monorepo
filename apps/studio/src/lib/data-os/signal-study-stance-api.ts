import { z } from "zod";

/** The two ways a brand's subject is talked about, as the study settings store them. */
export const STUDY_STANCE_KINDS_V1 = ["consumption", "position"] as const;
export type StudyStanceKindV1 = typeof STUDY_STANCE_KINDS_V1[number];

/** What the screen sends when a person says how the brand's subject is talked about. Who says it is never in the body. */
export const studyStanceInputSchemaV1 = z.object({ stance_kind: z.enum(STUDY_STANCE_KINDS_V1) }).strict();

export type StudyStanceStateV1 = {
  contract_version: "signal-study-stance-v1"; workspace_id: string; stance_kind: StudyStanceKindV1;
  provenance: "agent" | "human" | null; updated_at: string | null;
};

/** Who said how the brand is talked about, in the words of the screen: nobody, the agent that read the brief, or a person. */
export function studyStanceNoteKeyV1(provenance: "agent" | "human" | null | undefined): "note.unset" | "note.agent" | "note.human" {
  return provenance === "human" ? "note.human" : provenance === "agent" ? "note.agent" : "note.unset";
}

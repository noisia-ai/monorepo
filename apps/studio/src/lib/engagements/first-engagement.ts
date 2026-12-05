import type { BriefAnswers } from "@/lib/engagements/brief-template-types";

/**
 * The first engagement of a brand, as the form that creates the brand holds
 * it: its type and name, the answers of its brief a person accepted from a
 * call, and the call and the agent's reading they came from. Plain data: this
 * file runs in the browser.
 */

/** The kinds a brief exists for, in the order the form offers them. A test keeps this equal to the templates. */
export const FIRST_ENGAGEMENT_KINDS = ["brand_study", "brand_report", "political_study", "political_report"] as const;

export type FirstEngagement = {
  /** The fields whose answer is exactly what the agent proposed. The server checks this again against the stored proposal. */
  agent_fields: string[];
  answers: BriefAnswers;
  kind: string;
  run_id: string | null;
  title: string;
  transcript_id: string | null;
};

export const emptyFirstEngagement = (kind: string = FIRST_ENGAGEMENT_KINDS[0]): FirstEngagement =>
  ({ kind, title: "", answers: {}, agent_fields: [], transcript_id: null, run_id: null });

export type FirstEngagementIntake = {
  engagement: { agent_fields: string[]; answers: BriefAnswers; kind: string; title: string };
  run_id?: string;
  transcript_id?: string;
};

/**
 * What the creation request carries for the first engagement, or nothing.
 * Without a name there is no engagement; but a call that was uploaded, or
 * answers that were accepted, are not dropped in silence: a name is asked for.
 */
export function firstEngagementIntake(value: FirstEngagement): { error: "title_required" } | { intake: FirstEngagementIntake | undefined } {
  const title = value.title.trim(), read = Boolean(value.transcript_id && value.run_id);
  if (!title) return value.transcript_id || Object.keys(value.answers).length > 0 ? { error: "title_required" } : { intake: undefined };
  return {
    intake: {
      engagement: { kind: value.kind, title, answers: value.answers, agent_fields: read ? value.agent_fields : [] },
      // The call is tied to the brand whether or not the agent read it. A reading only travels with its call.
      ...(value.transcript_id ? { transcript_id: value.transcript_id } : {}),
      ...(read ? { run_id: value.run_id! } : {})
    }
  };
}

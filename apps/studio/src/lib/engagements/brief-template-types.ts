/** What the brief card says almost always arrives empty. Every template covers all five. */
export type BriefGap = "paid_or_free" | "exclusions" | "low_volume" | "universe" | "closed_date";

export type BriefField = {
  /** One of the five gaps this field closes, if any. */
  gap?: BriefGap;
  /** Whether the message files carry a help line for it. */
  help?: true;
  key: string;
  /** `text`: free text. `single`: one option. `multi`: any number of options. */
  kind: "text" | "single" | "multi";
  /** Height of the text box, in lines. */
  lines?: number;
  options?: readonly string[];
};

export type BriefSection = {
  fields: readonly BriefField[];
  /** Filled in by the Noisia team after the workshop, not by the client. */
  internal?: true;
  intro?: true;
  key: string;
};

export type BriefTemplate = {
  key: "brand_study" | "brand_report" | "political_study" | "political_report";
  sections: readonly BriefSection[];
  version: number;
};

export type BriefAnswers = Record<string, string | string[]>;

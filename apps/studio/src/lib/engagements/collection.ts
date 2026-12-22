import { BRIEF_TEMPLATES } from "./brief-templates";
import { briefNetworks, briefWindows } from "@noisia/db/brief-collection";
import type { BriefSection, BriefTemplate } from "./brief-template-types";
export const listeningSection: BriefSection = {
  key: "collection",
  intro: true,
  fields: [
    { key: "history_months", kind: "single", options: briefWindows },
    { key: "networks", kind: "multi", options: briefNetworks },
    { key: "comments", kind: "single", options: ["no", "yes"], help: true },
    { key: "top_posts", kind: "text", lines: 1, help: true },
    { key: "comments_per_post", kind: "text", lines: 1, help: true },
    { key: "keywords", kind: "text", lines: 4, help: true },
  ],
};
export function chatTemplate(t: BriefTemplate): BriefTemplate {
  return {
    ...t,
    version: 2,
    sections: [
      ...t.sections.filter((s) => !s.internal),
      listeningSection,
      ...t.sections.filter((s) => s.internal),
    ],
  };
}
export function publicBrief(t: BriefTemplate): BriefTemplate {
  return { ...t, sections: t.sections.filter((s) => !s.internal) };
}
export function publicFields(kind: string) {
  const template = BRIEF_TEMPLATES.find((t) => t.key === kind);
  return template
    ? publicBrief(chatTemplate(template)).sections.flatMap((s) => s.fields.map((f) => f.key))
    : [];
}

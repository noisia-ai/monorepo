import { createHash } from "node:crypto";
import type { SignalListeningMapV1 } from "./signal-listening-edits";

/** Stable links within one workspace. Resolution always follows database authorization. */
export function mapHandle(workspace: string, kind: "t" | "g" | "m", key: string) {
  return kind + createHash("sha256").update([workspace.toLowerCase(), kind, key].join(":")).digest("hex").slice(0, 32);
}

type Words = { es: string; en: string };
const identifier = /\b[a-z0-9]+(?:_[a-z0-9]+)+\b/giu;
function clean(text: string, references?: Set<string>, keys?: Set<string>) {
  const record = (key: string) => {
    if (keys?.has(key)) references?.add(key);
    return "";
  };
  return text.replace(/\([^()]*\)/gu, group => {
    const see = group.match(/^\(\s*(?:ver|see|véase|cf\.?)\s+([a-z0-9_]+)\s*\)$/iu);
    if (see) return record(see[1]!);
    const matches = group.match(identifier);
    matches?.forEach(record);
    return matches ? "" : group;
  }).replace(identifier, record).replace(/\s+([.,;:])/gu, "$1").replace(/\s+/gu, " ").trim();
}
export const listeningWords = (name: Words) => ({ en: clean(name.en), es: clean(name.es) });

/** Explicit allow-list, including the localized text. Never forward the original catalog or run metadata. */
export function listeningMapForReaderV1(map: SignalListeningMapV1, team: boolean) {
  const ref = (key: string) => mapHandle(map.workspace_id, "t", key);
  const targets = new Map(map.themes.flatMap(group => group.topics.flatMap(topic =>
    [topic.topic_key, ...topic.merged_from].map(key => [key, topic.topic_key] as const))));
  const keys = new Set(targets.keys());
  const map_status=map.cycle_id!==null ? "ready" as const :
    map.map_status==="stopped" || map.map_status==="preparing" ? map.map_status : "none" as const;
  return { map_status, reviewed: map.cycle_id !== null, can_edit: map.can_edit, themes: map.themes.map(group => ({
    theme_key: group.theme_key ? mapHandle(map.workspace_id, "g", group.theme_key) : null,
    name: group.name && listeningWords(group.name),
    topics: group.topics.map(topic => {
      const describe = (value: string) => {
        const links = new Set<string>();
        const text = clean(value, links, keys);
        return { text, refs: [...new Set([...links].map(key => targets.get(key)!))].filter(key => key !== topic.topic_key).map(ref) };
      };
      const en = describe(topic.definition.en), es = describe(topic.definition.es);
      return {
        topic_key: ref(topic.topic_key), name: listeningWords(topic.name), definition: { en: en.text, es: es.text },
        references: { en: en.refs, es: es.refs }, domain: topic.domain, mentions: topic.mentions,
        out_of_subject: topic.out_of_subject && { by: topic.out_of_subject.by,
          reason: team && topic.out_of_subject.reason ? clean(topic.out_of_subject.reason) : null },
        ...(team ? { probable_mentions: topic.probable_mentions, under_floor: topic.under_floor } : {})
      };
    })
  })) };
}
export type ListeningMapView = ReturnType<typeof listeningMapForReaderV1>;

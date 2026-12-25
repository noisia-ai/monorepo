import type { Pool } from "pg";
import {
  signalCategoryLeavingDigestV1, SIGNAL_CATEGORY_UNKNOWN_FLAG_SHARE_V1,
  signalStudyCutRulesV1, type SignalStudyTemplateV1, type SignalCategoryBaseV1
} from "@noisia/query-engine";
import {
  SIGNAL_MENTION_CATEGORY_FOCUS_SHOWN_V1, SIGNAL_MENTION_FOCUS_RULE_V1,
  signalMentionKeptConditionSqlV1, signalMentionNamesCategoryJoinSqlV1
} from "./signal-mention-attributes-store";

export const studyFocus = {
  studio_focus: SIGNAL_MENTION_FOCUS_RULE_V1,
  labels: [...SIGNAL_MENTION_CATEGORY_FOCUS_SHOWN_V1]
};

// Both the chat's attempt identity and the worker must use exactly the same population.
// A custom lexicon broadens the candidates, but the screen rule still applies.
export function studyPopulationCut(rules: SignalStudyTemplateV1["rules"]["cut"], ownLexicon: boolean) {
  return { ...signalStudyCutRulesV1(rules, ownLexicon),
    base: "category_not_passing" as const, studio_focus: studyFocus.studio_focus };
}

// Only these editorial preferences are independent of the measured population.
export const studyPopulationSql = "(s.cut - 'language' - 'quote_countries')";

// Read the screen projection only for the study's own map. While a projection is
// absent or on a different map, use the same attributes and naming rule as Studio.
export async function studioStudyBase(db: Pick<Pool, "query">, workspace: string, map: string): Promise<SignalCategoryBaseV1> {
  const named = signalMentionNamesCategoryJoinSqlV1({ workspace: "$1", root: "item.root_id" });
  const condition = signalMentionKeptConditionSqlV1({ country: "NULL", category_focus: "focus", names_category: "names" },
    { category_focus: studyFocus.labels });
  const result = await db.query<{ focus: string; kept: boolean; roots: number; leaving: string[] | null }>(`
    WITH labels AS (
      SELECT item.root_id, COALESCE(r.category_focus, attr.category_focus, 'undetermined') focus,
        COALESCE(r.names_category, ${named.names}) names
      FROM signal_mass_labeling_items item
      LEFT JOIN signal_studio_maps sm ON sm.workspace_id=item.workspace_id AND sm.map_id=item.map_id
      LEFT JOIN signal_studio_roots r ON r.workspace_id=sm.workspace_id AND r.root_id=item.root_id
      LEFT JOIN signal_mass_labeling_root_attributes attr ON r.root_id IS NULL
        AND attr.workspace_id=item.workspace_id AND attr.map_id=item.map_id AND attr.root_id=item.root_id
      ${named.join}
      WHERE item.workspace_id=$1 AND item.map_id=$2
    ), decisions AS (SELECT root_id, focus, ${condition ?? "TRUE"} AS kept FROM labels)
    SELECT focus, kept, count(*)::int roots, array_agg(root_id) FILTER (WHERE NOT kept) leaving
    FROM decisions GROUP BY focus, kept`, [workspace, map]);
  const leaving_roots = result.rows.flatMap(row => row.leaving ?? []).sort();
  const total = (focus?: string, kept?: boolean) => result.rows.reduce((sum, row) =>
    (!focus || row.focus === focus) && (kept === undefined || row.kept === kept) ? sum + row.roots : sum, 0);
  const base_roots = total(undefined, true), unknown_roots = total("undetermined", true);
  const unknown_share = base_roots ? unknown_roots / base_roots : null;
  return { contract_version: "signal-category-base-v1", leaving_roots, universe: {
    base: "category_not_passing", exclusion: {}, exclusion_skipped: {}, activation_digest: null,
    category_roots: total(), about_roots: total("about"), passing_roots: total("passing"),
    other_sense_roots: total("other_sense"), unknown_roots, unknown_share, base_roots,
    unknown_flag: unknown_share !== null && unknown_share > SIGNAL_CATEGORY_UNKNOWN_FLAG_SHARE_V1,
    unsure_roots: 0, stale_roots: 0, near_line: { within: 0, roots: 0 },
    leaving_digest: signalCategoryLeavingDigestV1(leaving_roots)
  } };
}

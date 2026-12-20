import type { SignalStudyAxesV1, SignalStudyTemplateV1, studySubjects } from "@noisia/query-engine";

const empty = () => ({ mentions: 0, trigger: 0, barrier: 0, tension: 0 });
function add(counts: ReturnType<typeof empty>, direction: string) {
  if (direction !== "trigger" && direction !== "barrier" && direction !== "mixed") return;
  counts.mentions++;
  counts[direction === "mixed" ? "tension" : direction]++;
}

/** Each column has its own directed denominator, including unassigned roots.
 * A category or alternative is never silently attributed to the own brand. */
export function subjectMatrix(subjects: ReturnType<typeof studySubjects>,
  rows: { root_id: string; subject_key?: string }[], axes: Map<string, SignalStudyAxesV1>) {
  const byRoot = new Map<string, string>();
  const totals = new Map(subjects.map(s => [s.key, 0]));
  for (const { root_id, subject_key } of rows) {
    const a = axes.get(root_id);
    if (!subject_key || !totals.has(subject_key) || byRoot.has(root_id) || !a || a.direction === "none" ||
      (a.aggregate !== "subject" && a.aggregate !== "competitor")) continue;
    byRoot.set(root_id, subject_key);
    totals.set(subject_key, totals.get(subject_key)! + 1);
  }
  return (roots: string[]) => {
    const cells = Object.fromEntries(subjects.map(s => [s.key, { ...empty(), share_of_directed: 0 }]));
    for (const root of new Set(roots)) {
      const key = byRoot.get(root);
      if (key) add(cells[key]!, axes.get(root)!.direction);
    }
    for (const [key, total] of totals) if (total) cells[key]!.share_of_directed = cells[key]!.mentions / total;
    return cells;
  };
}

// Start from all directed subject roots, including those with no motive.
// The six topics displayed beside a motive are a separate calculation.
export function topicDirection(subjectRoots: Set<string>, topics: Map<string, string[]>, axes: Map<string, SignalStudyAxesV1>,
  rule: NonNullable<SignalStudyTemplateV1["topic_direction"]>, position: boolean) {
  const counts = new Map<string, ReturnType<typeof empty>>();
  for (const root of subjectRoots) {
    const a = axes.get(root);
    if (!a || a.aggregate !== "subject" || a.direction === "none") continue;
    for (const key of new Set(topics.get(root))) {
      const row = counts.get(key) ?? empty();
      add(row, a.direction);
      counts.set(key, row);
    }
  }
  const verbs = position ? rule.position : rule.consumption;
  return [...counts].filter(([, c]) => c.mentions >= rule.min_mentions)
    .map(([topic_key, count]) => ({ topic_key, ...count, verbs }))
    .sort((a, b) => b.mentions - a.mentions || a.topic_key.localeCompare(b.topic_key));
}

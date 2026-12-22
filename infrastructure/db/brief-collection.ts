// Shared by the versioned form and the approval handoff. The connector
// resolves provider availability independently of this request.
export const briefNetworks = [
  "tiktok",
  "x",
  "instagram",
  "facebook",
  "youtube",
  "news",
  "google_maps",
] as const;
export const briefWindows = ["m1", "m3", "m12", "m24"] as const;
export const collectionDefaults = () => ({
  history_months: ["m3"],
  networks: [...briefNetworks],
  comments: ["no"],
});
export function briefCollection(answers: Record<string, unknown>) {
  const invalid = (): never => {
    throw Error("invalid_collection");
  };
  const pick = (v: unknown, allowed: readonly string[], one = true): string[] => {
    if (
      !Array.isArray(v) ||
      !v.length ||
      (one && v.length !== 1) ||
      v.some((item) => !allowed.includes(item)) ||
      new Set(v).size !== v.length
    )
      invalid();
    return v as string[];
  };
  // Comments can multiply the volume by thousands: bound each side of the request.
  const count = (v: unknown, max: number) =>
    typeof v === "string" && /^[1-9]\d{0,3}$/u.test(v) && Number(v) <= max ? Number(v) : invalid();
  const values = { ...collectionDefaults(), ...answers };
  const comments = pick(values.comments, ["yes", "no"])[0] === "yes";
  const keywords = answers.keywords ?? "";
  if (typeof keywords !== "string") return invalid();
  const terms = Array.from(
    new Set(
      keywords
        .split(/[\n,]+/u)
        .map((x) => x.trim())
        .filter(Boolean),
    ),
  );
  if (terms.length > 100 || terms.some((x) => x.length > 120)) invalid();
  return {
    history_months: Number(pick(values.history_months, briefWindows)[0]!.slice(1)),
    networks: pick(values.networks, briefNetworks, false),
    comments: comments
      ? { top_posts: count(answers.top_posts, 50), comments_per_post: count(answers.comments_per_post, 500) }
      : false,
    keywords: terms,
  };
}

import type { Pool } from "pg";
import * as comments from "./signal-category-focus-comments";

type Database = Pick<Pool, "connect" | "query">;

// The comments reader has one static page query shared by estimate and
// dispatch. Bind that relation for the statement only. All authorization,
// receipts, connection settings and other SQL stay with the original pool.
export function withMapComments(database: Database): Database {
  const query = ((text: string, ...args: unknown[]) => Reflect.apply(database.query, database, [
    text === comments.SIGNAL_CATEGORY_FOCUS_COMMENTS_SQL_V1
      ? `WITH signal_mass_labeling_items AS NOT MATERIALIZED (SELECT * FROM signal_map_items_v1) ${text}`
      : text, ...args,
  ])) as Pool["query"];
  return { connect: database.connect.bind(database), query };
}

export function createSignalCategoryFocusCommentsSourceV1(
  database: Database, run: Parameters<typeof comments.createSignalCategoryFocusCommentsSourceV1>[1],
) {
  return comments.createSignalCategoryFocusCommentsSourceV1(withMapComments(database), run);
}

export function estimateSignalCategoryFocusCommentsV1(
  args: Parameters<typeof comments.estimateSignalCategoryFocusCommentsV1>[0],
) {
  return comments.estimateSignalCategoryFocusCommentsV1({ ...args, database: withMapComments(args.database) });
}

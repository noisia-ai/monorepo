import { runMonthlyCutBackfill as persist, type RunMonthlyCutBackfillArgs } from "@noisia/db/studio-monthly-cut";

export {
  type MonthlyCutClassificationInput,
  type MonthlyCutClassifiedGroup,
  type MonthlyCutBackfillResult,
  type RunMonthlyCutBackfillArgs,
  classifyMonthlyCutMentions
} from "@noisia/db/studio-monthly-cut";

export async function runMonthlyCutBackfill(args: RunMonthlyCutBackfillArgs) {
  const { pool } = await import("@/lib/db");
  return persist(pool, args);
}

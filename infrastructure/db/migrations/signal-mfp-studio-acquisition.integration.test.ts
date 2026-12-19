import test from "node:test";
import { acquisitionFile, withStudioDatabases } from "./studio-postgres.fixture";

test("Studio enforces acquisition review on the full migration history", {
  skip: process.env.NOISIA_MFP_PG_CI !== "true",
}, async () => {
  await withStudioDatabases(async ({create, run}) => {
    const target = await create("noisia_migration_smoke");
    run(acquisitionFile, target, {
      NOISIA_SIGNAL_ACQUISITION_PLAN_INTEGRATION_URL: target,
      NOISIA_SIGNAL_ACQUISITION_PLAN_INTEGRATION_APPROVED: "true",
    });
  });
});

// The migrated-schema job of CI runs the tests named `signal-mfp-*.integration.test.ts`.
// This file only brings the brand engagement test into that pattern, so it runs
// against a real migrated PostgreSQL today. Delete it once the workflow has its
// own step for `brand-*.integration.test.ts`.
import "./brand-engagements.integration.test";

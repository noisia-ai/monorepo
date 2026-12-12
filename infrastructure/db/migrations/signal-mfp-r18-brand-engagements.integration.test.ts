// TEMPORARY BRIDGE. Remove with NOI-151.
//
// Why it exists: the migrated-schema job of CI only runs the tests named
// `signal-mfp-*.integration.test.ts`, and it is the only disposable PostgreSQL
// the project has. Giving the brand tests their own step means changing the
// workflow, which is NOI-151. Until then this file only brings the brand
// engagement test into the pattern the job already runs.
//
// The real tests are `brand-engagements.integration.test.ts`,
// `brand-intake-agent.integration.test.ts`,
// `brand-call-transcripts.integration.test.ts`,
// `brand-client-access.integration.test.ts` and
// `brand-onboarding-conversations.integration.test.ts`. They run only with the flag
// the job sets (`NOISIA_MFP_PG_CI`) and refuse any database that is not on
// the local machine.
import "./brand-engagements.integration.test";
import "./brand-intake-agent.integration.test";
import "./brand-call-transcripts.integration.test";
import "./brand-client-access.integration.test";
import "./brand-onboarding-conversations.integration.test";

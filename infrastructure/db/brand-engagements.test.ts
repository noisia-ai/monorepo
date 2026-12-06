import assert from "node:assert/strict";
import test from "node:test";

import { BrandEngagementError, brandBriefContentDigestV1, brandBriefRevisionForStudyV1, normalizeBrandBriefContentV1 } from "./brand-engagements";

const invalid = (work: () => unknown) => assert.throws(work, (error: unknown) =>
  error instanceof BrandEngagementError && error.code === "engagement_brief_invalid" && error.status === 422);

test("empty answers are dropped and text is trimmed", () => {
  const { answers } = normalizeBrandBriefContentV1({ answers: {
    business_question: "  What makes people try an air fryer?\r\nAnd what stops them?  ", competitors: "   ", formats: [], period: null
  } });
  assert.deepEqual(answers, { business_question: "What makes people try an air fryer?\nAnd what stops them?" });
});

test("ticked options are kept once and in a stable order", () => {
  const { answers } = normalizeBrandBriefContentV1({ answers: { formats: ["pptx", "pdf", "pptx"] } });
  assert.deepEqual(answers, { formats: ["pdf", "pptx"] });
});

test("a source is kept only for a field that has an answer", () => {
  const { field_sources } = normalizeBrandBriefContentV1({
    answers: { competitors: "Kitchen Co", period: "" },
    field_sources: {
      competitors: { by: "agent", quote: "  we mostly lose to Kitchen Co  ", verified: true, ignored: "x" },
      period: { by: "human" }
    }
  });
  assert.deepEqual(field_sources, { competitors: { by: "agent", quote: "we mostly lose to Kitchen Co", verified: true } });
});

test("malformed content is refused", () => {
  invalid(() => normalizeBrandBriefContentV1({ answers: null }));
  invalid(() => normalizeBrandBriefContentV1({ answers: [] }));
  invalid(() => normalizeBrandBriefContentV1({ answers: { "Bad Key": "x" } }));
  invalid(() => normalizeBrandBriefContentV1({ answers: { __proto__x: "x" } }));
  invalid(() => normalizeBrandBriefContentV1({ answers: { a: 3 } }));
  invalid(() => normalizeBrandBriefContentV1({ answers: { a: { nested: true } } }));
  invalid(() => normalizeBrandBriefContentV1({ answers: { a: ["Not A Key"] } }));
  invalid(() => normalizeBrandBriefContentV1({ answers: { a: "x".repeat(4001) } }));
  invalid(() => normalizeBrandBriefContentV1({ answers: { a: "x" }, field_sources: { a: { by: "robot" } } }));
  invalid(() => normalizeBrandBriefContentV1({ answers: { a: "x" }, field_sources: { a: { by: "agent", quote: "q".repeat(241) } } }));
  invalid(() => normalizeBrandBriefContentV1({ answers: { a: "x" }, field_sources: { a: { by: "agent", run_id: "not-a-uuid" } } }));
  invalid(() => normalizeBrandBriefContentV1({ answers: Object.fromEntries(Array.from({ length: 121 }, (_, i) => [`f${i}`, "x"])) }));
});

test("the digest does not depend on key order and changes with the content", () => {
  const base = { template_key: "brand_study", template_version: 1 };
  const one = brandBriefContentDigestV1({ ...base, answers: { a: "1", b: ["x", "y"] }, field_sources: { a: { by: "human" } } });
  const two = brandBriefContentDigestV1({ ...base, field_sources: { a: { by: "human" } }, answers: { b: ["x", "y"], a: "1" } });
  assert.equal(one, two);
  // Whatever else rides along on the object (who saved, the note, the revision) is not part of the brief.
  assert.equal(one, brandBriefContentDigestV1({ ...base, answers: { a: "1", b: ["x", "y"] }, field_sources: { a: { by: "human" } },
    note: "after the workshop", revision: 7, actor_user_id: "someone" } as Parameters<typeof brandBriefContentDigestV1>[0]));
  assert.match(one, /^sha256:[0-9a-f]{64}$/u);
  assert.notEqual(one, brandBriefContentDigestV1({ ...base, answers: { a: "2", b: ["x", "y"] }, field_sources: { a: { by: "human" } } }));
  assert.notEqual(one, brandBriefContentDigestV1({ ...base, template_version: 2, answers: { a: "1", b: ["x", "y"] }, field_sources: { a: { by: "human" } } }));
  assert.notEqual(one, brandBriefContentDigestV1({ ...base, answers: { a: "1", b: ["x", "y"] }, field_sources: { a: { by: "agent" } } }));
});

test("a study starts from the approved revision of a brief or from its latest one, approved or not; never from one in between or from an archived brief", () => {
  const approved = { status: "approved" as const, approved_revision: 2, revision: 4 };
  assert.equal(brandBriefRevisionForStudyV1(approved, 2), "ok");
  assert.equal(brandBriefRevisionForStudyV1(approved, 4), "ok", "the latest revision, not yet approved");
  assert.equal(brandBriefRevisionForStudyV1(approved, 3), "engagement_revision_conflict", "a revision nobody is looking at");
  assert.equal(brandBriefRevisionForStudyV1(approved, 5), "engagement_revision_conflict");
  const draft = { status: "draft" as const, approved_revision: null, revision: 1 };
  assert.equal(brandBriefRevisionForStudyV1(draft, 1), "ok", "the approval does not hold a study back");
  for (const revision of [0, -1, 1.5, Number.NaN]) assert.equal(brandBriefRevisionForStudyV1(draft, revision), "engagement_revision_conflict");
  assert.equal(brandBriefRevisionForStudyV1({ status: "archived" as const, approved_revision: 2, revision: 2 }, 2), "engagement_archived");
});


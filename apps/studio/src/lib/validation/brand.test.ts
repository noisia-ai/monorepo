import assert from "node:assert/strict";
import test from "node:test";
import { createBrandSchema, updateBrandSchema } from "./brand";
import { validationError } from "../api/responses";

const input = { organization_id: "10000000-0000-4000-8000-000000000001", name: "Synthetic Brand",
  slug: "synthetic-brand", timezone: "America/Mexico_City" };

test("Brand OS create and update reject malformed or unassigned countries with 422", async () => {
  for (const schema of [createBrandSchema, updateBrandSchema]) {
    for (const country of ["1X", "12", "M-", "419", "éX", "ZZ", "XX"]) {
      const parsed = schema.safeParse({ ...input, countries: [country] });
      assert.equal(parsed.success, false, country);
      if (parsed.success) assert.fail("invalid country was accepted");
      assert.equal(validationError(parsed.error).status, 422);
      assert.ok(parsed.error.issues.some(issue => issue.path.join(".") === "countries.0"));
    }
  }
});

test("Brand OS accepts ISO alpha-2 codes and keeps lowercase input normalization", () => {
  for (const schema of [createBrandSchema, updateBrandSchema]) {
    const parsed = schema.parse({ ...input, countries: ["mx", "JP", "br", "US", "GB", "PR"] });
    assert.deepEqual(parsed.countries, ["MX", "JP", "BR", "US", "GB", "PR"]);
  }
});

test("Global is the empty scope, never a synthetic country or an implicit market", async () => {
  const { brandResearchInputSchema } = await import("../data-os/brand-research");
  const { onboardingBrandCreationRequest } = await import("../onboarding/brand-payload");
  const { createOrganizationSchema } = await import("./team");
  const { buildAutomaticBrandContextText } = await import("../data-os/brand-automatic-knowledge");
  for (const schema of [createBrandSchema, updateBrandSchema]) {
    assert.deepEqual(schema.parse({ ...input, countries: [] }).countries, []);
    assert.deepEqual(schema.parse({ ...input, countries: ["cl", "CL", "PE"] }).countries, ["CL", "PE"]);
    assert.equal(schema.safeParse({ ...input, countries: ["GLOBAL"] }).success, false);
  }
  assert.deepEqual(createBrandSchema.parse(input).countries, []);
  assert.equal(updateBrandSchema.parse(input).countries, undefined);
  assert.equal(createOrganizationSchema.parse({ slug: "taller", legal_name: "Taller" }).hq_country, null);
  assert.deepEqual(onboardingBrandCreationRequest(input.organization_id, {}).countries, []);
  assert.deepEqual(brandResearchInputSchema.parse({ brand: "Taller", countries: [], industry: "Repair", subindustries: ["Bikes"] }).countries, []);
  assert.match(buildAutomaticBrandContextText({ name: "Taller", countries: [], aliases: [], competitors: [] }), /Mercados: Global/u);
});

test("Global study and theme keep an empty market list independently of timezone and HQ", async () => {
  const { createThemeSchema, createStudySchema } = await import("./brand");
  const { updateOrganizationSchema } = await import("./team");
  assert.equal(createBrandSchema.parse({ ...input, timezone: undefined }).timezone, "America/Mexico_City");
  assert.equal(updateOrganizationSchema.parse({ hq_country: null }).hq_country, null);
  assert.equal(updateOrganizationSchema.parse({ notes: "test" }).hq_country, undefined);
  const study = { ...input, brand_id: input.organization_id, methodology_id: input.organization_id, business_question: "How do preferences change?" };
  for (const schema of [createThemeSchema, createStudySchema]) {
    assert.deepEqual(schema.parse(study).geo_focus, []);
    assert.deepEqual(schema.parse({ ...study, geo_focus: [] }).geo_focus, []);
    assert.deepEqual(schema.parse({ ...study, geo_focus: ["br"] }).geo_focus, ["BR"]);
  }
});

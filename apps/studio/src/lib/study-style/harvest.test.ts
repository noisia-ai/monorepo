import assert from "node:assert/strict";
import { test } from "node:test";
import type { ReviewLayer } from "@noisia/db/study-book/style-harvest";
import type { Rule } from "../study-spec/theme";
import { syntheticResolvedPage } from "../study-spec/fixtures";
import { assertClientSafe } from "../study-spec/privacy";
import { resolvedPageSchema } from "../study-spec/resolved";
import { gatesFor } from "./gates";
import { groupCorrections, quarterlyReview } from "./harvest";
import { samplePage, previewSlides } from "./preview";
import { sealedAsset } from "./media";

test("corrections group only within scope and only explicit instructions suggest checks", () => {
  const reasons = [
    "Máximo de 9 láminas",
    " MÁXIMO  de ９ láminas! ",
    "Máximo de 9 láminas",
    "At least 3 sources",
    "Evita «ruido»",
    "No Noisia logo",
    "Cierre con recomendaciones",
    "At most 0 slides",
    "At least 13 sources",
    "Sin título",
    "¿Máximo de 12 láminas o más?",
  ];
  const groups = groupCorrections(
    reasons.map((reason, i) => ({
      reason,
      id: String(i),
      scope: i === 2 ? "este_estudio" : "desde_ahora",
      slide: "s03",
    })),
    "es-MX",
  );
  assert.equal(groups.length, reasons.length - 1);
  assert.deepEqual(groups[0]!.origins, ["0", "1"]);
  assert.equal(groups[0]!.rule.layer, "marca");
  assert.equal(groups[1]!.rule.layer, "estudio");
  assert.notEqual(groups[0]!.rule.id, groups[1]!.rule.id);
  assert.deepEqual(
    groups.map((g) => g.rule.check.gate ?? "prompt"),
    [
      "max_laminas",
      "max_laminas",
      "fuentes_minimas",
      "palabras_vetadas",
      "logo_noisia_ausente",
      "cierre_con_recomendaciones",
      "prompt",
      "prompt",
      "prompt",
      "prompt",
    ],
  );
  assert.deepEqual(groups[3]!.rule.check.params, { words: ["ruido"] });
  assert.equal(gatesFor(groups.map((g) => g.rule)).length, 0);
  assert.ok(groups.every((g) => g.rule.example));
});

test("quarterly review follows parent paths, skips locked overrides and ignores advice without hits", () => {
  const min: Rule = {
    layer: "organizacion",
    status: "aprobada",
    id: "few",
    text: "At least 12 slides",
    check: { kind: "limit", gate: "min_laminas", params: { min: 12 } },
  };
  const max: Rule = {
    ...min,
    id: "many",
    layer: "marca",
    text: "At most 10 slides",
    check: { kind: "limit", gate: "max_laminas", params: { max: 10 } },
  };
  const org: ReviewLayer = {
    scope: "organization",
    name: "Agencia Sintética",
    rules: [min, { ...min, check: { kind: "prompt" }, id: "advice" }],
    locks: [],
    organization_id: "a",
    brand_id: null,
    study_id: null,
    inactive: ["few", "advice"],
  };
  const brand: ReviewLayer = {
    ...org,
    scope: "brand",
    name: "Marca Sintética",
    brand_id: "b",
    rules: [max],
    inactive: [],
  };
  const report = quarterlyReview([org, brand, { ...brand, organization_id: "sibling", brand_id: "c" }]);
  assert.equal(report.inactive.length, 1);
  assert.equal(report.conflicts.length, 1);
  assert.equal(quarterlyReview([{ ...org, locks: ["rules"] }, brand]).conflicts.length, 0);
  const locked = { ...org, locks: ["rules.few"] };
  assert.equal(quarterlyReview([locked, brand]).conflicts.length, 1);
  assert.equal(quarterlyReview([locked, { ...brand, rules: [{ ...max, id: "few" }] }]).conflicts.length, 0);
  assert.equal(quarterlyReview([org, { ...brand, rules: [{ ...max, id: "few" }] }]).conflicts.length, 1);
  assert.equal(quarterlyReview([org, { ...brand, rules: [{ ...min, layer: "marca" }] }]).conflicts.length, 0);
});

test("three localized synthetic slides respect a white label with no private data", () => {
  const theme = { ...syntheticResolvedPage.theme, firma: "Agencia Sintética", logo: "ninguno" };
  for (const locale of ["en-US", "es-MX"]) {
    const page = resolvedPageSchema.parse(samplePage(theme, locale));
    assertClientSafe(page);
    assert.equal(page.language, locale);
    assert.deepEqual(
      page.slides.map((s) => s.blocks[0]?.component),
      ["cover", "chart", "closing"],
    );
    assert.doesNotMatch(JSON.stringify(page), /noisia/i);
    assert.match(JSON.stringify(page), /Marca Sintética/);
  }
  assert.equal(syntheticResolvedPage.slides.length, 12);
});
test(
  "approved artwork is sealed and accepted by the real slide renderer",
  { skip: !process.env.NOISIA_STUDY_BROWSER },
  async () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/></svg>';
    const logo = await sealedAsset("data:image/svg+xml;base64," + Buffer.from(svg).toString("base64"));
    assert.ok(logo);
    assert.match(logo, /^data:image\/png;base64,/);
    const images = await previewSlides({ ...syntheticResolvedPage.theme, logo, firma: "Agencia Sintética" }, "es-MX");
    assert.equal(images.length, 3);
    assert.ok(images.every((s) => s.startsWith("data:image/png;base64,")));
  },
);

test(
  "12 · wide wordmarks share artwork bytes without relaxing the document aspect ratio",
  { skip: !process.env.NOISIA_STUDY_BROWSER },
  async () => {
    const { embedArtwork } = await import("../study-page/embed");
    const logo = (width: number) =>
      "data:image/svg+xml;base64," +
      Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="' + width + '" height="10"/>').toString("base64");
    assert.deepEqual(await embedArtwork({ block: logo(400) }), {});
    assert.ok((await sealedAsset(logo(400)))?.startsWith("data:image/png;base64,"));
    assert.deepEqual(await embedArtwork({ block: logo(400) }), {});
    assert.ok((await sealedAsset(logo(300)))?.startsWith("data:image/png;base64,"));
    assert.deepEqual(await embedArtwork({ block: logo(300) }), {});
    assert.equal(await sealedAsset(logo(410)), undefined);
  },
);

import test from "node:test";
import assert from "node:assert/strict";
import { massLabelingFixedRequestCharactersV2, MASS_LABELING_ESTIMATE_V2 } from "@noisia/query-engine";
import { estimateMassLabelingProductV2 } from "./signal-mass-labeling-product-estimate";

/**
 * The five classification passes that ran on real brands, as their receipts keep them: how many mentions were asked,
 * the size kept for the map per mention (text and whole packets of candidates), the characters of the fixed part of the
 * request for the configuration each ran with, what the pass was charged and what the earlier estimate said.
 */
const passes = [
  { mentions: 27_932, kept_characters_per_mention: 17_734, fixed_characters: 2_716, charged_usd: 1.64, earlier_estimate_usd: 6.65 },
  { mentions: 83_962, kept_characters_per_mention: 15_393, fixed_characters: 3_948, charged_usd: 5.80, earlier_estimate_usd: 18.30 },
  { mentions: 26_982, kept_characters_per_mention: 18_569, fixed_characters: 9_080, charged_usd: 3.20, earlier_estimate_usd: 7.86 },
  { mentions: 68_325, kept_characters_per_mention: 16_257, fixed_characters: 2_752, charged_usd: 4.19, earlier_estimate_usd: 15.05 },
  { mentions: 64_452, kept_characters_per_mention: 18_369, fixed_characters: 9_712, charged_usd: 7.96, earlier_estimate_usd: 18.89 },
];

test("the estimate of a classification pass is what the pass sends, and never under what the passes that ran were charged", () => {
  const { sent_share_of_kept_characters: share, characters_per_token: perToken } = MASS_LABELING_ESTIMATE_V2;
  assert.deepEqual([share, perToken], [0.134, 3.3]);
  const ratios = passes.map(pass => {
    const estimated = pass.mentions * (pass.fixed_characters + pass.kept_characters_per_mention * share) / perToken * 0.042 / 1e6;
    return { now: estimated / pass.charged_usd, earlier: pass.earlier_estimate_usd / pass.charged_usd };
  });
  // On the careful side for every one of them, and close: the earlier estimate said two to four times the charge.
  for (const ratio of ratios) assert.ok(ratio.now >= 1 && ratio.now <= 1.27, `now ${ratio.now.toFixed(3)}`);
  assert.deepEqual(ratios.map(ratio => [Number(ratio.now.toFixed(2)), Number(ratio.earlier.toFixed(2))]), [[1.1, 4.05], [1.11, 3.16], [1.24, 2.46], [1.02, 3.59], [1.25, 2.37]]);
});

test("the estimate is the fixed part of every request and the share of the kept size that is sent, at the price of the classifier's input", () => {
  const plain = { category: "sparkling water", candidate_language: "en" as const, interests: [] };
  const fixed = massLabelingFixedRequestCharactersV2(plain);
  // The questions every mention is asked, with their instructions, and the fixed part of its four questions about topics.
  assert.ok(fixed > 2_000 && fixed < 4_000, String(fixed));
  assert.equal(estimateMassLabelingProductV2({ roots: 1_000, characters: 17_000_000 }, plain), Math.ceil((1_000 * fixed + 17_000_000 * 0.134) / 3.3 * 0.042));
  // Each interest is one more question for every mention; a longer mention or a longer packet costs more.
  const withInterest = { ...plain, interests: [{ key: "returns", name: "Returns", definition: "People describe sending a product back." }] };
  assert.ok(massLabelingFixedRequestCharactersV2(withInterest) > fixed + 300);
  assert.ok(estimateMassLabelingProductV2({ roots: 1_000, characters: 17_000_000 }, withInterest) > estimateMassLabelingProductV2({ roots: 1_000, characters: 17_000_000 }, plain));
  assert.ok(estimateMassLabelingProductV2({ roots: 1_000, characters: 18_000_000 }, plain) > estimateMassLabelingProductV2({ roots: 1_000, characters: 17_000_000 }, plain));
  assert.equal(estimateMassLabelingProductV2({ roots: 0, characters: 0 }, plain), 0);
  assert.throws(() => estimateMassLabelingProductV2({ roots: -1, characters: 0 }, plain), /mass_labeling_quote_invalid/u);
});

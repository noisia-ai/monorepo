import { createHash } from "node:crypto";
import { z } from "zod";
import seed from "./data/study-templates/triggers-barriers.r16b-v1.json";
import seedV2 from "./data/study-templates/triggers-barriers.r16b-v2.json";
import seedV3 from "./data/study-templates/triggers-barriers.r16b-v3.1.json";
import seedV32 from "./data/study-templates/triggers-barriers.r16b-v3.2.json";
import seedV33 from "./data/study-templates/triggers-barriers.r16b-v3.3.json";
import seedV34 from "./data/study-templates/triggers-barriers.r16b-v3.4.json";
import seedV35 from "./data/study-templates/triggers-barriers.r16b-v3.5.json";
import seedV36 from "./data/study-templates/triggers-barriers.r16b-v3.6.json";
import seedV37 from "./data/study-templates/triggers-barriers.r16b-v3.7.json";
import seedV38 from "./data/study-templates/triggers-barriers.r16b-v3.8.json";
import seedV39 from "./data/study-templates/triggers-barriers.r16b-v3.9.json";
import seedV310 from "./data/study-templates/triggers-barriers.r16b-v3.10.json";
import seedV311 from "./data/study-templates/triggers-barriers.r16b-v3.11.json";
import seedV312 from "./data/study-templates/triggers-barriers.r16b-v3.12.json";
import guidedRecipe from "./data/study-templates/triggers-barriers.agent-v1.json";
import seedV313 from "./data/study-templates/triggers-barriers.r16b-v3.13.json";
import type { JevQuestionV1 } from "./signal-mention-facets-jev-v1";
import { signalListeningQuestionIdentityV1, type SignalListeningAskedQuestionV1 } from "./signal-listening-questions-v1";

/**
 * A Study is a methodology applied to a cut of a brand's corpus, about a
 * subject. It reuses the corpus roots, their vectors and the listening
 * answers. Everything the methodology asks or tells an agent comes from its
 * template, which a study freezes when it is created. This module is pure.
 */

const key = z.string().regex(/^[a-z][a-z0-9_]{0,63}$/u);
const text = (max: number) => z.string().min(1).max(max).refine(value => value.trim().length > 0);
const option = z.object({ key, definition: text(1600) }).strict();
export const SIGNAL_STUDY_LAYERS_V1 = ["psychological", "personal", "social", "cultural", "unclear"] as const;
export const SIGNAL_STUDY_PERMISSIONS_V1 = ["movable", "partial", "structural_align_or_exit", "no_permission"] as const;
/** Where the speaker is, for a post without a country: in the study's market, in another country, or no sign of either. */
export const SIGNAL_STUDY_MARKET_CHOICES_V1 = ["in_market", "elsewhere", "no_signal"] as const;
/** Voices of the listening question a cut may count besides `individual`. */
export const SIGNAL_STUDY_EXTRA_VOICES_V1 = ["unknown", "creator", "media", "brand_official", "retail_promo", "institution"] as const;
export type SignalStudyLayerV1 = typeof SIGNAL_STUDY_LAYERS_V1[number];
export type SignalStudyPermissionV1 = typeof SIGNAL_STUDY_PERMISSIONS_V1[number];
const positionSide = z.object({ question: text(600), true: text(1600), false: text(600) }).strict();
const studyVerbs = z.object({ up: text(80), down: text(80) }).strict();
const templateSchema = z.object({
  author: z.object({
    model: z.enum(["claude-sonnet-5-5", "claude-sonnet-4-6"]),
    sample_size: z.number().int().min(15).max(200), excerpt_length: z.number().int().min(80).max(600),
    max_tokens: z.number().int().min(16000).max(64000), instructions: text(2000),
    brief: z.object({ objective: text(600), questions: z.array(text(400)).min(1).max(12) }).strict().optional()
  }).strict().optional(),
  contract_version: z.literal("signal-study-template-v1"), key, version: text(80), model: z.literal("jev-1.13.0"), instructions: text(2000),
  /** The three questions of every study and, with a market, the question of where the speaker is: asked only of the
   * posts whose country neither the provider nor their page gives. A question with instructions of its own is asked
   * with them instead of the template's: the market question does, so it does not depend on the subject. */
  axes: z.array(z.object({ key, role: z.enum(["direction", "target", "use", "market"]), text: text(1600), options: z.array(option).min(2).max(12),
    instructions: text(1200).optional() }).strict()).min(3).max(4),
  /** From r16b-v3.13: how direction is asked when the brand's subject is a matter of public debate and not something
   * people consume. Two questions with a yes or a no each, in the same request as the others and in place of the
   * question of direction: does the speaker support the subject, does the speaker oppose it. One line reads both. */
  position_direction: z.object({ contract_version: z.literal("signal-position-direction-v1"), line: z.number().min(0).max(1), shared: text(1600),
    support: positionSide, opposition: positionSide }).strict().optional(),
  topic_direction: z.object({ min_mentions: z.number().int().positive(), consumption: studyVerbs, position: studyVerbs }).strict().optional(),
  named_targets: z.literal(true).optional(),
  motive_question: z.object({ text: text(600), negative: text(600) }).strict(),
  layers: z.array(z.object({ key: z.enum(SIGNAL_STUDY_LAYERS_V1), permission: z.enum(SIGNAL_STUDY_PERMISSIONS_V1) }).strict()).length(5),
  diagnostics: z.array(z.object({ key, layer: z.enum(SIGNAL_STUDY_LAYERS_V1), question: text(1600) }).strict()).min(1).max(8),
  editorial: z.object({ base: text(4000), motives: text(4000), layers: text(4000), boundary: text(4000), contrast: text(4000) }).strict(),
  rules: z.object({
    cut: z.object({ voice: z.literal("individual"), promotion_max: z.number().min(0).max(1),
      /** Other voices that also count as people speaking, each with its own ceiling of promotion. The classifier answers
       * `unknown` for many short comments of private people: without it they never reach a study. */
      also_voices: z.record(z.enum(SIGNAL_STUDY_EXTRA_VOICES_V1), z.number().min(0).max(1)).optional(),
      exclude_hashtag_only: z.literal(true), require_category_lexicon: z.literal(true),
      /** The study counts on the base of the category: without the mentions the classifier is sure only name it in
       * passing, for the kinds of text the brand turned a line on. Without it, on the whole category, as before. */
      base: z.literal("category_not_passing").optional(),
      /** Also the posts the lexicon misses that the map places in a confirmed topic of the category: the lexicon is a list
       * of words, and people name the category through dishes, uses and slang no list foresees. */
      or_category_topic: z.literal(true).optional(),
      /** Also the comments that do not name the category themselves, under a publication that does: most people answer a
       * post about the category without writing its name. The comment is then asked with that publication in front of
       * it, so the classifier knows what it answers, and so is every other comment of the study. */
      or_parent_names_category: z.literal(true).optional(),
      /** Not the posts the reviewed map places only in topics that are outside the brand's subject: those the loop
       * found to be about something else, and those a person marked so (what the brief leaves out). A post that also
       * sits in a topic of the subject stays. Nothing leaves the map: this is what the study counts. */
      without_outside_topics: z.literal(true).optional(),
      /** The study counts the voice of its market: the brand's countries, frozen in the study. A post the provider places
       * in another country is left out; one without a country takes the country its page or account has in most of the
       * posts that do carry one, when there are enough of them; the rest are asked where the speaker is, and only a
       * sign of another country leaves them out. */
      market: z.object({ page_min_known: z.number().int().min(1).max(1000),
        /** More than half: a page whose posts split one to one between two countries takes neither. */
        page_min_share: z.number().gt(0.5).max(1),
        /** Only an answer this sure that the speaker is elsewhere leaves a post out; below it, the post stays. */
        elsewhere_min: z.number().min(0.5).max(1),
        /** When more than this share of the posts the provider places (and at least `mismatch_min_known` of them) are in
         * other countries, the market is probably not the brand's: the study stops before anything is asked. */
        mismatch_max_share: z.number().gt(0).max(1), mismatch_min_known: z.number().int().min(1),
        /** `when_chosen` (r16b-v3.8 on): the country is a label, not a cut. Every post stays and says where it is, as far
         * as it is known; the market only leaves posts out when the request of the study names its countries. Then a
         * post stays with proof of the market (the provider, its page, or its writer says so), or when nobody places it
         * and it names a local term of the lexicon or sits on a page that what is known of its posts places there.
         * Without it the market reads the cut as r16b-v3.6 did, and a market that looks wrong stops the study. */
        filter: z.literal("when_chosen").optional(),
        /** A term of the lexicon is local when at least `term_min_known` of the posts the provider places name it and
         * this share of them are in the market. */
        term_min_known: z.number().int().min(1).optional(), term_min_share: z.number().gt(0).max(1).optional(),
        /** `first` (r16b-v3.11 on): when the brand's listening has a question of where a mention is from, its answer
         * places the mention before the provider's country does. The brand already paid for it, on every mention; the
         * provider seldom gives a country, and the study then asks its own question only of what nobody places. */
        brand_question: z.literal("first").optional() }).strict()
        .refine(market => (market.filter === undefined) === (market.term_min_known === undefined) && (market.filter === undefined) === (market.term_min_share === undefined))
        .optional() }).strict(),
    direction_balance: z.object({
      min_per_side: z.number().int().positive(), dominant_share: z.number().gt(0.5).max(1),
    }).strict().optional(),
    group_directions: z.array(z.string()).min(1), group_targets: z.array(z.string()).min(1), group_use: z.string(),
    /** When the subject is a category, a stance toward a brand of the category talked about as the product
     * (`competitor_as_product`) counts toward the subject, reported apart from the category. A choice among brands
     * (`competitor_brand`: preferring, switching, comparing) stays with the competitor. */
    competitor_as_category: z.literal(true).optional(),
    /** The uses that count toward the subject and enter motive discovery. Without it, only `group_use`. */
    group_uses: z.array(z.string()).min(1).max(4).optional(),
    /** A direction counts from this probability up; below it the post is kept as probable and read as `none`. */
    direction_min_probability: z.number().min(0).max(1).optional(),
    /** A line of its own for a direction, in place of `direction_min_probability`. Below it the direction is kept as
     * probable, like any other below its line. */
    direction_min_probability_by: z.record(z.string(), z.number().min(0).max(1)).optional(),
    /** When the two readings leave a motive without a layer, its posts are read a third time and the three decide. */
    layer_tiebreak_reading: z.boolean().optional(),
    /** With the third reading, the layer with the most votes wins when it leads the next one by this share of the votes. */
    layer_tiebreak_margin: z.number().min(0).max(1).optional(),
    /** Which figure of the classifier's answer the lines of the direction are read on: the probability of the option it
     * chose, or the confidence it reports for the choice, which runs lower. Without it, the confidence. */
    direction_probability_of: z.enum(["confidence", "chosen_option"]).optional(),
    /** A direction below the line that counts and from this probability up still enters motive discovery (grouping and
     * naming). It is not counted in any volume, weight or split by direction. */
    direction_discovery_min_probability: z.number().min(0).max(1).optional(),
    /** One direction over this share of the cut means the rules read too much: the output says so. */
    direction_share_max: z.number().min(0).max(1).optional(),
    /** The layer is read post by post on this many confirmed posts of each motive, and a motive takes the layer most of them show. */
    layer_mentions_per_motive: z.number().int().min(5).max(60).optional(), layer_majority_min: z.number().min(0.5).max(1).optional(),
    roots_per_group: z.number().int().min(20), min_groups: z.number().int().min(1), max_groups: z.number().int().min(1), min_group: z.number().int().min(1),
    random_sample: z.number().int().min(1).max(60), far_sample: z.number().int().min(0).max(20), excerpt_chars: z.number().int().min(80).max(2000),
    blind_passes: z.literal(2), kappa_min: z.number().min(0).max(1), boundary_recode_max: z.literal(1), dominance_max: z.number().min(0).max(1),
    motive_candidates: z.number().int().min(1).max(8), motive_approval_min: z.number().min(0).max(1), verbatims_per_motive: z.number().int().min(0).max(20),
    /** Posts that pull and posts that hold back are grouped apart, each with its share of the groups: a reason held by few
     * still gets groups of its own. Naming stays one step over every group, so a reason is never named twice. */
    group_by_direction: z.literal(true).optional(),
    /** A motive needs at least this many confirmed posts about the subject, and this share of them, or it is set aside. */
    motive_min_mentions: z.number().int().min(1).optional(), motive_min_share: z.number().min(0).max(1).optional(),
    /** Two motives that share this share of the members of the smaller are one reason: the smaller is set aside. */
    motive_merge_overlap: z.number().gt(0).max(1).optional(),
    /** Each reading of the layers also says how every post uses the word of the subject. A motive whose posts are literal
     * in less than this share of the readings is set aside; with it, naming also sets aside groups that are not about
     * consuming the subject. */
    motive_literal_min: z.number().min(0).max(1).optional(),
    no_default_layer: z.literal(true), multilayer: z.literal("split"), without_literal_evidence: z.literal("unclear"), output_status: z.literal("directional"),
  }).strict(),
}).strict();
export type SignalStudyTemplateV1 = z.infer<typeof templateSchema>;
export function validateSignalStudyTemplateV1(value: unknown): SignalStudyTemplateV1 {
  const parsed = templateSchema.safeParse(value);
  const roles = new Set(parsed.success ? parsed.data.axes.map(axis => axis.role) : []);
  // Every study asks direction, target and use; the market question is the only one a template may leave out.
  if (!parsed.success || roles.size !== parsed.data.axes.length || !(["direction", "target", "use"] as const).every(role => roles.has(role))
    || new Set(parsed.data.layers.map(layer => layer.key)).size !== 5) {
    throw new Error("study_template_invalid");
  }
  // The market question and the market of the cut go together, and its options say where the speaker is. It has
  // instructions of its own and names no subject, so the same market asks the same question in every study.
  const market = parsed.data.axes.find(axis => axis.role === "market");
  const namesOnlyTheCountry = (value: string) => [...value.matchAll(/\{\{([a-z_]+)\}\}/gu)].every(match => match[1] === "country");
  if (Boolean(market) !== Boolean(parsed.data.rules.cut.market)
    || (market && (JSON.stringify(market.options.map(item => item.key).sort()) !== JSON.stringify([...SIGNAL_STUDY_MARKET_CHOICES_V1].sort())
      || !market.instructions || ![market.instructions, market.text, ...market.options.map(item => item.definition)].every(namesOnlyTheCountry)))) {
    throw new Error("study_template_invalid");
  }
  return parsed.data;
}
/** The first Triggers & Barriers template. Studies made with it keep their own copy. */
export const SIGNAL_STUDY_TB_TEMPLATE_V1: Readonly<SignalStudyTemplateV1> = validateSignalStudyTemplateV1(seed);
/**
 * The second template, after the first blind evaluation: a direction needs a
 * force of the speaker's own and only counts from 0.85 (the first wording read
 * plain mentions as triggers); the layer is read post by post, because
 * agreement over a dozen motives says little; and a post is a member of a
 * motive from 0.85. Its direction turned out too narrow: it asked for a stated
 * reason and left out the emotion a speaker expresses about the subject.
 */
export const SIGNAL_STUDY_TB_TEMPLATE_V2: Readonly<SignalStudyTemplateV1> = validateSignalStudyTemplateV1(seedV2);
/**
 * The template new studies are made with. Direction is asked in two steps:
 * first whether the force is aimed at the subject at all (what the first
 * wording got wrong was posts about something else), then its direction, where
 * an emotion or an experience about the subject counts as much as a stated
 * reason, as the methodology defines a trigger. A post with a counted direction
 * enters motive discovery unless its use is figurative or ironic: once a force
 * aimed at the subject is found the post is already an evaluation, and the use
 * question reads `other` for a subject that is not a product. Everything else
 * is as in the second template. One direction over half of the cut is reported
 * as a sign that the rules read too much.
 *
 * Its version is r16b-v3.1. r16b-v3, written hours earlier on 2026-11-27, had
 * the same questions and let only literal use into motive discovery; no study
 * finished with it.
 */
export const SIGNAL_STUDY_TB_TEMPLATE_V3: Readonly<SignalStudyTemplateV1> = validateSignalStudyTemplateV1(seedV3);
/**
 * r16b-v3.2, chosen on two blind samples. It read its lines on the confidence
 * the classifier reports, while the samples were judged on the probability of
 * the option chosen, which runs higher: it counted a fifth fewer posts than
 * what was measured. No study finished with it; r16b-v3.3 below replaces it.
 * The third template's direction turned out stricter than the second:
 * every restriction in the wording lowers the classifier's confidence, and
 * wording hardly moves what passes 0.85. So the direction is worded in the
 * positive (what a force is, with `none` as one more option), it says that the
 * subject includes what living it consists of, and it counts from 0.70: the
 * line where trigger and barrier stayed at 85 % or more for blind judges. A
 * direction between 0.50 and 0.70 only helps to discover motives: its posts are
 * grouped and named with the rest and counted nowhere.
 */
export const SIGNAL_STUDY_TB_TEMPLATE_V3_2: Readonly<SignalStudyTemplateV1> = validateSignalStudyTemplateV1(seedV32);
/** r16b-v3.2 with its lines read on the probability of the option the classifier chose, the figure the blind samples were
 * judged on. The two accepted test studies ran with it. */
export const SIGNAL_STUDY_TB_TEMPLATE_V3_3: Readonly<SignalStudyTemplateV1> = validateSignalStudyTemplateV1(seedV33);
/**
 * r16b-v3.4, after the blind evaluation of the two studies of r16b-v3.3: barrier
 * was right in 73 % of the posts of one of them and mixed in 25 %, so both count only from 0.85 and stay probable below;
 * and the motives the two readings left without a layer were settled consistently by a judge, so their posts are read a
 * third time and the three readings decide. The questions are the same: nothing is asked again.
 */
export const SIGNAL_STUDY_TB_TEMPLATE_V3_4: Readonly<SignalStudyTemplateV1> = validateSignalStudyTemplateV1(seedV34);
/**
 * r16b-v3.5. One line for barrier in every study punished the study where
 * barrier was already right (it lost seven of ten of its barriers) for a weakness of the other. So the template counts
 * trigger and barrier from 0.70 and mixed from 0.85, and a study may raise the line of one direction with the blind
 * evidence of its own package (`SignalStudyDirectionLinesV1`). With the third reading of the layer, the layer with the
 * most votes wins when it leads the next one by ten points of the votes.
 */
export const SIGNAL_STUDY_TB_TEMPLATE_V3_5: Readonly<SignalStudyTemplateV1> = validateSignalStudyTemplateV1(seedV35);
/**
 * r16b-v3.6, kept for the studies made with it. Measured against two studies coded by hand, r16b-v3.5 agreed on
 * direction where both read one, but gave one to a fifth or less of what people coded. What it missed, and the change:
 * - The direction asked for a force «of the speaker's own», so a claim about the subject in the third person (it harms,
 *   it costs too much, it cannot be trusted), a suspicious question or a joke with a claim read as `none`. A stance now
 *   includes a claim the speaker states or endorses, and `none` keeps the neutral question and the joke without a claim.
 * - Barriers between 0.50 and 0.70 were right almost every time and triggers there were not: barrier counts from 0.50,
 *   trigger stays at 0.70, mixed at 0.85. The output reports the balance of trigger and barrier at the common line too,
 *   so a lower line for one direction is never read as a finding.
 * - When the subject is a category, a brand of it named as the product is an instance of the category: the target question
 *   gives it its own option (`competitor_as_product`), its stance counts toward the subject and is reported apart
 *   (`competitor_as_category`). A choice among brands (preferring, switching, comparing) stays with the competitor.
 * - The use question names the word of the category used for a person or a group as figurative.
 * - The cut also counts the voice the classifier could not identify (`unknown`, up to 0.70 of promotion), private people
 *   up to 0.85 of promotion, and posts the lexicon misses that the map places in a confirmed topic of the category.
 * - The cut counts the voice of the brand's market. A post the provider places in another country leaves; one without a
 *   country takes the country of its page or account when at least two of its posts carry one and four in five agree;
 *   the rest are asked where the writer is, with instructions of their own that name no subject (so the same market is
 *   asked once per workspace), and only an explicit sign, at 0.70 or more, that the writer is in another country leaves
 *   them out. When more than half of the posts the provider places are in other countries, the study stops before asking.
 * The instructions are part of each of the three questions, so a study made with it asks the three again; the voice,
 * the promotion and the topics of the listening are not asked again.
 */
export const SIGNAL_STUDY_TB_TEMPLATE_V3_6: Readonly<SignalStudyTemplateV1> = validateSignalStudyTemplateV1(seedV36);
/**
 * The template new studies are made with (r16b-v3.7): r16b-v3.6 with one line moved. A post is a member of a motive from
 * 0.70 of its answer, not 0.85. With 0.85 a motive held a fraction of the posts that state it; read blind, four in five
 * of the posts between 0.70 and 0.85 belonged to their motive, and below 0.70 three in five. The questions are the ones
 * of r16b-v3.6, so their answers are shared.
 */
export const SIGNAL_STUDY_TB_TEMPLATE_V3_7: Readonly<SignalStudyTemplateV1> = validateSignalStudyTemplateV1(seedV37);
/**
 * The template new studies are made with (r16b-v3.8): r16b-v3.7 with the country as a label. Cutting by the brand's
 * countries took out posts a study wants: the country seldom comes with a post, and somebody abroad who talks about the
 * category of their own country still counts. So by default nothing leaves for its country. Every post nobody places
 * is asked where its writer is, with the three questions as before, and the study says how its posts are spread: in the
 * market, elsewhere, no sign. The market cuts only when the request names the countries. Then the posts nobody places
 * are asked where their writer is first, in a pass of its own, because the answer decides who is asked the three
 * questions: posts with proof of the market, and unplaced posts that name a local term of the lexicon or sit on a page
 * placed there by what is known of its posts. Nothing stops a study for its market.
 * The questions are the ones of r16b-v3.6, so their answers are shared.
 */
export const SIGNAL_STUDY_TB_TEMPLATE_V3_8: Readonly<SignalStudyTemplateV1> = validateSignalStudyTemplateV1(seedV38);
/**
 * The template new studies are made with (r16b-v3.9): r16b-v3.8 counted on the base of the category. A long article
 * about something else that names the category once was in the category, and so in every study that reaches it. The
 * study now leaves out the mentions the classifier is sure only name the category in passing, for the kinds of text
 * the brand turned a line on; with no line on, it counts exactly what r16b-v3.8 counts. A study with its own lexicon is
 * about another subject and does not take the base of the brand's category. The base is resolved when the
 * study starts, on the study's own map, configuration and lexicon, and kept with it; its receipt says both figures, on
 * the whole category and on the base, and the universe that says what left and why. Nothing else moves: the questions
 * are the ones of r16b-v3.6, so their answers are shared.
 */
export const SIGNAL_STUDY_TB_TEMPLATE_V3_9: Readonly<SignalStudyTemplateV1> = validateSignalStudyTemplateV1(seedV39);
/**
 * The template new studies are made with (r16b-v3.10): r16b-v3.9 with the thread. A cut that asks every post to name the
 * category loses the people who answer a publication about it without writing its name: in a hand-coded sample of one
 * market they were half of the people who spoke, and none of them reached the study. So a comment also enters the cut
 * when the publication it replies to names the category, and every comment is asked with that publication in front of
 * it: the classifier reads the comment in its light. A comment that reacts to what the publication reports about the
 * subject speaks about the subject without naming it, and uses it literally; one that says nothing about the subject
 * takes no stance. The wording was chosen on a hand-coded sample: without the sentence about the use, the comments that
 * took a side were set aside for not using the subject literally.
 * Where the writer is can be read from that publication too. The instructions say so, which makes these questions
 * new ones: their answers are not shared with earlier templates, and a study made with one cannot be recounted with this.
 */
export const SIGNAL_STUDY_TB_TEMPLATE_V3_10: Readonly<SignalStudyTemplateV1> = validateSignalStudyTemplateV1(seedV310);
/**
 * The template new studies are made with (r16b-v3.11): r16b-v3.10 with the brand's market question. Where a mention is
 * from was read from the provider's country, which few mentions carry, then from its page, and the rest were asked. A
 * brand whose listening already asks every mention where it is from had paid for the answer and the study did not read
 * it. Now that answer comes first when it names a country; then the provider, the page, and the study's own question
 * for what nobody places. A brand without such a question counts exactly what r16b-v3.10 counts. The questions are the
 * ones of r16b-v3.10, so their answers are shared.
 */
export const SIGNAL_STUDY_TB_TEMPLATE_V3_11: Readonly<SignalStudyTemplateV1> = validateSignalStudyTemplateV1(seedV311);
/**
 * The template new studies are made with (r16b-v3.12): r16b-v3.11 without what is outside the brand's subject. A post
 * that names the category in a conversation about something else (a share price, a phone company's service) was in the
 * cut for naming it. The reviewed map already knows: the loop marks the topics that are about something else, and a
 * person can mark a topic or a whole theme the brief leaves out. The study now leaves out the posts the map places
 * only in such topics, says how many, and counts the rest. The map keeps everything. Without a reviewed map on the
 * study's own map nothing leaves, and the study says so. The questions are the ones of r16b-v3.10.
 */
export const SIGNAL_STUDY_TB_TEMPLATE_V3_12: Readonly<SignalStudyTemplateV1> = validateSignalStudyTemplateV1(seedV312);
/**
 * The template new studies are made with (r16b-v3.13): r16b-v3.12 with a second way of asking direction. A study asks
 * consumers for what pulls them to a subject and what holds them back. On a subject people support or oppose (an
 * industry, a project, a policy) that question read support as no direction most of the time. A brand now says which
 * of the two its subject is; when it is a matter of position, the study asks two questions with a yes or a no each
 * (support, opposition) and reads both with one line, the same for the two sides. Support alone is a trigger,
 * opposition alone a barrier, both mixed, neither none: everything after the questions counts them as it always did.
 * A brand of consumers is asked exactly what r16b-v3.12 asks.
 */
export const SIGNAL_STUDY_TB_TEMPLATE_V3_13: Readonly<SignalStudyTemplateV1> = validateSignalStudyTemplateV1(seedV313);
// Frozen older templates retain their original discovery and publication rules.
const balanceInstruction = "Look for at least two distinct reasons on each side when supported by the evidence. Give minority reasons their own definitions. Never split the same mechanism solely by direction.";
export const SIGNAL_STUDY_TB_TEMPLATE_V3_14 = validateSignalStudyTemplateV1({
  ...seedV313, version: "r16b-v3.14", named_targets: true,
  topic_direction: { min_mentions: 15, consumption: { up: "Motiva", down: "Desmotiva" }, position: { up: "Apoya", down: "Se opone" } },
  motive_question: { ...seedV313.motive_question,
    text: "Does the text express this reason for moving toward or away from the target actually discussed, including a competitor, in the study of {{subject}}?" },
  editorial: { ...seedV313.editorial, motives: seedV313.editorial.motives + " " + balanceInstruction },
  rules: { ...seedV313.rules, verbatims_per_motive: 12, direction_balance: { min_per_side: 30, dominant_share: 0.6 } },
});
export const SIGNAL_STUDY_AGENT_TEMPLATE_V1 = validateSignalStudyTemplateV1({
  ...SIGNAL_STUDY_TB_TEMPLATE_V3_14, version: "agent-v2",
  author: { ...guidedRecipe.author, instructions: guidedRecipe.author.instructions + " " + balanceInstruction },
});
export const SIGNAL_STUDY_DEFAULT_TEMPLATE_V1: Readonly<SignalStudyTemplateV1> = SIGNAL_STUDY_TB_TEMPLATE_V3_14;
/** How much of the publication a comment replies to is put in front of it. */
export const SIGNAL_STUDY_PARENT_CHARS_V1 = 600;
/**
 * The text a question of a study is asked on: the post's own, or, for a comment of a study that counts the thread, the
 * publication it replies to and then the comment, each under its label. Without a publication, the text alone.
 */
export function signalStudyAskedTextV1(text: string, parent?: string | null): string {
  const publication = (parent ?? "").replace(/\s+/gu, " ").trim();
  if (!publication) return text;
  return `Publication the comment replies to:\n${cutSignalStudyTextV1(publication, SIGNAL_STUDY_PARENT_CHARS_V1)}\n\nComment:\n${text}`;
}
/** A question of the brand with options, and the answer each post gave it. */
export type SignalStudyBrandQuestionV1 = { key: string; options: string[] };
export type SignalStudyBrandCrossV1 = Array<{ key: string;
  /** Posts of the cut the listening has an answer for. A question asked only of part of the corpus answers fewer. */
  answered: number;
  options: Record<string, { mentions: number; about_the_subject: number; barrier: number; trigger: number; mixed: number }> }>;
/**
 * The study's counts by each answer of the brand's own questions: who speaks, where, or whatever the brand asks of
 * every mention. For each option, the posts of the cut that gave it, those of them that take a side about the subject,
 * and how that side splits. Nothing is asked: the answers are the ones the listening already has. An answer that is
 * not one of the question's options today (the question was edited since) is counted in `answered` and in no option.
 */
export function signalStudyBrandCrossV1(args: { questions: SignalStudyBrandQuestionV1[]; answers: Array<{ root_id: string; question_key: string; choice: string }>;
  posts: Array<{ root_id: string; about_the_subject: boolean; direction: string }> }): SignalStudyBrandCrossV1 {
  const given = new Map<string, Map<string, string>>();
  for (const answer of args.answers) {
    const own = given.get(answer.question_key); if (own) own.set(answer.root_id, answer.choice); else given.set(answer.question_key, new Map([[answer.root_id, answer.choice]]));
  }
  return args.questions.map(question => {
    const own = given.get(question.key) ?? new Map<string, string>();
    const options = Object.fromEntries(question.options.map(option => [option, { mentions: 0, about_the_subject: 0, barrier: 0, trigger: 0, mixed: 0 }]));
    let answered = 0;
    for (const post of args.posts) {
      const choice = own.get(post.root_id);
      if (choice === undefined) continue;
      answered++;
      const cell = Object.hasOwn(options, choice) ? options[choice]! : null;
      if (!cell) continue;
      cell.mentions++;
      if (!post.about_the_subject) continue;
      cell.about_the_subject++;
      if (post.direction === "barrier" || post.direction === "trigger" || post.direction === "mixed") cell[post.direction]++;
    }
    return { key: question.key, answered, options };
  });
}
/**
 * The rules of a study's cut: the template's, except that a study with its own lexicon is about its own subject, not the
 * brand's category. So the category topics of the brand's map never widen it, and it does not count on the base of the
 * brand's category either: that base leaves out what only names the brand's category in passing, and an article that
 * is about the study's subject may do just that. Such a study counts every post its own lexicon names.
 */
export function signalStudyCutRulesV1(cut: SignalStudyTemplateV1["rules"]["cut"], own_lexicon: boolean): SignalStudyTemplateV1["rules"]["cut"] {
  if (!own_lexicon) return cut;
  // Nor does it leave out what is outside the brand's subject: its own subject is another one.
  const { or_category_topic: _topics, base: _base, without_outside_topics: _outside, ...rest } = cut;
  return rest;
}
/** A cut that is not the brand's lexicon over private people: it is worked out once, when its study starts, and kept with
 * the study (its own lexicon, other voices, the topics of the category or the comments of its publications). */
export function signalStudyCutIsScopedV1(cut: Partial<Pick<SignalStudyTemplateV1["rules"]["cut"], "also_voices" | "or_category_topic" | "or_parent_names_category" | "without_outside_topics">> & { lexicon_terms?: string[] }): boolean {
  return Boolean(cut.lexicon_terms?.length || cut.or_category_topic || cut.or_parent_names_category || cut.without_outside_topics || Object.keys(cut.also_voices ?? {}).length);
}
/** The topics of the category in a catalog of the listening loop: domain `category`. A topic folded into another one
 * holds no members of its own, so its domain does not matter. Read from stored JSON: anything malformed is skipped. */
export function signalStudyCategoryTopicKeysV1(catalog: unknown): string[] {
  return [...new Set((Array.isArray(catalog) ? catalog : []).flatMap((topic: { topic_key?: unknown; domain?: unknown }) =>
    typeof topic?.topic_key === "string" && topic.domain === "category" ? [topic.topic_key] : []))].sort();
}
/** Lines a study raises for itself. Each one carries the blind evidence that justifies it: the precision the direction
 * had at the template's line, and the digest of the answer key of the blind package that measured it. */
export type SignalStudyDirectionLinesV1 = Record<string, { line: number; precision_at_template_line: number; blind_package_sha256: string }>;
const directionLines = z.record(z.enum(["trigger", "barrier", "mixed"]), z.object({ line: z.number().min(0).max(1), precision_at_template_line: z.number().min(0).max(1),
  blind_package_sha256: z.string().regex(/^[0-9a-f]{64}$/u) }).strict());
/** A study may only raise a line, and only where blind judges found the direction right in fewer than 85 % of its posts. */
export function validateSignalStudyDirectionLinesV1(value: unknown, rules: Pick<SignalStudyTemplateV1["rules"], "direction_min_probability" | "direction_min_probability_by">): SignalStudyDirectionLinesV1 {
  const parsed = directionLines.safeParse(value);
  if (!parsed.success) throw new Error("study_direction_lines_invalid");
  for (const [direction, item] of Object.entries(parsed.data)) {
    if (item.line <= (signalStudyDirectionLineV1(rules, direction) ?? 0) || item.precision_at_template_line >= 0.85) throw new Error("study_direction_lines_invalid");
  }
  return parsed.data as SignalStudyDirectionLinesV1;
}
/** The rules a study counts with: the template's, with the lines the study raised for itself. */
export function signalStudyRulesWithLinesV1(rules: SignalStudyTemplateV1["rules"], lines?: SignalStudyDirectionLinesV1 | null): SignalStudyTemplateV1["rules"] {
  if (!lines || !Object.keys(lines).length) return rules;
  return { ...rules, direction_min_probability_by: { ...(rules.direction_min_probability_by ?? {}), ...Object.fromEntries(Object.entries(lines).map(([direction, item]) => [direction, item.line])) } };
}
/** The line a direction counts from: its own when the template gives it one. */
export function signalStudyDirectionLineV1(rules: Pick<SignalStudyTemplateV1["rules"], "direction_min_probability" | "direction_min_probability_by">, direction: string): number | undefined {
  return rules.direction_min_probability_by?.[direction] ?? rules.direction_min_probability;
}
/** The same rules with no direction under the common line: a direction whose own line is lower takes the common one.
 * A study shows its balance of directions at both, so a change of balance can be told from a change of line. */
export function signalStudyCommonLineRulesV1<T extends Pick<SignalStudyTemplateV1["rules"], "direction_min_probability" | "direction_min_probability_by">>(rules: T): T {
  const floor = rules.direction_min_probability;
  if (!rules.direction_min_probability_by || floor === undefined) return rules;
  return { ...rules, direction_min_probability_by: Object.fromEntries(Object.entries(rules.direction_min_probability_by)
    .flatMap(([direction, line]) => typeof line === "number" ? [[direction, Math.max(line, floor)]] : [])) };
}
/** The SQL for the figure a template reads its direction lines on, over an answer aliased `direction`. */
export function signalStudyDirectionProbabilitySqlV1(rules: Pick<SignalStudyTemplateV1["rules"], "direction_probability_of">): string {
  return rules.direction_probability_of === "chosen_option" ? "(direction.probabilities->>direction.choice)::real" : "direction.probability";
}
/** A study may use its own lexicon for its cut instead of the brand's: lowercase terms, one or two words each. */
export function validateSignalStudyLexiconV1(value: unknown): string[] {
  const parsed = z.array(z.string().trim().min(2).max(80)).min(1).max(400).safeParse(value);
  if (!parsed.success) throw new Error("study_lexicon_invalid");
  return [...new Set(parsed.data.map(term => term.toLocaleLowerCase().replace(/\s+/gu, " ")))].sort();
}

const subjectSchema = z.object({
  kind: z.enum(["category", "own_brand", "alternative"]), name: text(240), category: text(240), own_brand: text(240),
  competitors: z.array(text(80)).max(20), alternatives: z.array(text(80)).max(20), conventional_category: text(240).optional(),
}).strict();
export type SignalStudySubjectV1 = z.infer<typeof subjectSchema>;
export function validateSignalStudySubjectV1(value: unknown): SignalStudySubjectV1 {
  const parsed = subjectSchema.safeParse(value);
  if (!parsed.success || (parsed.data.kind === "alternative" && !parsed.data.conventional_category)) throw new Error("study_subject_invalid");
  return parsed.data;
}
export function interpolateSignalStudyTextV1(value: string, subject: SignalStudySubjectV1, extra: Record<string, string> = {}): string {
  const variables: Record<string, string> = { subject: subject.name, category: subject.category, own_brand: subject.own_brand,
    competitors: subject.competitors.join("; ") || "(not configured)", alternatives: subject.alternatives.join("; ") || "(not configured)",
    conventional_category: subject.conventional_category ?? subject.category, ...extra };
  return value.replace(/\{\{([a-z_]+)\}\}/gu, (_match, name: string) => {
    if (!(name in variables)) throw new Error("study_template_variable_invalid");
    return variables[name]!;
  });
}

function asked(model: string, request_key: string, label: string, wire: JevQuestionV1): SignalListeningAskedQuestionV1 {
  return { request_key, label, wire, kind: wire.type, question_digest: signalListeningQuestionIdentityV1(model, wire) };
}
export type SignalStudyAxesQuestionsV1 = Record<"direction" | "target" | "use", SignalListeningAskedQuestionV1> & { market?: SignalListeningAskedQuestionV1;
  /** Only in a study of position: direction is two questions there. `direction` is then the one of support and this
   * one the one of opposition. */
  opposition?: SignalListeningAskedQuestionV1 };
/** The market a study counts: ISO codes and their English names, as the study froze them. */
export type SignalStudyMarketV1 = { countries: string[]; names: string[] };
/** The wording of the two questions of position, as a template or a listening question holds it. */
export type SignalStudyPositionWordingV1 = Pick<NonNullable<SignalStudyTemplateV1["position_direction"]>, "shared" | "support" | "opposition">;
/**
 * The two questions of position, written with the exact subject. `rules` are the instructions every question of the
 * asker carries; what is particular to a subject of public debate follows them. Both go in one request.
 */
export function compileSignalStudyPositionQuestionsV1(args: { model: string; rules: string; subject: SignalStudySubjectV1; label: string;
  wording: SignalStudyPositionWordingV1 }): Record<"support" | "opposition", SignalListeningAskedQuestionV1> {
  const fill = (value: string) => interpolateSignalStudyTextV1(value, args.subject), rules = `${fill(args.rules)} ${fill(args.wording.shared)}`;
  const one = (side: "support" | "opposition") => asked(args.model, `position_${side}`, `${args.label}:position_${side}`, { type: "noul",
    instructions: { rules, question: fill(args.wording[side].question) }, criteria: { true: fill(args.wording[side].true), false: fill(args.wording[side].false) } });
  return { support: one("support"), opposition: one("opposition") };
}
/**
 * The rules a study of position reads its direction with: the template's, with the one line of its two questions as
 * the line of every direction. A line of its own per direction would tilt the balance between support and opposition,
 * which is what the single line is for. Nothing below the line enters motive discovery: the template's rule for that
 * was measured on the question for consumers.
 */
export function signalStudyPositionRulesV1(template: Pick<SignalStudyTemplateV1, "rules" | "position_direction">): SignalStudyTemplateV1["rules"] {
  if (!template.position_direction) throw new Error("study_template_has_no_position");
  const { direction_min_probability_by: _by, direction_probability_of: _of, direction_discovery_min_probability: _discovery, ...rules } = template.rules;
  return { ...rules, direction_min_probability: template.position_direction.line };
}
/**
 * The direction of a post in a study of position, as SQL over the probability of a yes to each of its two questions:
 * the same reading as `readSignalPositionDirectionV1`. The probability is the one of the side it took, and the lower
 * of the two when it took both, so a line a study raises for itself leaves out what it should.
 */
export function signalStudyPositionDirectionSqlV1(line: number, support = "support.probability", opposition = "opposition.probability"): { choice: string; probability: string } {
  if (typeof line !== "number" || !Number.isFinite(line) || line < 0 || line > 1) throw new Error("position_direction_invalid");
  const yes = (side: string) => `${side}>=${line}::real`;
  return { choice: `CASE WHEN ${yes(support)} AND ${yes(opposition)} THEN 'mixed' WHEN ${yes(support)} THEN 'trigger' WHEN ${yes(opposition)} THEN 'barrier' ELSE 'none' END`,
    probability: `CASE WHEN ${yes(support)} AND ${yes(opposition)} THEN LEAST(${support},${opposition}) WHEN ${yes(support)} THEN ${support} WHEN ${yes(opposition)} THEN ${opposition} END` };
}
export function studySubjects(subject: SignalStudySubjectV1) {
  return [subject.own_brand, ...subject.competitors].map((name, index) => ({
    key: "s" + String(index + 1).padStart(2, "0"), name, kind: index === 0 ? "own" as const : "competitor" as const,
  }));
}

// One target answer identifies both the brand and the role it played.
// The original generic choices remain available for ambiguous comparisons.
function targetCriteria(options: SignalStudyTemplateV1["axes"][number]["options"], subject: SignalStudySubjectV1) {
  const competitors = studySubjects(subject).slice(1);
  return Object.fromEntries(options.flatMap(({ key, definition }) => {
    if (key !== "competitor_brand" && key !== "competitor_as_product")
      return [[key, interpolateSignalStudyTextV1(definition, subject)]];
    const describe = (name: string) => interpolateSignalStudyTextV1(definition, subject, { competitors: name });
    return [...competitors.map(brand => [key + "_" + brand.key, describe(brand.name)]),
      [key, describe("only when the particular competitor is unclear or unlisted")]];
  }));
}

export function studyTarget(choice: string, subject: SignalStudySubjectV1) {
  if (choice === "own_brand") return { target: choice, subject_key: "s01" };
  const named = /^(competitor_brand|competitor_as_product)_(s[0-9]{2})$/u.exec(choice);
  if (!named) return { target: choice };
  const index = Number(named[2]!.slice(1)) - 2;
  if (index < 0 || index >= subject.competitors.length) throw new Error("study_unknown_competitor");
  return { target: named[1]!, subject_key: named[2]! };
}

/**
 * The questions of the study, written with its exact subject. The market question only when the study has a market.
 * In a study of position (`stance`), the two questions of support and opposition take the place of the one of direction.
 */
export function compileSignalStudyAxesV1(template: SignalStudyTemplateV1, subject: SignalStudySubjectV1, market?: Partial<SignalStudyMarketV1> | null,
  stance?: "consumption" | "position" | null): SignalStudyAxesQuestionsV1 {
  const rules = interpolateSignalStudyTextV1(template.instructions, subject);
  const country = market?.names?.length ? { country: market.names.join(" or ") } : null;
  const entries = template.axes.flatMap(axis => axis.role === "market" && !country ? [] : [[axis.role, asked(template.model, axis.key, `study:${template.key}:${axis.key}`, { type: "choice",
    instructions: { rules: axis.instructions ? interpolateSignalStudyTextV1(axis.instructions, subject, country ?? {}) : rules,
      question: interpolateSignalStudyTextV1(axis.text, subject, country ?? {}) },
    criteria: template.named_targets && subject.competitors.length && axis.role === "target"
      ? targetCriteria(axis.options, subject)
      : Object.fromEntries(axis.options.map(item => [item.key, interpolateSignalStudyTextV1(item.definition, subject, country ?? {})])) })] as const]);
  const axes = Object.fromEntries(entries) as SignalStudyAxesQuestionsV1;
  if (stance !== "position") return axes;
  if (!template.position_direction) throw new Error("study_template_has_no_position");
  const position = compileSignalStudyPositionQuestionsV1({ model: template.model, rules: template.instructions, subject, label: `study:${template.key}`,
    wording: template.position_direction });
  return { ...axes, direction: position.support, opposition: position.opposition };
}
const regionNames = new Intl.DisplayNames(["en"], { type: "region", fallback: "code" });
/** As many countries as a brand may have: a study inherits the brand's countries when it names none of its own. */
export const SIGNAL_STUDY_MAX_COUNTRIES_V1 = 32;
/** The countries of a study's market: ISO 3166 alpha-2 codes, upper case, each one a country the runtime can name. */
export function validateSignalStudyCountriesV1(value: unknown): SignalStudyMarketV1 {
  const parsed = z.array(z.string().trim().regex(/^[A-Za-z]{2}$/u)).max(SIGNAL_STUDY_MAX_COUNTRIES_V1).safeParse(value);
  if (!parsed.success) throw new Error("study_countries_invalid");
  const countries = [...new Set(parsed.data.map(code => code.toUpperCase()))].sort();
  const names = countries.map(code => regionNames.of(code) ?? code);
  if (names.some((name, index) => name === countries[index] || /unknown/iu.test(name))) throw new Error("study_countries_invalid");
  return { countries, names };
}
/** The market of a study's cut when it counts one: the template asks for it and the study froze at least one country. */
export type SignalStudyCutMarketV1 = SignalStudyMarketV1 & { page_min_known: number; page_min_share: number; elsewhere_min: number;
  mismatch_max_share: number; mismatch_min_known: number;
  /** Who named the countries, frozen when the study is made: the request or the brand. A cut kept without it is the brand's. */
  source?: "request" | "brand";
  /** From r16b-v3.8: the market leaves posts out only when the request named the countries. */
  filter?: "when_chosen"; term_min_known?: number; term_min_share?: number;
  /** From r16b-v3.11: the brand's own market question places a mention before the provider does. */
  brand_question?: "first" };
/**
 * How a study's market reads its cut.
 * - `placed`: studies made before r16b-v3.8. A post placed in another country leaves, and so does one whose writer is
 *   surely elsewhere; the rest stay.
 * - `label`: nothing leaves. Each post carries where it is, as far as it is known.
 * - `chosen`: the request named the countries. A post stays with proof of the market, or when nobody places it and a
 *   local term or a local page speaks for it.
 */
export type SignalStudyMarketModeV1 = "placed" | "label" | "chosen";
export function signalStudyMarketModeV1(market: Pick<SignalStudyCutMarketV1, "filter" | "source">): SignalStudyMarketModeV1 {
  return market.filter !== "when_chosen" ? "placed" : market.source === "request" ? "chosen" : "label";
}
/**
 * What a study does next, once its pages are placed and before it asks its three questions. When the request named the
 * countries (r16b-v3.8 on), the posts nobody places are first asked where their writer is, in a pass of their own;
 * what that pass found is then worked out and kept, and only after that are the three questions asked, of the posts
 * the market leaves. Any other study goes straight to its three questions: where the country is only a label the
 * answer decides nothing about who is asked, so the question of the market rides with the three and each post's text
 * is sent once.
 */
export function signalStudyBeforeAxesV1(market: Pick<SignalStudyCutMarketV1, "filter" | "source"> | null,
  done: { market_pass: boolean; local_placed: boolean }): "ask_market" | "place_local" | "ask_axes" {
  if (!market || signalStudyMarketModeV1(market) !== "chosen") return "ask_axes";
  if (!done.market_pass) return "ask_market";
  return done.local_placed ? "ask_axes" : "place_local";
}
/** The terms of a lexicon that are local to a market: enough of the posts the provider places name them, and enough of
 * those are in the market. Sorted, so the same counts keep the same list. */
export function signalStudyLocalTermsV1(counts: Array<{ term: string; placed: number; in_market: number }>,
  rule: Pick<SignalStudyCutMarketV1, "term_min_known" | "term_min_share">): string[] {
  const known = rule.term_min_known, share = rule.term_min_share;
  if (known === undefined || share === undefined) return [];
  return [...new Set(counts.filter(item => item.placed >= known && item.in_market / item.placed >= share).map(item => item.term))].sort();
}
/** The market a new study keeps in its cut: the rule of its template, the countries the request named or else the brand's,
 * and which of the two they are. */
export function signalStudyCutMarketOfRequestV1(rule: NonNullable<SignalStudyTemplateV1["rules"]["cut"]["market"]>,
  requested: SignalStudyMarketV1 | null, brand: SignalStudyMarketV1 | null): Partial<SignalStudyCutMarketV1> {
  return { ...rule, ...(requested ?? brand ?? { countries: [], names: [] }), source: requested ? "request" : "brand" };
}
export function signalStudyCutMarketV1(cut: { market?: Partial<SignalStudyCutMarketV1> }): SignalStudyCutMarketV1 | null {
  const market = cut.market;
  return market && (["page_min_known", "page_min_share", "elsewhere_min", "mismatch_max_share", "mismatch_min_known"] as const).every(rule => typeof market[rule] === "number")
    && market.countries?.length && market.names?.length === market.countries.length ? market as SignalStudyCutMarketV1 : null;
}
/** Whether the posts the provider places say the market is not the study's: too many of them, and at least enough of
 * them to tell, are in other countries. A brand left with a default country would otherwise lose most of its posts. */
export function signalStudyMarketMismatchV1(market: Pick<SignalStudyCutMarketV1, "mismatch_max_share" | "mismatch_min_known">,
  provider: { placed: number; elsewhere: number }): boolean {
  return provider.placed >= market.mismatch_min_known && provider.elsewhere / provider.placed > market.mismatch_max_share;
}
/** Whether a study stops before it asks anything because its market does not look like its own. Only a study made before
 * r16b-v3.8 with the brand's countries does: countries the request named were chosen by who asked for the study, and from
 * r16b-v3.8 the brand's countries leave no post out, so there is nothing to protect. */
export function signalStudyMarketStopsV1(market: Pick<SignalStudyCutMarketV1, "mismatch_max_share" | "mismatch_min_known" | "source" | "filter">,
  provider: { placed: number; elsewhere: number }): boolean {
  return signalStudyMarketModeV1(market) === "placed" && market.source !== "request" && signalStudyMarketMismatchV1(market, provider);
}
/** The page or account a post was published on, from its link: the network and the first part of the path. Posts of
 * the same page or account tend to come from one country. Kept as a pattern that Postgres and JavaScript read alike. */
export const SIGNAL_STUDY_PAGE_PATTERN_V1 = "^https?://(?:www\\.|m\\.)?(facebook\\.com|tiktok\\.com|x\\.com|twitter\\.com|instagram\\.com|youtube\\.com)/"
  // Paths shared by every page (a video, a photo, a group, a share link) name no page.
  + "(?!(?:watch|shorts|channel|c|user|live|playlist|permalink\\.php|story\\.php|photo\\.php|photo|photos|video\\.php|videos|reel|reels|groups|events|share|sharer|"
  + "hashtag|search|profile\\.php|people|pages|stories|p|tv|explore|i|intent|home|login|messages|notifications)(?:[/?#]|$))(@?[^/?#]+)";
export function signalStudyPageOfV1(url: string | null | undefined): string | null {
  const match = new RegExp(SIGNAL_STUDY_PAGE_PATTERN_V1, "iu").exec(url ?? "");
  // The same account under both names of the network is one page.
  return match ? `${match[1]}/${match[2]}`.toLowerCase().replace(/^twitter\.com\//u, "x.com/") : null;
}
/** The same page as SQL, over a link column and the parameter that holds the pattern. */
export function signalStudyPageSqlV1(url: string, pattern: string): string {
  return `regexp_replace(lower(array_to_string(regexp_match(${url},${pattern},'i'),'/')),'^twitter\\.com/','x.com/')`;
}
/** The yes-or-no question that confirms a root for one motive. */
export function signalStudyMotiveQuestionV1(template: SignalStudyTemplateV1, subject: SignalStudySubjectV1, motive: { key: string; name: string; definition: string }): SignalListeningAskedQuestionV1 {
  return asked(template.model, `motive_${motive.key}`, `study:${template.key}:motive:${motive.key}`, { type: "noul",
    instructions: interpolateSignalStudyTextV1(template.instructions, subject),
    criteria: { true: { question: interpolateSignalStudyTextV1(template.motive_question.text, subject), name: motive.name, definition: motive.definition },
      false: template.motive_question.negative } });
}

/** The uses of the subject that count: the template's list, or its single use when it has none. Literal use without rules. */
export function signalStudyGroupUsesV1(rules?: Partial<Pick<SignalStudyTemplateV1["rules"], "group_use" | "group_uses">>): string[] {
  return rules?.group_uses ?? [rules?.group_use ?? "literal"];
}
export type SignalStudyAxesV1 = { direction: string; target: string; use: string; source_direction: string; alternative_inverted: boolean;
  /** The direction the classifier gave below the line that makes it count; the post is read as `none`. */
  direction_probable: string | null;
  /** True when that uncounted direction is sure enough to help discover motives. */
  discovery: boolean;
  /** Where the root is counted: the study subject, a competitor (reported apart), an alternative, or not at all. */
  aggregate: "subject" | "competitor" | "alternative" | "figurative_or_ironic" | "other";
  /** Counted toward a category subject through a brand of the category named as the product. Reported apart. */
  competitor_as_category: boolean };
/** Reads the three answers of a root. When the subject is an alternative, rejecting
 * the conventional category counts as moving toward the alternative. */
export function resolveSignalStudyAxesV1(subject: SignalStudySubjectV1, given: { direction: string; target: string; use: string; direction_probability?: number | null },
  rules?: Pick<SignalStudyTemplateV1["rules"], "direction_min_probability">
    & Partial<Pick<SignalStudyTemplateV1["rules"], "group_use" | "group_uses" | "direction_discovery_min_probability" | "direction_min_probability_by" | "competitor_as_category">>): SignalStudyAxesV1 {
  const counted = signalStudyGroupUsesV1(rules);
  const line = rules ? signalStudyDirectionLineV1(rules, given.direction) : undefined;
  const weak = line !== undefined && given.direction !== "none" && (given.direction_probability ?? 0) < line;
  const answers = { ...given, direction: weak ? "none" : given.direction };
  const inverted = subject.kind === "alternative" && answers.target === "category" && answers.direction === "barrier" && answers.use === "literal";
  // A brand named as the product (r16b-v3.6 on) is still a competing brand unless it counts toward a category subject.
  const competitor = answers.target === "competitor_brand" || answers.target === "competitor_as_product";
  const asCategory = answers.target === "competitor_as_product" && subject.kind === "category" && rules?.competitor_as_category === true;
  const aggregate: SignalStudyAxesV1["aggregate"] = answers.use === "figurative_or_ironic" ? "figurative_or_ironic" : !counted.includes(answers.use) ? "other"
    : competitor && !asCategory ? "competitor" : answers.target === "alternative" && subject.kind !== "alternative" ? "alternative" : "subject";
  return { source_direction: given.direction, direction_probable: weak ? given.direction : null,
    discovery: weak && rules?.direction_discovery_min_probability !== undefined && (given.direction_probability ?? 0) >= rules.direction_discovery_min_probability,
    direction: inverted ? "trigger" : answers.direction, target: answers.target, use: answers.use, alternative_inverted: inverted,
    aggregate, competitor_as_category: asCategory && aggregate === "subject" };
}
/** Roots that enter motive discovery: a direction, counted or sure enough to help discover, about the subject, in a use
 * that counts. Pooled across directions. */
export function signalStudyInMotivePoolV1(template: SignalStudyTemplateV1, axes: SignalStudyAxesV1): boolean {
  const direction = axes.discovery ? axes.direction_probable! : axes.direction;
  return (template.rules.direction_balance !== undefined || template.rules.group_directions.includes(direction)) && signalStudyGroupUsesV1(template.rules).includes(axes.use) && template.rules.group_targets.includes(axes.target)
    && axes.aggregate === "subject";
}
/** The side of the motive pool a post falls on when posts that pull and posts that hold back are grouped apart. A post
 * that does both pulls: its pull is the part a pool of brakes would bury. */
export function signalStudyPoolSideV1(axes: SignalStudyAxesV1): "pull" | "brake" {
  return (axes.discovery ? axes.direction_probable : axes.direction) === "barrier" ? "brake" : "pull";
}
export type SignalStudyGroupingSideV1 = { side: "all" | "pull" | "brake" | "context"; rows: number[]; groups: number };
/**
 * How many groups each part of the pool asks for, given the side of each post. Pooled, as before: one part, grouped
 * only when it has posts for two groups. Apart: each side takes its share of the least and the most groups, about one
 * group per `roots_per_group` posts, and never more groups than it can fill to `min_group`; a side with fewer posts
 * than one group is not grouped. Zero groups means the part is not grouped.
 */
/** Whether a motive pool can be grouped at all: one group's worth of posts when they are grouped by direction (one side
 * can make a group on its own), two groups' worth when the pool is one part. */
export function signalStudyPoolCanGroupV1(posts: number, rules: Pick<SignalStudyTemplateV1["rules"], "min_group" | "group_by_direction">): boolean {
  return posts >= (rules.group_by_direction ? rules.min_group : rules.min_group * 2);
}
export function planSignalStudyGroupingV1(sides: Array<"pull" | "brake" | "context">,
  rules: Pick<SignalStudyTemplateV1["rules"], "roots_per_group" | "min_groups" | "max_groups" | "min_group" | "group_by_direction" | "direction_balance">): SignalStudyGroupingSideV1[] {
  const all = sides.map((_, row) => row), total = all.length;
  if (!rules.group_by_direction) {
    return [{ side: "all", rows: all, groups: total >= rules.min_group * 2 ? Math.max(rules.min_groups, Math.min(rules.max_groups, Math.round(total / rules.roots_per_group))) : 0 }];
  }
  const parts = sides.includes("context") ? ["pull", "brake", "context"] as const : ["pull", "brake"] as const;
  const planned = parts.map(side => {
    const rows = all.filter(row => sides[row] === side), share = rows.length / total;
    if (rows.length < rules.min_group) return { side, rows, groups: 0 };
    const floor = rules.direction_balance && side !== "context" && rows.length >= rules.direction_balance.min_per_side ? 2 : 1;
    const least = Math.max(floor, Math.round(rules.min_groups * share)), most = Math.max(least, Math.round(rules.max_groups * share));
    return { side, rows, groups: Math.min(Math.max(least, Math.min(most, Math.round(rows.length / rules.roots_per_group))), Math.floor(rows.length / rules.min_group)) };
  });
  if (rules.direction_balance) {
    // Reserve minority groups inside the existing sample budget.
    while (planned.reduce((n, part) => n + part.groups, 0) > rules.max_groups) {
      const largest = planned.reduce((a, b) => a.groups >= b.groups ? a : b);
      largest.groups--;
    }
  }
  return planned;
}

export function studyDominantDirection(counts: { trigger: number; barrier: number; tension: number }, line: number) {
  const total = counts.trigger + counts.barrier + counts.tension;
  if (total && counts.trigger / total >= line) return "up" as const;
  if (total && counts.barrier / total >= line) return "down" as const;
  return "mixed" as const;
}

export function studyHasBothDirections(balance: { trigger: number; barrier: number }, min: number,
  motives: ReadonlyArray<{ dominant_direction?: "up" | "down" | "mixed" }>) {
  if (balance.trigger < min || balance.barrier < min) return false;
  // Fewer than two dominant motives on a side means the study does not claim
  // `both_directions`; it is not a failure. The study still completes and the
  // agent reads the motives as they were measured (founder rule: no gate stops a study).
  return motives.filter(m => m.dominant_direction === "up").length >= 2 &&
    motives.filter(m => m.dominant_direction === "down").length >= 2;
}
export type SignalStudyMotiveSupportV1 = { threshold: number; kept: string[];
  merged: Array<{ motive_key: string; into: string; overlap: number; mentions: number }>; too_small: Array<{ motive_key: string; mentions: number }> };
/**
 * Which motives stand, from the posts about the subject confirmed for each. Largest first, a motive that shares
 * `motive_merge_overlap` of its members with a larger one kept before it is the same reason and is set aside; then a
 * motive under `max(motive_min_mentions, motive_min_share × posts about the subject)` is set aside. Counted on the
 * classifier's answers, nothing is asked.
 */
export function signalStudyMotiveSupportV1(args: { motive_keys: string[]; members: Map<string, Set<string>>; subject_roots: number;
  rules: Pick<SignalStudyTemplateV1["rules"], "motive_min_mentions" | "motive_min_share" | "motive_merge_overlap"> }): SignalStudyMotiveSupportV1 {
  const own = (key: string) => args.members.get(key) ?? new Set<string>();
  const threshold = Math.max(args.rules.motive_min_mentions ?? 0, Math.ceil((args.rules.motive_min_share ?? 0) * args.subject_roots));
  const order = [...new Set(args.motive_keys)].sort((left, right) => own(right).size - own(left).size || left.localeCompare(right));
  const standing: string[] = [], merged: SignalStudyMotiveSupportV1["merged"] = [];
  for (const key of order) {
    const members = own(key), line = args.rules.motive_merge_overlap;
    const into = line === undefined || !members.size ? undefined : standing
      .map(other => ({ other, overlap: [...members].filter(root => own(other).has(root)).length / members.size }))
      .filter(item => item.overlap >= line).sort((left, right) => right.overlap - left.overlap || own(right.other).size - own(left.other).size)[0];
    if (into) merged.push({ motive_key: key, into: into.other, overlap: into.overlap, mentions: members.size }); else standing.push(key);
  }
  const too_small = standing.filter(key => own(key).size < threshold).map(key => ({ motive_key: key, mentions: own(key).size }));
  return { threshold, kept: standing.filter(key => own(key).size >= threshold).sort(), merged, too_small };
}
export function signalStudyPermissionForLayerV1(template: SignalStudyTemplateV1, layer: SignalStudyLayerV1): SignalStudyPermissionV1 {
  return template.layers.find(item => item.key === layer)!.permission;
}

// ---------- samples

const rank = (seedText: string, id: string) => createHash("sha256").update(`${seedText}\0${id}`).digest("hex");
/** Cuts a text without leaving half of a character at the end: a lone half cannot be stored as JSON. */
export function cutSignalStudyTextV1(value: string, max_chars: number): string {
  const cut = value.slice(0, max_chars), last = cut.charCodeAt(cut.length - 1);
  return last >= 0xd800 && last <= 0xdbff ? cut.slice(0, -1) : cut;
}
export type SignalStudySampleRowV1 = { root_id: string; text: string; source: "random" | "far" };
/**
 * The examples an agent reads for a group: random ones plus the members farthest
 * from the centre, so its variety is visible. The two blind passes read different
 * examples whenever the group is large enough.
 */
export function sampleSignalStudyGroupV1(args: { group_key: string; members: Array<{ root_id: string; text: string; similarity: number }>;
  random: number; far: number; pass: "a" | "b"; excerpt_chars: number }): SignalStudySampleRowV1[] {
  const excerpt = (value: string) => cutSignalStudyTextV1(value, args.excerpt_chars);
  const byFar = [...args.members].sort((left, right) => left.similarity - right.similarity || left.root_id.localeCompare(right.root_id));
  const farCount = Math.min(args.far, Math.floor(byFar.length / 4)), offset = args.pass === "b" && byFar.length >= 2 * (args.random + farCount) ? 1 : 0;
  const far = byFar.slice(offset * farCount, offset * farCount + farCount);
  const taken = new Set(far.map(row => row.root_id));
  const shuffled = args.members.filter(row => !taken.has(row.root_id)).map(row => ({ row, order: rank(args.group_key, row.root_id) }))
    .sort((left, right) => left.order.localeCompare(right.order)).map(item => item.row);
  const random = shuffled.slice(offset * args.random, offset * args.random + args.random);
  return [...random.map(row => ({ root_id: row.root_id, text: excerpt(row.text), source: "random" as const })),
    ...far.map(row => ({ root_id: row.root_id, text: excerpt(row.text), source: "far" as const }))];
}

// ---------- agent steps: payloads, answer schemas and tolerant validation

const string = { type: "string" } as const, strings = { type: "array", items: string } as const;
const object = (properties: Record<string, unknown>) => ({ type: "object", additionalProperties: false, required: Object.keys(properties), properties });
const wordingWire = object({ name: string, definition: string });
const clean = (value: string) => value.trim().replace(/\s+/gu, " ");
const validKey = (value: string) => /^[a-z][a-z0-9_]{0,119}$/u.test(value);
function usable(value: { name: string; definition: string }) {
  const name = clean(value.name), definition = clean(value.definition);
  return name && definition && name.length <= 160 && definition.length <= 1200 ? { name, definition } : null;
}
export type SignalStudyWordingV1 = { original_language: string; original: { name: string; definition: string }; en: { name: string; definition: string };
  es: { name: string; definition: string } };
const studyContext = (subject: SignalStudySubjectV1) => ({ subject: subject.name, subject_kind: subject.kind, category: subject.category, own_brand: subject.own_brand });

const motiveWire = { type: "array", items: object({ key: string, group_keys: strings, original_language: string, original: wordingWire, en: wordingWire, es: wordingWire }) };
export const SIGNAL_STUDY_MOTIVES_SCHEMA_V1 = object({ motives: motiveWire, insufficient_groups: strings });
/** The answer the naming step asks for. A template that checks the literal use also asks which groups are not about consuming the subject. */
export function signalStudyMotivesSchemaV1(template: Pick<SignalStudyTemplateV1, "rules">) {
  return template.rules.motive_literal_min === undefined ? SIGNAL_STUDY_MOTIVES_SCHEMA_V1 : object({ motives: motiveWire, non_consumption_groups: strings, insufficient_groups: strings });
}
export type SignalStudyGroupV1 = { group_key: string; roots: number; directions: Record<string, number>; sample: SignalStudySampleRowV1[] };
export function buildSignalStudyMotivesPayloadV1(args: { subject: SignalStudySubjectV1; groups: SignalStudyGroupV1[] }): string {
  return JSON.stringify({ study: studyContext(args.subject), groups: args.groups.map(group => ({ key: group.group_key, posts: group.roots, directions: group.directions,
    examples: group.sample.map(row => ({ text: row.text, kind: row.source })) })) });
}
export type SignalStudyMotiveV1 = { motive_key: string; wording: SignalStudyWordingV1; group_keys: string[] };
/** Turns the agent's naming into motives. Every group ends in exactly one motive or is set aside;
 * a group the answer forgot becomes its own unnamed-by-agent leftover and is reported. A group named as not about
 * consuming the subject is set aside first, even when a motive also claims it, and a motive left without groups is
 * reported with its name. */
export function applySignalStudyMotivesV1(args: { groups: SignalStudyGroupV1[]; output: unknown }): { motives: SignalStudyMotiveV1[]; insufficient_groups: string[];
  non_consumption_groups: string[]; uncovered_groups: string[]; rejected: Array<{ key: string; reason: string; name: string }> } {
  const parsed = z.object({ motives: z.array(z.object({ key: z.string(), group_keys: z.array(z.string()), original_language: z.string(),
    original: z.object({ name: z.string(), definition: z.string() }), en: z.object({ name: z.string(), definition: z.string() }),
    es: z.object({ name: z.string(), definition: z.string() }) })).max(200), insufficient_groups: z.array(z.string()),
    non_consumption_groups: z.array(z.string()).optional() }).safeParse(args.output);
  if (!parsed.success) throw new Error("study_motives_output_invalid");
  const known = new Set(args.groups.map(group => group.group_key)), used = new Set<string>(), motives: SignalStudyMotiveV1[] = [];
  const rejected: Array<{ key: string; reason: string; name: string }> = [];
  const aside = [...new Set(parsed.data.non_consumption_groups ?? [])].filter(group => known.has(group)).sort();
  for (const group of aside) used.add(group);
  for (const item of parsed.data.motives) {
    const groups = [...new Set(item.group_keys)].filter(group => known.has(group) && !used.has(group));
    const original = usable(item.original), en = usable(item.en), es = usable(item.es), language = clean(item.original_language);
    const problem = !validKey(item.key) ? "key_invalid" : motives.some(motive => motive.motive_key === item.key) ? "key_taken" : !groups.length ? "no_groups"
      : !original || !en || !es || language.length < 2 || language.length > 35 ? "wording_incomplete" : null;
    if (problem) { rejected.push({ key: item.key, reason: problem, name: clean(item.en.name).slice(0, 160) }); continue; }
    for (const group of groups) used.add(group);
    motives.push({ motive_key: item.key, wording: { original_language: language, original: original!, en: en!, es: es! }, group_keys: groups.sort() });
  }
  const insufficient = [...new Set(parsed.data.insufficient_groups)].filter(group => known.has(group) && !used.has(group));
  for (const group of insufficient) used.add(group);
  return { motives, insufficient_groups: insufficient.sort(), non_consumption_groups: aside, uncovered_groups: [...known].filter(group => !used.has(group)).sort(), rejected };
}

const diagnosticWire = (keys: string[]) => object({ key: { type: "string", enum: keys }, changes_the_force: { type: "boolean" }, reason: string });
export function signalStudyLayersSchemaV1(template: SignalStudyTemplateV1) {
  const layer = { type: "string", enum: [...SIGNAL_STUDY_LAYERS_V1] };
  // The answer is written in this order and without a scratchpad: the diagnostics and the literal proof come before the layer they justify.
  return object({ motives: { type: "array", items: object({ motive_key: string, diagnostics: { type: "array", items: diagnosticWire(template.diagnostics.map(item => item.key)) },
    proof: string, normative_proof: string, layer, permission_override: { type: "string", enum: ["", ...SIGNAL_STUDY_PERMISSIONS_V1] }, permission_override_reason: string,
    parts: { type: "array", items: object({ original_language: string, original: wordingWire, en: wordingWire, es: wordingWire, proof: string, normative_proof: string, layer }) } }) } });
}
export type SignalStudyMotiveSampleV1 = { motive_key: string; name: string; definition: string; sample: SignalStudySampleRowV1[]; rule?: string };
export function buildSignalStudyLayersPayloadV1(args: { template: SignalStudyTemplateV1; subject: SignalStudySubjectV1; motives: SignalStudyMotiveSampleV1[] }): string {
  return JSON.stringify({ study: studyContext(args.subject),
    diagnostics_in_order: args.template.diagnostics.map(item => ({ key: item.key, layer_when_yes: item.layer, question: item.question })),
    permission_by_layer: Object.fromEntries(args.template.layers.map(item => [item.key, item.permission])),
    motives: args.motives.map(motive => ({ key: motive.motive_key, name: motive.name, definition: motive.definition,
      ...(motive.rule ? { decision_rule: motive.rule } : {}), examples: motive.sample.map(row => row.text) })) });
}
export type SignalStudyLayerCodingV1 = { motive_key: string; layer: SignalStudyLayerV1; proof: string | null; normative_proof: string | null;
  diagnostics: Array<{ key: string; changes_the_force: boolean; reason: string }>;
  permission: SignalStudyPermissionV1; permission_override: { permission: SignalStudyPermissionV1; reason: string } | null;
  parts: Array<{ wording: SignalStudyWordingV1; layer: SignalStudyLayerV1; proof: string | null }>; downgraded: string | null };
const literalIn = (quote: string, sample: SignalStudySampleRowV1[]) => { const value = quote.trim(); return value.length >= 8 && sample.some(row => row.text.includes(value)) ? value : null; };
/**
 * Reads one blind pass. The rules that protect the methodology are enforced
 * here, not trusted to the agent: a layer without a literal fragment of one of
 * the motive's examples is `unclear`; cultural without a literal normative
 * fragment is `unclear`; permission follows the layer unless a reason is written.
 */
export function applySignalStudyLayersV1(args: { template: SignalStudyTemplateV1; motives: SignalStudyMotiveSampleV1[]; output: unknown }): SignalStudyLayerCodingV1[] {
  const layer = z.enum(SIGNAL_STUDY_LAYERS_V1);
  const parsed = z.object({ motives: z.array(z.object({ motive_key: z.string(), layer, diagnostics: z.array(z.object({ key: z.string(), changes_the_force: z.boolean(), reason: z.string() })),
    proof: z.string(), normative_proof: z.string(), permission_override: z.string(), permission_override_reason: z.string(),
    parts: z.array(z.object({ original_language: z.string(), original: z.object({ name: z.string(), definition: z.string() }),
      en: z.object({ name: z.string(), definition: z.string() }), es: z.object({ name: z.string(), definition: z.string() }), layer, proof: z.string(), normative_proof: z.string() })) })) }).safeParse(args.output);
  if (!parsed.success) throw new Error("study_layers_output_invalid");
  const answers = new Map(parsed.data.motives.map(item => [item.motive_key, item]));
  return args.motives.map(motive => {
    const answer = answers.get(motive.motive_key);
    const missing: SignalStudyLayerCodingV1 = { motive_key: motive.motive_key, layer: "unclear", proof: null, normative_proof: null, diagnostics: [],
      permission: signalStudyPermissionForLayerV1(args.template, "unclear"), permission_override: null, parts: [], downgraded: "not_answered" };
    if (!answer) return missing;
    const proof = literalIn(answer.proof, motive.sample), normative = literalIn(answer.normative_proof, motive.sample);
    const downgraded = answer.layer === "unclear" ? null : !proof ? "no_literal_proof" : answer.layer === "cultural" && !normative ? "no_normative_proof" : null;
    const final: SignalStudyLayerV1 = downgraded ? "unclear" : answer.layer;
    const override = SIGNAL_STUDY_PERMISSIONS_V1.find(item => item === answer.permission_override), reason = clean(answer.permission_override_reason);
    const byRule = signalStudyPermissionForLayerV1(args.template, final);
    const parts = answer.parts.flatMap(part => {
      const original = usable(part.original), en = usable(part.en), es = usable(part.es), language = clean(part.original_language);
      const partProof = literalIn(part.proof, motive.sample);
      const partLayer: SignalStudyLayerV1 = !partProof || (part.layer === "cultural" && !literalIn(part.normative_proof, motive.sample)) ? "unclear" : part.layer;
      return original && en && es && language.length >= 2 && language.length <= 35
        ? [{ wording: { original_language: language, original, en, es }, layer: partLayer, proof: partProof }] : [];
    });
    return { motive_key: motive.motive_key, layer: final, proof, normative_proof: normative, diagnostics: answer.diagnostics.map(item => ({ ...item, reason: clean(item.reason).slice(0, 1600) })),
      // An override only counts with a written reason, and never rescues an unclear layer.
      permission: override && reason && final !== "unclear" && override !== byRule ? override : byRule,
      permission_override: override && reason && final !== "unclear" && override !== byRule ? { permission: override, reason } : null,
      parts: parts.length >= 2 ? parts : [], downgraded };
  });
}
/** Cohen's kappa between the two blind passes, over motives. 1 when both always agree. */
export function signalStudyLayerKappaV1(a: SignalStudyLayerCodingV1[], b: SignalStudyLayerCodingV1[]): { kappa: number | null; agreement: number | null; disagreements: string[] } {
  const other = new Map(b.map(item => [item.motive_key, item.layer]));
  const pairs = a.flatMap(item => other.has(item.motive_key) ? [[item.motive_key, item.layer, other.get(item.motive_key)!] as const] : []);
  if (!pairs.length) return { kappa: null, agreement: null, disagreements: [] };
  const agreement = pairs.filter(([, left, right]) => left === right).length / pairs.length;
  const expected = SIGNAL_STUDY_LAYERS_V1.reduce((sum, layer) => sum + (pairs.filter(([, left]) => left === layer).length / pairs.length)
    * (pairs.filter(([, , right]) => right === layer).length / pairs.length), 0);
  return { kappa: expected >= 1 ? 1 : (agreement - expected) / (1 - expected), agreement, disagreements: pairs.filter(([, left, right]) => left !== right).map(([motive]) => motive).sort() };
}

// ---------- the layer, read post by post

/** The answer is written in this order and without a scratchpad: the literal proof comes before the layer it justifies. */
export const SIGNAL_STUDY_MENTION_LAYERS_SCHEMA_V1 = object({ posts: { type: "array", items: object({ id: string, proof: string, normative_proof: string,
  layer: { type: "string", enum: [...SIGNAL_STUDY_LAYERS_V1] } }) } });
export const SIGNAL_STUDY_POST_USES_V1 = ["literal", "figurative", "other"] as const;
/** The answer a reading of the layers asks for. A template that checks the literal use also asks, first, how each post uses the word. */
export function signalStudyMentionLayersSchemaV1(template: Pick<SignalStudyTemplateV1, "rules">) {
  return template.rules.motive_literal_min === undefined ? SIGNAL_STUDY_MENTION_LAYERS_SCHEMA_V1 : object({ posts: { type: "array", items: object({ id: string,
    use: { type: "string", enum: [...SIGNAL_STUDY_POST_USES_V1] }, proof: string, normative_proof: string, layer: { type: "string", enum: [...SIGNAL_STUDY_LAYERS_V1] } }) } });
}
export type SignalStudyLayerPostV1 = { id: string; motive_key: string; text: string };
/** One blind reading: every post with the motive it was confirmed for. `order` shuffles the posts so two readings do not see them in the same sequence. */
export function buildSignalStudyMentionLayersPayloadV1(args: { template: SignalStudyTemplateV1; subject: SignalStudySubjectV1;
  motives: Array<{ motive_key: string; name: string; definition: string }>; posts: SignalStudyLayerPostV1[]; order: string }): string {
  const posts = args.posts.map(post => ({ post, rank: rank(args.order, post.id) })).sort((left, right) => left.rank.localeCompare(right.rank)).map(item => item.post);
  return JSON.stringify({ study: studyContext(args.subject),
    diagnostics_in_order: args.template.diagnostics.map(item => ({ key: item.key, layer_when_yes: item.layer, question: item.question })),
    motives: args.motives.map(motive => ({ key: motive.motive_key, name: motive.name, definition: motive.definition })),
    posts: posts.map(post => ({ id: post.id, motive: post.motive_key, text: post.text })) });
}
export type SignalStudyPostLayerV1 = { layer: SignalStudyLayerV1; proof: string | null; downgraded: string | null;
  /** How the post uses the word of the subject, when the reading was asked. */
  use?: (typeof SIGNAL_STUDY_POST_USES_V1)[number] | null };
/**
 * Reads one blind reading. The rules are enforced here, not trusted to the
 * agent: a layer without a literal fragment of that same post is `unclear`, and
 * cultural also needs a literal normative fragment of that post. A post the
 * answer forgot is `unclear`.
 */
export function applySignalStudyMentionLayersV1(args: { posts: SignalStudyLayerPostV1[]; output: unknown }): Map<string, SignalStudyPostLayerV1> {
  const parsed = z.object({ posts: z.array(z.object({ id: z.string(), proof: z.string(), normative_proof: z.string(), layer: z.enum(SIGNAL_STUDY_LAYERS_V1),
    use: z.enum(SIGNAL_STUDY_POST_USES_V1).optional() })) }).safeParse(args.output);
  if (!parsed.success) throw new Error("study_layers_output_invalid");
  const answers = new Map(parsed.data.posts.map(item => [item.id, item]));
  return new Map(args.posts.map(post => {
    const answer = answers.get(post.id);
    if (!answer) return [post.id, { layer: "unclear" as const, proof: null, downgraded: "not_answered" }];
    const literal = (quote: string) => { const value = quote.trim(); return value.length >= 8 && post.text.includes(value) ? value : null; };
    const proof = literal(answer.proof);
    const downgraded = answer.layer === "unclear" ? null : !proof ? "no_literal_proof" : answer.layer === "cultural" && !literal(answer.normative_proof) ? "no_normative_proof" : null;
    return [post.id, { layer: downgraded ? "unclear" : answer.layer, proof, downgraded, ...(answer.use ? { use: answer.use } : {}) }];
  }));
}
/**
 * How literal the posts of each motive are, over every reading that said how a post uses the word. A motive under the
 * line is not about consuming the subject and is set aside; a motive no reading spoke about stands.
 */
export function signalStudyMotiveLiteralV1(args: { posts: SignalStudyLayerPostV1[]; readings: Array<Map<string, SignalStudyPostLayerV1>>; min: number }):
  Array<{ motive_key: string; readings: number; literal: number; share: number | null; stands: boolean }> {
  const byMotive = new Map<string, { readings: number; literal: number }>();
  for (const post of args.posts) {
    const totals = byMotive.get(post.motive_key) ?? { readings: 0, literal: 0 };
    for (const reading of args.readings) {
      const use = reading.get(post.id)?.use;
      if (!use) continue;
      totals.readings += 1; if (use === "literal") totals.literal += 1;
    }
    byMotive.set(post.motive_key, totals);
  }
  return [...byMotive].sort(([left], [right]) => left.localeCompare(right)).map(([motive_key, totals]) => {
    const share = totals.readings ? totals.literal / totals.readings : null;
    return { motive_key, ...totals, share, stands: share === null || share >= args.min };
  });
}
/** A motive set aside keeps its own words, and the note of why says it as a reader takes it. */
export type SignalStudySetAsideV1 = { wording: SignalStudyWordingV1 | null; note: { en: string; es: string } };
const setAsideNote = {
  too_small: { en: "Set aside: too few mentions", es: "Apartado por tener pocas menciones" },
  not_literal: { en: "Set aside: its posts do not use the word literally", es: "Apartado por uso no literal" },
};
/**
 * The motives set aside for their support, each with its wording and its reason. One that holds the same posts as a
 * larger motive is set aside for matching it, and names it; it is not merged into it, the larger one keeps only its own.
 */
export function describeSignalStudyMotiveSupportV1(support: SignalStudyMotiveSupportV1, wording: ReadonlyMap<string, SignalStudyWordingV1>) {
  const name = (key: string) => ({ en: wording.get(key)?.en.name ?? key, es: wording.get(key)?.es.name ?? key });
  return { ...support,
    merged: support.merged.map(item => ({ ...item, reason: "merged" as const, wording: wording.get(item.motive_key) ?? null, into_name: name(item.into),
      note: { en: `Set aside: it matches "${name(item.into).en}"`, es: `Apartado por coincidir con «${name(item.into).es}»` } })),
    too_small: support.too_small.map(item => ({ ...item, reason: "too_small" as const, threshold: support.threshold, wording: wording.get(item.motive_key) ?? null,
      note: setAsideNote.too_small })) };
}
/** The literal use of each motive; one that does not stand keeps its wording and its reason. */
export function describeSignalStudyMotiveLiteralV1(literal: ReturnType<typeof signalStudyMotiveLiteralV1>, wording: ReadonlyMap<string, SignalStudyWordingV1>) {
  return literal.map(item => item.stands ? item : { ...item, reason: "not_literal" as const, wording: wording.get(item.motive_key) ?? null, note: setAsideNote.not_literal });
}
/** Agreement between the two readings, post by post. */
export function signalStudyMentionKappaV1(first: Map<string, SignalStudyPostLayerV1>, second: Map<string, SignalStudyPostLayerV1>): { kappa: number | null; agreement: number | null; n: number } {
  const pairs = [...first].flatMap(([id, coded]) => second.has(id) ? [[coded.layer, second.get(id)!.layer] as const] : []);
  if (!pairs.length) return { kappa: null, agreement: null, n: 0 };
  const agreement = pairs.filter(([left, right]) => left === right).length / pairs.length;
  const expected = SIGNAL_STUDY_LAYERS_V1.reduce((sum, layer) => sum + (pairs.filter(([left]) => left === layer).length / pairs.length)
    * (pairs.filter(([, right]) => right === layer).length / pairs.length), 0);
  return { kappa: expected >= 1 ? 1 : (agreement - expected) / (1 - expected), agreement, n: pairs.length };
}
/**
 * The layer of each motive from its posts: every reading of every post is one
 * vote. A motive takes a layer only when that layer has the required share of
 * the votes; otherwise, or when most votes are `unclear`, it stays `unclear`.
 */
export function decideSignalStudyMotiveLayersV1(args: { template: SignalStudyTemplateV1; posts: SignalStudyLayerPostV1[];
  readings: Array<Map<string, SignalStudyPostLayerV1>>;
  /** For the tiebreak: the layer with the most votes wins when it leads the next one by this share of the votes. */
  lead?: number }): Array<{ motive_key: string; layer: SignalStudyLayerV1; permission: SignalStudyPermissionV1; posts: number;
  votes: Record<string, number>; share: number; proofs: string[] }> {
  const needed = args.template.rules.layer_majority_min ?? 0.6, byMotive = new Map<string, SignalStudyLayerPostV1[]>();
  for (const post of args.posts) { const list = byMotive.get(post.motive_key); if (list) list.push(post); else byMotive.set(post.motive_key, [post]); }
  return [...byMotive].sort(([left], [right]) => left.localeCompare(right)).map(([motive_key, posts]) => {
    const coded = posts.flatMap(post => args.readings.flatMap(reading => reading.has(post.id) ? [reading.get(post.id)!] : []));
    const votes: Record<string, number> = {};
    for (const item of coded) votes[item.layer] = (votes[item.layer] ?? 0) + 1;
    const ranked = Object.entries(votes).sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]));
    const [top, count] = ranked[0] ?? ["unclear", 0], next = ranked[1]?.[1] ?? 0;
    const share = coded.length ? count / coded.length : 0;
    const wins = args.lead === undefined ? share >= needed : coded.length > 0 && (count - next) / coded.length >= args.lead;
    const layer = (wins ? top : "unclear") as SignalStudyLayerV1;
    return { motive_key, layer, permission: signalStudyPermissionForLayerV1(args.template, layer), posts: posts.length, votes, share,
      proofs: [...new Set(coded.flatMap(item => item.layer === layer && item.proof ? [item.proof] : []))].slice(0, 3) };
  });
}

export const SIGNAL_STUDY_BOUNDARY_SCHEMA_V1 = object({ rules: { type: "array", items: object({ motive_key: string, decision_rule: string }) } });
export function buildSignalStudyBoundaryPayloadV1(args: { template: SignalStudyTemplateV1; subject: SignalStudySubjectV1;
  motives: Array<SignalStudyMotiveSampleV1 & { first: SignalStudyLayerCodingV1; second: SignalStudyLayerCodingV1 }> }): string {
  return JSON.stringify({ study: studyContext(args.subject), diagnostics_in_order: args.template.diagnostics.map(item => ({ key: item.key, layer_when_yes: item.layer, question: item.question })),
    motives: args.motives.map(motive => ({ key: motive.motive_key, name: motive.name, definition: motive.definition,
      assessments: [motive.first, motive.second].map(coding => ({ layer: coding.layer, diagnostics: coding.diagnostics })) })) });
}
export function applySignalStudyBoundaryV1(output: unknown, motive_keys: string[]): Map<string, string> {
  const parsed = z.object({ rules: z.array(z.object({ motive_key: z.string(), decision_rule: z.string() })) }).safeParse(output);
  if (!parsed.success) throw new Error("study_boundary_output_invalid");
  return new Map(parsed.data.rules.filter(rule => motive_keys.includes(rule.motive_key) && clean(rule.decision_rule)).map(rule => [rule.motive_key, clean(rule.decision_rule).slice(0, 2400)]));
}

export const SIGNAL_STUDY_CONTRAST_SCHEMA_V1 = object({ motives: { type: "array", items: object({ key: string, original_language: string, original: wordingWire, en: wordingWire, es: wordingWire }) } });
export function buildSignalStudyContrastPayloadV1(args: { subject: SignalStudySubjectV1; rewrite: SignalStudyMotiveSampleV1[]; neighbours: Array<{ motive_key: string; name: string; definition: string }> }): string {
  return JSON.stringify({ study: studyContext(args.subject), rewrite: args.rewrite.map(motive => ({ key: motive.motive_key, name: motive.name, definition: motive.definition,
    examples: motive.sample.map(row => row.text) })), neighbours_read_only: args.neighbours.map(motive => ({ key: motive.motive_key, name: motive.name, definition: motive.definition })) });
}
export function applySignalStudyContrastV1(output: unknown, motive_keys: string[]): Map<string, SignalStudyWordingV1> {
  const parsed = z.object({ motives: z.array(z.object({ key: z.string(), original_language: z.string(), original: z.object({ name: z.string(), definition: z.string() }),
    en: z.object({ name: z.string(), definition: z.string() }), es: z.object({ name: z.string(), definition: z.string() }) })) }).safeParse(output);
  if (!parsed.success) throw new Error("study_contrast_output_invalid");
  const result = new Map<string, SignalStudyWordingV1>();
  for (const item of parsed.data.motives) {
    const original = usable(item.original), en = usable(item.en), es = usable(item.es), language = clean(item.original_language);
    if (motive_keys.includes(item.key) && original && en && es && language.length >= 2 && language.length <= 35) result.set(item.key, { original_language: language, original, en, es });
  }
  return result;
}

// ---------- checks and output

/** A motive or a layer that covers more than the allowed share of the cut points at the definitions, not at the corpus. */
export function signalStudyDominanceV1(args: { template: SignalStudyTemplateV1; directed_roots: number; motives: Array<{ motive_key: string; layer: SignalStudyLayerV1; roots: number }>;
  /** Distinct posts per layer. A post in two motives of one layer counts once; without it the motives are added up. */
  layer_roots?: Record<string, number> }) {
  const limit = args.template.rules.dominance_max, total = Math.max(1, args.directed_roots);
  const byLayer = new Map<string, number>(Object.entries(args.layer_roots ?? {}));
  if (!args.layer_roots) for (const motive of args.motives) byLayer.set(motive.layer, (byLayer.get(motive.layer) ?? 0) + motive.roots);
  const dominant_layers = [...byLayer].filter(([, roots]) => roots / total > limit).map(([layer]) => layer).sort();
  const dominant_motives = args.motives.filter(motive => motive.roots / total > limit).map(motive => motive.motive_key).sort();
  // A dominant layer is rewritten through its largest motives.
  const from_layers = dominant_layers.flatMap(layer => args.motives.filter(motive => motive.layer === layer).sort((a, b) => b.roots - a.roots).slice(0, 3).map(motive => motive.motive_key));
  return { dominant_motives, dominant_layers, rewrite: [...new Set([...dominant_motives, ...from_layers])].sort() };
}
/** Keep declared brands and prices. Mask only contacts before storage and authoring. */
export function redactSignalStudyTextV1(value:string, subject?:Pick<SignalStudySubjectV1,"own_brand"|"competitors">):string {
  const canonical=(v:string)=>v.normalize("NFKD").toLowerCase().replace(/[^\p{L}\p{N}]/gu,"");
  const entities=new Set([subject?.own_brand,...subject?.competitors??[]].filter((v):v is string=>!!v)
    .map(canonical).filter(Boolean));
  // Require phone-like grouping or a national/international length. Exclude decimal prices,
  // year ranges, dates and trailing fragments of larger formatted numbers.
  const phone=/(?<![\p{L}\p{N}$€£.,])(?:\+\d{1,3}[ .-]?)?(?:\(\d{1,4}\)[ .-]?)?\d{1,5}(?:[ .-]\d{1,5}){1,5}(?![\p{L}\p{N}]|[.,]\d)|(?<![\p{L}\p{N}$€£.,])\+?\d{9,15}(?![\p{L}\p{N}]|[.,]\d)/gu;
  return value
    .replace(/[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.[\p{L}]{2,}/giu,"…")
    .replace(phone,(match:string,offset:number,input:string)=>{
      const digits=canonical(match);
      if (digits.length>15 || digits.length<8 && !/^\d{3}-\d{4}$/u.test(match)) return match;
      const before = input.slice(Math.max(0,offset-64),offset);
      const after = input.slice(offset+match.length,offset+match.length+32);
      // A dotted local phone number can have the same shape as a date or a price.
      if (/(?:^|[^\p{L}\p{N}_])(?:tel(?:éfono|efono)?|cel(?:ular)?|whatsapp|móvil|contacto|llama(?:r|me)?|phone|call)(?:\s+(?:al|at))?[\s.:#-]*$/iu.test(before)) return "…";
      const date = /^(?:(\d{1,2})\.(\d{1,2})\.((?:19|20)\d\d)|((?:19|20)\d\d)\.(\d{1,2})\.(\d{1,2}))$/u.exec(match);
      if (date) {
        const day = Number(date[1] ?? date[6]), month = Number(date[2] ?? date[5]), year = Number(date[3] ?? date[4]);
        const parsed = new Date(Date.UTC(year,month-1,day));
        if (parsed.getUTCMonth() === month-1 && parsed.getUTCDate() === day) return match;
      }
      if (/^\d{1,3}(?:\.\d{3}){2,}$/u.test(match) && (
        /^\s+(?:de\s+)?(?:pesos|dólares|euros|reales|soles|COP|MXN|CLP|ARS|USD|EUR|BRL|PEN)\b/iu.test(after) ||
        /\b(?:(?:carro|auto|coche|vehículo|casa|precio|valor|costo)\s+de|costó|cuesta|vale|pagué|sale por)\s+$/iu.test(before)
      )) return match;
      if (entities.has(digits) || /(?:[$€£]|USD|MXN|EUR|CLP|ARS|PEN|COP|BRL|S\/)\s*$/iu.test(input.slice(Math.max(0,offset-32),offset))) return match;
      if (/^(?:19|20)\d\d(?:[ -](?:19|20)\d\d)+$/u.test(match) ||
        /^(?:(?:19|20)\d\d-\d\d?-\d\d?|\d\d?-\d\d?-(?:19|20)\d\d)$/u.test(match))return match;
      return "…";
    })
    .replace(/(?<![\p{L}\p{N}_])@[\p{L}\p{N}_]+(?:\.[\p{L}\p{N}_]+)*/gu,
      handle=>entities.has(canonical(handle)) ? handle : "@…");
}
/** A quote is only shown when it is a literal piece of the source text. This protects what is displayed; it is not a gate on labeling. */
export function verifySignalStudyVerbatimV1(quote: string, source: string): boolean {
  return quote.trim().length > 0 && source.includes(quote);
}

/**
 * Chooses what to show of a post: its longest stretch without user handles or
 * links, cut at a word. The result is always a literal piece of the source.
 */
export function pickSignalStudyVerbatimV1(source: string, max_chars: number): string | null {
  const pieces = source.split(/(?:^|(?<=[^\p{L}\p{N}_]))@[\p{L}\p{N}_.]{2,}|https?:\/\/\S+/gu).map(piece => piece.replace(/^[\s,;:.!?\-–—]+/u, "").trimEnd());
  let best = pieces.sort((left, right) => right.length - left.length)[0] ?? "";
  if (best.length > max_chars) { const cut = best.slice(0, max_chars); best = cutSignalStudyTextV1(cut, Math.max(cut.lastIndexOf(" "), Math.floor(max_chars * 0.6))).trimEnd(); }
  return best.length >= 20 && verifySignalStudyVerbatimV1(best, source) ? best : null;
}

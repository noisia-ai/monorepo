import type { SignalListeningAskedQuestionV1 } from "./signal-listening-questions-v1";
import { compileSignalStudyPositionQuestionsV1, SIGNAL_STUDY_TB_TEMPLATE_V3_13, type SignalStudySubjectV1 } from "./signal-study-v1";

/**
 * How the people who talk about a brand's subject stand toward it. `consumption`: they consume it or not, and a study
 * asks for their reasons to choose it and their barriers to it, as every study did. `position`: the subject is a matter
 * of public debate (an industry, a project, a policy) and they support it or oppose it. A brand that says nothing is
 * `consumption`.
 */
export type SignalStudyStanceKindV1 = "consumption" | "position";
export const SIGNAL_STUDY_STANCE_KINDS_V1: readonly SignalStudyStanceKindV1[] = ["consumption", "position"];
export const SIGNAL_STUDY_STANCE_DEFAULT_V1: SignalStudyStanceKindV1 = "consumption";

/**
 * The direction of a mention toward a subject of public debate, asked as two questions with a yes or a no each: does
 * the speaker support it, and does the speaker oppose it. Each comes back with a probability, and ONE line reads both:
 * the same number for support and for opposition, so the line cannot tilt the balance between them.
 *
 * It replaces, for a brand whose stance is `position`, the one question with four options a study asks of consumers.
 * Measured on a real brand (11 December 2026). Against two blind readers, on voices of people, at the line below: what
 * it calls support is support for both readers in 74 % (60–85) and it finds 32 of 37; opposition, 86 % and 57 of 64.
 * The question for consumers, at its own line, found 19 of 37 with 46 %. Against a table coded by hand, on a third of
 * its voices set apart before this wording was read against them: 6 of 12 supports and 48 of 58 oppositions, where
 * the question for consumers found 1 and 37. Support is still under-read: 10.9 % of the voices that take a side,
 * where the hand-coded table has 17.1 %. The gap is smaller, not closed.
 */
export const SIGNAL_POSITION_DIRECTION_V1 = Object.freeze({
  contract_version: "signal-position-direction-v1" as const,
  /** The least probability at which a yes counts, for support and for opposition alike. */
  line: 0.6,
  shared: "The target is a matter of public debate: an industry, a project, a policy or a development; a specific project, site or company of it is an instance of the target. Only the speaker's own stance counts: what a politician, a company, an expert or another person says or defends, relayed without the speaker making it their own, is not a stance of the speaker. An investor's interest in how profitable the target is, or in a stock or a fund exposed to it, is not a stance toward the target. Read irony for what it means: mock praise is opposition or no stance, never support. A claim counts in the third person, and also when it comes as a question that casts doubt on the target or as a joke that carries the claim.",
  support: Object.freeze({ question: "Does the speaker express support of their own for the target, in the study of {{subject}}?",
    true: "The speaker's own support for the target: they want it, welcome it, defend it or are proud of it; they give a reason in its favour, such as jobs, investment, development, technology, competitiveness, sovereignty or a need it covers; or they state or endorse a claim that speaks for it, such as that it brings progress, that its harms are exaggerated or already solved, or that opposing it is a mistake. Fragments of this kind: \"this is great news for the region\", \"we need more of these\", \"finally, real investment and jobs\", \"it uses far less than people say\", \"those who oppose it do not understand what is at stake\". It is not support: relaying that someone else supports it; liking it as an investment; a sarcastic remark or a joke that only names it.",
    false: "The speaker expresses no support of their own for the target: they oppose it, take no side, only relay what someone else says or defends, talk about it as an investment, or praise it in mockery." }),
  opposition: Object.freeze({ question: "Does the speaker express opposition of their own to the target, in the study of {{subject}}?",
    true: "The speaker's own opposition to the target: they reject it, fear it or protest it; they give a reason against it, such as what it takes or uses up, what it harms (the environment, health, a community), what it costs the public, how little it gives back, or how it was decided (no consultation, secrecy, corruption); or they state or endorse a claim that speaks against it, also when the claim comes as a suspicious question, as irony or as a joke. Fragments of this kind: \"they will leave us with nothing\", \"we do not want it here\", \"who really benefits from this?\", \"all that for a handful of jobs\", \"another gift to foreign companies\".",
    false: "The speaker expresses no opposition of their own to the target: they support it, take no side, only relay what someone else says or objects, or name it in passing." }),
});

export type SignalPositionDirectionQuestionsV1 = Record<"support" | "opposition", SignalListeningAskedQuestionV1>;
/**
 * The two questions, written with the exact subject of a study. `rules` are the instructions the study gives every
 * question of its own; what is particular to a subject of public debate follows them. Both go in one request.
 */
export function compileSignalPositionDirectionV1(args: { model: string; rules: string; subject: SignalStudySubjectV1; label: string }): SignalPositionDirectionQuestionsV1 {
  return compileSignalStudyPositionQuestionsV1({ ...args, wording: SIGNAL_POSITION_DIRECTION_V1 });
}

/**
 * The two questions as the listening asks them of the mentions that name a brand's category, for the screens. They are
 * the ones a study of that category asks: the same rules (those of template r16b-v3.13, named here by its version so a
 * later template does not move them) and the category as the subject. Same questions and same reading of a mention,
 * so the answer is one: what the screens show and what such a study counts cannot differ for a mention.
 */
export function compileSignalPositionListeningV1(model: string, category: string): SignalPositionDirectionQuestionsV1 {
  return compileSignalPositionDirectionV1({ model, rules: SIGNAL_STUDY_TB_TEMPLATE_V3_13.instructions, label: "listening",
    subject: { kind: "category", name: category, category, own_brand: category, competitors: [], alternatives: [] } });
}

/**
 * Reads the two answers with one line. Support alone is a trigger, opposition alone a barrier, both together mixed,
 * neither none: the four sides a study of consumers gives, so everything that counts them reads this the same way.
 * At the line counts: 0.6 is a yes at a line of 0.6.
 */
export function readSignalPositionDirectionV1(answer: { support: number; opposition: number }, line: number = SIGNAL_POSITION_DIRECTION_V1.line): "trigger" | "barrier" | "mixed" | "none" {
  if (![answer.support, answer.opposition, line].every(value => typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1)) throw new Error("position_direction_invalid");
  const support = answer.support >= line, opposition = answer.opposition >= line;
  return support && opposition ? "mixed" : support ? "trigger" : opposition ? "barrier" : "none";
}

import { createHash } from "node:crypto";
import { z } from "zod";
import { imagePlan, sceneSchema } from "../study-spec/image-plan";
import { message, metered, object, type Services } from "./config-agent";
import { bakePhoto, contactSheet } from "./media";
import type { resolveStyle } from "./layers";

export { imagePlan, sceneSchema };

// House photography, synchronized with the editorial guide. Scene data is never written to disk.
export const STYLE = {
  photograph:
    "A real documentary photograph, taken on location by a photojournalist on 35mm film, for the page of a consumer research study. Candid: the people are caught in the middle of the moment, not posing and not looking at the camera. It must read as an honest photograph of real people in a real place: never a cutout on a blank background, never a digital illustration, never a stock photo.",
  person:
    "The people are ordinary people, not models and not attractive stock faces: plain, everyday faces with lines, pores, stubble, glasses or freckles, uneven hair, everyday clothes, and the age, build and hair written in the moment. They are the only things in the frame with full tone and a little muted, natural color. Their faces and bodies carry the emotion named in the moment below, which comes from the study and is not always worry. When a face is visible it is natural and asymmetrical, mid-expression, never retouched. A soft luminous haze wraps the people and fades the lower edges of the frame into light. Anaglyph chromatic split on the edges of the people only: a coral-red fringe (#D91441) on one side and a cyan fringe (#009CA8) on the other, like a slightly misregistered print.",
  place:
    "Around them, the real place where the moment happens, sharp enough to be recognized but pushed far back. The whole place is black and white, including the ground, the sky, plants and other bystanders far back; only the main people keep color. The place is very high-key and low contrast, washed toward white so it almost melts into the paper, as if the exposure were set for the people. The time of day still reads in the direction and quality of the light (hard midday sun, low golden sun, blue dusk, a single lamp), but even a night scene stays pale. Real architecture, furniture and objects with natural perspective. The edges of the frame fade to white.",
  finish:
    "Fine photochemical grain over the whole frame. Editorial and specific: the distance, placement, number of people and energy of the photograph come from the moment below, not from a template.",
  never:
    "Never: text, letters, numbers, logos, brand names, readable documents, labels or screens (a screen shows only a soft blur), watermarks, celebrities or public figures, children. No one looks into the camera. No stock-photo gestures: no hand on the forehead, no head in the hands, no one staring at a letter in despair, unless the moment asks for it. No plastic skin, no perfectly symmetrical faces. No person isolated on a white or transparent background. No fictional characters, costumes or third-party intellectual property.",
  portrait:
    "Vertical 2:3 frame. Use the camera distance and the placement written in the moment; do not default to one person standing off-center. Keep heads, faces and hands well inside the frame.",
  cover:
    "Horizontal 3:2 frame. Use the camera distance and the placement written in the moment. Keep the people and the action inside the central band of the frame: it will be cropped to 16:9 and to 1.85:1.",
  divider: "All people and action on the right half of the horizontal frame. Only pale surroundings in the left third.",
  study: "Study",
  residents: "The people look like everyday residents of",
  moment: "The emotion is",
  end: "No readable signs, logos, labels or text anywhere.",
} as const;
type Plan = z.infer<typeof imagePlan>;
type Scene = z.infer<typeof sceneSchema>;
export type Traits = Pick<Scene, "people" | "face" | "emotion" | "camera" | "light" | "setting"> & {
  phone: boolean;
  paper: boolean;
};
// Both the stored plan and resumed requests pass through the same strict
// schema, which fixes field order and includes the crop and all text boxes.
export function sceneHash(scene: Scene) {
  return createHash("sha256")
    .update(JSON.stringify(sceneSchema.parse(scene)))
    .digest("hex");
}
const regions = new Intl.DisplayNames("en", { type: "region", fallback: "none" });
function residents(market: string) {
  return market
    .split(/,\s*/)
    .map((value) => (/^[A-Z]{2}$/.test(value) ? (regions.of(value) ?? value) : value))
    .join(", ");
}
export function traits(s: Scene): Traits {
  const { people, face, emotion, camera, light, setting } = s;
  return {
    people,
    face,
    emotion,
    camera,
    light,
    setting,
    phone: /phone.{0,25}ear/i.test(s.brief),
    paper: /(paper|letter).{0,25}hand|hold.{0,20}(paper|letter)/i.test(s.brief),
  };
}
const forbidden =
  /\b(?:children|child|teen(?:ager)?s?|kids?|infants?|bab(?:y|ies)|minors?|niñ[oa]s?|menor(?:es)?|celebrity|celebrities|public figure|costumes?|mascots?|characters?|logo[s]?|brand(?:ed)?|legible|readable|watermarks?|text|lettering|disfraz|marcas?|texto|looking (?:at|into) the camera|hand on (?:the |his |her )?forehead|head in (?:the |his |her )?hands|(?:[0-9]|1[0-7])[ -]year[ -]old)\b/iu;
/** A rejected scene plan, with the scene or the axis to change so the agent can fix it in one try. */
export class SceneIssue extends Error {
  constructor(
    code: "unsafe_brief" | "repeated_scene",
    readonly scene?: string,
    readonly axis?: string,
  ) {
    super(code);
  }
}
export function checkScenes(plan: Pick<Plan, "scenes">, previous: Traits[] = [], related: Traits[] = []) {
  if (new Set(plan.scenes.map((s) => s.key)).size !== plan.scenes.length) throw Error("duplicate_scene");
  for (const s of plan.scenes) {
    // finding reaches the image prompt too: a theme in the agent's words, never a quote or an account.
    if (/["“”«»]|@\w/.test(s.finding)) throw new SceneIssue("unsafe_brief", s.key, "finding");
    const description = [s.brief, s.place, s.camera, s.light, s.emotion]
      .join(" ")
      .replaceAll(STYLE.end, "")
      .replace(
        /\b(?:no|without) (?:prints, letters or |readable |visible )?(?:logos?|labels?|text|children|brands?)\b/gi,
        "",
      );
    if (forbidden.test(description)) throw new SceneIssue("unsafe_brief", s.key);
  }
  const current = plan.scenes.map(traits);
  const distinct = (rows: Traits[], k: keyof Traits) =>
    new Set(rows.map((s) => String(s[k]).toLowerCase().trim())).size;
  const varied = ["emotion", "light", "camera"] as const;
  if (current.length > 1) {
    const axis =
      varied.find((k) => distinct(current, k) < current.length) ??
      (distinct(current, "people") < 2 ? "people" : distinct(current, "setting") < 2 ? "setting" : undefined);
    if (axis) throw new SceneIssue("repeated_scene", undefined, axis);
  }
  // Historical repetition is a prompt for variety. It can never veto a new study.
  const similar = current.some((scene) =>
    related.some((prior) => varied.every((key) => scene[key].trim().toLowerCase() === prior[key].trim().toLowerCase())),
  );
  const all = [...previous, ...current];
  return (
    similar ||
    all.some((t) => all.filter((v) => v.emotion.toLowerCase() === t.emotion.toLowerCase()).length > 2) ||
    all.filter((t) => t.face === "visible").length <= all.length / 2 ||
    all.filter((t) => t.people === 1).length > all.length / 2 ||
    all.filter((t) => t.phone).length > 2 ||
    all.filter((t) => t.paper).length > 3
  );
}
export function promptBlocks(plan: Plan, s: Scene, style: ReturnType<typeof resolveStyle>, retry = false) {
  const [a, b] = style.settings.fringe ?? ["#D91441", "#009CA8"];
  return [
    STYLE.photograph,
    STYLE.person.replace("#D91441", a).replace("#009CA8", b),
    STYLE.place,
    STYLE.finish + " " + style.theme.image.style,
    STYLE[s.shape],
    STYLE.never,
    STYLE.study + ": " + plan.title + ". " + plan.dek,
    STYLE.residents + " " + residents(plan.market) + ".",
    `${s.camera}. ${s.people} adults, faces ${s.face}. ${s.brief}. Plain clothes with no prints, letters or logos. All objects unmarked, bottles with no labels, screens blurred. ${STYLE.moment} ${s.emotion}: ${s.finding}.` +
      (retry
        ? " Reframe with natural hands, candid faces, flawless perspective, blank surfaces and clear white copy space."
        : ""),
    `${s.setting}, ${s.light}. ${s.place.replace(STYLE.end, "")} ${STYLE.end}`,
  ];
}
const hard = ["readable_text", "logo", "watermark", "public_figure", "minor", "broken_anatomy"];
const defects = [...hard, "camera_gaze", "stock_gesture", "framing", "light", "repetition", "other"];
const reviewSchema = z
  .object({ defects: z.array(z.string().refine((code) => defects.includes(code))).max(20) })
  .strict();
type Archive = {
  wait?: (ms: number) => Promise<void>;
  backup: (file: Buffer, metadata: Record<string, unknown>) => Promise<void>;
  save: (file: Buffer, metadata: Record<string, unknown>, receipt?: string) => Promise<string>;
  note: (candidate: string, fields: Record<string, unknown>) => Promise<void>;
};
export async function generate(
  services: Services,
  style: ReturnType<typeof resolveStyle>,
  plan: Plan,
  key: string,
  history: { published: Traits[]; related: Traits[]; photos?: Buffer[]; archive: Archive },
  bake = bakePhoto,
  resume?: { attempt: number; png?: string; candidate?: string },
) {
  if (style.theme.image.no_photos || !style.theme.image.count) return { warning: "disabled" } as const;
  const suggestVariety = checkScenes(plan, history.published, history.related);
  const scene = plan.scenes.find((s) => s.key === key);
  if (!scene) throw Error("unknown_scene");
  const { env } = services;
  if ((!env.OPENAI_API_KEY && !resume?.png) || !env.ANTHROPIC_API_KEY) {
    console.warn("study_photo_failed", { reason: "unavailable" });
    return { warning: "without_photo", reason: "unavailable", background: "tema" } as const;
  }
  const model = env.STUDY_IMAGE_MODEL ?? "gpt-image-2.6-sunburst";
  const size = scene.shape === "portrait" ? "1024x1536" : "1536x1024";
  const reserve = Number(env.NOISIA_STUDY_IMAGE_MICRO_USD ?? 200000);
  const cap = Math.min(
    Number(env.NOISIA_STUDY_AGENT_CAP_MICRO_USD),
    Number(env.NOISIA_STUDY_IMAGE_CAP_MICRO_USD ?? reserve * 15),
  );
  let rejectedCandidate: string | undefined;
  for (let attempt = resume?.attempt ?? 0; attempt < 2; attempt++) {
    const blocks = promptBlocks(plan, scene, style, !!attempt);
    if (suggestVariety)
      blocks[8] += " Vary the candid gesture and arrangement of people. Avoid phones and paper props.";
    const prompt = blocks.join("\n\n");
    const metadata = {
      prompt,
      model,
      size,
      scene: key,
      sceneHash: sceneHash(scene),
      market: plan.market,
      industry: plan.industry,
      traits: traits(scene),
      styleHash: createHash("sha256")
        .update(JSON.stringify({ ...STYLE, fringe: style.settings.fringe }))
        .digest("hex"),
      date: new Date().toISOString(),
      attempt: attempt + 1,
    };
    let stage: "generation_failed" | "bake_failed" | "review_failed" = "generation_failed";
    let status: number | undefined,
      candidate = attempt === resume?.attempt ? resume.candidate : undefined;
    const preserve = async (png: string, receipt?: string) => {
      const file = Buffer.from(png, "base64");
      // Retries here persist the same bytes under the same key. Never buy a replacement for a storage failure.
      const delays = [150, 300, 600, 1200, 2400, 4800];
      const wait = history.archive.wait ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
      for (let write = 0; write <= delays.length; write++) {
        try {
          candidate = await history.archive.save(file, { ...metadata, reason: "pending", receipt }, receipt);
          return;
        } catch {
          console.warn("study_photo_archive_failed", { attempt: attempt + 1, write: write + 1 });
          if (write < delays.length) await wait(delays[write]!);
        }
      }
      try {
        await history.archive.backup(file, { ...metadata, receipt });
      } catch {
        console.error("study_photo_backup_failed");
        throw Error("backup_unavailable");
      }
      throw Error("archive_failed");
    };
    let bakedBoxes = scene.boxes;
    const failure = async (reason: string, issues?: string[]) => {
      const fields = { reason, ...(issues ? { defects: issues } : {}), ...(status !== undefined ? { status } : {}) };
      console.warn("study_photo_failed", { ...fields, attempt: attempt + 1 });
      if (candidate)
        await history.archive.note(candidate, {
          ...fields,
          ...(bakedBoxes !== scene.boxes ? { rebaked: metadata.sceneHash } : {}),
        });
      return {
        warning: "without_photo" as const,
        background: "tema" as const,
        ...fields,
        ...(reason === "low_luminance"
          ? {
              arreglo:
                "La caja pisa la foto. Muévela al lado blanco o pide la foto con el sujeto del otro lado. Conserva la clave para reutilizar la candidata.",
            }
          : {}),
      };
    };
    try {
      const png =
        (attempt === resume?.attempt ? resume.png : undefined) ??
        (await metered(
          services,
          {
            kind: "image",
            rejectedCandidate,
            scene: key,
            version: { hash: sceneHash(scene), spec: scene },
            model,
            reserve,
            cap,
            pending: { plan, attempt },
          },
          async (charge, receipt) => {
            const response = await services.fetch("https://api.openai.com/v1/images/generations", {
              method: "POST",
              redirect: "error",
              signal: AbortSignal.timeout(400000),
              headers: { Authorization: "Bearer " + env.OPENAI_API_KEY, "Content-Type": "application/json" },
              body: JSON.stringify({
                model,
                size,
                prompt,
                quality: "high",
                output_format: "png",
                background: "opaque",
                n: 1,
              }),
            });
            status = response.status;
            if (!response.ok) {
              if (response.status >= 400 && response.status < 500) charge(0);
              throw Error("generation_failed");
            }
            charge(reserve);
            const raw = z
              .object({ data: z.array(z.object({ b64_json: z.string().min(4).max(20000000) })).length(1) })
              .parse(await response.json()).data[0]!.b64_json;
            await preserve(raw, receipt);
            return raw;
          },
        ));
      if (!candidate) await preserve(png); // Pauses made before candidate storage.
      if (!candidate) throw Error("archive_failed");
      status = undefined;
      stage = "bake_failed";
      let file: Buffer;
      try {
        file = await bake(png, scene.shape, scene.boxes);
      } catch {
        // Translate the group intact. Never shrink a box, overlap neighbours
        // or change the photo to make the luminance test pass.
        const left = Math.min(...scene.boxes.map(([x]) => x));
        bakedBoxes = scene.boxes.map(([x, y, right, bottom]) => [x - left, y, right - left, bottom]);
        file = await bake(png, scene.shape, bakedBoxes);
      }
      const sheet = history.photos ? await contactSheet([file, ...history.photos]) : undefined;
      stage = "review_failed";
      const reviewed = await message(
        services,
        "review",
        "Inspect the first photo. Report only observed defects. Hard defects are readable text, logos, watermarks, public figures, minors and broken anatomy. Report gaze, stock gestures, lighting, framing and repeated poses as separate warnings. Never infer a defect from a reference tile. Return an empty list when clear.",
        [
          { type: "image", source: { type: "base64", media_type: "image/png", data: png } },
          ...(sheet ? [{ type: "image", source: { type: "base64", media_type: "image/jpeg", data: sheet } }] : []),
          {
            type: "text",
            text: "List defects in the first photo. Use any contact sheet only to assess repetition.",
          },
        ],
        object({ defects: { type: "array", items: { type: "string", enum: defects } } }),
        key,
        { plan, attempt, png, candidate },
      );
      const issues = [...new Set(reviewSchema.parse(reviewed).defects)];
      if (issues.some((code) => hard.includes(code))) {
        const rejected = await failure("review_rejected", issues);
        if (!attempt) {
          rejectedCandidate = candidate;
          continue;
        }
        return rejected;
      }
      return { file, metadata: { ...metadata, candidate, warnings: issues, baked: true, bakedBoxes } };
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      if (
        [
          "scene_busy",
          "backup_unavailable",
          "scene_limit",
          "cap",
          "theme_changed",
          "limit",
          "study_forbidden",
          "invalid_price",
          "archive_failed",
        ].includes(code)
      ) {
        console.warn("study_photo_interrupted", { code, attempt: attempt + 1 });
        throw error;
      }
      if (stage === "bake_failed" && code.includes("low_luminance")) return failure("low_luminance");
      const timeout = error instanceof Error && (/^(Abort|Timeout)Error$/.test(error.name) || /timeout/i.test(code));
      return failure(timeout ? "timeout" : stage);
    }
  }
  throw Error("invalid_attempt");
}

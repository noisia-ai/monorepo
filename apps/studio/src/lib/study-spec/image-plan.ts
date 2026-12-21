import { z } from "zod";

const word = z.string().trim().min(1).max(100);
const text = z.string().trim().min(3).max(800);
const coord = z.number().int().min(0).max(1920);
export const sceneSchema = z
  .object({
    key: word,
    shape: z.enum(["cover", "divider", "portrait"]),
    finding: text,
    people: z.number().int().positive().max(50),
    face: z.enum(["visible", "profile", "hidden"]),
    emotion: word,
    camera: word,
    light: word,
    setting: z.enum(["inside", "outside"]),
    brief: text,
    place: text,
    boxes: z
      .array(z.tuple([coord, coord, coord, coord]))
      .min(1)
      .max(5),
  })
  .strict()
  .refine(
    ({ shape, boxes }) => {
      const [width, height] = shape === "portrait" ? ([1024, 1536] as const) : ([1920, 1080] as const);
      return boxes.every(
        ([x, y, right, bottom]) => x < right && y < bottom && right <= width && bottom <= height,
      );
    },
    { message: "invalid_box", path: ["boxes"] },
  );

export const imageStyle = z
  .object({ scenes: z.array(sceneSchema).max(15), count: z.number().int().min(0).max(15) })
  .strict()
  .refine(({ count, scenes }) => count === scenes.length, { message: "scene_count", path: ["count"] })
  .refine(({ scenes }) => new Set(scenes.map((scene) => scene.key)).size === scenes.length, {
    message: "duplicate_scene",
    path: ["scenes"],
  });

export const imagePlan = z
  .object({
    title: text,
    dek: text,
    market: word,
    industry: word,
    scenes: z.array(sceneSchema).min(1).max(15),
  })
  .strict();

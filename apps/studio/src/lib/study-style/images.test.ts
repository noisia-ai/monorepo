import test from "node:test";
import assert from "node:assert/strict";
import { imagePlan, checkScenes, generate, promptBlocks, traits } from "./images";
import { resolveStyle } from "./layers";
import type { Services } from "./config-agent";
import { offline, bakePhoto, contactSheet } from "./media";
const style = resolveStyle([]);
const plan = imagePlan.parse({
  title: "Synthetic study",
  dek: "A shorter wait",
  market: "Synthetic market",
  industry: "Synthetic category",
  scenes: [
    {
      key: "a",
      shape: "cover",
      brief: "Two adults with short hair exchange glances",
      place: "A bright shop in the city",
      people: 2,
      face: "visible",
      emotion: "relief",
      camera: "wide",
      light: "morning",
      setting: "inside",
      finding: "The wait is over",
      boxes: [[40, 10, 300, 90]],
    },
    {
      key: "b",
      shape: "divider",
      brief: "An adult in a coat folds a scarf",
      place: "A small street by the square",
      people: 1,
      face: "visible",
      emotion: "delight",
      camera: "close",
      light: "night",
      setting: "outside",
      finding: "A quick choice",
      boxes: [[40, 10, 300, 90]],
    },
  ],
});
const history = { published: [], related: [] };
test("ten ordered blocks, white-label colors and diversity across studies", () => {
  checkScenes(plan);
  const blocks = promptBlocks(plan, plan.scenes[1]!, { ...style, settings: { fringe: ["#123456", "#789abc"] } });
  assert.equal(blocks.length, 10);
  assert.match(blocks[1]!, /#123456/);
  assert.match(blocks[4]!, /right half/);
  assert.match(blocks[9]!, /text anywhere\.$/);
  assert.equal(checkScenes(plan, [], plan.scenes.map(traits)), true);
  assert.equal(checkScenes(plan, [...plan.scenes, ...plan.scenes].map(traits)), true);
  const duplicate = structuredClone(plan);
  duplicate.scenes[1]!.emotion = duplicate.scenes[0]!.emotion;
  assert.throws(() => checkScenes(duplicate), /repeated/);
  const unsafe = structuredClone(plan);
  unsafe.scenes[0]!.brief = "Children outside";
  assert.throws(() => checkScenes(unsafe), /unsafe/);
});
test("a rejected scene plan names the scene or the axis to change", () => {
  const issue = (change: (p: typeof plan) => void) => {
    const copy = structuredClone(plan);
    change(copy);
    try {
      checkScenes(copy);
    } catch (error) {
      return error as Error & { scene?: string; axis?: string };
    }
    assert.fail("expected a rejection");
  };
  const light = issue((p) => (p.scenes[1]!.light = p.scenes[0]!.light));
  assert.equal(light.message, "repeated_scene");
  assert.equal(light.axis, "light");
  const setting = issue((p) => (p.scenes[1]!.setting = p.scenes[0]!.setting));
  assert.equal(setting.axis, "setting");
  const unsafe = issue((p) => (p.scenes[1]!.brief = "Children outside"));
  assert.deepEqual([unsafe.message, unsafe.scene], ["unsafe_brief", "b"]);
  // finding reaches the image prompt: no quoted text and no account handles.
  for (const finding of ['"Está carísimo", dijo', "Como dijo @cuenta"]) {
    const quoted = issue((p) => (p.scenes[0]!.finding = finding));
    assert.deepEqual([quoted.message, quoted.scene, quoted.axis], ["unsafe_brief", "a", "finding"]);
  }
});
test("one shot, one retry after review, every call has a reservation and receipt", async () => {
  const events: string[] = [];
  let images = 0;
  const services: Services = {
    env: { ANTHROPIC_API_KEY: "synthetic", OPENAI_API_KEY: "synthetic", NOISIA_STUDY_AGENT_CAP_MICRO_USD: "1000000" },
    billing: {
      reserve: async (c) => {
        events.push(c.kind);
        return c.kind;
      },
      settle: async (id) => {
        events.push("settled " + id);
      },
    },
    fetch: async (url, init) => {
      const request = JSON.parse(String(init!.body));
      if (String(url).endsWith("images/generations")) {
        images++;
        assert.equal(request.n, 1);
        assert.equal(request.size, "1536x1024");
        assert.equal(request.quality, "high");
        return Response.json({ data: [{ b64_json: "cG5n" }] });
      }
      assert.equal(request.model, "claude-sonnet-4-6");
      return Response.json({
        model: request.model,
        usage: { input_tokens: 10, output_tokens: 10 },
        stop_reason: "end_turn",
        content: [{ type: "text", text: JSON.stringify({ pass: images === 2 }) }],
      });
    },
  };
  const photo = await generate(services, style, plan, "a", history, async () => Buffer.from("photo"));
  assert.equal(photo.file?.toString(), "photo");
  assert.equal(photo.metadata?.styleHash.length, 64);
  assert.equal(Object.hasOwn(photo.metadata!, "cost"), false);
  assert.equal(images, 2);
  assert.deepEqual(events, Array(2).fill(["image", "settled image", "review", "settled review"]).flat());
  // A paused visual check reuses the paid image, including on the last allowed attempt.
  events.length = 0;
  const reviewed = await generate(services, style, plan, "a", history, async () => Buffer.from("saved"), {
    attempt: 1,
    png: "cG5n",
  });
  assert.equal(reviewed.file?.toString(), "saved");
  assert.deepEqual(events, ["review", "settled review"]);
  assert.equal(images, 2);
  style.theme.image.no_photos = true;
  assert.deepEqual(await generate(services, style, plan, "a", history), { warning: "disabled" });
  assert.equal(images, 2);
});
test("real baked JPEG passes on the white side only", { skip: process.env.NOISIA_STUDY_BROWSER !== "1" }, async () => {
  const source = await offline((page) =>
    page.evaluate(() => {
      const c = document.createElement("canvas");
      c.width = 1536;
      c.height = 1024;
      c.getContext("2d")!.fillRect(0, 0, 1536, 1024);
      return c.toDataURL().split(",")[1]!;
    }),
  );
  const jpeg = await bakePhoto(source, "cover", [[10, 10, 400, 400]]);
  assert.ok((await contactSheet([jpeg, jpeg])).length > 100);
  assert.equal(jpeg.subarray(0, 2).toString("hex"), "ffd8");
  await assert.rejects(bakePhoto(source, "divider", [[1400, 10, 1800, 600]]), /low_luminance/);
});

test("photo prompts expand regional codes in English and preserve free-form markets", () => {
  const residents = (market: string) => promptBlocks({ ...plan, market }, plan.scenes[0]!, style)[7];
  assert.equal(residents("MX, AR"), "The people look like everyday residents of Mexico, Argentina.");
  assert.equal(residents("GB"), "The people look like everyday residents of United Kingdom.");
  assert.equal(residents("Synthetic market"), "The people look like everyday residents of Synthetic market.");
});

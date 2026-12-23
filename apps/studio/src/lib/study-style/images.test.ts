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
const history = {
  published: [],
  related: [],
  archive: { backup: async () => {}, save: async () => "a_000000000001", note: async () => {} },
};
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
        content: [{ type: "text", text: JSON.stringify({ defects: images === 2 ? [] : ["readable_text"] }) }],
      });
    },
  };
  const photo = await generate(services, style, plan, "a", history, async () => Buffer.from("photo"));
  assert.equal(photo.warning, undefined);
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
  assert.equal(reviewed.warning, undefined);
  assert.equal(reviewed.file?.toString(), "saved");
  assert.deepEqual(events, ["review", "settled review"]);
  assert.equal(images, 2);
  style.theme.image.no_photos = true;
  assert.deepEqual(await generate(services, style, plan, "a", history), { warning: "disabled" });
  assert.equal(images, 2);
});
test(
  "real JPEG is independent of the copy boxes and rejects dark areas",
  { skip: process.env.NOISIA_STUDY_BROWSER !== "1" },
  async () => {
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
    assert.deepEqual(await bakePhoto(source, "cover", [[20, 20, 500, 350]]), jpeg);
    await assert.rejects(bakePhoto(source, "divider", [[1400, 10, 1800, 600]]), /low_luminance/);
    await assert.rejects(bakePhoto(source, "divider", [[1940, 10, 2400, 100]]), /invalid_box/);
  },
);
function rig(t: import("node:test").TestContext, behavior: string[] = []) {
  const events: string[] = [],
    notes: Record<string, unknown>[] = [],
    originals: Buffer[] = [],
    logs: string[] = [];
  t.mock.method(console, "warn", (...args: unknown[]) => logs.push(JSON.stringify(args)));
  const services: Services = {
    env: { ANTHROPIC_API_KEY: "synthetic", OPENAI_API_KEY: "synthetic", NOISIA_STUDY_AGENT_CAP_MICRO_USD: "3000000" },
    billing: {
      reserve: async (c) => {
        events.push(c.kind);
        if (behavior[0] === "scene_limit") throw Error("scene_limit");
        return c.kind;
      },
      settle: async (id) => {
        events.push("settle-" + id);
        if (behavior[0] === "receipt") throw Error("secret");
      },
    },
    fetch: async (url, init) => {
      if (behavior[0] === "timeout") throw new DOMException("secret", "TimeoutError");
      if (behavior[0] === "status") return new Response("secret", { status: 429 });
      if (String(url).endsWith("images/generations")) return Response.json({ data: [{ b64_json: "cG5n" }] });
      const body = JSON.parse(String(init!.body));
      return Response.json({
        model: body.model,
        usage: { input_tokens: 2, output_tokens: 3 },
        stop_reason: "end_turn",
        content: [{ type: "text", text: JSON.stringify({ defects: behavior[0] === "flaky" ? [] : behavior }) }],
      });
    },
  };
  const waits: number[] = [];
  const backups: unknown[] = [];
  const archive = {
    wait: async (ms: number) => {
      waits.push(ms);
    },
    backup: async (file: Buffer, metadata: Record<string, unknown>) => {
      backups.push([file.toString(), metadata.receipt]);
    },
    save: async (file: Buffer) => {
      events.push("archive");
      originals.push(file);
      if (behavior[0] === "outage" || (behavior[0] === "flaky" && originals.length <= 3)) throw Error("unavailable");
      return "a_" + String(originals.length).padStart(12, "0");
    },
    note: async (key: string, value: Record<string, unknown>) => {
      notes.push({ key, ...value });
    },
  };
  const run = () =>
    generate(services, resolveStyle([]), plan, "a", { ...history, archive }, async () => {
      events.push("bake");
      if (behavior[0] === "bake") throw Error("secret");
      return Buffer.from("jpeg");
    });
  return { run, events, notes, originals, logs, backups, waits };
}
test("a fourth write saves the paid original after transient failures", async (t) => {
  const r = rig(t, ["flaky"]);
  const result = await r.run();
  assert.equal(result.warning, undefined);
  assert.equal(result.file?.toString(), "jpeg");
  assert.equal(r.originals.length, 4);
  assert.deepEqual(r.backups, []);
});
test("persistent storage failure backs up the original and receipt before throwing", async (t) => {
  const r = rig(t, ["outage"]);
  await assert.rejects(r.run(), /archive_failed/);
  assert.deepEqual(r.backups, [["png", "image"]]);
  assert.ok(r.waits.length >= 4 && r.waits.every((ms, i) => ms > (r.waits[i - 1] ?? 0)));
  assert.ok(r.waits.reduce((a, b) => a + b, 0) >= 9000);
  assert.equal(r.events.filter((e) => e === "image").length, 1);
  assert.equal(r.events.at(-1), "settle-image");
});
for (const [flag, reason] of [
  ["bake", "bake_failed"],
  ["status", "generation_failed"],
  ["timeout", "timeout"],
  ["receipt", "generation_failed"],
  ["unknown", "review_failed"],
] as const)
  test("technical " + flag + " does not buy a second image and logs only safe fields", async (t) => {
    const r = rig(t, [flag]);
    const result = await r.run();
    assert.equal(result.warning, "without_photo");
    assert.equal(result.reason, reason);
    if (flag === "bake") assert.equal(r.events.filter((e) => e === "bake").length, 1);
    if (flag === "status") assert.equal(result.status, 429);
    assert.equal(r.events.filter((e) => e === "image").length, 1);
    if (!["status", "timeout"].includes(flag)) {
      assert.equal(r.originals[0]?.toString(), "png");
      assert.equal(r.events[1], "archive");
      assert.equal(r.notes[0]?.reason, reason);
    }
    assert.ok(r.logs.length);
    assert.doesNotMatch(r.logs.join(""), /secret|cG5n|synthetic|glances/);
  });
for (const defect of ["readable_text", "logo", "watermark", "public_figure", "minor", "broken_anatomy"])
  test("only visible defects retry, preserving both originals " + defect, async (t) => {
    const r = rig(t, [defect, "stock_gesture"]);
    const result = await r.run();
    assert.equal(result.warning, "without_photo");
    assert.equal(result.reason, "review_rejected");
    assert.deepEqual(result.defects, [defect, "stock_gesture"]);
    assert.equal(result.background, "tema");
    assert.equal(r.originals.length, 2);
    assert.equal(r.notes.length, 2);
    assert.equal(r.logs.length, 2);
    assert.deepEqual(
      r.notes.map((n) => n.reason),
      ["review_rejected", "review_rejected"],
    );
  });
test("gaze, framing and posture warn without rejection", async (t) => {
  const warnings = ["camera_gaze", "stock_gesture", "framing"];
  const r = rig(t, warnings);
  const result = await r.run();
  assert.equal(result.warning, undefined);
  assert.equal(result.file?.toString(), "jpeg");
  assert.deepEqual(result.metadata?.warnings, warnings);
  assert.equal(r.originals.length, 1);
});

test("photo prompts expand regional codes in English and preserve free-form markets", () => {
  const residents = (market: string) => promptBlocks({ ...plan, market }, plan.scenes[0]!, style)[7];
  assert.equal(residents("MX, AR"), "The people look like everyday residents of Mexico, Argentina.");
  assert.equal(residents("GB"), "The people look like everyday residents of United Kingdom.");
  assert.equal(residents("Synthetic market"), "The people look like everyday residents of Synthetic market.");
});

test("the generator propagates scene_limit before dispatch", async (t) => {
  const r = rig(t, ["scene_limit"]);
  await assert.rejects(r.run(), /scene_limit/);
  assert.deepEqual(r.events, ["image"]);
});

test("the private backup pairs raw PNG and a scoped reconciliation record without prompts", async () => {
  const { backupPhoto } = await import("./photo-backup");
  const puts = new Map<string, Buffer>();
  const env = {
    SUPABASE_URL: "https://storage.invalid",
    SUPABASE_SERVICE_ROLE_KEY: "synthetic",
    SUPABASE_STORAGE_BUCKET_IMPORTS: "private-imports",
  };
  const transport: typeof fetch = async (url, init) => {
    assert.equal(init?.redirect, "error");
    assert.equal(init?.method, "POST");
    puts.set(String(url), Buffer.from(init?.body as Uint8Array));
    return new Response(null, { status: 200 });
  };
  const scope = {
    actorId: "actor",
    studyId: "study",
    workspaceId: "workspace",
    organizationId: "org",
    brandId: "brand",
  };
  await backupPhoto(
    scope,
    Buffer.from("raw"),
    { receipt: "receipt", scene: "cover", sceneHash: "version", prompt: "never logged" },
    env,
    transport,
  );
  assert.equal(puts.size, 2);
  const path = [...puts.keys()].find((k) => k.endsWith(".png"))!;
  assert.match(
    path,
    /private-imports\/study-photo-recovery\/org\/brand\/workspace\/study\/receipt\/[a-f0-9]{64}\.png$/,
  );
  assert.equal(puts.get(path)?.toString(), "raw");
  const record = puts.get(path.replace(/\.png$/, ".json"))!.toString();
  assert.equal(JSON.parse(record).receipt, "receipt");
  assert.equal(JSON.parse(record).scene, "cover");
  assert.doesNotMatch(record, /never logged|synthetic/);
});

test("a private backup retries transient writes, stops on refusal and reports a failed record", async () => {
  const { backupPhoto } = await import("./photo-backup");
  const env = { SUPABASE_URL: "https://storage.invalid", SUPABASE_SERVICE_ROLE_KEY: "synthetic" };
  const scope = { actorId: "actor", organizationId: "org", brandId: "brand", studyId: "study" };
  const put = async (status: number[]) => {
    const urls: string[] = [];
    const upload = backupPhoto(scope, Buffer.from("raw"), { receipt: "receipt" }, env, async (url) => {
      urls.push(String(url));
      return new Response(null, { status: status.shift() ?? 500 });
    });
    return { urls, upload };
  };
  const retry = await put([503, 200, 200]);
  await retry.upload;
  assert.equal(retry.urls.length, 3);
  assert.equal(retry.urls[0], retry.urls[1]);
  const lost = await put([200, 500, 500, 500]);
  await assert.rejects(lost.upload, /backup_unavailable/);
  assert.equal(lost.urls.filter((u) => u.endsWith(".json")).length, 3);
  const denied = await put([403]);
  await assert.rejects(denied.upload, /backup_unavailable/);
  assert.equal(denied.urls.length, 1);
});

test("a paid cover with neither side clear can be cropped without painting on the subject", {skip:process.env.NOISIA_STUDY_BROWSER!=="1"},async()=>{
  const source=await offline(page=>page.evaluate(()=>{
    const canvas=document.createElement("canvas");
    canvas.width=1536;canvas.height=1024;
    const ctx=canvas.getContext("2d")!;
    ctx.fillStyle="#182742";ctx.fillRect(0,0,1536,1024);
    ctx.fillStyle="#f3983e";ctx.fillRect(900,200,400,600);
    return canvas.toDataURL().split(",")[1]!;
  }));
  const jpeg=await bakePhoto(source,"cover",[[110,120,1030,830]],()=>{});
  const {default:sharp}=await import("sharp");
  const pixels=await sharp(jpeg).raw().toBuffer();
  const color=(x:number)=>Array.from(pixels.subarray((540*1920+x)*3,(540*1920+x)*3+3));
  assert.ok(color(900).every(n=>n>248));
  assert.ok(color(1510)[0]!>220 && color(1510)[2]!<90);
  await assert.rejects(bakePhoto(source,"cover",[[0,120,1820,830]],()=>{}),/low_luminance/);
});

import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { promisify } from "node:util";
import { chromium } from "playwright";
// Local vector snapshot of SignalSourceIcon at 50 px for offline Chromium.
import icons from "./clip-icons.json";
import type { Clip } from "./clip";
import { motionAssets } from "./render";

const escape = (s: string) =>
  s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
async function channel(platform: string) {
  const key = platform.toLowerCase().replace(/^(twitter|tweet|quote_tweet)$/u, "x");
  const icon = Object.entries(icons).find(([name]) => name === key)?.[1] ?? icons.web;
  return '<span class="channel">' + icon + escape(platform) + "</span>";
}

async function sceneHtml(clip: Clip, i: number, assets: ReturnType<typeof motionAssets>) {
  const { piece, theme } = clip;
  const scene = piece.scenes[i]!;
  const es = piece.locale === "es",
    t = (en: string, mx: string) => (es ? mx : en);
  const end = i === piece.scenes.length - 1;
  const dates = piece.base.period.split(" – ");
  const period = escape(
    dates.length === 2 && dates.every((v) => /^\d{4}-\d{2}-\d{2}$/u.test(v))
      ? new Intl.DateTimeFormat(es ? "es-MX" : "en-US", {
          day: "numeric",
          month: "short",
          year: "numeric",
          timeZone: "UTC",
        }).formatRange(new Date(dates[0]!), new Date(dates[1]!))
      : piece.base.period,
  );
  const brand = '<img alt="" height="78" src="' + assets.mark + '">';
  const logos = (await Promise.all(piece.base.channels.map((c) => channel(c.platform)))).join("");
  let caption = scene.vo ?? "";
  let content = "";
  let kicker = t("The question", "La pregunta");
  switch (scene.type) {
    case "base":
      kicker = t("Collected conversation", "Conversación recolectada");
      content = `<strong>${piece.base.mentions.toLocaleString(es ? "es-MX" : "en-US")}</strong>
       <h2>${t("collected mentions", "menciones recolectadas")}</h2><p>${period}</p>
       <aside>${t("Sources in the study", "Fuentes en el estudio")}</aside><div class="logos">${logos}</div>`;
      caption = t("How much conversation was collected?", "¿Cuánta conversación se recolectó?");
      break;
    case "compare":
      kicker = t("Two reasons", "Dos motivos");
      caption = t("The same base applies to both reasons", "Ambos motivos usan la misma base");
      content =
        scene.items
          .map(
            ({ label, value }) => `<div class="row"><b>${escape(label)}</b><em>${value}%</em></div>
       <div class="track"><div style="width:${value}%"></div></div>`,
          )
          .join("") +
        `<p>${escape(scene.note!.what!)}<br>${escape(scene.note!.source!)} · ${period}</p><div class="logos">${logos}</div>`;
      break;
    case "quote":
      kicker = t("In their words", "En sus palabras");
      content = `<blockquote>${escape(scene.text)}</blockquote><div class="logos">${await channel(scene.platform)} · ${escape(scene.meta!)}</div>`;
      caption = t("A post from the study", "Una publicación del estudio");
      break;
    case "hook":
    case "takeaway":
      if (end) {
        kicker = "";
        content = `<img width="620" alt="Noisia" src="${assets.noisia}">`;
      } else {
        if (scene.type === "takeaway") kicker = t("What matters", "Lo que importa");
        content = `<h1>${escape(scene.text)}</h1>`;
        caption =
          scene.type === "hook"
            ? t("A question from the study", "Una pregunta del estudio")
            : t("The finding", "El hallazgo");
      }
      break;
    default:
      throw Error("unsupported_scene");
  }
  const accent = theme.accent === "ink" ? "#0a0a0a" : "#007878";
  return `<!DOCTYPE html><html lang="${piece.locale}"><meta charset="utf-8">
 <meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'unsafe-inline';img-src data:;font-src data:">
 <style>${assets.fonts}
 *{box-sizing:border-box;margin:0}body{font:500 46px/1.12 'Google Sans';color:#0a0a0a;overflow-wrap:anywhere}
 main{position:absolute;left:90px;width:816px;top:230px;height:1260px;display:flex;flex-direction:column;justify-content:space-between}
 nav{display:flex;gap:10px;height:8px}nav i{flex:1;border-radius:4px;background:#ddd}nav i.on,.track div{background:${accent}}
 header,.row,.channel,.logos{display:flex;align-items:center;gap:16px}header,.row{justify-content:space-between}
 header{margin-top:46px;color:${accent};font-size:43px}
 article{font-size:104px;letter-spacing:-.045em}h1,h2{font-weight:500;font-size:1em;line-height:1.06;text-wrap:balance}
 h2{font-size:.62em}strong{font-size:1.65em;letter-spacing:-.065em;color:${accent}}
 .row{font-size:max(41px,.55em);letter-spacing:-.025em}b{font-weight:500}em{font-size:1.7em;font-style:normal;color:${accent}}
 .track{height:32px;border-radius:16px;background:#e6e6e6;overflow:hidden;margin:15px 0 55px}.track div{height:100%;border-radius:inherit}
 p,aside,.logos{font-size:41px;letter-spacing:-.015em;color:#2b2b2b;margin-top:30px;line-height:1.3}
 aside{margin-top:64px;color:${accent}}.logos{flex-wrap:wrap;gap:30px}.channel{gap:12px}
 blockquote{position:relative;font-size:.69em;line-height:1.12;letter-spacing:-.035em;background:#eee;padding:52px;border-radius:66px 66px 66px 6px}
 footer{font-size:46px;font-weight:700;line-height:1.17;letter-spacing:-.02em}footer span{background:#fff;border-radius:18px;box-decoration-break:clone;-webkit-box-decoration-break:clone;padding:6px 12px;line-height:1.55}
 </style><main><div data-qa><nav>${piece.scenes.map((_, j) => (j <= i ? '<i class="on"></i>' : "<i></i>")).join("")}</nav>
 <header>${kicker}${end ? "" : brand}</header></div><article data-qa>${content}</article><footer data-qa><span>${escape(caption)}</span></footer></main></html>`;
}

export async function renderClip(
  clip: Clip,
  voice?: Buffer,
  studio = process.cwd(),
  capture?: (i: number, frame: Buffer) => void,
) {
  const dir = await mkdtemp(join(tmpdir(), "study-clip-"));
  try {
    const assets = motionAssets(studio, clip.theme);
    const browser = await chromium.launch({
      headless: true,
      env: { LANG: "en_US.UTF-8" },
      args: ["--disable-background-networking", "--disable-dev-shm-usage"],
    });
    try {
      const page = await browser.newPage({
        viewport: { width: 1080, height: 1920 },
        offline: true,
        serviceWorkers: "block",
      });
      await page.route("**/*", (r) => r.abort());
      for (const i of clip.durations.keys()) {
        await page.setContent(await sceneHtml(clip, i, assets), { waitUntil: "load", timeout: 15000 });
        const safe = await page.evaluate(async () => {
          await document.fonts.ready;
          if (
            !document.fonts.check('500 46px "Google Sans"') ||
            Array.from(document.images).some((x) => !x.naturalWidth)
          )
            return false;
          const article = document.querySelector("article")!;
          for (let size = 104; size >= 62; size -= 2) {
            article.style.fontSize = size + "px";
            if (
              Array.from(article.querySelectorAll("h1,h2,strong,b,blockquote")).some(
                (el) => parseFloat(getComputedStyle(el).fontSize) < 40,
              )
            )
              break;
            const blocks = Array.from(document.querySelectorAll("[data-qa]"), (x) => x.getBoundingClientRect());
            if (
              blocks.every(
                (box, n) => box.top >= 220 && box.bottom <= 1500 && (!n || box.top >= blocks[n - 1]!.bottom + 34),
              ) &&
              Array.from(document.querySelectorAll("main *")).every((x) => {
                const box = x.getBoundingClientRect();
                return !box.width || (box.left >= 84 && box.right <= 920 && x.scrollWidth <= x.clientWidth + 2);
              })
            )
              return true;
          }
          return false;
        });
        if (!safe) throw Error("unsafe_clip_frame_" + i);
        const png = await page.screenshot({ omitBackground: true, path: join(dir, i + ".png") });
        capture?.(i, png);
      }
    } finally {
      await browser.close();
    }
    const inputs: string[] = [],
      filters: string[] = [];
    for (const [i, seconds] of clip.durations.entries()) {
      const bg = i === 0 || i === clip.durations.length - 1 ? "v-bottom" : "v-soft";
      inputs.push(
        "-loop",
        "1",
        "-framerate",
        "30",
        "-t",
        String(seconds),
        "-i",
        join(studio, "study-kit/motion", bg + ".jpg"),
        "-loop",
        "1",
        "-framerate",
        "30",
        "-t",
        String(seconds),
        "-i",
        i + ".png",
      );
      const fade = i === clip.durations.length - 1 ? "" : ",fade=t=out:s=" + (seconds * 30 - 10) + ":n=10:alpha=1";
      filters.push(
        `[${i * 2}:v]scale=1080:1920,setsar=1,format=yuv420p[bg${i}];[${i * 2 + 1}:v]format=yuva420p,fade=t=in:s=0:n=12:alpha=1${fade}[fg${i}];[bg${i}][fg${i}]overlay=y='36*pow(max(0,1-t/0.65),3)':shortest=1[s${i}]`,
      );
    }
    if (voice) {
      await writeFile(join(dir, "voice.pcm"), voice);
      inputs.push("-f", "s16le", "-ar", "24000", "-ac", "1", "-i", "voice.pcm");
    }
    filters.push(
      clip.durations.map((_, i) => "[s" + i + "]").join("") +
        "concat=n=" +
        clip.durations.length +
        ":v=1:a=0[out]",
    );
    await promisify(execFile)(
      "ffmpeg",
      [
        "-nostdin",
        "-v",
        "error",
        "-filter_complex_threads",
        "2",
        ...inputs,
        "-filter_complex",
        filters.join(";"),
        "-map",
        "[out]",
        ...(voice ? ["-map", clip.durations.length * 2 + ":a", "-c:a", "aac"] : ["-an"]),
        "-c:v",
        "libx264",
        "-threads",
        "3",
        "-preset",
        "veryfast",
        "-crf",
        "19",
        "-pix_fmt",
        "yuv420p",
        "-movflags",
        "+faststart",
        "clip.mp4",
      ],
      {
        cwd: dir,
        env: { PATH: process.env.PATH, NODE_ENV: process.env.NODE_ENV },
        timeout: 180000,
        killSignal: "SIGKILL",
      },
    );
    const file = await readFile(join(dir, "clip.mp4"));
    if (file.length > 16 * 1024 * 1024 || file.toString("ascii", 4, 8) !== "ftyp") throw Error("invalid_clip");
    return file;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

#!/usr/bin/env python3
"""
qa.py: checks a rendered piece (VIDEO.md §5.3 QA).

    python3 builders/qa.py sheet <stills folder> <out.png>     contact sheet of the stills, labelled
    python3 builders/qa.py check <video.mp4> [--format study]  size, duration, fps, audio, loudness
    python3 builders/qa.py normalize <in.mp4> <out.mp4>        audio to -14 LUFS, -1 dBTP; video copied

Loudness is measured with ffmpeg's loudnorm when ebur128 is missing (Remotion's ffmpeg has no
ebur128). build-video.mjs normalizes every voiced render on its own.

The stills come from build-video.mjs --qa, which renders every scene at its markers: end of the
voice, end of the quote, the spark complete. That is where every overlap showed up before. The audio
can only be approved by a person listening to it: ask the user.
"""
import shutil, glob, json, os, re, subprocess, sys
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
PKG = os.path.dirname(HERE)
FONT = os.path.join(PKG, "public", "fonts", "GoogleSans-Medium.ttf")


def sheet(folder, out, cols=6, width=270):
    files = [f for f in sorted(glob.glob(os.path.join(folder, "*.png"))) if not os.path.basename(f).startswith("_")]
    if not files:
        raise SystemExit("no stills")
    ims = [Image.open(f).convert("RGB") for f in files]
    h = round(width * ims[0].height / ims[0].width)
    rows = (len(ims) + cols - 1) // cols
    font = ImageFont.truetype(FONT, 15)
    o = Image.new("RGB", (cols * (width + 12) + 12, rows * (h + 40) + 12), "#3a3a3a")
    d = ImageDraw.Draw(o)
    for i, (f, im) in enumerate(zip(files, ims)):
        x, y = 12 + (i % cols) * (width + 12), 12 + (i // cols) * (h + 40)
        o.paste(im.resize((width, h), Image.LANCZOS), (x, y))
        d.text((x, y + h + 6), os.path.basename(f)[:-4][:34], fill="#eeeeee", font=font)
    o.save(out)
    print(out)


def ff(tool, *a):
    """The ffmpeg/ffprobe that ship with Remotion's compositor (no system install needed).

    Looked up from the repo's pnpm store and, for a patched copy of this package outside the repo,
    next to the package's own @remotion/renderer (its node_modules is a link). Then the system PATH.
    """
    renderer = os.path.realpath(os.path.join(PKG, "node_modules", "@remotion", "renderer"))
    found = glob.glob(os.path.join(PKG, "..", "..", "node_modules", ".pnpm", "@remotion+compositor-*", "node_modules", "@remotion", "compositor-*", tool))
    found += glob.glob(os.path.join(os.path.dirname(renderer), "compositor-*", tool))
    if not found and shutil.which(tool):
        return subprocess.run([shutil.which(tool), *a], capture_output=True, text=True)
    if not found:
        raise SystemExit(f"{tool} not found: run pnpm install in the repo, or install ffmpeg")
    d = os.path.dirname(found[0])
    env = {**os.environ, "DYLD_LIBRARY_PATH": d, "LD_LIBRARY_PATH": d}
    return subprocess.run([found[0], *a], capture_output=True, text=True, env=env)


def loudnorm_stats(video, target=-14):
    """Measure with ffmpeg's loudnorm (EBU R128), which Remotion's ffmpeg does ship (it has no
    ebur128). Returns its JSON: input_i (LUFS), input_tp, input_lra, input_thresh, target_offset."""
    r = ff("ffmpeg", "-hide_banner", "-nostats", "-i", video, "-vn", "-af",
           f"loudnorm=I={target}:TP=-1:LRA=11:print_format=json", "-f", "null", "-")
    m = re.search(r'\{[^{}]*"input_i"[^{}]*\}', r.stderr or "")
    return json.loads(m.group(0)) if m else None


def loudness(video):
    st = loudnorm_stats(video)
    return float(st["input_i"]) if st else None


def normalize(video, out, target=-14):
    """Two-pass loudnorm to `target` LUFS integrated, true peak -1 dBTP, video stream copied.

    Before this, three shipped study videos measured -17.4, -19.0 and -20.7 LUFS against the -14
    the mix asks for (VIDEO.md §5.3): the check could not measure with Remotion's ffmpeg, so nobody saw it.
    """
    st = loudnorm_stats(video, target)
    if not st:
        raise SystemExit("normalize: could not measure the audio")
    af = (f"loudnorm=I={target}:TP=-1:LRA=11:measured_I={st['input_i']}:measured_TP={st['input_tp']}:"
          f"measured_LRA={st['input_lra']}:measured_thresh={st['input_thresh']}:offset={st['target_offset']}:linear=true")
    r = ff("ffmpeg", "-hide_banner", "-nostats", "-v", "error", "-y", "-i", video, "-map", "0:v", "-map", "0:a",
           "-c:v", "copy", "-af", af, "-ar", "48000", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", out)
    if r.returncode != 0:
        raise SystemExit(f"normalize: ffmpeg failed: {(r.stderr or '')[-400:]}")
    after = loudness(out)
    print(f"loudness {float(st['input_i']):.1f} → {after:.1f} LUFS (target {target})")
    return after


def check(video, fmt=None):
    r = ff("ffprobe", "-v", "error", "-show_entries", "stream=codec_type,width,height,r_frame_rate:format=duration,size", "-of", "json", video)
    info = json.loads(r.stdout or "{}")
    v = next((s for s in info.get("streams", []) if s["codec_type"] == "video"), {})
    a = any(s["codec_type"] == "audio" for s in info.get("streams", []))
    dur = float(info.get("format", {}).get("duration", 0))
    mb = int(info.get("format", {}).get("size", 0)) / 1e6
    print(f"{v.get('width')}×{v.get('height')} · {v.get('r_frame_rate')} fps · {dur:.1f} s · {mb:.1f} MB · audio: {'yes' if a else 'no'}")
    problems = []
    if fmt != "deck" and (v.get("width"), v.get("height")) != (1080, 1920):
        problems.append("not 1080×1920")
    limits = {"clip": (10, 40), "social": (15, 32), "study": (80, 160)}
    if fmt in limits and not (limits[fmt][0] <= dur <= limits[fmt][1]):
        problems.append(f"{dur:.0f} s is outside {limits[fmt]} for {fmt}")
    if a:
        l = ff("ffmpeg", "-hide_banner", "-nostats", "-i", video, "-af", "ebur128", "-f", "null", "-")
        m = re.findall(r"I:\s+(-?[\d.]+) LUFS", l.stderr)
        if m:
            lufs = float(m[-1])
            print(f"loudness {lufs:.1f} LUFS integrated (target -14)")
            if abs(lufs + 14) > 2:
                problems.append(f"loudness {lufs:.1f} LUFS, target -14")
        else:
            lufs = loudness(video)
            if lufs is None:
                print("loudness: could not measure (no ebur128 and no loudnorm in this ffmpeg)")
            else:
                print(f"loudness {lufs:.1f} LUFS integrated (target -14, measured with loudnorm)")
                if abs(lufs + 14) > 2:
                    problems.append(f"loudness {lufs:.1f} LUFS, target -14: python3 builders/qa.py normalize <in> <out>")
    for p in problems:
        print("PROBLEM:", p)
    return not problems


if __name__ == "__main__":
    if len(sys.argv) >= 4 and sys.argv[1] == "sheet":
        sheet(sys.argv[2], sys.argv[3])
    elif len(sys.argv) >= 4 and sys.argv[1] == "normalize":
        normalize(sys.argv[2], sys.argv[3])
    elif len(sys.argv) >= 3 and sys.argv[1] == "check":
        fmt = sys.argv[sys.argv.index("--format") + 1] if "--format" in sys.argv else None
        sys.exit(0 if check(sys.argv[2], fmt) else 1)
    else:
        print(__doc__)

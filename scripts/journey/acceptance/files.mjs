import { createRequire } from "node:module";
import { basename, dirname, join, resolve } from "node:path";
import { lstat, readFile, realpath, stat, writeFile } from "node:fs/promises";

export async function readJson(path) {
  return JSON.parse(await text(path));
}

async function text(path) {
  const file = await stat(path);
  if (!file.isFile() || file.size > 16 * 1024 * 1024) throw Error("file");
  return (await readFile(path, "utf8")).replace(/^\uFEFF/u, "");
}

export async function reference(path) {
  if (/\.json$/iu.test(path)) return readJson(path);
  if (!/\.csv$/iu.test(path)) throw Error("reference");
  const raw = await text(path);
  if (!/^"?clave"?,/u.test(raw)) throw Error("reference");
  const xlsx = createRequire(new URL("../../../apps/studio/package.json", import.meta.url))("xlsx");
  const csv = xlsx.read(raw, { type: "string", FS: ",", raw: true, cellFormula: false, sheetRows: 1002 });
  const [header, ...rows] = xlsx.utils.sheet_to_json(csv.Sheets[csv.SheetNames[0]], {
    header: 1, blankrows: false, defval: "",
  });
  if (new Set(header).size !== header.length) throw Error("reference");
  return rows.map(row => Object.fromEntries(header.map((k, i) => [k, row[i]])));
}

export async function destination(file) {
  if (!/\.md$/iu.test(file)) throw Error("destination");
  const folder = await realpath(dirname(resolve(file)));
  for (let dir = folder; ; dir = dirname(dir)) {
    try {
      await lstat(join(dir, ".git"));
      throw Error("destination");
    } catch (e) {
      if (e.code !== "ENOENT") throw e;
    }
    if (dir === dirname(dir)) break;
  }
  return join(folder, basename(file));
}

export async function save(file, content) {
  await writeFile(await destination(file), content, { flag: "wx", mode: 0o600 });
}

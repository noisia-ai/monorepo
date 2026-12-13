import { Worker } from "node:worker_threads";
import { check, Refusal } from "./contract";

const rowsMax = 5000, colsMax = 64;
function csv(bytes: Uint8Array) {
  const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  const rows: string[][] = [];
  let field = "", quoted = false, closed = false, row: string[] = [];
  for (let i = 0; i <= text.length; i++) {
    const c = text[i];
    if (quoted) {
      check(c !== undefined);
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') { quoted = false; closed = true; }
      else field += c;
    } else if (c === "," || c === "\n" || c === "\r" || !c) {
      check(row.length < colsMax);
      if (!c && !row.length && !field && !closed) break;
      row.push(field.trim());
      field = ""; closed = false;
      if (c !== ",") {
        check(rows.length <= rowsMax);
        rows.push(row); row = [];
        if (c === "\r" && text[i + 1] === "\n") i++;
      }
    } else {
      check(!closed);
      if (c === '"') { check(!field); quoted = true; }
      else field += c;
    }
    check(field.length <= 4000);
  }
  return rows;
}

// Workbook decoding stays outside the request thread. Bound compressed and expanded sizes.
function workbook(bytes: Uint8Array) {
  return new Promise<string[][]>((resolve, reject) => {
    const worker = new Worker(new URL("./survey-xlsx.mjs", import.meta.url), {
      env: { NOISIA_AGENT_TOOLS_ENABLED: "true" }, execArgv: [],
      workerData: Uint8Array.from(bytes), resourceLimits: { maxOldGenerationSizeMb: 128 }
    });
    const timer = setTimeout(() => { reject(new Refusal("entrada_invalida")); void worker.terminate(); }, 5000);
    worker.once("message", rows => Array.isArray(rows) ? resolve(rows) : reject(new Refusal("entrada_invalida")));
    worker.once("error", () => reject(new Refusal("entrada_invalida")));
    worker.once("exit", () => { clearTimeout(timer); reject(new Refusal("entrada_invalida")); });
  });
}
export async function surveyFile(filename: string, bytes: Uint8Array) {
  check(process.env.NOISIA_AGENT_TOOLS_ENABLED === "true", "sin_acceso");
  check(bytes.length > 0 && bytes.length <= 5 * 1024 * 1024 && /\.(csv|xlsx)$/iu.test(filename));
  try {
    const [headers, ...pending] = /\.csv$/iu.test(filename) ? csv(bytes) : await workbook(bytes);
    check(headers?.length && pending.length && pending.length <= rowsMax && headers.length <= colsMax);
    const keys = headers.map(col => col.normalize("NFKC").toLowerCase());
    check(headers.every(col => col && col.length <= 100 && !/[\r\n@]/u.test(col)) && new Set(keys).size === headers.length);
    for (const row of [headers, ...pending]) {
      check(row.length === headers.length && row.some(Boolean));
      for (const cell of row) check(cell.length <= 4000 && !/\0|^[=+@]|^-(?!\d+(?:\.\d+)?$)/u.test(cell));
    }
    return { headers, pending };
  } catch { throw new Refusal("entrada_invalida"); }
}

import { CSV_BYTES, openGzipCsv } from "@noisia/query-engine/src/workspace-csv";

const columns = ["date", "published at", "published_at", "created at", "created_at", "created", "time"];
const stamp = /^(\d{4}-\d\d-\d\d)(?:[T ](?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?([Zz]|[+-]\d\d:?\d\d)?)?$/u;

// This is a suggestion. Ingestion remains authoritative for row validity and DST.
export async function previewImport(file: File, timezone: string, signal: AbortSignal) {
  signal.throwIfAborted();
  if (!/\.csv(?:\.gz)?$/iu.test(file.name) || !file.size || file.size > CSV_BYTES) throw new Error("Invalid file");
  if (/\.gz$/iu.test(file.name) && typeof DecompressionStream !== "function") {
    return { from: "", to: "", records: 0 };
  }
  const days = new Intl.DateTimeFormat("sv-SE", { timeZone: timezone, year:"numeric", month:"2-digit", day:"2-digit" });
  const raw = file.stream();
  const stream = /\.gz$/iu.test(file.name) ? openGzipCsv(raw, {cancelled: () => signal.aborted}).stream : raw;
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let from = "", to = "", records = 0, invalid = false;
  let header = true, dateColumn = -1, priority = Infinity, separator = "";
  let index = 0, cell = "", value = "", quoted = false, present = false;
  function finishCell() {
    if (header) {
      const rank = columns.indexOf(cell.trim().toLowerCase());
      if (rank >= 0 && rank < priority) { priority = rank; dateColumn = index; }
    } else if (index === dateColumn) value = cell.trim();
    index++;
    cell = "";
  }
  function finishRow() {
    if (!present) { cell = ""; return; }
    finishCell();
    if (header) header = false;
    else {
      records++;
      const match = stamp.exec(value);
      let day = match?.[1] ?? "";
      if (day && new Date(day+"T00:00:00Z").toJSON()?.slice(0,10) !== day) day = "";
      if (day && match?.[2]) {
        const instant = Date.parse(value.replace(" ","T"));
        day = Number.isFinite(instant) ? days.format(instant) : "";
      }
      if (!day) invalid = true;
      if (!from || day < from) from = day;
      if (day > to) to = day;
    }
    value = "";
    present = false;
    index = 0;
  }
  // Quoted newlines and pairs of escaped quotes may straddle chunks. Discard
  // non-date cells as we go, including arbitrarily long mention bodies.
  function consume(chunk: string) {
    for (let i=0; i<chunk.length; i++) {
      const ch = chunk.charAt(i);
      if (!quoted && (ch === "\n" || ch === "\r")) { finishRow(); continue; }
      if (ch !== " ") present = true;
      if (ch === '"') { quoted = !quoted; continue; }
      if (!quoted && !separator && ",;\t".includes(ch)) separator = ch;
      if (!quoted && ch === separator) finishCell();
      else if ((header || dateColumn === index) && cell.length < 64) cell += ch;
    }
  }
  try {
    let last = Date.now();
    for (;;) {
      signal.throwIfAborted();
      const part = await reader.read();
      if (part.done) break;
      consume(decoder.decode(part.value, {stream:true}));
      if (Date.now()-last > 24) { await new Promise(resolve => setTimeout(resolve,0)); last = Date.now(); }
    }
    consume(decoder.decode());
    finishRow();
    if (quoted || !records || invalid) throw new Error("Missing or invalid dates");
    return {from, to, records};
  } finally {
    await reader.cancel().catch(()=>undefined);
    reader.releaseLock();
  }
}

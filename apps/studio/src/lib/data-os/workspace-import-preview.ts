import { CSV_BYTES, openGzipCsv } from "@noisia/query-engine/src/workspace-csv";

// Match normalizeKey and pick in sentione-csv-ingest, including aliases
// that are empty for some rows and the last occurrence of a repeated key.
const columns = ["date", "published at", "created at", "created", "time"];
function normalizeHeader(value:string) {
  return value.trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"")
    .replace(/[_-]+/g," ").replace(/\s+/g," ");
}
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
  const dateColumns = new Map<number, number>();
  const values: string[] = [];
  let header = true, separator = "";
  let index = 0, cell = "", quoted = false, present = false, closed = false;
  function finishCell() {
    if (header) {
      const rank = columns.indexOf(normalizeHeader(cell));
      if (rank >= 0) {
        for (const [prior, priority] of dateColumns) if (rank === priority) dateColumns.delete(prior);
        dateColumns.set(index, rank);
      }
    } else {
      const rank = dateColumns.get(index);
      if (rank !== undefined) values[rank] = cell.trim();
    }
    index++;
    cell = "";
  }
  function finishRow() {
    if (!present) { cell = ""; index = 0; values.length = 0; return; }
    finishCell();
    if (header) header = false;
    else {
      records++;
      const value = values.find(Boolean) ?? "";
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
    values.length = 0;
    present = false;
    index = 0;
  }
  // Quoted newlines and pairs of escaped quotes may straddle chunks. Discard
  // non-date cells as we go, including arbitrarily long mention bodies.
  function consume(chunk: string) {
    for (let i=0; i<chunk.length; i++) {
      const ch = chunk.charAt(i);
      if (!quoted && (ch === "\n" || ch === "\r")) { closed = false; finishRow(); continue; }
      if (ch === '"') {
        if (closed) present = true;
        quoted = !quoted;
        closed = !quoted;
        continue;
      }
      closed = false;
      if (!quoted && !separator && ",;\t".includes(ch)) separator = ch;
      if (!quoted && ch === separator) finishCell();
      else {
        if (!present && ch.trim()) present = true;
        if ((header || dateColumns.has(index)) && cell.length < 64) cell += ch;
      }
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

export function workspaceToday(timeZone:string, now=new Date()) {
  return new Intl.DateTimeFormat("sv-SE", {timeZone}).format(now);
}

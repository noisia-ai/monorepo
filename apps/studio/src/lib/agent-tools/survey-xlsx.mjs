// Only plain, single-sheet OOXML from the isolated survey reader.
import { parentPort, workerData } from "node:worker_threads";
import * as XLSX from "xlsx";
import { fromBufferPromise } from "yauzl";
import { zipSync } from "fflate";

// Never hand the original archive to the spreadsheet parser. Bound the bytes
// produced by the inflater across all entries, then pass only stored entries.
async function boundedWorkbook(file) {
  const archive = await fromBufferPromise(file, { strictFileNames: true });
  const parts = Object.create(null);
  let remaining = 16 * 1024 * 1024;
  try {
    if (archive.entryCount > 128) throw Error("entries");
    for await (const entry of archive.eachEntry()) {
      const name = entry.fileName;
      if (!name || name.length > 512 || /externalLinks|vbaProject|embeddings|\.\.|__proto__|constructor|\0/i.test(name)
        || Object.hasOwn(parts, name) || entry.isEncrypted()) throw Error("entry");
      const stream = await archive.openReadStreamPromise(entry);
      const chunks = [];
      for await (const chunk of stream) {
        remaining -= chunk.byteLength;
        if (remaining < 0) throw Error("expanded_size");
        chunks.push(chunk);
      }
      if (!name.endsWith("/")) parts[name] = Buffer.concat(chunks);
    }
    if (!parts["xl/workbook.xml"] || !parts["[Content_Types].xml"]) throw Error("format");
    return Buffer.from(zipSync(parts, { level: 0 }));
  } finally { archive.close(); }
}

async function decode(file) {
  if (process.env.NOISIA_AGENT_TOOLS_ENABLED !== "true" || file.readUInt32LE(0) !== 0x04034b50) return null;
  const book = XLSX.read(await boundedWorkbook(file), { type: "buffer", cellFormula: true, sheetRows: 5002 });
  if (book.SheetNames.length !== 1) return null;
  const sheet = book.Sheets[book.SheetNames[0]];
  if (!sheet || !sheet["!ref"] || sheet["!merges"]?.length) return null;
  const range = XLSX.utils.decode_range(sheet["!fullref"] || sheet["!ref"]);
  if (range.s.r || range.s.c || range.e.r > 5000 || range.e.c >= 64) return null;
  const rows = [];
  for (let r = 0; r <= range.e.r; r++) {
    const row = [];
    for (let c = 0; c <= range.e.c; c++) {
      const cell = sheet[XLSX.utils.encode_cell({ r, c })];
      if (cell && (cell.f || cell.F || cell.l || cell.t === "e")) return null;
      row.push(String(cell?.v ?? "").trim());
    }
    rows.push(row);
  }
  return rows;
}
try { parentPort.postMessage(await decode(Buffer.from(workerData))); }
catch { parentPort.postMessage(null); }

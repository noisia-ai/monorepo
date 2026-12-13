// Only plain, single-sheet OOXML from the isolated survey reader.
import { parentPort, workerData } from "node:worker_threads";
import XLSX from "xlsx";

function decode(file) {
  if (process.env.NOISIA_AGENT_TOOLS_ENABLED !== "true" || file.readUInt32LE(0) !== 0x04034b50) return null;
  const end = file.length - 22;
  if (file.readUInt32LE(end) !== 0x06054b50) return null;
  const entries = file.readUInt16LE(end + 10);
  let offset = file.readUInt32LE(end + 16), expanded = 0;
  if (entries > 128) return null;
  for (let i = 0; i < entries; i++) {
    if (file.readUInt32LE(offset) !== 0x02014b50) return null;
    expanded += file.readUInt32LE(offset + 24);
    const length = file.readUInt16LE(offset + 28);
    const name = file.toString("utf8", offset + 46, offset + 46 + length);
    if (expanded > 16 * 1024 * 1024 || /externalLinks|vbaProject|embeddings|\.\./i.test(name)) return null;
    offset += 46 + length + file.readUInt16LE(offset + 30) + file.readUInt16LE(offset + 32);
  }
  if (offset !== end) return null;
  const book = XLSX.read(file, { type: "buffer", cellFormula: true, sheetRows: 5002 });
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
try { parentPort.postMessage(decode(Buffer.from(workerData))); }
catch { parentPort.postMessage(null); }

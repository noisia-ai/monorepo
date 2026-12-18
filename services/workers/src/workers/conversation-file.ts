import { Zip, ZipDeflate, strToU8 } from "fflate";
import type { ExportRecord } from "@noisia/db/conversation-export-reader";
import type { ExportAudience, ExportSpec } from "@noisia/db/conversation-exports";

const fields = [
  "kind",
  "published_utc",
  "text",
  "topic",
  "direction",
  "network",
  "country",
  "focus",
  "label_type",
  "label",
  "mentions",
  "question",
  "option",
  "roots",
] as const;
const es = [
  "tipo",
  "fecha_utc",
  "texto",
  "tópico",
  "dirección",
  "red",
  "país",
  "relevancia",
  "tipo_etiqueta",
  "etiqueta",
  "menciones",
  "pregunta",
  "opción",
  "roots",
];
// No object spread or automatic header discovery, even for team exports.
export const columns: Record<ExportAudience, readonly string[]> = {
  team: fields,
  client_admin: fields.filter((x) => x !== "direction"),
};
const labels: Record<string, string> = {
  mention: "mención",
  label: "etiqueta",
  question: "pregunta",
  topic: "tópico",
  direction: "dirección",
  platform: "red",
  country: "país",
  focus: "relevancia",
  about: "trata",
  passing: "de paso",
  other_sense: "otro sentido",
  undetermined: "sin determinar",
  trigger: "impulso",
  barrier: "freno",
  mixed: "mixta",
  none: "ninguna",
  intermediate: "intermedia",
};

function project(row: ExportRecord, locale: "en" | "es") {
  const t = (s: string) => (locale === "es" ? (labels[s] ?? s) : s);
  const cells: (string | number)[] = Array(fields.length).fill("");
  cells[0] = t(row.kind);
  switch (row.kind) {
    case "mention":
      cells[1] = row.published;
      cells[2] = row.body;
      cells[3] = row.topics.join(" · ");
      cells[4] = t(row.direction);
      cells[5] = row.platform;
      cells[6] = row.country;
      cells[7] = t(row.focus);
      break;
    case "label":
      cells[8] = t(row.dimension);
      cells[9] = ["focus", "direction"].includes(row.dimension) ? t(row.label) : row.label;
      cells[10] = row.mentions;
      break;
    case "question":
      cells[11] = row.question;
      cells[12] = row.option;
      cells[13] = row.roots;
      break;
    default:
      throw Error("export_record");
  }
  return cells;
}
function clean(s: string) {
  return s.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/gu, "");
}
function csv(cell: string | number) {
  if (typeof cell === "number") return String(cell);
  const text = clean(cell);
  return '"' + (/^[\s\p{Cf}]*[=+\-@＝＋－＠]|^[\r\n\t]/u.test(text) ? "'" : "") + text.replaceAll('"', '""') + '"';
}
function xml(cell: string | number) {
  if (typeof cell === "number") return "<c><v>" + cell + "</v></c>";
  if (!cell) return "<c/>";
  if (cell.length > 32767) throw Error("cell_too_large");
  const value = clean(cell)
    .replace(/_x[0-9a-f]{4}_/giu, (s) => "_x005F_" + s.slice(1))
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll("\r", "&#13;");
  return '<c t="inlineStr"><is><t xml:space="preserve">' + value + "</t></is></c>";
}
const rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const schema = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
function relation(kind: string, target: string) {
  return `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${rel}/${kind}" Target="${target}"/></Relationships>`;
}
// Feed the worksheet incrementally. Even a large workbook never becomes a DOM
// or a million-cell object graph. Only the compressed artifact stays in memory.
export function conversationFile(audience: ExportAudience, spec: Pick<ExportSpec, "locale" | "format">) {
  if (!Object.hasOwn(columns, audience)) throw Error("export_role");
  const parts: Uint8Array[] = [];
  let size = 0,
    lines = 0,
    buffer = "";
  const push = (bytes: Uint8Array) => {
    size += bytes.length;
    if (size > 64 * 1024 * 1024) throw Error("export_size");
    parts.push(bytes);
  };
  const workbook = spec.format === "xlsx";
  const zip = new Zip((error, data) => {
    if (error) throw error;
    push(data);
  });
  const sheet = new ZipDeflate("xl/worksheets/sheet1.xml", { level: 1 });
  if (workbook) {
    const entry = (name: string, content: string) => {
      const file = new ZipDeflate(name);
      zip.add(file);
      file.push(strToU8(content), true);
    };
    entry(
      "[Content_Types].xml",
      `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
    <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
    <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
    <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`,
    );
    entry("_rels/.rels", relation("officeDocument", "xl/workbook.xml"));
    entry("xl/_rels/workbook.xml.rels", relation("worksheet", "worksheets/sheet1.xml"));
    entry(
      "xl/workbook.xml",
      `<workbook xmlns="${schema}" xmlns:r="${rel}"><sheets><sheet name="${spec.locale === "es" ? "Datos" : "Data"}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    );
    zip.add(sheet);
    buffer = `<worksheet xmlns="${schema}"><sheetViews><sheetView workbookViewId="0"><pane xSplit="0" ySplit="1" topLeftCell="A2" state="frozen"/></sheetView></sheetViews><cols><col min="1" max="14" width="24" customWidth="1"/></cols><sheetData>`;
  } else buffer = "\ufeff";
  function flush(last = false) {
    const bytes = strToU8(buffer);
    if (workbook) sheet.push(bytes, last);
    else push(bytes);
    buffer = "";
  }
  function add(cells: readonly (string | number)[]) {
    if (++lines > 1048576 || cells.length !== columns[audience].length) throw Error("export_shape");
    buffer += workbook ? "<row>" + cells.map(xml).join("") + "</row>" : cells.map(csv).join(",") + "\r\n";
    if (buffer.length > 64000) flush();
  }
  const visible = (cells: readonly (string | number)[]) =>
    audience === "team" ? cells : cells.filter((_, i) => fields[i] !== "direction");
  add(visible(spec.locale === "es" ? es : fields));
  return {
    emit: (row: ExportRecord) => {
      if (audience === "client_admin" && row.kind === "label" && row.dimension === "direction") return;
      add(visible(project(row, spec.locale)));
    },
    finish() {
      if (workbook)
        buffer +=
          '</sheetData><autoFilter ref="A1:' + (audience === "team" ? "N" : "M") + lines + '"/></worksheet>';
      flush(true);
      if (workbook) zip.end();
      return Buffer.concat(parts, size);
    },
  };
}

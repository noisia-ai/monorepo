import type { Draft } from "./compose";
import { datasetFor, small, type References } from "../study-data/gates-numbers";
import { markers, parsePointer, resolvePointer } from "../study-spec/ref";

// The notice can identify a total structurally in an offline draft. The worker
// and editor supply the scoped corpus references to verify its value and period.
export function hasOpeningTotal(d: Draft, refs?: References) {
  function total(pointer: string) {
    try {
      const { ref, column, selector } = parsePointer(pointer);
      if (column !== "mentions" || Object.keys(selector).length) return false;
      if (!refs) return true;
      const data = datasetFor(ref, refs);
      const n = resolvePointer(pointer, data);
      return data.base.label === "conversacion_recolectada" && !data.base.filters &&
        data.base.period.from === d.edition.period.from && data.base.period.to === d.edition.period.to &&
        data.total_rows === 1 && !data.columns.some(c => c.role === "dimension") &&
        typeof n === "number" && n >= 0 && !small(n);
    } catch {
      return false;
    }
  }
  return d.page.slides.some(slide => !slide.chapter && slide.blocks.some(block => {
    if ("chart" in block) {
      const { type, data, encoding } = block.chart;
      return type === "kpi" && "ref" in data && encoding.value === "mentions" && total(data.ref + ".mentions");
    }
    if (block.component !== "conversation_total" && block.component !== "glossary") return false;
    if (block.component === "conversation_total") {
      const value = block.data.total ?? Object.values(block.data)[0];
      return typeof value === "string" && total(value);
    }
    if (Object.entries(block.data).some(([key, value]) =>
      /_\d+$/.test(key) && typeof value === "string" && total(value))) return true;
    return Object.entries(block.text ?? {}).some(([key, text]) =>
      /_\d+$/.test(key) && !Object.hasOwn(block.data, key) &&
      markers(text).some(m => (!m.format || m.format === "entero") && total(m.pointer)));
  }));
}

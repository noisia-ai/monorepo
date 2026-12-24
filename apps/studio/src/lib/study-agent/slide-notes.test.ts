import assert from "node:assert/strict";
import test from "node:test";
import type { Unit } from "@noisia/db/study-book/composition-units";
import { fixture } from "./eval";
import { gateNotes } from "./notices";
import { runStage } from "./units";

for (const language of ["es-MX", "en-US"] as const) {
  test("only measured visual findings follow unchanged slides through reordering · " + language, async () => {
    const doc = fixture();
    doc.edition.language = language;
    const [first, second, third, fourth] = doc.page.slides;
    const visual = [first!, second!].map(({ id }) => ({
      lamina: id, id: "desborde" as const, grupo: "forma" as const, severidad: "bloquea" as const,
      detalle: "", arreglo: "",
    }));
    const oldGate = gateNotes([{ ...visual[0]!, lamina: fourth!.id, id: "tipo_titulo", grupo: "texto" }], doc.page.slides, language);
    const initial = [...oldGate, ...gateNotes(visual, doc.page.slides, language)];
    const selections: (string[] | undefined)[] = [];
    let revision = 1;
    const result = await runStage({ name: "revision", key: "test", revision: 0 } as Unit, [], {
      async read() { return { revision, document: doc }; },
      async review() { return []; },
      async usage() { return { actual: 0, bytes: 0 }; },
      async validate(_doc, _final, changed, measured) {
        selections.push(changed);
        if (changed) return [];
        measured?.(visual);
        return initial;
      },
      async turn(_issues, notes) {
        assert.deepEqual(notes, initial);
        doc.page.slides.splice(0, 3, third!, { ...second!, title: "Edited title" }, first!);
        revision++;
        return { paused: false };
      },
    });
    assert.deepEqual(selections, [undefined, [second!.id]]);
    assert.deepEqual(result?.pending, gateNotes([visual[0]!], doc.page.slides, language));
    assert.match(result!.pending[0]!, / 3 ·/);
  });
}

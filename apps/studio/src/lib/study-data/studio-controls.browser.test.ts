import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { chromium, webkit } from "playwright";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import React from "react";
import { UiTextInput, UiTextArea, UiSwitch } from "../../components/ui/UiField";
import { UiButton } from "../../components/ui/UiButton";

const root = new URL("../../components/ui/", import.meta.url);
const css = ["tokens.css","ui.css"].map(file=>readFileSync(new URL(file,root),"utf8")).join("\n");
const guard = new URL("../../../../../scripts/studio-controls.mjs",import.meta.url);
Object.assign(globalThis, {React});

for (const engine of [chromium,webkit]) {
  test("Journey checks native appearance, focus, headings and system controls in " + engine.name(),
    {skip:process.env.NOISIA_STUDY_BROWSER!=="1"}, async () => {
    const { inspectStudioControls } = await import(fileURLToPath(guard));
    const browser = await engine.launch();
    try {
      for (const width of [390,1440]) {
        const page = await browser.newPage({viewport:{width,height:850}});
        await page.setContent(`<button>Outside main</button><main>
          <input hidden><input type="hidden"><button style="display:none"></button>
          <div hidden><select></select></div>
          <h1>Raw heading</h1><select data-ui-control="test"></select>
          <textarea style="border:2px inset"></textarea>
          <button style="background:ButtonFace">Plain</button>
          <input type="checkbox"><input type="radio">
          <input type="text" style="outline:2px solid blue" data-ui-control="test" />
        </main>`);
        await page.keyboard.press("Tab");
        await page.locator('[type="text"]').focus();
        const failures = await page.evaluate(inspectStudioControls) as {rule:string}[];
        for(const rule of ["ownership","heading","appearance","border","buttonface","focus"])
          assert.ok(failures.some(f=>f.rule===rule),engine.name()+" "+width+" "+rule);
        assert.equal(failures.filter(f=>f.rule==="ownership").length,4);
        // A tooltip or help trigger needs its real component marker.
        // A system marker never excuses native relief or a neighbouring action.
        await page.setContent(`<main>
          <button type="button" data-help aria-label="Help"><svg></svg></button>
          <button type="button" data-help data-ui-control="UiHelp" aria-label="Help" style="border:2px outset"><svg></svg></button>
          <button type="button" aria-haspopup="dialog">Unrelated</button>
        </main>`);
        const triggers=await page.evaluate(inspectStudioControls) as {rule:string;component:string|null}[];
        assert.equal(triggers.filter(f=>f.rule==="ownership").length,2);
        assert.equal(triggers.filter(f=>f.rule==="border" && f.component==="UiHelp").length,1);
        // Three unmarked legend actions used to bypass ownership by their shape.
        await page.setContent(`<main><div aria-label="Sentiment">${Array.from({length:3}, () =>
          '<button type="button" aria-pressed="false"><i></i><span>Label</span><strong>1</strong></button>').join("")}</div></main>`);
        const legend = await page.evaluate(inspectStudioControls) as {rule:string}[];
        assert.equal(legend.filter(f=>f.rule==="ownership").length,3);
        const controls=renderToStaticMarkup(h("main",{className:"ui-scope"},
          h("h1",{className:"ui-title"},"Studio"),
          h(UiButton,{children:"Save"}), h(UiTextInput,{defaultValue:""}),
          h(UiTextArea,{defaultValue:""}), h(UiSwitch,{label:"Active",checked:true,onChange:()=>{}})));
        await page.setContent("<style>"+css+"</style>"+controls);
        await page.keyboard.press("Tab");
        assert.deepEqual(await page.evaluate(inspectStudioControls),[]);
        await page.close();
      }
    } finally { await browser.close(); }
  });
}

test("Studio actions keep the relationships, state and form target of the original control", () => {
  const html = renderToStaticMarkup(h(UiButton, {
    children: "Open", type: "submit", form: "editor", id: "trigger", tabIndex: -1,
    "aria-label": "Open map", "aria-controls": "map", "aria-expanded": true, "aria-pressed": true
  }));
  for (const attr of ['form="editor"', 'type="submit"', 'id="trigger"', 'aria-label="Open map"',
    'aria-controls="map"', 'aria-expanded="true"', 'aria-pressed="true"', 'tabindex="-1"'])
    assert.ok(html.toLowerCase().includes(attr.toLowerCase()), attr);
});

test("calendar inputs keep the file control's focus ring on the outer frame", () => {
  // WebKit can put focus on an internal segment without matching
  // :focus-visible on the input. The frame must still reflect :focus-within.
  for (const type of ["file", "date", "month", "datetime-local"] as const) {
    const html = renderToStaticMarkup(h(UiTextInput, { type, defaultValue: "" }));
    assert.match(html, /^<span class="[^"]*tw:focus-within:outline-2 [^"]*tw:focus-within:outline-ring/);
  }
  assert.doesNotMatch(renderToStaticMarkup(h(UiTextInput, { type: "text", defaultValue: "" })), /focus-within/);
});

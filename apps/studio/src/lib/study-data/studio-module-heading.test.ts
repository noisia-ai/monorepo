import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { SignalV2ModuleHeader } from "../../components/signal-v2/SignalV2ModuleHeader";

Object.assign(globalThis, { React });

test("a module keeps its title, status and accessible name when it has filters", () => {
  const html = renderToStaticMarkup(React.createElement(SignalV2ModuleHeader, {
    title: "Menciones", titleId: "mentions", icon: null, subtitle: "Periodo",
    status: "Actualizado", controls: "Filtros"
  }));
  assert.match(html, /<h1[^>]*id="mentions"[^>]*>Menciones<\/h1>/);
  assert.match(html, /<h1[^>]*class="ui-title"/);
  assert.match(html, /class="ui-tag">Actualizado</);
  assert.match(html, /Filtros/);
});

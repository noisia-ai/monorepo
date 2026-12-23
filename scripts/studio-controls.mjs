// Runs inside the page. Diagnostics contain structural information only, never
// field values, chart labels, client prose or account identifiers.
export function inspectStudioControls({ includeDeferred = false } = {}) {
  const findings = [];
  const probe = document.createElement("div");
  probe.style.cssText = "position:fixed;visibility:hidden;pointer-events:none;inset:0 auto auto 0";
  document.body.append(probe);
  try {
    probe.style.backgroundColor = "ButtonFace";
    const face = getComputedStyle(probe).backgroundColor;
    const signature = style => [style.fontFamily, style.fontSize, style.fontWeight, style.lineHeight].join("/");
    const visible = node => {
      if (!node.getClientRects().length || node.closest("[hidden]")) return false;
      const rect = node.getBoundingClientRect();
      if (!rect.width || !rect.height || getComputedStyle(node).visibility !== "visible") return false;
      for (let p=node;p;p=p.parentElement) {
        const style = getComputedStyle(p);
        if (style.opacity === "0" || style.contentVisibility === "hidden" ||
            /^(?:inset\(50%\)|rect\(0px, 0px, 0px, 0px\))$/.test(style.clipPath) ||
            style.clip === "rect(0px, 0px, 0px, 0px)") return false;
      }
      return true;
    };
    // 2026-12-22 · Only ownership is deferred. Appearance, focus, titles
    // and every other control on these pages are still checked.
    function deferredOwner(el) {
      if (el.localName !== "button" || el.type !== "button") return;
      // #879 currently owns primitives/surfaces.tsx (help, tooltip, filter,
      // overflow menu) and UiNavigation.tsx (the signed-in account).
      const shape = Array.from(el.children, child => child.localName).join("/");
      if (el.matches("[data-help][aria-label]") && shape === "svg") return "UiHelp #879";
      if (el.id.startsWith("base-ui-")) {
        if (el.hasAttribute("data-base-ui-tooltip-trigger") && ["", "span"].includes(shape)) return "Tooltip #879";
        if (el.matches("[aria-haspopup=menu][aria-expanded][aria-label]") && shape === "svg") return "Menu #879";
        if (el.matches("[data-base-ui-click-trigger][aria-haspopup=dialog][aria-expanded][aria-label]")) {
          if (["span/svg", "svg/span/svg"].includes(shape)) return "FilterPill #879";
          if (shape === "div" && el.closest("header")) return "UiNavigation #879";
        }
      }
      // #555, #876, #879 · The three pressed-state actions in the
      // sentiment chart legend still live in SignalV2BrandMonitoring.
      if (el.hasAttribute("aria-pressed") && el.parentElement.hasAttribute("aria-label")
          && /^(i\/span\/strong)(\/small)?$/.test(shape)
          && el.parentElement.querySelectorAll(":scope > button[aria-pressed]").length === 3)
        return "Sentiment legend #555 #876 #879";
      // #555, #876, #879 own the one retry action in the unavailable
      // mentions header in SignalV2BrandMonitoring.tsx.
      if (/^\/brands\/[^/]+\/listening\/mentions\/?$/.test(location.pathname)
          && el.closest("[data-workspace-header][data-signal-module-header]")
          && !shape && !el.hasAttribute("aria-label") && !el.id
          && el.parentElement.querySelectorAll("button").length === 1)
        return "SignalV2BrandMonitoring #555 #876 #879";
    }
    for (const main of document.querySelectorAll("main")) {
      // Shared headings can also be supplied by the app shell. Resolve the
      // actual type ramp at this viewport, including mobile media queries.
      const titles = new Set();
      const reference = document.createElement("div");
      reference.style.cssText = probe.style.cssText;
      main.append(reference);
      try {
        for (const variant of ["ui-title","ui-section-title","ui-card-title","ui-section__title"]) {
          reference.className = variant;
          const style = getComputedStyle(reference);
          if (style.fontWeight === "700") titles.add(signature(style));
        }
      } finally { reference.remove(); }
      const targets = main.querySelectorAll("button,select,textarea,input:not([type=hidden]),h1,h2,h3,h4");
      for (const el of targets) {
        if (el.closest("main") !== main || !visible(el)) continue;
        // The page and story renderers own their artboards. Their surrounding
        // player buttons, toolbar and navigation still belong to Studio.
        if (el.closest("[data-study-title],[data-study-grid],[data-story-canvas]")) continue;
        const css = getComputedStyle(el);
        const tag = el.localName;
        const report = rule => findings.push({ rule, tag, type:tag==="input"?el.type:undefined,
          component:el.closest("[data-ui-control]")?.getAttribute("data-ui-control") ?? null });
        if (/^h[1-4]$/.test(tag)) {
          if (!titles.has(signature(css))) report("heading");
          continue;
        }
        if (!el.closest("[data-ui-control]")) {
          const deferred = deferredOwner(el);
          if (!deferred) report("ownership");
          else if (includeDeferred) findings.push({rule:"deferred", tag, component:deferred});
        }
        if (tag === "select" && css.appearance !== "none") report("appearance");
        if (css.backgroundColor === face) report("buttonface");
        if (["Top","Left","Right","Bottom"].some(side => /^(inset|outset)$/.test(css["border"+side+"Style"])))
          report("border");
        if (el.matches(":focus-visible") && (css.outlineStyle === "auto" ||
          (css.outlineStyle !== "none" && /^rgb\(0, (?:0|95|122), (?:204|255)\)$/.test(css.outlineColor))))
          report("focus");
      }
    }
    return findings;
  } finally { probe.remove(); }
}

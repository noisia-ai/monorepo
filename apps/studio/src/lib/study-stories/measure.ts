// Passed directly to Playwright. Do not close over Node state.
export function measureScene() {
  const safe = document.querySelector<HTMLElement>(`[data-slot][aria-hidden="false"] [data-story-safe]`)
    ?? document.querySelector<HTMLElement>("[data-story-safe]");
  if (!safe) return ["missing_canvas"];
  const region = safe.getBoundingClientRect();
  const issues = new Set<string>();
  const elements = [safe, ...safe.querySelectorAll<HTMLElement>("*:not(style)")];
  for (const parent of elements) {
    // Posters and live charts overlap by design. Measure their shared frame once.
    if (parent instanceof SVGElement || parent.closest("[data-story-plot]")) continue;
    const boxes: DOMRect[] = [];
    for (const node of parent.childNodes) {
      if (node instanceof HTMLStyleElement || node instanceof Comment) continue;
      if (node instanceof Text && !node.data.trim()) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      const rect = node instanceof Element ? node.getBoundingClientRect() : range.getBoundingClientRect();
      if (!rect.width || !rect.height) continue;
      if (rect.top < region.top - 1 || rect.left < region.left - 1 ||
        rect.bottom > region.bottom + 1 || rect.right > region.right + 1) issues.add("outside_safe_area");
      if (boxes.some(other => Math.min(rect.right, other.right) - Math.max(rect.left, other.left) > 1 &&
        Math.min(rect.bottom, other.bottom) - Math.max(rect.top, other.top) > 1)) issues.add("overlap");
      boxes.push(rect);
    }
    if (parent.clientWidth && (parent.scrollWidth > parent.clientWidth + 1 ||
      (getComputedStyle(parent).overflowY !== "visible" && parent.scrollHeight > parent.clientHeight + 1))) issues.add("clipping");
  }
  return [...issues];
}

import { luminance, type resolveStyle } from "./layers";
const anchors = [
  [0.95, 0.06],
  [0.04, 0.92],
  [0.98, 0.68],
  [0.02, 0.16],
  [0.46, 1.04],
  [1.01, 0.3],
  [0.08, 0.04],
  [0.64, 1.02],
  [0.96, 0.94],
  [0.03, 0.52],
  [0.72, -0.04],
  [0.99, 0.5],
] as const;

export function background({ theme, settings }: ReturnType<typeof resolveStyle>, slide: number) {
  if (!theme.backgrounds || slide < 2) return null;
  const i = slide - 2;
  const dark = luminance(theme.palette.background) < 0.25;
  let state = ((settings.seed ?? 20260915) + i) >>> 0;
  const between = (a: number, b: number) =>
    a + (b - a) * ((state = (Math.imul(1664525, state) + 1013904223) >>> 0) / 4294967296);
  const colors = [theme.palette.down, theme.palette.up];
  if (i % 3) colors.reverse();
  const blur = settings.blur ?? 52;
  const layers = colors.map((color, j) => {
    const [x, y] = anchors[(i + 5 * j) % anchors.length]!;
    const r =
      480 * (dark ? (j ? between(0.26, 0.34) : between(0.38, 0.52)) : j ? between(0.16, 0.26) : between(0.32, 0.46));
    const alpha = dark ? (j ? between(40, 46) : between(70, 78)) : j ? between(8, 14) : between(16, 26);
    return `<ellipse cx="${x * 480}" cy="${y * 270}" rx="${r.toFixed(2)}" ry="${(0.78 * r).toFixed(2)}" fill="${color}" opacity="${((alpha * (settings.strength ?? 1)) / 255).toFixed(4)}" filter="url(#soft)"/>`;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 270"><defs><filter id="soft" x="-100%" y="-100%" width="300%" height="300%"><feGaussianBlur stdDeviation="${blur}"/></filter><filter id="finish"><feGaussianBlur stdDeviation="${blur * 0.35}"/></filter></defs><g filter="url(#finish)">${layers.join("")}</g></svg>`;
}

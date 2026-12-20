import geography from "./geo/mx-states.json";

export const mapName = "mx-states";
export const regions = new Set(Object.keys(geography.estados));

// Pitch Kit supplies already projected, simplified rings. Keep islands as
// independent polygons and reverse screen Y for the geographic coordinate plane.
export function mexico() {
  const features = Object.entries(geography.estados).map(([name, { d, c }]) => {
    const polygons = d.split("Z").filter(s => s.trim()).map(part => {
      const ring = [...part.matchAll(/([\d.]+),([\d.]+)/g)].map(([, x, y]) => [Number(x), -Number(y)]);
      return [[...ring, ring[0]!]];
    });
    return { type: "Feature" as const, properties: { name, cp: [c[0]!, -c[1]!] as [number, number] },
      geometry: { type: "MultiPolygon" as const, coordinates: polygons } };
  });
  return { type: "FeatureCollection" as const, features };
}

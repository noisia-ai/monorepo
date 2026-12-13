import { useTranslations } from "next-intl";
import { UiChart, type Plot } from "./UiChart";
import { Card } from "./primitives/surfaces";

export function ChartGallery() {
  const t = useTranslations("UiSystem.charts");
  const labels = ["1", "2", "3", "4", "5", "6", "7"],
    tracks = [
      { name: t("mentions"), data: [34, 38, 35, 46, 50, 47, 62] },
      { name: t("base"), data: [25, 23, 35, 28, 39, 33, 41], dashed: true },
    ];
  const rows = [
    { name: "Web", value: 62 },
    { name: t("blogs"), value: 30 },
  ];
  const plots: Plot[] = [
    { kind: "area", labels, tracks },
    { kind: "bars", rows },
    { kind: "treemap", rows },
    {
      kind: "bubbles",
      points: rows.map((r, i) => ({ ...r, share: r.value / 100, interactions: i * 85 })),
      x: t("mentions"),
      y: t("share"),
    },
    {
      kind: "heat",
      cols: labels.slice(0, 3),
      rows: rows.map((p) => p.name),
      cells: [
        [0, 0, 52],
        [0, 1, 48],
        [1, 0, 71],
        [1, 1, 29],
        [2, 0, 62],
        [2, 1, 38],
      ],
    },
    { kind: "stacked", rows },
    { kind: "spark", labels, tracks },
  ];
  return (
    <section data-plots="" className="tw:grid tw:items-start tw:wide:grid-cols-3 tw:gap-3">
      {plots.map((plot) => (
        <Card key={plot.kind}>
          <UiChart label={t("mentions")} plot={plot} networks={plot.kind === "stacked" ? rows : undefined} />
        </Card>
      ))}
    </section>
  );
}

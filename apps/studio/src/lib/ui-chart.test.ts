import assert from "node:assert/strict";
import { test } from "node:test";
import { chartOptions } from "../components/ui/UiChart";

test("a comparison never fills gaps or uses HTML from the data", () => {
  const options = chartOptions(
    {
      kind: "area",
      labels: ["a", "b"],
      tracks: [
        { name: "current", data: [0, 42] },
        { name: "previous", data: [null, 20], dashed: true },
      ],
    },
    "en-US",
  ) as {
    tooltip: { renderMode: string };
    series: [{ smooth: number }, { lineStyle: { type: string }; data: unknown[]; areaStyle: unknown }];
  };
  assert.equal(options.tooltip.renderMode, "richText");
  assert.equal(options.series[0].smooth, 0.28);
  assert.equal(options.series[1].lineStyle.type, "dashed");
  assert.equal(options.series[1].data[0], null);
  assert.equal(options.series[1].areaStyle, undefined);
});

test("zero interactions are plottable without changing the reported total", () => {
  const options = chartOptions(
    { kind: "bubbles", points: [{ name: "A", value: 50, share: 0.5, interactions: 0 }], x: "X", y: "Y" },
    "en-US",
  ) as {
    yAxis: { type: string };
    series: [{ data: [{ value: number[] }] }];
    tooltip: { formatter: (params: { dataIndex: number }) => string };
  };
  assert.equal(options.yAxis.type, "log");
  assert.deepEqual(options.series[0].data[0].value, [50, 1]);
  assert.equal(options.tooltip.formatter({ dataIndex: 0 }), "A\nX  50\nY  0");
});

test("a day without neighbours remains visible without joining gaps", () => {
  const option = chartOptions(
    {
      kind: "line",
      labels: ["a", "b", "c"],
      tracks: [
        { name: "Count", data: [null, 2, null] },
        { name: "Daily", data: [1, 2, 3] },
      ],
    },
    "en-US",
  );
  const tracks = option.series as { showSymbol: boolean }[];
  assert.equal(tracks[0]?.showSymbol, true);
  assert.equal(tracks[1]?.showSymbol, false);
});

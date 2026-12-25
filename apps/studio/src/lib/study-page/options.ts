import type { EChartsCoreOption } from "echarts/core";
import type { Locale } from "../study-spec/format";
import type { ResolvedTheme } from "../study-spec/theme";
import type { ResolvedChart } from "../study-spec/resolved";
import { capaNoisiaBase, resolveLayers } from "../study-spec/theme";
import { calendar, timeField, dateTicks, ease, family, ink, key, label, ms, number, plot, points, publicLabel, type Point, type Surface } from "./chart-data";
import { validateResolvedChart } from "./gates-chart";
import { mapName } from "./regions";


export type ChartLayout = {
  surface: Surface; width: number; height: number; reducedMotion?: boolean;
  locale?: Locale; theme?: ResolvedTheme; other?: string;
};
const baseTheme = resolveLayers([capaNoisiaBase]);
type Hit = { data?: { rowIndex?: number; caption?: string; figure?: string }; name: string };
export class ChartError extends Error {
  constructor(readonly error: string, readonly suggestion: string) { super(error + ": " + suggestion); }
}
function context(chart: ResolvedChart, layout: ChartLayout) {
  const { width, height, surface, locale = "en-US", theme = baseTheme, reducedMotion } = layout;

  const rows = points(chart, locale, layout.other);
  const { encoding: e, table } = chart;
  const story = surface === "story";
  const scale = story ? width / 1080 : Math.min(1.8, Math.max(1, width / 900));
  const font = (story ? plot["story-label"] : plot.label) * scale;
  const figure = (story ? plot["story-figure"] : plot.label + 2) * scale;
  const { palette } = theme;
  const muted = table.flags?.includes("base_chica");
  const colors = palette.series.filter(color => color !== palette.down);
  const color = (i: number) => muted ? palette.muted : colors[i % colors.length] ?? palette.up;
  const client = rows.some(p => key(p.row[e.label!]) === "cliente");
  const tint = (p: Point, i: number) => muted ? palette.muted :
    client ? key(p.row[e.label!]) === "cliente" ? palette.up : ink["line-strong"] :
    chart.type === "diverging" && (p.amount ?? 0) < 0 ? palette.down : color(i);
  const tick = { color: palette.muted, fontSize: font, hideOverlap: true };
  const axis = { axisTick: { show: false }, axisLine: { show: false }, axisLabel: tick };
  const axisFor = (field?:string) => {
    const col=table.columns.find(c=>c.name===field);
    return col?.type==="ratio" || col?.unit==="percent" ?
      {...tick, formatter:(n:number)=>new Intl.NumberFormat(locale,{style:"percent",maximumFractionDigits:2}).format(n)} : tick;
  };
  const numeric = { ...axis, axisLabel:axisFor(e.value), type: "value", splitNumber: 4, splitLine: { lineStyle: { color: ink.line } } };
  const category = (data: string[]) => ({ ...axis, type: "category", data });
  const name = (k?: string) => publicLabel(table.columns.find(c => c.name === k)?.label ?? "");
  const delay = (i: number) => reducedMotion ? 0 : i * ms("chart-stagger");
  const enter = reducedMotion ? 0 : ms("chart-enter");
  const draw = reducedMotion ? 0 : ms("chart-draw");
  const motion = { animationDuration: enter, animationEasing: ease, animationDelay: delay,
    animationDurationUpdate: enter, animationEasingUpdate: ease, animationDelayUpdate: delay };
  const peak = rows.reduce((best, p) => (p.amount ?? -Infinity) > (best.amount ?? -Infinity) ? p : best, rows[0]!);
  const focus = rows.find(p => p.focus) ?? peak;
  const item = (p: Point, caption = p.name, figure = p.text) => ({ name: caption, rowIndex: p.index, caption, figure });
  const grid = { left: font, right: font, top: 2 * font, bottom: font, containLabel: true };
  const reference = chart.options?.reference_line;
  const markLine = (swap=false, dates?:string[]) => {
    if (!reference) return;
    const data=Object.entries(reference).flatMap(([axis,value])=>{
      if (value===undefined) return [];
      if (axis==="x" && dates) {
        // Resolved references are numbers. Match YYYYMM, YYYYMMDD or
        // a UTC epoch to its category, never a zero-based point index.
        const date=dates.findIndex(k=>Number(k.replaceAll("-",""))===value || Date.parse(k)===value);
        return date<0 ? [] : [{xAxis:date}];
      }
      return [{[(swap ? axis==="x" ? "y" : "x" : axis)+"Axis"]:value}];
    });
    return data.length ? {symbol:"none",silent:true,label:{show:false},
      lineStyle:{type:"dashed",color:palette.muted},data} : undefined;
  };
  return { chart, width, height, rows, story, scale, font, figure, palette, color, tint, tick, numeric, category,
    name, delay, enter, draw, motion, peak, focus, item, grid, markLine, axisFor, e, locale };
}
type Context = ReturnType<typeof context>;

function bars(c: Context) {
  const { rows, chart, grid, numeric, category, story, font, figure, width, height, palette, focus, item, tint, motion, markLine } = c;
  const slot = width / rows.length;
  const long = rows.some(p => p.name.length * font * .6 > slot - font);
  const horizontal = story || chart.type === "diverging" || slot < font * 6 || long;
  const group = chart.encoding.color;
  const groups = group ? [...new Set(rows.map(p=>key(p.row[group])))].sort() : [];
  const values = rows.map(p => p.amount ?? 0);
  const min = Math.min(0, ...values), max = Math.max(0, ...values);
  const axis = { ...numeric, min, max: max || (min < 0 ? 0 : 1), show: !story };
  const labels = { ...category(rows.map(p => p.amount===null ? p.name+"  –" : p.name)), inverse: horizontal, show: !story,
    axisLabel: { ...c.tick, interval: 0, margin: min < 0 ? figure * 3.2 : 8, width: horizontal ? width * .27 : slot - font, overflow: "truncate", ellipsis: "…" } };
  const radius = plot["bar-radius"] * c.scale;
  const gap = story ? font * 1.8 : font;
  const band = (height - gap * 2) / rows.length;
  const stripe = Math.min(plot["story-bar"] * c.scale, band * .38);
  const offset = story ? (band - stripe) / 2 - font * .45 : 0;
  return {
    grid: story ? { top: gap, bottom: gap, left: font, right: font } :
      { ...grid, left: font, right: horizontal ? figure * 4 : font, top: figure * 2 },
    xAxis: horizontal ? axis : labels, yAxis: horizontal ? labels : axis,
    graphic: story ? rows.flatMap((p, i) => {
      const top = gap + band * i + offset - font * 1.1;
      return [{ type: "text", left: font, top, silent: true, style: { text: p.name, fill: palette.ink,
        fontFamily: family, fontSize: font, width: width - figure * 6, overflow: "truncate", ellipsis: "…" } },
      ...(focus === p || p.amount === null ? [{ type: "text", right: font, top: top - (figure - font), silent: true,
        style: { text: p.text, fill: palette.ink, fontSize: figure, fontWeight: 700, fontFamily: family } }] : [])];
    }) : undefined,
    series: [{ ...motion, type: "bar", markLine:markLine(horizontal), barWidth: story ? stripe : "70%",
      data: rows.map(p => {
        const negative = (p.amount ?? 0) < 0;
        const round = horizontal ? negative ? [radius,0,0,radius] : [0,radius,radius,0] :
          negative ? [0,0,radius,radius] : [radius,radius,0,0];
        return { ...item(p), value: p.amount, itemStyle: { color: tint(p, group ? groups.indexOf(key(p.row[group])) : 0), borderRadius: round },
          label: { show: !story, position: horizontal ? negative ? "left" : "right" : negative ? "bottom" : "top",
            formatter: () => p.text, fontSize: figure, color: palette.ink, valueAnimation: true } };
      }) }],
  };
}

function lollipop(c: Context) {
  const { rows, e, numeric, category, grid, motion, font, item, color, story } = c;
  const second = e.x ?? e.size;
  const starts = rows.map(p => second ? number(p.row[second]) : 0);
  return { grid: { ...grid, top: story ? font * 2 : font, right: font * 4 },
    xAxis: { ...numeric, show: !story }, yAxis: { ...category(rows.map(p => p.name)), inverse: true,
      axisLabel: story ? { ...c.tick, inside: true, align: "left", verticalAlign: "bottom", padding: [0,0,font,0] } : c.tick },
    series: [
      ...rows.map((p, i) => ({ ...motion, type: "line", silent: true, symbol: "none", animationDelay: c.delay(i),
        lineStyle: { color: ink["line-strong"] }, data: [[starts[i], i], [p.amount, i]] })),
      ...[e.value!, ...(second ? [second] : [])].map((field, j) => ({ ...motion, type: "scatter", color: color(j),
        name: c.name(field), symbolSize: font, data: rows.map((p, i) => ({
          ...item(p, p.name + " · " + c.name(field), label(p.row[field])), value: [number(p.row[field]), i],
          label: { show: !story || (p === c.focus && !j), position: (number(p.row[field]) ?? 0) < (number(p.row[j ? e.value! : second!]) ?? 0) || (j && starts[i] === p.amount) ? "left" : "right", fontSize: c.figure,
            formatter: () => label(p.row[field]) },
        })) })),
    ] };
}

function seriesKeys(rows: Point[], field?: string) {
  return [...new Set(rows.map(p => key(p.row[field!])))];
}
function trends(c: Context) {
  const { rows, e, chart, grid, motion, item, numeric, category, color, story, font, figure, palette, draw } = c;
  const multiple = chart.type === "small_multiples";
  const groups = seriesKeys(rows, multiple ? e.panel : e.series);
  const dates = calendar(seriesKeys(rows, e.time));
  const ticks = dateTicks(dates, c.locale);
  const axisTicks = (panel?:string) => {
    const present = new Set(rows.filter(p=>p.amount!==null &&
      (panel===undefined || key(p.row[e.panel!])===panel)).map(p=>key(p.row[e.time!])));
    return ticks.map((tick,i)=>present.has(dates[i]!) ? tick : tick+"  –");
  };
  const columns = Math.min(2, groups.length), count = Math.ceil(groups.length / columns);
  const w = c.width / columns, h = c.height / count;
  const values = rows.flatMap(p => p.amount === null ? [] : [p.amount]);
  const y = { ...numeric, show: !story || !multiple, splitNumber: story ? 2 : 4,
    min: chart.type === "line" && values.length ? Math.min(...values) : Math.min(0, ...values), max: Math.max(0, ...values) || undefined };
  const x = { ...category(axisTicks()), boundaryGap: false, axisLabel: { ...c.tick, margin:font, showMinLabel: true, showMaxLabel: true } };
  const names = groups.map(group => {
    const field = multiple ? e.panel : e.series;
    return field ? label(rows.find(p => key(p.row[field]) === group)?.row[field]) : c.name(e.value);
  });
  const legend = !multiple && groups.length > 1;
  const hero = c.focus;
  return {
    legend: { show: legend, data: names, textStyle: { fontSize: font, color: palette.ink } },
    grid: multiple ? groups.map((_, i) => ({ left: i % columns * w + font, top: Math.floor(i / columns) * h + font * 2,
      width: w - 3 * font, height: h - 3 * font, containLabel: true })) :
      { ...grid, left: font * 2, right: font * 2.5, top: font * (legend ? 4.5 : 2.5) },
    graphic: multiple ? names.map((text, i) => ({ type: "text", left: i % columns * w + font, top: Math.floor(i / columns) * h + font * .25,
      style: { text, fontSize: font, fill: palette.ink, fontFamily: family, fontWeight: 700 } })) : undefined,
    xAxis: multiple ? groups.map((group, gridIndex) => ({ ...x, data:axisTicks(group), gridIndex })) : x,
    yAxis: multiple ? groups.map((_, gridIndex) => ({ ...y, gridIndex })) : y,
    series: groups.map((group, i) => {
      const field = multiple ? e.panel : e.series;
      const groupRows = rows.filter(p => key(p.row[field!]) === group);
      const client = groups.includes("cliente");
      const tint = client ? group === "cliente" ? palette.up : palette.muted : color(i);
      return { ...motion, type: "line", name: names[i], color: tint, smooth: plot.smooth, connectNulls: false,
        animationDuration: draw, animationDelay: c.delay(i), animationDurationUpdate: draw, animationDelayUpdate: c.delay(i),
        xAxisIndex: multiple ? i : 0, yAxisIndex: multiple ? i : 0, markLine: c.markLine(false,dates), symbol: "circle",
        symbolSize: multiple ? font * .4 : font * .78, itemStyle: { borderColor: palette.background, borderWidth: 2 },
        lineStyle: { width: story ? plot["story-line"] * c.scale : (multiple ? plot["line-mini"] : plot.line) * c.scale, cap: "round" },
        areaStyle: chart.type === "area" ? { opacity: plot.area } : undefined,
        data: dates.map((date, j) => {
          const p = groupRows.find(row => key(row.row[e.time!]) === date);
          if (!p) return null;
          return { ...item(p, [names[i], ticks[j]].join(" · ")), value: p.amount,
            label: { show: p === hero && p.amount !== null, position: "top", fontSize: figure, color: palette.ink,
              formatter: () => p.text, fontWeight: 700 } };
        }),
      };
    }),
  };
}

function heatmap(c: Context) {
  const { rows, e, grid, item, motion, category, story, font, palette, focus } = c;
  const time = timeField(c.chart);
  const keys = (field:string) => field===time ? calendar(seriesKeys(rows,field)) : seriesKeys(rows,field);
  const xs = keys(e.x!), ys = keys(e.y!);
  const names = (field: string, axis: string[]) => {
    if (field!==time) return axis.map(k => label(rows.find(p => key(p.row[field]) === k)?.row[field]));
    const present = new Set(rows.filter(p=>p.amount!==null).map(p=>key(p.row[field])));
    return dateTicks(axis,c.locale).map((tick,i)=>present.has(axis[i]!) ? tick : tick+"  –");
  };
  const values = rows.map(p => p.amount ?? 0);
  const max = Math.max(1, ...values);
  const min = Math.min(0, ...values);
  const order = (i: number) => c.delay(rows[i] === focus ? rows.length : Math.floor(i / xs.length));
  // On narrow story charts a brand can wrap to two lines above the top axis.
  const lineHeight = font * 1.2;
  return { grid: { ...grid, top: story ? 2 * lineHeight : font, right: font },
    xAxis: { ...category(names(e.x!, xs)), position: "top", axisLabel: { ...c.tick, interval: 0,
      width: (c.width * .72 / xs.length) - 3, overflow: "break", lineHeight } },
    yAxis: { ...category(names(e.y!, ys)), inverse: true, axisLabel: { ...c.tick, interval: 0, width: c.width * .2, overflow: "break" } },
    visualMap: { show: false, min, max, dimension: 2, inRange: { color: [ink["teal-soft"], c.color(0) === ink.teal ? ink["teal-text"] : c.color(0)] } },
    series: [{ ...motion, type: "heatmap", animationDelay: order, animationDelayUpdate: order,
      data: rows.map(p => {
        const x = p.row[e.x!], y = p.row[e.y!];
        return { ...item(p, label(y) + " · " + label(x)), value: [xs.indexOf(key(x)), ys.indexOf(key(y)), p.amount],
          itemStyle: { borderWidth: key(x) === "cliente" || key(y) === "cliente" ? 3 : 1,
            borderColor: key(x) === "cliente" || key(y) === "cliente" ? palette.ink : palette.background },
          label: { show: !story || p === focus, fontWeight: p === focus ? 700 : 400,
            color: ((p.amount ?? 0) - min) / (max - min) > .93 ? ink.inverse : ink.ink,
            fontSize: c.figure, formatter: () => p.text } };
      }) }],
  };
}

function scatter(c: Context) {
  const { rows, e, color, item, numeric, motion, font, story, focus, grid } = c;
  const sizes = rows.map(p => number(p.row[e.size!]) ?? 0);
  const max = Math.max(1, ...sizes);
  const order = (i: number) => c.delay(rows[i] === focus ? rows.length : i);
  const axis = (field?: string) => ({ ...numeric, axisLabel:c.axisFor(field), name: c.name(field), nameLocation: "middle",
    nameGap: 2.6 * font, nameTextStyle: c.tick, boundaryGap: ["12%", "12%"] });
  return { grid: { ...grid, left: font * 3, bottom: font * 3, right: font * 2, top: font * 3 },
    xAxis: axis(e.x), yAxis: axis(e.y),
    series: [{ ...motion, animationDelay: order, animationDelayUpdate: order, type: "scatter",
      markLine: c.markLine() ?? { silent: true, symbol: "none", label: { show: false }, lineStyle: { type: "dashed", color: ink.faint },
        data: [{ type: "average", valueDim: "x" }, { type: "average", valueDim: "y" }] },
      labelLayout: { hideOverlap: true }, data: rows.map((p, i) => {
        const x = p.row[e.x!], y = p.row[e.y!];
        const figures = [label(x), label(y), label(p.row[e.size!])].filter(Boolean).join(" · ");
        return { ...item(p, p.name, figures), value: [number(x), number(y)],
          symbolSize: font * (1 + 2 * Math.sqrt(Math.max(0, sizes[i]!) / max)),
          itemStyle: { color: p === focus ? color(0) : color(1), opacity: .85 },
          label: { show: p === focus || i < (story ? 4 : 9), position: "top", fontSize: font, lineHeight: font*1.45, color: c.palette.ink,
            formatter: () => story && p !== focus ? p.name : p.name + "\n" + figures } };
      }) }],
  };
}

function pie(c: Context) {
  const narrow = c.width < 520;
  const donut = ["dona", "donut", "doughnut"].includes(c.chart.variant ?? "");
  return { series: [{ ...c.motion, type: "pie", radius: donut ? ["36%", narrow ? "53%" : "68%"] : narrow ? "53%" : "68%", clockwise: true,
    animationType: "expansion", avoidLabelOverlap: true,
    labelLine: narrow ? {length: 6, length2: 6} : undefined,
    data: c.rows.map((p, i) => ({ ...c.item(p), value: p.amount, itemStyle: { color: c.tint(p, i) },
      label: { lineHeight: c.font * 1.45, fontSize: c.font, color: c.palette.ink, alignTo: "edge", edgeDistance: c.font, overflow: "break", distanceToLabelLine: 3,
        formatter: () => p.name + (c.story && c.focus !== p ? "" : "\n" + p.text) } })) }],
  };
}

function waffle(c: Context) {
  const total = c.rows.reduce((sum, p) => sum + p.amount!, 0);
  const ordered = [...c.rows.filter(p => p !== c.focus), c.focus];
  let acc = 0;
  const bounds = ordered.map(p => Math.round(100 * (acc += p.amount!) / total));
  const side = Math.min(c.width, c.height) * .85;
  const delay = (i: number) => c.delay(Math.floor(i / 10));
  return { grid: { left: (c.width - side) / 2, top: (c.height - side) / 2, width: side, height: side },
    xAxis: { type: "value", min: -.5, max: 9.5, show: false }, yAxis: { type: "value", min: -.5, max: 9.5, inverse: true, show: false },
    series: [{ ...c.motion, animationDelay: delay, animationDelayUpdate: delay, type: "scatter", symbol: "roundRect", symbolSize: side * .09,
      data: Array.from({ length: 100 }, (_, i) => {
        const p = ordered[bounds.findIndex(n => n > i)]!;
        return { ...c.item(p), value: [i % 10, Math.floor(i / 10)], itemStyle: { color: c.tint(p, c.rows.indexOf(p)) } };
      }) }],
    graphic: [{ type: "text", left: "center", top: 0, style: { text: c.focus.name + " " + c.focus.text,
      fontFamily: family, fontSize: c.figure, fill: c.palette.ink } }] };
}

function sankey(c: Context) {
  const { e, rows, item, motion } = c;
  const nodes = new Map<string, string>();
  const links = rows.map(p => {
    const a = p.row[e.x!], b = p.row[e.y!];
    nodes.set(key(a), label(a)); nodes.set(key(b), label(b));
    return { ...item(p, label(a) + " → " + label(b)), source: key(a), target: key(b), value: p.amount };
  });
  return { series: [{ ...motion, type: "sankey", left: "3%", right: "22%", draggable: false,
    data: [...nodes].map(([id, name], i) => ({ id, name, itemStyle: { color: c.color(i) } })),
    links, label: { color: c.palette.ink, fontSize: c.font }, lineStyle: { color: "source", curveness: .5 } }] };
}

function funnel(c: Context) {
  return { series: [{ ...c.motion, type: "funnel", sort: "none", gap: 3, width: "75%", left: "12%",
    data: c.rows.map((p, i) => ({ ...c.item(p), value: p.amount, itemStyle: { color: c.color(i) },
      label: { position: "inside", fontSize: c.font, formatter: () => p.name + "  " + p.text } })) }] };
}

function treemap(c: Context) {
  const groups = new Map<string, Point[]>();
  for (const p of c.rows) {
    const name = label(p.row[c.e.panel ?? c.e.series ?? ""]);
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name)!.push(p);
  }
  const data = [...groups].flatMap<Record<string, unknown>>(([name, points], i) => {
    const children = points.map(p => ({ ...c.item(p), value: p.amount, itemStyle: { color: c.color(name ? i : p.index) },
      label: { formatter: () => p.name + "\n" + p.text, fontSize: c.font } }));
    return name ? [{ name, children, upperLabel: { show: true } }] : children;
  });
  return { series: [{ ...c.motion, type: "treemap", roam: false, nodeClick: false, width: "100%", height: "100%",
    breadcrumb: { show: false }, data }] };
}

function regionMap(c: Context) {
  const ordered = [...c.rows].sort((a, b) => (b.amount ?? 0) - (a.amount ?? 0));
  return { visualMap: { show: false, min: 0, max: Math.max(1, ordered[0]?.amount ?? 0),
    inRange: { color: [ink["teal-soft"], c.color(0) === ink.teal ? ink["teal-text"] : c.color(0)] } },
    series: [{ ...c.motion, type: "map", map: mapName, aspectScale: 1, roam: false, itemStyle: { areaColor: ink.fill },
      data: ordered.map((p, i) => ({ ...c.item(p), value: p.amount, label: { show: i < 3, fontSize: c.font, lineHeight: c.font*1.45, color: c.palette.ink, backgroundColor:c.palette.background, padding:2,
        formatter: () => p.name + (!c.story || p === c.focus ? "\n" + p.text : "") } })) }] };
}

function slope(c: Context) {
  const { e, rows, item, motion } = c;
  return { grid: { ...c.grid, left: "25%", right: "25%" }, xAxis: c.category([c.name(e.x), c.name(e.y)]), yAxis: { ...c.numeric, show: false },
    series: rows.map((p, i) => ({ ...motion, type: "line", color: c.tint(p, i), animationDelay: c.delay(i),
      data: [e.x!, e.y!].map((field, j) => ({ ...item(p, p.name, label(p.row[field])), value: number(p.row[field]),
        label: { show: true, position: j ? "right" : "left", fontSize: c.font, color: c.palette.ink,
          formatter: () => [j ? "" : p.name, !c.story || p === c.focus ? label(p.row[field]) : ""].join(" ") } })) })) };
}

function timeline(c: Context) {
  const ordered = [...c.rows].sort((a,b) => key(a.row[c.e.time!]).localeCompare(key(b.row[c.e.time!])));
  const dates = dateTicks(ordered.map(p => key(p.row[c.e.time!])), c.locale);
  return { grid: c.grid, yAxis: { ...c.category(dates), inverse: true }, xAxis: { type: "value", show: false, min: 0, max: 10 },
    series: [{ ...c.motion, type: "line", symbol: "circle", symbolSize: c.font, color: c.color(0),
      data: ordered.map((p, i) => ({ ...c.item(p, p.name, dates[i]), value: [1, i],
        label: { show: true, position: "right", formatter: () => p.name, fontSize: c.font, color: c.palette.ink } })) }] };
}

// Live tables and KPIs use Studio controls. Their static equivalents keep
// labels and values as real SVG text for the neighboring scenes and exports.
function tabular(c: Context) {
  const kpi = c.chart.type === "kpi";
  const cols = c.chart.table.columns.map(col=>({...col,label:publicLabel(col.label)}));
  const height = c.height / (c.rows.length + (kpi ? 0 : 1));
  const width = kpi ? c.width : c.width / cols.length;
  const cell = (text: string, i: number, j: number, size: number) => ({ type: "text", left: j * width, top: i * height + (height - size) / 2,
    style: { text, fontFamily: family, fontSize: size, fill: c.palette.ink, width, overflow: "break" } });
  return { graphic: kpi ? c.rows.map((p, i) => cell([p.name || c.name(c.e.value), p.text].join("  "), i, 0, c.figure * 1.5)) :
    [...cols.map((col, j) => cell(col.label, 0, j, c.font)),
      ...c.rows.flatMap((p, i) => cols.map((col, j) => cell(label(p.row[col.name]), i + 1, j, c.font)))],
    series: [] };
}

const builders = { bar: bars, diverging: bars, lollipop, line: trends, area: trends, small_multiples: trends,
  scatter, bubble: scatter, pie, waffle, heatmap, sankey, funnel, treemap, table: tabular, map: regionMap, kpi: tabular, slope, timeline };

export function chartOptions(chart: ResolvedChart, layout: ChartLayout): EChartsCoreOption {
  const result = validateResolvedChart(chart, layout.surface);
  if (result !== "ok") throw new ChartError(result.error, result.suggestion);
  const c = context(chart, layout);
  return {
    ...c.motion, animation: !layout.reducedMotion, color: c.palette.series,
    textStyle: { fontFamily: family, fontSize: c.font, color: c.palette.ink },
    tooltip: { trigger: "item", formatter: (hit: Hit) => {
      const clean = (s: string) => s ? publicLabel(s).replace(/[\t\r\n]+/g, " ") : "";
      return clean(hit.data?.caption ?? hit.name) + "\t" + clean(hit.data?.figure ?? "") + "\n" + clean(chart.table.base);
    } },
    ...builders[chart.type](c),
  };
}

// A mounted scene can become active more than once. Start bars on the
// baseline, points at zero radius and cells transparent. Lines and sectors
// need a fresh series for ECharts to run its native reveal clip.
export function entrance(option: EChartsCoreOption) {
  type Datum = { value?: unknown; itemStyle?: object; label?: object };
  const list = option.series as { type: string; data?: Datum[] }[];
  return { ...option, graphic: [], series: list.flatMap(series => {
    if (!["bar", "scatter", "heatmap"].includes(series.type)) return [];
    return [{ ...series, data: series.data?.map(point => ({
      ...point, ...(series.type === "bar" ? { value: 0 } : series.type === "scatter" ? { symbolSize: 0 } :
        { itemStyle: { ...point.itemStyle, opacity: 0 } }), label: { show: false },
    })) }];
  }) };
}

import assert from "node:assert/strict";
import test from "node:test";
import { charts, type ChartType, type ChartSpec } from "../study-spec/chart";
import { syntheticRefs } from "../study-spec/fixtures";
import { points, dateTicks, publicLabel } from "./chart-data";
import { chartGates, validateResolvedChart } from "./gates-chart";
import { chartOptions, ChartError, entrance } from "./options";
import { example } from "./samples";

const layout = { width: 390, height: 460, surface: "story" as const };
for (const type of Object.keys(charts) as ChartType[]) {
  for (const surface of ["story", "page"] as const) test(type + " · " + surface, () => {
    const chart = example(type);
    if (surface === "story" && !charts[type].story) {
      assert.throws(() => chartOptions(chart, layout), (e: unknown) => e instanceof ChartError && e.suggestion === "bar");
      return;
    }
    const option = chartOptions(chart, { ...layout, surface });
    assert.ok(Array.isArray(option.series) && (option.series.length || option.graphic));
    assert.equal(option.animationEasing, "cubicOut");
    assert.equal(typeof option.animationDelay === "function" && option.animationDelay(2), 120);
    assert.equal(chartOptions(chart, { ...layout, surface, reducedMotion: true }).animation, false);
    assert.ok(entrance(option));
  });
}
test("ordering, original evidence indices, grouped tail and year boundaries", () => {
  const chart = example("bar");
  const rows = points({ ...chart, options: { sort: "asc", limit: 3 } }, "es-MX", "Otros");
  assert.deepEqual(rows.map(r => r.index), [6,5,4]);
  assert.ok(rows.every(p=>p.amount!==null && p.name!=="Otros"));
  assert.deepEqual(dateTicks(["2025-12","2026-01","2026-02"], "en-US"), ["Dec 25","Jan 26","Feb"]);
});
test("the editing gate checks the original market and offers alternatives", () => {
  const data = syntheticRefs.q_000000000005;
  const spec: ChartSpec = { type: "map", encoding: { label: "red", value: "mentions" }, title: { text: "Map", kind: "datos" }, data: { ref: data.ref } };
  const findings = chartGates(spec, { ...data, base: { ...data.base, markets: ["US"] } }, { surface: "page", lamina: "s03" });
  assert.equal(findings[0]?.id, "tipo_cuenta");
  assert.match(findings[0]!.arreglo, /bar/);
  const bar = example("bar");
  assert.deepEqual(validateResolvedChart({ ...bar, table: { ...bar.table, rows: [...bar.table.rows, ...bar.table.rows] } }, "story"),
    { error: "limites_tipo", suggestion: "table" });
  assert.notEqual(validateResolvedChart({ ...example("pie"), type: "funnel" }, "page"), "ok");
});

test("only the resolver can assign a measure to Other, which never owns a drill token",()=>{
  const chart=structuredClone(example("bar"));
  chart.options={limit:3,sort:"asc",highlight:{key:"m01"}};
  const data=points(chart,"es-MX");
  assert.deepEqual(data.map(p=>p.index),[6,5,0]);
  assert.ok(data[2]!.focus);
  chart.table.rows=[...chart.table.rows.slice(0,2),{motivo:{k:"otros",l:"Otros"},mentions:{value:1000,text:"1,000"}}];
  chart.table.flags=["agrupado_otros"];
  const last=points(chart,"es-MX").at(-1)!;
  assert.equal(last.text,"1,000");
  assert.equal(last.index,-1);
  chart.table.rows[2]!.mentions=null;
  assert.equal(points(chart,"es-MX").length,2);
  assert.equal(chartOptions(example("pie"),layout).graphic,undefined);
});

test("apply limits to the visible rows and preserve a client below the cutoff",()=>{
  const chart=structuredClone(example("bar"));
  chart.table.rows=[...chart.table.rows,...chart.table.rows,...chart.table.rows];
  chart.table.rows[20]={...chart.table.rows[20],motivo:{k:"cliente",l:"Cliente"}};
  chart.options={limit:7};
  assert.equal(validateResolvedChart(chart,"story"),"ok");
  assert.equal(validateResolvedChart(chart,"page"),"ok");
  assert.ok(points(chart,"es-MX").some(p=>p.index===20));
  assert.equal(points(chart,"es-MX").length,7);
});

test("small mention cells do not expose values, categories or evidence identifiers",()=>{
  for (const type of ["bar","line"] as const) {
    const chart=structuredClone(example(type));
    chart.table.rows[0]!.mentions={value:4,text:"4"};
    const result=points(chart,"es-MX");
    assert.ok(!result.some(p=>p.index===0 || p.amount===4));
    assert.equal(validateResolvedChart(chart,"story"),"ok");
    if(type==="line") {
      assert.equal(result[0]!.amount,null);
      assert.equal(result[0]!.text,"");
      assert.equal(result[0]!.index,-1);
    } else {
      assert.ok(!JSON.stringify(result).includes("Facilidad"));
      assert.ok(!result.some(p=>p.name==="Otros"));
    }
  }
});

test("reject non-calendar dates and report duplicate observations per series",()=>{
  const chart=structuredClone(example("line"));
  for (const k of ["2026-Q1","2026-02-30","2026-13"]) {
    chart.table.rows[0]!.mes={k,l:"Test"};
    assert.deepEqual(validateResolvedChart(chart,"page"),{error:"time_required",suggestion:"bar"});
  }
  const data=structuredClone(syntheticRefs.q_000000000003);
  data.rows.push(data.rows[0]!);
  const spec:ChartSpec={type:"line",title:{text:"Trend",kind:"datos"},encoding:chart.encoding,data:{ref:data.ref}};
  const findings=chartGates(spec,data,{surface:"page",lamina:"s06",bloque:"b1"});
  assert.ok(findings.some(f=>f.id==="tipo_cuenta" && f.detalle.includes("misma serie")));
});

test("reference lines use the visible axis and the date category without an inferred label",()=>{
  const bar=example("bar"), trend=example("line");
  const mark=(option:ReturnType<typeof chartOptions>)=>
    (option.series as {markLine:{label:{show:boolean};data:unknown[]}}[])[0]!.markLine;
  const horizontal=mark(chartOptions({...bar,options:{reference_line:{y:180}}},layout));
  assert.deepEqual(horizontal.data,[{xAxis:180}]);
  assert.equal(horizontal.label.show,false);
  const date=mark(chartOptions({...trend,options:{reference_line:{x:202602}}},layout));
  assert.deepEqual(date.data,[{xAxis:1}]);
  assert.equal(date.label.show,false);
});

test("ratio measures use percentage ticks and handles are removed from labels",()=>{
  const chart=structuredClone(example("bar"));
  chart.table.columns[1]!.type="ratio";
  chart.table.rows[0]!.motivo={k:"m01",l:"Facilidad @persona"};
  const option=chartOptions(chart,{...layout,width:1700,surface:"page"});
  const axis=option.yAxis as {axisLabel:{formatter:(value:number)=>string}};
  assert.equal(axis.axisLabel.formatter(.25),"25%");
  assert.doesNotMatch(JSON.stringify(option),/@persona/);
});

test("email labels are rejected in full while standalone handles stay redactable", () => {
  assert.equal(publicLabel("Contact juan.perez@example.test today"),"–");
  assert.equal(publicLabel("Facilidad @persona"),"Facilidad");
  for (const field of ["title","base","column","category","value"]) {
    const chart=structuredClone(example("bar"));
    const email="juan.perez@example.test";
    if (field==="title") chart.title=email;
    if (field==="base") chart.table.base=email;
    if (field==="column") chart.table.columns[0]!.label=email;
    if (field==="category") chart.table.rows[0]!.motivo={k:"m01",l:email};
    if (field==="value") chart.table.rows[0]!.mentions={value:50,text:email};
    assert.deepEqual(validateResolvedChart(chart,"page"),{error:"private_label",suggestion:"table"},field);
    assert.throws(()=>chartOptions(chart,layout),/private_label/);
  }
});

test("long topic labels fit horizontal bars and the tooltip retains the full phrase", async ()=>{
  const chart=structuredClone(example("bar"));
  const names=chart.table.rows.map((row,i)=>{
    const l=(["Entrega", "Servicio", "Calidad", "Tiempo", "Pago", "Acceso", "Atención"][i]+
      " en los restaurantes y cómo influye en la decisión de volver a pedir durante la semana en la ciudad").slice(0,80+i*3).trim();
    assert.ok(l.length>=80 && l.length<=100);
    row.motivo={k:"m"+i,l};
    return l;
  });
  const {chartPoster}=await import("./poster");
  for (const width of [520,1200]) {
    const size={width,height:400,surface:"page" as const};
    const option=chartOptions(chart,size);
    assert.equal((option.yAxis as {type:string}).type,"category");
    const svg=chartPoster(chart,size);
    assert.equal(svg.match(/…/gu)?.length,names.length);
    const series=option.series as {data:{caption:string}[]}[];
    const tip=option.tooltip as {formatter:(hit:unknown)=>string};
    for (const [i,data] of series[0]!.data.entries())
      assert.equal(tip.formatter({data}).split("\t")[0],names[i]);
  }
});

test("zero tension does not erase publishable directions",()=>{
  const chart=structuredClone(example("diverging"));
  chart.table.columns.push({name:"tension",role:"measure",type:"integer",unit:"mentions",label:"Tensión"});
  for(const r of chart.table.rows)r.tension={value:0,text:"0"};
  assert.equal(points(chart,"es-MX").length,chart.table.rows.length);
  assert.equal(validateResolvedChart(chart,"page"),"ok");
});
test("layer colours are consistent across motives with the same label",()=>{
  const chart=structuredClone(example("bar"));
  chart.table.columns.push({name:"capa",role:"dimension",type:"string",label:"Capa"});
  chart.encoding.color="capa";
  chart.table.rows.forEach((r,i)=>{r.capa=i%2?{k:"b",l:"Social"}:{k:"a",l:"Personal"}});
  const option=chartOptions(chart,{...layout,surface:"page",width:1200}) as {series:{data:{itemStyle:{color:string}}[]}[]};
  const colors=option.series[0]!.data.map(p=>p.itemStyle.color);
  assert.equal(colors[0],colors[2]);
  assert.notEqual(colors[0],colors[1]);
});

test("story heatmaps reserve space for a wrapped brand above the first row", () => {
  const option = chartOptions(example("heatmap"), layout) as {
    grid: { top: number }; xAxis: { axisLabel: { lineHeight: number } }
  };
  assert.ok(option.grid.top >= option.xAxis.axisLabel.lineHeight * 2);
});

// Bundled only in the offline browser test. Requests end here.
import { useState } from "react";
import { SearchParamsContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import { createRoot } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";

import en from "../apps/studio/messages/en-US.json";
import es from "../apps/studio/messages/es-MX.json";
const locale = document.documentElement.lang || "es-MX";
const team = location.search.includes("team");

import { SignalV2BrandMonitoring } from "../apps/studio/src/components/signal-v2/SignalV2BrandMonitoring";
const unavailable = { state: "not_available", reason: "workspace_has_no_sources" } as const;
const attention = {
  root_posts: 0,
  total_interactions: 0,
  median_interactions: 0,
  p90_interactions: 0,
  active_root_posts: 0,
  active_ratio: null,
  total_views: 0,
  viewed_root_posts: 0,
};
const base = {
  contract_version: "signal-brand-monitoring-v1",
  workspace: { id: "workspace", slug: "synthetic", timezone: "UTC" },
  corpus: { id: "workspace", name: null },
  coverage: { date_from: "2025-06-01", date_through: "2026-12-12", mentions: 0 },
  filter: {
    contract_version: "signal-backend-v1",
    date_range: { start: "2026-11-13", end: "2026-12-12" },
    timezone: "UTC",
    granularity: "day",
    dimensions: {},
  },
  comparison: { mode: "none", date_range: null },
  comparison_filter: null,
  freshness: {
    state: "not_available",
    data: { reason: "workspace_has_no_sources" },
    interpretation: { reason: "workspace_has_no_sources" },
  },
  volume: {
    ...unavailable,
    points: [],
    previous_points: [],
    current_value: null,
    previous_value: null,
    delta: null,
    delta_ratio: null,
  },
  conversation_structure: {
    ...unavailable,
    points: [],
    summary: { mentions: 0, conversations: 0, root_posts: 0, comments: 0, classified_sentiment: 0 },
    attention,
    previous_points: [],
    previous_summary: null,
  },
  sentiment: { ...unavailable, buckets: [], previous_buckets: [] },
  emotions: { ...unavailable, buckets: [] },
  platforms: { ...unavailable, buckets: [] },
  topics: { ...unavailable, buckets: [] },
  narratives: { ...unavailable, buckets: [] },
  attention: {
    ...attention,
    ...unavailable,
    previous: null,
    previous_total_interactions: null,
    interactions_delta_ratio: null,
  },
  conversation_drivers: { ...unavailable, items: [] },
  monthly_insights: {
    contract_version: "signal-monthly-insights-v1",
    candidate_hash: null,
    cadence: "rolling_30_days",
    independent_of_page_filter: true,
    window: null,
    comparison_window: null,
    state: "not_available",
    reason: "workspace_has_no_sources",
    calculated_through: null,
    context: { state: "not_available", objectives: 0, briefs: 0, audiences: 0, approved_assertions: 0 },
    interpretation_state: "not_available",
    items: [],
  },
  interpretations: [],
  highlights: { positive: [], negative: [] },
  partial_states: [unavailable],
};

import React from "react";
import { SignalAppShellProvider } from "../apps/studio/src/components/signal-v2/SignalAppShellContext";
import { buildAppNavigation } from "../apps/studio/src/lib/navigation/app-navigation";
import { PathnameContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";
const workspaceId = "workspace",
  entry = location.pathname.endsWith("/topics") ? "topics" : location.pathname.endsWith("/mentions") ? "mentions"
    : location.pathname.endsWith("/studies") ? "study" : "monitoring",
  studies = entry === "study";
const text = [
  [
    "Disponibilidad de productos en tiendas y entregas locales",
    "Horarios de entrega",
    "Rastreo del pedido",
    "Cambios de domicilio",
    "Paquete incompleto",
    "Puntos de recogida",
  ],
  [
    "Experiencia de compra",
    "Comparación de productos",
    "Búsqueda en el catálogo",
    "Disponibilidad en tienda",
    "Carrito de compras",
    "Opciones de personalización",
  ],
  [
    "Atención y soporte",
    "Tiempo de respuesta",
    "Resolución de dudas",
    "Atención telefónica",
    "Seguimiento de solicitudes",
  ],
  [
    "Precios y promociones",
    "Descuentos de temporada",
    "Precios de envío",
    "Códigos de promoción",
    "Ofertas especiales",
  ],
  ["Formas de pago", "Pago en línea", "Tarjetas virtuales", "Pagos diferidos"],
  ["Cambios y devoluciones", "Reembolsos", "Devoluciones sin costo", "Plazos de cambio"],
  ["Fuera de la categoría", "Eventos locales"],
  ["Dejados fuera", "Ventas entre particulares"],
];
const nets = ["x", "facebook", "instagram", "TikTok", "YouTube", "Web"];
const names = (es) => ({ es, en: es }),
  ref = (n, k) => k + String(n).padStart(32, "0");
function vol(n, i = 0, d = 0) {
  const weights = [0.31, 0.22, 0.19, 0.15, 0.08, 0.05].map(
    (v, k) => v * (1 + 0.55 * Math.sin(i * 11 + k * 2 + d)),
  );
  const daily = Array.from({ length: 30 }, (_, k) => ({
    day: new Date(Date.UTC(2026, 10, 2 + k - d * 30)).toISOString().slice(0, 10),
    mentions: Math.round(
      (n *
        (1 +
          0.22 * Math.cos(k * 0.68 + i) +
          0.13 * Math.cos(k * 1.55) +
          0.6 * (k === 21 || k === 22) +
          (0.21 * k) / 30)) /
        34,
    ),
    interactions: Math.round((n * (1 + 0.35 * Math.sin(k + i) + 0.6 * (k === 18 || k === 19))) / 6),
  }));
  return {
    daily,
    mentions: n,
    interactions: Math.round(n * (1 + Math.abs(Math.sin(i * 0.74)) * 7)),
    share: n / (d ? 28100 : 31005),
    networks: nets
      .map((name, j) => {
        const f = weights[j] / weights.reduce((a, b) => a + b);
        return {
          name,
          value: Math.floor(n * f),
          daily: daily.map((p) => ({ ...p, mentions: Math.round(p.mentions * f) })),
        };
      })
      .sort((a, b) => b.value - a.value),
  };
}
import { buildNativeSignalMonitoringV1 } from "../apps/studio/src/lib/data-os/signal-workspace-monitoring-native";
import { listeningMetricsForReaderV1 } from "../apps/studio/src/lib/data-os/signal-listening-metrics-reader";
import { overviewForReaderV1 } from "../apps/studio/src/lib/data-os/signal-consumer-signal-reader";
const native = overviewForReaderV1({
  contract_version: "signal-workspace-topics-serving-v1",
  source: "workspace_computed",
  workspace_id: workspaceId,
  is_current: true,
  is_processing: false,
  filters: { date_from: "2026-11-13", date_to: "2026-12-12" },
  available_dates: { date_from: "2025-06-01", date_to: "2026-12-12" },
  denominator: 34802,
  scope_digest: "synthetic",
  monitoring: {
    contract_version: "signal-workspace-monitoring-v1",
    denominator: 34802,
    scope_digest: "synthetic",
    summary: { mentions: 34802, conversations: 12000, root_posts: 14000, comments: 20801, classified_sentiment: 34725 },
    sentiment: { positive: 2722, neutral: 30403, negative: 1600, unclassified: 77 },
    source_coverage: {
      sentiment_known: 34725, thread_id_known: 34773, content_type_known: 34801,
      emotion_classified: 0, engagement_known_root_posts: 14000, views_known_root_posts: 9800,
    },
    series: Array.from({length:30}, (_, i) => {
      const mentions=1160+Math.round(320*Math.sin(i*Math.PI/5))+(i===29?2:0);
      const root_posts=466+(i<20?1:0);
      const positive=90+(i<22?1:0),negative=53+(i<10?1:0),classified=mentions-2-(i<17?1:0);
      return { mentions, period_start:new Date(Date.UTC(2026,10,13+i)).toISOString().slice(0,10),
        conversations:400, root_posts, comments:mentions-root_posts-(i===0?1:0),
        sentiment:{positive,negative,neutral:classified-positive-negative,classified} };
    }),
    attention:{root_posts:14000,total_interactions:75201,total_views:324008,viewed_root_posts:9800,
      median_interactions:4,p90_interactions:12,active_root_posts:7000,active_ratio:0.5},
    platforms:[{key:"instagram",count:15500},{key:"youtube",count:12030},{key:"x",count:7272}],
    emotions: [], drivers: [], limitations: [],
    highlights: { positive: [{ id:"good",author:"@sample",text:"My parcel arrived a day early. The smaller packaging fits in the mailbox.",
      occurred_at:"2026-11-27T20:00:00Z",platform:"instagram",sentiment:1,engagement:710,url:null }],
      negative: [{ id:"bad",author:null,text:"Still waiting on the delivery window.",
      occurred_at:"2026-11-29T20:00:00Z",platform:"youtube",sentiment:-1,engagement:77,url:null }] },
  },
  terms: [{term_key:"delivery",selected:true,kind:"topic",label:"Delivery",mention_count:1200,definition:"Delivery",
    localization:{original_language:"pt",original:{name:"Entrega local",definition:"Entrega local"},
      en:{name:"Local delivery",definition:"Delivery"},es:{name:"Reparto local",definition:"Reparto"}}}],
  limitations: [],
  coverage:{noise:null},
  ...(location.search.includes("nomap") ? {} : {population_segments: {},available_languages:["es","fr"]}),
  series: [
    { date: "2026-12-01", mention_count: 100 },
    { date: "2026-12-02", mention_count: 34702 },
  ],
}, team);
const record = { subject_id: "00000000-0000-4000-8000-000000000003", occurred_at:"2026-12-04T11:00:00Z", text_snippet: "Consulta sintética sobre el tiempo de entrega.",
  title: null, url: "https://example.invalid/original", platform: "Web", language: null, country: null, content_type: "unknown", conversation_role: "root_post" as const,
  sentiment: null, sentiment_score: null, engagement: {}, interaction_count: 0, thread_key: "thread", tags: [], entities: [], features: [], attribution: [], tb_classification: null };
const list = {
  contract_version: "signal-backend-v1", metric_key: "mention.volume", filters_hash: "sha256:scope", total_count: 7, records: [record],
  page: { limit: 50, offset: 0, next_cursor: null, next_offset: null },
  filter: { contract_version: "signal-backend-v1", date_range: { start: "2026-12-01", end: "2026-12-09" }, timezone: "UTC", granularity: "day", dimensions: {} },
  comparison: { mode: "none", date_range: null },
  native: { workspace_id: "workspace", generation_id: "generation", scope_digest: "sha256:scope", is_current: true, is_processing: false,
    available_dates: { date_from: "2026-12-01", date_to: "2026-12-09" }, filters: { date_from: null, date_to: null, search_query: null, platforms: [] },
    sort_direction: "desc", metric_denominator: 10, evidence_visible_total: 7, withheld_evidence_count: 2, integrity_withheld_count: 1 }
};

list.native.can_export=team;
list.native.mention_attributes={current:true,category_focus_asked:true};
list.native.served_from_map=true;list.native.available_topics=[{key:"t"+"1".repeat(32),name:{en:"Delivery",es:"Entregas"}}];list.native.available_platforms=["Web","instagram","youtube"];list.native.available_languages=["es","en"];
list.records=Array.from({length:50},(_,i)=>({...record,subject_id:record.subject_id.slice(0,-3)+String(i).padStart(3,"0"),language:"es",country:"MX",text_snippet:(i===0?"¿Cuándo se recibe la confirmación del cambio de domicilio después de hacer un pedido que ya salió del almacén? ":"Pregunta de ejemplo sobre los horarios de envío ")+(i+1),platform:list.native.available_platforms[i%3]}))
list.records[0]={...list.records[0],author:"@example",interaction_count:15,
 text_snippet:list.records[0].text_snippet.repeat(4)+" https://example.invalid/"+"example".repeat(22)};
list.native.collected_version="sha256:"+"f".repeat(64);list.native.collected_total=131;list.total_count=52;list.page.next_offset=50;list.page.next_cursor="more";list.native.metric_denominator=52;delete list.native.evidence_visible_total;delete list.native.withheld_evidence_count;delete list.native.integrity_withheld_count;

if (studies && team) native.consumer_indicators = {
  processed:12500, eligible:17000, trigger:7000, barrier:3100, none:2000, intermediate:400
};
window.calls = [];
window.sent = [];
window.view = "ok";
const late=location.search.includes("late");
const downloadRequest=window.fetch.bind(window);
window.fetch = async (url, opts) => {
  if(location.search.includes("brandActivity")){
    if(url.includes("/mentions?"))return new Response(null,{status:503});
    if(url.includes("/listening/map?"))return Response.json({groups:[]});
    if(url.endsWith("/studies"))return Response.json({studies:[{id:"one",name:"Compra",status:"completed",completed_at:"2026-12-02T19:00:00Z"}]});
    throw new Error("Unexpected activity request");
  }
  if(url.includes("/conversation-exports"))return downloadRequest(url,opts);
  if (location.pathname.endsWith("/sources/searches") && team) {
    window.calls.push(url);
    if(opts?.method && opts.method!=="GET")throw new Error("Unexpected write");
    if(url.endsWith("/acquisition-plan"))return Response.json({
      state:"current",current_plan:{version:1},draft_plan:null,reference_candidates:[],
      readiness:{ready_for_import:true,ready_to_promote:false,query_playbook_complete:true,blockers:[],warnings:[]},
      slots:[{slot_key:"local",scope:"primary_brand",desired_state:"active",label:"Entrega local",plan_status:"current",plan_version:1,
        query_versions:[{version:1,status:"active",source_key:"test",cadence:"manual",review:{status:"approved"}}]}]
    });
    if(url.endsWith("/slots/local/query-versions/1"))return Response.json({slot_key:"local",query_version:1,query_text:"entrega AND horario"});
    return Response.json({sources:[]});
  }
  if (late && /\/(mentions|monitoring|map)\?/.test(url)) {
    window.inFlight=opts?.signal;
    // Simulate a proxy which has already sent its response, even if the reader cancels.
    await new Promise(resolve=>{window.releaseRead=resolve;});
  }
  if (location.search.includes('pending')) return new Promise(() => {});
  if (studies && url.includes("/studies/sample-")) {
    window.calls.push(url);
    const name = location.search.includes("english")?"Delivery window":"Horario de entrega";
    const wording={name,definition:location.search.includes("english")?"Being able to choose the delivery time makes the service easier to use.":"Poder elegir la hora de entrega facilita el uso del servicio."};
    return Response.json({studies:[{id:url.split("/").at(-1),status:"completed",name,output:{
      motives:["no_permission","movable","partial","structural_align_or_exit"].map((permission,i)=>({
        motive_key:"example"+i,wording:{es:wording,en:wording},permission,layer:"unclear",lean:"trigger",verbatims:[]
      }))
    }}]});
  }
  if (studies && url.includes("/engagements")) return Response.json({data:[]});
  if (studies && url.includes("/studies")) return Response.json({
    contract_version:"signal-studies-v1",workspace_id:workspaceId,can_edit:team,can_run:team,promotions:[],...(team?{guidedEnabled:true,book_available:true}:{}),
    studies: Array.from({length: 10}, (_,i)=>({
    id:"sample-"+i, name:"Decisiones de compra y opciones de entrega "+(i+1), status:"completed", step:"completed", created_at:"2026-12-02T19:00:00Z", completed_at:"2026-12-02T19:00:00Z",
  })) });
  if (entry === "mentions" && url.includes("/mentions?")) {
    window.calls.push(url);
    const params = new URL(url, location.href).searchParams;
    const filters = {
      date_from:params.get("start"), date_to:params.get("end"), search_query:params.get("q"),
      platforms:params.getAll("platform"), author:params.get("author"), language:params.get("language"),
      sentiment:params.get("sentiment"), topic:params.get("topic"),
      country_choice:params.get("country") ?? "", focus_choice:params.get("focus") ?? "default",
    };
    if(location.search.includes("incoming") && params.get("limit")==="1") {
      window.polls=(window.polls??0)+1;
      if (window.polls===1) return Response.json({}, {status:503});
      return Response.json({...list,total_count:55});
    }
    const more=params.get("cursor")==="more";
    return Response.json({...list,...(more?{records:list.records.slice(-2).map((row,i)=>({...row,subject_id:"extra-"+i,text_snippet:"Example "+(51+i)})),page:{offset:50,limit:50,next_cursor:null,next_offset:null}}:{}),filters_hash:url, native:{...list.native,
      ...(params.get("known_collected")===list.native.collected_version?{collected_total:undefined}:{}), filters, sort_direction:params.get("direction")}});
  }
  if (entry === "monitoring" || entry === "mentions" || studies) {
    window.calls.push(url);
    if (url.endsWith("/listening")) {
      const options=["home_delivery","pickup","other"].map(key=>({key,definition:key}));
      const questions=["Which delivery option would work best for your household?","What was the last option you used?"].map((text,i)=>({text,active:true,key:"delivery_"+i,options}));
      return Response.json({configuration:{questions}});
    }
    if (url.includes("/listening/metrics?")) {
      const question_key=new URL(url,location.origin).searchParams.get("question");
      const counts=(ns:number[])=>ns.map((roots,i)=>({roots,option:["home_delivery","pickup","other"][i]}));
      const distribution=counts(question_key==="delivery_0"?[145,50,5]:[45,140,15]);
      return Response.json(listeningMetricsForReaderV1({question_key:question_key!,revision:1,answered:200,distribution,
        by_topic:["delivery","tracking","payment"].flatMap((topic_key,i)=>counts([40+i*2,10+i*4,1]).map(row=>({...row,topic_key}))),
        trend:Array.from({length:6},(_,i)=>counts([18+i*2,12-i,1]).map(row=>({...row,period:new Date(Date.UTC(2026,6+i,1)).toISOString().slice(0,10)}))).flat()},team));
    }
    if (url.endsWith("/mentions/attributes"))
      return Response.json({
        options: {
          countries: ["MX", "CO"],
          brand_countries: ["MX"],
          current: true,
          category_focus_asked: true,
        },
      });
    if (url.includes("/topics-narratives/monitoring?")) {
      const query = new URL(url, location.href).searchParams;
      await new Promise((resolve) => setTimeout(resolve, 650));
      return Response.json({
        ...native,
        filters: {
          date_from: query.get("date_from"),
          date_to: query.get("date_to"),
          countries: [query.get("country")].filter(Boolean),
        },
      });
    }
    return Response.json({}, { status: 404 });
  }
  if (!url.includes("/listening/map")) return Response.json({}, { status: 404 });
  if (url.includes("/edits")) {
    window.sent.push(JSON.parse(opts.body));
    return Response.json({ ok: true });
  }
  window.calls.push(url);
  const q = new URL(url, location.href).searchParams;
  await new Promise((r) => setTimeout(r, window.view === "slow" ? 3000 : 130));
  if (window.view === "error") return Response.json({}, { status: 500 });
  const pair = (n, i) => ({
    current: vol(n, i),
    previous:
      q.get("comparar") === "none" ? null : vol(Math.round(n * (0.91 - 0.23 * Math.cos(i * 2))), i + 1, 1),
  });
  const groups = text.map(([name, ...items], i) => {
    const volume = [8017, 7312, 5915, 4920, 3465, 2320, 750, 217][i];
    return {
      ...pair(volume, i + 1),
      key: i > 5 ? (i === 6 ? "loop" : "person") : ref(i, "g"),
      name: i < 6 ? names(name) : null,
      topics: items.map((n, j) => ({
        ...pair(Math.round(volume * [0.42, 0.25, 0.17, 0.1, 0.06][j]), i * 6 + j + 1),
        key: ref(i * 10 + j, "t"),
        name: names(n),
        description: names(
          "Se habla de la disponibilidad de horarios, la posibilidad de elegir una franja y la puntualidad al recibir el pedido.",
        ),
      })),
    };
  });
  const detail = q.get("detail"),
    offset = Number(q.get("offset") || 0);
  const mentions = [
    ...Array.from({length:7},(_,i)=>"Example "+(i+offset+1)),
    "Elegí recibir mi pedido por la tarde y llegó justo en la franja que seleccioné.",
    "Me gustaría poder cambiar el horario de entrega el mismo día.",
    "Seguimiento &quot;en camino&quot; https://example.invalid/muy/largo?dato=ejemplo",
  ].map((text, i) => ({
    text,
    ...(window.view !== "reader" ? { editKey: ref(i + offset, "m") } : {}),
    platform: nets[i%3],
    author: ["Alba R.", "Luz M.", "Nico P."][i%3],
    published: "2026-12-12",
    interactions: [0, 112, 0][i%3],
    views: i===0?30:0,
    url: "https://example.invalid/source",
  }));
  // A corrected item belongs to the old response only. The overview alone
  // cannot update a detail opened with a different sort.
  for (const edit of window.sent) {
    if (edit.operation !== "remove_label" || edit.topic_key !== detail) continue;
    const index = mentions.findIndex(item => item.editKey === edit.root_id);
    if (index >= 0) mentions.splice(index, 1);
  }
  if (q.get("sort") === "engagement") mentions.sort((a, b) => b.interactions - a.interactions);
  return Response.json({
    ...pair(window.view === "empty" ? 0 : 31005, 5),
    can_export:team, editable: window.view !== "reader",
    options: { countries: ["MX", "CO", "US", "ES"], networks: nets, languages: ["es", "en"] },
    first: "2025-06-01",
    last: "2026-12-01",
    preview: q.has("preview")
      ? {
          topic:
            groups.flatMap((g) => g.topics).find((t) => t.key === q.get("preview")) ??
            (groups.find((g) => g.key === q.get("preview")) ?? groups[0]).topics[0],
          mentions,
          more: true,
        }
      : undefined,
    groups: detail
      ? groups
          .map((g) => ({ ...g, topics: g.topics.filter((t) => t.key === detail) }))
          .filter((g) => g.topics.length)
      : groups,
    mentions: offset ? mentions.slice(-2) : mentions,
    more: !offset,
  });
};
import WorkspaceLoading from "../apps/studio/src/app/(app-workspace)/brands/[slug]/loading";
import { AppShell } from "../apps/studio/src/components/workspace/AppShell";
import { UiPage } from "../apps/studio/src/components/ui/primitives/surfaces";
const nav = buildAppNavigation({ role: team ? "noisia_admin" : "client_admin", brand: { name: "Tienda de prueba", slug: "demo" } });
if (nav && entry==="monitoring") {
  nav.questionsEnabled=true;
  window.addEventListener("noisia:ask",event=>{
    event.preventDefault();
    window.asked=event.detail;
  });
}
if (nav && !team) nav.canSwitchBrand = location.search.includes("multi");
import { UiList } from "../apps/studio/src/components/ui/UiList";
import { NewEngagementForm } from "../apps/studio/src/components/engagements/NewEngagementForm";
import { AcquisitionPlanManager } from "../apps/studio/src/components/admin/AcquisitionPlanManager";
const showSpaces = location.pathname.endsWith("/sources/searches") && location.search.includes("spaces");
if (showSpaces) {
    const current_slots=Array.from({length:15},(_,i)=>({slot_key:"slot"+i,scope:i===1?"reference":i?"competitor":"primary_brand",
      label:i===1?"Referencia Norte":"Espacio "+i,desired_state:"active",plan_status:"current",plan_version:1,blockers:[],warnings:[],
      query_versions:i>1?[]:[{version:1,source_key:"csv",status:"current",review:{status:"approved"},default_period:{start:"2026-12-01",end:"2026-12-15"}}]}));
    let decision="pending";
    window.fetch=async (url,init)=>{
      if(!team)throw Error("unexpected client access");
      if(url.includes("slot1/query-versions/2")){
        if(init?.method==="POST"){
          const review=JSON.parse(String(init.body));
          if(review.evidence || review.decision!=="approved")throw Error("unexpected review");
          decision=review.decision;
        }
        return Response.json({slot_key:"slot1",query_version:2,query_text:"Prueba OR ejemplo",origin:"operator",
          authored:true,lineage:{},validation_summary:{},structured_terms:{aliases:[],include:[],exclude:[]},review:{status:decision}});
      }
      if(url.includes("query-generation"))return Response.json({},{status:503});
      if(url.includes("query-versions"))return Response.json({slot_key:"slot0",query_version:1,query_text:"Ejemplo OR consulta"});
      if(url.includes("/connectors"))return Response.json({slots:[{slot_key:"slot0",version:1,query:"Ejemplo OR consulta",status:"accepted",records:12,duplicates:0,spent:"0",delivered:"1"}]});
      if(url.includes("/imports"))return Response.json({summary:{slots:[],totals:{}},imports:[{id:"f",source_file_name:"Ejemplo.csv",final_counts:{record_count:12}}]});
      if(url.endsWith("/sources"))return Response.json({sources:[{source_key:"csv",source_contract_version:"signal-data-source-connector-v1",status:"active",name:"CSV"}]});
      if(url.endsWith("/acquisition-plan/brief"))return Response.json({status:"missing",
        knowledge_context:{available:false},timezone:"UTC",options:{countries:[{code:"MX"}],languages:[],construction_modes:[]},
        values:{countries:["MX"],languages:[],market_country:"MX",objective:"",purpose:""}});
      return Response.json({slots:current_slots.map(slot=>({...slot,plan_status:"draft",plan_version:2,
        query_versions:slot.slot_key!=="slot1"?[]:[{version:2,status:"draft",source_key:"csv",review:{status:decision}}]})),current_slots,current_plan:{version:1},draft_plan:{version:2},state:"current",readiness:{ready_for_import:true,ready_to_promote:true},
        reference_candidates:[{identity_key:"optional",label:"Referencia de prueba",decision:"undecided"}]});
    };
}
import {AccountFeatures,ReceiptHistory} from "../apps/studio/src/components/team-pages/AccountFeatures";
const usage=location.pathname.endsWith("/settings/noisia/usage");
const account=location.pathname.endsWith("/settings/noisia") || usage;
const settings={organizations:[{id:"a",name:"Demo Uno"},{id:"b",name:"Demo Dos"}],settings:[],
  available:{search:true,onboarding:false,studies:true,questions:true,connectors:true}};
import { BrandActivity } from "../apps/studio/src/components/brands/BrandActivity";
import { UiTable } from "../apps/studio/src/components/ui/UiTable";
function WideTable() {
  const columns = Array.from({length:7}, (_,i) => ({label:"Column "+i}));
  return <>
    <UiTable compact columns={columns} rows={[{key:"long",cells:columns.map(({label})=>label.repeat(6))}]} />
    <UiTable columns={[{label:"Name"}]} rows={Array.from({length:40}, (_,i)=>({key:String(i),cells:["Entry "+i]}))} />
  </>;
}
const page = () => (
  <PathnameContext.Provider value={location.pathname}>
    {location.search.includes("brandActivity") ? <BrandActivity workspace="demo" slug="demo" published timeZone="UTC"
      period={{start:"2026-12-01",end:"2026-12-03"}}/> : location.search.includes("wideTable") ? <WideTable/> : showSpaces ? (
      <AppShell navigation={nav} user={{email:"demo@example.invalid",fullName:"Synthetic operator"}}>
        <UiPage title="Búsquedas">{nav.brand.items.some(item=>item.key==="sources")?<AcquisitionPlanManager surface="searches" workspaceId="w" timezone="UTC"
      searchLinks={{imports:"/brands/demo/sources/imports",briefs:"/brands/demo/briefs",connectors:true}}/>:<p>{nav.brand.items.map(i=>i.key).join(" ")}</p>}</UiPage>
      </AppShell>
    ) : location.pathname.endsWith("/sources/searches") && team ? (
      <AppShell navigation={nav} user={{email:"demo@example.invalid",fullName:"Synthetic operator"}}>
        <UiPage title="Búsquedas"><AcquisitionPlanManager surface="searches" workspaceId="workspace" timezone="UTC"/></UiPage>
      </AppShell>
    ) : account ? <AppShell navigation={buildAppNavigation({role:"noisia_admin"})} user={{email:"admin@example.invalid",fullName:"Operator"}}>
      {usage?<UiPage title="Consumo"><ReceiptHistory initial={{...settings,
        more:false,receipts:[{feature:"search",amount:"30000",organization:"a",at:"2026-01"},{feature:"questions",amount:"420000",organization:"a",at:"2026-01"}]}}
        load={async request=>{
          if(request.detail?.organization!=="a"||request.detail?.month!=="2026-01")throw Error();
          return {more:!request.page,receipts:[{feature:"questions",amount:"210000",organization:"a",
            at:request.page?"2026-01-01T10:20:00Z":"2026-01-04T11:20:00Z"}]};
        }}
      /></UiPage>:<AccountFeatures initial={settings}
        save={async change=>{window.savedChange=change;return true}}/>}
    </AppShell> : location.pathname.endsWith("/briefs") ? (
      <AppShell navigation={nav} user={{email:"demo@example.invalid",fullName:"Synthetic operator"}}>
        <UiPage title="Briefs" crumbs="legacy">
          {location.search.includes("density") && team ? <>
            <UiList preview label="Briefs" items={[1,2,3].map(i=>({
              id:String(i),href:"/brands/demo/briefs/"+i,title:"Objetivos "+i,description:"Decisiones de entrega, revisión "+i
            }))}/>
            <NewEngagementForm brandId="brand" briefsHref="/brands/demo/briefs" kinds={["brand_study"]}/>
          </> : <span>Demo</span>}
        </UiPage>
      </AppShell>
    ) : location.pathname.startsWith("/signal/") ? <Screen /> : <SignalAppShellProvider value={{ brandSlug: "demo", navigation: nav }}>
      {location.search.includes("frame") ? <WorkspaceLoading/> : <Screen />}
    </SignalAppShellProvider>}
  </PathnameContext.Provider>
);

function Screen() {
  return React.createElement(SignalV2BrandMonitoring, {
    key: workspaceId + entry,
    activeModule: entry,
    askBrand: studies && team && location.search.includes("density") ? async () => ({state:"unavailable" as const}) : undefined,
    activeStudy: null,
    brandName: "Synthetic QA",
    brandRoute: location.pathname.startsWith("/signal/") ? undefined : "demo",
    calendar: native.available_dates,
    canRefreshInsights: false,
    initialData:
      entry === "monitoring" || studies
        ? buildNativeSignalMonitoringV1(base, native)
        : { ...base, workspace: { ...base.workspace, id: workspaceId } },
    initialMention: null,
    deferredInitialModule: (late && entry!=="topics") || location.search.includes("pending") ? entry : undefined,
    initialMentions: entry === "mentions" && !location.search.includes("pending") ? list : null,
    initialSettings: null,
    initialTopicsNarratives: entry === "monitoring" || studies ? native : null,
    initialTriggersBarriers: null,
    legacyOutputId: null,
    manageTopicsHref: null,
    strategicStudies: studies
      ? [
          {
            id: "triggers-barriers",
            reportKey: "triggers-barriers",
            title: "Triggers & Barriers",
            href: "/signal/synthetic/reports/triggers-barriers",
            status: "not_available",
            legacyOutputId: null,
            currentRelease: null,
            releases: [],
          },
        ]
      : [],
    userName: "Synthetic operator", userEmail: "demo@example.invalid",
    workspaceOptions: [],
    workspaceSubjectId: "brand",
    viewKey: "all_conversations",
  });
}
function FixtureRouter() {
  const [params, update] = useState(() => new URLSearchParams(location.search));
  function push(url: string) {
    window.calls.push("push:" + url);
    if (new URL(url, location.origin).pathname === location.pathname) {
      history.pushState({}, "", url);
      update(new URLSearchParams(location.search));
    }
  }
  return <AppRouterContext.Provider value={{push}}>
    <SearchParamsContext.Provider value={params}>
    <NextIntlClientProvider messages={locale === "es-MX" ? es : en} locale={locale} timeZone="UTC">
      {page()}
    </NextIntlClientProvider>
    </SearchParamsContext.Provider>
  </AppRouterContext.Provider>;
}
const root=createRoot(document.getElementById("root"));
const render=()=>root.render(<FixtureRouter/>);
render();
// Stand in for the client router. Retain the outgoing tree through the transition.
if(late) document.addEventListener("click",event=>{
  const link=(event.target as Element).closest("a");
  if(!link || !link.pathname.match(/\/(studies|briefs)$/))return;
  event.preventDefault();
  event.stopPropagation();
  history.pushState({destination:true},"",link.href);
  render();
},true);

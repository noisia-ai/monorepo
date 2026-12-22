import type { ChartType } from "../study-spec/chart";
import { syntheticResolvedPage } from "../study-spec/fixtures";
import type { ResolvedChart } from "../study-spec/resolved";

// Every gallery variation is a projection of the same synthetic study.
export function example(type: ChartType): ResolvedChart {
  const from = (n: number) => syntheticResolvedPage.slides[n - 1]!.blocks[0]!.chart!;
  const bar = from(3), line = from(6), matrix = from(7), parts = from(9);
  switch (type) {
    case "bar": return bar;
    case "diverging": return from(4);
    case "line": case "area": return { ...line, type };
    case "small_multiples": return {
      ...line, type, encoding: { ...line.encoding, panel:"red" },
      table: { ...line.table, columns:[parts.table.columns[0]!, ...line.table.columns],
        rows:parts.table.rows.flatMap((part,i)=>line.table.rows.map((row,j)=>({
          ...row,red:part.red!,mentions:line.table.rows[(i+j)%line.table.rows.length]!.mentions!,
        }))) },
    };
    case "timeline": return {
      ...line, type, encoding: { ...line.encoding, panel: "red", label: "red" },
      table: { ...line.table, columns: [parts.table.columns[0]!, ...line.table.columns],
        rows: line.table.rows.map((row, i) => ({ ...row, red: parts.table.rows[i]!.red! })) },
    };
    case "lollipop": case "slope": return { ...parts, type, encoding: { ...parts.encoding, x: "mentions", y: "comparison" },
      table: { ...parts.table, columns: [...parts.table.columns, { ...parts.table.columns[1]!, name: "comparison", label: "Anterior" }],
        rows: parts.table.rows.map((row, i) => ({ ...row, comparison: line.table.rows[i]!.mentions! })) } };
    case "scatter": case "bubble": return { ...bar, type, encoding: { label: "motivo", x: "up", y: "down", size: "mentions" } };
    case "pie": case "waffle": case "treemap": return { ...parts, type, variant: type === "pie" ? "donut" : undefined };
    case "sankey": case "heatmap": return { ...matrix, type };
    case "table": return { ...parts, type };
    case "funnel": return { ...parts, type, table: { ...parts.table, base: "Etapas del ejemplo",
      rows: parts.table.rows.map((row, i) => ({ ...row, red: { k: "stage" + i, l: ["Elegir", "Pedir", "Recibir"][i]! } })) } };
    case "map": return { ...parts, type, table: { ...parts.table,
      rows: parts.table.rows.map((row, i) => ({ ...row, red: { k: "state" + i, l: ["Sonora", "Jalisco", "Yucatán"][i]! } })) } };
    case "kpi": return from(10);
  }
}

import { components, type ComponentId } from "../study-spec/components";
import type { ResolvedBlock, ResolvedPage } from "../study-spec/resolved";

// Geometric marks for the three fictional brands. These are small raster
// fixtures so the offline reader exercises the same asset checks as a study.
const sampleMarks=Object.fromEntries([
  "iVBORw0KGgoAAAANSUhEUgAAACAAAAAgAgMAAAAOFJJnAAAADFBMVEUAiopMaXEAiYkAiooMO2L0AAAABHRSTlP+ALRLtI30qgAAAAlwSFlzAAALEwAACxMBAJqcGAAAAIZJREFUeJxtz7ENhDAMheEf0BUUKRmBEegZ4QoeoaDICBkhS7BPlsg+p1huTsLF0/fsysiHV8TmOB/HvTmu1ZGDIw2OOjmwkCI0wwGL4YbN8IWPIUEw7DAYCowGxtJTJ1PlETqYE4vQRcisQpn1IggltptZqPKcTEKFFhlFj17o635+f/kfP98oSDzGJiqcAAAAAElFTkSuQmCC",
  "iVBORw0KGgoAAAANSUhEUgAAACAAAAAgAgMAAAAOFJJnAAAADFBMVEVMaXEKCgoJCQkKCgrStrqVAAAAA3RSTlMAkMwZ5cBfAAAACXBIWXMAAAsTAAALEwEAmpwYAAAAQElEQVR4nGNgIA/8/////z8HKOP/FxjjH4zx3wHGOABjXIAxHsAYHzAYcCm4Yrh2mIFwK2CWQp3xAeYwchg4AQDWJ3nLt60rzgAAAABJRU5ErkJggg==",
  "iVBORw0KGgoAAAANSUhEUgAAACAAAAAgAgMAAAAOFJJnAAAADFBMVEVMaXHiUzvhUzziVDwUF/0gAAAAA3RSTlMAgnc9otqIAAAACXBIWXMAAAsTAAALEwEAmpwYAAAAcElEQVR4nG3PwQ3AIAwDwNAPD4ZgBFboZozGCh2mX+TKiVOpUvOyxAGO2d+UU6FeCv1WmFsECFSBQB0INAFHBQhUGYg6A9Fk2CJETohahiOPbAnbyOuO+KAj77H0KVHUaFnsyKq2VN5GrtNywXfl7zwkemDWHf/M4wAAAABJRU5ErkJggg==",
].map((png,i)=>["logo_"+(i+1),"data:image/png;base64,"+png]));

const examples:Partial<Record<ComponentId,[string,string][]>>={
  contents:[["Elegir","¿Qué hace más fácil comparar?"],["Pagar","¿Cuándo se entiende el precio?"],["Esperar","¿Dónde se pierde la confianza?"],["Recibir","¿Qué hace que vuelvan?"]],
  answers:[["Facilidad","Encontrar la opción correcta abre la conversación."],["Precio","El costo total importa desde el primer paso."],["Tiempo","La espera pesa cuando la fecha no está clara."]],
  layers_frame:[["Funcional","Lo encuentro al primer intento."],["Emocional","Me da tranquilidad saber cuándo llega."],["Social","Puedo recomendarlo a otras personas."],["Cultural","La puntualidad cuenta como una promesa."]],
  three_readings:[["Elegir sin vueltas","Reducir los pasos facilita la primera compra."],["Pagar con claridad","Ver el total ayuda a comparar."],["Esperar con certeza","Una fecha precisa resuelve la primera duda."]],
  recommendations:[["Acortar el camino","Mostrar las opciones más buscadas en la primera pantalla."],["Aclarar el total","Incluir el envío junto al precio desde el principio."],["Confirmar la entrega","Anunciar la fecha al pagar y avisar si cambia."]],
  method:[["Alcance","Conversación pública sobre la elección y la entrega."],["Fuentes","Foros, blogs y publicaciones de redes sociales."],["Lectura","Agrupamos los mensajes por motivo y revisamos ejemplos."],["Límite","La conversación describe a quienes publican, no a toda la población."]],
};
const titles:Partial<Record<ComponentId,string>>={
  contents:"Índice",answers:"Elegir es fácil, la entrega deja dudas",monthly_compare:"La conversación crece cada mes",
  by_network:"El foro concentra la mitad de la conversación",topic_multiples:"Cada canal sigue un ritmo distinto",
  brand_cards:"La facilidad distingue a la marca",motive_brand_matrix:"La facilidad destaca en dos marcas",
  heatmap:"Facilidad y precio por marca",chapter_divider:"Elegir sin vueltas",layers_frame:"Las cuatro capas de una decisión",
  chapter_dashboard:"La conversación crece hacia el final del trimestre",three_readings:"Dónde se gana la confianza",
  review_card:"La primera búsqueda resuelve la compra",quote_capture:"Encontrar la opción correcta",
  recommendations:"Tres cambios para una entrega previsible",method:"Cómo leímos la conversación",
};
export function blockExample(id: ComponentId): ResolvedBlock {
  const original = syntheticResolvedPage.slides.flatMap(s => s.blocks).find(b => b.component === id);
  if (original) return original;
  const contract = components[id];
  const block: ResolvedBlock = { id:"b1", area:"main", component:id, values:{}, quotes:{}, tables:{}, assets:{}, text:{} };
  const table = example("table").table;
  const voice = syntheticResolvedPage.slides[4]!.blocks[0]!.quotes.voice!;
  const categories = example("bar").table.rows;
  if (contract.preset) {
    if (contract.preset==="heatmap") block.assets={...sampleMarks};
    block.tables.data = id === "by_network" ? table : example(contract.preset).table;
    return block;
  }
  if (contract.accepts[0] === "quotes") {
    block.quotes.voice = voice;
    if (id==="review_card") block.values.stars={value:4,text:"4"};
    block.text.caption = voice[0]!.network;
    return block;
  }
  if (id === "chapter_divider") {
    block.text={subtitle:"¿Qué hace más fácil comparar las opciones?",label_1:"Menciones de facilidad",label_2:"Menciones de precio"};
    block.values={figure_1:{value:300,text:"300"},figure_2:{value:240,text:"240"}};
  }
  else if (id === "chapter_dashboard") {
    block.tables.series = example("line").table;
    block.values.total = syntheticResolvedPage.slides[1]!.blocks[0]!.values.total!;
    block.text.caption = "La conversación crece de enero a marzo.";
    block.values.enero={value:350,text:"350"};
    block.values.febrero={value:400,text:"400"};
    block.values.marzo={value:450,text:"450"};
  } else if (id === "brand_cards") {
    block.assets={...sampleMarks};
    block.text={cause_1:"Encontrar la opción correcta",cause_2:"Comparar precios",cause_3:"Conocer la fecha de entrega"};
    const matrix = example("heatmap").table;
    block.tables.brands = { ...matrix, columns:[matrix.columns[0]!,matrix.columns[2]!],
      rows:matrix.rows.filter((_,i) => i % 2 === 0).map(row => ({marca:row.marca!,mentions:row.mentions!})) };
  } else if (!examples[id] && contract.accepts[0] === "table") block.tables.data = table;
  else {
    if (id==="method") block.tables.sources=table;
    const count = examples[id]?.length ?? Math.max(contract.min,Math.min(contract.max,3));
    for (let i=0;i<count;i++) {
      const cell = categories[i]!.motivo!;
      block.text["label_"+(i+1)] = examples[id]?.[i]?.[0] ?? ("l" in cell ? cell.l : "");
      block.text["body_"+(i+1)] = examples[id]?.[i]?.[1] ?? syntheticResolvedPage.slides[i+2]!.title;
      if (id === "three_readings" || id === "answers" || id==="recommendations") {
        const amount = categories[i]!.mentions!;
        if ("value" in amount) block.values["figure_"+(i+1)] = amount;
        if (id === "three_readings") block.quotes["quote_"+(i+1)] = [{...voice[0]!,text:[
          "Lo encontré al primer intento.","Al final aparecía otro precio.","Quería saber qué día llegaba.",
        ][i]!}];
      }
    }
  }
  return block;
}
export const libraryPage: ResolvedPage = {
  ...syntheticResolvedPage,
  slides:(Object.keys(components) as ComponentId[]).map((id,i) => {
    const block = blockExample(id);
    const source = syntheticResolvedPage.slides.find(s => s.blocks[0]?.component === id);
    return { ...syntheticResolvedPage.slides[2]!, editionLabel:id==="method" || id==="cover"?syntheticResolvedPage.slides[0]!.editionLabel:undefined, title:titles[id] ?? source?.title ?? syntheticResolvedPage.slides[(i+2)%12]!.title,
      footnote:source?.footnote ?? Object.values(block.tables)[0]?.base ??
        (Object.keys(block.values).length || Object.keys(block.quotes).length || id==="method" ? syntheticResolvedPage.slides[1]!.footnote:""), id:"s"+(i+1).toString().padStart(2,"0"), blocks:[block] };
  }),
};

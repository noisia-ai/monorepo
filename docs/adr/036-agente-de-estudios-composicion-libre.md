# ADR 036 · Agente de estudios: composición libre sobre una biblioteca de componentes vivos

Decisión del 20 de diciembre de 2026. Enmienda la ADR 035 en los
puntos de la sección 14 y conserva todo lo demás: selección de perfil por el servidor, referencias en
lugar de historial, una petición humana por operación, recibos, pausa y Continuar.

## Contexto

La primera prueba de punta a punta en UAT llevó un corpus real hasta una edición publicada. El motor
midió todos los motivos con su dirección, sus series y sus citas. La edición salió de una plantilla
fija de 21 páginas:
- `apps/studio/src/lib/study-preview/evidence.ts:41-97` corta a exactamente dos capítulos (línea 90) y rechaza el estudio si no hay dos (92-93). Se perdieron los motivos de impulso y el de competidor.
- `author.ts:202-241` pide a Opus unas 15 frases cortas.
- `document.ts:12-100` y `slides.ts` repiten la misma secuencia de `kit.lock.json`.
- Ningún agente con herramientas intervino. El perfil `estudio` está apagado en UAT (`NOISIA_AGENT_STUDIES_ENABLED`, `agent-tools/studies.ts:5-6`).
- Su herramienta de datos `datos__consultar` devuelve sólo `{estado:"planificado"}` (`brand-skills.ts:139-150`). El modelo nunca ve una cifra.

El fundador decidió el 20 de diciembre:
- no reintentar con la plantilla;
- el estudio es una página viva e interactiva; PDF y PPTX se derivan de ella;
- el agente tiene herramientas de datos sobre todo el corpus y herramientas de estilo copiadas del kit;
- las reglas de estilo se editan desde Configuración con ayuda de un agente;
- el modelo es el mismo que usa el fundador en Claude Code. La diferencia está en el acceso a datos y en el render.

## Decisión

1. El estudio se compone libremente con una biblioteca de componentes editoriales con contrato de datos (C.4 de la definición) y un bloque de gráfica declarativo con 19 tipos. El HTML libre aislado queda como último recurso.
2. El documento del estudio guarda tres capas versionadas (plan, mapa de hallazgos, página) más la lista de historias y su composición. Todo en un solo documento por revisión.
3. Ninguna cifra se teclea. El texto y los bloques citan `ref` que el servidor resuelve, formatea por mercado y vuelve a ejecutar al publicar.
4. El agente lee datos sólo con herramientas tipadas, proyectadas por rol. Nunca recibe un blob del motor.
5. El agente ve lo que armó: render con imagen de vuelta y compuertas como herramientas, antes de mostrar nada.
6. Este trabajo entrega tres artefactos: la página viva de escritorio (hover, transiciones, pantalla completa) con su PDF y su PPTX derivados; el estudio vivo en celular como historias, una segunda composición más corta con las mismas gráficas de ECharts en variante 9:16; y las tarjetas de exploración. El video queda fuera: es otro artefacto, con audio y reglas propias, y no condiciona nada de lo que aquí se decide.
7. El tema y las reglas se resuelven en capas: Noisia → organización (cliente o agencia) → marca → estudio. Una regla aprendida que se puede comprobar se vuelve compuerta.
8. Opus 5.5 conversa y compone en el perfil `estudio`. Todo juez o revisor es Sonnet 4.6. Toda llamada pagada lleva tope y recibo. Ningún monto aparece en la experiencia.

## 1. Modelo de generación

Se elige el camino 3 de la definición, con sus cuatro condiciones:

1. **Composición libre.** El agente decide cuántas láminas, cuáles, en qué orden y qué bloques. Una lámina es una retícula más bloques. No hay láminas fijas por capítulo ni secuencia de receta.
2. **Biblioteca amplia desde el día uno.** Los 40 componentes de la sección 3.4 y los 19 tipos de gráfica de la sección 5.
3. **Una salida para lo que falta.** Primero el bloque de gráfica (sección 5). Sólo si ningún tipo sirve, el bloque `free` aislado (sección 5.4). Un bloque que se usa en dos estudios aprobados se propone como componente.
4. **El agente ve lo que armó.** `pagina.renderizar` devuelve imágenes y hallazgos de compuertas; `compuertas.correr` revisa cifras, privacidad, texto y forma.

Lo que no se le pide al agente: escribir CSS, teclear una cifra, inventar un logo o ícono, elegir una cita sin verla contra su original.

## 2. El documento del estudio y sus capas

Un estudio tiene un documento `study-agent-v1` por revisión. Las revisiones son lineales y sólo se
agregan (modelo de `study_revisions`, `0335_study_editions.sql:26-42`): cada cambio crea la revisión
`n+1` con `parent = n`, su autor (persona o turno del agente) y su motivo. La publicación congela una
revisión y su página resuelta.

```ts
type StudyDocument = {
  version: "study-agent-v1";
  edition: { language: "en-US" | "es-MX"; markets: string[] /* ISO-2 */; period: { from: string; to: string };
             verbs: { up: string; down: string } /* el par del método, p. ej. Motiva / Desmotiva */ };
  plan: Plan;            // capa 1
  findings: Findings;    // capa 2
  page: Page;            // capa 3: composición completa
  story_list?: StoryList; // lista de historias; con `automatico` (por omisión) el agente la compone sin parar
  stories?: Stories;       // composición móvil
  stale?: { slide: string; scenes: string[] }[];  // escenas por revisar tras editar una lámina
};
```

**Capa 1 · Plan.** Lo propone el agente. Lo aprueba una persona una vez (interruptor, sección 13).
```ts
type Plan = {
  status: "propuesto" | "aprobado";
  questions: { id: string /* q1 */; text: string }[];
  chapters: { id: string /* c1 */; question: string; claim: Text; proof: DataNeed[]; sources: SourceKind[] }[];
  empty: { question: string; reason: string }[];       // preguntas que la base no contesta
  image_style: { scenes: PhotoScene[]; count: number }; // una ficha por foto, con key única
  literals: string[];                                   // nombres propios con dígitos, aprobados aquí
  logos: { brand: string; source: "aprobado" | "texto" }[];
};
type PhotoScene = z.infer<typeof sceneSchema>;         // study-spec/image-plan.ts
type DataNeed = { tool: DataToolName; params: Record<string, unknown>; why: string };
```

**Capa 2 · Mapa de hallazgos.** Antes de componer.
```ts
type Findings = {
  claims: { id: string /* h1 */; chapter: string; text: Text; kind: "medido" | "direccional" | "contexto";
            refs: Pointer[]; quotes: QuoteId[]; asserts: Assertion[] }[];
  three: { repeat: Text; obvious: Text; cannot: Text };  // lo que el cliente repetirá, la prueba de lo obvio, lo que la base no da
};
```

**Capa 3 · Página.** Sección 3.

**Lista de historias** (definición H.1). El agente la escribe desde el mapa de hallazgos, no desde las
láminas: por historia, su pregunta, su hallazgo, sus escenas y la lámina de la que sale cada una. Se
aprueba antes de componer las historias (interruptor, sección 13), como parte del estudio. No es un
guion de video.
```ts
type StoryList = { status: "propuesta" | "aprobada";
                   items: { id: string; kind: StoryKind; question: string; claim: string /* h… */;
                            scenes: { type: SceneType; from_slide: string }[] }[] };
```

**Historias.** Sección 6.

## 3. Especificación de la página

### 3.1 Forma

```ts
type Page = { slides: Slide[] };                       // 1 a 120
type Slide = {
  id: string;                                           // /^s\d{2,3}$/, estable entre revisiones
  chapter?: string;                                     // c1…
  claims?: string[];                                    // h1… que la lámina prueba
  layout: "full" | "two" | "three" | "main_side" | "rows";
  title: Text;                                          // ≤ 110 caracteres resueltos
  title_kind: "datos" | "hallazgo";
  blocks: Block[];                                      // 1 a 6
  footnote?: { extra?: Text };                          // la base sale sola de las refs; extra ≤ 140
  image?: AssetId;
  background?: "tema" | "ninguno" | AssetId;
  notes?: string;                                       // nota del equipo; nunca sale al cliente
};
type Area = "main" | "left" | "right" | "a" | "b" | "c" | "side" | "r1" | "r2" | "r3" | "r4";
type Block = ComponentBlock | ChartBlock | FreeBlock;
type ComponentBlock = { id: string /* /^b\d$/ */; area: Area; component: ComponentId; variant?: string;
                        data: Record<string, Pointer | RefId | QuoteId[] | AssetId>; text?: Record<string, Text> };
type ChartBlock = { id: string; area: Area; component: "chart"; chart: ChartSpec };
type FreeBlock  = { id: string; area: Area; component: "free"; html: string; reason: string };
```

Áreas por retícula: `full` → main; `two` → left, right; `three` → a, b, c; `main_side` → main, side;
`rows` → r1 a r4. Cada componente declara su presupuesto de altura por área. Guardar una lámina que no
cabe se rechaza con el área y el exceso.

### 3.2 Texto

`Text` es una cadena con marcadores `{{ref:…}}` (sección 4). Reglas que se comprueban al guardar:
- ningún dígito fuera de un marcador o de `plan.literals`;
- límites de caracteres del campo, medidos sobre el texto resuelto;
- sin em dash, sin dos puntos a media frase en el título, sin eyebrow en el cuerpo;
- sin nombres de herramientas, proveedores de Noisia ni vocabulario de proceso fuera de la lámina de método. Los precios, las monedas y los asistentes o marcas que el estudio analiza (por ejemplo en la lámina de respuestas de asistentes) son contenido y sí se muestran; la frontera con el cliente revisa claves, ids, herramientas e ids de modelo, no montos en citas;
- las palabras vetadas de las capas de reglas.

Un adjetivo de frecuencia («la mayoría», «tres veces», «casi siempre») lleva una aserción:
```ts
type Assertion = { expr: string /* "a / b >= 2.8" */; vars: Record<string, Pointer> };
```
La gramática admite `+ - * /`, paréntesis, comparaciones y constantes. Es lo único donde una cifra se
escribe, y nunca se muestra.

### 3.3 Modos de render

- `present`: lienzo 16:9 de 1920 × 1080 escalado, láminas con transición, hover, pantalla completa, teclado, clic y deslizar.
- `read`: la misma página apilada y fluida para pantallas angostas. Cada componente trae su versión de lectura. Es lo que abre «Ver el estudio completo» en celular.
- `print`: 1920 × 1080 estático. Gráficas en SVG sin animación. Es la fuente del PDF, del PPTX y de la imagen que ve el agente.

### 3.4 Biblioteca inicial

Cada componente declara: datos que acepta (columnas o tipos de `ref`), mínimo y máximo de elementos,
límite por campo de texto, variantes, reglas propias, presupuesto de altura y versiones `read` y
`print`. Algunos son preajustes del bloque de gráfica con codificación fija (marcados con *).

| Grupo | `ComponentId` |
|---|---|
| Apertura | `cover`, `contents`, `answers` |
| Panorama | `conversation_total`, `brand_share`*, `monthly_compare`*, `by_network`*, `sources_list` |
| Todos los temas | `topic_multiples`*, `topic_map` |
| Matrices | `motive_brand_matrix`*, `heatmap`*, `scatter_matrix`* |
| Marco | `layers_frame`, `glossary` |
| Capítulo | `chapter_divider`, `chapter_dashboard` |
| Evidencia | `three_readings`, `quote_capture`, `quote_bubble`, `review_card`, `in_real_life`, `ad_card` |
| Comparación | `brand_cards`, `direction_by_brand`*, `brand_vs_set`* |
| Otras fuentes | `search_series`*, `geo_table`, `offers_list`, `region_map`*, `stars_by_month`* |
| Recorrido | `journey`, `before_after` |
| Cierre | `recommendations`, `where_to_act`, `next_phase`, `method`, `closing` |
| Exploración | `chart`, `free` |

Un componente cuya fuente todavía no existe aparece en el catálogo con `available: false` y su motivo.
El agente no puede usarlo.

## 4. Referencias y el revisor de cifras

### 4.1 Identificadores

- `RefId`: `q_` + 12 hex del SHA-256 de `{tool, tool_version, scope, params canónicos}`. Lo devuelve toda herramienta de datos.
- `QuoteId`: `c_` + 12 hex. Lo devuelve `citas.candidatas`. El servidor guarda la cita verificada contra su original.
- `AssetId`: `a_` + 12 hex. Lo devuelven las herramientas de estilo (logo, imagen, fondo).
- `scope` es el estudio, o la marca para una exploración guardada en su biblioteca.

Los tres son opacos. Ninguno contiene ni deja derivar un id de la base. El servidor guarda la relación
en `study_refs` (P1) y en el almacén de recursos (P4).

### 4.2 Gramática del puntero

```
Pointer  := RefId "." column [ "[" key "=" value ( "," key "=" value )* "]" ]
Marcador := "{{ref:" Pointer [ "|" format ] "}}"
format   := entero | decimal1 | pct | pct1 | pp | signo | veces | compacto | mes | mes_anio
```
Ejemplo sintético: `{{ref:q_3f9c2a71b0de.saldo[marca=cliente,motivo=m04]|signo}}`.

- `column` es una columna del conjunto de datos de la herramienta.
- Las claves del selector son columnas de dimensión. Los valores son las claves locales que devuelve la herramienta (`m04`, `cliente`, `c2`, `2026-07`, `mx`, `instagram`), nunca ids de la base.
- El puntero debe seleccionar una sola fila. Si selecciona cero o varias, se rechaza.
- El formato usa `edition.language` (punto decimal y coma de miles en es-MX y en-US), números tabulares y meses en palabras. Una sola función, `formatRef(value, format, locale)`, con pruebas por idioma.

### 4.3 El revisor de cifras

1. **Al llamar una herramienta:** el servidor ejecuta, proyecta por rol, guarda `{ref, tool, params, dataset proyectado, base, huella}` y devuelve el conjunto con su `ref` y su `base`.
2. **Al guardar una revisión:** cada marcador resuelve; cada aserción es verdadera; ningún dígito sobra; cada bloque cumple su contrato. Si algo falla, la revisión no se guarda y el agente recibe la lista exacta.
3. **Al resolver la página:** el servidor arma la página resuelta desde las instantáneas guardadas. Es determinista.
4. **Al publicar:** el servidor vuelve a ejecutar cada `ref`. Si un valor formateado cambia, avisa con las láminas afectadas. El equipo elige actualizar o publicar con la instantánea. La publicación congela la página resuelta.

La página resuelta es lo único que reciben los componentes, el render y el cliente:

```ts
type ResolvedValue = { value: number | null; text: string };              // ya formateado
type ResolvedTable = {
  columns: { name: string; role: "dimension" | "measure"; type: ColumnType; unit?: Unit; label: string }[];
  rows: Record<string, { k: string; l: string } | ResolvedValue | null>[];
  base: string;                                                             // la base en palabras, para el hover
  drill?: Record<number, string>;                                           // fila → token firmado y opaco
  flags?: ("base_chica" | "agrupado_otros")[];
};
type ResolvedQuote = { text: string; translation?: string; network: string; date: string; url?: string;
                       country?: string; author?: string /* sólo equipo */ };
type ResolvedBlock = { id: string; area: Area; component: ComponentId; variant?: string;
                       values: Record<string, ResolvedValue>; tables: Record<string, ResolvedTable>;
                       quotes: Record<string, ResolvedQuote[]>; assets: Record<string, string>;
                       text: Record<string, string>; chart?: Omit<ChartSpec, "data" | "title"> & { title: string; table: ResolvedTable };
                       html?: string };
type ResolvedSlide = { id: string; chapter?: string; layout: Slide["layout"]; title: string; title_kind: "datos" | "hallazgo";
                       blocks: ResolvedBlock[]; footnote: string; image?: string; background?: string };
type ResolvedPage = { language: "en-US" | "es-MX"; theme: ResolvedTheme; slides: ResolvedSlide[] };
```

La resolución es genérica: un `Pointer` da un `ResolvedValue`, un `RefId` da una `ResolvedTable`, un
`QuoteId[]` da citas, un `AssetId` da una URL firmada o `data:`. No hay lógica por componente. El pie
une las bases distintas de la lámina en palabras, más `extra`. Las historias resueltas
(`ResolvedStories`) reemplazan cada valor por referencia con su `ResolvedValue`, cada escena `chart`
con su `ResolvedBlock["chart"]` en variante `story` y su imagen fija (sección 6.3).

### 4.4 La base

Toda herramienta devuelve la base estructurada; el pie se genera en palabras:
```ts
type Base = { label: "conversacion_recolectada" | "menciones_del_motivo" | "resenas" | "busquedas" | "anuncios" | "respuestas_ia" | "contexto";
              subject: string; markets: string[]; period: { from: string; to: string };
              sources?: string[]; filters?: { country?: string; focus?: "trata" | "de_paso" | "todo"; network?: string; voice?: string } };
```
La única cifra de corpus que se muestra es la conversación recolectada, con su etiqueta literal. Nunca
una base de muestra, analizadas, procesadas ni un embudo de conteos.

## 5. Bloque de gráfica y HTML libre

### 5.1 Especificación (G.1)

```ts
type ChartSpec = {
  type: ChartType;
  variant?: string;
  data: { tool: DataToolName; params: Record<string, unknown> } | { ref: RefId };
  encoding: { x?: string; y?: string; label?: string; color?: string; size?: string;
              series?: string; panel?: string; time?: string; value?: string };   // nombres de columna
  options?: { sort?: "desc" | "asc" | "none"; limit?: number /* el resto va a «otros» */;
              highlight?: { key: string }; reference_line?: { x?: number | Pointer; y?: number | Pointer } };
  title: { text: Text; kind: "datos" | "hallazgo" };
};
```

El servidor corre la consulta, arma el conjunto de datos, valida, pinta con ECharts sobre el tema
«estudio», devuelve una imagen al agente y guarda la especificación con su `ref`.

```ts
type Dataset = {
  ref: RefId; base: Base;
  columns: { name: string; role: "dimension" | "measure"; type: ColumnType; unit?: Unit; format: Format }[];
  rows: Record<string, { k: string; l: string } | number | null>[];
  total_rows: number; cursor?: string;
  engagement_networks?: string[];          // qué redes reportan interacciones; nada más
  flags?: ("base_chica" | "agrupado_otros")[];
};
```

### 5.2 Los 19 tipos del día uno (G.2)

`bar`, `diverging`, `lollipop` (punto, dos puntos), `line`, `area`, `small_multiples`, `scatter`,
`bubble`, `pie` (pastel, dona), `waffle`, `heatmap` (matriz, calendario), `sankey`, `funnel`,
`treemap`, `table`, `map`, `kpi`, `slope`, `timeline`.

Cada tipo declara en `study-spec/chart.ts` sus columnas requeridas, sus límites de legibilidad de G.2,
sus límites móviles de H.2 (sección 6.3) y sus versiones `read`, `print` y `story`. Fuera del día uno, a propósito: radar, 3D, medidor, doble eje con
escalas distintas y nube de palabras. Si se piden, el servidor responde con la alternativa más cercana.

### 5.3 Validación (G.3)

- **Cifras:** sin números escritos; proporciones con n ≥ 30 por punto (configurable en la capa); con menos, «base chica» en gris o fuera, dicho en el pie; dirección con el par de verbos del estudio; `funnel` nunca sobre recolectado → leído → muestra.
- **Privacidad:** sin @usuarios, autores ni ligas en etiquetas o tooltips; celdas con menos de 5 menciones a «otros»; sin ids, claves de tópico, herramientas ni proveedores; las exclusiones de cliente de `finishedStudiesForClient` (`apps/studio/src/lib/data-os/signal-study-api.ts:177`).
- **Legibilidad, sobre el render:** etiquetas sin encimarse ni cortarse, contraste, un color con un uso, marca cliente distinguida, rojo sólo para desmotiva o alerta, la gráfica llena su caja, leyenda sólo con más de una serie, ejes desde cero en barras y área.
- **Que el tipo cuente la pregunta:** pastel con más de 5 partes, línea sin tiempo o dispersión con menos de 6 puntos se rechazan con la alternativa. El agente la propone a la persona; no la cambia callado.

### 5.4 Exploraciones

Una exploración es un `ChartSpec` con su `ref`, fuera de la página. Vive como tarjeta en el chat, se
ajusta por conversación (el agente edita la especificación), se agrega a una lámina que el agente
propone y la persona confirma, o se guarda en la biblioteca de la marca. Clic en un elemento abre las
menciones de ese grupo con un token firmado y opaco; el servidor rehace la consulta con la proyección
del rol.

### 5.5 HTML libre

Sólo cuando ningún tipo ni componente sirve. Se guarda como `FreeBlock` con su razón. Se sanea a una
lista cerrada de etiquetas y a las clases del tema; sin `script`, sin `style`, sin atributos de evento,
sin URL externas. Se pinta en un `iframe` sin `allow-scripts` con CSP sin red. Las cifras entran por
marcador. Pasa las mismas compuertas. Cada uso queda en la lista de cosecha.

### 5.6 Promoción

Señal: la misma forma usada en dos estudios aprobados, un bloque `free` usado dos veces o una marca
del equipo. El sistema propone nombre, contrato, límites, variantes y los dos ejemplos. Lo aprueba el
dueño del sistema de diseño. La revisión mensual va con la cosecha de reglas (sección 10).

## 6. Historias en celular

Las historias son el estudio vivo en formato de celular, no un video. Son la segunda composición del
mismo estudio, con el mismo mapa de hallazgos, las mismas `ref`, las mismas citas y las mismas
especificaciones de gráfica que la página (definición H, versión del 20 de diciembre).

### 6.1 Composición

El agente escribe primero la lista de historias (sección 2) y, ya aprobada, las compone. Regla de
tamaño, una sola:
- de 6 a 8 historias;
- de 3 a 5 escenas por historia (el esquema admite de 2 a 7);
- unos 2 minutos si se recorre completo.

El orden es:
1. apertura: `cover`, luego `hook`, luego `base` (la única vez que va la base completa) y, si aplica, `answers`;
2. de 3 a 5 capítulos, cada uno con insight, prueba, voz y la frase que se lleva el creativo;
3. clímax `empty`;
4. cierre: `bet` y luego `closing`.

```ts
type StoryKind = "apertura" | "capitulo" | "climax" | "cierre";
type RefValue = { ref: string /* RefId o RefId[k=v,…] */; field: string };   // ≡ Pointer RefId.field[k=v,…]
type Stories = { stories: { id: string; kind: StoryKind; chapter?: string; title: Text;
                             scenes: (Scene & { from_slide: string })[] }[] };
```

Ninguna cifra ni cita de una historia puede faltar en la página. Una `ref` que cambia actualiza las
dos vistas. Al editar una lámina, sus escenas van a `stale` y el agente propone el ajuste.

### 6.2 Escenas

Hay trece escenas de texto y una de gráfica.

- Las escenas de texto toman sus contratos y límites de H.2: `hook`, `stat`, `split`, `tension`, `quote`, `takeaway`, `cover`, `base`, `answers`, `post`, `empty`, `bet` y `closing`.
- Las seis primeras toman como referencia de forma y de límites el esquema del sitio (`apps/website-next/src/content/stories/schema.ts:12-52` en `origin/main` `d2e30e66`). `compare` y `journey` del sitio no se usan: lo que hacían lo hace la escena de gráfica.
- Toda cifra es `RefValue` y toda escena con cifra lleva `note` con su base.

La escena de gráfica es una sola:
```ts
type ChartScene = { type: "chart"; spec: ChartSpec | { block: string /* "s07/b2", un bloque de la página */ };
                    variant: "story"; focus: Text /* ≤ 90 */; from_slide: string };
type Scene = TextScene /* las 13 de H.2, con RefValue en cada cifra */ | ChartScene;
type SceneType = Scene["type"];
```

Su `spec` es normalmente la de una lámina. Si no lo es, su `ref` tiene que aparecer en la página.

### 6.3 Gráficas en historias

Son las gráficas reales de la página y de las exploraciones: ECharts, el catálogo de la sección 5, en
la variante `story` para 9:16.

**Límites móviles** (H.2, se suman a 5.3, los valida `validateChart(spec, data, { surface: "story" })`):

| Tipo | En historia |
|---|---|
| barras, divergentes, paleta | ≤ 7 filas, horizontales, etiqueta arriba de la barra |
| línea, área | ≤ 13 puntos, ≤ 2 series, un pico anotado |
| pequeños múltiplos | ≤ 4 paneles |
| dispersión, burbuja | ≤ 12 puntos, ≤ 5 etiquetas visibles |
| pastel, dona, waffle | ≤ 4 partes |
| mapa de calor | ≤ 5 × 4 |
| sankey | 2 niveles, ≤ 8 nodos |
| tabla | ≤ 5 × 3 |
| mapa | las 3 regiones principales etiquetadas |
| cifra, pendiente, línea de tiempo | la mitad de elementos que en la página |
| treemap, embudo | no van |

**Estilo:**
- etiquetas de 28 a 32 y cifras de 40 o más, medidas sobre 1080 de ancho;
- sólo lleva valor lo que cuenta el hallazgo, el resto aparece al tocar;
- sin leyenda con una serie y con ejes mínimos;
- la gráfica en la franja central, con el foco arriba y la base abajo.

El lienzo se mide con unidades derivadas del ancho, no con `transform: scale` sobre la gráfica, para
que ECharts reciba su tamaño real y el toque caiga donde se ve.

**Interacción:**
- tocar un elemento muestra su valor y su base;
- donde la sección 5.4 lo permite, «Ver menciones» abre la hoja de evidencia con ese grupo;
- con la hoja abierta, la historia se pausa.

**Animación** (H.3): nativa de ECharts, al volverse activa la escena y no al montar, con los tokens de
la sección 10.
- Curva `cubicOut`, de 600 a 800 ms, con escalonado por elemento (`animationDelay`, unos 60 ms por fila).
- Las líneas se dibujan en unos 900 ms.
- Cada tipo tiene su animación de entrada en `study-page/options.ts`, según la tabla de H.3.
- La misma animación sirve a la página cuando la lámina entra en pantalla.

**Montaje, para que el teléfono aguante:**
- sólo la historia activa monta instancias vivas, una por escena de gráfica visible;
- las vecinas (±1) muestran la imagen fija del estado final, un SVG generado en el servidor con el render SVG de ECharts y guardado con la página resuelta al publicar (en borradores, al resolver);
- al salir de la ventana, las instancias se liberan con `dispose`;
- en celular, render SVG; canvas sólo por encima de unos cientos de elementos, que la variante no permite;
- el motor de gráficas se carga diferido, como ya hace `UiChart.tsx:319`.

**Movimiento reducido:** estado final sin animación, interactivo, y sin avance automático.

### 6.4 Reproductor de Studio

Toma la lógica del feed del sitio:
- una historia por pantalla con `scroll-snap-stop: always`;
- activa por posición y montaje de ±1;
- teclado y movimiento reducido;
- el texto legible fuera del lienzo.

Para un estudio cambia:
- botón propio de regreso a la página, siempre visible;
- índice de historias en una hoja;
- una dirección por historia (`…/historias/<n>`) con `pushState`, para que Atrás regrese a la historia anterior;
- sin bucle: la última es el cierre, con «Ver el estudio completo» y «Volver al inicio»;
- barra de progreso por escena, avance con los tiempos de los tokens y pausa al tocar y mantener;
- hoja de evidencia con las piezas de Studio (citas, base completa, «Ver en el estudio» con `from_slide`, y las menciones de una gráfica);
- vista de cliente con las exclusiones de `finishedStudiesForClient`, sin ligas a posts si se comparte fuera.

En celular, el estudio abre en historias con «Ver el estudio completo». En escritorio abre la página
con «Ver en historias».

### 6.5 Dónde vive el código: copia propia en Studio

H.6 propone un paquete `packages/stories` con el marco del feed, las escenas de texto y el esquema. La
definición permite que Studio empiece con su propia copia y pide elegir la opción de menor riesgo. **Se
elige la copia propia en Studio** para este trabajo, por cuatro razones:

1. **Ninguna pieza nueva en el armado antes de producción.** Un paquete nuevo del que dependa Studio toca `pnpm-lock.yaml`, `next.config.mjs` (hoy sin `transpilePackages`, línea 20) y la imagen de prueba `apps/studio/Dockerfile.mfp-dev-test:7-14`. Esa imagen copia los paquetes uno por uno (`.dockerignore:34-49`) y fallaría con uno nuevo.
2. **Un solo sistema de diseño.** Las escenas de texto son piezas visibles. En Studio sólo cuentan las del registro, en `src/components/ui/` (`apps/studio/registry.mjs:9`), con galería y pruebas (`ui-system.test.tsx`). En un paquete vivirían fuera de ese sistema, con estilos propios.
3. **El paquete no tendría con quién compartirse.** La escena de gráfica envuelve `UiChart` y vive en Studio de todos modos. El sitio no lo consumirá ahora (H.6: opcional y después) y vive en `main`.
4. **El sitio público no se toca con ninguna de las dos opciones.** La diferencia de riesgo está toda del lado de Studio.

Para que extraerlo después sea mecánico:
- el marco del feed (`apps/studio/src/lib/study-stories/feed.ts`) y el esquema (`schema.ts`) sólo importan `react` y `zod`, y una prueba lo comprueba;
- las escenas usan sólo tokens y piezas del sistema;
- nada de esos dos archivos conoce datos de Studio.

Si el sitio lo adopta, esos archivos pasan a `packages/stories` con la regla de H.6: una escena nueva
sólo se agrega.

### 6.6 Fuera de este trabajo

- El video: MP4, render por cuadro, Remotion, ffmpeg y cualquier worker de video. Es otro artefacto, con audio y dirección propios, y se diseña después.
- `packages/motion` no se toca.
- El feed del sitio no se toca.

## 7. Herramientas de datos

### 7.1 Principios

- Sólo lectura, acotadas a la marca y al estudio de la sesión. Autoriza la base, como en las rutas. Ningún lector sin comprobación de actor (p. ej. `getSignalStudyV1`, `infrastructure/db/signal-study.ts:482`) se llama sin una comprobación previa en la misma transacción.
- Ninguna herramienta escribe. `readSignalStudyAxesV1` y `readSignalStudyMembershipsV1` escriben por `ensureSignalStudyAxesV1` (`signal-study.ts:866`); las herramientas no los usan.
- Toda salida lleva `ref` y `base`. Filas máximas y cursor. Nunca se vuelca una tabla completa.
- Proyección explícita por lista blanca. Nunca el blob `signal-study-output-v1`.
- Filtros comunes `F`: `periodo` (por omisión 30 días; el estudio fija el suyo), `pais`, `foco` (`trata` por omisión, `de_paso`, `todo`), `red`, `voz` (por omisión excluye prensa y marca oficial), `idioma`, `marca`. Un filtro que la fuente no soporta se rechaza con `filtro_no_disponible`, nunca se ignora callado.
- Nombre en el cable: el primer punto pasa a `__` (`agent-tools/managed-catalog.ts:59`). Las herramientas de datos tienen su propio catálogo; no entran en `catalog()`.

### 7.2 Catálogo

Entradas además de `F`. Salida: `Dataset` salvo donde se indica. Fase = paso de D.4.

| # | Herramienta | Entradas | Salida | Fase |
|---|---|---|---|---|
| 1 | `corpus.total` | `agrupar_por` ∈ {nada, mes, semana, red, pais, marca, consulta} | total, serie o reparto y periodo anterior | 2 (`consulta` sólo equipo) |
| 2 | `corpus.fuentes` | — | fuentes y redes con conteo | 2 |
| 3 | `topicos.mapa` | `orden` ∈ {peso, crecimiento}, `limite` ≤ 40 | tópicos con nombre en idioma original y traducción, peso, cuota, serie, redes, periodo anterior | 2 |
| 4 | `topicos.direccion` | `topico?` | motiva, desmotiva y saldo por tópico | 3 (R19) |
| 5 | `estudio.motivos` | `estudio`, `direccion?` | todos los motivos: redacción, capa, permiso, menciones, cuota, impulso, freno, tensión, saldo | 1 |
| 6 | `estudio.motivo_por_mes` | `estudio`, `motivo?` | serie mensual por dirección | 1 |
| 7 | `estudio.motivo_por_red` | `estudio`, `motivo?` | reparto por red | 1 |
| 8 | `estudio.motivo_por_capa` | `estudio` | capas con peso, permiso, motivos | 1 |
| 9 | `estudio.motivo_por_marca` | `estudio`, `marcas[]` | matriz motivo × marca con menciones, motiva, desmotiva y saldo | 3 (R19) |
| 10 | `estudio.motivo_por_topico` | `estudio`, `motivo` | tópicos que más pesan en el motivo | 1 |
| 11 | `estudio.cruce` | `estudio`, `dimensiones[2]`, `medida` | tabla larga | 4 |
| 12 | `menciones.buscar` | `topico?`, `motivo?`, `direccion?`, `texto?`, `orden`, `cursor`, `limite` ≤ 50 | `{ref, items: Mention[], cursor}` | 2 |
| 13 | `menciones.muestra` | `estrato`, `n` ≤ 60 | `{ref, items: Mention[]}` | 4 |
| 14 | `citas.candidatas` | `estudio`, `motivo`, `direccion?`, `n` ≤ 12 | `{ref, items: Quote[]}` | 2 |
| 15 | `citas.captura` | `cita` | `AssetId` de la captura o tarjeta | 6 |
| 16 | `engagement.resumen` | `agrupar_por` | interacciones, vistas, alcance y redes que las reportan | 6 |
| 17 | `sentimiento.resumen` | `agrupar_por` | sentimiento del proveedor y redes que lo reportan | 6 |
| 18 | `busquedas.serie` | `terminos[]`, `region?`, `granularidad` | volumen por término y mes | 5 |
| 19 | `resenas.buscar` | `app_o_lugar`, `tienda`, `estrellas?`, `texto?` | reseñas y promedio por mes | 5 |
| 20 | `anuncios.buscar` | `anunciante` | anuncios con texto, formato, fechas y liga | 5 |
| 21 | `geo.preguntar` | `preguntas[]`, `asistentes[]` | respuesta, marcas, posición y fecha | 5 |
| 22 | `contexto.investigar` | `pregunta` | hechos con fuente y fecha | 5 |
| 23 | `marca.ficha` | `marca` | nombre, sector, competidores, mercado y logo aprobado | 2 |
| 24 | `estudio.plan` | `estudio` | brief público, preguntas, pedidos y plan vigente | 2 |

```ts
type Mention = { id: string /* m_ opaco */; text: string; network: string; date: string; url?: string;
                 author?: string /* sólo equipo */; country?: string; focus: "trata" | "de_paso";
                 engagement?: { interactions?: number; views?: number };
                 tags: { topics: string[]; motive?: string; direction?: "up" | "down" | "tension"; brand?: string } };
type Quote = { id: QuoteId; text: string; translation?: string; network: string; date: string; url: string;
               author?: string /* sólo equipo */; country?: string; motive: string; direction: "up" | "down" | "tension";
               verified: true; why: string };
```

Fase 1 y 2 entran en el primer corte. Una herramienta de una fase posterior está en el catálogo con
`available: false`.

## 8. Herramientas de estilo

| Herramienta | Qué hace |
|---|---|
| `estilo.catalogo` | componentes y tipos de gráfica con contrato, límites, variantes y disponibilidad |
| `estilo.tema` | el tema resuelto del estudio por capas (sección 10), sin valores internos |
| `logo.buscar` | la escalera de `ICONS.md` regla 5 (`origin/main`): sitio oficial o Wikimedia Commons → Simple Icons → marca madre → nombre en texto. Devuelve candidatos con su fuente; se elige sin parar el estudio y la persona puede cambiarlo al final; se guarda el SVG recortado con su fuente y se reutiliza |
| `icono.buscar` | íconos del sistema de Studio (Phosphor) para lo semántico y `SignalSourceIcon` para redes, con un ícono y un color por término en todo el estudio |
| `imagen.generar` | imagen con los bloques de estilo de estudio y la tabla anti-repetición, generada con la API de imágenes de OpenAI de la cuenta de Noisia (decisión del fundador del 20-dic), con las piezas de prompt y el estilo de imagen de Pitch Kit (`HUMAN_SIGNALS.md` §VII.1 y las guías que entrega Pitch Kit). Encendida por omisión en portada, divisores de capítulo y escena `cover`; sin aprobación intermedia. La llave vive sólo en variables del servidor; nunca en el contenedor del agente, el cliente ni los registros |
| `fondo.generar` | fondos del tema, uno por lámina |

`logo.buscar` e `imagen.generar` corren en el servidor, con tope y recibo, y nunca desde el contenedor
del agente.

## 9. Composición, render con imagen y compuertas

### 9.1 Herramientas de composición

| Herramienta | Entrada | Efecto |
|---|---|---|
| `plan.proponer` | `Plan` sin `status` | guarda la capa 1 como «propuesto» |
| `hallazgos.guardar` | `Findings`, `base_revision` | guarda la capa 2 |
| `pagina.guardar` | `base_revision`, `cambios: Patch[]` | aplica `agregar`, `reemplazar`, `quitar`, `mover` láminas o bloques; corre las compuertas deterministas; crea la revisión o rechaza con la lista |
| `pagina.leer` | `revision?`, `laminas?` | la especificación (equipo) |
| `historias.lista` | `StoryList` sin `status`, `base_revision` | guarda la lista de historias como «propuesta» |
| `historias.guardar` | `base_revision`, `cambios` sobre `Stories` | compone o ajusta historias; corre las compuertas de historias; rechaza con la lista |
| `exploracion.crear` / `.ajustar` / `.agregar` / `.guardar` | `ChartSpec` y destino | sección 5.4 |
| `correccion.anotar` | `lamina`, `porque`, `alcance` ∈ {este_estudio, desde_ahora} | registro para la cosecha |
| `reglas.proponer` | reglas con capa, frase, ejemplo y método de comprobación | propuestas al cerrar el estudio |

`base_revision` es concurrencia optimista: una repetición con base vieja se rechaza y no duplica.

### 9.2 Render con imagen

`pagina.renderizar({ revision, laminas ≤ 4, modo: "print" | "read" })` y `historias.renderizar({ revision, historias ≤ 2 })`

- El servidor arma la página resuelta y la pinta como documento sellado: React en el servidor, gráficas de ECharts en SVG del lado del servidor, tokens y fuentes incrustados, CSP sin red.
- Chromium (Playwright) abre el documento sin red, como `study-preview/pdf.ts:16-42`, a 1920 × 1080 (`print`) o 390 de ancho (`read`).
- Corre las compuertas visuales en el DOM.
- Devuelve por lámina una imagen reducida y los hallazgos.

El resultado viaja al modelo como bloques `image` en `user.custom_tool_result`. El SDK fijado lo admite
(`@anthropic-ai/sdk` 1.22.0, `BetaManagedAgentsImageBlock`); hoy `managed-transport.ts:196` sólo manda
texto.

Para historias, el servidor pinta cada escena en su estado final a 1080 × 1920 con el mismo patrón
(React en el servidor, gráficas en SVG de ECharts, Chromium sin red), mide encimados y recortes, y
devuelve una imagen por escena.

### 9.3 Compuertas como herramienta

`compuertas.correr({ revision, laminas?, grupo })` con `grupo` ∈ {cifras, privacidad, texto, forma,
grafica, historias, reglas, todas}. Devuelve `{ id, grupo, severidad: "bloquea" | "aviso", lamina,
bloque?, detalle, arreglo }[]`.

| Grupo | Compuertas |
|---|---|
| cifras | `ref_resuelve`, `cifra_tecleada`, `asercion`, `formato_mercado`, `base_presente`, `base_chica`, `cifra_prohibida`, `embudo_conteos` |
| privacidad | `id_interno`, `autor_en_grafica`, `celda_menor_5`, `herramienta_o_proveedor`, `exclusion_cliente` |
| texto | `tipo_titulo`, `eyebrow`, `em_dash`, `dos_puntos_titulo`, `frase_repetida`, `vocabulario_proceso`, `palabra_vetada`, `sujeto_pegado`, `limite_campo` |
| forma | `desborde`, `recorte`, `hueco_80`, `desalineado`, `icono_altura`, `borde_izquierdo_color`, `gradiente_valor`, `grafica_llena`, `encimado`, `logos_todos_o_ninguno`, `contraste` |
| grafica | `tipo_cuenta`, `limites_tipo`, `eje_cero`, `leyenda`, `color_un_uso`, `rojo_desmotiva` |
| historias | `conteo`, `orden`, `capitulo_completo`, `una_cifra_por_pantalla`, `nota_con_base`, `cifra_en_pagina`, `cita_en_pagina`, `base_una_vez`, `limites_escena`, `limites_moviles`, `sin_cta_en_lienzo`, `encimado_escena`, `from_slide_existe` |
| reglas | una por regla aprobada que se puede comprobar (`regla:<id>`) |

Las de cifras, privacidad, texto y grafica corren también en cada `pagina.guardar` y bloquean. Las de
forma corren en cada render. Publicar exige todas en verde sobre la revisión que se publica.

### 9.4 Revisor independiente

Sonnet 4.6, llamada aislada de la API de mensajes, sin herramientas. Recibe las imágenes `print` de
todas las láminas, el texto resuelto y la lista F de la definición sin datos de cliente. Devuelve
hallazgos tipados por lámina. El agente los corrige antes de mostrar el estudio a la persona. Un
hallazgo «alto» sin resolver impide publicar salvo que una persona del equipo lo descarte con su
nombre. Interruptor: `NOISIA_STUDY_REVIEWER_ENABLED`.

## 10. Temas y reglas en capas

```
noisia  →  organización (cliente o agencia)  →  marca  →  estudio
```

- Cada capa es una revisión inmutable de `{ tokens?: ThemeTokens; rules: Rule[] }`. La de abajo hereda y sólo cambia lo que la de arriba permite (`locks`).
- `ThemeTokens` cubre paleta del tema «estudio», logo (`noisia` | `ninguno` | `AssetId` de marca blanca), co-marca, firma, imagen (estilo, número, sin fotos) y fondos. Los valores base salen de `packages/ui-tokens/tokens.json`.
- `Rule = { id; layer; text; example?; check: { kind: "gate" | "limit" | "prompt"; gate?: string; params? }; status }`. Las de `gate` y `limit` se comprueban; las de `prompt` van al texto que recibe el agente.
- El agente de configuración propone una diferencia sobre una capa, la muestra en 2 o 3 láminas de ejemplo y se aplica sólo con el clic de la persona.
- Al cerrar un estudio, el agente propone reglas desde `correccion.anotar`. Una persona las aprueba, edita o descarta. Revisión trimestral de contradicciones y reglas que nadie dispara.
- `study_theme_layers` (`0337_study_agent_sessions.sql:17-24`) se lee como capa inicial y se migra; no se escribe más.
- **Movimiento y estilo de gráfica** (E.2 5b) son tokens de `packages/ui-tokens/tokens.json`: claves planas porque `build.mjs` vuelve variables planas cada grupo: `motion.chart-*` (entrada, curva, escalonado, trazo, actualización), `motion.story-*` (entrada de texto, desplazamiento, salida, pausa), el grupo `plot` (grosor, curvas, radios, tamaños de letra de página y de historia) y el grupo `scene` (duración por escena). El tema de ECharts (página, exploraciones e historias) y las escenas de texto los leen de ahí; ninguno los copia a mano.

## 11. Privacidad y proyección por rol

**Nunca llegan al JSON, HTML, errores ni datos de hidratación del cliente:** muestra, embudo,
κ (`layer_stability`), cobertura interna, totales analizados o procesados (`cut.answered`,
`cut.mentions` frente al corpus, `share_of_corpus`, `discovery`, `query_bias`, `checks`), prompts,
costos (`spent_micro_usd`, `passes`), estimaciones, topes, ids de corrida, `RefId`, `QuoteId`,
nombres de herramienta o proveedor, ids de la base y la nota del equipo.

- La lista vive en un solo módulo, `infrastructure/db/study-book/forbidden.ts`, que usan las proyecciones de la base y la prueba `assertClientSafe` de Studio.
- **Equipo:** la especificación con `ref` y las compuertas.
- **Cliente:** sólo la página resuelta publicada: textos, cifras formateadas, filas con etiquetas visibles, bases en palabras y citas con red, fecha y liga, sin autor.
- La agrupación `consulta` y las herramientas 13 y 22 son sólo de equipo.
- `engagement_networks` dice qué redes reportan interacciones. No es cobertura interna y nunca lleva proporciones de lo procesado.

## 12. Modelos, topes y recibos

| Papel | Modelo | Dónde |
|---|---|---|
| Conversar y componer el estudio | Opus 5.5 | perfil `estudio` de Claude Platform |
| Revisor independiente | Sonnet 4.6 | API de mensajes, sin herramientas |
| Juicio del motor (R19) | Sonnet 4.6 | sin cambio |
| Agente de configuración | Sonnet 5.5 | API de mensajes, salida estructurada |
| Interpretar la petición humana | sin cambio (`study-intent.ts`) | |

- Nada de Opus para juicio.
- Cada llamada pagada lleva tope y recibo: turnos del agente con el presupuesto de sesión y el tope por estudio `NOISIA_STUDY_AGENT_CAP_MICRO_USD`; revisor con `NOISIA_STUDY_REVIEWER_CAP_MICRO_USD`; imágenes y logos con su propio tope.
- El tope automático pausa y Continuar reanuda en un clic.
- Los recibos van a `noisia_usage_events` y a Ajustes → Consumo. Nunca se muestran en la experiencia del equipo o del cliente ni en la hidratación.
- Hoy no hay emisor a PostHog en el código (`infrastructure/db/noisia-features.ts:125-135` sin llamadas). Esta ADR no lo agrega.

**Unidades de trabajo.** El servidor conduce la composición en turnos del mismo agente y la misma
sesión: plan; mapa de hallazgos; apertura y panorama; un turno por capítulo; cierre y método;
revisión; lista de historias; historias. Cada turno respeta `TOOL_CALLS = 32` (`managed-turn.ts:69`), guarda una
revisión y tiene clave idempotente `estudio:<id>:unidad:<nombre>:<intento>`. Un reintento retoma desde
la última revisión guardada. Al empezar cada unidad, el servidor anota su tiempo estimado contra el
presupuesto de 3 horas de corpus a estudio.

## 13. Interacciones y autonomía

Un estudio toma de 5 a 6 interacciones de la persona:
1. pedirlo o dar el brief;
2. aprobar el plan;
3. aprobar las tres frases;
4. revisar la página y pedir cambios;
5. aprobar la lista de historias;
6. publicar y compartir.

**Decisión del fundador (20-dic): el agente no se detiene.** 2, 3 y 5 no son paradas: por omisión
(`automatico`) el agente arma plan, tres frases, página e historias de corrido, y la persona (fundador o
Insights Manager) corrige al final. El interruptor `una_vez` existe en la capa Noisia sólo como opción. Publicar y compartir siguen la regla de una petición humana por operación de la
ADR 035. Las ediciones de la persona prevalecen sobre las del agente.

## 14. Enmiendas a la ADR 035

- **Modelo del perfil Estudio** (035:9): pasa de Sonnet 5.5 a Opus 5.5 y compone directamente, sin delegar. Redactor sigue inactivo; se retira cuando el auditor cierre esta ADR.
- **Receta fija** (`infrastructure/claude-platform/skills/noisia-estudio-xl`): se reescribe como composición libre con la biblioteca, el revisor de cifras y la vara. Las reglas del kit entran condensadas en habilidades; las que se comprueban viven como compuertas. Sustituye «los archivos del kit no se envían al agente» de `PLAN_AGENTE_ESTUDIO.md`.
- **Herramientas del perfil Estudio:** se agregan los catálogos de datos (7), estilo (8) y composición (9). `componer`, `titular`, `verbatims` y `versionar` dejan de usarse en estudios nuevos.
- **Mesa aislada** (035, «Análisis libre»): sigue sin red. Con el interruptor `NOISIA_STUDY_SANDBOX_DATA=mount` recibe sólo tablas ya proyectadas por `ref`. Lo calculado ahí no se publica sin una `ref`.
- **Resultado de herramienta con imagen:** `user.custom_tool_result` lleva bloques `image` sólo para `pagina.renderizar`, `historias.renderizar` y `exploracion.*`.

## 15. Consecuencias

- La plantilla (`writeEdition`, `draft()`, `compileStudy`) queda sólo para leer ediciones publicadas antes del cambio. Los estudios nuevos no llegan a ella con `NOISIA_STUDY_AGENT_ENABLED=true`. Se borra cuando ninguna edición publicada la necesite.
- La página viva deja de ser un `iframe` con HTML sellado (`UiPresentation.tsx:168-177`) y pasa a componentes de Studio. El `iframe` queda para el bloque `free`.
- `chart-runtime.ts` agrega el renderizador SVG y los tipos que faltan. El PPTX por captura funciona porque `pptx-capture.ts` ya maneja SVG en línea.
- Las historias viven en Studio (sección 6.5). No se crea `packages/stories` en este trabajo; `packages/motion` y el feed del sitio no se tocan. El marco del feed y el esquema quedan listos para extraerse si el sitio los adopta.
- El video queda fuera y no condiciona ningún contrato de esta ADR.
- Las decisiones abiertas del fundador y sus valores por omisión están en el ExecPlan `PLAN_AGENTE_ESTUDIOS.md`.

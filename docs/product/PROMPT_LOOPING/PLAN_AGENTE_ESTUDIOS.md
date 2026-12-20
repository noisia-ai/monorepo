# Agente de estudios: composición libre, página viva e historias

ExecPlan vivo. Se puede retomar el trabajo leyendo sólo este archivo, la ADR 036 y el código de
`origin/develop`. Lo mantiene el auditor; cada paquete de Codex actualiza Progreso y Sorpresas en su PR.

## Objetivo

Un estudio de Noisia lo compone un agente con el mismo modelo que usa el fundador en Claude Code
(Opus 5.5). Tiene acceso tipado a todo el corpus y al resultado del motor, una biblioteca de
componentes editoriales vivos y un render que puede mirar. El resultado es una página interactiva con
la calidad de los estudios hechos a mano que sirven de vara.

Este trabajo entrega tres artefactos:
1. la página viva de escritorio, de la que salen el PDF y el PPTX;
2. el estudio vivo en celular como historias, con las mismas gráficas de ECharts en variante 9:16;
3. las tarjetas de exploración.

El video no entra: es otro artefacto, con audio y dirección propios, y se diseña después.

El primer estudio del agente se mide con la lista de aceptación de abajo y contra el estudio hecho a
mano del mismo caso (80 % o más de coincidencia en la dirección de los hallazgos, una ronda de
cambios).

## Lo que ya existe y lo que falla

- El motor guarda casi todo en `signal-study-output-v1` (`services/workers/src/workers/signal-study-job.ts:739-866`): todos los motivos con impulso, freno, tensión, `by_month`, `by_channel`, capas, `listening_topics` y 6 citas por motivo. La salida también trae costos, κ, embudo y sesgo de consulta, así que nunca se entrega sin proyectar.
- La edición actual es una plantilla. `evidence.ts:41-97` corta a 2 capítulos. `author.ts:202-241` llena unas 15 frases. `document.ts:12-100` repite 15 layouts.
- El perfil `estudio` de Claude Platform (`infrastructure/claude-platform/agents/estudio.md`) es Sonnet 5.5. Está apagado en UAT y no tiene herramientas de datos.
- El resultado de una herramienta sólo viaja como texto (`apps/studio/src/lib/agent-tools/managed-transport.ts:196`). El SDK fijado (1.22.0) ya admite imágenes.
- `chart-runtime.ts` sólo registra el renderizador canvas (línea 22). El PPTX por captura no lee canvas y sí SVG (`study-preview/pptx-capture.ts`).
- `UiPresentation` no está en el registro ni en `index.ts`. Es un `iframe` con HTML sellado.
- `packages/ui-tokens` no es paquete de pnpm. `build.mjs` escribe `apps/studio/src/components/ui/tokens.css`; `UiChart` lee `tokens.json` por ruta relativa.
- `apps/website-next` y `packages/motion` existen sólo en `origin/main` (`d2e30e66`). `develop` no los tiene. Este trabajo no toca ninguno de los dos.
- `UiChart` ya carga el motor de gráficas diferido (`UiChart.tsx:319`).
- No hay emisor a PostHog. El consumo va a `noisia_usage_events` (0342).
- Migraciones: la más alta en `develop` es 0384. 0383 está en el PR #730. El agente usa 0385 a 0392; el pedido del motor, 0393 a 0396. Ningún número por debajo de la cabeza de `develop`.

## Paquetes

| Paquete | Qué entrega | Migraciones | Archivo de Codex |
|---|---|---|---|
| P0 Contratos | ADR 036, este plan, tipos y esquemas zod compartidos, esquema de historias con referencias, tokens de movimiento y de gráfica, prueba de privacidad | ninguna | `.data/codex/GOAL_AGENTE_ESTUDIOS_P0.md` |
| P1 Datos | herramientas 1, 2, 3, 5 a 8, 10, 12, 14, 23 y 24; `study_refs`; revisor de cifras; proyección por rol | 0385, 0386 | `GOAL_AGENTE_ESTUDIOS_P1.md` |
| P2a Página viva | componentes de C.4 y bloque de gráfica con 19 tipos sobre el sistema de Studio; modos `present`, `read` y `print`; variante `story` 9:16 con animación al activarse (primero barras, divergentes, línea y mapa de calor); imagen fija SVG del servidor; render sellado; compuertas de forma; PDF y PPTX desde la misma página | 0387 (sólo si hace falta) | `GOAL_AGENTE_ESTUDIOS_P2a.md` |
| P2b Historias | marco del feed y esquema en Studio, 13 escenas de texto, escena `chart` sobre la gráfica de P2a, reproductor de Studio, montaje activa/vecinas, render de escenas, compuertas de historias, prueba de rendimiento en WebKit a 390 | ninguna | `GOAL_AGENTE_ESTUDIOS_P2b.md` |
| P3 Agente | perfil `estudio` en Opus 5.5, herramientas de composición, render con imagen, compuertas como herramienta, revisor Sonnet 4.6, unidades de trabajo con tope y recibo, evaluador; reemplaza la plantilla en estudios nuevos | 0389, 0390 | `GOAL_AGENTE_ESTUDIOS_P3.md` |
| P4 Estilo | P4.1: tema por capas, reglas editables en Configuración, agente de configuración, `logo.buscar`, íconos, fondos e imagen (apagada sin proveedor). P4.2: vista previa en láminas y cosecha de reglas | 0391, 0392 | `GOAL_AGENTE_ESTUDIOS_P4.md` |
| R19 Motor | motivo × marca, motivos en las dos direcciones, dirección por tópico, autor y país en citas, citas por país, prueba de capa | 0393 a 0396 | `.data/auditor/agente-estudios/PEDIDO_R19.md` |
| P5 Integración | ruta real de historias (`…/studies/online/historias/<n>`), historias por omisión en celular y «Ver en historias» en escritorio, encender en UAT, corrida real, revisión en un teléfono de gama media y aceptación | ninguna | lo escribe el auditor al cerrar P3 |

**Fuera del primer corte:**
- herramientas de las fases 3 a 6 que no dependen de R19 (11, 13, 15 a 22);
- la variante 9:16 de los tipos de gráfica que P2a no alcance (H.6 paso 5); mientras tanto, la validación de historia los rechaza con una alternativa;
- extraer el marco del feed y el esquema a `packages/stories`, sólo si el sitio los adopta.

**Fuera de este trabajo:** el video, en cualquier forma: MP4, render por cuadro, Remotion, ffmpeg o
worker de video. `packages/motion` y el feed del sitio no se tocan. 0388 queda libre.

## Grafo de dependencias

```
P0 ──┬── P1 ──────────────────┐
     ├── P2a ── (gráfica) ────┼── P3 ── P5
     │            └──── P2b.2 ┘ (escena chart; no bloquea P3)
     ├── P2b.1 ·············· (marco, escenas de texto, reproductor; no bloquea P3)
     └── P4.1 ··············· (no bloquea P3; P3 usa el tema de P0 si P4 no ha llegado)
P2a + P3 ── P4.2 (vista previa en láminas y cosecha de reglas)
R19 (en paralelo, sin depender de P0) ── herramientas 4 y 9 en una entrega posterior de P1
```

- P1, P2a, P2b.1 y P4 salen de la cabeza de `develop` con P0 fusionado y trabajan en paralelo.
- P2b.2 (la escena `chart`) sale de la cabeza con el PR de gráficas de P2a fusionado, porque envuelve `UiStudyChart` en su variante `story`.
- Las herramientas `historias.*` de P3 usan el render y las compuertas de P2b.1. Si P2b.1 no está fusionado cuando P3 cierra, quedan con `available: false` y la página no espera.
- La imagen fija de cada gráfica de historia (`poster`) la genera P3 con `poster.ts` de P2a al resolver y al publicar; P1 resuelve sin imagen.
- P3 sale de la cabeza con P1 y P2a fusionados. Si P4 ya está, usa `estilo.tema` y `logo.buscar`; si no, el tema base de P0 y logos en texto.
- R19 trabaja en su línea. Cuando su salida traiga `subjects` y `topic_direction`, una entrega corta de P1 expone 4 y 9.

## Hitos

1. **P0 fusionado** (2 a 3 h de Codex). Contratos compilados y probados con datos sintéticos.
2. **P1, P2a, P2b.1 y P4 en revisión** (un día de Codex cada uno, en paralelo). El auditor revisa por orden: P1, P2a, P4, P2b. P2b.2 entra cuando la gráfica de P2a está fusionada.
3. **P3 fusionado.** El evaluador simulado pasa en CI. El auditor aplica 0385 a 0392 en UAT, ejecuta `scripts/claude-platform/apply.sh --yes` y fija las variables.
4. **Primera corrida real en UAT** sobre un estudio ya medido, con tope, recibo y la lista de aceptación completa.
5. **P5 y aceptación del fundador.** Recién entonces el cambio entra a la promoción a producción. La fecha de promoción la fija el fundador; este plan no la promete.

**Corte mínimo para un estudio en producción:** P0, P1, P2a y P3, con el tema de P0 y logos en texto.
P2b y P4 pueden llegar después sin bloquear.

## Archivos compartidos y cómo se tocan

P0 es el único que toca estos archivos antes de los paralelos. Después, cada paquete se limita a su
ámbito y a estas reglas:

| Archivo | Regla |
|---|---|
| `apps/studio/package.json` (`test`) | P0 cambia `src/lib/study-preview/*.test.ts` por `src/lib/study-*/*.test.ts`. Las pruebas nuevas son `.test.ts` dentro de una carpeta `src/lib/study-*` (las de interfaz usan `createElement`, sin JSX). Nadie más edita la línea |
| `infrastructure/db/package.json` (`test`) | P0 agrega `study-book/*.test.ts`. Los módulos nuevos de la base van en `infrastructure/db/study-book/` con prefijo por paquete: `data-` (P1), `composition-` (P3), `style-` (P4) |
| `pnpm-lock.yaml`, `apps/studio/next.config.mjs` | nadie en este trabajo. Una dependencia nueva se pide al auditor en PROGRESO |
| `apps/studio/messages/{en-US,es-MX}.json` | P0 crea los espacios `StudyPage` (P2a), `StudyStories` (P2b), `StudyAgent` (P3) y `StudyStyle` (P4), separados por secciones existentes. Las piezas de galería: P2a al principio de `UiSystem.pieces`, P2b al final |
| `apps/studio/src/i18n/reader-keys.json` | cada paquete agrega sólo claves de su espacio, en orden |
| `apps/studio/src/components/ui/index.ts`, `UiGallery.tsx`, `registry.json` | P0 deja dos marcas separadas: `study` (P2a) y `stories` (P2b) |
| `apps/studio/src/components/ui/UiStudyChart.tsx`, `apps/studio/src/lib/study-page/options.ts` | sólo P2a, también la variante `story`. P2b envuelve la pieza y no la edita; lo que le falte lo pide en PROGRESO |
| `apps/studio/src/lib/study-stories/schema.ts` | P0 lo crea. P2b sólo agrega; un cambio de contrato se pide al auditor |
| `infrastructure/claude-platform/**`, `scripts/claude-platform/apply.sh`, `agent-tools/managed-transport.ts`, `managed-turn.ts`, `platform.test.ts` | sólo P3 |
| `packages/ui-tokens/**` | sólo P0. P4 sobrescribe valores en tiempo de ejecución por capas; no edita `tokens.json` |
| `apps/studio/src/lib/study-style/index.ts` | P0 lo crea con implementaciones vacías (`styleTools`, `ruleGates`, `loadStudyTheme`, `studyRules`); P3 lo importa; P4 llena las implementaciones sin cambiar firmas |
| `infrastructure/db/study-agent.ts` | sólo P4 (lee capas nuevas, retira `saveStudyTheme`). Los módulos nuevos de la base van en `infrastructure/db/study-book/`, no en una carpeta `study-agent/`, para no chocar con ese archivo |
| `apps/studio/src/app/(app-brand)/brands/[slug]/studies/online/page.tsx`, `components/OnlineStudy.tsx` | sólo P3. P2b pinta en su galería `/ui/study-stories`; la ruta real de historias y las ligas entre página e historias entran en P5 |

## Aceptación (se usa en la corrida real y en el evaluador)

**Proceso**
- [ ] Plan (preguntas → capítulos → datos → fuentes) aprobado una vez antes de componer.
- [ ] Mapa de hallazgos con las tres frases; cada afirmación con su `ref`.
- [ ] El agente leyó menciones antes de cerrar los motivos; hay motivos en las dos direcciones.
- [ ] Cada pregunta del brief tiene su capítulo o se declara vacía en las tres frases y en el método.
- [ ] Cada lámina se renderizó y se miró; las compuertas pasaron antes de mostrarla.
- [ ] Hubo revisión del revisor independiente antes de la persona (si está encendido).
- [ ] De corpus listo a estudio publicado en 3 horas o menos, con revisión.

**Contra la vara**
- [ ] Portada con la pregunta en lenguaje de persona y foto de gente real en el momento.
- [ ] Índice con foto, pregunta y página por capítulo.
- [ ] Las respuestas antes del detalle: una fila por pregunta, cifra y página.
- [ ] Todo a la vez: panorama (total con etiqueta literal, marcas, red, mes, fuentes), todos los temas con su curva, matriz motivo × marca con saldo (cuando R19 la mida).
- [ ] El marco explicado en humano, con citas por capa.
- [ ] Un capítulo por pregunta, con divisor (foto, pregunta, dos cifras).
- [ ] Cada hallazgo con su cifra, de qué está hecho, cómo se ve en la vida real y citas con red, fecha y liga.
- [ ] Al menos dos fuentes además de la conversación (cuando existan sus herramientas).
- [ ] Competidores con su logo, si el brief los nombra.
- [ ] Recomendaciones de marketing con precedente o «terreno libre».
- [ ] Método client-safe y cierre con la respuesta en una frase, firmado.

**Por lámina**
- [ ] Título de datos en lámina de datos y de hallazgo en lámina con hallazgo. Una cláusula, sin dos puntos a media frase, sin antítesis.
- [ ] Sin eyebrow en el cuerpo ni el sujeto del brief pegado al título.
- [ ] Pie con la base en palabras donde hay dato.
- [ ] Todas las cifras por `ref`, con su sujeto y formato del mercado. Ninguna de muestra, analizadas, κ ni embudo. Meses en palabras.
- [ ] Un color, un uso. Marca cliente distinguida. Rojo sólo para desmotiva o alerta.
- [ ] Nada cortado, encimado, vacío ni desalineado, medido en el render.
- [ ] Ninguna frase repetida; ninguna etiqueta que contradiga su contenido.
- [ ] Vocabulario de proceso sólo en método; sin nombres de herramientas.
- [ ] Citas reales del mercado, con red, fecha y liga, elegidas porque cuentan el hallazgo.
- [ ] Íconos y logos reales, todos o ninguno por lámina.
- [ ] Curvas suaves, barras redondeadas arriba, la gráfica llena su caja, año sólo donde cambia.

**Página viva y exportaciones**
- [ ] Teclado, clic y deslizar; transiciones que no estorban.
- [ ] Hover con cifra y base; ningún id interno en un hover.
- [ ] En celular, «Ver el estudio completo» se lee completo, sin desbordes, en Chromium y WebKit a 390.
- [ ] PDF y PPTX de la misma página, mismo número de láminas, sin recortes. PPTX contra PDF con diferencia de píxeles ≤ 2 % (`scripts/journey/presentation.mjs:176`).

**Historias** (H.7)
- [ ] De 6 a 8 historias de 3 a 5 escenas, en el orden de la ADR 036 §6.1.
- [ ] La lista de historias se aprobó antes de componerlas.
- [ ] Cada capítulo con insight, prueba, voz y frase para el creativo.
- [ ] Una cifra por pantalla con su base; la base completa una vez, en la apertura.
- [ ] Ninguna cifra o cita que no esté en la página.
- [ ] Las gráficas son las de ECharts en variante 9:16, dentro de los límites móviles, con letra grande y pocas etiquetas.
- [ ] Las gráficas se animan al entrar, responden al toque y, donde aplica, abren sus menciones.
- [ ] Sólo la historia activa monta gráficas vivas; las vecinas muestran su imagen fija; se liberan al salir. El reproductor no se traba en un teléfono de gama media (prueba de WebKit a 390 en CI y revisión del auditor en un teléfono en UAT).
- [ ] Con movimiento reducido, todo aparece en su estado final y sigue siendo interactivo.
- [ ] Nada encimado ni cortado en ninguna escena, medido en el render.
- [ ] «Ver en el estudio» lleva a la lámina correcta; Atrás regresa a la historia anterior; índice y regreso funcionan; la última historia cierra, sin bucle.

**Contra el estudio a mano del mismo caso**
- [ ] Dirección de cada hallazgo igual en 80 % o más (`scripts/eval/study-books/compare.py`, con copias privadas fuera del repo).
- [ ] Los capítulos contestan las mismas preguntas.
- [ ] Lo que tenía el estudio a mano y no el del agente, con su causa: dato, fuente, componente o juicio.
- [ ] La persona lo aprueba en una ronda de cambios.

## Decisiones pendientes del fundador

Cada una está construida como interruptor. El valor por omisión es el recomendado.

1. **Red y datos en la mesa aislada.** Por omisión, sin red. Los datos sólo por nuestras herramientas. Logos e imágenes sólo por las herramientas de estilo, que corren en el servidor. Interruptor `NOISIA_STUDY_SANDBOX_DATA` ∈ {`off`, `mount`}; `mount` copia a la mesa sólo tablas ya proyectadas por `ref`, y nada calculado ahí se publica sin una `ref`. Primer corte: `off`.
2. **Revisor independiente (Sonnet 4.6).** Por omisión, sí. `NOISIA_STUDY_REVIEWER_ENABLED=true`. Un hallazgo alto sin resolver impide publicar salvo descarte firmado por el equipo.
3. **Regla de cierre** (definición E.3, «Cierre: recomendaciones + cierre claro, o conclusiones»). Por omisión, recomendaciones con precedente o «terreno libre», y cierre con la respuesta en una frase y firma. Regla en la capa Noisia, editable por organización. Incluye qué pasa con los bloques `free` al cerrar: por omisión se permiten si pasan las compuertas, y cada uso entra a la cosecha.
4. **Qué fuentes extra van primero.** Por omisión, búsquedas (18) y luego reseñas (19). Después contexto (22), anuncios (20) y respuestas de asistentes (21). Regla «fuentes por omisión» en la capa Noisia.
5. **Aprobaciones dentro del estudio. DECIDIDA (fundador, 20-dic):** el agente no se detiene. Plan, tres frases y lista de historias pasan solos (`automatico`); el fundador o el Insights Manager corrige al final. `una_vez` queda sólo como opción de la capa.
6. **Exploraciones y cambios de cliente después de publicar.** Por omisión, en el primer corte sólo el equipo agrega, quita o edita bloques. El cliente con permiso ve las exploraciones guardadas. Abrirlo al cliente es una decisión aparte.
7. **Dónde vive el feed de historias.** El fundador permitió que Studio empiece con su copia y pidió la opción de menor riesgo. Por omisión, copia propia en Studio (ADR 036 §6.5), sin `packages/stories` en este trabajo y con el marco y el esquema listos para extraerse. Se cambia a paquete compartido si el sitio decide adoptarlo.
8. **Proveedor de imágenes. DECIDIDA (fundador, 20-dic):** la API de imágenes de OpenAI de la cuenta de Noisia, la misma que usa Pitch Kit, con sus piezas de prompt y estilo. `imagen.generar` encendida por omisión en portada, divisores y `cover`, con tope y recibo. El auditor fija la llave en las variables de UAT; nunca en el repo.

## Progreso

- [x] 20 dic. Definición del agente leída completa (C a H). Código de `develop` en `4fb777b2` leído para datos, plataforma, edición, sistema de interfaz y migraciones. Borrador de ADR 036, este plan, metas P0 a P4 y pedido a R19 escritos en `.data/`.
- [x] 20 dic. Aplicada la corrección del fundador sobre historias (H final): sin video, gráficas de ECharts en 9:16, montaje sólo de la activa, copia propia en Studio.
- [x] 20 dic. P0 en revisión.
- [x] P0 fusionado en develop en 17fc1705a (#793).
- [x] P2a · Gráfica compartida, variantes móviles y SVG del servidor con muestras sintéticas. La página viva y las exportaciones siguen en las dos entregas siguientes.
- [x] P2a · Primera entrega en #794. Las tres tandas de componentes ya tienen vista de lectura, presentación e impresión. Galería privada en /ui/study-page. Queda conectar la captura sellada.
- [x] P2a · Página en #798 sobre #794. El tercer cambio comparte el mismo árbol de React entre el render sin red, el PDF y el PPTX editable. La comparación de las doce láminas se ejecuta con `STUDY_PIXEL_CHECK=1 node --test scripts/study-browser/page.mjs` con LibreOffice y Poppler disponibles.
- [x] 20 dic. P2a · #799 integrado en c15b11f0b. Puntos 18 a 24 de la revisión de exportación reproducidos desde 12218242a y corregidos. Las regresiones están en study-page y scripts/study-browser/page.mjs.
- [x] 20 dic. P2a · Puntos 12 a 17 de #798 reproducidos desde 32d6b2340. Se corrigieron la carga de imágenes, el aislamiento de errores, la validación de HTML, el vínculo con la evidencia, el teclado y la impresión. Ver las pruebas del lector en study-page y scripts/study-browser.
- [ ] P1, P2a, P2b y P4 en revisión.
- [ ] P3 fusionado; migraciones 0385 a 0392 aplicadas en UAT; perfil `estudio` en Opus publicado con `apply.sh --yes`.
- [ ] Primera corrida real en UAT con recibo.
- [ ] P5 y aceptación del fundador.

## Sorpresas y descubrimientos

- P2a · Los logos de marca ya se descargaban y aprobaban en el servidor, pero la composición sólo buscaba identificadores del borrador. Faltaban los del tema. Además, el lector sellado no acepta el SVG guardado.

- P2a · El recorrido del PPTX convertía descripciones ocultas con clip-path en texto editable. El recorte del dominio de un correo también dejaba expuesto el nombre local. Se comprueban el XML de la lámina y la etiqueta original antes de pintar.

- P2a · La revisión de #794 encontró que al recortar las barras, la vista sumaba las medidas restantes sin conocer su unidad ni su formato. El total de la dona tenía el mismo problema. La vista ahora conserva únicamente el valor ya resuelto del grupo y suprime el total inferido. En el recorrido de #798, la secuencia USD7 aparecía por azar en el diccionario comprimido de inglés. Se comprobó la ausencia de importes en el contenido descomprimido. Los controles ahora nombran la lámina a la que llevan.

- P2a · Cuando LibreOffice sustituyó Product Sans, la lámina de cierre cambió un 2,143 %. El comparador ahora señala las fuentes de Studio a Fontconfig y mide cada par de páginas con la misma función que el recorrido de presentaciones. El máximo bajó a 0,892 %. Las etiquetas de meses, los íconos en citas y el contraste de celdas se corrigieron a partir de las mediciones del DOM.

- P2a · Una lámina puede caber completa y aun así solapar un rótulo dentro del SVG. Se corrigieron el espacio de las cifras negativas y las etiquetas del pastel. La prueba de lectura a 390 mide también los textos dentro de cada gráfica.

- P2a · El archivo de México del kit guarda trazados ya proyectados. El registro de ECharts conserva los polígonos de cada isla y los centros. La tabla de Studio admite siete columnas. Para ocho, la continuación repite el encabezado de fila.

- P0. El contrato fija los límites móviles y los del sitio para seis escenas. Los límites adicionales de composición son provisionales hasta medir el render en P2a y P2b.

- `apps/website-next` y `packages/motion` no existen en `develop`. El feed del sitio sirve de referencia de lógica y de límites de escena, leído con `git show origin/main:`.
- La imagen de prueba `apps/studio/Dockerfile.mfp-dev-test:7-14` y su `.dockerignore:34-49` copian los paquetes del espacio de trabajo uno por uno. Un paquete nuevo del que dependa Studio la rompería; es una de las razones de la copia propia.
- La salida del motor mezcla datos publicables con costos (`spent_micro_usd`, `passes`), κ (`layer_stability`), embudo (`discovery`, `cut.answered`) y sesgo (`query_bias`). Sólo se sirve por lista blanca.
- Las 6 citas por motivo son las primeras por id de raíz, no las mejores (`signal-study-job.ts:772-776`). Va en el pedido a R19.
- `getSignalStudyV1` no comprueba espacio de trabajo y los lectores de ejes y membresías escriben. Las herramientas no los usan sin una comprobación previa.
- Los lectores `/series` y `/breakdowns` hacen SQL en `apps/studio/src/lib/data-os/signal-workspace-serving.ts`, no en `@noisia/db`. `queryMonitoring` es sólo para usuarios internos y no agrupa por red. P1 escribe lectores nuevos en la base.
- `develop` ya tiene un clip de video del estudio: `UiStudyVideo` y el estado `clip` en `OnlineStudy.tsx:15,40-60`, `study-preview/delivery.ts:108-113` y `infrastructure/db/study-publication.ts:9-10,92,121`. Con el video fuera, P3 lo esconde en estudios del agente y no lo extiende. No se borra (decisión del 20-dic): se revisa cuando se diseñe el video.
- `infrastructure/db/study-agent.ts` ya existe como módulo. Los módulos nuevos van en `infrastructure/db/study-book/` para no confundir `@noisia/db/study-agent` con una carpeta.
- El repo no tenía proveedor de imágenes; el fundador decidió la API de OpenAI que ya usa Pitch Kit (decisión 8).
- `TOOL_CALLS = 32` por turno. Un estudio largo no cabe en un turno; el servidor lo conduce por unidades.
- El registro de piezas sólo admite archivos planos en `src/components/ui/` (`apps/studio/registry.mjs:9`).
- El kit en `develop` tiene 26 fragmentos; en `main`, 40, más `VIDEO.md`, `HUMAN_SIGNALS.md` y la geografía de estados. Los paquetes leen el kit de `origin/main` con `git show`.

## Registro de decisiones

- P2a · El punto 12 de #798 requiere una cabecera de respuesta. Se limita el cambio compartido en next.config.mjs al lector y la galería. El filtro y la CSP comparten el origen https://assets.noisia.ai. Los SVG aprobados se convierten a PNG sin red. No se añaden paquetes.

- P2a · Dos navegadores por proceso, con 15 segundos para iniciar y 60 para renderizar. La galería en producción conserva lectura y presentación. Su vista de impresión requiere `NOISIA_STUDY_GALLERY_RENDER=1` sólo en instalaciones que incluyan las fuentes y tsx. El trabajador limita la memoria y conserva los fallos por variante durante 15 segundos.

- P2a · Tras la revisión de #798, la lectura viva monta hasta doce láminas por página, el tamaño del ejemplo de referencia. Conserva la numeración y el ancla al cambiar de página. Los documentos sellados mantienen la selección completa. El bloque libre conserva las referencias de caracteres en los nodos de texto para que el navegador las interprete una sola vez.

- P2a · Según la revisión del auditor en #799, las correcciones de gráfica van en ese PR. Las filas pequeñas se proyectan antes de validar la superficie. Sin una referencia del grupo se muestra un guion. El detalle conserva el índice original y se abre con el botón en dispositivos táctiles. Los lectores ven un estado vacío si falta una fecha válida. El agente recibe el hallazgo.

- P2a · El documento acepta imágenes rasterizadas ya incrustadas y falla si queda una URL de recurso por resolver. La galería de equipo ejecuta React DOM en Node fuera del grafo de React Server Components, con ejemplos fijos y sin credenciales. El PDF y el PPTX se crean en Chromium sin red. No hay persistencia nueva ni se usa 0387.

- P2a · La galería exige cuenta del equipo y carga sólo datos sintéticos. Los bloques reutilizan las piezas de Studio. El HTML libre se reconstruye con una lista cerrada, el navegador lo aísla y el documento sellado conserva el texto editable.

- P2a · La posición de la fila antes de ordenar identifica el grupo de menciones. La fila de otros no toma el permiso de un grupo individual. El servidor comprueba mercado y procedencia con la tabla original. La vista resuelta vuelve a revisar el tamaño, la codificación y los textos visibles.

- 20 dic. Opus 5.5 en el perfil `estudio`, que conversa y compone. Sin perfil compositor separado: la persona habla con el mismo agente que arma, como en Claude Code, y se evita el traspaso de contexto. Redactor sigue inactivo.
- 20 dic. Revisor y juicio en Sonnet 4.6. El agente de configuración en Sonnet 5.5, porque conversa y no juzga.
- 20 dic. Un documento por revisión con todas las capas, revisiones lineales que sólo se agregan. Así una `ref` que cambia y una lámina editada se ven en página e historias a la vez.
- 20 dic. Las cifras viven en `study_refs` con instantánea proyectada; la página resuelta se arma de ahí. Al publicar se vuelve a ejecutar.
- 20 dic. Render del agente y exportaciones desde un documento sellado: React y ECharts en el servidor, SVG, sin red. La página viva en el navegador usa los mismos componentes con ECharts interactivo.
- 20 dic. ~~Historias con SVG por cuadro, no ECharts.~~ Revocada el mismo día por el fundador: las gráficas de las historias son las de ECharts del catálogo de la página, en variante 9:16, con animación nativa al activarse la escena. Sólo la historia activa monta instancias; las vecinas muestran una imagen fija SVG del servidor.
- 20 dic. El video sale de este trabajo (fundador): nada de MP4, render por cuadro, Remotion, ffmpeg ni worker de video, y ninguna regla de historias se diseña pensando en él. El guion Human Signals compartido con video se reemplaza por la lista de historias, que se aprueba como parte del estudio.
- 20 dic. ~~Paquete compartido `packages/stories`.~~ Reemplazado por una copia propia en Studio (ADR 036 §6.5): sin paquete nuevo en el armado antes de producción, escenas dentro del sistema de diseño de Studio, y la escena `chart` envuelve `UiStudyChart` de todos modos. El marco y el esquema sólo importan `react` y `zod` para que extraerlos sea mecánico.
- 20 dic. El agente de configuración es una llamada con salida estructurada, no un perfil de plataforma, para que P4 no toque la configuración de Claude Platform en paralelo con P3.
- 20 dic. Las piezas nuevas son archivos planos `UiStudy*.tsx` y `UiStory*.tsx` en `src/components/ui/`, por la regla del registro.
- 20 dic. `packages/motion` y el feed del sitio no se tocan en este trabajo. 0388 queda libre.

- 20 dic. Fundador: el agente no se detiene a pedir aprobación (decisión 5 → `automatico`); fotos con la API de OpenAI de Pitch Kit (decisión 8); el clip de video viejo se esconde, no se borra. Decisión 6 queda en su valor por omisión (sólo el equipo edita).

## Resultado y retrospectiva

- P2a · La revisión de #798 reprodujo trece fallos en Node, cuatro en Chromium y uno en la cabecera HTTP. Pasaron las regresiones locales, incluida la conservación de la segunda columna cuando falla la primera. La mayor diferencia visual entre PDF y PPTX en las doce láminas sintéticas fue 0,892 %.

P2a · En la revisión de exportación, Chromium y WebKit recuperaron la gráfica al reintentar la carga. El PPTX omitió las descripciones visualmente ocultas y conservó el subtítulo visible. El máximo frente al PDF siguió en 0,892 % por lámina.

P2a · El auditor integró #794 en 008c568d4. #798 y #799 completan la página y la exportación. Las pruebas de la revisión cubren también la separación entre toque y apertura, el redimensionamiento, la reactivación del KPI, las referencias por fecha y la detección de observaciones repetidas.

P2a · Chromium y WebKit midieron en verde los once controles de forma en lectura e impresión, tanto para las doce láminas de P0 como para las cuarenta muestras. En dos corridas locales el documento de veinte láminas, con arranque de Chromium, validación y capturas a 1280, tardó 1,98 y 2,05 segundos. El PDF y el PPTX contienen las mismas doce láminas con sus títulos y texto editable en la presentación.

La biblioteca se recorrió con 40 ejemplos sintéticos en ambos idiomas y tres modos. La prueba de navegador recorre las doce láminas de referencia y abre la biblioteca a 1440 y 390 en los dos motores.

P2a · Los 19 tipos producen SVG con el conjunto sintético. Barras, divergentes, línea y mapa de calor se comprobaron a 390 y 1440 en Chromium y WebKit, incluida la entrada al reactivarse y la preferencia de movimiento reducido.

Pendiente. Al cerrar P5: qué pidió la persona en la ronda de cambios, qué compuertas faltaron, qué
componentes se inventaron como `free`, el tiempo real por unidad contra el presupuesto de 3 horas y la
coincidencia con el estudio a mano.

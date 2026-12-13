# 83 · Global en el alta y país en Signal

**Propuesta para R18 y R19 · 12 de diciembre de 2026 · `779dd3fb`.** Escribir el nombre basta para iniciar el alta. La ficha muestra **Global** hasta que la persona seleccione mercados. La investigación puede sugerir dónde opera la marca, con fuentes. Esas sugerencias no cambian su selección. El país de cada mención sigue siendo un dato. En Signal sólo se filtra al elegirlo.

El cambio atraviesa el plan de adquisición, la generación de contexto, contratos SQL y los workers. Hoy un alta que sólo relajara la validación podría guardar una sede equivocada y fallar al preparar contexto. La propuesta queda para implementación coordinada. Este documento no cambia código ni esquema.

## Tanda 3 · Studio

El alta clásica y la edición usan Global como opción explícita. La lista vacía conserva el alcance sin restricción. En el chat, dejar la selección vacía o borrar el último país equivale a Global y la ayuda lo indica en ambos idiomas. La pantalla de conversación queda a cargo de R18 para incorporar también el atajo de un solo toque. La sede de una organización nueva y el país de una semilla no se deducen del mercado.

La sede admite limpieza explícita. La zona horaria mantiene su valor anterior porque define los cortes diarios. En adquisición, Studio explica la limitación en lugar de enviar un brief que el contrato actual rechaza. R19 debe admitir la lista vacía tanto en la ruta del brief como en su servicio antes de retirar el aviso.

El inventario inferior refleja el corte anterior. Siguen pendientes para R19 los contratos SQL de autoridad e herencia, la generación semántica, la adquisición, los workers y las pruebas de compatibilidad de los apartados 1, 2, 4 y 5 del plan. No inferir de un alta exitosa que una corrida global ya esté soportada. Conservar el país histórico y no lanzar un proceso pagado para comprobarlo.

## Contrato recomendado

| Lugar | Global | Al elegir países |
|---|---|---|
| Alta y edición | `countries: []`. En creación, ausencia de la propiedad equivale a Global. En PATCH, omitir conserva el valor previo y enviar `[]` lo limpia | Lista de códigos ISO alfa-2 válidos, únicos y en mayúsculas. Mantener el orden estable para no invalidar versiones sin motivo |
| Conversación | Distinguir valor por omisión, sugerencia y elección humana de Global. Una lista vaciada a mano queda protegida frente a futuras propuestas | Guardar el origen de la elección. La persona puede volver a Global con una acción |
| Base y ficha | Escribir el arreglo vacío en marca, perfil y documentos derivados. Leer `null` histórico como alcance indefinido sin imponer un filtro | Conservar códigos reales. Nunca sustituir automáticamente un `MX` guardado, pues pudo ser una elección auténtica |
| Organización y semillas | Sede y país de semilla ausentes se escriben como `NULL` explícito. Conservar datos independientes ya conocidos | El primer mercado no acredita la sede de la empresa ni la de un competidor |
| Plan y consultas a fuentes | `market: null`, `countries: []`, consulta abierta. La geografía no se inserta como cláusula ni como término | Mercados como contexto para proponer lenguaje. Cualquier restricción de una fuente requiere una elección propia en ese flujo |
| Idioma y tiempo | Idioma del contenido definido por el brief o la preferencia editorial. Interfaz `en-US` por omisión, también `es-MX`. Zona del workspace o del navegador y, en su ausencia, `UTC` | Un idioma regional no crea un mercado. Un mercado tampoco decide por sí solo idioma, zona o moneda |
| Signal | Omitir `country` en la URL y el filtro de países en la lectura. Incluir también menciones sin ubicación | `country=CL` ilustra una elección. `country=none` selecciona sólo ubicación desconocida y se representa internamente con `[""]`. Al limpiar, quitar el parámetro |
| Estudio | Omitir mercado solicitado. Sin mercados de marca, conservar todo el universo permitido | En la plantilla vigente el mercado de marca sólo etiqueta. Sólo la selección expresa del estudio recorta el universo. Preservar cortes de estudios anteriores |

No guardar `GLOBAL`, `ZZ`, `XX`, `*`, una cadena vacía ni la lista de todos los países como mercado. El estado de elegir Global es mutuamente excluyente con marcar países. Mantener validación de códigos y límites de longitud. Las restricciones por organización, fuente, licencia, vigencia, retención y relevancia siguen aplicándose.

## Inventario de consumidores

Barrido estático de `countries` sin distinguir mayúsculas, incluidos nombres compuestos y alias, en Studio, workers, base, motor, paquetes compartidos y scripts de producto. Se siguieron además `market`, `markets`, `geo_focus`, `hq_country`, parámetros singulares y valores por omisión. Las referencias son del corte indicado. Se separan usos en ejecución de tipos, comentarios, ejemplos y datos de prueba. No se infiere tráfico de producción. Las rutas parten de la raíz del repositorio.

### Alta, edición, investigación y persistencia

| Consumidor y líneas | Uso actual o ajuste necesario |
|---|---|
| `apps/studio/src/lib/validation/brand.ts:49` y 71 | Alta y edición exigen mínimo uno y aplican MX al omitir. Las líneas 54, 85 y 133 tienen otros valores predeterminados de zona y cobertura. |
| `apps/studio/src/components/brands/BrandOsForm.tsx:85` y 133, 275, 311, 392 | Formulario inicial con MX. Usa la selección para investigar y crear, e incorpora sugerencias. |
| `apps/studio/src/components/brands/BrandEditForm.tsx:68` y 100, 138, 329 | Edita mercados y usa el primero o MX al crear una organización. |
| `apps/studio/src/components/onboarding/OnboardingConversation.tsx:139` y 234 | Presentación y envío de la lista en la conversación. |
| `apps/studio/src/lib/onboarding/field-catalog.ts:63` | El catálogo declara obligatorio el campo. |
| `apps/studio/src/lib/onboarding/sheet-values.ts:60` y 64 | Normaliza códigos y convierte lista vacía en nulo. Debe conservar una limpieza explícita. |
| `apps/studio/src/lib/onboarding/brand-payload.ts:28` | Construye la lista del alta a partir del borrador. |
| `apps/studio/src/lib/engagements/transcript-to-intake.ts:37` y 168, 179 | Extrae países sugeridos del material, con sus propios límites. |
| `apps/studio/src/lib/data-os/brand-research.ts:22` y 29, 122, 238, 262 | Investigación exige entre uno y doce países y compone texto por mercado. Admitir el nombre sin dato territorial. |
| `apps/studio/src/lib/data-os/brand-creation-idempotency.ts:31` | La lista participa en la huella para impedir duplicados. Normalizar antes de sellar. |
| `apps/studio/src/lib/data-os/brand-creation-service.ts:131` y 168, 245, 268, 482, 710, 752, 781, 806, 836 | Guarda países, infiere sede y dos semillas con MX, compara reintentos y propaga la lista al perfil, activo, brief y términos. |
| `apps/studio/src/app/api/brands/[id]/route.ts:87` y 145, 206 | Actualiza la marca y reconstruye derivados. |
| `apps/studio/src/app/api/brands/[id]/competitors/route.ts:51` | La semilla de un competidor hereda el primer país o MX. |
| `apps/studio/src/lib/data/brands.ts:38` | Lee el arreglo de la marca para Studio. |
| `apps/studio/src/lib/data-os/field-specs.ts:218` y 230, 240 | Produce un término por país y metadatos. Global produce cero términos de país. |
| `apps/studio/src/lib/data-os/brand-automatic-knowledge-server.ts:16` | Lee países de la marca para el conocimiento automático. |
| `apps/studio/src/lib/data-os/brand-automatic-knowledge.ts:19` | Redacta los mercados. Evitar dejar una etiqueta con texto vacío. |
| `infrastructure/db/schema/index.ts:27` y 36, 110, 154 | Drizzle conserva MX para la sede y la marca. La semilla admite nulo. |
| `infrastructure/db/migrations/0000_concerned_nextwave.sql:41` y 129 | El SQL original fija los valores de marca y sede. Conservar la migración histórica. |

### Plan, fuentes, corpus e idioma

| Consumidor y líneas | Uso actual o ajuste necesario |
|---|---|
| `apps/studio/src/app/api/data-os/signal/[workspaceId]/acquisition-plan/brief/route.ts:22` y 23 | El mercado admite nulo. La lista de países exige uno como mínimo. |
| `apps/studio/src/components/admin/AcquisitionPlanManager.tsx:496` y 975, 982, 983, 1109 | Construye el envío, elige el primer mercado y muestra mercados y observaciones del lote. |
| `apps/studio/src/lib/data-os/signal-acquisition-brief-management.ts:87` y 120, 122, 127, 133, 198, 202, 209 | Restringe opciones a la marca y descarta listas vacías. Deduce idiomas y primer mercado. Mantener un idioma válido aunque la lista esté vacía. |
| `apps/studio/src/lib/data-os/signal-acquisition-query-composer.ts:419` y 503, 516 | Lee los países para el sujeto. El arreglo vacío de la rama bloqueada no demuestra que el plan se pueda guardar. |
| `infrastructure/db/migrations/0085_signal_workspace_query_composer.sql:23` | El contrato del brief en SQL verifica el tipo de arreglo. |
| `apps/studio/src/lib/data-os/workspace-async-import.ts:698` y 744, 814, 815, 868 | Compara observaciones con el plan sólo si se declararon países. Preservar lo observado incluso sin declaración. |
| `apps/studio/src/components/corpus/NewStudyForm.tsx:355` y 370, 380, 442, 443, 604, 1430, 2770 | El asistente anterior inicializa marca y geografía con MX y lo repone si no hay selección. |
| `apps/studio/src/app/api/corpora/route.ts:412` y 431 | Diferencia países de marca y cobertura temática. |
| `apps/studio/src/app/api/corpora/intake-suggestions/route.ts:380` | Lleva la lista a sugerencias del corpus. |
| `apps/studio/src/app/api/corpora/[id]/query-packs/materialize/route.ts:193` y 248 | Lee países de marca y cobertura temática para materializar consultas. |
| `apps/studio/src/lib/data/corpora.ts:202` y 268 | Adapta mercados de marca y tema al corpus. |
| `packages/query-engine/src/index.ts:1175` | Propaga los países del sujeto. |
| `packages/query-engine/src/query-composer-core.ts:205` y 206, 262 | El compositor utiliza primero la geografía del corpus o el primer país, y normaliza el arreglo del brief. |
| `packages/query-engine/src/query-construction.ts:727` y 729, 737 | Deriva idiomas de los países y usa español e inglés si faltan. La consulta deja abierta la geografía. |
| `packages/query-engine/src/query-pack-evaluation.ts:142` y 156 | Calcula cobertura geográfica de muestra frente a objetivos. Sin objetivos debe indicar que no aplica. |
| `packages/query-engine/src/signal-backend-v1.ts:253` | Alias de la dimensión de análisis, independiente de la selección inicial. |

### Contexto semántico y catálogo

| Consumidor y líneas | Uso actual o ajuste necesario |
|---|---|
| `apps/studio/src/lib/data-os/signal-governance-control-plane.ts:638` y 649 | Copia mercados al perfil gobernado. |
| `infrastructure/db/signal-brand-os-snapshot.ts:9` y 25 | Congela la lista para la huella del estado de marca. |
| `infrastructure/db/signal-brand-context-authority.ts:33` y 42, 50, 57, 62, 107 | Contrasta perfil y marca, infiere idiomas y rechaza cero mercados aun con idioma explícito. |
| `infrastructure/db/signal-brand-context-source-reconciliation.ts:150` y 173 | Incorpora mercados al texto y a la reconciliación del contexto. |
| `apps/studio/src/lib/data-os/signal-semantic-context-review.ts:923` | Reconoce campos de mercado en revisión. |
| `infrastructure/db/signal-semantic-resolution.ts:850` y 934 | Sube los países del workspace al contrato semántico. |
| `infrastructure/db/signal-topic-catalog.ts:295` y 296, 336 | El catálogo puede sustituir una lista vacía del brief por países de marca. Distinguir ausencia y elección explícita. |
| `infrastructure/db/migrations/0156_signal_brand_context_composed_admission.sql:251` y 281, 289, 295 | La admisión anterior compara la ficha y exige mercados. Revisar definiciones posteriores antes de ajustar. |
| `infrastructure/db/migrations/0166_signal_brand_context_source_authority_digest.sql:20` y 54, 62, 68, 70 | La comprobación de vigencia compara mercados y huellas y rechaza cero en la rama del brief. |

### Monitoreo, Menciones, Tópicos y mapa

| Consumidor y líneas | Uso actual o ajuste necesario |
|---|---|
| `apps/studio/src/components/signal-v2/SignalV2BrandMonitoring.tsx:125` y 1526, 1529 | Monitoreo muestra el filtro de la página y conserva la selección durante la navegación. |
| `apps/studio/src/components/signal-v2/SignalMentionAttributeFilters.tsx:42` y 49, 51 | Ofrece todos los países y destaca primero mercados de la marca cuando hay coincidencias. |
| `apps/studio/src/components/signal-v2/signal-mention-attribute-choice.ts:8` y 28, 46 | Distingue todos y desconocido, agrega o elimina el parámetro y agrupa las opciones. |
| `apps/studio/src/components/signal-v2/SignalConsumerEvidence.tsx:48` y 66 | Conserva países al abrir evidencia. |
| `apps/studio/src/components/signal-v2/SignalV2WorkspaceTopics.tsx:166` y 204 | Conserva países al consultar Tópicos. |
| `apps/studio/src/components/signal-v2/SignalWorkspaceTopicDetail.tsx:48` y 59 | Conserva países al abrir el detalle de un tópico. |
| `apps/studio/src/lib/data-os/signal-workspace-mentions-native.ts:69` y 79, 92 | Traduce el parámetro de Menciones a lista opcional y conserva la selección. |
| `apps/studio/src/lib/data-os/signal-workspace-topics-native.ts:37` y 47 | Traduce el parámetro de Tópicos y Monitoreo al mismo contrato. |
| `apps/studio/src/lib/data-os/signal-listening-api.ts:93` y 95, 98 | Lee parámetros repetidos para el mapa y reconoce el país desconocido. |
| `infrastructure/db/signal-listening-edits.ts:199` | Referencia al filtro por atributo del mapa. El texto del comentario no implica que se apliquen mercados de alta. |
| `packages/query-engine/src/signal-workspace-topics-serving-v1.ts:19` y 20 | Contrato opcional de países para la lectura de página. |
| `infrastructure/db/signal-workspace-topics-serving.ts:618` y 624, 1197, 1956, 1981 | Normaliza filtros, sirve el universo y separa opciones observadas de países de marca. |
| `packages/query-engine/src/signal-listening-config-v1.ts:68` y 70 | Traduce las opciones de la pregunta de mercado a países. |
| `infrastructure/db/signal-mention-country.ts:20` y 21 | Resuelve el país de la respuesta a la pregunta, distinto del país seleccionado como filtro. |
| `infrastructure/db/signal-mention-attributes.ts:102` y 145, 185, 214 | Compone la ubicación por mención y las opciones disponibles. |
| `infrastructure/db/signal-mention-attributes-store.ts:120` y 158, 212, 220 | Persiste atributos. El SQL de lectura condiciona país sólo con lista no vacía. |
| `infrastructure/db/migrations/0307_signal_mass_labeling_root_attributes.sql:33` | El estado agregado guarda países observados en JSON. |

### Estudios, workers y operación

| Consumidor y líneas | Uso actual o ajuste necesario |
|---|---|
| `infrastructure/db/signal-study.ts:127` y 148, 158, 468, 1041, 1079 | Distingue mercado solicitado del heredado. La pregunta de la marca ayuda a ubicar la mención. |
| `packages/query-engine/src/signal-study-v1.ts:260` y 524, 550, 577, 581, 595 | La plantilla moderna etiqueta por omisión. Una lista vacía valida y no forma mercado efectivo. |
| `services/workers/scripts/signal-listening-run.ts:264` y 265 | El CLI permite indicar países de mercado. Una omisión debe permanecer sin filtro. |
| `services/workers/src/workers/compose-initial-query.ts:166` y 254, 300 | Propaga países del sujeto y cobertura de tema al componer la primera consulta. |
| `services/workers/src/workers/apply-query-adjustments.ts:606` y 656, 666 | Repite esa decisión al ajustar consultas. |
| `services/workers/src/workers/evaluate-sample.ts:253` y 385, 559, 564 | Combina cobertura de iteración y países de marca para evaluar la muestra. |
| `services/workers/src/workers/process-knowledge-sources.ts:1904` y 1913, 1916 | Prefiere el mercado del corpus y luego los países de la marca para resolver moneda. |
| `services/workers/src/workers/signal-materialization.ts:193` y 268 | Materializa facetas geográficas observadas. |
| `services/workers/src/workers/signal-study-job.ts:185` y 192, 203, 541 | El worker respeta la versión del estudio y su mercado. Evitar cualquier comprobación de desajuste sin mercado. |

### Menciones del término sin efecto en el alta de producción

| Consumidor y líneas | Uso actual o ajuste necesario |
|---|---|
| `infrastructure/db/brand-onboarding-conversations.ts:68` | Ejemplo en comentario de la ficha persistida. |
| `apps/studio/src/lib/data-os/signal-listening-stop-reason.ts:34` | Comentario de un caso de parada. |
| `infrastructure/db/migrations/signal-brand-context-composed.fixture.ts:47` y 67 | Escenario de admisión. |
| `infrastructure/db/migrations/signal-brand-context.synthetic.fixture.ts:24` | Datos sintéticos del contexto. |
| `infrastructure/db/migrations/signal-import-finalization.synthetic.fixture.ts:12` | Datos de importación. |
| `infrastructure/db/migrations/signal-mention-attributes.assertions.ts:33` y 52 | Pruebas de ubicación y país desconocido. |
| `infrastructure/db/migrations/signal-native-monitoring-widgets.assertions.ts:132` y 172 | Pruebas de widgets de Monitoreo. |
| `infrastructure/db/migrations/signal-topic-editorial-renewal.synthetic.fixture.ts:80` y 91 | Renovación editorial simulada. |
| `infrastructure/db/scripts/seed-admin-qa-fixture.ts:153` y 167 | Semilla de QA. |
| `infrastructure/db/scripts/seed-smoke-fixture.ts:342` | Semilla para humo. |
| `infrastructure/db/seeds/demo-data.ts:66` y 78 | Datos de demostración. |
| `infrastructure/db/signal-brand-context.test-helpers.ts:2` y 3 | Ayuda de pruebas con MX inicial. |
| `scripts/release/smoke.mjs:25` | Marca sintética en la prueba de promoción. |
| `services/workers/scripts/rehearse-workspace-async-import.ts:164` | Ensayo de importación. |
| `services/workers/scripts/smoke-signal-pulse-local.ts:201` | Prueba local de Pulse. |

### Dependencias indirectas que deciden si se puede guardar o consultar

| Punto | Comportamiento que hay que comprobar |
|---|---|
| `apps/studio/src/lib/timezone-catalog.ts:2` y 10 | Ya existe resolución por navegador con respaldo UTC. Alinear la validación del alta sin deducir país de la zona. |
| `apps/studio/src/lib/anthropic/web-search.ts:52` y 61 | La ubicación es opcional y los códigos admitidos tienen su propio catálogo. En Global omitir la ubicación completa, incluso si el navegador conoce la zona. |
| `apps/studio/src/lib/validation/team.ts:46`, `apps/studio/src/app/api/organizations/route.ts:26` y `apps/studio/src/app/api/organizations/[id]/route.ts:34` | El alta de organización repone MX. Separar omisión de sede, actualización y limpieza. La ruta de edición actual sólo copia valores presentes y verdaderos. |
| `apps/studio/src/lib/data/team.ts:105`, `apps/studio/src/app/studio/team/page.tsx:52` y `apps/studio/src/components/team/TeamManager.tsx:372`, 421, 461 y 509 | La sede se lee por separado. El formulario de equipo puede volver a guardar MX al crear o editar. |
| `infrastructure/db/schema/index.ts:136` y 281, `infrastructure/db/migrations/0000_concerned_nextwave.sql:150` y 171 | También existen valores por omisión de MX en geografía de temas y corpus. Escribir el arreglo vacío de manera explícita cuando corresponda. |
| `infrastructure/db/migrations/0091_signal_semantic_context_pack_authority.sql:125` y `infrastructure/db/migrations/0101_signal_semantic_context_inherited_applicability.sql:24` | La restricción de generación y la validación de herencia exigen al menos un mercado. Verificar qué funciones siguen vigentes en el esquema completo. |
| `packages/query-engine/src/signal-semantic-context-proposal-v1.ts:109` y 1080 | El contrato de contexto y el contador de capacidad rechazan cero mercados. Cambiar ambos y mantener el idioma primario dentro de las variantes. |
| `packages/query-engine/src/signal-topic-rule-spec-v1.ts:88` | La regla añade condición de mercado cuando su filtro tiene elementos. No rellenarla a partir de los países de marca. |
| `services/workers/src/workers/source-market-currency.ts:75` y 83, `packages/query-engine/src/query-pack-evaluation.ts:327` | Sin mercado, mantener moneda por resolver y cobertura geográfica nula. Una ausencia de objetivo no significa cobertura cero. |
| `apps/studio/src/app/api/data-os/signal/[workspaceId]/mentions/attributes/route.ts:21`, `apps/studio/src/components/signal-v2/SignalV2Mentions.tsx:595` y 1081 | Las opciones se obtienen por workspace autorizado. Mantener o borrar sólo el parámetro seleccionado. |
| `apps/studio/src/components/signal-v2/SignalListeningMap.tsx:103` y 110, `apps/studio/src/app/api/data-os/signal/[workspaceId]/listening/map/route.ts:20` y `apps/studio/src/app/api/data-os/signal/[workspaceId]/listening/map/mentions/route.ts:22` | El mapa y sus menciones deben heredar la elección de lectura, también al limpiar o volver atrás. |

## Orden de implementación y pruebas para R19 y R18

1. **R19, datos y contratos.** En PostgreSQL desechable, comprobar las restricciones y las últimas definiciones de autoridad, vigencia y herencia. Preparar una migración posterior sólo de avance para admitir arreglos vacíos sin permitir elementos nulos ni códigos falsos. Quitar en una versión futura los valores de MX por omisión en las columnas que generan mercados o sedes involuntarios. Conservar filas, contratos anteriores y estudios congelados. Mantener la comparación de la ficha completa y los controles de acceso. No cambiar migraciones históricas.
2. **R19, motor y adquisición.** Probar una marca sin mercados con idioma editorial explícito y zona válida. Crear el brief, componer la consulta, verificar el contexto, reabrirlo y heredar su vigencia. Debe haber cero términos de país, ningún aviso geográfico por país no declarado y ninguna condición geográfica nueva. Cambiar luego de Global a dos países y volver. Las huellas deben cambiar sólo ante un cambio material. Un reintento idéntico no debe repetir una ejecución.
3. **R18, captura y edición.** Con los lectores compatibles, presentar Global en ambos idiomas desde el primer turno. Probar sólo nombre, nombre con homónimos, alta manual, formulario anterior, alta desde llamada, organización existente, organización nueva, competidor, edición de un campo ajeno y limpieza explícita. Comprobar el cuerpo enviado y los valores almacenados. Un país sugerido por la búsqueda no puede sustituir Global. La investigación sigue precediendo a las preguntas adicionales.
4. **R19, lectura y workers.** Con tres menciones ficticias autorizadas, dos países distintos y una ubicación desconocida, esperar tres en Global, una en cada país y una en «Sin país». Al quitar el filtro deben volver las tres, con el mismo periodo y relevancia. Repetir en mapa, Monitoreo, Tópicos, Menciones y evidencia, con caché y paginación. Probar que un mercado de marca sólo ordena opciones, que una fuente retirada sigue excluida y que no se mezclan organizaciones.
5. **Prueba de estudio.** Para la plantilla actual, comprobar sin proveedor que una marca global sin selección conserva las tres menciones y no prepara una pregunta de mercado vacía. Una selección explícita debe aplicar las reglas del corte elegido. Repetir con un estudio antiguo y verificar que su universo y su recibo siguen iguales.

**Límite de esta revisión.** Es un inventario de código. Las pruebas anteriores son criterios de aceptación para la implementación. No se consultaron bases ni se ejecutaron búsquedas, importaciones, estudios o workers. No hay evidencia para clasificar un país guardado como intencional o heredado.

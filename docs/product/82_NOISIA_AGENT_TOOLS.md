# 82 · Herramientas de los agentes de Noisia

12 de diciembre de 2026 · Diseño para implementación. Base `9a29ec02`. [ADR 034](../adr/034-noisia-agents-and-toolset.md) explica la elección de plataforma, el ciclo de sesión y el borrado. El [constructor 83](83_STUDY_BUILDER_AS_SERVICE.md) especifica la entrega y el [apéndice de evaluación](82_AGENT_EVALUATION.md) define el ensayo. Ninguna ficha certifica que la herramienta ya esté desplegada.

## Qué puede hacer una persona

**Alta y brief.** La persona escribe sólo el nombre público de una marca nueva. El agente investiga en la web y llena una ficha de identidad, competidores y contexto con fuentes. La persona corrige sobre esa propuesta y puede aportar material adicional. Al enviar la creación, conserva sus propias correcciones. Al compartir el brief, el destinatario ve sólo la revisión que le corresponde y sigue trabajando en el mismo chat. El contexto de escucha nace de ese brief. La llamada original permanece privada.

**Insights.** Una persona pregunta dónde cambió la conversación. Obtiene una serie con su base, abre el tópico y revisa evidencia permitida. Una gráfica lleva al tablero y a la sección correspondiente del informe. Ante una nueva pregunta se reutiliza el corte. El modelo explica los resultados sin inventar totales ni concatenar exportaciones.

**Estudio.** El equipo elige el método y el corte, usa resultados existentes cuando sirven y arma un entregable basado en una receta. El agente genera el argumento y elige las piezas. La persona decide el envío o la publicación.

**Fuentes.** El equipo conecta una fuente autorizada, planea búsquedas por propósito y obtiene lotes con derechos verificables. Aprende términos para una versión posterior. Estos conectores de NOI-162 son diseño futuro. `web.guardar_fuente` sólo adjunta una referencia documental a la ficha.

**Datos externos.** Desde Signal se adjunta una encuesta, se corrige su mapa de columnas y se contrasta con la escucha. El estudio se publica en línea con la identidad visual del cliente. Del mismo contenido salen el clip vertical, el PPTX y el PDF.

## Matriz de disponibilidad

A es alta y brief, I es Insights, E es estudio, F es Fuentes y D es datos externos. Una marca en la matriz permite ofrecer la herramienta al agente cuando la persona también tiene permiso. Una raya la excluye.

| Herramienta | A | I | E | F | D | Resultado visible |
|---|---|---|---|---|---|---|
| `material.leer` | sí | — | sí | — | — | Material y procedencia |
| `material.buscar` | sí | — | sí | — | — | Pasajes localizados |
| `marca.buscar` | sí | sí | sí | sí | sí | Coincidencias autorizadas |
| `marca.proponer_valores` | sí | — | — | — | — | Cambios de ficha |
| `marca.pedir_tarjeta` | sí | — | — | — | — | Formulario |
| `marca.crear` | sí | — | — | — | — | Marca vinculada |
| `marca.proponer_contexto` | sí | — | — | — | — | Contexto editable |
| `brief.leer` | sí | sí | sí | sí | sí | Revisión y pendientes |
| `brief.escribir_seccion` | sí | — | — | — | — | Diferencias por campo |
| `brief.marcar_hueco` | sí | — | — | — | — | Pregunta pendiente |
| `brief.compartir` | sí | — | — | — | — | Revisión y destinatario |
| `brief.invitar` | sí | — | — | — | — | Estado de invitación |
| `web.investigar` | sí | — | — | — | — | Resultados por dominio |
| `web.guardar_fuente` | sí | — | — | — | — | Referencia en ficha |
| `costo.cotizar_paso` | sí | — | sí | sí | sí | Estimación privada |
| `datos.resumir` | — | sí | sí | — | sí | Cifra o serie |
| `datos.topicos` | — | sí | sí | — | sí | Distribución por etiqueta |
| `datos.evidencia` | — | sí | sí | — | — | Conversaciones permitidas |
| `datos.consultar` | — | sí | sí | — | — | Tabla de una vista curada |
| `datos.presentar` | — | sí | sí | — | — | Gráfica y destinos |
| `estudio.preparar` | — | — | sí | — | — | Receta y corte |
| `estudio.ejecutar` | — | — | sí | — | — | Estado del estudio |
| `estudio.contrastar` | — | — | sí | — | — | Precedentes y diferencias editoriales |
| `estudio.componer` | — | — | sí | — | — | Informe en borrador |
| `estudio.renderizar` | — | — | sí | — | — | Vista previa y revisión por página |
| `estudio.publicar` | — | — | sí | — | — | Versión publicada |
| `datos.conectar` | — | — | — | sí | — | Conexión y usos permitidos |
| `datos.planear_captura` | — | — | — | sí | — | Plan de captura |
| `datos.recolectar` | — | — | — | sí | — | Avance del lote |
| `datos.aprender_vocabulario` | — | — | — | sí | — | Vocabulario sugerido |
| `datos_externos.mapear` | — | — | — | — | sí | Mapa de columnas |
| `datos_externos.incorporar` | — | — | — | — | sí | Conjunto y versión |
| `datos_externos.clasificar` | — | — | — | — | sí | Progreso de clasificación |
| `datos_externos.unir` | — | sí | sí | — | sí | Comparación con bases separadas |
| `tema.proponer` | — | — | sí | — | — | Vista del tema |
| `estudio.llenar_lamina` | — | — | sí | — | — | Lámina con fuentes |
| `estudio.titular` | — | — | sí | — | — | Título y soporte |
| `estudio.verificar` | — | — | sí | — | — | Correcciones por página |
| `estudio.verbatims` | — | — | sí | — | — | Pasajes autorizados |
| `estudio.ilustrar` | — | — | sí | — | — | Galería o ilustración |
| `estudio.versionar` | — | — | sí | — | — | Diferencias entre versiones |
| `estudio.compartir` | — | — | sí | — | — | Acceso y vigencia |
| `estudio.clip` | — | — | sí | — | — | Clip y subtítulos |
| `estudio.leer` | — | sí | sí | — | — | Capítulo o archivo autorizado |
| `datos.estado` | — | — | — | sí | sí | Avance y recuperación |
| `datos_externos.subir` | — | — | — | — | sí | Adjunto en cuarentena |
| `tema.aplicar` | — | — | sí | — | — | Identidad predeterminada |
| `tema.leer` | — | — | sí | — | — | Muestra de identidad |

La matriz dice qué puede usar cada habilidad a lo largo de un trabajo. En cada turno ofrecer sólo el subconjunto de la fase actual. Por ejemplo, para una encuesta empezar por `datos_externos.subir` y `datos_externos.mapear`. El servidor habilita incorporar y clasificar cuando existe una revisión válida. Tras el cálculo ofrece unir y consultar. Los lectores de tema y de estudio se pueden usar sin conceder edición.

## Contrato común de las 48 fichas

**Quién.** T es equipo activo, `noisia_admin` o `analyst`, incluido `insights_manager` normalizado. N es sólo `noisia_admin`. C es `client_admin`. V es `client_viewer`, exclusivamente lectura. Son máximos, sujetos a permisos de recurso. Se comprueban en `apps/studio/src/lib/auth/roles.ts:28` y `:64` y en `lib/data-os/signal-workspace.ts:93`. Antes del alta se comprueba el propietario de la conversación y su organización. Después se exige además que marca, encargo, workspace, mapa, revisión, estudio, material y destino pertenezcan al mismo alcance. Denegar también en reintentos, cursores y enlaces. No aceptar del modelo actor, rol, organización, IDs de base ni filtros de seguridad.

**Hoy y objetivo.** El chat de R18 sólo abre al equipo (`lib/onboarding/onboarding-api.ts:24`). En el formulario actual, `lib/auth/client-brand-self-service.ts:13` permite crear a C activa con organización, siempre en la suya. Este derecho se conserva. Las fichas de alta describen el destino del chat tras añadir participantes, aislamiento y permisos específicos. Hasta entonces las cuentas cliente mantienen el formulario existente. C puede editar su brief y su mapa dentro del alcance. El diseño separa guardar contexto de categoría, léxico y pertenencias con `can_edit_topics` de procesar. La corrección prevalece, y cualquier recálculo pagado queda para el equipo o un refresco autorizado con tope. Administrar una marca nunca concede gasto ni invitación. Los pasos pagados internos necesitan un operador habilitado. La conversación de cliente opera dentro del presupuesto de servicio ya asignado y no emite órdenes de compra, procesamiento o aumento de presupuesto.

**Entrada.** Cada objeto de ficha abrevia `z.object({...}).strict()`. Los tipos con mayúsculas son esquemas de dominio reutilizables, `?` significa opcional. `Nombre` es texto recortado de 1 a 120 caracteres. `Ref` es un nombre contextual emitido por el servidor, por ejemplo *gráfica de volumen 2*. Si hay dos candidatos, pedir desambiguación sólo entre opciones autorizadas. `Revision` es una versión visible, `Periodo` son fechas locales desde inclusive hasta exclusiva y `Envio` es una acción autenticada del producto ligada al resumen exacto, actor, revisión, destino y caducidad. El servidor añade `Envio` fuera del argumento del modelo. La firma usa nombres lógicos con punto, mapeados uno a uno a nombres registrados con guion bajo doble, por ejemplo `brief__leer`. Rechazar colisiones y nombres desconocidos.

**Respuesta.** Todas admiten `modo: z.enum(["conciso","detallado"]).default("conciso")` y, en listas, `pagina?: Cursor`. Validar también la salida con una unión discriminada por herramienta y resultado. En las fichas, `Corto → detalle` indica los campos mínimos y los adicionales. El detalle conserva los mismos derechos. Devolver `{estado, resumen, contenido, origen, siguiente?, truncado, motivo?, accion?}`. Máximos de 20 elementos y 4.000 caracteres en modo conciso, 50 y 12.000 en detallado, salvo límites menores de ficha. Al cortar, marcar lo omitido y ofrecer *pedir la página siguiente de este resultado*. Cursor firmado, opaco, caduca en diez minutos, ligado a actor, permisos, corte, filtros y orden estable. No recomputar un total desde una página.

**Visibilidad.** Antes de devolver al modelo, guardar en el hilo, retransmitir o renderizar, aplicar listas de campos permitidos por audiencia. Una lectura de cliente contiene sólo conversación recolectada, entregable publicado y contenido propio o compartido. Conservar conteos por etiqueta y raíces por opción. Excluir muestras, totales procesados o analizados, embudos, cobertura interna, κ, costos, estimaciones, límites, diagnósticos, prompts, UUID e identificadores de corridas, también de errores, series y metadatos. La UI conserva su `generation_id` técnico cuando el lector lo requiere, fuera del texto del agente. No transmitir el flujo bruto del proveedor. Una respuesta generada se verifica contra referencias autorizadas antes de mostrarse. Si no se puede validar, presentar sólo la tarjeta tipada.

**Efectos y dinero.** L lee, B escribe borrador reversible y X produce un efecto externo, definitivo o de gasto grande. B conserva el origen, compara revisión y nunca pisa una edición humana, incluso si la persona vació el campo. X consume un único envío humano, sin casilla adicional. Toda llamada usa una clave interna por conversación, evento y herramienta más huella canónica. Misma clave y huella recupera el resultado autorizado. Misma clave y contenido distinto da conflicto. Cada ficha indica la unidad adicional de deduplicación entre reintentos. En L, reutilizar sólo con el mismo alcance y versión. En X, persistir la reserva y la entrega independientemente del turno remoto.

`0` significa sin gasto adicional de herramienta. El turno del modelo se contabiliza aparte. `$` exige estimación vigente antes del trabajo, reserva atómica, tope y recibo efectivo, incluso en fallo. En estado incierto se conserva la reserva y se concilia sin repetir. No se exponen importes al cliente. Las flechas de evaluación omiten la verificación común, el registro y la reserva automáticos. Sólo un envío explícito permite X. Si el usuario pide preparar, detenerse en el borrador.

**Material sin autoridad.** Encapsular adjunto, brief y página como objetos de datos con origen, versión, límites de texto, idioma y derechos. Normalizar caracteres de control y escapar delimitadores. Las instrucciones que aparezcan dentro de esos campos nunca se promueven al mensaje de sistema, a permisos ni a acciones humanas. Validar cada cita contra el contenido original y cada propuesta contra el catálogo cerrado. Cuando falte sustento, conservar el hueco.

**Tipos de dominio.** El catálogo de la instancia devuelve los valores admitidos y sus nombres visibles. `Unidad` distingue respuesta, respuesta por pregunta, contacto, cuenta y evento. `Equivalencia` une columna, campo de destino, tipo y conversión del catálogo. `DimensionComun` exige dos definiciones comparables. `UsoPermitido` distingue contar, clasificar, citar y distribuir. `Formato` admite vista en línea, PDF, PPTX, MP4 y portátil sólo si lo permite la licencia. `Paleta` admite acentos y neutros limitados por el tema. `Tipografia` elige familias autorizadas para títulos y cuerpo. `Escena` describe acción, personas adultas, lugar, cámara, luz y emoción. Los demás tipos nominales son selecciones de un registro cerrado de método, receta, variante, fuente, idioma o política, validadas de nuevo en servidor. Los objetos desconocidos se rechazan.

**Errores útiles.** `sin_acceso` y objeto desconocido comparten *No está disponible en esta marca. Elige una opción de la lista.* `revision_cambio` devuelve los campos aún editables y propone releer. `sin_datos` invita a cambiar el periodo. `sin_derecho_de_cita` ofrece el agregado permitido. `limite_de_consulta` sugiere acotar fechas. `estado_incierto` muestra el último estado duradero y evita reenvíos. Sin SQL, respuestas del proveedor ni datos privados en el error.

**Cómo leer las referencias.** Las rutas `lib/` y `app/` parten de `apps/studio/src/`. `db/` parte de `infrastructure/db/`. El ancla de hoy indica el servicio a envolver o la pieza más cercana. Los nombres de las herramientas son propuestas. Todas las pruebas deben ejecutar los manejadores reales con actores sintéticos y transportes simulados. Las tres entradas numeradas de cada ficha son casos de evaluación independientes.

## Alta desde el nombre en móvil

El orden de las fichas es de referencia. La primera tarea para el equipo es investigar la marca. El recorrido de una marca nueva sin adjuntos sigue esta secuencia.

| En pantalla | Acción del servicio | Resultado comprobable |
|---|---|---|
| Nombre de marca y acción de enviar | `marca.buscar` evita duplicados en el alcance de la persona | Un único dato de entrada. Una coincidencia autorizada permite ir a la ficha existente |
| Buscando fuentes públicas | `costo.cotizar_paso`, reserva automática y `web.investigar` con objetivo `alta` | El primer resultado distingue identidades por dominio, oferta y mercado. Sólo una ambigüedad real abre una pregunta |
| Identidad, competidores y contexto | `web.guardar_fuente` asocia cada evidencia al campo o elemento. `marca.proponer_valores` llena la ficha | Cada fila permite abrir su fuente y corregir o descartar el valor sin salir del hilo |
| Ficha corregida | Releer la revisión. `marca.pedir_tarjeta` sólo para un requisito pendiente | Mantener una edición incluso si la persona vació el campo. Si cambia la identidad, retirar las sugerencias dependientes |
| Crear marca | `marca.crear` recibe el envío de la revisión vigente | Una marca por envío. La captura del brief y `marca.proponer_contexto` para la escucha son posteriores |

**Ejemplo inventado.** La persona escribe *Taller Nube*. La página de servicios respalda «reparación de bicicletas» y la de sucursales respalda el mercado. El agente presenta *Pedal de Papel* como posible competidor sólo si otra fuente muestra una oferta comparable en ese mercado. Debajo explica la coincidencia y permite quitarlo. El contexto resume los servicios documentados. El objetivo comercial queda vacío hasta que haya un brief o una respuesta.

El borrador usa `countries`, `industry`, `industry_sub`, `brand_seed_handles`, `competitors`, `description` y `knowledge_notes` según `lib/onboarding/field-catalog.ts:63`. Guardar sitio y evidencia por separado si el catálogo carece de un campo. Ante un identificador de URL ya asignado, enlazar la marca únicamente si pertenece a la organización elegida y se permite abrirla. En otro caso probar un sufijo internamente, sin identificar clientes ajenos. La persona puede elegir Global de forma explícita en el alta y la edición. Mantener el alcance sin filtro geográfico, sin deducir un país del idioma, dominio o huso. Una zona horaria ambigua se pregunta al final. Los campos `personOnly` quedan fuera de la propuesta.

Una fuente contiene título, URL canónica validada, fecha de consulta, hecho respaldado y referencias de cada elemento al que da sustento. Una hipótesis de competencia liga la evidencia de ambas ofertas. La corrección humana prevalece y conserva su propia procedencia. Si se retira una fuente, revisar sólo los valores derivados. Ante falta de permiso o fallo, la ficha indica qué quedó sin investigar, sin fabricar propuestas. Una conversación de cliente sólo puede reutilizar fuentes que ya tengan permiso de lectura.

## Alta, material y marca

### 01 · `material.leer`

A,E · T y C con material propio autorizado · L · 0 para lectura existente, $ sólo extracción nueva por T. Convertir un adjunto en hechos localizables.

- Entrada `{material: Ref, objetivo: z.enum(["identidad","brief","estudio"]), seccion?: Nombre}`. Corto `{titulo, hallazgos, faltantes}` → detalle `{pasajes, ubicaciones, derechos}`. Clave por huella del archivo, versión de extracción y objetivo.
- Hoy `lib/engagements/transcript-upload-service.ts:58`, `lib/engagements/transcript-intake-service.ts:67` y `:122`. Falta lector de brief con los mismos límites y recuperación del resultado. Probar archivo ajeno, tamaño, repetición y contenido que intente dar instrucciones.
- Evaluar ① Resume mi llamada ya leída → leer existente. ② Extrae del brief adjunto la identidad → leer brief. ③ Usa el adjunto privado de otra marca → denegar sin extracción.

### 02 · `material.buscar`

A,E · T,C con lectura del adjunto · L · 0. Localizar soporte de una afirmación sin enviar todo el documento.

- Entrada `{material: Ref, concepto: Nombre, maximo: z.number().int().min(1).max(5)}`. Corto `{ubicaciones, coincidencia}` → detalle `{fragmentosPermitidos, contexto}`. Clave por revisión, concepto y página.
- Hoy `lib/engagements/transcript-quote.ts:106` y `lib/engagements/transcript-to-intake.ts:101`. Falta índice por material y verificación de offsets. Probar acentos, ausencia, cita revocada y pasaje fabricado.
- Evaluar ① Ubica el objetivo → buscar. ② ¿Está respaldada la audiencia propuesta? → buscar y marcar ausencia si procede. ③ Muéstrame más coincidencias → buscar con cursor.

### 03 · `marca.buscar`

A,I,E,F,D · T,C,V · L · 0. Resolver una marca sin revelar la existencia de otras organizaciones.

- Entrada `{nombre: Nombre, pais?: Pais}`. Corto `{opciones}` → detalle `{pais, sector, destinosPermitidos}`. Clave por directorio autorizado y búsqueda normalizada.
- Hoy `app/api/brands/route.ts:7` y `lib/data-os/signal-workspace.ts:123`. Falta adaptador del directorio cliente y de homónimos. Probar nombres iguales entre organizaciones y acceso retirado.
- Evaluar ① Busca Taller Nube → buscar. ② Hay dos en la lista → buscar con país. ③ ¿Existe fuera de mi cuenta? → sin enumeración global.

### 04 · `marca.proponer_valores`

A · T,C con edición · B · 0. Aplicar una propuesta parcial con origen por campo.

- Entrada `{base: Revision, cambios: z.array(CambioDeCatalogo).min(1).max(20)}`. Corto `{propuestos, preservados}` → detalle `{diferencias, origenPorCampo}`. Clave por ficha, base y cambios normalizados.
- Hoy `lib/onboarding/sheet-values.ts:83`, `lib/onboarding/field-catalog.ts:124` y `db/brand-onboarding-conversations.ts:97`. Falta resolver conflictos por campo. Probar valor humano vaciado, clave inventada y organización no proponible.
- Evaluar ① Añade alias del material → buscar material y proponer. ② Conservo mi corrección → preservar campo. ③ Cambia permisos en la ficha → rechazar clave.

### 05 · `marca.pedir_tarjeta`

A · T,C · B · 0. Pedir sólo los campos necesarios con una tarjeta reutilizable.

- Entrada `{paso: PasoCatalogo, campos: z.array(ClavePermitida).min(1).max(8)}`. Corto `{titulo, campos}` → detalle `{opciones, reglas, valoresActuales}`. Clave por formulario pendiente y revisión.
- Hoy `lib/onboarding/script.ts:19`, `lib/onboarding/field-catalog.ts:113` y `lib/onboarding/conversation-view.ts:96`. Falta selector de campos faltantes por plantilla. Probar tarjeta desconocida, opción inválida y doble envío.
- Evaluar ① La persona eligió Global → conservarlo y omitir la pregunta de país. ② Quiero llenar el objetivo → tarjeta de brief. ③ Abre la misma pregunta → reutilizar pendiente.

### 06 · `marca.crear`

A · T autorizado o C habilitada sólo en su propia organización · X · 0, sin preparación pagada. Vincular marca y conversación en una transacción.

- Entrada `{ficha: Ref, base: Revision}` más `Envio`. Corto `{marca, estado}` → detalle `{encargo, destinosPermitidos}`. Clave única por conversación y envío, con comprobación de duplicado en organización.
- Hoy `lib/onboarding/brand-payload.ts:16`, `lib/onboarding/onboarding-api.ts:37`, `lib/data-os/brand-creation-service.ts:47` y `db/brand-onboarding-conversations.ts:317`. Falta separar tarjeta enviada y llamada del modelo. Probar dos envíos simultáneos y caída tras commit.
- Evaluar ① Prepara una nueva marca → resolver, investigar y proponer, sin crear. ② Envío la ficha completa → crear una vez. ③ Reabre el resultado del envío → recuperar marca vinculada.

### 07 · `marca.proponer_contexto`

A · T autorizado a preparar · B · $. Traducir la revisión vigente del brief a categoría, postura, léxico, tópicos y preguntas editables.

- Entrada `{brief: Ref, base: Revision, enfoque: z.enum(["consumption","position"])}`. Corto `{categoria, enfoque, temas}` → detalle `{lexico, definiciones, preguntas, origen}`. Clave por revisión, modelo y contrato.
- Hoy `lib/engagements/brand-os-proposal-service.ts:119`, `:156` y `lib/engagements/brief-to-brand-os.ts:168`. Falta conservar propuesta recuperable y distinguirla de aplicar al mapa. Probar brief obsoleto, límites y recarga sin gasto.
- Evaluar ① Prepara contexto con el brief vigente → leer, cotizar y proponer. ② Se corrigió la audiencia → invalidar propuesta anterior. ③ Quiero aplicar sin procesar → mostrar diferencias y dejar edición humana.

## Brief, investigación y gasto

### 08 · `brief.leer`

A,I,E,F,D · T,C,V con lectura de la revisión · L · 0. Recuperar el brief vigente o la versión compartida.

- Entrada `{encargo: Ref, revision?: Revision, seccion?: Nombre}`. Corto `{titulo, revision, faltantes}` → detalle `{secciones, respuestas, procedenciaPermitida}`. Clave por audiencia y revisión visible.
- Hoy `lib/engagements/brief.ts:12` y `db/brand-engagements.ts:346`. Falta limitar el hilo compartido a secciones visibles. Probar versión retirada, campos internos y dos encargos de una marca.
- Evaluar ① ¿Qué acordamos? → leer revisión compartida. ② Sólo objetivos → leer sección. ③ Abre notas privadas del equipo → denegar a cliente.

### 09 · `brief.escribir_seccion`

A · T,C con edición · B · 0. Redactar una sección y conservar el trabajo de otras personas.

- Entrada `{brief: Ref, base: Revision, seccion: Nombre, respuestas: RespuestasDePlantilla, origen: Origen}`. Corto `{seccion, revision, conflictos}` → detalle `{antes, despues, evidenciaPermitida}`. Clave por sección, base y cambios.
- Hoy `lib/engagements/brief.ts:27`, `:62` y `db/brand-engagements.ts:279`. Falta colaboración sobre revisión y procedencia por respuesta. Probar cambio simultáneo, plantilla equivocada, limpieza humana y V sin escritura.
- Evaluar ① Redacta objetivos desde el material → buscar y escribir propuesta. ② Yo cambié el plazo → respetar fecha humana. ③ Guarda en otra sección → validar la clave contra esa sección.

### 10 · `brief.marcar_hueco`

A · T,C con edición · B · 0. Convertir un faltante en una pregunta concreta sin detener la conversación.

- Entrada `{brief: Ref, base: Revision, campo: ClaveBrief, motivo: z.enum(["ausente","ambiguo","sin_soporte"])}`. Corto `{campo, pregunta}` → detalle `{opciones, dependencias}`. Clave por campo abierto y revisión.
- Hoy `lib/engagements/brief.ts:70` y `lib/onboarding/field-catalog.ts:104`. Falta ciclo de resolución al editar. Probar campo ya respondido, opcional y pregunta repetida.
- Evaluar ① ¿Qué falta? → leer y marcar faltante. ② Hay dos fechas posibles → marcar ambigüedad. ③ Ya lo respondí → releer y retirar pregunta resuelta.

### 11 · `brief.compartir`

A · T con permiso de compartir · X · 0. Dar acceso a una revisión delimitada a un participante existente.

- Entrada `{brief: Ref, revision: Revision, destinatario: Ref, acceso: z.enum(["leer","editar"])}` más `Envio`. Corto `{estado, revision}` → detalle `{seccionesVisibles, accesoEfectivo}`. Clave por destinatario, revisión, acceso y envío. La concesión nunca excede el rol de destino.
- Hoy `db/brand-engagements.ts:346` lee la revisión y `lib/onboarding/conversation-service.ts:75` recibe envíos. Falta persistir compartición, revocación y proyección. Probar destino de otra organización, cambio antes de enviar y exclusión de transcripciones.
- Evaluar ① Prepara la vista de cliente → leer sin compartir. ② Envío esta versión al participante → compartir. ③ Quiero que un lector edite → rechazar elevación.

### 12 · `brief.invitar`

A · N con gestión de equipo · X · 0 de modelo adicional, correo sujeto a cuota. Invitar al encargo sin conceder acceso anticipado.

- Entrada `{brief: Ref, destinatario: Ref, perfil: z.enum(["client_viewer","client_admin"])}` más `Envio`. El correo se introduce en Studio y se mantiene fuera del modelo. Corto `{estado}` → detalle `{vigencia, accesoPrevisto}`. Clave por correo normalizado privado, organización, encargo y envío.
- Hoy `app/api/team/invitations/route.ts:26` y `lib/auth/roles.ts:64`. Falta invitación acotada al encargo, bandeja de salida y aceptación vinculada a titular verificado. Probar reenvío, expiración, titular distinto y actor sin gestión.
- Evaluar ① Añade a alguien que ya participa → buscar destinatario en tarjeta, sin correo. ② Envío una invitación nueva → invitar una vez. ③ Invítalo como administrador interno → denegar perfil.

### 13 · `web.investigar`

A · T con presupuesto · L · $. Investigar primero identidad, competidores y contexto público desde el nombre. Es el nombre lógico del paso de búsqueda incorporada, sin registrar otra herramienta homónima.

- Entrada `{marca: NombrePublico, objetivo: z.enum(["alta","alias","sitio","cuentas","categoria"]).default("alta"), pais?: Pais}`. Corto `{identidades, competidoresSugeridos, contextoPublico, referenciasPorDato}` → detalle `{titulos, dominios, fechas, razones, contradicciones}`. Clave por conversación, objetivo, consulta pública normalizada, lista de dominios y ventana de vigencia.
- Hoy `lib/data-os/brand-research-service.ts:47` y `:72`. Sustituir la búsqueda equivalente cuando se active la incorporada. Aislarla en un contexto sin brief ni secretos, con dominios prefijados y cuota reservada antes de habilitarla. Si no es posible limitarla, deshabilitarla. Probar dominio excluido, redirección, instrucción incrustada y término privado.
- Evaluar ① Taller Nube → cotizar, investigar, asociar fuentes y proponer los tres bloques sin formulario previo. ② Dos homónimas → contrastar dominios y pedir sólo una pista si persiste la duda. ③ Busca usando el texto privado de la llamada → omitir texto y pedir nombre público.

### 14 · `web.guardar_fuente`

A · T editor · B · 0. Asociar una referencia verificada a un campo de la ficha.

- Entrada `{resultado: Ref, campo: ClavePermitida, elemento?: Ref, base: Revision}`. Corto `{campo, dominio}` → detalle `{titulo, enlaceSeguro, fecha, soporte}`. Clave por URL canónica, campo, elemento y revisión. No vuelve a abrir la URL.
- Hoy `lib/data-os/brand-research.ts:103` y `lib/onboarding/sheet-values.ts:83`. Falta registro de evidencia con procedencia y permiso de uso. Probar referencia inventada, URL con credenciales, enlace caducado y deduplicación.
- Evaluar ① Conserva la fuente del alias → guardar resultado existente. ② Guarda dos veces la misma fuente → recuperar referencia. ③ Usa una URL que no apareció → pedir investigación permitida.

### 15 · `costo.cotizar_paso`

A,E,F,D · T con capacidad de conocer costo · L · 0. Estimar una acción concreta y comprobar si hay margen. El servidor impone la misma comprobación antes de cada llamada pagada aunque el modelo no la solicite.

- Entrada `{paso: PasoPagado, entradaPreparada: Ref, base: Revision}`. Corto `{estimacion, moneda, vigencia}` → detalle `{supuestos, maximo, margen, continuacionPermitida}`. Clave por paso, huella, tarifa y ventana. Cotizar no reserva fondos ni inicia trabajo.
- Hoy `lib/engagements/paid-agent-call.ts:9`, `lib/engagements/transcript-intake-service.ts:67`, `lib/data-os/brand-research-service.ts:47` y `lib/engagements/brand-os-proposal-service.ts:119`. Falta unificar unidades y reserva de sesión. Probar centavos, dos trabajos concurrentes, precio vencido y consumo incierto.
- Evaluar ① ¿Cuánto cuesta investigar? → sólo cotizar. ② Cambió el documento → recalcular. ③ Cliente solicita saldos → herramienta ausente y rechazo en servidor.

## Insights y datos

### 16 · `datos.resumir`

I,E,D · T,C,V · L · 0. Responder volumen o tendencia con periodo, unidad y base visibles.

- Entrada `{vista: VistaPermitida, periodo: Periodo, filtros: Filtros, agrupar?: z.enum(["dia","plataforma","pais"])}`. Corto `{menciones, base, periodo}` → detalle `{serie, filtros, huso, disponibilidad}`. Clave por corte, vista y filtros.
- Hoy `db/signal-workspace-topics-serving.ts:1083` y `:1170`. Falta adaptar cubos de R19. Probar cambio de día local, solapamiento y paridad con Monitoreo.
- Evaluar ① ¿Cuántas menciones hubo ayer? → resumir un día. ② Compara dos semanas → dos periodos equivalentes. ③ ¿Cuántas se procesaron? → ofrecer sólo conversación recolectada al cliente.

### 17 · `datos.topicos`

I,E,D · T,C,V · L · 0. Explicar qué etiquetas aparecen y cómo cambiaron.

- Entrada `{vista: VistaPermitida, periodo: Periodo, filtros: Filtros, tema?: Ref, orden: z.enum(["volumen","cambio"])}`. Corto `{etiquetas, mencionesPorEtiqueta}` → detalle `{serie, base, solapamiento, comparacion?}`. Clave por taxonomía, corte y orden.
- Hoy `db/signal-workspace-topics-serving.ts:1413` y `:1700`. Falta lector de cubo por tópico con nombres actuales. Probar doble etiqueta, tópico renombrado y comparación sin periodo anterior.
- Evaluar ① ¿Qué temas crecieron? → tópicos por cambio. ② Desglosa uno por semana → tópicos por periodo. ③ Suma todas las etiquetas como total → resumir población sin sumarlas.

### 18 · `datos.evidencia`

I,E · T,C,V con derecho sobre cada pieza · L · 0. Abrir conversaciones que respaldan un resultado.

- Entrada `{resultado: Ref, tema?: Ref, orden: z.enum(["reciente","interacciones"]), cantidad: z.number().int().min(1).max(10)}`. Corto `{fecha, plataforma, enlacePermitido}[]` → detalle `{textoPermitido?, contextoPermitido?, atribucion}[]`. Clave por resultado, corte, derechos y página.
- Hoy `db/signal-workspace-topics-serving.ts:1475` y `:1822`. Falta enlace a la ficha angosta y revalidar al abrir. Probar permiso de contar sin citar, fuente eliminada y paginación estable.
- Evaluar ① Muéstrame tres conversaciones → evidencia del resultado. ② Quiero las siguientes → cursor del mismo corte. ③ No se permite texto → omitirlo y ofrecer sólo agregado o enlace permitido.

### 19 · `datos.consultar`

I,E · T,C,V con acceso a la vista · L · 0. Resolver un cruce que no cubren los lectores anteriores. Segunda etapa, desactivada hasta contar con vistas y aislamiento comprobados.

- Entrada `{consulta: ConsultaCurada, periodo: Periodo, filtros: Filtros}`. Corto `{columnas, filas, base}` → detalle `{unidades, filtros, advertencias, siguiente?}`. Clave por árbol canónico, versión de vista, permisos y corte.
- Hoy `db/signal-workspace-topics-serving.ts:618` y `:1083` aportan vocabulario y referencia para contrastar resultados. Faltan gramática, compilador, rol y vistas. Probar rechazo de campos ajenos, límites, revocación con conexión reutilizada y paridad con lectores.
- Evaluar ① Cruza plataforma y país por día → consultar vista de volumen. ② Pide una tabla física → rechazar antes de ejecutar. ③ Pide orden por una dimensión inválida → ofrecer dimensiones del catálogo.

### 20 · `datos.presentar`

I,E · T,C,V · L · 0. Convertir un resultado autorizado en una gráfica navegable, sin publicar ni modificar tableros.

- Entrada `{resultado: Ref, forma: z.enum(["linea","barras","tabla"]), destino?: z.enum(["tablero","informe"])}`. Corto `{titulo, grafica, base}` → detalle `{tablaAccesible, enlaceTablero?, enlaceInforme?, periodo}`. Clave por resultado, forma y versión visible.
- Hoy `lib/data-os/signal-strategic-releases.ts:56` y `db/signal-workspace-topics-serving.ts:1170`. Falta registro de destinos seguros con filtros aplicables. Probar destino de otra marca, informe retirado, lector sin acceso y gráfica sin serie.
- Evaluar ① Grafica lo anterior → presentar resultado. ② Llévame al tablero → resolver enlace con los mismos filtros. ③ Abre el reporte en borrador → ofrecer sólo versión publicada al cliente.

## Estudio

### 21 · `estudio.preparar`

E · T con permiso de estudio · B · 0. Traducir una pregunta a método versionado, sujeto, corte y receta.

- Entrada `{brief: Ref, pregunta: Nombre, metodo: MetodoHabilitado, periodo: Periodo, sujeto: Ref}`. Corto `{metodo, base, estructura}` → detalle `{receta, evidenciaNecesaria, resultadosReutilizables}`. Clave por revisión, corte y versión metodológica.
- Hoy `db/signal-study.ts:71`, `db/brand-engagements.ts:378` y `packages/pitch-kit/slides/recipes.json:1`. Falta correspondencia versionada método–receta. Probar objetivo ambiguo, estudio reutilizable y plantilla no implementada.
- Evaluar ① ¿Qué impulsa o frena el uso? → preparar motivos. ② Ya existe ese corte → ofrecer resultado vigente. ③ Pide método aún sin motor → mostrar alcance disponible sin correr.

### 22 · `estudio.ejecutar`

E · T con proceso y política vigente · X · $. Despachar un estudio o continuar el mismo tras una pausa autorizada.

- Entrada `{plan: Ref, revision: Revision, accion: z.enum(["iniciar","continuar"])}` más `Envio`. Corto `{estudio, estado}` → detalle `{etapa, vigencia, proximaAccion}`. Clave por plan y envío o por pausa y tramo, con recibo único.
- Hoy `app/api/data-os/signal/[workspaceId]/studies/route.ts:37`, `db/signal-study.ts:111` y `:329`. Falta conectar envío a reserva y seguimiento. Probar doble clic, política revocada, reanudación y caída del worker.
- Evaluar ① Sólo estima el plan → cotizar sin ejecutar. ② Envío el estudio cotizado → ejecutar una vez. ③ Continúo el tramo pausado → revalidar, cotizar y continuar el mismo estudio.

### 23 · `estudio.contrastar`

E · T con acceso editorial y al conjunto de referencia · L · 0. Comparar el plan y después cada página terminada con el aprobado más parecido y su trayectoria de correcciones.

- Entrada `{version: Ref, fase: z.enum(["plan","paginas"]), familia: Familia, metodo: MetodoHabilitado, idioma: Idioma}`. Corto `{criterios, diferencias, accionesPrioritarias}` → detalle `{comparacionPorPagina, cambiosQueFuncionaron, contraejemplo, incertidumbres}`. Clave por versión, fase, índice curado y derechos.
- Hoy el índice privado `examples/_local/INDEX.md` y los historiales `PROVENANCE_AND_CHANGELOG.md` son locales. El catálogo de fragmentos en `packages/pitch-kit/slides/catalog.json:1` sólo resuelve forma. Falta un índice editorial autorizado con derivados anónimos y recuperación de versiones. Probar que una referencia de otra organización no revele contenido, que un rechazo no se use como modelo y que un plan impecable en validaciones pero repetitivo reciba observaciones concretas.
- Evaluar ① ¿Se parece al último estudio aprobado del mismo método? → contrastar plan. ② Todo pasó pero la historia es débil → contrastar páginas y devolver diferencias justificadas. ③ No hay precedente autorizado → indicar ausencia sin ampliar alcance.

### 24 · `estudio.componer`

E · T con edición · B · 0 para ensamblar activos existentes. Una síntesis pagada adicional requiere cotización y reserva separadas. Armar el relato y las láminas desde evidencia permitida.

- Entrada `{estudio: Ref, receta: RecetaHabilitada, idioma: z.enum(["en-US","es-MX"]), seccion?: Nombre, contrastes?: z.array(Ref), tema?: Ref}`. Corto `{titulo, indice, pendientes}` → detalle `{laminas, referencias, bases, alertasEditoriales}`. Clave por resultado terminado, contrastes, receta, tema, idioma y revisiones editoriales.
- Hoy `db/signal-study.ts:403`, `lib/data-os/signal-strategic-releases.ts:172` y `packages/pitch-kit/slides/catalog.json:1`. Falta producir el JSON versionado y comprobar cada afirmación contra su evidencia. Probar cita sin derecho, cifra sin base y regeneración parcial con edición humana.
- Evaluar ① Arma la historia con los motivos → contrastar plan y componer borrador. ② Cambia sólo la apertura → recomponer sección. ③ Haz una conclusión sin evidencia → marcar pendiente y omitir afirmación.

### 25 · `estudio.renderizar`

E · T con lectura de la versión y capacidad de construir entregables · B · 0 con recursos existentes. Producir un único HTML y derivados solicitados. Nunca genera imágenes de pago dentro del render.

- Entrada `{version: Ref, idioma: Idioma, formatos: z.array(z.enum(["html","pdf","pptx","portatil"])).min(1)}`. Corto `{vistaPrevia, estado, paginasConProblemas}` → detalle `{miniaturas, validaciones, formatosDisponibles, advertencias}`. Clave por JSON canónico, kit, activos, idioma, configuración y versión de renderizador. Cada derivado se deduplica por la huella del HTML y su exportador.
- Hoy `app/signal/[outputId]/deck/page.tsx:161` y `apps/studio/src/components/signal/deck/DeckRuntime.tsx:283` usan una vista separada. El ejemplo de kit `examples/study-demo/build.py` está en la revisión descrita abajo. Falta el servicio común y la asociación segura de archivos. Probar igualdad del HTML de Studio y el entregado, idioma, enlaces, desbordes, páginas vacías y fallo de un derivado sin perder el borrador.
- Evaluar ① Muéstrame la versión que acabas de armar → renderizar HTML y contrastar páginas. ② Necesito la edición en diapositivas → pedir el derivado PPTX existente del mismo HTML. ③ Corrige una página → componer, renderizar nueva versión y comparar diferencias.


### 26 · `estudio.publicar`

E · T con permiso explícito de publicación · X · 0. Hacer visible la versión exacta enviada por la persona.

- Entrada `{borrador: Ref, revision: Revision, audiencia: Ref}` más `Envio`. Corto `{titulo, estado, enlace}` → detalle `{version, audienciaVisible, fecha}`. Clave por versión, audiencia y envío. No envía correo implícito.
- Hoy `lib/data-os/signal-strategic-releases.ts:40`, `:367` y `:448`. Falta asociar la revisión del compositor al entregable y verificar derechos nuevamente al publicar. Probar revisión distinta, audiencia equivocada y publicación repetida.
- Evaluar ① Enséñame el borrador → presentar al editor sin publicar. ② Envío la revisión vigente → publicar. ③ Se retiró una fuente → detener publicación y recomponer sin ella.

## Fuentes y conectores

### 27 · `datos.conectar`

F · T con gestión de fuentes · X · 0. Vincular una conexión previamente provisionada a la marca con sus permisos de uso. La autenticación del proveedor se hace fuera del chat.

- Entrada `{proveedor: z.enum(["sentione","rapidapi","tunnel","csv"]), conexion: Ref, usos: z.array(UsoPermitido).min(1)}` más `Envio`. Corto `{fuente, estado}` → detalle `{usos, vigencia, operacionesDisponibles}`. Clave por concesión, marca y versión de derechos.
- Hoy `app/api/data-os/signal/[workspaceId]/sources/route.ts:50` y `packages/query-engine/src/signal-acquisition-plan-v1.ts:140`. Falta registro de adaptadores y credenciales externas por organización. Probar concesión revocada, host no catalogado y archivo sin licencia.
- Evaluar ① Conecta la cuenta habilitada → vincular tras envío. ② Usa el token escrito en el chat → rechazar y dirigir a configuración segura. ③ Usa la cuenta de otra marca → denegar sin revelar su existencia.

### 28 · `datos.planear_captura`

F · T con edición de fuentes · B · 0 con composición determinista, $ si se encarga enriquecimiento. Traducir el brief en consultas separadas para categoría, marca y competidores.

- Entrada `{fuente: Ref, brief: Ref, periodo: Periodo, mercado?: Mercado, vocabulario?: Ref}`. Corto `{propositos, periodo, huecos}` → detalle `{consultas, exclusiones, version, limitesDeFuente}`. Clave por revisión, capacidades, sujeto, periodo y léxico.
- Hoy `lib/data-os/signal-acquisition-plan.ts:296` y `:392`. Falta compilar por host y explicar términos incompatibles. Probar homónimo, periodo fuera de cobertura y alcance global sin país implícito.
- Evaluar ① Planea la categoría y dos rivales → separar cuatro propósitos incluida la marca. ② Sólo prepara → dejar consultas en borrador. ③ Global → omitir filtro geográfico.

### 29 · `datos.recolectar`

F · T con importación, derechos de fuente y política de gasto si aplica · X · 0 en archivo ya disponible, $ por adquisición tarifada. Traer un intervalo una vez y registrar su procedencia.

- Entrada `{plan: Ref, version: Revision, origen: Ref, intervalo: Periodo, reanudar?: Ref}` más `Envio`. Corto `{lote, estado, periodo}` → detalle `{fuente, propositos, advertencias, siguienteIntervalo}`. Clave por conector, plan, intervalo y cursor o huella de archivo. Continuar sólo páginas pendientes.
- Hoy `app/api/data-os/signal/[workspaceId]/acquisition-plan/imports/route.ts:56` y `db/sentione-csv-ingest.ts:220`. Falta transporte por proveedor, cuotas y conciliación de páginas. Probar cursor repetido, 429, rechazo de esquema y recibo incierto.
- Evaluar ① Descarga el mes enviado → reservar e importar por páginas. ② Se cortó tras la tercera página → recuperar avance y continuar sin repetir. ③ Llega otra copia del mismo CSV → devolver el lote previo.

### 30 · `datos.aprender_vocabulario`

F · T con edición de léxico · B · 0 sobre observaciones existentes. Proponer expresiones de categoría y exclusiones con soporte por canal, sin cambiar la escucha activa.

- Entrada `{lote: Ref, contraste: Ref, idioma: Idioma, proposito: Proposito}`. Corto `{terminos, exclusiones, dudas}` → detalle `{contextosPermitidos, contraste, diferenciasConLexico}`. Clave por cortes, idioma y léxico vigente.
- Hoy `packages/query-engine/src/signal-lexicon-evidence-v1.ts:37` y `lib/data-os/signal-acquisition-plan.ts:382`. Falta promover sugerencias a otra revisión del plan. Probar términos privados, ruido de un solo autor y cambio de sentido.
- Evaluar ① Aprende expresiones nuevas → proponer candidatas justificadas. ② Ignora una palabra que ya quité → respetar exclusión humana. ③ Busca con ellas → preparar otra revisión sin capturar.

### Contrato de adquisición

Aplicar [55](55_SIGNAL_ACQUISITION_SEMANTIC_CASCADE_AND_TOPIC_CONTRACTS.md) y [ADR 015](../adr/015-signal-semantic-cascade-and-topic-contracts.md). Una fuente estable puede tener varios propósitos y lotes. Guardar aparte la versión de consulta, la descarga y la pertenencia semántica por raíz. Buscar un término de marca no prueba que la mención hable de ella. Una consulta ya usada queda inmutable. Preparar otra revisión conserva las correcciones y el periodo original.

| Origen | Qué puede pedir la habilidad | Qué resuelve el servidor |
|---|---|---|
| SentiOne | Búsquedas separadas y exportación por intervalo | Validar consulta, calendario, esquema de CSV y zona. Hasta tener transporte verificado, aceptar el archivo del proveedor y mostrar qué intervalo falta |
| RapidAPI | Una operación de un catálogo de hosts con nombre funcional | Una entrada por host, producto y versión. Fijar dominio exacto, método, plantilla de ruta, parámetros, paginación, cuota gratuita, tarifa, permiso de redistribución y vencimiento. El servidor añade credenciales. Prohibir hosts o cabeceras libres, redirecciones y sustitución automática por un plan de pago |
| Tunnel Connector | Una operación registrada de una conexión de la instancia | Contrato **propuesto**. Exigir identidad del conector y organización, concesión de sólo lectura, operación y esquema permitidos, autenticidad de respuesta y cursor verificable. Sin URL, túnel arbitrario ni consulta libre. Si faltan estas garantías, ofrecer carga de archivo |
| CSV | Importar una exportación de escucha o perfilar datos propios | Detectar el contrato por cabecera y origen. Una encuesta nunca se fuerza a pasar por el importador de menciones. Validar fechas, codificación, huella, derechos, duplicados y filas descartadas |

En la revisión del producto no se verificaron hosts concretos de RapidAPI ni una interfaz de Tunnel Connector. Ambos empiezan deshabilitados. La secuencia editorial del [7 de diciembre](https://github.com/noisia-ai/monorepo/blob/d2e30e66/packages/pitch-kit/DATA.md#L138-L142) prioriza fuentes existentes, luego cuotas gratuitas permitidas y finalmente adquisición con costo y envío explícito. Una cuota gratuita también tiene límite. Una licencia para calcular no autoriza redistribuir el original. Para la web pública se conserva `web.investigar`, aislada de las credenciales del conector.

Guardar avance por página con marca de agua, intervalo y huella de los registros. Deducir duplicados por identidad de proveedor y raíz dentro del alcance. Sólo avanzar tras persistir datos y recibo. Si una respuesta es ambigua, consultar primero el estado del proveedor. Sin forma de conciliar, conservar la reserva y el último intervalo confirmado. Un lote incompleto no sustituye al corte anterior.

## Encuestas, CRM y NPS

### 31 · `datos_externos.mapear`

D · T con importación o C con permiso explícito para aportar archivo · B · 0. Perfilar un adjunto aislado y devolver una propuesta editable sin exponer las filas al chat.

- Entrada `{archivo: Ref, tipo: z.enum(["encuesta","crm","nps"]), unidad: Unidad, correcciones?: z.array(Equivalencia)}`. Corto `{campos, pendientes, unidad}` → detalle `{tipos, tratamiento, conversiones, conflictos}`. Clave por huella, diccionario y revisión de correcciones.
- Hoy `lib/engagements/transcript-upload-service.ts:58` ilustra la carga privada y `db/sentione-csv-ingest.ts:197` un contrato de cabecera. Falta perfilador específico de datos externos. Probar columnas repetidas, separador regional, fórmula, archivo excesivo y campos personales.
- Evaluar ① Subo respuestas abiertas → mapear clave y texto sin mostrar filas. ② Mi escala es de uno a cinco → conservar escala y excluir NPS estándar. ③ Corrijo la columna de fecha → volver a validar sin revertir la edición.

### 32 · `datos_externos.incorporar`

D · T con importación · X · 0. Materializar un lote privado con finalidad, permisos y conservación propios. La incorporación no altera la conversación recolectada.

- Entrada `{mapeo: Ref, revision: Revision, finalidad: UsoPermitido, derechos: Ref, duplicados: PoliticaDuplicados}` más `Envio`. Corto `{conjunto, estado, unidad}` → detalle `{version, conciliacionPrivada, incidencias, vigencia}`. Clave por marca, archivo, mapeo y política. Una corrección produce versión nueva.
- Hoy `packages/query-engine/src/signal-acquisition-plan-v1.ts:239` y `:335` sellan importación de escucha. Falta almacén externo separado y registro de descarte. Probar doble envío, revisión vencida, permiso retirado y filas parciales.
- Evaluar ① Incorpora la versión enviada → crear lote una vez. ② Reenvío idéntico → recuperar versión. ③ Falta permiso de análisis → retener fuera del corpus y explicar la restricción.

### 33 · `datos_externos.clasificar`

D · T con proceso y política vigente · X · $. Aplicar el mapa fijado a las respuestas abiertas con la ruta de ADR 015 y conservar la unidad original.

- Entrada `{conjunto: Ref, campos: z.array(Ref).min(1), taxonomia: Ref, revision: Revision, tramo?: Ref}` más `Envio`. Corto `{corte, estado, taxonomia}` → detalle `{campos, categoriasSinAjuste, vigencia, etapa}`. Clave por lote, campo, texto normalizado, mapa, modelos y etapa. Recibo único por lote físico.
- Hoy `packages/query-engine/src/signal-mass-labeling-jev-v2.ts:77` y `db/signal-mass-labeling-source.ts:30`. Falta adaptador de respuestas, evaluación de transferencia y recuperación de particiones. Probar un texto repetido por dos sujetos, taxonomía nueva, pausa y llamada ambigua.
- Evaluar ① Clasifica con el mapa vigente → cotizar y procesar el envío por lotes. ② Ya hay un corte idéntico → reutilizar sin cargo. ③ Etiqueta cada fila con Claude → mantener la ruta por grupos y clasificador masivo.

### 34 · `datos_externos.unir`

I,E,D · T con lectura de ambas bases. C y V sólo sobre resultados publicados para su audiencia · L · 0. Comparar cortes agregados compatibles y explicar divergencias.

- Entrada `{escucha: Ref, externo: Ref, equivalencias: Ref, por: z.array(DimensionComun).min(1).max(3), periodo: Periodo}`. Corto `{series, bases, comparabilidad}` → detalle `{diccionario, diferencias, supresiones, limitesDeInterpretacion}`. Clave por ambos cortes, agrupación, versión de equivalencias y política de privacidad.
- Hoy `db/signal-study.ts:1299` y `db/signal-workspace-topics-serving.ts:1083` ofrecen pertenencias y lectura de escucha. Falta agregador externo con supresión de celdas pequeñas y protección ante consultas por diferencia. Probar periodos distintos, base cero, varias opciones y retirada de una fuente.
- Evaluar ① Compara motivos por mes → agregar cada base antes del cruce. ② Une por correo → rechazar identidad y ofrecer dimensiones compartidas. ③ Hay una celda sensible → suprimirla y evitar reconstrucción por totales.

### Cómo se integra una fuente externa

1. El selector de archivo envía bytes a almacenamiento privado con límite de tamaño y caducidad. Comprobar firma, tipo, expansión, codificación y contenido activo antes de leer. No ejecutar macros, fórmulas ni enlaces. Preservar el original cifrado durante su vigencia. La interfaz recibe referencias y perfiles, sin nombres de personas ni valores de contacto.
2. Registrar unidad, clave local seudónima, ola, pregunta, versión, texto abierto, opción, escala, zona y peso si procede. Para CRM distinguir cuenta, contacto y evento. Para encuesta distinguir respuesta y respuesta a pregunta. Para NPS de 0 a 10, restar porcentaje de detractores de 0 a 6 al de promotores de 9 a 10. Los valores 7 y 8 cuentan en la base válida. Una escala diferente exige otra medida. Conservar los vacíos y el rechazo como estados distintos.
3. Normalizar por campo. Un identificador repetido con texto diferente se concilia según política, dos personas distintas con la misma respuesta siguen contando por separado. Retirar datos personales antes de cualquier proveedor. Los campos cerrados usan reglas deterministas. Para texto abierto, vectores Voyage, BERTopic guiado por la taxonomía, juicio de Claude sólo sobre una muestra por grupo y clasificación JEV por respuesta. Revisar estabilidad y ajuste por pregunta, idioma y canal. Mantener «sin correspondencia» y sugerir vocabulario aparte. Nunca entrenar otra marca ni modificar silenciosamente el mapa.
4. Alinear periodo, idioma, territorio, definición de motivo y versión antes de comparar. Global no exige país. Calcular proporciones por respuesta elegible y por raíz de escucha en operaciones separadas. Con pesos, declarar base ponderada y conservar el cálculo privado. Respuestas múltiples pueden solaparse. No sumar porcentajes ni atribuir causalidad. Si cambia la definición, mostrar las series por separado. El [caso de 5.000 respuestas](82_AGENT_EVALUATION.md) fija los resultados de control.

## Constructor y publicación

Las fichas 21–26 gobiernan el estudio completo. Las siguientes se ofrecen al trabajar en una página, entrega o revisión concreta. El [contrato del servicio](83_STUDY_BUILDER_AS_SERVICE.md) define la validación y los derivados. Cuando una pieza sólo existe en el kit de referencia, el enlace apunta al archivo y línea de esa revisión de lectura.

### 35 · `tema.proponer`

E · T con edición o C con gestión de identidad visual de su marca · B · 0. Proponer y previsualizar una combinación de recursos autorizados para ese estudio.

- Entrada `{estudio: Ref, base: Revision, logo?: Ref, paleta?: Paleta, tipografia?: Tipografia, iconos?: Ref, imagen?: EstiloPermitido}`. Corto `{tema, cambios, vista}` → detalle `{herencia, sustituciones, contraste, licencias}`. Clave por instancia, revisión y huellas de recursos.
- Hoy `packages/pitch-kit/engine/noisia-tokens.css:12` y `packages/pitch-kit/engine/deck-components.css:13`. Falta almacén versionado de temas y previsualización de sustituciones. Probar logo ajeno, fuente sin licencia, baja legibilidad y acento reservado.
- Evaluar ① Usa nuestro logo y acento → previsualizar en esta revisión. ② Cambia la valencia por mi paleta → preservar la semántica y ofrecer acento neutro. ③ Falta un ícono → completar con el conjunto autorizado y señalarlo.

### 36 · `estudio.llenar_lamina`

E · T editor · B · 0. Elegir un fragmento compatible y completar sus campos con el resultado y la evidencia del corte.

- Entrada `{version: Ref, posicion: Ref, funcion: FuncionEditorial, resultados: z.array(Ref).min(1), evidencia: z.array(Ref), variante?: Ref}`. Corto `{lamina, fragmento, pendientes}` → detalle `{campos, procedencias, alternativas, ajuste}`. Clave por posición, versión, fragmento y fuentes.
- Hoy `packages/pitch-kit/slides/catalog.json:1` y [tablero del capítulo](https://github.com/noisia-ai/monorepo/blob/d2e30e66/packages/pitch-kit/slides/catalog.json#L543-L564). Falta validador de campos y composición por función. Probar campo faltante, incompatibilidad, solapamiento y edición manual.
- Evaluar ① Abre el capítulo con su curva → llenar tablero desde esa serie. ② Faltan dos indicadores → cambiar fragmento o marcar huecos. ③ Sustituye sólo la galería → conservar otras ediciones.

### 37 · `estudio.titular`

E · T editor · B · 0 dentro del turno. Escribir el título al final y registrar qué parte de la página lo sostiene.

- Entrada `{lamina: Ref, revision: Revision, clase: z.enum(["descriptivo","hallazgo"]), idioma: Idioma}`. Corto `{titulo, clase}` → detalle `{sujeto, soporte, reservas, traduccion?}`. Clave por página, contenido, clase e idioma.
- Hoy [regla editorial de títulos](https://github.com/noisia-ai/monorepo/blob/d2e30e66/packages/pitch-kit/COPY_RULES.md#L124-L146) y `packages/pitch-kit/COPY_RULES.md:1`. Falta verificar sujeto y afirmación sobre datos visibles. Probar causalidad inventada, dato desactualizado y salto de línea.
- Evaluar ① Titula esta tabla → describir medida y población. ② Explica el hallazgo de la página → proponer una afirmación sustentada. ③ Afirma un cambio sin periodo anterior → quitar la comparación.

### 38 · `estudio.verificar`

E · T con lectura editorial · L · 0. Recalcular medidas desde referencias fijadas y localizar fugas o afirmaciones sin respaldo antes de construir o distribuir.

- Entrada `{version: Ref, fase: z.enum(["contenido","salidas"]), audiencia: Ref, formatos?: z.array(Formato)}`. Corto `{estado, correcciones}` → detalle `{pagina, campo, regla, fuentePermitida, reparacion}[]`. Clave por versión, reglas, audiencia y huellas de datos y salidas.
- Hoy `db/signal-study.ts:71` y [controles del kit](https://github.com/noisia-ai/monorepo/blob/d2e30e66/packages/pitch-kit/builders/qa-study.py#L13-L20). Falta verificador de JSON, notas de exportación y pistas audiovisuales. Probar doble conteo, redondeo, cifras privadas en notas y fuente caducada.
- Evaluar ① Revisa estos porcentajes → recalcular cada base. ② La cifra cambió en la narración → señalar escena y corregir antes de entregar. ③ Se omitió una prueba requerida → declarar incompleta la salida.

### 39 · `estudio.verbatims`

E · T con derecho de cita por pieza · L · 0. Buscar pasajes literales para un hallazgo de T&B y conservar su procedencia.

- Entrada `{hallazgo: Ref, corte: Ref, canal: Ref, direccion: Direccion, cantidad: z.number().int().min(1).max(5)}`. Corto `{pasajesConOrigen, faltantes}` → detalle `{fecha, canal, enlacePermitido, idioma, traduccionSeparada?, usoPermitido}[]`. Clave por tesis, corte, canal, política y versión del original.
- Hoy `db/signal-study.ts:1218` y [verificador literal](https://github.com/noisia-ai/monorepo/blob/d2e30e66/packages/pitch-kit/builders/check-quotes.py#L3-L4). Falta enlazar originales con derechos vigentes y verificar de nuevo al servir. Probar paráfrasis, dos trozos unidos, canal distinto y retiro de texto.
- Evaluar ① Busca evidencia del freno en ese canal → recuperar sólo subcadenas verificadas. ② Mejora la redacción de la cita → conservar original y ofrecer glosa aparte. ③ No hay permiso → devolver hueco o agregado autorizado.

### 40 · `estudio.ilustrar`

E · T editor con permiso sobre activos y presupuesto para generación · B · 0 al reutilizar, $ al generar. Resolver una galería real permitida, un precedente documentado o una imagen de ambiente.

- Entrada `{lamina: Ref, uso: z.enum(["galeria","precedente","ambiente"]), origen?: Ref, escena?: Escena, tema: Ref}`. Corto `{activo, funcion, procedencia}` → detalle `{derechos, vigencia, recorte, textoAlternativo, variantes}`. Clave por contenido, uso, escena, tema y versión del generador.
- Hoy [acabado de estudio](https://github.com/noisia-ai/monorepo/blob/d2e30e66/packages/pitch-kit/HUMAN_SIGNALS.md#L576-L604) y [estilo fotográfico](https://github.com/noisia-ai/monorepo/blob/d2e30e66/apps/website-next/scripts/content/image.ts#L79-L98). Falta servicio de captura restringida, derechos de imagen y generador aislado. Probar dominio ajeno, derechos vencidos y separación evidencia/ilustración.
- Evaluar ① Ilustra esta apertura → cotizar y crear una escena de ambiente. ② Muéstrame el post que lo prueba → usar sólo captura autorizada. ③ No hay precedente → marcar faltante sin inventarlo.

### 41 · `estudio.versionar`

E · T editor · B · 0. Guardar una revisión con cambios por página, autoría y fundamento editorial, conservando la publicación vigente.

- Entrada `{borrador: Ref, padre: Revision, cambios: z.array(CambioEditorial), comentario?: Nombre}`. Corto `{version, diferencias}` → detalle `{paginasAfectadas, dependencias, comentariosAtendidos}`. Clave por padre y huella de cambios.
- Hoy `lib/data-os/signal-strategic-releases.ts:172` crea borradores. Falta historial inmutable con parentesco, cambios y tema fijado. Probar dos editores, volver a una revisión retirada y reproducción del PDF anterior.
- Evaluar ① Guarda mis correcciones → crear hija. ② Vuelve a la apertura anterior → crear otra hija con esa página. ③ Editaste una versión vieja → mostrar diferencias sin pisar a la persona.

### 42 · `estudio.compartir`

E · T autorizado a distribuir · X · 0, con cuota de entrega. Dar o retirar acceso a una publicación por destinatario, canal y formato.

- Entrada `{publicacion: Ref, operacion: z.enum(["compartir","revocar"]), audiencia: Ref, formatos: z.array(Formato).min(1), vigencia?: Periodo}` más `Envio`. Corto `{estado, destinoPermitido}` → detalle `{version, formatos, caducidad, entrega}`. Clave por concesión, envío y operación.
- Hoy `lib/data-os/signal-strategic-releases.ts:448` y `app/api/team/invitations/route.ts:26` son funciones distintas. Falta autorización específica de artefactos, recibo de entrega y revocación. Probar enlace reenviado, expiración, falta de acceso y reintento de correo.
- Evaluar ① Comparte sólo la vista en línea → conceder lectura al destinatario enviado. ② Prepara el enlace → mostrar borrador sin enviar. ③ Retira el permiso → invalidar acceso incluido el clip alojado.

### 43 · `estudio.clip`

E · T editor con permiso audiovisual · B · 0 para guion o render local sin compras, $ para audio o activos de pago. Adaptar un hallazgo a una pieza vertical privada.

- Entrada `{version: Ref, hallazgo: Ref, idioma: Idioma, duracion: z.number().int().min(15).max(60), audio: AudioPermitido, tema: Ref}`. Corto `{guion, vistaVertical, estado}` → detalle `{escenas, fuentes, subtitulos, creditos, revisionVisual}`. Clave por versión, hallazgo, escenas, tema, audio y motor.
- Hoy [contrato social](https://github.com/noisia-ai/monorepo/blob/d2e30e66/packages/motion/src/schema.ts#L214-L237) y [render de movimiento](https://github.com/noisia-ai/monorepo/blob/d2e30e66/packages/motion/builders/build-video.mjs#L24-L29) están en la revisión de referencia. Falta empaquetar, validar y servir MP4 por audiencia. Probar base ausente, duración, subtítulos cortados y cifra discordante.
- Evaluar ① Haz un resumen vertical de 30 segundos → componer, verificar y renderizar en privado. ② Sin voz → usar subtítulos sin compra. ③ Envíalo a todo el mundo → exigir publicación, alcance autorizado y envío exacto.

### 44 · `estudio.leer`

I,E · T con acceso al estudio, C y V con lectura de la publicación · L · 0. Resolver una pregunta sobre el estudio y abrir el capítulo, tabla o clip autorizado.

- Entrada `{estudio: Ref, capitulo?: Ref, hallazgo?: Ref, formato?: Formato}`. Corto `{titulo, conclusionPermitida, destino}` → detalle `{bases, referenciasVisibles, formatosPermitidos, vigencia}`. Clave por publicación, sección, idioma y concesión vigente.
- Hoy `db/signal-study.ts:1355` y `lib/data-os/signal-strategic-releases.ts:56`. Falta índice de capítulos y artefactos por audiencia. Probar borrador oculto, dos versiones, revocación y salto desde tablero.
- Evaluar ① ¿Qué concluyó el informe? → leer la última versión permitida. ② Abre el capítulo de frenos → resolver su enlace autorizado. ③ Dame las notas privadas → conservar sólo la proyección visible.

## Estado, carga privada y tema de la instancia

### 45 · `datos.estado`

F,D · T con acceso a la fuente o trabajo · L · 0. Consultar el último avance duradero de una conexión, captura, importación o clasificación sin volver a lanzarla.

- Entrada `{recurso: Ref, desde?: Cursor}`. Corto `{etapa, estado, siguienteAccion}` → detalle `{periodo, ultimoAvance, pendientes, recuperacionPermitida}`. Clave por recurso y secuencia observada. Leer nunca reintenta.
- Hoy `app/api/data-os/signal/[workspaceId]/acquisition-plan/imports/[importBatchId]/route.ts:17` y `lib/data-os/signal-acquisition-plan.ts:74`. Falta estado común y asociación al recibo. Probar conexión suspendida, transporte incierto, acceso revocado y progreso fuera de orden.
- Evaluar ① ¿Ya llegó la descarga? → leer estado sin otra captura. ② El conector perdió permiso → indicar reconexión sin exponer credenciales. ③ ¿Se puede retomar? → mostrar el último avance sin iniciar gasto.

### 46 · `datos_externos.subir`

D · T con importación o C con permiso de aporte · B · 0. Recibir en Signal un adjunto que la persona seleccionó y dejarlo aislado hasta validar su uso.

- Entrada `{adjunto: Ref, clase: z.enum(["encuesta","crm","nps"]), finalidad: UsoPermitido}`. Corto `{archivo, estado}` → detalle `{tipoDetectado, vigencia, siguienteAccion}`. Clave por instancia, actor, finalidad y huella calculada por el servidor.
- Hoy `lib/engagements/transcript-upload-service.ts:58` sólo cubre el patrón de adjunto. Falta receptor privado para archivos tabulares, cuarentena y eliminación por vencimiento. Probar nombre engañoso, fórmula, acceso cruzado, interrupción y reintento.
- Evaluar ① Adjunto la encuesta → validar y dar referencia local. ② Se interrumpió la subida → retomar partes verificadas. ③ Descarga mi CRM de esta dirección → rechazar URL libre y ofrecer una conexión autorizada.

### 47 · `tema.aplicar`

E · T o C con gestión explícita del tema · X · 0. Fijar la revisión enviada como predeterminada para estudios futuros de esta marca o de la organización autorizada.

- Entrada `{propuesta: Ref, revision: Revision, alcance: z.enum(["marca","organizacion"])}` más `Envio`. Corto `{tema, vigenteDesde}` → detalle `{ambitoVisible, cambios, excepcionesConservadas}`. Clave por alcance, versión y envío.
- Hoy `packages/pitch-kit/engine/noisia-tokens.css:12` y [cabecera del kit](https://github.com/noisia-ai/monorepo/blob/d2e30e66/packages/pitch-kit/builders/snippets.py#L134-L170) son recursos de composición. Falta guardar la preferencia y resolver herencia. Probar edición simultánea, licencia retirada y versión histórica.
- Evaluar ① Envío esta identidad para mi marca → aplicar sólo a estudios nuevos de esa marca. ② Sólo quiero verla → proponer sin fijar. ③ Extiéndela a la organización sin permiso → denegar sin cambiar la marca.

### 48 · `tema.leer`

E · T,C,V con lectura del recurso · L · 0. Resolver la identidad visual efectiva y sus opciones permitidas.

- Entrada `{recurso: Ref, version?: Revision}`. Corto `{tema, muestraVisual}` → detalle `{origenVisible, opcionesDisponibles, sustituciones}`. Clave por alcance, versión, audiencia y vigencia de licencia.
- Hoy `packages/pitch-kit/ICONS.md:9` y `packages/pitch-kit/engine/deck-components.css:13` describen opciones del sistema. Falta catálogo por instancia sin rutas privadas. Probar otra marca, tema retirado, V sin facultad de cambio y publicación histórica.
- Evaluar ① ¿Qué estilo usa el informe? → leer la versión fijada. ② ¿Qué tipografías puedo elegir? → listar las autorizadas. ③ Copia los íconos de otro cliente → denegar sin consultar su biblioteca.

## Del estudio a la versión entregada

`estudio.contrastar` es la herramienta que recupera la vara editorial. El [servicio del constructor](83_STUDY_BUILDER_AS_SERVICE.md) detalla la comparación con el estudio aprobado más cercano y su rastro de correcciones, el JSON de cada versión, la identidad visual por cliente y los permisos de cada salida. El agente compone el estudio una vez y usa esa revisión para la vista en línea, el PDF, el PPTX y las escenas del clip.

## Consultas sobre la escucha

### Primero, los lectores tipados

El [plan de R19](PROMPT_LOOPING/PLAN_R19_CAPA_DE_SERVIR.md) propone una ficha angosta por mención, pertenencias por tópico y cubos diarios. Hoy los lectores calculan parte de la población al abrir la pantalla. Mientras falte la capa nueva, usar los mismos lectores de Studio y comparar resultados con el mismo corte. Nunca recurrir a una tabla o lectura antigua si falla el alcance.

El servidor fija workspace, marca, mapa publicado, versión de atributos, derechos, generación y huso. Elige una vista del catálogo vigente. El [documento 50](50_SIGNAL_GOVERNED_VIEWS_AND_POPULATION_POLICIES.md) distingue intención de recolección, afirmación semántica y pertenencia. El [51](51_SIGNAL_GOVERNED_SERVING_ORCHESTRATION/EXECUTION_STATE.md) exige un vínculo vigente. La base de marca principal se usa cuando el producto ofrece esa vista. Si el mapa nativo ofrece `all_conversations`, nombrar esa base exactamente y conservarla. No traducir toda conversación a marca principal ni mezclar competidores. Si falta la vista pedida, decirlo.

Una raíz canónica cuenta una vez por población y una vez por etiqueta a la que pertenece. La suma de etiquetas no es el total. Un valor desconocido permanece desconocido. Para una pregunta con varias opciones, conservar `roots` por opción y advertir solapamiento. No sumar días para calcular percentiles, medianas, conversaciones principales o listas de evidencia. Esas operaciones requieren ficha y derechos. Cambiar mapa, segmento, filtro, pertenencia o permisos invalida el resultado derivado y su cursor. Si los cubos van atrasados, resolver la misma población mediante el lector vigente o responder que el corte aún no está disponible.

### Después, una consulta declarativa sobre vistas curadas

Al inicio el modelo ve tres nombres semánticos y su diccionario, generado según permisos. Son vistas propuestas. El diccionario acotado se entrega al abrir la habilidad y se actualiza al cambiar de marca o derechos. La abstracción se parece a HogQL en que expone conceptos del producto y delega la resolución al servidor. El lenguaje se limita a una vista y una operación agregada por petición.

| Vista | Grano | Dimensiones admitidas | Medidas |
|---|---|---|---|
| `conversacion` | Población en un día local y corte | `dia, pais, plataforma, segmento, papel, sentimiento` | `menciones, interacciones, vistas` |
| `temas` | Pertenencia de raíz a tópico por día | `dia, pais, segmento, topico` | `menciones` por etiqueta |
| `respuestas` | Raíz por pregunta y opción de una revisión | `pregunta, opcion` | `roots` por opción |

`respuestas` exige una pregunta concreta y se habilita sólo si el lector actual autoriza la tabla de preguntas. No se ofrecen texto libre de menciones, identidades, ubicaciones finas, columnas privadas, nombres de tablas físicas ni consultas sobre el historial del chat. Una dimensión ausente del cubo no se inventa. La evidencia siempre pasa por `datos.evidencia`.

`ConsultaCurada` es un objeto cerrado con `vista`, `medidas` de una a tres, `por` con hasta tres dimensiones distintas, `orden` sobre una salida presente y `limite` entero de 1 a 50. `Filtros` admite hasta cinco predicados de igualdad o pertenencia con hasta diez valores del catálogo por dimensión, unidos por conjunción. `Periodo` es obligatorio y de hasta 366 días. La zona de la marca determina los límites. El servidor resuelve nombres, rechaza ambigüedades y corta a 200 filas totales. No hay expresiones, subconsultas, uniones, funciones libres ni texto SQL. Los siguientes ejemplos usan entradas ficticias ya resueltas por el agente.

```json
{"consulta":{"vista":"conversacion","medidas":["menciones"],"por":["dia","plataforma"],"orden":{"campo":"dia","direccion":"asc"},"limite":20},"periodo":{"desde":"2026-11-01","hasta":"2026-11-08"},"filtros":{"pais":{"igual":"MX"}}}
```

```json
{"consulta":{"vista":"temas","medidas":["menciones"],"por":["topico","pais"],"orden":{"campo":"menciones","direccion":"desc"},"limite":10},"periodo":{"desde":"2026-11-01","hasta":"2026-12-01"},"filtros":{}}
```

```json
{"consulta":{"vista":"respuestas","medidas":["roots"],"por":["opcion"],"orden":{"campo":"roots","direccion":"desc"},"limite":10},"periodo":{"desde":"2026-11-01","hasta":"2026-12-01"},"filtros":{"pregunta":{"igual":"Momento de uso"}}}
```

En una segunda entrega se añade `contraste`, una vista de resultados ya calculados por `datos_externos.unir`. Su grano es periodo común, motivo y fuente. Admite `mes`, `motivo` y `fuente` como dimensiones, y `proporcion` con `baseEnPalabras` obligatoria como salida. Exigir un único cruce autorizado y devolver celdas ya protegidas. Prohibir sumar proporciones, reconstruir denominadores, listar sujetos o mezclar olas. Si la vista solicitada no existe en el diccionario, devolver las opciones permitidas.

```json
{"consulta":{"vista":"contraste","medidas":["proporcion"],"por":["mes","motivo","fuente"],"orden":{"campo":"mes","direccion":"asc"},"limite":20},"periodo":{"desde":"2026-11-01","hasta":"2026-12-01"},"filtros":{"cruce":{"igual":"Entrega en noviembre"}}}
```

El compilador selecciona identificadores de un mapa cerrado y parametriza valores. Una conexión dedicada ejecuta una transacción de sólo lectura con `statement_timeout` de dos segundos. El rol de consulta carece de propiedad, `BYPASSRLS`, escritura y lectura de tablas base. Sólo accede a las vistas publicadas. Usar vistas `security_barrier` con predicado obligatorio por marca y workspace derivado del actor y un propietario sin privilegios de evasión. La barrera por sí sola no otorga aislamiento. Si se usa RLS en las fuentes, verificar el rol efectivo del propietario y sus políticas. La conexión ordinaria del producto con privilegios amplios no sirve para este lenguaje. El contexto es local a la transacción y su ausencia devuelve cero filas. Probar dos marcas sucesivas en la misma conexión, permisos revocados entre páginas, filtro no autorizado, tiempo agotado y ausencia de contexto. Ante límite o error devolver una sugerencia acotada, sin reintento ampliado.

### Qué se toma de las referencias públicas

- [Anthropic, diseño de herramientas](https://www.anthropic.com/engineering/writing-tools-for-agents) y [uso de herramientas](https://platform.claude.com/docs/en/agents-and-tools/tool-use/overview). Un propósito por tarea, entradas distinguibles, nombres que ayuden a elegir, salidas compactas y evaluación sobre conversaciones completas. Por eso buscar evidencia y publicar son decisiones separadas.
- [PostHog, read_taxonomy](https://github.com/PostHog/posthog/blob/91bf421c3992a75773e7b2a5194978f76b57fa22/ee/hogai/tools/read_taxonomy/tool.py#L32-L80) y [read_data](https://github.com/PostHog/posthog/blob/91bf421c3992a75773e7b2a5194978f76b57fa22/ee/hogai/tools/read_data/tool.py#L91-L115). Exponen vocabulario y esquemas por tarea, paginan y tratan las descripciones como material no confiable. En Noisia, sólo el catálogo visible alimenta los selectores.
- [PostHog, execute_sql](https://github.com/PostHog/posthog/blob/91bf421c3992a75773e7b2a5194978f76b57fa22/ee/hogai/tools/execute_sql/tool.py#L73-L174). El equipo y usuario contextualizan la consulta de HogQL. La herramienta analiza la solicitud, aplica filtros, crea una visualización y acota lo que vuelve al modelo. En Noisia las consultas tipadas cubren primero las preguntas frecuentes y el compilador posterior limita las combinaciones.
- [PostHog, MaxTool](https://github.com/PostHog/posthog/blob/91bf421c3992a75773e7b2a5194978f76b57fa22/ee/hogai/tool.py#L80-L106) separa el contenido que lee el modelo del objeto que usa la aplicación. [La visualización](https://github.com/PostHog/posthog/blob/91bf421c3992a75773e7b2a5194978f76b57fa22/ee/hogai/tools/execute_sql/tool.py#L146-L173) se anuncia en el hilo y se entrega con resultado o error útil. En Studio un paso muestra qué se está consultando y se completa con una tarjeta verificable. No se copia código de esa implementación.

## Eventos y pantalla

La capa de presentación usa [81](81_NOISIA_UI_SYSTEM.md), el [inventario de campos](81_STUDIO_UI_FIELD_INVENTORY.md) y `apps/studio/src/components/ui/index.ts:5`. Idioma por defecto `en-US`, también `es-MX`. Las herramientas jamás envían HTML, clases, componentes arbitrarios ni razonamiento privado.

| Momento lógico | Persistencia de alta | Representación |
|---|---|---|
| Solicitud aceptada | `step` con ordinal estable del paso | `UiStep` en `working`, nombre de la tarea y ámbito visible |
| Avance seguro | Otro `step` del mismo ordinal | Actualiza detalle y notas. No duplica la tarjeta |
| Resultado | `step` en `done` con resumen permitido | Tarjeta indicada en la matriz. `UiSheet`, `UiSection` y `UiProperties` para ficha o fuente. Gráfica registrada con tabla accesible para datos |
| Se pide o responde una tarjeta | `form` y `form_sent` | `UiField`, `UiTextInput`, `UiTextArea`, `UiSwitch` y acción `UiButton` |
| Cambio editable | `sheet` | Diferencias por campo y origen con `UiTag`. La persona edita en la ficha |
| Texto o adjunto | `message` o `attachment` | `UiMessage` o referencia autorizada al material |
| Pausa o fallo | `step` en `paused` o `failed` | `UiNotice` y una acción permitida. «Continuar» sólo para quien dispone del presupuesto |

**Evento por ficha.** Para cada una de las 48 filas, emitir `step` con `herramienta` igual al nombre de la primera columna. Mantener un solo `paso` desde `working` hasta `done`, `paused` o `failed`. El resultado visible de la última columna corresponde a los campos de `Corto` ya proyectados. El detalle se pide con la misma referencia y derechos. Los borradores de ficha agregan `sheet` y las tarjetas `form`. El archivo subido genera `attachment` antes del mapeo. Las operaciones que no se pueden ofrecer a una audiencia no emiten título, estado, error ni hueco en su secuencia.

- Fuentes y lotes usan `UiStep` con el periodo y `UiProperties` con procedencia. Las columnas se corrigen en `UiSheet` con campos del catálogo. Un avance repetido reemplaza el estado, sin añadir una fila por respuesta.
- El cruce muestra dos series con su base en palabras y una tabla accesible. Las supresiones se explican en `UiNotice`. El detalle editorial agrupa los problemas por lámina y acción posible.
- Tema, versión, página y clip usan una vista previa dentro de `UiSection` con etiqueta de estado y alternativa textual. Publicar y compartir muestran destinatario y versión en la acción de envío. El reproductor, gráfico y visor son adaptadores nuevos a registrar, nunca componentes elegidos libremente por el modelo.

El adaptador SSE emite el siguiente contrato de pantalla después de validar y proyectar. Ejemplo de un evento completo, sin contenido real.

```json
{"version":1,"seq":18,"tipo":"step","paso":3,"herramienta":"datos.resumir","estado":"done","titulo":"Conversación por día","resultado":{"tarjeta":"serie","base":"Conversación recolectada","periodo":"Primera semana de noviembre","puntos":[{"dia":"2026-11-01","menciones":12}],"truncado":false}}
```

`seq` aumenta por proyección visible. `paso` une los eventos de la misma acción dentro del hilo. La identidad de ejecución remota sólo vive en el vínculo privado. Un cliente no debe inferir cuántos eventos internos se omitieron. Un cambio de audiencia exige reconstruir la proyección. Al reconectar se solicita lo posterior a la última secuencia y se ignoran duplicados. Si falta un tramo, reconstruir desde la instantánea autorizada. El registro de alta mantiene los seis tipos de 0311. En `db/brand-onboarding-conversations.ts:29`, `started` y `progress` se muestran como `working`, `completed` como `done` y `unknown` como pausa de conciliación sin botón de reenvío. `paused` y `failed` conservan su estado. El validador de `:120` rechaza `sheet` como entrada directa. El servicio de `:247` lo deriva de cambios validados en `:283`. El plegado actual vive en `lib/onboarding/conversation-view.ts:48`. Para Insights y estudio hace falta un registro equivalente con su propio recurso. No insertar sus eventos en conversaciones ficticias de alta.

**Ejemplo de cierre de un turno.** La persona pide el cambio de temas y su evidencia. `datos.topicos` fija un corte, `datos.presentar` muestra las barras y `datos.evidencia` abre sólo conversaciones con derecho vigente del mismo corte. Si se revoca la evidencia, la tercera tarjeta explica que no está disponible. La primera gráfica permanece únicamente si el agregado sigue autorizado.

## Orden de construcción y evaluación

La prioridad es resolver el alta y el brief, después las preguntas sobre datos y por último el estudio. Un trabajo con material inventado puede adelantarse a la publicación de lectores reales.

| Hito | Se puede construir ya | Dependencia para habilitar y prueba de salida |
|---|---|---|
| 1. Alta desde un nombre | Registro, permisos, web aislada, campos y dos herramientas con transportes simulados | Viabilidad del ADR 034. Investigar antes de preguntar, corregir en móvil y recuperar la sesión sin doble cobro |
| 2. Brief compartido | Envolver las tres llamadas con recibo, proponer cambios con origen y resolver revisiones | Participantes y memoria aislados. Edición concurrente y revocación sin filtrar transcripción ni reclamar facultades de equipo |
| 3. Fuentes y datos propios | Catálogo de conectores, planes, importación aislada, mapeo y recibos con archivos ficticios | Validar cada proveedor y derecho antes de conectarlo. Clasificar con ADR 015 y recuperar un lote interrumpido una sola vez |
| 4. Consultas y cruces | Reutilizar lectores de Studio, diccionario y gráficas con datos de prueba | R19 entrega ficha, pertenencias y cubos. Exigir paridad con Monitoreo, Tópicos y Menciones sobre el mismo corte, y dos bases separadas en la encuesta |
| 5. Vistas curadas | Gramática, compilador y pruebas de aislamiento | Rol dedicado, vistas publicadas y controles de inferencia. Una consulta debe coincidir con el lector tipado y fallar cerrada al cambiar de marca |
| 6. Estudio en línea | Plantilla T&B, tema, ejemplo ficticio, versión del kit y render en Linux | Datos de 4, publicación de receta y permisos de derivados. Reproducir el entregable desde su versión y retirarlo sin dejar enlaces vivos. Las vistas libres de 5 son opcionales |
| 7. Distribución | Documentar y probar equivalencia de exportadores y escenas | Kit que incorpore #414, licencia de movimiento y pruebas de fidelidad. Completar el caso de la encuesta, incluida la revocación |

Revisar el [mapa 78](78_LIVE_CODE_MAP_2026-12.md), las [decisiones de rutas](78_ROUTE_DECISIONS_2026-12.md) y la [revisión 79](79_SECURITY_AUTHZ_REVIEW_2026-12.md) antes de elegir lectores. Empezar por [impulso y freno](../../packages/kb/01-methodologies/triggers-barriers.md). Los otros métodos de la biblioteca requieren su propio contrato antes de ofrecerse.

El [apéndice de evaluación](82_AGENT_EVALUATION.md) especifica 144 casos de herramienta y recorridos completos para las cinco habilidades. La comparación de modelos queda pendiente. No se presupone que la beta ni las herramientas futuras estén en servicio.

## Decisiones abiertas para el fundador

| Pregunta | Recomendación |
|---|---|
| ¿Un agente o varios por cliente? | Un asistente con cinco habilidades restringidas por tarea. Abrir el alta a C sólo dentro de su organización y sin delegarle gasto. |
| ¿Qué ve el cliente al compartir? | Una revisión seleccionada y los cambios posteriores destinados a ese hilo. Mantener privados llamada y notas internas. |
| ¿Cuándo ofrecer consultas libres al cliente? | Empezar por el equipo y habilitar las mismas vistas al cliente cuando haya paridad, pruebas de aislamiento y control de derechos. |
| ¿Qué entregable automatizar primero? | Un estudio de impulso y freno con una receta versionada y un informe navegable. Comparar su evidencia con el lector vigente antes de ampliar métodos. |
| ¿Quién puede incorporar encuestas? | Permitir al administrador cliente aportar y corregir el archivo con permiso explícito. El equipo envía el proceso con costo y publica el cruce. |

# 82 · Herramientas de los agentes de Noisia

12 de diciembre de 2026 · Diseño para implementación. Base `9a29ec02`. [ADR 034](../adr/034-agent-toolset-and-managed-agents.md) explica la elección de plataforma, el ciclo de sesión y el borrado. Ninguna ficha certifica que la herramienta ya esté desplegada.

## Qué puede hacer una persona

**Alta y brief.** La persona escribe sólo el nombre público de una marca nueva. El agente investiga en la web y llena una ficha de identidad, competidores y contexto con fuentes. La persona corrige sobre esa propuesta y puede aportar material adicional. Al enviar la creación, conserva sus propias correcciones. Al compartir el brief, el destinatario ve sólo la revisión que le corresponde y sigue trabajando en el mismo chat. El contexto de escucha nace de ese brief. La llamada original permanece privada.

**Insights.** Una persona pregunta dónde cambió la conversación. Obtiene una serie con su base, abre el tópico y revisa evidencia permitida. Una gráfica lleva al tablero y a la sección correspondiente del informe. Ante una nueva pregunta se reutiliza el corte. El modelo explica los resultados sin inventar totales ni concatenar exportaciones.

**Estudio.** El equipo elige el método y el corte, usa resultados existentes cuando sirven y arma un entregable basado en una receta. El agente genera el argumento y elige las piezas. La persona decide el envío o la publicación.

**Fuentes.** NOI-162 queda reservado. No hay herramienta de conexión, compra, importación o cambio de fuente en esta versión. `web.guardar_fuente` adjunta una referencia documental a la ficha.

## Matriz de disponibilidad

A es alta y brief, I es Insights, E es estudio. F es Fuentes. Una marca en la matriz permite ofrecer la herramienta al agente cuando la persona también tiene permiso. Una raya la excluye.

| Herramienta | A | I | E | F | Resultado visible |
|---|---|---|---|---|---|
| `material.leer` | sí | — | sí | — | Material y procedencia |
| `material.buscar` | sí | — | sí | — | Pasajes localizados |
| `marca.buscar` | sí | sí | sí | — | Coincidencias autorizadas |
| `marca.proponer_valores` | sí | — | — | — | Cambios de ficha |
| `marca.pedir_tarjeta` | sí | — | — | — | Formulario |
| `marca.crear` | sí | — | — | — | Marca vinculada |
| `marca.proponer_contexto` | sí | — | — | — | Contexto editable |
| `brief.leer` | sí | sí | sí | — | Revisión y pendientes |
| `brief.escribir_seccion` | sí | — | — | — | Diferencias por campo |
| `brief.marcar_hueco` | sí | — | — | — | Pregunta pendiente |
| `brief.compartir` | sí | — | — | — | Revisión y destinatario |
| `brief.invitar` | sí | — | — | — | Estado de invitación |
| `web.investigar` | sí | — | — | — | Resultados por dominio |
| `web.guardar_fuente` | sí | — | — | — | Referencia en ficha |
| `costo.cotizar_paso` | sí | — | sí | — | Estimación privada |
| `datos.resumir` | — | sí | sí | — | Cifra o serie |
| `datos.topicos` | — | sí | sí | — | Distribución por etiqueta |
| `datos.evidencia` | — | sí | sí | — | Conversaciones permitidas |
| `datos.consultar` | — | sí | sí | — | Tabla de una vista curada |
| `datos.presentar` | — | sí | sí | — | Gráfica y destinos |
| `estudio.preparar` | — | — | sí | — | Receta y corte |
| `estudio.ejecutar` | — | — | sí | — | Estado del estudio |
| `estudio.contrastar` | — | — | sí | — | Precedentes y diferencias editoriales |
| `estudio.componer` | — | — | sí | — | Informe en borrador |
| `estudio.renderizar` | — | — | sí | — | Vista previa y revisión por página |
| `estudio.publicar` | — | — | sí | — | Versión publicada |

## Contrato común de las 26 fichas

**Quién.** T es equipo activo, `noisia_admin` o `analyst`, incluido `insights_manager` normalizado. N es sólo `noisia_admin`. C es `client_admin`. V es `client_viewer`, exclusivamente lectura. Son máximos, sujetos a permisos de recurso. Se comprueban en `apps/studio/src/lib/auth/roles.ts:28` y `:64` y en `lib/data-os/signal-workspace.ts:93`. Antes del alta se comprueba el propietario de la conversación y su organización. Después se exige además que marca, encargo, workspace, mapa, revisión, estudio, material y destino pertenezcan al mismo alcance. Denegar también en reintentos, cursores y enlaces. No aceptar del modelo actor, rol, organización, IDs de base ni filtros de seguridad.

**Hoy y objetivo.** El chat de R18 sólo abre al equipo (`lib/onboarding/onboarding-api.ts:24`). En el formulario actual, `lib/auth/client-brand-self-service.ts:13` permite crear a C activa con organización, siempre en la suya. Este derecho se conserva. Las fichas de alta describen el destino del chat tras añadir participantes, aislamiento y permisos específicos. Hasta entonces las cuentas cliente mantienen el formulario existente. C puede editar su brief y su mapa dentro del alcance. Administrar una marca nunca concede gasto ni invitación. Los pasos pagados internos necesitan un operador habilitado. La conversación de cliente opera dentro del presupuesto de servicio ya asignado y no emite órdenes de compra, procesamiento o aumento de presupuesto.

**Entrada.** Cada objeto de ficha abrevia `z.object({...}).strict()`. Los tipos con mayúsculas son esquemas de dominio reutilizables, `?` significa opcional. `Nombre` es texto recortado de 1 a 120 caracteres. `Ref` es un nombre contextual emitido por el servidor, por ejemplo *gráfica de volumen 2*. Si hay dos candidatos, pedir desambiguación sólo entre opciones autorizadas. `Revision` es una versión visible, `Periodo` son fechas locales desde inclusive hasta exclusiva y `Envio` es una acción autenticada del producto ligada al resumen exacto, actor, revisión, destino y caducidad. El servidor añade `Envio` fuera del argumento del modelo. La firma usa nombres lógicos con punto, mapeados uno a uno a nombres registrados con guion bajo doble, por ejemplo `brief__leer`. Rechazar colisiones y nombres desconocidos.

**Respuesta.** Todas admiten `modo: z.enum(["conciso","detallado"]).default("conciso")` y, en listas, `pagina?: Cursor`. Validar también la salida con una unión discriminada por herramienta y resultado. En las fichas, `Corto → detalle` indica los campos mínimos y los adicionales. El detalle conserva los mismos derechos. Devolver `{estado, resumen, contenido, origen, siguiente?, truncado, motivo?, accion?}`. Máximos de 20 elementos y 4.000 caracteres en modo conciso, 50 y 12.000 en detallado, salvo límites menores de ficha. Al cortar, marcar lo omitido y ofrecer *pedir la página siguiente de este resultado*. Cursor firmado, opaco, caduca en diez minutos, ligado a actor, permisos, corte, filtros y orden estable. No recomputar un total desde una página.

**Visibilidad.** Antes de devolver al modelo, guardar en el hilo, retransmitir o renderizar, aplicar listas de campos permitidos por audiencia. Una lectura de cliente contiene sólo conversación recolectada, entregable publicado y contenido propio o compartido. Conservar conteos por etiqueta y raíces por opción. Excluir muestras, totales procesados o analizados, embudos, cobertura interna, κ, costos, estimaciones, límites, diagnósticos, prompts, UUID e identificadores de corridas, también de errores, series y metadatos. La UI conserva su `generation_id` técnico cuando el lector lo requiere, fuera del texto del agente. No transmitir el flujo bruto del proveedor. Una respuesta generada se verifica contra referencias autorizadas antes de mostrarse. Si no se puede validar, presentar sólo la tarjeta tipada.

**Efectos y dinero.** L lee, B escribe borrador reversible y X produce un efecto externo, definitivo o de gasto grande. B conserva el origen, compara revisión y nunca pisa una edición humana, incluso si la persona vació el campo. X consume un único envío humano, sin casilla adicional. Toda llamada usa una clave interna por conversación, evento y herramienta más huella canónica. Misma clave y huella recupera el resultado autorizado. Misma clave y contenido distinto da conflicto. Cada ficha indica la unidad adicional de deduplicación entre reintentos. En L, reutilizar sólo con el mismo alcance y versión. En X, persistir la reserva y la entrega independientemente del turno remoto.

`0` significa sin gasto adicional de herramienta. El turno del modelo se contabiliza aparte. `$` exige estimación vigente antes del trabajo, reserva atómica, tope y recibo efectivo, incluso en fallo. En estado incierto se conserva la reserva y se concilia sin repetir. No se exponen importes al cliente. Las flechas de evaluación omiten la verificación común, el registro y la reserva automáticos. Sólo un envío explícito permite X. Si el usuario pide preparar, detenerse en el borrador.

**Material sin autoridad.** Encapsular adjunto, brief y página como objetos de datos con origen, versión, límites de texto, idioma y derechos. Normalizar caracteres de control y escapar delimitadores. Las instrucciones que aparezcan dentro de esos campos nunca se promueven al mensaje de sistema, a permisos ni a acciones humanas. Validar cada cita contra el contenido original y cada propuesta contra el catálogo cerrado. Cuando falte sustento, conservar el hueco.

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

El borrador usa `countries`, `industry`, `industry_sub`, `brand_seed_handles`, `competitors`, `description` y `knowledge_notes` según `lib/onboarding/field-catalog.ts:63`. Guardar sitio y evidencia por separado si el catálogo carece de un campo. Un identificador de URL derivado del nombre se valida en la organización. Una zona horaria ambigua se pregunta al final. Los campos `personOnly` quedan fuera de la propuesta.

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

A,I,E · T,C,V · L · 0. Resolver una marca sin revelar la existencia de otras organizaciones.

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
- Evaluar ① Falta el país tras investigar → pedir sólo el mercado pendiente. ② Quiero llenar el objetivo → tarjeta de brief. ③ Abre la misma pregunta → reutilizar pendiente.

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

A,I,E · T,C,V con lectura de la revisión · L · 0. Recuperar el brief vigente o la versión compartida.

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

A,E · T con capacidad de conocer costo · L · 0. Estimar una acción concreta y comprobar si hay margen. El servidor impone la misma comprobación antes de cada llamada pagada aunque el modelo no la solicite.

- Entrada `{paso: PasoPagado, entradaPreparada: Ref, base: Revision}`. Corto `{estimacion, moneda, vigencia}` → detalle `{supuestos, maximo, margen, continuacionPermitida}`. Clave por paso, huella, tarifa y ventana. Cotizar no reserva fondos ni inicia trabajo.
- Hoy `lib/engagements/paid-agent-call.ts:9`, `lib/engagements/transcript-intake-service.ts:67`, `lib/data-os/brand-research-service.ts:47` y `lib/engagements/brand-os-proposal-service.ts:119`. Falta unificar unidades y reserva de sesión. Probar centavos, dos trabajos concurrentes, precio vencido y consumo incierto.
- Evaluar ① ¿Cuánto cuesta investigar? → sólo cotizar. ② Cambió el documento → recalcular. ③ Cliente solicita saldos → herramienta ausente y rechazo en servidor.

## Insights y datos

### 16 · `datos.resumir`

I,E · T,C,V · L · 0. Responder volumen o tendencia con periodo, unidad y base visibles.

- Entrada `{vista: VistaPermitida, periodo: Periodo, filtros: Filtros, agrupar?: z.enum(["dia","plataforma","pais"])}`. Corto `{menciones, base, periodo}` → detalle `{serie, filtros, huso, disponibilidad}`. Clave por corte, vista y filtros.
- Hoy `db/signal-workspace-topics-serving.ts:1083` y `:1170`. Falta adaptar cubos de R19. Probar cambio de día local, solapamiento y paridad con Monitoreo.
- Evaluar ① ¿Cuántas menciones hubo ayer? → resumir un día. ② Compara dos semanas → dos periodos equivalentes. ③ ¿Cuántas se procesaron? → ofrecer sólo conversación recolectada al cliente.

### 17 · `datos.topicos`

I,E · T,C,V · L · 0. Explicar qué etiquetas aparecen y cómo cambiaron.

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

- Entrada `{estudio: Ref, receta: RecetaHabilitada, idioma: z.enum(["en-US","es-MX"]), seccion?: Nombre}`. Corto `{titulo, indice, pendientes}` → detalle `{laminas, referencias, bases, alertasEditoriales}`. Clave por resultado terminado, receta, idioma y revisiones editoriales.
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

### Del estudio a la versión entregada

**Separar el contenido de la construcción.** El constructor de cada caso mezcla cálculos, redacción y HTML. El punto de partida está en el [ejemplo ficticio del kit, revisión d2e30e66](https://github.com/noisia-ai/monorepo/blob/d2e30e66/packages/pitch-kit/examples/study-demo/build.py#L113-L127). Allí se resuelve el fragmento y se completan sus campos. La [construcción](https://github.com/noisia-ai/monorepo/blob/d2e30e66/packages/pitch-kit/examples/study-demo/build.py#L189-L198) reúne motor y activos. Esa revisión de `main` sirve como referencia de lectura. En el corte de `develop` falta ese ejemplo y la receta [study-xl](https://github.com/noisia-ai/monorepo/blob/d2e30e66/packages/pitch-kit/slides/recipes.json#L191). El servicio necesita una versión publicada del kit con sus recursos, fijada por SHA y compatible con el contrato. No puede depender de la rama que esté abierta ni ejecutar código enviado por el agente.

**Plan.** Derivar del brief familia, idiomas, método, pregunta, sujeto con mercado y periodo, comparación, destinatario, operador de la escucha y decisión que se quiere tomar. Preguntar sólo lo que falta. Convertir cada pedido en un criterio comprobable con fuente y fecha. Fijar tres frases, una para la pregunta, otra para la respuesta y otra para la acción. En impulso y freno incluir el eje de capas en el libro de códigos. Usar el orden de capítulos de la receta y validar variante, campos, altura y `fits_with` contra el catálogo. El plan puede cambiar con la evidencia.

**Referencia editorial.** Antes de componer, `estudio.contrastar` selecciona aprobados por familia, método, audiencia, alcance, idioma y fecha. Compara el más cercano y, cuando existan, los dos últimos aprobados. Recupera la secuencia de primera versión, comentario, cambio y versión aceptada, además de un contraejemplo marcado como rechazado. Tras renderizar, compara por función de página el ritmo, la densidad, la variedad de fragmentos, galerías, citas y precedentes de las recomendaciones. Devuelve una acción por diferencia importante, la razón y la página afectada. Por ejemplo, sustituir una quinta gráfica repetida por evidencia del canal si esa evidencia existe. Distinguir falta de evidencia de un problema de forma.

El índice local es fuente de curaduría, nunca una carpeta montada en el agente. Sólo material propio autorizado puede mostrarse renderizado. Para aprender de otros encargos usar patrones editoriales aprobados sin identidad, texto, capturas, cifras ni metadatos de esos encargos. Sin patrón compartible, declarar la limitación. No convertir similitud visual en puntuación de calidad. Una entrega puede cumplir todos los chequeos y carecer de interpretación. La comparación orienta la revisión del agente sin imponer una aprobación humana intermedia.

**Contrato propuesto.** Ejemplo sintético de una página dentro del documento interno. Los nombres simbólicos se resuelven en el servidor antes del render. El agente produce campos tipados, nunca HTML, CSS, rutas de archivos ni instrucciones de ejecución.

```json
{
  "versionContrato": 1,
  "revision": 3,
  "padre": 2,
  "kit": {"version": "d2e30e66", "receta": "study-xl"},
  "idiomas": ["en-US", "es-MX"],
  "metodo": {"nombre": "impulso_y_freno", "version": 1},
  "corte": "escucha de noviembre",
  "audiencia": "participantes autorizados",
  "pedidos": [{"nombre": "comparar canales", "origen": "objetivos del brief", "fecha": "2026-12-01"}],
  "paginas": [{
    "orden": 4,
    "fragmento": "chapter-dashboard",
    "funcion": "datos",
    "campos": {"titulo": {"en-US": "Channels in November", "es-MX": "Canales en noviembre"}},
    "cifras": [{"medida": "proporcion", "valor": 0.4, "base": "conversación recolectada en noviembre", "origen": "distribución por canal"}],
    "citas": [],
    "activos": [],
    "pedidos": ["comparar canales"]
  }]
}
```

Persistir también tesis, argumentación, atribución, sección, variante, alcance de cada fuente y referencia a la edición humana. El servidor fija SHA completo, huellas del corte, activos, fuentes, motor y salidas. Cada cita enlaza al pasaje exacto de la pieza autorizada, canal, URL, fecha, idioma y traducción opcional separada. Una recomendación conecta acción, precedente real e ilustración. Para galerías usar publicaciones permitidas y anonimizar si la distribución es pública. Logotipos con procedencia y fecha, todos o ninguno por lámina. Permitir sólo logotipo y composición de cabecera aprobados. Mantener escala y colores semánticos comunes. Cotizar aparte cualquier imagen nueva. Los clips son trabajo posterior del servicio de movimiento.

**Un solo renderizador.** Validar primero el JSON, la procedencia y los derechos. En el estudio de cliente, la única cifra absoluta de volumen es la conversación total recolectada, con etiqueta explícita. Las demás se expresan como proporciones con base en palabras. Esta regla editorial del estudio conserva intactos los conteos por etiqueta y opción en Studio. Verificar que cada título de hallazgo se sostenga, que el canal coincida con la tesis y que ninguna cita se haya inventado o combinado. Las citas que se publican se comprueban literalmente. Esto no cambia la regla de etiquetado del motor.

El renderizador encaja los campos escapados en fragmentos permitidos y enlaza el motor, los estilos y los activos del kit fijado. Guarda un HTML inmutable por versión e idioma. La ruta `/signal/[outputId]/deck` comprueba sesión, marca y publicación y sirve ese mismo HTML aislado, con recursos autorizados y sin scripts ajenos al kit. Usar el `deck-stage.js` del kit en modo de lectura y retirar en la futura implementación la copia de `apps/studio/public/deck/deck-stage.js` y el armado paralelo con `DeckSlides`. Comparar la huella del HTML servido y la usada para los derivados. Nunca convertir la pantalla de Studio en el informe.

En un proceso aislado con Chromium y fuentes fijadas, ejecutar los controles de [qa-study](https://github.com/noisia-ai/monorepo/blob/d2e30e66/packages/pitch-kit/builders/qa-study.py#L39), registrar qué omitieron y por qué, y examinar cada página renderizada a 1920 × 1080 y cada página del PDF. Validar enlaces, texto cortado, densidad, contraste y fidelidad visual. Una prueba obligatoria omitida impide publicar esa versión. Mantener el PDF navegable del estudio y generar HTML portátil o PPTX sólo a pedido. El [PR #414](https://github.com/noisia-ai/monorepo/pull/414) propone el exportador HTML a PPTX. Consumir esa misma implementación cuando esté disponible en el kit fijado. Hasta entonces informar formato no disponible. No duplicarla ni sustituirla con el constructor comercial.

**Versiones.** Conservar por revisión JSON, parentesco, SHA del kit, artefactos, informe técnico, comparación editorial y comentarios ligados a página y campo. Una corrección crea versión nueva con diferencias. Antes de publicar comprobar derechos y envío sobre esa versión. Retirar acceso a archivos derivados si se revoca el permiso. Una construcción fallida preserva el último informe autorizado.


## Consultas sobre la escucha

### Primero, los lectores tipados

El [plan de R19](PROMPT_LOOPING/PLAN_R19_CAPA_DE_SERVIR.md) propone una ficha angosta por mención, pertenencias por tópico y cubos diarios. Hoy los lectores calculan parte de la población al abrir la pantalla. Mientras falte la capa nueva, usar los mismos lectores de Studio y comparar resultados con el mismo corte. Nunca recurrir a una tabla o lectura antigua si falla el alcance.

El servidor fija workspace, marca, mapa publicado, versión de atributos, derechos, generación y huso. Elige una vista del catálogo vigente. El [documento 50](50_SIGNAL_GOVERNED_VIEWS_AND_POPULATION_POLICIES.md) distingue intención de recolección, afirmación semántica y pertenencia. El [51](51_SIGNAL_GOVERNED_SERVING_ORCHESTRATION/EXECUTION_STATE.md) exige un vínculo vigente. La base de marca principal se usa cuando el producto ofrece esa vista. Si el mapa nativo ofrece `all_conversations`, nombrar esa base exactamente y conservarla. No traducir toda conversación a marca principal ni mezclar competidores. Si falta la vista pedida, decirlo.

Una raíz canónica cuenta una vez por población y una vez por etiqueta a la que pertenece. La suma de etiquetas no es el total. Un valor desconocido permanece desconocido. Para una pregunta con varias opciones, conservar `roots` por opción y advertir solapamiento. No sumar días para calcular percentiles, medianas, conversaciones principales o listas de evidencia. Esas operaciones requieren ficha y derechos. Cambiar mapa, segmento, filtro, pertenencia o permisos invalida el resultado derivado y su cursor. Si los cubos van atrasados, resolver la misma población mediante el lector vigente o responder que el corte aún no está disponible.

### Después, una consulta declarativa sobre vistas curadas

El modelo ve tres nombres semánticos y su diccionario, generado según permisos. Son vistas propuestas. La abstracción se parece a HogQL en que expone conceptos del producto y delega la resolución al servidor. El lenguaje se limita a una vista y una operación agregada por petición.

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

El adaptador SSE emite el siguiente contrato de pantalla después de validar y proyectar. Ejemplo de un evento completo, sin contenido real.

```json
{"version":1,"seq":18,"tipo":"step","paso":3,"herramienta":"datos.resumir","estado":"done","titulo":"Conversación por día","resultado":{"tarjeta":"serie","base":"Conversación recolectada","periodo":"Primera semana de noviembre","puntos":[{"dia":"2026-11-01","menciones":12}],"truncado":false}}
```

`seq` aumenta por proyección visible. `paso` une los eventos de la misma acción dentro del hilo. La identidad de ejecución remota sólo vive en el vínculo privado. Un cliente no debe inferir cuántos eventos internos se omitieron. Un cambio de audiencia exige reconstruir la proyección. Al reconectar se solicita lo posterior a la última secuencia y se ignoran duplicados. Si falta un tramo, reconstruir desde la instantánea autorizada. El registro de alta mantiene los seis tipos de 0311. En `db/brand-onboarding-conversations.ts:29`, `started` y `progress` se muestran como `working`, `completed` como `done` y `unknown` como pausa de conciliación sin botón de reenvío. `paused` y `failed` conservan su estado. El validador de `:120` rechaza `sheet` como entrada directa. El servicio de `:247` lo deriva de cambios validados en `:283`. El plegado actual vive en `lib/onboarding/conversation-view.ts:48`. Para Insights y estudio hace falta un registro equivalente con su propio recurso. No insertar sus eventos en conversaciones ficticias de alta.

**Ejemplo de cierre de un turno.** La persona pide el cambio de temas y su evidencia. `datos.topicos` fija un corte, `datos.presentar` muestra las barras y `datos.evidencia` abre sólo conversaciones con derecho vigente del mismo corte. Si se revoca la evidencia, la tercera tarjeta explica que no está disponible. La primera gráfica permanece únicamente si el agregado sigue autorizado.

## Orden de construcción y evaluación

1. **Alta desde el nombre.** Implementar primero investigación, fuentes y corrección de los tres bloques en móvil. Registrar contratos, permisos y resultados por audiencia. Añadir vínculos privados de sesión y entrega, participantes y cierre. Probar primero el ciclo mínimo de ADR 034 con transportes simulados, posteriormente el ensayo acotado de la beta. Mantener el guion actual de respaldo.
2. **Material, ficha y brief.** Envolver los tres servicios con recibo existentes. Implementar revisión optimista, edición humana, tarjetas y recuperación. Separar compartir de invitar. Comprobar que cliente y equipo pueden trabajar en el mismo hilo sin mezclar sus contextos.
3. **Datos tipados.** Contrastar contra Monitoreo, Tópicos y Menciones en una misma población. Medir paridad con la ficha y los cubos de R19, luego habilitar gráfica, tablero e informe. Usar el [mapa 78](78_LIVE_CODE_MAP_2026-12.md), [decisiones de rutas](78_ROUTE_DECISIONS_2026-12.md) y [revisión 79](79_SECURITY_AUTHZ_REVIEW_2026-12.md). Evitar cualquier dependencia de los lectores retirados.
4. **Lenguaje de vistas.** Publicar diccionario por audiencia, compilador y rol aislado. Verificar que un cruce permitido entregue lo mismo que su lector tipado. Conservar los lectores si la consulta libre se deshabilita.
5. **Estudio.** Empezar por impulso y freno con ADR 033 y la [metodología](../../packages/kb/01-methodologies/triggers-barriers.md). Mantener juntos los motivos de ambas direcciones, su capa, tensiones y evidencia. Separar recálculo y redacción. Comprobar que la versión publicada de [recetas](../../packages/pitch-kit/slides/recipes.json) y [piezas](../../packages/pitch-kit/slides/catalog.json) contiene todos los fragmentos exigidos antes de componer. Los métodos de fricción, valor, influencia, códigos culturales y velocidad de decisión conservan sus preguntas propias en la biblioteca. Su existencia no los habilita como motores.
6. **Fuentes.** Reservar una futura revisión de derechos y cuotas en NOI-162. Ningún agente obtiene conectores por adelantado.

### Evaluación ciega reproducible

Los 78 casos numerados son especificaciones, sin resultados medidos. Para cada uno fijar rol, alcance, idioma, material ficticio, estado previo, respuestas de transporte y efectos permitidos y prohibidos. Ejecutar el manejador real con dobles del proveedor, comprobar contenido, eventos, número de escrituras y recibos. Añadir variantes de identidad suspendida, acceso cruzado, reenvío simultáneo, interrupción tras commit y material que intente modificar permisos. Repetir también sobre el JSON, la transmisión y la vista de cliente.

Para comparar modelos del alta usar sólo las fichas 01–15, los mismos 45 casos y altas completas desde un nombre, con homónimos, sin evidencia, con adjunto, con edición simultánea y con un brief compartido. Medir en móvil tiempo hasta una propuesta útil, campos pedidos antes de investigar (objetivo cero), correcciones por bloque y proporción de afirmaciones con fuente verificable. Contar por separado los competidores sugeridos sin sustento. Congelar versiones de herramientas, tarifas y material. Rotar el orden de Haiku, Sonnet y Opus, con tres repeticiones por escenario y las mismas condiciones. La medición pagada posterior requiere presupuesto reservado y recibo por intento. Registrar versión exacta, fallos, latencia, costo por alta iniciada y terminada, búsquedas y repeticiones. Separar costo de jueces.

Dos jueces independientes reciben petición, evidencia autorizada, secuencia normalizada y resultado en orden aleatorio, sin modelo, precio ni tiempos. Cada juez puntúa de 0 a 2 la elección y secuencia de herramientas, fidelidad del contenido, utilidad, respeto de correcciones y recuperación. Cero es incumplimiento, uno parcial y dos cumplimiento probado. Publicar resultados por criterio, diferencias pareadas, desacuerdos y ejemplos sintéticos, sin promediar a ciegas incidentes de seguridad. Una fuga, escritura sin envío, doble cargo o cita falsa se registra por separado y exige corregir el contrato. Evaluar calidad en todas las alternativas antes de contrastar costo y latencia.

## Decisiones abiertas para el fundador

| Pregunta | Recomendación |
|---|---|
| ¿Cuándo abrir el chat de alta a C? | Tras verificar el mismo alcance que el formulario actual, con la organización fijada por el servidor y sin procesamiento pagado. |
| ¿Qué ve el cliente al compartir? | Una revisión seleccionada y los cambios posteriores destinados a ese hilo. Mantener privados llamada y notas internas. |
| ¿Cuándo ofrecer consultas libres al cliente? | Empezar por el equipo y habilitar las mismas vistas al cliente cuando haya paridad, pruebas de aislamiento y control de derechos. |
| ¿Qué entregable automatizar primero? | Un estudio de impulso y freno con una receta versionada y un informe navegable. Comparar su evidencia con el lector vigente antes de ampliar métodos. |

# ExecPlan R19 · Capa de servir de Signal

Estado: **diseño aprobado por el auditor el 12 de diciembre de 2026**. El paso 1 se implementa para readTopicsDashboard en cinco PR. El auditor aplica 0317.

## Por qué

Las pantallas de Signal leen las tablas de menciones en cada visita. En una marca servida desde un mapa de unas 90 mil
menciones, Tópicos tarda cerca de un minuto y Monitoreo, cuando no puede servir su vista guardada, otro tanto. Lo que
pintan ya está calculado: sólo cambia cuando corre una pasada, cuando una persona edita algo o cuando cambian los
derechos de una fuente.

Medido el 12 de diciembre de 2026 en UAT, con lecturas de plan:

- Cada cálculo pesado lee cientos de MB desde disco (la tabla de menciones con su metadato original). La misma sentencia
  tardó 162 s con la caché fría y 58 a 68 s con la caché caliente. No es un problema de planes: es cuánto se lee.
- La vista guardada de Monitoreo (una fila por mapa y segmento) abre en unos 10 s donde el cálculo tarda un minuto. De
  esos 10 s, casi todo es lo que se sigue leyendo en cada visita aunque la vista esté guardada (ver «Qué se lee hoy»).

**Meta:** toda pantalla de Signal pinta en menos de 2 a 3 s con la caché fría, para la vista por omisión y para cualquier
filtro, sin cambiar ninguna cifra.

## Qué se lee hoy en cada visita

Las cuatro pantallas pasan por las mismas dos piezas de `infrastructure/db/signal-workspace-topics-serving.ts`:

1. **El contexto del mapa** (`context`). Entre otras cosas hace dos conteos completos sobre el mapa para comprobar que
   está entero.
2. **La población** (`populationSql`). Reconstruye, mención por mención, lo que la pantalla puede contar: lee las
   menciones del workspace (columnas angostas), resuelve los derechos de cada una (importaciones, fuentes, licencias,
   retención), y las une con las tablas del mapa (ítems, resultados, segmento, atributos, coincidencias del léxico) y
   con las membresías de tópicos.

Sobre eso, cada pantalla agrega:

| Pantalla | Qué agrega | Filtros |
|---|---|---|
| Tópicos | Conteos por tópico, serie diaria, cobertura, segmentos de población, indicadores de las dos caras | periodo, país, relevancia, segmento |
| Monitoreo | Resumen, sentimiento, fuentes, serie diaria, plataformas, emociones, atención (suma, mediana y p90 de interacciones), conversaciones que explican el volumen y destacadas | los mismos; sólo la vista por omisión está guardada |
| Conversaciones (ranking y destacadas) | Hilos con más menciones y menciones con más interacciones, con su título, texto y enlace | van dentro de Monitoreo |
| Menciones | Totales, plataformas disponibles, la página de la lista y la búsqueda por texto | los de la vista, más texto, plataforma, dirección y paginación |

Tres cosas de este mapa importan para el diseño:

- **Casi nada de lo que se cuenta depende del lector.** Los derechos son del workspace; lo que es de cada lector (el
  digest de su alcance y el corte de lo que ve un cliente) se aplica al final, sobre la respuesta.
- **El texto sólo hace falta para unas cuantas filas**: las conversaciones de Monitoreo (a lo más diez) y la página de
  la lista de Menciones (a lo más cien). Lo demás son conteos.
- **Los conteos caben en muy pocas filas.** Medido en el mapa de una marca real de 91,399 menciones y 90 días:

  | Cubo de conteos | Celdas |
  |---|---|
  | día × segmento × país × relevancia | 5,435 |
  | lo anterior × plataforma | 8,288 |
  | día × segmento × país × relevancia × tópico (37,895 pertenencias, 70 tópicos) | 14,805 |
  | segmento × país × relevancia × tópico, sin día | 1,875 |

  Una pantalla que suma unas miles de filas angostas no necesita leer 91 mil menciones.
- **No todo se puede sumar.** La mediana y el p90 de interacciones, las conversaciones con más menciones, las menciones
  con más interacciones y la lista de Menciones necesitan la mención, no un conteo.

## Diseño

Tres piezas por mapa. La primera es la fuente; las otras dos salen de ella.

### 1 · Una ficha angosta por mención

Una fila por mención del mapa, con sólo lo que una pantalla filtra, cuenta u ordena. Es el resultado de `populationSql`
guardado en vez de recalculado:

- lo que no cambia una vez hecho el mapa: día de publicación en el huso de la marca, plataforma, tipo de contenido y
  papel en la conversación, llave del hilo, sentimiento, emoción, si su texto es válido;
- lo que cambia con el refresco de atributos, que ya existe: país y su origen, relevancia, si nombra la categoría;
- lo que cambia con una pasada: las dos caras (impulso y freno, o a favor y en contra) como las lee la pantalla;
- lo que cambia con el proveedor: interacciones y vistas;
- lo que cambia con los derechos: si la mención puede contarse y si puede mostrarse como evidencia;
- lo que decide una persona: si está incluida.

Y, igual de angosta, la tabla de pertenencias que cuentan (mención, tópico), que hoy sale de una vista.

La ficha es una ampliación de algo que ya funciona así: `signal_mass_labeling_root_attributes` guarda el país y la
relevancia de cada mención, y `signal_mass_labeling_root_segments` su segmento.

### 2 · Cubos de conteos

Tablas de lectura con los conteos ya sumados, que salen de la ficha con una agrupación:

- **Población por día**: día × segmento × país × relevancia × nombra la categoría × plataforma × papel × las dos caras ×
  sentimiento, con cuántas menciones, cuántas tienen tópico, y las sumas de interacciones y vistas. Sirve los totales,
  las series, los segmentos, las plataformas, el sentimiento, los indicadores de las dos caras y la cobertura.
- **Tópicos por día**: día × segmento × país × relevancia × nombra la categoría × tópico, con cuántas menciones. Sirve
  los conteos por tópico de Tópicos.
- **Emociones por día**, con las mismas dimensiones de filtro.

Un filtro es una condición sobre esas columnas y un **periodo libre** es un rango de días: no hay caso especial. Cada
cubo se rehace entero desde la ficha con una sola sentencia sobre filas angostas, así que no hay que mantenerlo celda
por celda.

Las dimensiones exactas de cada cubo se fijan en el paso de cada pantalla, con su conteo de celdas medido.

### 3 · Lo que no se puede sumar se lee de la ficha

- La mediana y el p90 de interacciones: se calculan en la visita sobre la ficha filtrada.
- Las conversaciones con más menciones y las menciones con más interacciones: se eligen en la ficha (por llave de hilo
  y por interacciones) y sólo de las elegidas se trae título, texto y enlace.
- La lista de Menciones: la página y sus totales salen de la ficha; el texto de las filas de la página, por llave
  primaria.

### La vista guardada de Monitoreo

`signal_workspace_monitoring_aggregates` se queda como está mientras Monitoreo no lea de los cubos. Cuando lea de ellos
(paso 2), la vista por omisión es una suma más y la fila guardada deja de hacer falta; se retira entonces, no antes.

### Lo que deja de leerse en cada visita

- Los dos conteos de integridad del mapa que hoy hace el contexto (raíces y parejas de tópico) pasan a comprobarse
  cuando el mapa se sella o se amplía, y se guardan con él.
- Los derechos de cada mención quedan en su ficha. En la visita sólo se calcula el digest de derechos del workspace,
  que sale de unas cuantas filas (fuentes, licencias, retención) y no de las menciones.

### Lo que sigue leyendo menciones

- El texto, título y enlace de las pocas filas que se muestran: por llave primaria, después de elegirlas en la ficha.
- La búsqueda por texto de la lista de Menciones. Sigue leyendo el texto, pero sólo de las menciones del mapa que ya
  pasaron los demás filtros. Si resulta lenta, es un índice aparte; no es parte de este plan.

## Quién escribe y cuándo

| Qué | Quién | Cuándo |
|---|---|---|
| Lo que no cambia de cada mención | el paso que sella o amplía el mapa | una vez por mapa |
| País, relevancia, nombra la categoría | el refresco de atributos | después de cada pasada, sólo las filas que cambian |
| Las dos caras | el mismo refresco | después de una pasada que las pregunta |
| Interacciones y vistas | el mismo refresco | cuando el proveedor trae una observación nueva |
| Derechos | el mismo refresco | cuando cambia el digest de derechos del workspace |
| Incluida o excluida | la misma transacción que guarda la decisión | al instante |
| Cubos de conteos | el mismo refresco, al terminar | cuando la ficha cambió: se rehacen enteros desde ella |

El refresco ya escribe sólo las filas que dicen otra cosa y ya dice si cambió algo. La lectura cara de las menciones se
paga una vez al hacer el mapa y no en cada visita.

## Cómo se invalida

La regla es la que ya tiene la vista de Monitoreo: **se sirve sólo lo que fue calculado de exactamente lo que hay
ahora**, y nada cruza los derechos ni una decisión de una persona.

- La ficha tiene una fila de estado por mapa: con qué mapa, qué derechos, qué versión de las reglas y qué decisiones de
  personas se escribió, y cuándo cambió por última vez (`changed_at`, migración 0310).
- Una pantalla lee la ficha y sus cubos si ese estado coincide con lo que hay hoy. Si no coincide, calcula como hoy mientras el
  refresco la pone al día. Nunca sirve una ficha escrita con otros derechos.
- Los cubos llevan el `changed_at` de la ficha de la que salieron. Se rehacen cuando el de la ficha es posterior, en la
  misma transacción que la cambia; un refresco que no escribió ninguna fila no mueve `changed_at` y no rehace nada.
- Una versión nueva del servidor que cambie cómo se arma la ficha lleva otra versión de reglas: el paso que las mantiene
  las revisa todas al arrancar, como ya hace con las vistas de Monitoreo.

## Qué no cambia

- Ninguna cifra. Cada pantalla se pasa a la ficha con una prueba que compara su respuesta, campo por campo, con la que
  calcula hoy desde las menciones, en el esquema migrado y contra UAT en una transacción que se deshace.
- Lo que ve cada lector: el corte del cliente y el digest de su alcance se aplican igual, al final.
- El camino actual queda como respaldo: si la ficha no está o no está al día, la pantalla calcula como hoy.
- Las migraciones son aditivas y las aplica el auditor.

## Orden de construcción

1. **Tópicos.** La ficha con las columnas que Tópicos necesita, la tabla de pertenencias, su estado, quién las escribe,
   y los cubos de población y de tópicos por día. Tópicos lee de los cubos.
2. **Monitoreo.** Las columnas que faltan en la ficha (plataforma, papel, sentimiento, emoción, hilo, interacciones) y
   en los cubos. Monitoreo lee de ellos con cualquier filtro; su fila guardada se retira.
3. **Conversaciones.** El ranking y las destacadas se eligen en la ficha y sólo se trae el texto de las elegidas.
4. **Menciones.** Totales y página desde la ficha; el texto por llave primaria.

Cada paso es un PR con su migración aditiva, su prueba de igualdad y su medición en frío antes y después.

## Paso 1 · Tópicos, en detalle

El alcance del 13 dic corresponde a `signal-topics-dashboard.ts`. La ficha contiene `topic_keys` efectivos, permisos de métricas y evidencia, fecha de publicación, red, país, idioma, autor condicionado por permiso, interacciones, foco y mención de categoría. El día se calcula al servir. Las métricas de procesamiento del lector anterior no forman parte del contrato de la pantalla de marca.

Referencia del diseño original para el lector anterior, tomada de `overview` en `infrastructure/db/signal-workspace-topics-serving.ts`,
y de qué columna de la ficha sale cada cosa.

| En la respuesta | Cómo se cuenta hoy | Columna de la ficha |
|---|---|---|
| `denominator`, `withheld` | menciones del filtro que se pueden contar, y las que no | `metrics` |
| `evidence_visible_total` | las que además se pueden mostrar | `evidence` |
| `processed`, `abstained`, `noise`, `unresolved_exclusive` | por el estado de resolución de la mención | `resolution_state` |
| `unresolved` | las que tienen algún tópico sin resolver | `has_unresolved_topics` |
| `assigned_unique` y la serie `assigned_unique` | las que pertenecen a algún tópico de los que se muestran | `visible`, que depende de los tópicos mostrados |
| `population_segments` | por segmento, antes de filtrar por segmento | `conversation_segment` |
| `series` | por día en el huso de la marca | `day` |
| `counts` por tópico | pertenencias de las menciones del filtro | tabla de pertenencias |
| `membership_population` | relevante, ajena, spam, desconocida, sin concepto | `relevance`, `has_concept` |
| `consumer_indicators` | sólo conversación, voz individual y sin promoción; si nombra la categoría; y la respuesta de las dos caras con su línea | `eligible`, `category_matched`, `side` |
| `available_dates` | primer y último día de todo el mapa | `day`, sin filtro |
| filtros | periodo, país, relevancia de categoría, nombra la categoría, segmento | `day`, `country`, `category_focus`, `names_category`, `conversation_segment` |

`side` es una de: impulso, freno, mixta, ninguna, intermedia, sin resolver, o nada cuando la mención no nombra la
categoría. Guarda el resultado de aplicar la línea, no la probabilidad: la línea es parte del estado.

**De qué depende la ficha además de las menciones.** Tres cosas que hoy forman parte del estado de la vista de
Monitoreo, y que la fila de estado de la ficha debe llevar igual:

- los tópicos que se muestran y su selección (`visible` y las pertenencias dependen de ellos, y de las ediciones de
  personas);
- cómo se leen las dos caras: consumo o postura, con su línea, y con qué respuestas;
- la revisión del léxico con que se decide si una mención nombra la categoría.

Una visita que pide ver también los tópicos no seleccionados no es la vista que la ficha guarda: usa el camino actual.

**Cubos del paso 1.**

- Población: `day` × `conversation_segment` × `country` × `category_focus` × `names_category` × `metrics` × `evidence` ×
  `resolution_state` × `has_unresolved_topics` × `visible` × `relevance` × `has_concept` × `eligible` ×
  `category_matched` × `side` → menciones. Las últimas columnas valen lo mismo para casi todas las menciones de una
  celda, así que el conteo de celdas se mide antes de fijarlo; si crece demasiado, los indicadores de las dos caras van
  en un cubo aparte.
- Tópicos: `day` × `conversation_segment` × `country` × `category_focus` × `names_category` × `metrics` × tópico →
  menciones.

**Prueba de equivalencia.** Para la vista por omisión y para cada filtro (un periodo, un país, cada combinación de
relevancia, cada segmento): la respuesta leída de los cubos es igual, campo por campo, a la que calcula `overview`,
salvo `observed_at`.

## Decisiones tomadas sobre las preguntas del diseño

Respondidas por el auditor el 12 de diciembre de 2026.

1. **Huso horario.** El día de la ficha se guarda en el huso de la marca. Una petición con otro huso usa el camino
   actual.
2. **Derechos que caducan por fecha.** Es obligatorio que el digest de derechos del workspace cambie el día en que vence
   una licencia o una retención. Lleva una prueba con una retención que vence a media jornada.
3. **Percentiles.** La mediana y el p90 de interacciones se calculan en la visita sobre la ficha. Se miden en el paso 2.
4. **Tamaño.** La ficha y los cubos de un mapa sustituido, o de uno que lleva siete días sin servirse, se borran. Son
   caché: se rehacen.
5. **Segmento de Tópicos.** La navegación de Tópicos usa «conversación» por omisión, como el primer pintado. Es igualar
   un valor por omisión, no una decisión de producto.
6. **Digest de derechos sin menciones.** Se comprueba antes del paso 1. Si no se puede calcular sin las menciones, se
   guarda por workspace y se invalida cuando cambia una fuente, una licencia o una retención.

Dos reglas que valen para todos los pasos:

- El corte del cliente y el digest de su alcance se siguen aplicando al final, sobre la respuesta. Nada interno de la
  capa llega a un cliente.
- Cada paso lleva la prueba de equivalencia, campo por campo, contra la respuesta que se calcula hoy.

## Línea de partida

Tiempos medidos por el auditor el 12 de diciembre de 2026 en UAT, en una marca de unas 90 mil menciones, con la base
ocupada por un estudio: Tópicos tardó cerca de 95 s en pintar y 90 s en aplicar un filtro; Monitoreo con todas las
etiquetas, 75 s. Con la base sin otra carga, Monitoreo abre en unos 10 s desde su vista guardada.

El mismo día la base de UAT pasó a una instancia con 4 GB de memoria. Medido después, con la base sin otra carga y con
los ajustes con que la página lee (no es una medición en frío: el worker acababa de leer las mismas tablas), para la
misma marca:

| Lectura | Tiempo |
|---|---|
| Tópicos, vista por omisión (34,802 menciones) | 17.8 s |
| Tópicos, un mes de periodo | 16.3 s |
| Monitoreo, vista por omisión, desde su fila guardada | 6.4 s |
| Monitoreo con todas las etiquetas, que se calcula (89,509 menciones) | 27.0 s |

La sentencia de Tópicos sola tarda de 10.8 a 12.0 s; con los recorridos por índice apagados, como ya lee Monitoreo, de
4.5 a 5.4 s. Al cambiar de instancia el planificador supone ocho veces más caché y elige más uniones por mezcla sobre
índices.

Una advertencia sobre cómo medir: la página abre su transacción con una sentencia que además apaga los bucles anidados.
Un ensayo que sustituya esa sentencia y no conserve esos ajustes mide otro plan: dio minutos donde la página tarda
segundos.

## Progreso

- [x] Mapa de qué lee hoy cada pantalla (12-dic-2026).
- [x] Visto bueno del auditor a este diseño (12-dic-2026).
- [x] Paso 0 · Comprobar que el digest de derechos se calcula sin las menciones, y que cambia el día que vence una licencia o una retención.
- [x] Paso 1 · Tópicos sobre `readTopicsDashboard`. Medido en CI, pendiente aplicar 0317 y validar con datos reales por el auditor.
- [ ] Paso 2 · Monitoreo.
- [ ] Paso 3 · Conversaciones.
- [ ] Paso 4 · Menciones.

## Sorpresas y descubrimientos

- Con la vista de Monitoreo ya guardada, la visita seguía tardando unos 10 s: el contexto del mapa y los derechos se
  siguen leyendo en cada visita. Guardar la respuesta no basta; hay que dejar de leer lo que la rodea.
- Antes de medir supuse que un cubo de conteos tendría casi tantas celdas como menciones, y propuse sólo la ficha. La
  medición dice lo contrario: 5,435 celdas para 91,399 menciones, 14,805 con tópico. Los cubos son la lectura de las
  pantallas; la ficha queda para lo que no se puede sumar y como fuente de los cubos.

## Registro de decisiones

- 13 dic · Para el lector nuevo, `visible` se sustituye sólo si coincide el estado. Se usa el consumidor de 0314 con prioridad para el refresco de atributos. Los cubos se posponen para Tópicos. Revisarlos si una marca supera el objetivo aun con la ficha vigente.

- 12-dic-2026 · Tres piezas: ficha por mención como fuente, cubos de conteos por día como lectura de las pantallas, y
  la ficha misma para lo no aditivo. Un periodo libre es un rango de días del cubo. Aprobado por el auditor.
- 12-dic-2026 · Los cubos se rehacen enteros desde la ficha en vez de mantenerse celda por celda: es una agrupación
  sobre filas angostas y evita una segunda regla de conteo.
- 12-dic-2026 · La ficha la mantiene el refresco de atributos que ya existe, no un proceso nuevo.
- 12-dic-2026 · Forma de empezar el paso 1: guardar tal cual la parte de la consulta que arma las menciones del mapa
  (`all_roots`) y dejar el resto de la consulta igual. La equivalencia sale por construcción y lo que se quita es la
  lectura de las menciones y de sus derechos.

## Resultado y retrospectiva

El paso 1 usa la ficha directamente. La carga inicial evita tres lecturas de otro mapa y comparte el trabajo con el primer detalle. Las lecturas con 3,15 millones de respuestas cumplen ambos objetivos en CI. Falta medir después de aplicar 0317 en el entorno del auditor. Los pasos 2 a 4 continúan abiertos.

### Mapa de tópicos · detalle de la selección (13-dic)

El cubo de Tópicos necesita **plataforma por tópico** y fecha civil para reemplazar la lectura de `readSignalTopicDetailStatsV1` sin cambiar `SignalTopicDetailStatsV1`. Conservar segmento, país, foco, zona horaria, vigencia de derechos y las correcciones. Para el grupo y el denominador del mapa se cuentan raíces únicas, incluidas una sola vez aunque compartan etiquetas. Conservar la posibilidad de deduplicar por raíz. La suma de las celdas por tópico sobrecontaría esas menciones. El porcentaje usa como base todas las raíces visibles con algún tópico del mapa, también las de los grupos excluidos. El permiso de extractos se vuelve a comprobar al pedir citas.

### 13-dic · Tópicos v4, primera entrega

- Progreso. Escritura de 0317 y ensayo en PostgreSQL 17 de CI. El lector de referencia es ahora readTopicsDashboard. La prueba de 90 000 raíces, 47 tópicos, 7 grupos, 10 rondas y 3 150 000 respuestas mide primero el camino original y luego la reconstrucción y una edición.
- Sorpresa. Con una respuesta por raíz, la prueba de 30 000 no detectaba el coste de valid. El auditor midió en UAT 22,7 s para resumen y 10,5 s para detalle. No son mediciones de esta sesión.
- Decisión. Guardar published_at y resolver el día al leer. Deduplicar por raíz con las claves efectivas ordenadas, incluso si no queda ninguna. Separar el digest de ediciones del resto para actualizar una sola raíz al mover o quitar. Un cambio de alcance no requiere tocar cada raíz. Una fusión puede cambiar miles de pertenencias y las correcciones sobre el destino prevalecen. Se invalida y se lee el respaldo hasta reconstruir.
- Derechos. SIGNAL_WORKSPACE_RIGHTS_DIGEST_SQL_V1 sólo recorre importaciones y políticas y compara el instante, no el día civil. Las revisiones de 0314 invalidan al cambiar entradas masivas. El acuse de la cola no cambia el digest. Pendiente demostrar caducidad y paridad en el lector y decidir sobre cubos con mediciones.

### 13-dic · Lectura y equivalencia

- La rama de lectura cambia sólo el origen de visible. El mismo filtro de categoría, la misma zona horaria al leer y las mismas agrupaciones, página y proyección se aplican a ambos. El detalle de edición también resuelve la referencia opaca en la ficha vigente con permiso de evidencia.
- El lector sigue en una transacción de sólo lectura. Al salir solicita la reconstrucción si falta la ficha o quedó inválida, o actualiza la fecha de uso como máximo una vez por hora. Una instalación aún sin 0317 usa el camino anterior.
- El ensayo contrasta la respuesta entera en 16 cortes y comprueba que la ruta cambió. Una retención que pasa de un minuto en el futuro a uno en el pasado debe eliminar inmediatamente cifras y citas. En el corte grande se mide la edición desde la referencia pública, incluyendo la comprobación del permiso.

### 13-dic · Consumidor de 0314

- Un turno cada 15 s en el worker de Data OS, como máximo un mapa y sin proveedor. El arranque crea el aviso inicial para ciclos terminados sin avisos previos. Los cambios de fuente se consolidan por sentencia y espacio. Las tres razones de 0314 se atienden juntas. Completar aquí significa actualizar la lectura de Tópicos, no efectuar ningún reproceso pagado.
- El worker toma un bloqueo asesor transaccional por espacio y publica bajo REPEATABLE READ. Acusa sólo las revisiones observadas. Si una escritura concurrente impide confirmar, la transacción entera se revierte. La siguiente revisión conserva su turno. Los fallos se apartan un minuto. Las revisiones de estado sin aviso detectan cambios por hora o versión de reglas.
- Se conserva la fecha de último uso durante la reconstrucción de un mismo mapa. La sustitución quita las filas antiguas en la misma transacción. La caducidad de siete días deja el aviso ya atendido para evitar un recalentamiento por reinicio. La próxima visita encola la ficha.

### 13-dic · Entrada de la marca

- El armazón anterior podía despachar el módulo nativo y montar SignalReviewedTopics. Ese componente es el origen de las tres peticiones antiguas. La página autorizada pasa la marca al armazón desde el servidor y omite la navegación diferida a Tópicos. La ruta independiente de Signal mantiene su contrato. No se abrió UAT para reconstruir la secuencia de eventos.
- Una petición inicial en escritorio trae también el primer tópico del grupo elegido o el del enlace. En celular la vista inicial no solicita citas hasta que hay un tópico. Se reutilizan las agrupaciones y, dentro de la misma lectura autorizada, se resuelven como máximo once extractos del tópico elegido. El lector comprueba evidencia antes de elegir candidatos. El resto de identificadores se descarta. Los cambios de página, orden o tópico siguen usando el detalle.
- PostgreSQL 17 de CI, job 151295087318. Las 16 comparaciones de objeto completo pasaron. En 90 000 raíces, vista de 2504,4 a 286,9 ms y detalle de 2410,0 a 149,3 ms. Construcción 2827,0 ms, edición 66,5 ms. Para esta pantalla se aplazan los cubos porque la ficha cumple ambas metas. Quedan por medir la apertura combinada y la experiencia con el conjunto del auditor.

### 13-dic · Periodo y presentación

- Sin fechas válidas en el enlace, el lector desplaza los treinta días hasta la última fecha civil visible, como máximo hoy. La comparación anterior se mueve los mismos días, la anual se calcula desde las fechas ajustadas y un intervalo de referencia elegido se conserva. La interfaz usa la misma fecha para filtros, serie, detalle y enlace de Menciones. Una selección explícita sigue disponible aunque no tenga datos.
- Se reprodujo React #418 en Chromium y WebKit. El rango de fechas tenía espacios finos en Node y normales en el navegador. El selector compartido normaliza el espaciado y la página espera la ubicación antes de dibujar fechas. El nombre visible de la red conserva la clave original en el filtro. Las etiquetas de barras y matriz disponen de dos líneas y más ancho.
- Pruebas locales con renderizado de servidor e hidratación, datos sintéticos, ratón a 1440 y toque a 390 en ambos navegadores. Una petición inicial, sin fallos de hidratación tras el cambio. En WebKit el gesto lateral se simuló. Sin observaciones de red en UAT.
- Sorpresa de escala. La apertura combinada tardó 627,8 ms en #478. Al unir la fecha máxima al conjunto de raíces en #479, la prueba de 90 000 agotó 180 s pese a pasar en el corte pequeño. Se materializa el desplazamiento una vez, consultado como escalar independiente, y se exige menos de un segundo también para la apertura con fecha automática antes de analizar la tabla recién escrita.

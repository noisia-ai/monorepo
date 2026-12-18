# Studio: un solo estilo

Fecha: 12 de diciembre de 2026. Responsable: R18. Pedido por el fundador a través del auditor.

Este documento es la definición con la que se migra cualquier pantalla de Studio. Complementa al [sistema de interfaz](81_NOISIA_UI_SYSTEM.md), que explica el porqué y las referencias; aquí está la decisión, qué gana en cada diferencia, los valores compartidos con el sitio y el Pitch Kit, la especificación de las piezas que faltan para las pantallas de Signal y los patrones con los que se compone una pantalla.

Quien migre una pantalla construye cada pieza **una vez**, en `apps/studio/src/components/ui/`, la dibuja en `/ui` y la reutiliza. No se resuelve una pantalla con estilos propios.

## 1 · La decisión

1. **El sistema del documento 81 es el único estilo de Studio.** Sus valores viven en `packages/ui-tokens/tokens.json`; sus piezas, en `components/ui/` con el prefijo `Ui` y la hoja `ui.css`.
2. **Lo anterior se retira pantalla por pantalla.** `workspace-shell.css`, `globals.css` y `signal-v2.css` no reciben reglas nuevas: la guardia de `ui-system.test.tsx` sólo las deja encoger. Al migrar una pantalla se borran las reglas que deja de usar y se baja la lista congelada.
3. **Una pantalla migrada no escribe apariencia.** Trae acomodo (columnas, orden, separación con las piezas `UiStack`, `UiFormGrid`, `UiSplit`) y nada más: ni color, ni letra, ni borde, ni radio, ni fondo, ni un `input`, `select`, `button` o `table` crudos.
4. **Si falta una pieza, se agrega al sistema antes de usarla**, con su entrada en este documento o en el 81, su dibujo en la página viva y su prueba montada. Si falta un valor, se agrega a `tokens.json`. Nunca se escribe a mano en la pantalla «por ahora».
5. **Una pantalla se migra entera.** No se mezclan en la misma vista controles del sistema con controles anteriores: se ven dos tamaños de campo y dos tipos de foco, que es justo lo que el fundador vio en el alta.
6. **Celular primero.** Cada pieza se define para 390 px y se ensancha con una sola consulta, `min-width: 980px`.

## 2 · Las diferencias y qué gana

Valores anteriores leídos de `workspace-shell.css`, `globals.css` y `signal-v2.css` en develop; no es una medición en pantalla de cada vista.

| Aspecto | Resto de Studio hoy | Sistema (alta) | Gana |
|---|---|---|---|
| Letra | Product Sans | Product Sans 400 y 700 | La misma familia local en todo Studio |
| Tamaño base | 13 px en todo ancho | 13 px en pantalla ancha; 15 px en celular | **Sistema.** En ancho no cambia; en celular deja de ser letra chica |
| Escala | Tamaños sueltos por regla (12, 13, 14, 15, 18…) y peso 650 en encabezados de tabla | Cuatro tamaños (ancho 12, 13, 15, 18; celular 13, 15, 17, 20) y tres pesos | **Sistema.** Jerarquía por peso y color, no por tamaños intermedios |
| Tinta y texto | `#303030`, `#262626`, `#4a4a4a`, `#5f5f5f` según la regla | tinta `#0a0a0a`, texto `#2b2b2b`, secundario `#6d6d6d`, tenue `#999999` | **Sistema.** Cuatro grises con nombre en vez de uno por regla |
| Fondo de trabajo | `#f1f1f1`, navegación `#ebebeb` | trabajo `#f4f4f4`, relleno `#ebebeb` | **Sistema.** Diferencia mínima; se unifica al valor del sitio |
| Líneas | `#dedede`, `#c8c8c8`, `#d9d9d9`, `#bdbdbd` | línea `#eeeeee`, línea fuerte `#dadada` | **Sistema.** Dos líneas: la que separa y la que delimita un control |
| Foco | Azul `#005bd3`, anillo del navegador | Borde teal y halo teal suave de 3 px en el marco | **Sistema.** Es el foco del sitio; el azul no es color de Noisia |
| Color con sentido | Verde `#007a5a`, ámbar y rojo propios; teal oscuro en Signal | teal, coral, verde, aviso y peligro, cada uno con su suave | **Sistema.** Mismo sentido que en un estudio |
| Radio de control | 8 px; campos de filtro en píldora | 12 px | **Sistema.** Es el carácter del sitio. Los campos dejan de ser píldora: la píldora queda para botones, fichas y etiquetas |
| Radio de tarjeta | 12 px | hoja 16 px; flotante 24 px | **Sistema** |
| Espacios | Valores sueltos (5, 9, 10, 14 px…) | 4, 8, 12, 16, 24 y 32 px | **Sistema** |
| Botón | 32 px, radio 8, borde `#bdbdbd`, fondo blanco; principal distinto por pantalla | 32 px en ancho y 44 px en celular; píldora; principal en tinta; discreto y de peligro | **Sistema.** La altura en ancho ya coincide |
| Campo | 42 px en píldora (`filter-input`), 26 px sin estilo en formularios de cajón, listas nativas | 32 px en ancho, 44 px en celular, radio 12, letra de 16 px en celular | **Sistema.** Es la causa de los 178 controles «de navegador» del inventario |
| Tarjeta | `signal-v2-card`: borde `#d9d9d9`, radio 12, alto mínimo fijo de 276 px | Hoja blanca sin borde sobre el fondo de trabajo, secciones separadas por línea fina | **Sistema.** Sin alto mínimo fijo: una tarjeta mide lo que su contenido |
| Tabla | `admin-table`: encabezado `#f8f8f8`, 12 px peso 650, celdas 9 × 12 px | Tabla de datos (4.5) | **Densidad de lo anterior, valores del sistema.** La tabla densa era correcta; cambia letra, color y línea |
| Navegación | Barra de 48 px negra, lateral de 208 px, enlaces de 27 px con radio 8 | Aún sin pieza propia | **Estructura de lo anterior, valores del sistema.** La barra y el lateral se quedan como están hasta su propia migración; no se rehacen dentro de la migración de una pantalla |
| Íconos | Phosphor y un juego dibujado a mano (`components/ui/Icon.tsx`) | `UiIcon` por significado; el juego pasa a Iconoir | **Sistema**, con Iconoir cuando entre la dependencia |

Lo que el resto de Studio hace bien y se conserva: la densidad en pantalla ancha (13 px y controles de 32 px), la barra y el lateral, la tabla densa y los filtros a la vista sobre los datos.

## 3 · Una tabla de valores para Studio, el sitio y el Pitch Kit

Los valores del sitio se leyeron de `apps/website-next/src/styles/tokens.css` y los del Pitch Kit de `packages/pitch-kit/engine/`, ambos en `main`, al escribir el documento 81. No se volvió a preguntar a esas sesiones para este documento: una fila marcada «por confirmar» debe confirmarse con ellas antes de construir sobre ella.

| Valor | Studio | Sitio | Pitch Kit (estudios) | Regla |
|---|---|---|---|---|
| Familia | Product Sans | Google Sans | Google Sans | Studio usa la familia de producto |
| Tinta, grises y líneas | `#0a0a0a`, `#2b2b2b`, `#6d6d6d`, `#999999`, `#eeeeee`, `#dadada` | los mismos | los mismos | **Igual** |
| Teal | `#008a8a`, texto `#007a7a`, suave `#e6f7f7` | igual | igual | **Igual.** Hallazgo, métrica neutra, lo que abre evidencia |
| Coral | `#e2543c`, suave `#fdece8` | igual | igual | **Igual.** Barrera, lo negativo |
| Verde | `#008f66` | igual | igual | **Igual.** Lo positivo |
| Cian y rojo brillantes | no se usan | sólo en el logotipo | sólo en el logotipo | **Igual:** nunca en interfaz ni en datos |
| Tamaño de texto | 13 px ancho, 15 px celular | 17 px | proporciones a 1920 px | **Cambia por medio.** Herramienta densa, sitio de lectura, lámina proyectada |
| Alto de control | 32 px ancho, 44 px celular | 48 a 52 px | no aplica | **Cambia por medio** |
| Radios | control 12, hoja 16, flotante 24, píldora | 12, 16, 24, píldora | mismas proporciones | **Igual** |
| Fondo | trabajo `#f4f4f4` con hojas blancas | blanco | blanco | **Cambia por medio.** La herramienta separa superficies; la lámina no |
| Sombra | casi nula; crece sólo en lo que flota | igual | sin sombra | **Igual en criterio** |
| Movimiento | 160 y 280 ms, curva del sitio | 160, 280 y 560 ms | no aplica | **Igual; Studio sin la larga** |
| Íconos | Iconoir vía `UiIcon` (migración pendiente) | Iconoir | Iconoir, trazo 1.5 | **Igual.** Nunca rellenos ni mezclados con otro juego |
| Plataformas | logo de la plataforma junto a su nombre | Simple Icons | logo de la plataforma siempre | **Igual.** Nunca el nombre solo |
| Cifra | valor y su base en palabras | — | valor y su base en palabras | **Igual.** Al cliente nunca muestra, embudo ni totales analizados |
| Cita | texto original, plataforma, fecha, enlace | — | igual, con traducción en gris | **Igual** |
| Color en gráficas | plano; teal para la serie principal, coral y verde con su sentido | — | plano, mismo sentido | **Igual.** La paleta para más de tres series está **por confirmar** con Pitch Kit: no se inventa |
| Imagen | no se usa en la herramienta | fotografía de estudio | gente real, lugar lavado a blanco | **Cambia por medio** |

## 4 · Las piezas que faltan para las pantallas de Signal

Cada pieza se construye una vez. Entre paréntesis, su nombre propuesto. «Ancho» es de 980 px en adelante; «celular», lo demás. Todas usan sólo valores de `tokens.json`.

### 4.1 Encabezado de página (`UiPageHeader`)

- **Anatomía:** regreso opcional (botón de ícono) · título · una línea de contexto opcional (la marca, el periodo) · acciones a la derecha, una principal como máximo.
- **Estados:** normal; cargando (el título se muestra, las acciones se deshabilitan).
- **Densidad:** ancho, una fila, título de 18 px peso 500. Celular, título de 20 px; las acciones bajan a una segunda fila y, si son más de dos, se agrupan en un botón «Más».
- **Sí:** un título que nombra la pantalla. **No:** rótulo de sección encima, ícono decorativo junto al título, párrafo que repite lo que la pantalla ya muestra.
- **Parte de:** `UiSection` (título y acciones) y `UiIconButton`.

### 4.2 Barra de filtros (`UiFilterBar`)

- **Anatomía:** filtros a la vista en una fila · cada filtro es una ficha con su nombre y su valor («País: México») que abre su lista · «Agregar filtro» como pastilla «+» · «Quitar filtros» discreto cuando hay alguno · cuenta del resultado a la derecha.
- **Estados:** sin filtros; con filtros; aplicando (la cuenta se sustituye por el giro); sin resultados (lo dice el estado vacío de la lista, no la barra).
- **Densidad:** ancho, una fila que envuelve; fichas de 32 px. Celular, un solo botón «Filtros» con la cantidad activa, que abre una hoja inferior con todos; las fichas activas se desplazan en horizontal bajo él.
- **Sí:** un filtro por omisión se muestra como tal (la relevancia, el país elegido). **No:** listas nativas, filtros escondidos sin indicar cuántos hay, un botón «Aplicar» en ancho (se aplica al elegir).
- **Parte de:** `UiSelectOne`, `UiSelectMany`, `UiChip`, `UiAddChip`.

### 4.3 Pestañas de vista

- Ya existe: `UiTabs`. Para vistas dentro de una pantalla (por ejemplo, temas y narrativas) se usa tal cual, arriba; en celular, con desplazamiento horizontal si no caben. La variante `dock` queda sólo para alternar dos paneles en celular.
- **No:** pestañas para filtrar datos (eso es un filtro) ni más de seis.

### 4.4 Tarjeta de tablero (`UiCard`)

- **Anatomía:** título de 13 px peso 500 · ayuda opcional que se abre con un toque · acción opcional («Ver todo») · contenido · nota de origen en gris pequeño al pie.
- **Estados:** con datos; cargando (esqueleto del contenido, título visible); vacía (4.10); con error (4.10).
- **Densidad:** ancho, relleno de 16 px, en una rejilla de 12 columnas con separación de 16 px. Celular, una columna, relleno de 16 px.
- **Sí:** mide lo que su contenido. **No:** alto mínimo fijo, borde de color, tarjeta dentro de tarjeta, título como lema.
- **Parte de:** `UiSheet` y `UiSection`.

### 4.5 Tabla de datos (`UiTable`)

- **Anatomía:** encabezados (12 px, peso 500, gris secundario) · filas · columna numérica alineada a la derecha con cifras tabulares · orden por columna · fila que se abre.
- **Estados:** normal; fila bajo el cursor; fila seleccionada (relleno); ordenada (flecha en la columna); cargando (filas de esqueleto); vacía; con error.
- **Densidad:** ancho, filas de 36 px, celdas de 8 × 12 px, línea fina entre filas, encabezado fijo al desplazar. Celular, **cada fila se vuelve una ficha**: la primera columna como título y las demás como pares nombre y valor; sin desplazamiento horizontal.
- **Sí:** hasta siete columnas; el resto, en el detalle. **No:** cebra, bordes verticales, texto centrado, acciones en cada celda.
- **Parte de:** `UiProperties` (para la forma de celular) y la densidad de `admin-table`.

### 4.6 Lista (`UiList`)

- **Anatomía:** fila con título · una línea secundaria · dato o etiqueta a la derecha · flecha si abre algo.
- **Estados:** normal; bajo el cursor; seleccionada; deshabilitada.
- **Densidad:** ancho, filas de 44 px con dos líneas o 32 px con una. Celular, 56 px con dos líneas; toda la fila es el toque.
- **Sí:** para objetos que se abren (menciones, temas, estudios). **No:** para comparar cifras entre filas (eso es una tabla).
- **Parte de:** `UiProperty` y `UiStep`.

### 4.7 Tarjeta de cifra (`UiMetric`)

- **Anatomía:** nombre de la métrica · valor · unidad · base en palabras («de la conversación sobre la marca en México») · cambio contra el periodo anterior, opcional, con flecha y texto.
- **Estados:** con dato; sin dato (raya y el motivo); cargando.
- **Densidad:** ancho, valor de 18 px peso 700, cuatro por fila. Celular, valor de 20 px, dos por fila.
- **Sí:** el color del cambio sigue el sentido (verde mejora, coral empeora), nunca la dirección de la flecha por sí sola. **No:** ícono encima de la cifra, cifra sin base, y hacia el cliente ninguna muestra, embudo, cobertura ni total analizado.
- **Parte de:** la «Cifra» prevista en el documento 81.

### 4.8 Marco de gráfica (`UiChartFrame`)

- **Anatomía:** título descriptivo · leyenda arriba a la izquierda (color y nombre) · área de la gráfica · nota de origen · resumen en texto para lector de pantalla.
- **Estados:** con datos; cargando; vacía; con error; con pocos datos (lo dice en una línea en vez de dibujar una curva engañosa).
- **Densidad:** ancho, alto de 240 px por omisión. Celular, 200 px; la leyenda envuelve; el detalle de un punto se abre con un toque, no al pasar el cursor.
- **Sí:** color plano con sentido; ejes y rejilla en línea fina gris. **No:** degradados, sombras, tercera dimensión, más de tres series sin la paleta confirmada.
- **Parte de:** `UiCard`. El marco no dibuja la gráfica: la envuelve.

### 4.9 Paginación (`UiPagination`)

- **Anatomía:** «Anterior» y «Siguiente» · posición («1 a 50 de 1,240») cuando el total se conoce.
- **Estados:** primera página; intermedia; última; cargando.
- **Densidad:** ancho, alineada a la derecha bajo la tabla. Celular, un botón «Cargar más» de ancho completo.
- **No:** números de página, ni un total que el cliente no deba ver.
- **Parte de:** `UiButton`.

### 4.10 Estados vacío, de carga y de error (`UiEmpty`, `UiSkeleton`, y `UiNotice` que ya existe)

El módulo que llega por streaming es dueño del único H1. El bloque temporal usa `UiSkeleton` sin título de página. En la primera lectura, `UiPendingTable` conserva los encabezados y las columnas de `UiTable` o `MatrixTable` y `UiList loading` conserva el lugar de las filas. Una línea decorativa de `UiSkeleton` sin etiqueta queda fuera del árbol accesible. Al filtrar, `UiRefresh` rodea sólo los resultados afectados y conserva lo que ya se ve hasta recibir el siguiente corte.


- **Vacío:** una frase que dice qué falta y una acción si la hay. Sin ilustración.
- **Carga:** esqueleto con la forma de lo que viene (líneas, filas), no un giro al centro; el giro queda para una acción en curso (`UiStep`).
- **Error:** `UiNotice` de error con lo que pasó en palabras y «Reintentar». Nunca un código, un identificador de corrida ni un mensaje del servidor.
- **Densidad:** igual en los dos anchos; ocupan el lugar del contenido sin mover la página.
- **Parte de:** `UiNotice`, `UiStep`.

### 4.11 Panel lateral o ventana (`UiPanel`)

- **Anatomía:** título · cerrar · contenido con desplazamiento propio · pie con las acciones.
- **Estados:** cerrado; abierto; con cambios sin guardar (pregunta antes de cerrar).
- **Densidad:** el detalle sigue la sección 5.1. Una ventana temporal para decidir o filtrar puede usar una hoja inferior en celular.
- **Sí:** el foco entra al abrir y vuelve a donde estaba al cerrar; Escape cierra. **No:** panel sobre panel, formulario largo en una ventana.
- **Parte de:** `UiSheet` (radio flotante de 24 px y sombra flotante).

### 4.12 Fichas e insignias

- Ya existen: `UiChip` (un valor elegido, neutro, que se quita entero) y `UiTag` (un estado o el origen de un dato; teal sólo si abre evidencia).
- **Falta `UiBadge`:** una cantidad junto a una pestaña o un filtro, 12 px, gris; es la que hoy dibuja `UiTabs` en su contador y debe salir de ahí.
- **No:** insignias de colores para decorar, ni dos formas distintas para el mismo estado.

### 4.13 Lo que ya existe y se usa tal cual

`UiButton`, `UiIconButton`, `UiLinkButton`, `UiField`, `UiTextInput`, `UiTextArea`, `UiSwitch`, `UiSelectOne`, `UiSelectMany`, `UiChip`, `UiAddChip`, `UiTag`, `UiSheet`, `UiSection`, `UiProperties`, `UiTabs`, `UiMessage`, `UiAnswers`, `UiStep`, `UiNotice`, `UiStack`, `UiFormGrid`, `UiSplit`.

## 5 · Patrones de pantalla

Tener las piezas no basta: una pantalla armada con las piezas correctas puede seguir sin parecerse a nada. El 12 de diciembre de 2026 el fundador rechazó la primera migración del «Mapa de temas» por eso: era un formulario encima de una tabla, con el detalle derramado bajo la fila y siete botones iguales. Esta sección dice cómo se **compone** una pantalla. Lo que se toma de cada referencia: de Shopify, la estructura (índice, detalle, acciones); del sitio, la calma (aire, una sola cosa importante por vista); del Pitch Kit, cómo se muestra un dato (cifra con su base, cita con su origen).

### 5.1 El índice con panel de detalle

En escritorio se lee de izquierda a derecha. El título, los filtros y la lista comparten borde inicial. Con resultados se elige al cargar el primer objeto disponible o la selección válida de la URL. El detalle siempre ocupa la derecha, sin botón de cierre. Cambiar de fila sustituye el detalle, mantiene la lista y actualiza la URL. El detalle tiene su propio desplazamiento.

En celular primero se ve la lista. Al elegir se abre una página de detalle con Atrás, contenido y acciones al final del flujo. Atrás y el historial del navegador recuperan la lista en la posición que tenía. Una URL de detalle también permite volver a la lista. Una ventana temporal de edición conserva su protección de cambios pendientes.

El resaltado cubre el renglón entero. Al tocar y al mover el foco desde la aplicación no se dibuja contorno. Con teclado el foco sigue visible.

### 5.2 Jerarquía de acciones

| Dónde | Cuántas | Cómo se ven |
|---|---|---|
| Encabezado de página | Una principal como máximo | Botón principal (tinta). Lo demás, en un botón «Más» |
| Fila de una tabla o lista | **Una**, la más frecuente, y sólo si se puede hacer sin más datos | Botón discreto o de ícono; aparece con el cursor en pantalla ancha y siempre en celular |
| Pie del panel de detalle | Una principal y, a su lado, las secundarias | Principal en tinta; secundarias con borde |
| Lo que quita, deja fuera o detiene | Separado de las demás, al final | Variante de peligro. Nunca del mismo aspecto que «Guardar» o «Mover» |

- **Una acción existe una sola vez en la pantalla.** Si está en la fila, no se repite en el panel con otro nombre.
- Un botón dice lo que hace con su objeto a la vista: «Dejar fuera», no «Dejar este tópico fuera del tema», porque el panel ya dice de qué tópico se trata.
- Un botón que todavía no puede usarse dice por qué, o no se dibuja. No se dejan grises sin explicación.
- Más de tres acciones secundarias van a un menú «Más».

### 5.3 Lo que una acción necesita se pide junto a ella

- Un motivo, una confirmación o un destino («¿a qué tópico lo fusiono?») se piden **al hacer la acción**, en el mismo lugar: dentro del panel, bajo el botón que la inició, con «Confirmar» y «Cancelar».
- **Nunca un campo global arriba de la pantalla** que se aplique a la siguiente acción que alguien haga: nadie sabe a qué se refiere ni si sigue vigente.
- Lo opcional se dice opcional y no bloquea. Lo que se puede deshacer se hace sin preguntar y se ofrece «Deshacer»; sólo lo que no se puede deshacer pide confirmación.
- Lo que una regla hace («no borra nada, sólo deja de contar») cabe en una línea junto a la acción, o en una ayuda que se abre con un toque. No en un párrafo al inicio.

### 5.4 Ancho de la hoja y columnas

`UiPage` alinea a la izquierda título, acciones y cuerpo en una sola columna. Los índices y tablas ocupan todo el espacio por omisión. En `UiTable` el nombre absorbe el espacio libre, el extracto recibe 32 % y el texto se limita a 420 px y las columnas de estado y acción conservan el ancho necesario. En pantalla estrecha cada fila es una ficha.

Usar `measure="form"` para lectura y captura de datos, incluidas Importaciones (720 px con la hoja), y `settings` para ajustes y Consumo (960 px). En `conversation` la conversación ocupa hasta 720 px y la ficha hasta 420 px con 24 px de separación desde 980 px. En `review` el brief ocupa hasta 720 px con un resumen de 320 px y 12 px de separación desde 1280 px. Al apilar se conserva el ancho de lectura. Los límites incluyen el encabezado, se reducen al ancho disponible y nunca centran la página.

`UiIndex` ocupa el ancho disponible desde el inicio. La lista usa el valor `layout.detail` de 420 px y cede hasta el 44 % del espacio si hace falta. El panel crece. Un campo llega hasta 480 px y un párrafo de lectura hasta 62 caracteres. En ambos anchos el nombre puede envolver y la cifra se alinea a la derecha en su misma fila.

### 5.5 Encabezado de grupo

El nombre lleva mayor peso y tamaño que las filas. El chevrón izquierdo pliega o despliega. El nombre selecciona el grupo cuando tiene detalle. El fondo opaco y la línea inferior separan las filas al desplazar en celular. El resaltado ocupa todo el ancho con las mismas esquinas que las filas. Una sola acción nunca forma un menú. La acción colectiva se ofrece en el pie del detalle.

### 5.6 Ejemplo trabajado. Mapa de tópicos

El resumen cuenta grupos y tópicos. Al entrar en escritorio se elige el primer tópico del primer grupo. Cada fila muestra nombre y menciones. Se omite Relación. Sólo un tópico cercano lleva la etiqueta «Cercano a la categoría» y la explicación en su detalle. Al final siempre aparecen plegados «Fuera de la categoría» para decisiones automáticas y «Dejados fuera» para decisiones de personas, con opción de regresar para quien puede editar.

El detalle muestra menciones, parte del mapa, red principal, evolución, redes, descripción sin claves técnicas y citas. Las menciones probables se explican sólo al equipo y se excluyen de las cifras. El grupo permite abrir sus tópicos y dejar fuera el conjunto con motivo opcional. La acción principal del tópico es fusionarlo. Lo que se quita se confirma donde se pidió.

### 5.7 Antes de dar por buena una pantalla

- ¿Se entiende qué es lo importante en tres segundos? Una sola cosa principal por vista.
- ¿Cada acción existe una vez, con su jerarquía, y lo que quita se distingue?
- ¿Algo se pide antes de saber para qué? Entonces está en el lugar equivocado.
- ¿Algún campo, columna o texto mide más de lo que su contenido necesita?
- ¿Hay texto que explica la pantalla en vez de que la pantalla se explique?
- ¿Funciona a 390 px con el pulgar, sin desplazamiento horizontal?

## Cómo se entrega una pantalla migrada

1. Las piezas nuevas que necesita, cada una en su propio cambio pequeño: pieza, estilos en `ui.css`, dibujo en `/ui` con todos sus estados, palabras en inglés y español, y prueba montada.
2. La pantalla, sólo con piezas. Se borran sus reglas de las hojas anteriores y se baja la lista congelada (`UI_SYSTEM_FREEZE=1`, sólo para bajar números).
3. Usar la pantalla en navegador real a 1440 y 390 px con ratón y toque. Cargar, pasar el cursor, elegir y cambiar, plegar, desplegar, abrir y cerrar, ir y volver, llegar al final y probar cada acción hasta su confirmación. Revisar el teclado cuando haya campos.
4. Dejar una captura por estado en `CAPTURAS.md` y en el PR. Comparar con el encabezado de la página, la letra y los espacios del sistema.
5. Contestar 5.7 en el PR y decir si hay contenido centrado o desalineado, resaltados o bordes indebidos, menús de una opción, texto técnico o superposiciones al desplazar. Explicitar qué no se probó. Comprobar la proyección del cliente en los datos y en pantalla.

## Lo que falta decidir

- **Paleta para gráficas de más de tres series.** Preguntar a Pitch Kit antes de construir `UiChartFrame`.
- **Barra superior y lateral en celular.** El fundador propuso quitar el logotipo y dejar el botón flotando en claro; es una migración propia del cascarón.
- **Las cuatro elecciones abiertas en `/ui`** (redondeo, botón principal, fondo y letra): mientras el fundador no elija, vale la recomendada.
- **Iconoir:** falta agregar la dependencia y cambiar `UiIcon`. Los nombres de ícono acordados con Pitch Kit entran al documento 81 con ese cambio; hasta entonces una pieza pide su ícono por significado a `UiIcon` y no importa un juego por su cuenta.

## 6 · Base de Studio del 13 de diciembre

`components/ui/primitives` contiene el código que genera shadcn con Base UI. Las adaptaciones ahí dan el comportamiento de teclado, foco y paneles y conectan las variantes al tema. `components/ui/Ui*` compone esas primitivas en las piezas del producto. Una pantalla importa la composición, no mantiene otra versión. Por ejemplo `UiButton` y `UiLinkButton` comparten las variantes del botón y el enlace protegido sigue sin precarga.

Ejecutamos `shadcn init --base base --preset nova` en una copia de configuración desechable para importar el manifiesto y el botón sin sobrescribir estilos. Conservamos Phosphor y la fuente del producto. `packages/ui-tokens/tokens.json` genera las propiedades de shadcn y el tema Tailwind v4 al ejecutar `node packages/ui-tokens/build.mjs`. La generación de utilidades se limita a este directorio con prefijo `tw:`. No se importa Preflight. En la galería se verifica el CSS compilado y la navegación con teclado y puntero. La introducción de Preflight queda para después de retirar las hojas antiguas.

## 7 · Registro privado de Studio

El registro pertenece al monorepo y presupone el layout, los mensajes de next-intl y el generador de tokens de Studio. La fuente son los archivos de la galería en la misma revisión. El manifiesto de `apps/studio/registry.json` reparte las dependencias entre `@noisia/foundation` (tema y primitivas), `@noisia/charts` (UiChart y ECharts) y `@noisia/studio` (composiciones). Phosphor ya se usa en UiIcon y funciona en servidor. Las redes se dibujan con SignalSourceIcon.

Desde `apps/studio`, ejecuta `node registry.mjs --check` y después `node registry.mjs`. El proceso lee exclusivamente los archivos permitidos al arrancar y responde en loopback. Reinícialo al cambiar el código y ciérralo al terminar. No publica los fuentes en el sitio ni requiere credenciales. No expongas ese puerto por un túnel.

En otra terminal situada en la misma carpeta verifica el manifiesto y consulta el catálogo local.

```sh
corepack pnpm dlx shadcn@4.24.1 build -o ../../.data/registry-check
corepack pnpm dlx shadcn@4.24.1 view @noisia/studio
corepack pnpm dlx shadcn@4.24.1 add @noisia/studio --dry-run
```

Para Codex abre el proyecto en `apps/studio` y usa `codex mcp add shadcn -- npx -y shadcn@4.24.1 mcp`. Para Claude Code, desde el mismo directorio, usa `claude mcp add --scope local shadcn -- npx -y shadcn@4.24.1 mcp`. Si el cliente se abre en la raíz, configura el directorio de trabajo del servidor en `apps/studio` para que encuentre components.json. Reinicia el cliente y pide que consulte `@noisia/charts`. Debe mostrar UiChart y su dependencia foundation. La instalación se hace con `add` sólo para piezas ausentes y tras revisar el diff. Evita sobrescribir cambios locales. Visita `/ui` con ambos tamaños para verificar estados y foco.

Referencias de [registros por espacio de nombres](https://ui.shadcn.com/docs/registry/namespace) y [servidor MCP de shadcn](https://ui.shadcn.com/docs/mcp).

## Fundamentos comunes de Studio · 14 de diciembre

`packages/ui-tokens/tokens.json` es la fuente de la escala. Regenerar con `node packages/ui-tokens/build.mjs`. Product Sans se sirve localmente en 400 y 700 con `font-display: swap`. El armazón, los controles y las gráficas usan el mismo token. Sólo se admite monoespaciado para contenido literal como una consulta. El documento del estudio tiene tipografía propia. Espaciado normal entre letras.

|Uso|Tamaño e interlínea en px|Peso|
|---|---|---|
|Página, UiPage|20/28|700|
|Sección|16/24|700|
|Título en tinta, UiCardHeader|14/20|700|
|Cuerpo|14/20|400|
|Detalle secundario y globos|13/18|400|
|Metadatos y ejes|12/16|400|
|Cifra tabular|26/32|700|

- `UiPage` ordena migas, acciones, filtros y contenido a la izquierda. `UiCardHeader` alinea título y ayuda con la acción. Admite subtítulo. Toda cifra o gráfica lleva `UiHelp` con definición y cálculo traducidos. Se abre al pasar el ratón o con teclado y en teléfono usa la hoja de filtros.
- `chartTooltip` confina el globo al lienzo. Usa superficie blanca, radio de control de 12 px, borde y sombra de capa. Las etiquetas son nodos de texto. La fila empareja punto, nombre y valor tabular. Un toque fuera lo cierra.
- `UiScrollArea` observa el contenido y el tamaño disponible. El degradado sólo indica que queda recorrido. Usarlo para listas, pestañas y tablas. El encabezado fijo lleva una transición a la superficie del armazón.
- La selección de fila usa fondo neutro y nombre en negrita. En segmentos se elige con pastilla blanca y sombra. El puntero carece de contorno. El foco visible conserva el anillo de marca de 2 px con separación.
- En la primera lectura se reserva la retícula. `useRetainedRead` requiere un ámbito estable de autorización y recurso. Al cambiar el ámbito se descartan los datos visibles. Las respuestas abortadas no pueden ganar a una más reciente. Los errores sustituyen los datos. Mientras cambia un filtro, `UiRefresh` mantiene inerte la sección afectada, con opacidad del 60 % e indicador superior. Mantener los demás controles operativos.
- Ejecutar `node --test scripts/studio-ui-browser.mjs`. A 1440 y 390 comprobar el armazón fijo, el desplazamiento del contenido, el centro visible de las capas y su cierre, tamaño, familia, peso, foco, enlaces, exceso horizontal, áreas de desplazamiento y CLS de sesión menor que 0,02. La prueba monta componentes reales sobre un transporte sintético sin autenticación externa. Verificar manualmente además los nombres largos y el estado vacío en cada pantalla.

## Analítica de Tópicos

La galería muestra `UiOverview`, `UiDirectory`, `UiReportDetail` y `UiEvidence`. El primer nivel reserva cinco tarjetas en dos columnas en teléfono. La última ocupa una fila. Las barras con nombre arriba sustituyen al eje largo. Las redes usan el icono oficial y la selección empieza en X si existe. La serie táctil sigue el día de la coordenada horizontal. El directorio separa el encabezado de la lista desplazable. Una fila identifica menciones, interacciones y cambio. En el teléfono los rótulos viajan con cada valor.

En `UiChart`, `momentum` divide el crecimiento del tópico entre el crecimiento total. El eje vertical divide interacciones por mención entre la mediana de los tópicos elegibles. Se necesitan veinte menciones en cada periodo. Si la mediana es cero o falta la base de comparación se explica la ausencia de la gráfica. Para una mediana positiva, una tasa individual de cero ocupa una banda inferior fuera de la escala logarítmica. El área es proporcional al número de menciones. Las etiquetas se colocan por tamaño y extremos en espacios libres. En teléfono se priorizan cinco por volumen. El eje alternativo de postura queda apagado hasta contar con su lectura propia.

`UiAnalysisLayout` conserva los filtros activos durante la consulta. Las acciones sobre resultados anteriores quedan inertes. Las migas y el gesto de orilla permiten regresar en las pantallas apiladas. La evidencia inicia en orden de interacción, muestra vistas sólo a falta de interacciones y nunca interpreta HTML del proveedor.

## Paneles de indicadores, comparación y filtros

`UiPage` admite un subtítulo junto al título y un estado a la derecha. `UiFilterBar compact` usa dos columnas en teléfono y una fila flexible en escritorio. `AdaptiveFilter` comparte el contenido de un filtro entre popover y hoja. `ChoiceFilter` conserva la agrupación, admite valores largos y expone la selección a lectores de pantalla. El estado de aplicación se anuncia sin desplazar el tablero. Las fechas se presentan con el mismo vocabulario en servidor y navegador.

`UiMetric` en una retícula de cifras admite datos ausentes. Reservar el guion para lo que no se puede medir. Las opciones sin datos del control segmentado quedan desactivadas. `UiChart` admite series preconfiguradas, incluidas composición, líneas de balance y anillos, dentro del ciclo de tamaño, eventos y globos del sistema. Los formateadores entregan texto y valores que el globo convierte en nodos seguros.

`MatrixTable` es la variante para un cruce cuyo número de columnas depende de las opciones de una pregunta. Mantiene los encabezados semánticos y se desplaza horizontalmente en `UiScrollArea`. Reservar `UiTable` para índices y filas de recursos. Al cambiar de pregunta, conservar los resultados previos atenuados y con sus propios encabezados hasta que llegue la nueva tabla.

### Índices de conversaciones

En un índice con búsqueda diferida, `TextControl` admite `clearLabel` y reserva el lugar de la acción de borrar. `UiRefresh reserve="results"` mantiene un área de lectura al pasar de muchas filas a ninguna. Conservar la última tabla mientras llega una página autorizada. Ante un cambio de permisos se quita también el detalle. `UiTable` acepta `onRowClick` si el botón de apertura ya viene en la celda y hay casillas independientes. Las etiquetas y controles internos nunca activan la fila. Las columnas se reordenan también con botones accesibles. Usar el mismo periodo, comparación y selección adaptable que en Analytics.

### Detalles y matrices de registros

Usar `UiDisclosure` para trazabilidad opcional, dentro de la hoja de detalle. La etiqueta explica lo que aparecerá al expandir. Agrupar claves y valores con `UiProperties`. Para comparar muchos atributos de un registro, `MatrixTable` en modo `records` conserva el identificador como encabezado de fila. El desvanecido y el desplazamiento pertenecen al área de tabla. `UiSheet` puede encogerse hasta el ancho del contenedor sin empujar los filtros.

### Recepción y configuración de una fuente

`UiMetric sharedBase` conserva ayuda individual y permite explicar una base común una sola vez debajo del grupo. Usar `UiTextInput` con `name` y `defaultValue` para datos leídos al enviar un formulario y con `value` y `onChange` para campos controlados. La fecha de conservación es un dato de entrada, distinto del filtro de periodo. `UiDisclosure onToggle` permite diferir la lectura de un diagnóstico hasta que se abre.

### Campos que se repiten en el editor

`UiLabeledInput` crea un identificador por montaje y enlaza la etiqueta con el control. Con `rows` presenta el área multilínea. `UiSelectField` usa el mismo selector de Base UI que la galería para distinguir entre el valor persistido y el nombre traducido. Para una agrupación con título y bloqueo conjunto usar `UiFieldset`. Los controles en portal reciben también `disabled` de forma explícita.

`UiAttach` es el archivo opcional de una conversación: un botón discreto junto a la acción abre el selector del dispositivo; ya elegido, el nombre del archivo ocupa el lugar del botón con una × para quitarlo y la nota sobre el archivo queda debajo. La acción va dentro de la pieza para compartir renglón. No usar un desplegable para esconder un archivo opcional. Un formulario cuyo dato principal es un archivo usa el campo de archivo con etiqueta.

### Índices con destino

Cuando cada fila abre su propia página, usar `UiList` con `href`. La fila completa es el enlace, sin precarga. La identidad va en `title`, la fecha y revisión en `description` y el estado en `trailing`. Reservar `onToggle` para abrir selección y panel dentro de la misma vista. En `Radios` se puede proporcionar `values` para persistir claves independientes del idioma.

### Estudios y evidencia

Los estudios terminados se leen en `UiIndex` dentro de `UiPage`. En escritorio, `useUiIndexSelection` resuelve la primera fila válida antes de pintar para que los nombres se midan una sola vez al lado del detalle. En móvil se entra por selección y se regresa con Atrás. El equipo conserva periodo, actualización e indicadores con base común. La evidencia por grupo abre la hoja del sistema y agrupa cada texto con su fecha y origen en `UiQuote`.

En Preparar y publicar, el formulario largo de la hoja vincula su acción fija con `UiButton form`. El control `Toggle` admite `name` y `value` para conservar el contrato de un formulario existente. El botón no debe activar otro formulario al moverlo al pie de una hoja.

En la ficha con acciones múltiples usar `UiProperty` con `UiChipRow`. En móvil la fila de acciones baja completa bajo el valor. El correo y la fecha pueden envolver sin perder ancho aunque aparezcan un estado y dos acciones.

Configuración usa `UiProperties` para estados y versiones, `UiSelectField` con el valor remitido y `Overlay` para la acción destructiva. Un panel que lee al montar debe comenzar en carga y reservar las líneas del formulario resultante.

Los catálogos de `UiSelectOne` y `UiSelectMany` usan `UiScrollArea` cuando hay demasiadas opciones. El selector múltiple queda abierto hasta salir del campo o pulsar Escape. `UiDisclosure` admite apertura controlada para mostrar un formulario por acción y `UiLabeledInput` conserva el foco por referencia.

Marcas usa UiPage y una UiList de filas completas. Se comparte AppBrandList con la ficha del cliente. La paginación usa acciones desactivadas en los extremos. En tres páginas con 101 marcas, un perfil sin alta y un vacío verifiqué los enlaces, el destino de cliente a Lo que sabemos y la ausencia de alta para el lector.

Clientes usa UiPage con el alta en la cabecera y UiList con nombre, marcas activas y enlace en toda la fila. Abrí las 50 filas sintéticas, incluida una cuenta sin marcas y los nombres legales largos. También probé sin cuentas.

La ficha de cliente usa UiPage junto con la misma AppBrandList que Marcas. La lectura simulada exige la organización solicitada. Probé tres páginas sobre 101 marcas, el vacío, los enlaces a marcas, el regreso y el alta.

Para directorios con varias vistas, combinar `UiTabs` con `UiList` o `UiProperties`. Los estados usan `UiTag` y los recuentos consecutivos llevan un separador localizable. La edición individual usa `Overlay` en modo `sheet` para mantener ancho de lectura en escritorio y aprovechar el ancho disponible en el teléfono.

`UiSelectField` con `hideLabel` conserva su nombre accesible cuando la función del campo ya se identifica en la propiedad. Una acción de servidor que actualiza la cookie de idioma y revalida el layout no debe recargar el documento. Conservar la selección anterior si falla.

### Conversaciones y fichas largas

En UiSplit, el panel de apoyo usa UiScrollArea. Las acciones de UiProperty pueden envolver el texto y respetan el ancho disponible de su valor. Comprobar el borde de cada acción respecto de su columna incluso cuando el ancho del documento coincide con el del dispositivo.

### Corrección de una fila

Al editar una mención, conservar el tópico, el orden y el área de evidencia a la vista. Tras el éxito se cierran las acciones y se invalida tanto el resumen como el detalle. Volver a leer desde la primera página, pues las posiciones de las siguientes dejan de ser válidas. No permitir una segunda edición sobre filas retenidas mientras llega la respuesta.

### Archivos y fechas en formularios

Usar los campos de la galería para archivo y fecha local. En formularios que se envían como `FormData`, el nombre y el valor pertenecen al control. Cuando es obligatorio conservar una selección al buscar su reemplazo, usar `UiChoice` con `replaceOnly`.

### Títulos de marca

El H1 de toda entrada de marca coincide con `App.nav.brand` en ambos idiomas. La marca y la organización identifican el contexto en la ruta superior. La explicación va en el subtítulo. Se conserva el nombre propio al abrir un detalle sin entrada en el menú. `UiPage` y `UiAnalysisLayout` consumen el título que corresponde a la sección del armazón. La prueba de navegación compara las etiquetas renderizadas y `checkBrandHeading` hace la misma comprobación en el navegador.

### Navegación y anchos de la aplicación

`UiNavigation` recibe sólo los destinos autorizados del catálogo. A partir de 768 px ofrece barra lateral de 208 px o 56 px. Por debajo de 1280 arranca compacta si falta la preferencia personal. En celular, tres destinos y Más abren enlaces o una hoja. El panel opcional del asistente ocupa 400 px desde 1440 y se superpone debajo de ese ancho. Sin contenido habilitado se omite la acción completa. En `/ui` se puede plegar, desplegar y abrir Escucha.

`UiDashboardGrid` distribuye doce columnas en una, dos, tres y cuatro tarjetas a partir de los cortes de teléfono, tableta, escritorio y pantalla amplia. Las tarjetas comparten los tokens de la aplicación. En `UiExplorer` la lista y el detalle conviven desde 1280. Los formularios y ajustes usan los topes de 720 y 960 px y el texto largo se limita a 72 caracteres por línea.

### Presentaciones de estudio

`UiPresentation` muestra el documento continuo con láminas 16:9 en un marco aislado. Su barra usa `UiButton` y `UiChipRow` para avanzar, retroceder, revisar miniaturas y entrar o salir de pantalla completa. Acepta teclado y deslizamiento lateral. Compartir conduce al campo de destinatario del equipo. Un lector sólo copia su enlace personal, que sigue exigiendo sesión, destinatario y permiso. El adaptador de pantalla se agrega después de verificar la copia, con su propio hash en la política de scripts. No modifica la publicación ni el documento para imprimir. `UiTabs` cambia el tema. La página actual vuelve a mostrarse después de cambiarlo. La lectura en `UiSection` debajo del marco conserva el título y el contenido a tamaño de Studio para celular. El ejemplo interactivo se abre desde `/ui` en `/ui/study`. Los tokens del documento sólo se aplican dentro del marco.

El marco de estudio utiliza la copia privada versionada de `apps/studio/study-kit`. La galería comprueba su integridad con el manifiesto de Studio en un directorio sin el paquete de autoría.

### Importación de archivos

`UiFileDrop` combina la etiqueta, el selector accesible por teclado y la zona de arrastre. Durante el arrastre muestra el fondo suave, el borde activo y la indicación de soltar. Al elegir un CSV muestra el nombre y el icono de archivo. Hay un ejemplo en Campos de la galería. Para revisar cobertura se usa `UiPeriod` con fechas exactas y la hoja inferior en pantallas angostas. No se propone un intervalo hasta leer el archivo.

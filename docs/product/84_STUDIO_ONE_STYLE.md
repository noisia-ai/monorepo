# Studio: un solo estilo

Fecha: 12 de diciembre de 2026. Responsable: R18. Pedido por el fundador a través del auditor.

Este documento es la definición con la que se migra cualquier pantalla de Studio. Complementa al [sistema de interfaz](81_NOISIA_UI_SYSTEM.md), que explica el porqué y las referencias; aquí está la decisión, qué gana en cada diferencia, los valores compartidos con el sitio y el Pitch Kit, la especificación de las piezas que faltan para las pantallas de Signal y los patrones con los que se compone una pantalla.

Quien migre una pantalla construye cada pieza **una vez**, en `apps/studio/src/components/ui/`, la dibuja en `/studio/ui` y la reutiliza. No se resuelve una pantalla con estilos propios.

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
| Letra | Product Sans | Google Sans 400, 500 y 700 | **Sistema.** Es la del sitio y la de los estudios. El fundador puede revertirlo en `/studio/ui`; mientras no lo haga, Google Sans |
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
| Familia | Google Sans | Google Sans | Google Sans | **Igual en los tres** |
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

- **Vacío:** una frase que dice qué falta y una acción si la hay. Sin ilustración.
- **Carga:** esqueleto con la forma de lo que viene (líneas, filas), no un giro al centro; el giro queda para una acción en curso (`UiStep`).
- **Error:** `UiNotice` de error con lo que pasó en palabras y «Reintentar». Nunca un código, un identificador de corrida ni un mensaje del servidor.
- **Densidad:** igual en los dos anchos; ocupan el lugar del contenido sin mover la página.
- **Parte de:** `UiNotice`, `UiStep`.

### 4.11 Panel lateral o ventana (`UiPanel`)

- **Anatomía:** título · cerrar · contenido con desplazamiento propio · pie con las acciones.
- **Estados:** cerrado; abierto; con cambios sin guardar (pregunta antes de cerrar).
- **Densidad:** ancho, panel a la derecha de 420 px para ver detalle sin perder la lista, o ventana centrada de 560 px para una decisión. Celular, **hoja inferior** que sube desde abajo y ocupa hasta el 90 % del alto, con el pie fijo.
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

Es el patrón de toda pantalla que lista objetos y deja actuar sobre ellos: temas y tópicos, menciones, estudios, encargos, fuentes.

```
Pantalla ancha                                         Celular
┌──────────────────────────────────────────────┐      ┌──────────────────┐
│ Encabezado de página              [Acción]   │      │ Encabezado       │
│ Barra de filtros                  124 result.│      │ [Filtros · 2]    │
├───────────────────────────┬──────────────────┤      ├──────────────────┤
│ Hoja con la tabla o lista │ Panel de detalle │      │ Lista de fichas  │
│  fila                     │  título · cerrar │      │  ficha           │
│  fila seleccionada  ────► │  qué es          │      │  ficha  ──► abre │
│  fila                     │  sus datos       │      │  ficha     hoja  │
│                           │  sus citas       │      ├──────────────────┤
│ Paginación                │  pie: acciones   │      │ Hoja inferior    │
└───────────────────────────┴──────────────────┘      │  detalle y pie   │
                                                      └──────────────────┘
```

- **Tocar una fila abre su detalle en el panel**, a la derecha (420 px). La lista no se mueve ni se empuja: la fila queda marcada como seleccionada. En celular el detalle es una hoja inferior.
- **El detalle nunca se derrama bajo la fila.** Una fila que se expande en la tabla rompe las columnas, mezcla lectura con edición y no existe en celular.
- La pantalla tiene **un solo lugar donde se actúa sobre un objeto**: su panel. La fila sólo lo abre y, como mucho, ofrece una acción (5.2).
- Sin objeto elegido el panel no se dibuja: la hoja de la lista ocupa su ancho máximo (5.4).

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

- La hoja de trabajo tiene **ancho máximo de 1120 px**, centrada. Con el panel abierto, la lista cede ancho; no se desplaza en horizontal.
- Un campo nunca mide más de **480 px**; un texto de lectura, no más de 62 caracteres por línea. Un campo de 700 px para un motivo de cinco palabras es un defecto.
- **Columnas proporcionadas al dato:** el nombre toma lo que sobra; una cifra mide lo que su número más ancho y va pegada a la columna anterior, no al borde opuesto de la pantalla; un estado mide lo que su etiqueta.
- **En una tabla, un nombre es texto.** Ni píldora ni fondo: eso lo lee cualquiera como botón o como valor elegido. El peso medio basta para distinguirlo.
- **Un estado y su origen son dos etiquetas**, cada una con su pieza: «Fuera del tema» (`UiTag`) y «Persona» (la etiqueta de origen). Nunca una frase dentro de una etiqueta.

### 5.5 Encabezado de grupo

Cuando una tabla se agrupa (tópicos por tema, menciones por fuente):

```
Experiencia            2 tópicos · 24 menciones                    [⋯]
────────────────────────────────────────────────────────────────────────
```

- Nombre del grupo en peso medio · sus cuentas en gris · a la derecha, un menú «Más» con las acciones sobre el grupo entero.
- **Una acción sobre todo el grupo no es un botón junto al nombre**: es poco frecuente y de mucho efecto, y va en el menú, con su confirmación (5.3).
- El grupo se pliega tocando su encabezado. En celular el encabezado queda fijo al desplazar sus filas.

### 5.6 Ejemplo trabajado: el Mapa de temas

```
Mapa de temas                                                    
1 tema · 2 tópicos · revisado tras la última clasificación

[Relación: De la categoría ×]  [+ Fuera del tema]                2 tópicos
┌─────────────────────────────────────────────┬────────────────────────────┐
│ Experiencia   2 tópicos · 24 menciones  [⋯] │ Opciones de compra      ✕  │
│ ─────────────────────────────────────────── │ Qué facilita comparar dos  │
│ Tópico              Relación      Menciones │ opciones antes de elegir.  │
│ Opciones de compra  De la categ.         12 │                            │
│ Facilidad de uso    De la categ.         12 │ Relación   De la categoría │
│   [Fuera del tema] [Persona]                │ Menciones  12              │
│                                             │                            │
│                                             │ Menciones                  │
│                                             │ ┌────────────────────────┐ │
│                                             │ │ «Texto de la mención»  │ │
│                                             │ │ ◎ Web · 10 dic · Ver   │ │
│                                             │ └────────────────────────┘ │
│                                             │ ────────────────────────── │
│                                             │ [Fusionar con otro…]       │
│                                             │ [Dejar fuera del tema]     │
└─────────────────────────────────────────────┴────────────────────────────┘
```

Qué cambia respecto de la primera migración, punto por punto:

1. **Patrón:** índice con panel (5.1). El detalle del tópico deja de derramarse bajo la fila.
2. **Motivo:** el campo global «Motivo al dejar fuera» desaparece. Al tocar «Dejar fuera del tema», bajo el botón se abre «Motivo (opcional)» con «Confirmar» y «Cancelar» (5.3).
3. **Acciones:** de siete botones iguales a dos en el pie del panel. «Dejar fuera del tema» va separado y como acción que quita. En un tópico que ya está fuera, la única acción es «Regresar al tema». «Dejar todo el tema fuera» pasa al menú del grupo. Ninguna se repite (5.2).
4. **Fusionar y mover:** «Fusionar con otro…» abre ahí mismo la lista de tópicos (`UiSelectOne`) y su «Confirmar». Mover o quitar una mención es una acción de esa mención, en su cita, no un botón suelto del tópico.
5. **Nombre del tópico:** texto, sin píldora (5.4).
6. **Etiquetas:** «Fuera del tema» y «Persona», dos piezas (5.4).
7. **Mención:** la pieza de cita, con el logo de su plataforma, la fecha y «Ver».
8. **Filtro:** «Mostrar tópicos fuera de la categoría» deja de ser un interruptor suelto y es un filtro de la barra.
9. **Explicación:** el párrafo sobre lo que hace «dejar fuera» se reduce a una línea junto a esa acción.
10. **Ancho y grupo:** hoja con ancho máximo, cifras junto a su columna, y encabezado de grupo con sus cuentas (5.4 y 5.5).

En celular: la lista de tópicos como fichas (nombre, relación, menciones y etiquetas); tocar una abre la hoja inferior con el mismo contenido del panel y su pie fijo.

### 5.7 Antes de dar por buena una pantalla

- ¿Se entiende qué es lo importante en tres segundos? Una sola cosa principal por vista.
- ¿Cada acción existe una vez, con su jerarquía, y lo que quita se distingue?
- ¿Algo se pide antes de saber para qué? Entonces está en el lugar equivocado.
- ¿Algún campo, columna o texto mide más de lo que su contenido necesita?
- ¿Hay texto que explica la pantalla en vez de que la pantalla se explique?
- ¿Funciona a 390 px con el pulgar, sin desplazamiento horizontal?

## Cómo se entrega una pantalla migrada

1. Las piezas nuevas que necesita, cada una en su propio cambio pequeño: pieza, estilos en `ui.css`, dibujo en `/studio/ui` con todos sus estados, palabras en inglés y español, y prueba montada.
2. La pantalla, sólo con piezas. Se borran sus reglas de las hojas anteriores y se baja la lista congelada (`UI_SYSTEM_FREEZE=1`, sólo para bajar números).
3. Revisión a 390 px y a 1280 px, con el teclado abierto donde haya campos, y contra las preguntas de 5.7. Una pantalla que usa las piezas pero no sigue un patrón de la sección 5 no está migrada. Lo que el cliente ve sigue la regla de datos: sólo la conversación recolectada y los resultados visibles.

## Lo que falta decidir

- **Paleta para gráficas de más de tres series.** Preguntar a Pitch Kit antes de construir `UiChartFrame`.
- **Barra superior y lateral en celular.** El fundador propuso quitar el logotipo y dejar el botón flotando en claro; es una migración propia del cascarón.
- **Las cuatro elecciones abiertas en `/studio/ui`** (redondeo, botón principal, fondo y letra): mientras el fundador no elija, vale la recomendada.
- **Iconoir:** falta agregar la dependencia y cambiar `UiIcon`. Los nombres de ícono acordados con Pitch Kit entran al documento 81 con ese cambio; hasta entonces una pieza pide su ícono por significado a `UiIcon` y no importa un juego por su cuenta.

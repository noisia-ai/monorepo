# 81 · Sistema de interfaz de Noisia

**Estado: propuesta para revisión.** Nada de esto está construido. La revisa el auditor y la ve el fundador. Los valores son provisionales: lo que le toca elegir al fundador se le mostrará lado a lado en la página viva del sistema, con la recomendación marcada.

> La decisión de que este sistema es el único estilo de Studio, la comparación con lo anterior y la especificación de las piezas para las pantallas de datos están en [Studio: un solo estilo](84_STUDIO_ONE_STYLE.md).

## Por qué existe

Regla del fundador del 12 de diciembre de 2026, la que llamó la más importante del trabajo de producto:

- Un campo, un botón, una tarjeta o una etiqueta **existen una sola vez**. Si se pide cambiar un campo, cambia en todas las pantallas.
- **Ningún estilo se escribe para resolver una pantalla.** Ése ha sido uno de los errores principales.
- Todo se plantea, se documenta y se codifica para reutilizarse, como software de empresa, y **como si mañana hubiera una app móvil**.
- El estilo es **un punto medio entre el admin de Shopify y el sitio de Noisia**, con los estudios como tercera referencia. No se quiere un Shopify difícil de gestionar, ni limitar las opciones de quien usa el producto.
- **Nada genérico ni con aspecto de hecho por máquina.**
- La experiencia de uso es parte de la marca de Noisia.

Hoy pasa lo contrario. Hay al menos seis familias de clases para lo mismo (`new-study-*`, `filter-input`, `workspace-field`, `admin-drawer-form`, `signal-v2-filter`, `token-input-shell`), 187 de 663 controles medidos en UAT se ven como los pinta el navegador, y la pantalla más nueva (el alta conversacional) nació con un bloque de estilos propio.

## Tres referencias y qué se toma de cada una

### El admin de Shopify: cómo se trabaja

Medido en Chrome el 12 de diciembre de 2026, en el formulario de alta de producto. Son medidas observadas, no valores oficiales.

| Lo que resuelve | Cómo lo hace | Lo que tomamos |
|---|---|---|
| Mucho que llenar sin abrumar | Lo esencial está a la vista; lo opcional son pastillas punteadas «+ SKU», «+ Costo por artículo» que, al tocarlas, abren su campo | **Opciones a la mano sin llenar la pantalla.** Es la respuesta directa a «no limitar opciones, pero que no sea difícil» |
| Formulario largo | Una sola hoja blanca con secciones separadas por una línea fina, no una tarjeta por grupo | Secciones dentro de una hoja; menos cajas |
| Propiedades del objeto | Columna derecha de filas «nombre → valor» que se cambian ahí mismo, y botones «Agregar…» | La ficha de la marca es este mismo patrón |
| Jerarquía de texto | Título de sección 13 px peso 500; texto 13 px; etiqueta de campo 13 px gris | Jerarquía por peso y color, no por tamaño |
| Encendidos y apagados | Interruptores dentro de una pastilla con su nombre | Interruptor con etiqueta como una sola pieza |
| Asistente | Una barra flotante abajo, redondeada, con adjuntar y voz, presente en toda la herramienta | La caja de escritura del agente, igual en todas las pantallas |
| Densidad | Controles de 28 a 32 px, navegación de 240 px, barra de 56 px, separación de 16 px (documento 33) | La densidad de una herramienta en pantalla ancha |

### El sitio de Noisia: cómo se siente

Leído de `apps/website-next/src/styles/tokens.css` en `main`, que es espejo de los valores del Pitch Kit: sitio y estudios ya comparten lenguaje.

| Rasgo | En el sitio | Lo que tomamos |
|---|---|---|
| Fondo | Blanco limpio, grises muy suaves (`#fafafa`, `#f4f4f4`) y líneas `#eeeeee`. Sin manchas de color ni grano | Los mismos grises y líneas |
| Tinta | Casi negra (`#0a0a0a`) en títulos y en el botón principal | Tinta del botón principal y de los títulos |
| Color con sentido | Teal `#008a8a` (`#007a7a` en texto) para datos y acción secundaria; coral `#e2543c` para lo que frena; verde `#008f66` para lo positivo. El cian y el rojo brillantes son sólo del logotipo | Los mismos, con el mismo sentido |
| Letra | Google Sans en 400, 500 y 700, sin compresión entre letras. Escala 13, 15, 17 y 20 px | La misma familia y esos cuatro tamaños |
| Radios | 12, 16 y 24 px; botones en píldora | Ése es el carácter de Noisia: más redondo que Shopify |
| Campos | Blancos, borde de 1 px `#dadada`, radio 12; al enfocar, borde teal y halo teal suave de 3 px | El mismo campo y el mismo foco |
| Sombras | Casi invisibles en reposo; sólo crecen en lo que flota | Igual |
| Movimiento | Una curva y tres duraciones (160, 280 y 560 ms). Se mueve para explicar, nunca para decorar | La curva y las dos duraciones cortas |
| Celular | Controles flotando abajo, hojas que suben desde abajo y se cierran arrastrando | En celular, lo que se toca va abajo |
| Íconos | Iconoir siempre; cada plataforma con su logo de Simple Icons | Ver «Lo que falta decidir», punto 5 |

### Los estudios: cómo se muestra un hallazgo

Leído de `packages/pitch-kit/engine/` en `main` y de sus guías (LAYOUTS, ICONS, CHARTS, COPY_RULES, CANON).

- **Una cifra lleva su base en palabras** («de la conversación sobre X en México»). Nunca un conteo de menciones analizadas, una muestra ni un embudo. La única cifra absoluta es el total de la conversación.
- **Una cita es real y trae su origen a la vista:** logo de la plataforma, fecha y un enlace «Ver post». El idioma original se conserva, con la traducción abajo en gris. El tono va en la línea del origen, nunca en un borde de color.
- **Toda plataforma o fuente lleva su ícono**, nunca el nombre solo. Un ícono va al lado del texto, a la altura de sus mayúsculas, nunca encima de un título o de una cifra.
- **El color significa:** teal para un hallazgo o una métrica neutra, coral para una barrera o lo negativo, verde para lo positivo. Color plano en todo lo que codifica un valor.
- **El origen del dato** va en una nota gris pequeña bajo el bloque.
- **Títulos:** descriptivos en una pantalla de datos; en paneles y tablas de herramienta, sin lema.
- Los estudios están hechos a 1920 px: se heredan las proporciones (radio, borde, anatomía de la cita y de la ficha), no los tamaños.

## El punto medio

| | Shopify | Sitio | Producto Noisia |
|---|---|---|---|
| Fondo de trabajo | Gris `#f1f1f1` con hojas blancas | Blanco | Gris muy suave `#f4f4f4` con hojas blancas: separa sin ensuciar |
| Texto base | 13 px | 17 px | 13 px en pantalla ancha, como Shopify; 15 px en celular |
| Alto de un control | 28 a 32 px | 48 a 52 px | 32 px en pantalla ancha, como Shopify; 44 px en celular |
| Radio de un control | 8 px | 12 px | 12 px |
| Radio de una hoja | 12 px | 16 a 24 px | 16 px; 24 px en lo que flota |
| Botón principal | Negro, radio 8 | Tinta, píldora | Tinta, píldora |
| Foco | Azul | Teal con halo suave | Teal con halo suave |
| Opcional | Pastillas «+» | — | Pastillas «+» |
| Navegación en celular | — | Controles abajo | Controles abajo |

## Principios

1. **Una pieza, una vez.** Lo que una pantalla aporta es su acomodo, nunca la apariencia de sus piezas.
2. **Primero el celular.** La base es una columna y un dedo; la pantalla ancha agrega. Lo que se toca, abajo.
3. **Lo esencial a la vista, lo demás a un toque.** Las opciones se ofrecen con pastillas «+»; no se esconden en otro lugar ni se apilan todas.
4. **Jerarquía por peso y color.** Cuatro tamaños de letra. Nada grita.
5. **El estado se dice.** Seleccionado, con foco, trabajando, con error y deshabilitado se distinguen sin adivinar.
6. **Nada depende del cursor.** Lo que se descubre al pasar el ratón también se abre con un toque.
7. **Palabras de quien usa el producto.** Sin términos internos, sin claves, sin siglas.
8. **Cada dato dice de dónde viene**, con la misma pieza en todo el producto.
9. **Lo que ya se dijo no se repite.** Una pieza se dibuja dentro de un contexto, y lo que el contexto ya dice no lo vuelve a decir ella. Una tarjeta dentro de una conversación no lleva título ni subtítulo: el mensaje del agente acaba de decir para qué es. Regla del fundador del 12 de diciembre de 2026: «este componente ya tiene suficiente contexto como para todavía poner más cosas».
10. **Un formulario pide lo que sólo la persona sabe.** Lo que se deriva no se pregunta (un slug sale del nombre); lo que casi nadie cambia se ofrece en una pastilla «+» con su valor por omisión (el nombre visible, la zona horaria); lo que depende de otra respuesta aparece cuando esa respuesta existe (la subindustria). Regla del fundador del 12 de diciembre de 2026: «estás pasando un formulario pensado para una experiencia anterior».
11. **El color significa.** Teal, coral y verde quieren decir lo mismo en el producto, en el sitio y en un estudio.

### Lo que no entra, nunca

Reunido de lo que el fundador ya rechazó en el producto, en el sitio y en los estudios.

- Una franja de color a la izquierda de una tarjeta, una cita o una selección.
- Tarjetas negras. Degradados brillantes, brillos, vidrio esmerilado, manchas de color, partículas y grano de fondo.
- «noisia» escrito como texto en lugar del logotipo. Íconos dibujados a mano. Una plataforma nombrada sin su ícono. Emojis como íconos, destellos o varitas para decir «inteligencia artificial».
- Un letrero pequeño en mayúsculas encima de cada título. Ponerle título a todo.
- Raya larga entre frases, títulos del tipo «X: y» o «no es X, es Y», y texto que le explica a la persona qué es la pantalla.
- Tarjetas enormes decorativas, cifras gigantes sin motivo, títulos enormes en pantallas de contenido.
- Texto de relleno, ejemplos inventados presentados como datos, frases de vendedor.
- Sombras duras, bordes gruesos, color de acento en más de un elemento por vista.
- Candados y páginas de «pide permiso». Avisos y confirmaciones que no hacen nada.
- Las palabras «corpus» y «social listening» como discurso, y los nombres de herramientas.
- Un estilo nuevo para resolver una diferencia local.

## Capas del sistema

### 1 · Valores

Una sola fuente, en `packages/ui-tokens/tokens.json`, de la que salen las variables CSS de Studio y, el día que exista, los estilos de una app móvil. Parte de los valores que el sitio y el Pitch Kit ya comparten. Ningún componente escribe un color, un tamaño o un radio que no venga de ahí.

| Familia | Valores provisionales |
|---|---|
| Superficies | lienzo `#ffffff`, trabajo `#f4f4f4`, suave `#fafafa`, relleno `#ebebeb` (lo que se rellena sobre el fondo de trabajo: interruptor, pestañas, mensaje del agente), línea `#eeeeee`, línea fuerte `#dadada` |
| Texto | tinta `#0a0a0a`, texto `#2b2b2b`, secundario `#6d6d6d`, tenue `#999999` |
| Sentido | teal `#008a8a` (texto `#007a7a`, suave `#e6f7f7`), coral `#e2543c` (suave `#fdece8`), verde `#008f66`, peligro `#b42318` |
| Letra | Google Sans 400, 500 y 700. En celular 13, 15, 17 y 20 px; en pantalla ancha 12, 13, 15 y 18 px, la densidad de Shopify. En celular los campos usan 16 px para que el teléfono no acerque la vista |
| Espacio | 4, 8, 12, 16, 24 y 32 px |
| Radio | control 12, hoja 16, flotante 24, píldora |
| Elevación | reposo (1 px al 3 %), flotante, ventana |
| Movimiento | 160 y 280 ms con la curva del sitio; respeta «reducir movimiento» |
| Toque | 44 px en celular, 32 px en pantalla ancha |

### 2 · Componentes

Viven en `apps/studio/src/components/ui/`, con un solo archivo de estilos y el prefijo `ui-`. Cada uno tiene su nombre, lo que recibe, sus estados y una prueba montada.

| Componente | Lo que recibe | Variantes y estados | Sustituye |
|---|---|---|---|
| **Botón** | texto, variante, tamaño, ícono, trabajando, deshabilitado, destino | principal, secundario, discreto, peligro | `admin-button` y los botones grises sin estilo |
| **Botón de ícono** | ícono, nombre accesible | discreto, con fondo | lápices y cierres sueltos |
| **Campo** | etiqueta, ayuda, error, obligatorio, y el control que envuelve | normal, con error, deshabilitado | `new-study-field`, `workspace-field` |
| **Texto** | valor, al cambiar, prefijo, sufijo, máximo | con foco, con error | `filter-input`, `new-study-input` |
| **Texto largo** | valor, al cambiar, máximo | crece al escribir | `new-study-textarea` |
| **Lista** | opciones, valor, al cambiar, con búsqueda, admite valor propio | abierta, cerrada | listas nativas, `WorkspaceSelect`, `CatalogCombobox` |
| **Lista de fichas** | valores, al cambiar, catálogo opcional, máximo | de catálogo, libres | `token-input-shell` |
| **Casilla**, **opción**, **interruptor** | marcado, al cambiar, etiqueta | — | controles nativos |
| **Pastilla «+»** | nombre del campo, abierta, al abrir | cerrada, abierta | nueva, tomada de Shopify |
| **Etiqueta** | texto, tono, evidencia que se abre | neutra, hallazgo, barrera, positiva, aviso | `admin-status`, etiquetas sueltas |
| **Hoja** y **sección** | título, descripción, acciones, contenido | con línea entre secciones | `admin-section`, `signal-v2-card` |
| **Filas de propiedad** | nombre, valor, origen, editable, al guardar | lectura, editable, editando | la ficha del alta |
| **Pestañas** | paneles, activo, al cambiar, contador | arriba en pantalla ancha, abajo en celular | — |
| **Mensaje** | autor, texto | agente, persona | — |
| **Paso** | título, estado, avances, costo | trabajando, listo, falló, incierto, en pausa | avisos de «procesando» |
| **Adjunto** | nombre, tamaño, estado, motivo | subiendo, listo, sin texto, rechazado | selector de archivo nativo |
| **Caja de escritura** | valor, al enviar, al adjuntar, deshabilitada | vacía, escribiendo, enviando | — |
| **Aviso** | tono, texto, acción | información, listo, atención, error | `team-msg` |
| **Cifra** | valor, unidad, base en palabras | — | cifras sueltas |
| **Cita** | texto, plataforma, fecha, enlace, traducción, tono | — | menciones dibujadas por pantalla |
| **Plataforma** | nombre | ícono solo, ícono con nombre | íconos sueltos |
| **Tabla** | columnas, filas, orden, fila seleccionada | densa | tablas sin estilo |
| **Ventana** y **hoja inferior** | título, contenido, al cerrar | ventana en pantalla ancha, hoja que sube desde abajo en celular | cajones por metodología |
| **Vacío** | texto, acción | — | — |

### 3 · Pantallas

Una pantalla se arma con componentes y con clases de **acomodo** (columnas, separación, orden). No define letra, color, borde, radio ni fondo.

## Cómo se documenta

Una página interna, sólo para el equipo (`/ui`), que dibuja cada componente en cada variante y estado, en celular y en pantalla ancha, con su nombre, lo que recibe y cuándo usarlo. Es la documentación viva y la manera de revisar un cambio de estilo de un vistazo: si se redondea más un campo, ahí se ve en todos sus usos.

La misma página muestra, lado a lado, las opciones de lo que el fundador tiene que elegir, con la recomendación marcada.

## Cómo se cuida que no se rompa

Tres guardias que corren con las pruebas de Studio, así que la integración continua las hace cumplir:

1. **Nada de apariencia fuera del sistema.** Una prueba lee las hojas de estilo y falla si un bloque que no es del sistema define letra, color, borde, radio o fondo de un control.
2. **Nada de controles crudos.** Una pantalla no escribe `<input>`, `<select>`, `<textarea>` ni `<button>` directamente; usa el componente. Falla desde el primer día. La lista de excepciones es lo que existe hoy, congelada: lo nuevo no entra crudo y la lista sólo puede encogerse.
3. **Todo componente está en la página de documentación**, con su prueba montada.

## Para una app móvil

- Los valores salen de un archivo de datos, no de CSS: una app los lee igual.
- Cada componente se describe por lo que recibe, no por cómo se pinta en la web.
- La lógica ya está fuera de la interfaz. En el alta conversacional, el catálogo de campos, las reglas de valores, el guion y la lectura de la conversación no tienen nada de pantalla, y las rutas son las mismas para una app.

## Orden de trabajo

1. **Valores y primeras piezas.** El archivo de valores, la hoja de estilos del sistema y lo que el alta necesita: botón, botón de ícono, campo, texto, texto largo, lista, lista de fichas, interruptor, pastilla «+», etiqueta, hoja y sección, filas de propiedad, pestañas, mensaje, paso y aviso. La página de documentación con las opciones del fundador, y las tres guardias.
2. **El alta conversacional sobre el sistema.** Se rehace la pantalla y se borra su bloque de estilos. Las opciones de la segunda tarjeta pasan a ser pastillas «+», y en celular las pestañas bajan al pie.
3. **Lo que ve el cliente.** Filtros de país y relevancia, la lista de contenido y el buscador de menciones.
4. **Las pantallas con más controles sin estilo**, de mayor a menor: configurar tópicos (121), brief (38), tópicos (15), y el resto.
5. **Cifra, cita y plataforma** en Monitoreo, Tópicos y Menciones, con las reglas de los estudios.
6. **Retiro de las familias viejas** de clases, una por una, cuando ya nadie las use.

Cada paso es un PR chico que se revisa viendo pantallas, y ninguno cambia lo que una pantalla hace.

## Lo que falta decidir

El fundador las elige viendo las opciones en la página viva. Mientras tanto se usa la recomendación.

1. **Radios.** Recomendado: los del sitio (12, 16 y 24 px). Alternativa: los de Shopify (8 y 12 px).
2. **Botón principal.** Recomendado: tinta en píldora, como el sitio. Alternativa: tinta con radio de 12 px.
3. **Fondo de trabajo.** Recomendado: gris muy suave con hojas blancas. Alternativa: todo blanco, como el sitio.
4. **Barra superior.** Oscura, como hoy, o clara, como el sitio. Sin recomendación todavía: conviene verlas.
5. **Íconos.** El producto usa Phosphor; el sitio y los estudios usan Iconoir. Recomendado: pasar el producto a Iconoir, a través de un único componente de ícono, para que el cambio ocurra en un solo lugar.
6. **Letra.** El producto usa Product Sans; el sitio, Google Sans. Recomendado: la del sitio. **Licencia verificada el 12 de diciembre de 2026:** Google Sans se publica bajo la SIL Open Font License 1.1 («Copyright 2025 The Google Sans Project Authors», `github.com/googlefonts/googlesans`), que permite usarla y distribuirla con el producto; sus archivos van en `apps/studio/public/fonts/` junto con el texto de la licencia (`GoogleSans-OFL.txt`). Product Sans no tiene licencia abierta, así que cambiar a la del sitio también cierra esa duda.

Decidido por el fundador el 12 de diciembre de 2026: **la densidad es la de Shopify**. «Me gusta la densidad de Shopify, se siente más profesional y además ellos resuelven magistralmente muchas cosas»; Signal ya está basado en ella. En pantalla ancha el texto base es de 13 px y los controles de 32 px; el celular conserva los tamaños que un dedo necesita. Del sitio se toman el carácter (color, letra, radios, movimiento), no su aire.

Decidido por el auditor el 12 de diciembre de 2026: los valores viven en `packages/ui-tokens`; los componentes, en `components/ui/` con prefijo `ui-`; la segunda guardia falla desde el primer día; las tres guardias corren en la integración continua.

## Lo construido

- **Primera entrega:** los valores (`packages/ui-tokens/tokens.json` y su generador), la hoja de estilos del sistema, y las piezas botón, botón de ícono, ícono, campo, texto, texto largo, interruptor, pastilla «+», etiqueta, hoja, sección, propiedades, pestañas, mensaje, paso y aviso; la página viva en `/ui` con cuatro elecciones lado a lado (radios, botón principal, fondo y letra); y las tres guardias. Al congelarse había 6,780 reglas en seis hojas de estilo fuera del sistema y 1,052 controles crudos en 125 archivos: esos números sólo pueden bajar.
- **Elegir de una lista y ficha (12-dic-2026, tras la prueba del fundador en su teléfono):** `UiSelectOne`, `UiSelectMany` y `UiChip`. Lo elegido es una ficha neutra que se quita entera; lo que se escribe sólo busca. Abrir una lista cierra la que estaba abierta. En celular la lista va bajo su campo, dentro de la página, y empuja lo demás en vez de tapar la pantalla; en pantalla ancha flota. Sustituyen en el alta a los cuatro controles del formulario anterior (catálogo, lista de fichas, texto en fichas y zona horaria), que siguen vivos en las pantallas viejas hasta que se migren.
- **Dos voces en una conversación:** el agente habla sobre la página, bajo su nombre; lo que dijo la persona es una burbuja oscura de su lado. Una tarjeta enviada se vuelve eso: lo que la persona contestó, con la pieza `UiAnswers`: cada respuesta bajo su pregunta y una lista como sus elementos. Nunca se arma una frase pegando valores (corrección del fundador: «la respuesta tiene que ser estructurada, también tiene que ser diseño»).
- **Un campo en celular:** letra de 16 px para que el teléfono no acerque la pantalla al tocarlo, y el foco lo muestra el marco del campo; el anillo propio del navegador no se dibuja dentro, diga lo que diga el cascarón de la pantalla sobre los `input`.
- El ícono dibuja por ahora el juego que el producto ya trae; pasar a Iconoir es un cambio de ese único componente y necesita agregar la dependencia.

- `UiEmpty` muestra una frase y una acción opcional. `UiSkeleton` conserva el espacio con líneas y anuncia la carga. Ejemplos en `/ui`, según el apartado 4.10 del 84.

- `UiList` marca el objeto seleccionado. El título, la línea secundaria y el dato opcional abren el mismo panel. Las filas deshabilitadas conservan su sitio.

- `UiQuote` enmarca juntos el texto y el origen con el borde y el radio de superficie del sistema. Recibe plataforma, fecha y enlace si están disponibles. Reutiliza el ícono de plataforma existente y sólo enlaza a HTTP o HTTPS. La variante con `actions` conserva «Ver post» junto a la fecha y ubica las acciones de la mención dentro de la cita.

- `UiTable` presenta hasta siete columnas, con orden y apertura opcionales. El nombre queda como texto, enfocable por teclado. Toda la fila abre el panel. Las etiquetas de `tags` quedan junto al nombre, fuera del botón. En grupos, `label` permite nombrar la tabla sin repetir el encabezado. Los selectores dentro del panel reservan espacio para su lista en la zona desplazable. En el teléfono cada registro conserva su título y sus pares de etiqueta y valor. La galería muestra también carga, vacío y error. Ver 84, sección 4.5.

### Índice y detalle

`UiIndex` alinea título y lista al inicio. `useUiIndexSelection` sincroniza la elección con la URL. `UiPanel` con `onBack` mantiene el detalle a la derecha en escritorio y lo abre en pila en teléfono. `onClose` queda para diálogos temporales. Ver el [patrón 84](84_STUDIO_ONE_STYLE.md#51-el-índice-con-panel-de-detalle).

### Filtros y grupos

`UiFilterBar` aplica filtros binarios al tocarlos. En teléfono reúne las opciones en una hoja, con la cuenta activa y fichas desplazables. Durante la actualización sustituye la cuenta por un giro. `UiGroup` separa el chevrón que pliega del nombre que selecciona el grupo. Su encabezado opaco queda visible al desplazar en teléfono.

## Fuentes

- Regla del fundador, 12 de diciembre de 2026.
- Admin de Shopify, medido el 12 de diciembre de 2026 (alta de producto), y documento 33.
- Sitio: `apps/website-next/src/styles/tokens.css`, `base.css` y sus componentes base, en `main`; respuestas de su sesión sobre lo que ya se rechazó.
- Estudios: `packages/pitch-kit/engine/noisia-tokens.css` y `deck-components.css`, y las guías LAYOUTS, ICONS, CHARTS, COPY_RULES y CANON, en `main`.
- Documento 43 (sistema de Signal V2 y patrones que ya fallaron).
- Inventario de controles sin estilo, 12 de diciembre de 2026: 187 de 663, con su causa.

### UiTopbar

La barra de la aplicación recibe la navegación autorizada del servidor. Conserva marca e iniciales en el teléfono. Buscar abre el directorio de secciones permitidas con el botón o con ⌘/Ctrl + K. En el menú Más del cliente aparecen las secciones fuera de la barra inferior, el cambio de marca si hay varias, el idioma y la salida. La galería incluye la barra y el menú.

En teléfonos, Escucha reúne Panorama, Tópicos y Menciones en una hoja para el equipo. El cliente tiene Panorama y Tópicos directos, y Menciones en Más. La navegación usa los destinos y permisos entregados por el servidor.

### Lectura de listas

UiReadingList en la galería envuelve una tabla o tarjetas y recibe una vista previa. El ancho de lectura se limita con layout.reading. A partir de breakpoint.reading se muestra el detalle al costado. Por debajo, el control de apertura usa la hoja del sistema. La selección de filas puede coexistir con el fragmento abierto.

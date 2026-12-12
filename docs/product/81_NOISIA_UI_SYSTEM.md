# 81 · Sistema de interfaz de Noisia

**Estado: propuesta para revisión.** Nada de esto está construido. Lo revisan el auditor y el fundador antes de escribir código. Los valores marcados «por confirmar» esperan los estilos del sitio y de los estudios.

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
| Campos | Blancos, borde de un pelo y sombra muy corta, radio de 8 a 12 px, texto de 13 px; al enfocar, un contorno azul fino con halo suave | Campo sobrio, foco evidente |
| Jerarquía de texto | Título de sección 13 px peso 500; texto 13 px; etiqueta de campo 13 px gris | Jerarquía por peso y color, no por tamaño |
| Encendidos y apagados | Interruptores dentro de una pastilla con su nombre | Interruptor con etiqueta como una sola pieza |
| Asistente | Una barra flotante abajo, redondeada, con adjuntar y voz, presente en toda la herramienta | La caja de escritura del agente, igual en todas las pantallas |

Ya estaba medido en el documento 33: barra de 56 px, navegación de 240 px, fondo de trabajo `#f1f1f1`, tarjetas blancas de radio 12 px y texto base de 13 px.

### El sitio de Noisia: cómo se siente

Por confirmar con la sesión del sitio (se le pidieron las rutas de sus estilos el 12 de diciembre). Lo que se espera tomar: la tipografía y su carácter, el uso del color de acento, los radios, el tipo de fondo y la forma de moverse. Lo que no se toma: composiciones de página editorial, tamaños de titular y efectos que en una herramienta estorban.

### Los estudios: cómo se muestra un hallazgo

Por confirmar con la sesión de Pitch Kit. Lo que se espera tomar: cómo se muestra una cifra, una cita, el origen de un dato y una plataforma con su ícono. Reglas ya conocidas del fundador: logo real de Noisia y no texto, ícono junto a cada plataforma, menciones como burbuja, fondos blancos, nada de tarjetas negras.

## Principios

1. **Una pieza, una vez.** Lo que una pantalla aporta es su acomodo, nunca la apariencia de sus piezas.
2. **Primero el celular.** La base es una columna y un dedo; la pantalla ancha agrega.
3. **Lo esencial a la vista, lo demás a un toque.** Las opciones se ofrecen con pastillas «+», no se esconden en otro lugar ni se apilan todas.
4. **Jerarquía por peso y color.** Pocos tamaños de letra. Nada grita.
5. **El estado se dice.** Seleccionado, con foco, trabajando, con error y deshabilitado se distinguen sin adivinar.
6. **Nada depende del cursor.** Lo que se descubre al pasar el ratón también se abre con un toque.
7. **Palabras de quien usa el producto.** Sin términos internos, sin claves, sin siglas.
8. **Cada dato dice de dónde viene**, con la misma etiqueta en todo el producto.

### Lo que no entra, nunca

- Degradados, brillos, vidrio esmerilado y «tarjetas de IA».
- Una línea vertical a la izquierda para marcar una cita o una selección.
- Emojis como íconos, destellos o varitas para decir «inteligencia artificial».
- Tarjetas enormes decorativas, tarjetas negras, cifras gigantes sin motivo.
- Texto de relleno, ejemplos inventados presentados como datos, frases de vendedor.
- Sombras largas, bordes gruesos, colores de acento en más de un elemento por vista.
- Avisos y confirmaciones que no hacen nada.
- Un estilo nuevo para resolver una diferencia local.

## Capas del sistema

### 1 · Valores (tokens)

Una sola fuente, en un archivo de datos (`packages/ui-tokens/tokens.json`), de la que salen las variables CSS de Studio y, el día que exista, los estilos de una app móvil. Ningún componente escribe un color, un tamaño o un radio que no venga de ahí.

| Familia | Qué define | Valor inicial |
|---|---|---|
| Color | Tinta, texto secundario, fondo de trabajo, superficie, borde, borde fuerte, foco, éxito, aviso, peligro, acento | Los del armazón actual (`--workspace-*`); acento por confirmar con el sitio |
| Letra | Familia, cinco tamaños (12, 13, 15, 16, 20) y tres pesos | Product Sans; licencia por confirmar antes de producción |
| Espacio | Escala de 4: 4, 8, 12, 16, 20, 24, 32 | — |
| Radio | Tres pasos: control, superficie y pastilla | 8, 12 y completo; **por decidir con el fundador** |
| Elevación | Borde óptico, flotante y diálogo | Sombras cortas, de varias capas |
| Movimiento | Duración corta y media, una sola curva; respeta «reducir movimiento» | 120 y 200 ms |
| Toque | Alto mínimo de lo que se toca | 44 px en celular, 32 px en pantalla ancha |

### 2 · Componentes

Viven en `apps/studio/src/components/ui/`, con un solo archivo de estilos y un prefijo propio (`ui-`). Cada uno tiene su nombre, sus variantes, sus estados y una prueba montada.

| Componente | Para qué | Variantes y estados | Sustituye |
|---|---|---|---|
| **Botón** | Acciones | principal, secundario, discreto, peligro; con ícono; trabajando; deshabilitado | `admin-button` y los botones grises sin estilo |
| **Botón de ícono** | Acción sin texto, con nombre accesible | — | lápices y cierres sueltos |
| **Campo** | Envoltura de todo control: etiqueta, ayuda, error | obligatorio, con error, deshabilitado | `new-study-field`, `workspace-field` |
| **Texto** y **texto largo** | Escribir | con prefijo o sufijo; crece al escribir | `filter-input`, `new-study-input`, `new-study-textarea` |
| **Lista** y **buscador con lista** | Elegir una opción | con búsqueda; con valor propio | listas nativas, `WorkspaceSelect`, `CatalogCombobox` |
| **Lista de fichas** | Varias opciones o textos cortos | de catálogo o libres | `token-input-shell` |
| **Casilla**, **opción** e **interruptor** | Sí o no, una de varias | con etiqueta en una sola pieza | controles nativos de 13 px |
| **Pastilla «+»** | Ofrecer un campo opcional sin mostrarlo | cerrada, abierta | nada: es nueva, tomada de Shopify |
| **Etiqueta** | Estado u origen de un dato | neutra, informativa, éxito, aviso, peligro; con cita que se abre | `admin-status`, etiquetas sueltas |
| **Hoja** y **sección** | Superficie blanca con secciones separadas por una línea | con encabezado y acciones | `admin-section`, `signal-v2-card` y tarjetas por pantalla |
| **Filas de propiedad** | «Nombre → valor», editable en su lugar | sólo lectura, editable, editando | la ficha del alta |
| **Pestañas** | Cambiar de panel | segmentadas; con contador | — |
| **Mensaje** | Lo que dijo el agente o la persona | agente, persona | — |
| **Paso** | Una acción con su estado | trabajando, listo, falló, incierto, en pausa; con avances y costo | avisos de «procesando» |
| **Adjunto** | Un archivo o texto pegado | subiendo, listo, sin texto, rechazado | selector de archivo nativo |
| **Caja de escritura** | Escribirle al agente, con adjuntar | vacía, escribiendo, enviando | — |
| **Aviso** | Algo que la persona debe saber | informativo, éxito, aviso, error | `team-msg` |
| **Vacío** | Cuando no hay nada todavía | con acción | — |
| **Tabla** | Filas comparables | densa, con orden, con fila seleccionada | tablas sin estilo |
| **Ventana** y **cajón** | Contenido encima de la pantalla | — | cajones por metodología |
| **Plataforma** | Ícono y nombre de una red | — | íconos sueltos |

### 3 · Pantallas

Una pantalla se arma con componentes y con clases de **acomodo** (columnas, separación, orden). No define letra, color, borde, radio ni fondo.

## Cómo se documenta

Una página interna, sólo para el equipo (`/studio/ui`), que dibuja cada componente en cada variante y estado, en celular y en pantalla ancha, con su nombre y cuándo usarlo. Es la documentación viva y la manera de revisar un cambio de estilo de un vistazo: si se redondea más un campo, ahí se ve en todos sus usos.

## Cómo se cuida que no se rompa

Tres guardias automáticas, que fallan en la revisión:

1. **Nada de apariencia fuera del sistema.** Una prueba lee las hojas de estilo y falla si un bloque que no es del sistema define letra, color, borde, radio o fondo de un control.
2. **Nada de controles crudos.** Una pantalla no escribe `<input>`, `<select>`, `<textarea>` ni `<button>` directamente; usa el componente. Empieza con una lista de excepciones (lo que existe hoy) que sólo puede encogerse.
3. **Todo componente está en la página de documentación**, con su prueba montada.

## Para una app móvil

- Los valores salen de un archivo de datos, no de CSS: una app los lee igual.
- Cada componente se describe por lo que recibe (nombre, valor, estado, variante), no por cómo se pinta en la web.
- La lógica ya está fuera de la interfaz. En el alta conversacional, el catálogo de campos, las reglas de valores, el guion y la lectura de la conversación no tienen nada de pantalla, y las rutas son las mismas para una app.

## Orden de trabajo

1. **Valores y primeras piezas.** El archivo de valores, la hoja de estilos del sistema y los componentes que el alta necesita: botón, botón de ícono, campo, texto, texto largo, lista, lista de fichas, interruptor, pastilla «+», etiqueta, hoja y sección, filas de propiedad, pestañas, mensaje, paso y aviso. La página de documentación y la primera guardia.
2. **El alta conversacional sobre el sistema.** Se rehace la pantalla y se borra su bloque de estilos. Las opciones de la segunda tarjeta pasan a ser pastillas «+».
3. **Lo que ve el cliente.** Filtros de país y relevancia, la lista de contenido y el buscador de menciones.
4. **Las pantallas con más controles sin estilo**, de mayor a menor: configurar tópicos (121), brief (38), tópicos (15), y el resto.
5. **Retiro de las familias viejas** de clases, una por una, cuando ya nadie las use.

Cada paso es un PR chico que se revisa viendo pantallas, y ninguno cambia lo que una pantalla hace.

## Lo que falta decidir

Para el fundador:

1. **Radios.** Propongo 8 px en controles y 12 px en superficies, como Shopify. Si el sitio usa otros más redondos, se toma ése como carácter de Noisia.
2. **Color de acento** en la herramienta: cuál es y dónde se permite. Propongo uno solo, para la acción principal de cada vista y para el foco.
3. **Barra superior** oscura, como hoy, o clara como el sitio.
4. **Letra.** Seguir con Product Sans implica confirmar su licencia antes de producción.

Para el auditor:

5. Dónde vive el archivo de valores (`packages/ui-tokens`) y si se comparte desde ya con el sitio.
6. El prefijo `ui-` y la carpeta `components/ui/`.
7. Si la segunda guardia empieza como aviso o como falla.

## Fuentes

- Regla del fundador, 12 de diciembre de 2026.
- Admin de Shopify, medido el 12 de diciembre de 2026 (alta de producto).
- Documentos 33 (referencia de Shopify) y 43 (sistema de Signal V2 y patrones que ya fallaron).
- Inventario de controles sin estilo, 12 de diciembre de 2026: 187 de 663, con su causa.
- Estilos del sitio y de los estudios: pendientes de sus sesiones.

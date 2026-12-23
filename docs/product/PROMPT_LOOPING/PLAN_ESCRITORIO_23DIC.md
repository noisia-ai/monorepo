# Studio en escritorio · 23 de diciembre

## Meta y límites

Medir Inicio, Marcas, la ficha, Escucha, Briefs, Fuentes, Estudios, Ajustes, Personas, Operación y el portal a 1440 × 900 y 1920 × 1080. Repetir a 390 × 844 en Chromium y WebKit. Comprobar el espacio que queda dentro del área de trabajo, las filas completas antes de desplazar, los controles, los títulos y las acciones. Reutilizar el sistema de Studio y documentar sus variantes en la galería. Mantener la lectura, el aislamiento y los permisos actuales. Usar sólo pruebas locales sintéticas y CI. El auditor integra los PR contra develop.

## Progreso

- Base de develop 335b5d73d con la pila de controles hasta #895 en 820291e2b. La revisión de la pila está en PLAN_INVENTARIO_CERO_23DIC.md. Comprobar su integración antes de cerrar.
- Inicio, Marcas, portal y ficha. Se tomó la referencia con el recorrido local de Studio y con 40 clientes de prueba. La prueba de la tabla encontró cero enlaces de fila donde esperaba 40. La tabla conserva los destinos y separa las columnas que ya están disponibles. La ficha deja de limitar a 1120 px sus cuatro etapas y usa el título de navegación.
- Para continuar, medir Escucha con las muestras de 350 menciones y 26 tópicos, y recorrer las áreas restantes en el orden de la meta. Verificar qué rutas existen para Tableros antes del cierre.

## Sorpresas y descubrimientos

La primera tabla de clientes dejó sólo cuatro filas completas a 390 px en lugar de doce. El resumen de móvil recuperó las doce sin perder la acción de fila. El portal de administración de cliente desemboca en la lista de sus propias marcas.

## Registro de decisiones

Usar la misma tabla con una cabecera de fila enlazada y un resumen opcional para teléfonos. En listas largas, acotar el desplazamiento de escritorio y mantener las columnas a la vista. Conservar el sector y el cliente como conceptos distintos. Omitir las columnas sin valores y los identificadores internos. Mantener el nombre de la marca y la organización junto a Inicio.

## Resultado y retrospectiva

En la muestra de 40 clientes, a 1440 px entran 17 filas completas en lugar de 16 y a 1920 entran 22 en lugar de 20. El encabezado conserva su posición después de desplazar 380 px. Verificar el cierre con tipos, lint, suite de Studio, los dos motores, guardia en cero y CI por commit. PROGRESO.md, sección «Para el auditor · escritorio 23-dic», reúne estados, mediciones, capturas y comparador.

## Escucha y lectura en paralelo

La prueba de Resumen reprodujo seis indicadores distribuidos en dos filas a 1440. La cuadrícula compartida los ajusta al ancho. Los nombres completos de red y autor acompañan a las etiquetas abreviadas. A partir de 1440, Menciones en tabla, la consulta de Búsquedas y el detalle de Briefs se leen junto a la lista. El primer ensayo dejó una segunda vista previa de 138 px dentro de la lista de Estudios. Se retiró esa duplicación porque el estudio ya tiene panel propio. Las pruebas de densidad verifican el ancho de la tabla y el cambio de tamaño. Las tarjetas conservan tres columnas a 1440 y cuatro a 1920.

## Briefs, Búsquedas, Importaciones y Procesamiento

A 1920, el ancho anterior del chat era 1164 px y el del documento aprobado 1052 px. Se amplía el espacio de los dos paneles. Una aprobación sin historial evita una sección vacía. UiSplit admite apilar ambos paneles en teléfono y anteponer el estado al detalle. UiFormGrid permite que las tarjetas de fuentes aprovechen la fila. La prueba de orden y contenido de móvil se reprodujo en rojo y luego se aprobaron los 76 casos del grupo.

### Estudios

- [x] Lista con enlaces por fila, preparación con opciones visibles y conversación lateral en la lectura.
- La edición quedaba detrás de la conversación en escritorio. UiSplit conserva el orden al apilar y evita una columna vacía cuando no hay chat.
- UiSelectField ofrece segmentos para decisiones breves con nombre, valor y selección accesibles. El recorrido comprueba idioma inicial, cambio y persistencia.
- La prueba falló al faltar los dos radios. Pasaron 66 pruebas y la galería en Chromium y WebKit. Falta la comparación completa de la pila.

### Ajustes y operación

- [x] Cuenta, funciones por organización, consumo, personas y operación. Las secciones compartían un máximo de 960 px incluso en tablas a 1920. El límite se conserva en formularios simples. Las tablas y los paneles aprovechan el área de trabajo.
- UiSplit permite leer límites junto a consumos y personas junto a invitaciones. UiFormGrid agrupa los datos de la marca. Se separó el archivo de marca de las otras acciones.
- En ambos idiomas falló la prueba de opciones visibles. Pasaron 59 pruebas de componentes, guardia y acceso. Ocho comprobaciones de navegador cubren guardado, consumos y recibos. La invitación sigue proponiendo lector. No hay una ruta de Tableros en la base consultada.
- Quedan el contraste visual de la pila, la suite de Studio y CI por rama. El comparador registra las medidas por motor.

### Inspección del recorrido completo

La captura con volumen de Resumen a 1440 mostró una gráfica sola en la segunda fila. El panel de tendencia, sentimiento y redes usa cinco, cuatro y tres columnas respectivamente cuando se muestran juntos en este tamaño. Se conserva el comportamiento de una gráfica única y el de los otros anchos. Las pruebas de equipo y cliente habían registrado dos filas antes de la corrección.

En Tópicos y Estudios la pregunta de seguimiento tenía el mismo peso visual que la acción de la página. La prueba comprueba ahora el botón renderizado en las cuatro pantallas. Se conserva como principal en Resumen y Menciones. Esta corrección sólo afecta la presentación. La guardia del sistema detectó un selector anidado en una primera versión. Se escribe ahora el selector completo de UiDashboardGrid. Pasaron 62 pruebas, incluidas las de la guardia.

La revisión del ancho interior de las tablas detectó 23 px de desplazamiento en dos tarjetas de Búsquedas a 1440. El documento completo no desbordaba. Ahora el período puede ocupar dos líneas y la cuadrícula reserva más ancho para tablas de cuatro columnas. Se agregó al recorrido la comprobación dentro de cada tarjeta. Las pruebas locales de los dos motores pasaron a 390, 1440 y 1920. La prueba de Inicio comprueba por separado el título de menú y el contexto con el nombre de la marca.

## Segunda revisión

### Progreso

El auditor integró la pila hasta #903. La segunda revisión de los controles se sigue en #914. Los seis PR de escritorio se rebasaron sobre 4d2663b79 con el selector de publicación vigente, las seis tarjetas de carga y el umbral de detalle de 1440 px en tokens. Pasaron 86 pruebas sobre esa pila. El siguiente corte cubre el foco, la acción principal y las columnas del directorio. Siguen la actividad de la marca, la colocación de la pregunta en Estudios y la densidad de Escucha.

### Sorpresas y descubrimientos

La rama del cliente ya salía antes de la lista del equipo. Ahora se enumeran los campos visibles de esa rama. El lector de menciones no expone clasificación por fila. El 23 de diciembre CI detectó una discrepancia en el marcador 0403 al combinar #721 con develop. Se informó al auditor.

### Registro de decisiones

UiSplit sigue el mismo orden de lectura en ambos tamaños. La lista de clientes usa el desplazamiento de la página y limita el ancho de la tabla numérica. El brief conserva las condiciones para aprobar y da prioridad al envío cuando falta una respuesta visible.

### Resultado y retrospectiva

Las pruebas reprodujeron los tres defectos de orden, desplazamiento y acción. En ambos motores, al desplazar 380 px los 40 clientes mantienen la cabecera y el enlace de fila completo. Las capturas y los informes de revisión se conservan en la carpeta de evidencia local de escritorio, subdirectorio v2.

### Actividad de marca y Estudios

Inicio conserva el control de acceso del equipo y consulta en paralelo las rutas de lectura actuales de la marca. La lista de cambios compara cantidades absolutas entre periodos, omite temas sin referencia y enlaza al tópico en ese corte. Las fuentes muestran cuántas búsquedas recibieron datos y cuántas siguen pendientes. En Estudios, UiReadingList coloca la pregunta al lado de la lista y conserva el formulario debajo en móvil. La prueba de ancho falló con el cuadro extendido y pasó tras el cambio.

### Exploración en Escucha

A partir de 1440 px los indicadores de Tópicos dejan paso al directorio y al detalle antes de las gráficas generales. La línea por fila usa las cantidades diarias disponibles, sin inicializar un motor de gráficas por registro. En la tabla de Menciones, los campos de autor, sentimiento y tópico se ofrecen si el lector los proporciona. Al abrir el fragmento se conservan las preferencias de columna para el regreso. Se mantuvieron las tarjetas y los objetivos táctiles en teléfono.

La prueba de densidad falló primero al no ver un tópico en la primera pantalla y luego al no encontrar las columnas de autor e interacciones. Se verificaron los dos perfiles en Chromium a 1440 px y la suite dirigida de 187 pruebas. El comparador conserva tanto la vista inicial como el panel seleccionado.

### Comprobación final de la segunda revisión

En Inicio, un mapa sin generación separada devolvía 404 al pedir las menciones sin segmento. Se conserva el segmento completo desde el resumen de cuatro entradas hasta el enlace a cada fragmento. El nuevo caso falló antes de corregirlo y pasaron las 36 pruebas dirigidas. Journey exige los cuatro enlaces. Se comprobó la navegación real con ambas familias de navegador a 390, 1440 y 1920 px.

La copia de prueba anterior a #903 carecía del campo de publicación por estudio. Se renovó el entorno sintético con la migración existente, se descartaron las vistas afectadas y se repitieron las capturas. El comparador de la segunda revisión reúne 204 pares de 34 vistas. Está en la carpeta local de evidencia de escritorio, junto con las medidas y los registros de navegación.

La galería detectó que la vista previa de una mención ocupaba hasta 157 caracteres por línea a 1920. Se quitó la excepción que anulaba la medida de lectura compartida. En Chromium y WebKit pasaron los dos perfiles a 1920. La comprobación conserva el máximo de 90 caracteres.

Durante la verificación de CI, el marcador 0403 del verificador de despliegue y el predicado integrado en develop diferían. La pila de escritorio espera la corrección de la base para repetir PostgreSQL y journey. El estado por commit se registra en PROGRESO.md.

## Tercera revisión de escritorio

### Progreso

El auditor recibió la segunda revisión con las ocho comprobaciones de cada PR y se integró #914. La tercera revisión parte de 8f496fb6b, que ya contiene #918 y #919. El orden de la pila es #904, #905, #908, #910, #911, #912, #915, #916 y #917. Cada rama parte del último commit de la anterior. Para verificar los resultados se consulta el commit de cabecera de cada PR en GitHub. El seguimiento por commit se conserva en la sección «Para el auditor · escritorio v3» de PROGRESO.md, junto a las pruebas en ui/escritorio23/v3.

### Sorpresas y descubrimientos

Una tabla compacta con siete columnas podía ensanchar la página 1.941 px a 1024. En Menciones el componente elegía la primera fila fuera de la marca incluso sin selección y quitaba columnas también cuando el detalle flotaba sobre la tabla. El cambio de orden en Tópicos destruía el detalle anterior al cruzar el ancho de escritorio. Un fallo de lectura en Inicio se confundía con una respuesta vacía.

### Registro de decisiones

UiTable conserva el desplazamiento horizontal y la lista larga sin desborde lateral comparte el desplazamiento vertical de la página. El generador de tokens actualiza en su sitio las consultas marcadas para detalle. La prueba cambia el valor del token para detectar intervalos olvidados. El servidor pasa la prioridad visual del brief a la conversación a partir de la revisión guardada, los campos visibles y la validación existente. La operación de aprobación conserva sus comprobaciones. Publicar es la acción primaria del equipo después de componer el estudio. Inicio mantiene los módulos disponibles cuando falla una lectura. El recorrido comprueba el destino de los tres tipos de enlace.

### Resultado y retrospectiva

Las pruebas de navegador comparan el desborde de página y tabla a 1024 y 1280, las columnas antes y después de seleccionar una mención con y sin marca a 1280 y 1440 y la identidad del elemento de detalle durante el recorrido de ida y vuelta. Mantener el mismo detalle con una clave estable permite moverlo en el orden de lectura sin perder su estado. La tabla y sus indicadores de carga comparten la selección de columnas. La entrega queda condicionada a ocho comprobaciones satisfactorias por commit, incluido el recorrido completo.

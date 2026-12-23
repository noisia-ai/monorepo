# Inventario cero de Studio · 23 de diciembre

## Objetivo y límites

Desde develop, corregir #880, #885 y #886, los accesos al mapa y la galería. Después migrar los controles de marca y administración, procesamiento, y Escucha con las piezas compartidas. La revisión de #880 conserva su migración 0406. Los demás cambios son de interfaz. Mantener el servidor como autoridad de los permisos. Todo ensayo usa datos sintéticos, sin proveedores de pago ni servicios compartidos. El auditor decide la integración.

## Progreso

- Base ece00e09a con la revisión anterior ya publicada. Inventario de 239 controles en 36 archivos y 5 352 reglas antiguas.
- #880 sobre esa base. Un solo lector del catálogo y una sola función para el enlace desde Gestionar y el detalle. En PostgreSQL 17 se comprobaron las descargas de dos estudios al sustituir y retirar uno. Los disparadores de 0336 y 0389 limpian los archivos al retirar la publicación. Permanecen sus huellas y la lectura exige vigencia.
- #885 unifica la paleta de Tópicos, resumen mensual, narrativas y barreras. #886 ya exige que cada entrada se use y que el total y los recuentos por archivo no crezcan.
- #889 recupera el mapa con permiso de edición y los enlaces a Estudios. #890 documenta la galería y retira ocho reglas.
- Alta, llamada, selector de perfil y vistas guardadas pasan de 239 a 192. Se comprobaron los montajes en ambos motores y tamaños.
- Procesamiento y revisión editorial retiran otras 84 excepciones, de 192 a 108. Las capturas de cinco montajes en los dos navegadores detectaron enlaces de 20 px y un estado de consulta tras el error. Se corrigieron y pasaron los diez casos de móvil.
- #891 y #892 publicados. En Escucha, Menciones y navegación se retiran 85 controles. El calendario ocultaba la flecha de avance en pantallas estrechas. Se reutiliza el de UiPeriod con entrada escrita y etiquetas locales. Se probaron las dos direcciones y la escritura en ambos anchos y navegadores.
- #893 deja 23 controles. El cierre retira los ocho de Resumen, diez de Tópicos y cinco de factores de decisión. Las ayudas ahora permiten que los nombres de las métricas ocupen varias líneas. Se retiran tres reglas de selectores obsoletas. La guardia del navegador deja de tolerar controles sin marca explícita.
- Se capturó la base a 390 y 1440 en Chromium y WebKit para 41 rutas o estados por tres perfiles. Se agregaron once montajes de componentes con datos de prueba y se repitieron después. Se guardaron 536 pares de capturas en PROGRESO.md. De ellos, 168 documentan denegaciones de acceso sin cambios y 44 corresponden a los montajes.

- #895 publicado en borrador. La suite inicial sobre la base de navegación pasó con 2 554 aprobadas y 15 omitidas. La segunda revisión detectó dos objetivos pequeños en la galería y varios textos de Procesamiento en inglés. La galería vuelve a medir todos los botones de ayuda y el enlace al inicio en vez de limitarse al primero. El comparador de capturas separa montajes y pantallas según el acceso de cada perfil.

- La pasada anterior a la segunda ronda del auditor emparejó 536 capturas por etapa en Chromium y WebKit a 390 y 1440. De cada grupo, 324 son vistas disponibles, 168 accesos restringidos por perfil y 44 montajes. Las mediciones por debajo de 44 px en móvil bajaron de 242 a cero. Ningún desborde de página ni aviso del detector en la pasada final. Otras 76 vistas del equipo en inglés verifican 19 estados en los dos motores y anchos.
- En una instalación limpia de PostgreSQL 17 con 0406 se comprobó que la sustitución y la retirada dejan los cuatro archivos en nulo y conservan las huellas. La otra publicación continúa disponible. Las pruebas de recuperación desde una historia inválida pasaron en ambos motores.

- Revisión del 23 de diciembre. Se reprodujeron tres fallos de paleta en #885, tres de análisis estático en #886 y errores de destino y audiencia en #889. Se reprodujo por separado en #890 la falta de ayuda dentro del campo y de una fecha con foco visible. El grupo de cierre revisado pasó 165 pruebas de controles, Tópicos, permisos y galería. Los registros y la CI por commit se consultan en «Para el auditor · revisión UI 23-dic» y «Para el auditor · inventario cero».

- Segunda ronda del 23 de diciembre. Las pruebas reprodujeron el doble indicador de creación, el foco ausente del archivo, el estado oculto al fallar la primera lectura, el título de procesamiento y la alineación del recorrido. Se conserva Publicar para la acción de promoción y se prueba que una segunda pulsación quite el filtro. El calendario ya respetaba el primer día local. Se agregó su prueba y se fijaron las acciones al pie del panel tras reproducir que quedaban bajo el pliegue.
- Al cerrar, se reprodujo una selección invisible en ambos motores y un desnivel de 12 px en el filtro. UiButton row responde a aria-current y el selector conserva su nombre accesible sin desplazar los controles. La burbuja hereda la selección y la polaridad del botón. La cuadrícula sólo se anuncia una vez. Pasaron los 170 casos de cierre y las cuatro pruebas de la guardia en navegador.

## Sorpresas y descubrimientos

El recuento de develop ya descuenta los componentes retirados por #852. El destino de configuración de Tópicos exige equipo. El cliente autorizado necesita la edición del mapa visible para clientes.

La anchura del documento no detecta texto que invade la siguiente columna. Se reprodujo ese caso en las dos primeras etiquetas del detalle de decisiones en los dos navegadores. Se midieron también las cajas de sus botones respecto de cada celda.

Una clave de traducción que termina en _color no es una propiedad de ECharts. El análisis distingue los nombres de propiedades, los enlaces con fragmento y los valores literales en estilos. Las referencias a estilos se siguen en variables directas del archivo. Los accesos dinámicos y las importaciones requieren resolución de tipos.

## Registro de decisiones

Mantener los controles indexados por archivo y expresión hasta su migración. Reducir simultáneamente el recuento del sistema y las excepciones de la guardia. No ocultar diagnósticos con selectores globales.

Para conservar el estudio seleccionado al abrir el editor, se incorporó la base de navegación de #894 a las ramas. El auditor integró #894 y #880 en develop. La pila sobre 335b5d73d sigue el orden #885 → #886 → #889 → #890 → #891 → #892 → #893 → #895. Los permisos y la galería sólo entran una vez, con sus pruebas. La revisión de enlaces de #880 se entrega por separado en #903.

Usar la misma serie principal y la misma comparación en el carrusel y las gráficas. En las dos vistas vacías de Escucha, elegir el destino por la causa y el permiso de la sesión. Conservar la acción de la marca si faltan fuentes en la ruta antigua. Mostrar el foco de los segmentos de fecha y asociar la ayuda al campo y al botón externo del formulario.

## Resultado y retrospectiva

En la rama de cierre ambos inventarios quedan vacíos y el tope en cero. Las reglas antiguas bajan de 5 352 a 5 341. En el primer corte los nueve PR contra develop pasaron los 36 flujos remotos y los 72 trabajos, incluidos journey y galería. El resultado de la galería de #889 llegó en el sexto intento. Se conservaron los umbrales y los registros de los intentos anteriores. Verificar la nueva CI sobre cada commit revisado. Tras la integración del auditor, verificar en develop que raw_controls y exceptions sigan vacíos, que el tope siga en cero y que pasen las pruebas de studio-controls. Las capturas, los registros de prueba y el estado por SHA se consultan en la sección «Para el auditor · inventario cero» de PROGRESO.md.

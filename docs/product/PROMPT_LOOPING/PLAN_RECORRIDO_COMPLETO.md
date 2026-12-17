# Prueba del recorrido completo de Studio

## Objetivo y alcance

Una sola ejecución en PostgreSQL 17 con pgvector y Redis desechables, una marca por combinación de navegador y dispositivo. El equipo crea la marca con el agente, prepara y comparte el brief, configura búsquedas, recibe una fuente por API y otra por CSV, importa y clasifica, contrasta las superficies de Escucha y publica un estudio. Dos sesiones de cliente leen la misma marca. Al retirar el estudio se vuelve a comprobar su enlace. La prueba falla ante errores de consola, permisos incorrectos, fugas de campos internos, carga persistente o cifras incoherentes.

## Progreso

- Corregidas la navegación de pestañas (#569), la configuración de arranque (#605), la habilitación de búsqueda (#603), los filtros (#610) y los textos de Fuentes (#611). Las revisiones posteriores cubren la búsqueda activa por omisión (#614), la terminología (#615) y el plazo para asociar el primer brief (#616).
- Arranque local aislado. PostgreSQL 17.12 con las 313 migraciones numeradas del corte de #603 y Redis efímero.
- La revisión compartida falló después del alta. El primer brief ahora se enlaza a la sesión gestionada del mismo actor y de la misma marca en #612.
- Primer recorrido completo desde una base vacía y [primera ejecución verde del recorrido en CI](https://github.com/noisia-ai/monorepo/actions/runs/49931718239). Se incorporó la comprobación del panel de procesamiento. Tras la integración de #603 y #612 se añadió la comprobación cruzada de destinatarios. El ensayo incluye el arreglo de navegación de #617.

## Ejecución

Desde la raíz con Node 20, las dependencias del monorepo instaladas, Chromium y WebKit de Playwright y el socket local de Docker disponible, correr `bash scripts/journey/run.sh`. No necesita archivos de entorno. La prueba descarta las conexiones heredadas, levanta PostgreSQL 17 con pgvector y Redis en puertos de loopback, reproduce el esquema, arranca Studio y el worker de importación y los retira al salir. El usuario de Postgres es desechable. Usar una máquina de prueba de confianza.

El flujo `Studio journey` se ejecuta en los PR que cambian la prueba, en cada integración en develop y a mano. La compilación separada y las doce sesiones cuestan varios minutos. El flujo ordinario mantiene sus controles de tipos, lint, pruebas y compilación completa. Las capturas por navegador, ancho, rol y etapa quedan siete días en el artefacto `studio-journey`. En local están en `.data/journey-screens/`.

| Paso | Qué debe demostrar |
| --- | --- |
| Alta | Una búsqueda de marca con el agente, creación desde la tarjeta, sesión gestionada y workspace de la organización. |
| Brief | La persona edita Empresa y aprueba la revisión 2. Cada cliente abre la revisión 2. El enlace del otro destinatario se rechaza. |
| Fuentes | Tres búsquedas activas. La captura por API respeta la consulta de marca con la ventana gratuita. El archivo se asigna al competidor. |
| Importación | Dos lotes de veinte filas con slots distintos, sin duplicados. Se contrasta el texto de todas las filas. |
| Motor | Preparación, vectores, agrupación guiada, interpretación por grupo, consolidación, una clasificación JEV por raíz, ciclo y fichas. La prueba comprueba los 40 resultados antes de abrir Escucha. |
| Escucha | Las cifras visibles coinciden. El inicio cliente abre Panorama. La pregunta se contesta con el lector real. Se abre el detalle, se vuelve con Atrás y Adelante, y la combinación de red y texto deja 10 de 40. |
| Estudio | El equipo publica el ejemplo que trae Studio. Cada cliente falla con el enlace del otro, abre el propio, avanza de página y pierde acceso al retirar la edición. |

La prueba exige 404 en las páginas reservadas al equipo para ambos roles cliente. Revisa los campos del HTML, JSON y las respuestas de React, los identificadores reales de las corridas y el texto visible. Reconoce el diccionario estático, los marcadores nulos y el campo histórico `sample_size` del adaptador de gráficas sólo cuando duplica el conteo visible de la categoría o del día. Un tamaño distinto rompe la prueba.

## Sorpresas y descubrimientos

En WebKit de Linux la creación devolvió 201 y el detalle 200. A los diez segundos seguía visible la lista sin peticiones pendientes. La prueba comprueba el identificador devuelto y el título de destino. #617 conserva la transición de Next y recupera el detalle por GET si la transición se atasca. En una ejecución local falló la confirmación del CSV. Quince repeticiones de los primeros cuatro pasos pasaron sin reproducirlo. Se exige la confirmación 202 y la finalización dentro de diez segundos.

El ensayo anterior de historial sustituye los lectores del servidor. El ensayo de volumen arranca con el material clasificado. Por separado no detectan discrepancias entre la marca creada y el corte que se sirve.

## Registro de decisiones

- Partir de develop y apilar temporalmente sobre #603 para probar la cadena de Escucha y Ajustes. Conservar el control de acceso de Studio. Simular el proveedor de identidad sólo en una compilación aislada.
- Las llamadas a servicios externos no salen de la máquina. Los clientes se prueban con identidades distintas. Los datos son inventados y cada ejecución parte de un esquema vacío.
- La prueba pesada vive aparte. La verificación ordinaria se mantiene.

## Límites

La sesión del proveedor de identidad y el agente de alta se sustituyen en una copia temporal de Studio. Las cuentas, los permisos y las decisiones del servidor pasan por la base migrada. La copia compila las familias de rutas del ensayo sin minificar. Se representan en memoria Storage y los archivos del motor. Se simulan la respuesta de captura, los vectores, las asignaciones numéricas de BERTopic guiado, las respuestas editoriales, JEV y el plan de la pregunta. La prueba usa las funciones de admisión y los recibos del producto. Los pasos de motor se llaman directamente, con un ciclo de una ronda. No mide la calidad de los modelos, la infraestructura externa ni el cobro. El estudio se publica desde la edición de ejemplo disponible en Studio, no se redacta automáticamente a partir de las cuarenta menciones.

## Resultado y retrospectiva

El recorrido detectó que un brief creado manualmente después de un alta sin cuestionario no se podía compartir. El caso queda cubierto en la misma prueba que importa las fuentes. La revisión inicial pasó en 5 min 12 s en CI. Se verificaron las 40 menciones por marca y las 10 que cumplen ambos filtros, con el rechazo de los enlaces del estudio después de su retiro.

Para investigar una regresión, descargar las capturas del flujo, identificar el último paso por navegador y ancho y repetir el comando desde la raíz. Los datos de cada ejecución son nuevos. Los nombres, las fechas relativas y los identificadores cambian.

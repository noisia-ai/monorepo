# Usabilidad del recorrido de Studio

## Progreso

Inicio en `db5cc0cda`. Comparación conjunta sobre `4bcc24191` con seis páginas de Studio, sesión y transporte sintéticos en Chromium y WebKit a 390, 768, 1440 y 1920 px. Las ramas son independientes y tienen como destino `develop`.

- #692 y #693 definen las medidas de UiPage y UiTable, la regla del documento 84 `5.4 y la tipografía.
- #694 agrupa el consumo por organización en móvil y lleva la acción de Búsquedas al nombre.
- #695 a #697 cubren compartir, guardar por sección, resolver propuestas y pedir sugerencias en un paso.
- #698, #699 y #702 tratan la autoría de las búsquedas, el periodo local, la sintaxis de la consulta y los textos de equipo.
- #700 y #701 verifican los CSV comprimidos y reutilizan el conector en Importaciones.
- #703 a #706 agrupan el progreso por turno, presentan la evidencia, identifican conversaciones abiertas y vinculan la investigación al crear la marca.

La evidencia local y el estado por revisión están en `.data/codex/PROGRESO.md`, sección «Para el auditor · usabilidad del recorrido». Los cambios del perfil del agente, las respuestas que llegan al brief y la preparación de conectores en el servidor quedan fuera de esta serie.

### Importaciones y Procesamiento · resultados de la continuación del 18 de diciembre

- #711, #712 y #713 cubren I1–I8. Se puede corregir el periodo que se leyó del archivo. Al enviar, la transferencia sigue al cerrar el panel o navegar dentro de la aplicación. Recargar la pestaña antes de que llegue al servidor todavía interrumpe la transferencia.
- #714 y #718 separan la preparación de la espera del recibo y acotan las lecturas. En PostgreSQL 17 con 110 696 registros, el caso de 89 081 menciones pasó de 2 025 a 1 205 ms en el recibo y de 9 841 a 929 ms en la lista. Con 100 000 menciones pasó de 1 627 a 1 395 ms y de 2 531 a 1 121 ms respectivamente. El ensayo abre una preparación sintética y mide las dos consultas en paralelo. No incluye red ni contención de un consumidor activo.
- #715 limita cada respuesta inicial a 200 000 bytes. En Procesamiento el HTML pasó de 516 773 a 87 148 bytes y el RSC de 423 600 a 27 733. En Ajustes de tópicos bajaron de 477 628 a 33 617 y de 411 043 a 11 210. El idioma se reutiliza en un recurso independiente. La carga de tópicos mantiene los permisos del lector.
- Se encontró una incompatibilidad entre la tabla de archivos y el retiro de la columna flexible. Se comprobó el conjunto con la distribución canónica. Los duplicados pueden venir del mismo archivo, así que el resumen sólo afirma que ya estaban.
- Para repetir la medición, revisar las líneas F38 y F38_PLAN del trabajo remaining y PAGE_WEIGHT del recorrido. Contrastar por separado los bytes, la duración de las consultas y la respuesta de la interfaz mientras llegan los datos.

## Sorpresas y descubrimientos

El armazón limitaba toda el alta a 720 px. A 1920 quedaban 416 px de chat y 280 de ficha. En el brief el resumen terminaba cientos de píxeles antes que la acción de la cabecera. Consumo ya compartía límite en esta revisión. El seguimiento de investigación usa un recibo distinto del chat. El enlace de marca toma la clave de la operación del registro de herramientas y verifica el autor en la misma sentencia que vincula la conversación.

## Registro de decisiones

Las páginas declaran su ancho útil en UiPage y conservan el borde inicial del armazón. La ficha del alta ocupa hasta 420 px y el chat hasta 720. Mantener la interfaz independiente del perfil y de la preparación de datos en curso. Conservar el permiso de sesión y la revisión elegida en cada lectura compartida. Sólo pruebas sintéticas y simulaciones locales. Las verificaciones de esquema corresponden al PostgreSQL de CI.

## Resultado y retrospectiva

En ambas resoluciones de escritorio el alta alcanza 1164 px, el brief 1052, Consumo 960 e Importaciones 720. La tabla de búsquedas crece de 1174 a 1654 al pasar de 1440 a 1920. Las pruebas de navegador abren la consulta plegada y revisan que el texto conserve sus signos. El recorrido comprueba los enlaces por destinatario, que cada sección genera una revisión al terminar y que una investigación ajena del mismo autor sigue sin asignar.

Para repetir el control compilar los tokens, correr las pruebas de Studio y abrir las vistas con sesión sintética en scripts/studio-ui-browser.mjs. Medir el rectángulo de cabecera, la unión de los paneles visibles y el ancho del formulario o tabla dentro de la hoja. Verificar que al reducir el ancho se apilen los paneles sin desplazar el documento horizontalmente. Revisar los resultados de cada PR, incluidos verify y migrated-schema, antes de la entrega.

## Continuación del 18 de diciembre

- Progreso. Se reprodujo el desfase del periodo y se verificó la lectura al elegir un CSV, su corrección y el arrastre. Siguen la continuidad al navegar, el resumen de importaciones y la lectura de Procesamiento. Medir también HTML y RSC en Ajustes de tópicos y Procesamiento.
- Descubrimiento. El periodo propuesto dependía de la consulta aunque las filas cubrieran otras fechas. El calendario flotante dentro del panel dejaba poco espacio en móvil.
- Decisión. Recorrer el archivo local por bloques antes de enviar, conservar únicamente rango y número de filas y usar la hoja inferior para corregir. El servidor conserva la validación definitiva.
- Resultado. Con dos filas desordenadas se conserva el intervalo observado en ambos navegadores. Repetir con el recorrido de fuentes en CI, comparar las dos lecturas con 100 mil menciones en PostgreSQL 17 y revisar el peso de ambas páginas antes de entregar.

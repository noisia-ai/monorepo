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

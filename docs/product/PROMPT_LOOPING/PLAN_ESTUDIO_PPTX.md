# Estudio en línea y PPTX editable

## Objetivo y límites

Publicar web, PDF y PPTX desde la misma revisión verificada. Comparar todas las láminas del PPTX descargado con el PDF, validar textos, citas y privacidad, y retirar ambos archivos a la vez. Los datos de ensayo son sintéticos. Sólo CI usa PostgreSQL 17 desechable. El auditor aplica el esquema y despliega. Sin clips ni gasto.

## Progreso

- Sobre develop `82168b30c` rebasar #621 y comprobar la redacción con nombres de producto en distintas mayúsculas y acentos. Probar los enlaces de fuente dentro y fuera de la lámina en las cuatro combinaciones del recorrido.
- A partir de esa entrega, capturar geometría tipográfica y formas nativas, y generar sólo las capas gráficas no editables como imágenes. Añadir la persistencia y descarga con la misma autorización que PDF.
- Abrir los archivos descargados en CI, revisar la privacidad de los componentes y comparar las imágenes de cada página. Medir el peor caso y comprobar la retirada con las peticiones originales.

## Sorpresas y descubrimientos

El filtro anterior podía descartar una respuesta pagada por la capitalización de una palabra válida. La prueba falló antes de unificar la comparación. El trabajo de captura en #414 está en una rama anterior y se usa como referencia de geometría.

## Registro de decisiones

Se compara una copia normalizada de las etiquetas y el texto, conservando la redacción original. El documento impreso usa su kit fijado, separado de las piezas compartidas que componen el visor. Mantener 0335 intacta porque ya se aplicó. El segundo PR depende de la publicación implementada en #621.

## Resultado y retrospectiva

La comprobación definitiva se registra por revisión en el recorrido de GitHub y en la entrega al auditor.

## Pruebas del 17 de diciembre

- #621 corregido y rebasado en `3639e37d3`, siete comprobaciones verdes, incluido el recorrido de Studio.
- Se incorporó la captura del DOM de impresión con Playwright y PptxGenJS. Los tramos se agrupan por renglón según la geometría del navegador. Una serie de un solo mes tiene un punto editable y un eje. En una serie larga la curva se dibuja detrás de las marcas.
- La primera comparación local superaba el 2 % por la diferencia entre las líneas base de Chromium y DrawingML. Con Google Sans se ajustó el centro del renglón en 0,06 em. El peor caso local quedó en 1,467 % en la lámina 10 de 21. Dos exportaciones de la misma revisión dieron la misma huella.
- La migración 0336 queda a cargo del auditor. Operación y umbral en el documento 83. El recorrido en CI debe comprobar fallos antes de publicar, reintento sin cargo, reproducción desde la versión, descargas reales y retirada en los cuatro contextos.

# Del corpus al estudio en línea

## Objetivo y comprobación

Partir de la marca creada por el recorrido y su brief. Generar el libro guiado y medir sobre la misma escucha. Escribir los capítulos, revisar y publicar una edición reproducible del estudio completo. El destinatario lee y descarga esa edición hasta que se retira. Verificar con `bash scripts/journey/run.sh` en CI, PostgreSQL 17 y Redis desechables, tres roles, Chromium y WebKit a 1440 y 390. Sin conexiones remotas desde la prueba.

## Progreso

- #618 verificó creación y medición en el recorrido con las cuatro combinaciones de navegador y ancho.
- #619 implementa la receta, el contrato de autoría, la procedencia y el cambio de revisión.
- #620 aporta 0335, los permisos, el registro de envíos y el almacenamiento.
- #621 sustituye el ejemplo en la ruta real y comprueba la descarga y su denegación posterior. Pendiente el resultado de CI.

## Sorpresas y descubrimientos

El libro usa cuatro lecturas y síntesis. Las preguntas por raíz se resuelven con JEV. El juicio de capas se hace sobre grupos con evidencia literal. La receta de la galería tiene cuatro láminas. El primer recorrido detectó que el parámetro de navegación del brief se enviaba como filtro de Tópicos. Se separó de la población antes de la lectura.

Al terminar el estudio, las respuestas de escucha dejan pendientes las fichas por el disparador de 0320. La entrega denegó el corte. El recorrido ahora consume la cola de actualización y comprueba los derechos de las cuarenta raíces antes de escribir. En la aplicación una proyección pendiente sigue sin autorizar la entrega.

## Registro de decisiones

Adelantar la conexión con estudios guiados al ensayo sintético previo a la aceptación. Mantener las preguntas por raíz en el clasificador y simular sólo los proveedores. Separar la autoría de la medición, sin recalcular al editar.

## Resultado y retrospectiva

Pendiente de la ejecución completa en Linux. La aceptación con datos reales queda fuera de este ensayo.

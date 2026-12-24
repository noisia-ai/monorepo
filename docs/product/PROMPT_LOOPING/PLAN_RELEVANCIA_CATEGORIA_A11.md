# A.11 · Relevancia de categoría

## Progreso

- [x] Reproducir en PostgreSQL 17 con un mapa sintético sin la respuesta genérica retirada. En el [rojo](https://github.com/noisia-ai/monorepo/actions/runs/51529839291/job/159253498653) las 204 raíces quedaron sin etiqueta y la estimación omitió la pregunta.
- [x] Incorporar la lectura de categoría en las nuevas escuchas, después de las preguntas ordinarias. Comprobar digest, tope, recibo y alcance.
- [x] Conservar las respuestas en atributos y leerlas en Studio.
- El resultado por revisión se registra en el [PR 947](https://github.com/noisia-ai/monorepo/pull/947) y en PROGRESO local, sección A.11.

## Sorpresas y descubrimientos

La clasificación masiva V2 dejó de preguntar la relevancia genérica. La proyección seguía leyendo ese dato. Las preguntas JEV de categoría y de comentarios ya existían, pero sólo las programaba el operador por CLI, sobre un ciclo terminado y con un corte léxico. La ausencia del dato en las dos fuentes de importación es compatible con esa cadena. No se inspeccionó ninguna base remota.

## Registro de decisiones

El primer mapa y las extensiones automáticas ya piden una escucha después de la clasificación. Para planes nuevos se agrega una etapa dentro de esa escucha con su mismo presupuesto y recibo. Los planes antiguos conservan lo autorizado. Cada raíz se lee una vez por contenido y pregunta. Un comentario sin coincidencia léxica y con publicación se lee en su hilo. Los textos largos conservan la ventana del clasificador. La etiqueta de la pantalla no activa exclusiones metodológicas. Se respetan las líneas de exclusión configuradas y los pilotos parciales.

## Resultado y retrospectiva

Para mapas ya terminados, el siguiente procesamiento autorizado de escucha cubre las respuestas pendientes. El despliegue por sí solo no lanza gasto retroactivo. La prueba usa el worker real con transporte y almacenamiento simulados, y consume la cola hasta la tabla de Studio. Mide el cableado de la etiqueta, sin evaluar la precisión del modelo.

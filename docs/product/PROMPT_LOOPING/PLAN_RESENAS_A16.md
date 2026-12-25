# A.16 · El lugar de la reseña

## Progreso

- [x] Probar que el flujo anterior perdía el lugar, el tipo de reseña y la publicación de los comentarios.
- [x] Conservar evidencia pública en archivo, importación, pregunta de categoría y tarjeta de Menciones.
- [x] Verificar la recuperación idempotente en una base sintética y los casos sin evidencia.
- [x] Dejar la continuidad de las capturas y el vocabulario en una rama independiente desde develop.

## Sorpresas y descubrimientos

El archivo anterior guardaba los identificadores y a veces el país. Por sí solos no identifican el lugar para el lector ni indican qué reseña le corresponde. Los comentarios llevaban el identificador del hilo, pero faltaba el texto del que dependía la pregunta de categoría.

## Registro de decisiones

Las reseñas son raíces. En la lectura de categoría se antepone el lugar al texto de la reseña, incluso con coincidencia léxica, sin convertirla en respuesta a una publicación. Así cambia el resumen criptográfico de la entrada y la siguiente lectura puede distinguir una respuesta antigua. El contenido de la reseña sigue separado del título y una reseña vacía no adquiere el nombre como texto. Se conserva la clave externa que tenían las reseñas al importarse como publicaciones.

El nuevo archivo guarda sólo los datos públicos de lugar seleccionados y los relaciona por identificador. La última columna del CSV añade contexto, incluso si la primera página se escribió con el encabezado anterior. El comentario conserva hasta 4000 caracteres de su publicación. Menciones usa el título para mostrar la ubicación en la tarjeta y en el detalle.

## Resultado y retrospectiva

Repetir con el transporte simulado de `services/workers/src/providers/monid.test.ts`, las pruebas `signal-category-focus*.test.ts`, `signal-study-thread.test.ts` y el escenario maps de `signal-mfp-connectors.integration.test.ts` en la base desechable PostgreSQL 17 de CI. El caso importa tres reseñas y distingue dos categorías usando un juez simulado. El tercero carece de datos de lugar. El ensayo no mide la precisión real del clasificador.

Para inspeccionar una base autorizada, desde infrastructure/db ejecutar `node --import tsx scripts/backfill-monid-labels.ts --reviews --workspace <uuid>`. Por omisión sólo informa recuentos. `--apply` escribe únicamente si hay una asociación única entre la reseña y su contexto en el archivo vigente de la misma corrida y espacio. Una segunda ejecución no vuelve a escribir. Los archivos vencidos, sin contexto o ambiguos quedan sin completar. No se deduce el lugar del término buscado ni se llama al proveedor. La herramienta no lanza clasificación ni altera recibos o resultados publicados. No se consultó UAT.

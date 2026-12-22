# Seguimiento de fotos del estudio

## Progreso
- [x] Reproducir en una rama de develop con PostgreSQL 17 desechable, imágenes sintéticas y proveedores simulados.
- [x] Verificar exclusión por escena y reuso, persistencia, aviso manual, recuperación automática y R21.
- [x] Ejecutar las suites de Studio y base. Seguir la comprobación de journey en el SHA de entrega de #859.

## Sorpresas y descubrimientos
En los intentos de CI el lector falló al reabrir el enlace compartido tras volver atrás y al resolver el enlace antiguo a la historia 2. El recorrido ahora abre cada enlace en un documento nuevo de la misma pestaña y exige respuesta 200, posición, enlace canónico y fragmento. También conserva las pruebas de revocación y aislamiento.

Una llamada de imagen se liquida antes de revisar la candidata. La cobertura consulta la llamada liquidada aun si el horneado se puede repetir.

## Registro de decisiones
Usar el candado de presupuesto y soltar la conexión antes de esperar. Conservar el límite de tres intentos sucesivos. Verificar el JPEG tal cual y mantener el esquema de coordenadas.

## Resultado y retrospectiva
La carrera reprodujo dos compras y dos revisiones. La prueba de journey exige que ambas llamadas reciban la misma foto tras una sola compra y revisión. Las pruebas de PostgreSQL (47) incluyen la reserva tardía y el recibo sin candidata. Las de lectura (26) cubren el aviso en los dos navegadores y anchos. R21 usa el mismo mínimo de capítulos de R6 y exige 5, 10 o 15 láminas en muestras.

Si falla la escritura principal siete veces en 9,45 segundos de espera, buscar en el bucket privado de importaciones bajo `study-photo-recovery/{organización}/{marca}/{workspace}/{estudio}/{recibo}/`. Comparar el SHA-256 del PNG con su nombre y el registro JSON, comprobar el alcance del recibo y conciliar la candidata antes de volver a generar. Una caída simultánea de ambos almacenes se informa como `backup_unavailable`.

En la rama codex/fotos-seguimiento, repetir `corepack pnpm typecheck`, `corepack pnpm lint`, las suites de db y Studio, y `node --test scripts/study-browser/reading.mjs`. Los checks del PR verifican el build, PostgreSQL y el recorrido de fotos. Sin proveedores reales, UAT ni fusión.

## Revisión del 22 de diciembre

### Progreso
- [x] Reproducir la caja oscura con Chromium, el doble cobro de revisión con respuestas simuladas, los avisos perdidos y la recuperación sin recibo en PostgreSQL.
- [x] Hacer coincidir la caja de la tarjeta, la del JPEG y la del título renderizado. Probar una foto vertical con el lado derecho claro y otra sin margen utilizable.
- [x] Comprobar la exclusión entre la revisión automática y la aprobación manual.

### Sorpresas y descubrimientos
La caja verificada terminaba en x=400 y el título llegaba a x=977. Una candidata guardada sin recibo podía seguir bloqueando la escena después de conciliarla.

### Registro de decisiones
Se comparan los márgenes sólo cuando falla el contraste. La revisión que mueve la caja y la escritura del JPEG se confirman juntas. La aprobación manual vuelve a medir la escena. Una marca temporal con dueño reserva la revisión de una candidata sin mantener abierta la conexión. El seguidor espera hasta 90 segundos y conserva los avisos.

### Resultado y retrospectiva
Las 45 pruebas de fotos y las 48 de PostgreSQL pasaron. Para repetir, usar la base desechable de CI y ejecutar `node --import tsx --test infrastructure/db/study-book/data-readers.postgres.test.ts`. Desde Studio, ejecutar `NOISIA_STUDY_BROWSER=1 node --import tsx --test --test-concurrency=1 src/lib/study-style/images.test.ts ../../scripts/journey/study-photos.test.mjs`. Los resultados de las suites completas y CI quedan en la entrega al auditor.

# Seguimiento de fotos del estudio

## Progreso
- [x] Reproducir en una rama de develop con PostgreSQL 17 desechable, imágenes sintéticas y proveedores simulados.
- [x] Verificar exclusión por escena y reuso, persistencia, aviso manual, recuperación automática y R21.
- [ ] Ejecutar las pruebas de Studio, base y journey. Revisar los checks del PR antes de entregar.

## Sorpresas y descubrimientos
Una llamada de imagen se liquida antes de revisar la candidata. La cobertura consulta la llamada liquidada aun si el horneado se puede repetir.

## Registro de decisiones
Usar el candado de presupuesto y soltar la conexión antes de esperar. Conservar el límite de tres intentos sucesivos. Verificar el JPEG tal cual y mantener el esquema de coordenadas.

## Resultado y retrospectiva
La carrera reprodujo dos compras y dos revisiones. La prueba de journey exige que ambas llamadas reciban la misma foto tras una sola compra y revisión. Las pruebas de PostgreSQL (47) incluyen la reserva tardía y el recibo sin candidata. Las de lectura (26) cubren el aviso en los dos navegadores y anchos. R21 usa el mismo mínimo de capítulos de R6 y exige 5, 10 o 15 láminas en muestras.

Si falla la escritura principal siete veces en 9,45 segundos de espera, buscar en el bucket privado de importaciones bajo `study-photo-recovery/{organización}/{marca}/{workspace}/{estudio}/{recibo}/`. Comparar el SHA-256 del PNG con su nombre y el registro JSON, comprobar el alcance del recibo y conciliar la candidata antes de volver a generar. Una caída simultánea de ambos almacenes se informa como `backup_unavailable`.

En la rama codex/fotos-seguimiento, repetir `corepack pnpm typecheck`, `corepack pnpm lint`, las suites de db y Studio, y `node --test scripts/study-browser/reading.mjs`. Los checks del PR verifican el build, PostgreSQL y el recorrido de fotos. Sin proveedores reales, UAT ni fusión.

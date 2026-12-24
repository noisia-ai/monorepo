# Recuperar la composición sin abrir Studio

Rama `codex/recuperacion-composicion-b6` desde `cf7d74282` de develop. El segundo capítulo terminó en la misma revisión que el primero, con la nota `unidad_incompleta`. El servidor debe reservar su segundo intento dentro del tope vigente aunque desaparezca la devolución de llamada de Next. El recorrido de lectura es pasivo.

## Progreso

- [x] Reproducir la revisión 15 con los capítulos c1 y c2, sin láminas de c2. Comprobar que el lector de estado hacía pasar una interrupción por una pausa de gasto, que faltaba la tarea del servidor y que el registro no incluía causa.
- [x] Agregar un barrido al proceso de Studio y probar la exclusión entre dos recuperaciones. Mantener la conciliación de entregas en el diario y los límites de gasto.
- [x] Probar la desconexión con transporte simulado, la reserva del segundo intento, las vistas a 390 y 1440 y la previsualización de un capítulo con foto en Chromium.

## Sorpresas y descubrimientos

La primera espera de 5 segundos y la segunda de 30 ya existen dentro de la unidad. El transporte simulado cortó el flujo después de la entrega. Al reconectar se recuperó el turno con un solo envío. Si el proceso muere después de guardar el resultado, esas esperas no alcanzan a reclamar la unidad siguiente. Además, sólo para elegir idioma, la reserva pedía el periodo del mapa completo con el límite de 15 segundos de una lectura. Ahora consulta el idioma autorizado y deja el cálculo del periodo a las herramientas de datos.

Se probó `pagina.renderizar` sobre la edición sintética con imágenes horneadas y las comprobaciones visuales de la galería. El registro anterior de la herramienta trataba también errores ajenos al renderizado como `render_failed`. El diagnóstico de la herramienta corresponde a B.2. Con el rastro disponible no se puede atribuir el incidente original al navegador, al proveedor ni al mapa.

## Registro de decisiones

- Usar el proceso Node de Studio, que ya dispone del perfil, la librería de herramientas y el navegador. La instrumentación arranca al servir la aplicación con la composición habilitada. No hay ruta pública ni credencial nueva.
- Revisar al arrancar y cada minuto. Tomar unidades terminadas hace más de dos minutos, o con diez minutos sin latido si seguían ejecutándose. Recorrer hasta 16 estudios por consulta y ejecutar hasta dos recuperaciones simultáneas por proceso.
- La consulta sólo descubre candidatos. El servidor vuelve a validar al actor, el estudio, la marca, la organización, el workspace y la capacidad de procesamiento. La transacción exige la misma clave y concesión bajo el bloqueo del estudio. Un turno incierto conserva la reserva. El reinicio conserva el control de interrupción de la sesión anterior. Las pausas de gasto, la publicación y las aprobaciones editoriales configuradas quedan fuera del barrido.
- El mensaje de registro `study_unit_recovery_pending` acepta sólo códigos conocidos y usa `unknown` para cualquier otro. Ningún texto, identificador o instrucción del cliente forma parte del diagnóstico.

## Resultado y retrospectiva

Las pruebas de regresión están en Git. Desde la raíz con Node 20 y dependencias instaladas se pueden ejecutar sin proveedores.

```sh
(cd apps/studio && env -i HOME="$HOME" PATH="$PATH" CI=true node --import tsx --test src/lib/study-agent/{recovery,turn-exits,availability}.test.ts ../../scripts/journey/study-context.test.mjs)
(cd apps/studio && env -i HOME="$HOME" PATH="$PATH" CI=true NODE_ENV=production node --import tsx --test --test-name-pattern='structured plan' ../../scripts/journey/study-photos.test.mjs)
env -i HOME="$HOME" PATH="$PATH" CI=true node --test scripts/study-browser/reading.mjs
```

En PostgreSQL 17 desechable, la suite `data-composition-revisions.postgres.test.ts` verifica la antigüedad, una concesión caduca, dos reclamos simultáneos y el tope. El ensayo adicional en la revisión 15 dio un solo ganador entre dos barridos concurrentes. En el PR quedan los registros de CI y del recorrido. No se accedió a ningún entorno de clientes.

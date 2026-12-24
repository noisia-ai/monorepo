# B.6b · Reanudar con datos autorizados y detener una edición incompleta

Rama `codex/recuperacion-acceso-b6b` desde `792ece0a9` de develop. Este seguimiento de #938 cubre Studio y el registro existente de unidades. No requiere una migración.

## Progreso

- [x] Reproducir cinco denegaciones en el segundo intento de un capítulo en PostgreSQL 17 desechable con un estudio sintético clasificado.
- [x] Renovar la proyección invalidada mediante el mecanismo de actualización de Signal. Verificar la misma respuesta que obtuvo el equipo con el mapa vigente.
- [x] Cerrar la etapa con su motivo, impedir el cuarto intento y rechazar una publicación con capítulos ausentes. Cubrir los historiales anteriores.
- [x] Ordenar por la interrupción y el identificador como desempate, sin saltar los casos que exceden los dos lugares disponibles.
- [x] Verificar los avisos privados, los códigos en la salida del proceso y la conservación de recibos.

## Sorpresas y descubrimientos

En el caso reproducido la autorización del editor, el estudio y el idioma seguían siendo válidos. Las herramientas de datos también necesitan una proyección vigente del mapa autorizado. El disparador de una actualización de atributos deja una marca pendiente que invalida esa proyección. Con la marca pendiente también falla la petición interactiva. El control de acceso al documento puede seguir funcionando, lo que explica por qué se puede leer una página. Estos resultados reproducen los síntomas. Los eventos del proveedor por sí solos no identifican qué condición falló en el entorno del auditor.

Antes del arreglo, el ensayo del capítulo obtuvo cinco veces `acceso_denegado`. La prueba del registro encontró estados `done` después de tres resultados incompletos o una denegación. Otra prueba encontró que un historial que ya había avanzado hasta el cierre podía volver a gastar en un capítulo agotado.

## Registro de decisiones

- El barrido comprueba el mapa antes de enviar la instrucción. Si ya está vigente, la lectura sigue sin reconstruirlo. Si falta vigencia, usa las actualizaciones del registro y del mapa con el bloqueo de Signal. Si otra tarea tiene ese bloqueo, deja el estudio para el siguiente barrido sin reservar un turno. Una conciliación que sólo recoge el recibo puede terminar aunque haya cambiado el mapa. Cada lectura vuelve a validar los permisos y el mapa del estudio.
- El registro comprueba el límite al cerrar la unidad, bajo el bloqueo del estudio. Tres resultados incompletos o de proveedor indisponible en la misma etapa detienen la cadena. La primera denegación basta. Las pausas presupuestarias y las renovaciones de la misma concesión quedan fuera del conteo. Una denegación tardía sólo puede afectar a su propia concesión.
- El equipo ve la etapa y el motivo en su idioma. El servidor comprueba el documento al finalizar y al publicar, incluso si una versión anterior dejó un estado listo. Se mantienen la edición guardada, los recibos y cualquier publicación previa. El barrido no reconstruye capítulos faltantes de estudios que agotaron sus intentos.
- El proceso de Studio emite `study_unit_recovery_pending` y `study_tool_failure` con códigos de una lista cerrada. Los argumentos, textos de excepciones, nombres e identificadores de clientes quedan fuera del registro.

## Resultado y retrospectiva

La prueba en `data-readers.postgres.test.ts` usa la misma base migrada y los mismos disparadores que la suite de PostgreSQL 17 en CI. Ejecuta `sweepStudyUnits`, toma la concesión real y llama a las cinco herramientas con el contexto de la recuperación. El turno se simula sin conexión al proveedor. Las respuestas deben coincidir completas, incluidas sus referencias. La suite `data-composition-revisions.postgres.test.ts` comprueba orden, cursor, límite y exclusión de candidatos. Ambas corren en `postgres-suites (engine)` con la configuración de `.github/workflows/mfp-postgres.yml`. Usar exclusivamente PostgreSQL 17 desechable con pgvector y el esquema recién migrado.

Desde la raíz con Node 20 se pueden repetir las pruebas sin servicios externos.

```sh
(cd apps/studio && env -i HOME="$HOME" PATH="$PATH" CI=true node --import tsx --test src/lib/study-agent/{recovery,kfc,turn-exits,stories}.test.ts ../../scripts/journey/study-context.test.mjs)
env -i HOME="$HOME" PATH="$PATH" CI=true node --test scripts/study-browser/reading.mjs
```

Los resultados y las excepciones de CI se registran en la entrega al auditor. El auditor decide la integración y reactivación. No se modifican variables, datos ni sesiones de UAT.

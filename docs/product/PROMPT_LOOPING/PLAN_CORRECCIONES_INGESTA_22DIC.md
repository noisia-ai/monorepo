# Correcciones de ingesta diaria

## Progreso
- [x] Rebasar la rama de #847 sobre develop con #839 y probar Monid con transporte sintético.
- [x] Reproducir los siete problemas del auditor con PostgreSQL desechable y el aviso de Fuentes en Chromium y WebKit.
- [x] Ensayar en PostgreSQL 17 con #844 corregido (`b59d63e5b`) y rebasar sobre ese commit. Mantener el orden de integración #839, #844 y #847.
- [x] Ejecutar typecheck, lint y las suites de db y Studio. Seguir los checks de journey en el SHA de entrega de #847.

## Sorpresas y descubrimientos
Journey detectó `USD9` dentro del gzip en base64 del diccionario inglés de Ajustes. Se comprobó el falso positivo con el catálogo real. Se reutiliza la comprobación de #855 (`7c9d539b4`), que inspecciona el texto descomprimido y los datos contiguos. Los enlaces compartidos se reabren en un documento nuevo de la misma pestaña y se valida la posición y el fragmento de cada uno.

Una conexión creada por Fuentes ya tiene un brief aprobado y puede carecer de un segundo evento de revisión. Se reprodujo una corrida omitida al exigir ese evento. Una decisión explícita de rechazo conserva su prioridad.

La pausa perdía los filtros al emitir la oferta y también perdía el carácter automático al continuar. Una segunda ejecución podía arrancar con una lista de trabajo anterior al apagado. El límite de importación de 48 horas impedía importar una tanda de relleno de siete días.

## Registro de decisiones
El equipo autoriza el trabajo en Ajustes. Cada reanudación guarda quién la ordenó y conserva el titular del permiso diario para el siguiente envío. Fuentes conserva su autorización al encender y apagar el interruptor. Las tandas diarias requieren una autorización vigente y se excluyen bajo el candado de cuenta. La primera retoma el final del historial. Las siguientes vuelven a cubrir las últimas 48 horas o avanzan por semanas desde la última cobertura si hay un hueco mayor. Se respetan las restricciones de historial del proveedor.

Al terminar las ventanas históricas de una conexión, se fija la versión adoptada al inicio de cada corrida diaria. Cada término lleva su propio cursor y pasa por la misma reserva. Las páginas forman un solo lote y Fuentes lo procesa mediante `source_reviewed_at`. Esta ruta sustituye el gancho provisional de revisión.

## Resultado y retrospectiva
Las 363 migraciones y 34 pruebas de PostgreSQL pasaron en el ensayo. La prueba de cadencia importa dos menciones de dos términos en una corrida y comprueba que Fuentes revisa el lote.
En la rama codex/ingesta-continua, ensayar las migraciones en PostgreSQL 17 desechable y ejecutar las pruebas de signal-mfp-continuous y signal-mfp-connectors, además de `node --test scripts/journey/continuous.test.mjs`. El doble de Monid recorre publicaciones, pausa y comentarios. Comprobar el mismo SHA en todos los checks antes de marcar listo. Sin llamadas pagadas, UAT ni fusiones.

## Segunda revisión del 22 de diciembre

### Progreso
- [x] Reproducir el bloqueo por autorización caducada al apagar y encender, sustituir el brief y reintentar dentro del mismo minuto.
- [x] Aislar errores por marca y verificar que el programador y la actualización sólo registren un código seguro.
- [x] Recuperar treinta días con tandas consecutivas y comprobar la espera diaria tras alcanzar el presente.

### Sorpresas y descubrimientos
El identificador de negocio podía devolver la corrida clausurada si ambas ventanas coincidían. La última tanda de la recuperación solapaba diez minutos por el retraso aplicado al final de la ventana.

### Registro de decisiones
La migración 0399 cierra sólo pausas diarias invalidadas en la misma transacción del cambio de permiso o revisión. Se conservan páginas, importaciones y recibos. El cálculo de la ventana usa el último final completo. La clave diaria incluye autorización y revisión. Las dos guardas comparten el mismo criterio de cadencia. Una marca atrasada toma un candado breve antes de crear la siguiente tanda. La espera diaria protege también contra un bucle de errores recientes.

### Resultado y retrospectiva
Con las 363 migraciones en PostgreSQL 17 pasaron las 38 pruebas de ingesta, conectores y motor de Fuentes. La prueba de treinta días comprueba cada límite de ventana y ejecuta dos ciclos por tanda. El error 23514 de la primera marca deja trabajar a la segunda. Repetir las tres suites signal-mfp con NOISIA_MFP_PG_CI en la base efímera del runner. El estado de CI y del PR base #844 se actualiza en la entrega al auditor.

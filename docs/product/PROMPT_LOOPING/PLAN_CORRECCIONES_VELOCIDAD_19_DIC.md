# Correcciones de velocidad del 19 de diciembre

## Progreso

P1 conserva la reserva de una llamada rechazada explícitamente para el siguiente turno. Una respuesta incierta continúa en conciliación. Cada 64 envíos como máximo se renuevan los permisos y la comprobación del tope. La prueba de caída usa otra base de CI con las migraciones y los disparadores reales.

## Sorpresas y decisiones

El límite de 90 000 tokens por segundo admite 31 solicitudes enteras de 2 900 tokens. La prueba de 5 000 da un margen de 25 % sobre esa duración. Compara los dos transportes con el mismo limitador de ventana local y respuestas sintéticas. La prueba de velocidad aísla la escritura de recibos. La de arriendo usa la ruta de admisión real.

Aplicar 0351 con límite de espera de cinco segundos. Ejecutar 0358 fuera de transacción para crear el índice concurrente. Validar en la transacción separada de 0359 para que el recorrido del libro no mantenga el bloqueo exclusivo de 0351.

## Reproducción manual de 89 000 llamadas

La prueba larga sólo se habilita fuera de CI. Usar desde la raíz una base desechable PostgreSQL 17 ya migrada llamada noisia_mfp_ci en 127.0.0.1, puerto 5432. DATABASE_URL debe apuntar a esa base. La prueba crea y retira su esquema aleatorio. El transporte y los objetos son sintéticos. Para repetir también la referencia anterior añadir JEV_REPEAT_BASELINE=true.

```sh
NOISIA_MFP_PG_CI=true JEV_BENCH_89K=true node --import tsx --test infrastructure/db/migrations/signal-mfp-jev-speed.integration.test.ts
```

## Resultado y retrospectiva

El ensayo de muerte también repite una confirmación perdida de rechazo explícito, reutiliza una sola reserva y verifica que el arriendo anterior no pueda reabrir el nuevo envío. Las líneas P1_BENCH de CI contienen tiempos, llamadas por segundo y objetos. El auditor recibe los resultados de cada PR y los límites de la medición en el registro local PROGRESO.md.

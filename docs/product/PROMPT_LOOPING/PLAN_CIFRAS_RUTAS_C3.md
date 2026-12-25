# C.3 · Cifras que recibe cada lector de Signal

El cliente y la vista previa sólo deben recibir la base recolectada del corte. El equipo conserva las cifras de clasificación. Rama `codex/cifras-rutas-c3` creada desde `origin/develop` en `1dbbb5b35`. Sólo datos sintéticos. Sin cambios de permisos, UAT, despliegues, consumo de proveedores ni fusiones.

## Progreso

- [x] Localizar las respuestas de Signal y las superficies que usan los totales.
- [x] Reproducir las fugas de inicio y desgloses, las regresiones de equipo y el rótulo incorrecto del selector.
- [x] Centralizar la proyección y comprobar cada método de acceso por marca, incluidos los que deniegan acceso dentro del handler.
- [x] Verificar en PostgreSQL 17 la procedencia del total de Estudios y contrastar ambas vistas en español e inglés.
- [x] Ejecutar las pruebas focalizadas y los controles de tipos. El cierre del PR requiere CI verde con journey y queda registrado en la entrega al auditor.

## Sorpresas y descubrimientos

Las series de tópicos y narrativas cuentan menciones distintas asignadas incluso cuando el campo se llama `value`. La comparación usa esos mismos totales en ambos periodos y en las diferencias. En cambio, `sample_size` de un desglose es el número de menciones de una etiqueta. Los periodos sin ninguna etiqueta también cuentan en el denominador.

## Registro de decisiones

- Proyectar el JSON en `signal-reader-payload.ts` con la audiencia autorizada en servidor. Conservar los lectores internos de materializaciones y las proyecciones específicas de cada producto. La clave de caché distingue lectores y cambios de volumen.
- Aplicar `clientTaxonomy` al bloque de inicio. Sin etiqueta, omitir la serie de asignaciones y vaciar los valores y diferencias de la comparación. Con etiqueta, dividir su frecuencia por el volumen recolectado con el mismo ámbito y filtro. Si éste falta, indicar que la proporción no está disponible.
- El informe publicado y los gráficos eligen la base clasificada sólo cuando el servidor la envía. Cero es un valor válido. Los textos de equipo quedan fuera del diccionario de cliente.
- La captura ordinaria selecciona las menciones incluidas. El informe usa la pertenencia al corte publicado y las fechas del lector. No volver a aplicar el estado actual de las menciones sobre un corte congelado.

## Resultado y retrospectiva

En la comprobación inicial fallaron inicio y las proporciones sobre 71 clasificadas de 100 recolectadas. La proyección entrega 23 % para una etiqueta de 23 menciones. Las pruebas del equipo distinguen 1,710 clasificadas de 3,849 recolectadas. En PostgreSQL se congelaron cuatro incluidas y se contaron dos en el periodo. Quitar por separado los filtros de inclusión y de fechas en copias de control produjo los fallos esperados.

Desde `apps/studio` se reproducen las 333 comprobaciones focalizadas con

```sh
node --test --import tsx src/lib/data-os/signal-{client-routes.test.ts,monitoring-pending-metrics-ui.test.tsx,workspace-navigation-mounted.test.tsx,workspace-topic-inspection-route.test.ts,workspace-serving.test.ts}
```

El inventario recorre los métodos exportados en `api/data-os/signal`, los contrasta con `apiGuardPolicies` y exige un caso por método de acceso por marca. Se ejecutan los handlers con almacenamiento sintético y se inspecciona el JSON de salida. La prueba `signal-client-snapshot.postgres.test.ts` usa tablas temporales en la base desechable del conjunto de integración de Studio. Los resultados finales de CI se consultan en el PR contra `develop`.

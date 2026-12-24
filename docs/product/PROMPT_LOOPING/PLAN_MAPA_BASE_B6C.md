# Mantener el mapa original de cada estudio después de una carga

## Objetivo

El equipo debe poder continuar la composición y publicar con las cifras del estudio tras una ampliación. La lectura del cliente conserva la edición compartida y sus controles de acceso. El trabajo parte de `origin/develop` en `1dbbb5b35` y se revisa en `codex/estudio-mapa-base-b6c`. Se usan PostgreSQL 17 y datos sintéticos locales. Quedan fuera UAT, llamadas de pago, despliegues y fusiones.

## Progreso

- [x] Reproducir la denegación del lector, el fallo del barrido y la falta de un motivo específico para el equipo.
- [x] Comprobar la ascendencia en el workspace y los derechos de la proyección vigente. Compartir la comprobación entre herramientas, recuperación y material de publicación.
- [x] Probar dos capítulos, el enlace de cliente y el material para publicar tras dos ampliaciones. Probar una familia distinta, una rama hermana y una raíz sin permiso.
- [x] Mostrar el diagnóstico de reemplazo sólo al equipo en los dos idiomas.

## Sorpresas y descubrimientos

La proyección de Studio y los hechos de tópicos se sustituyen por marca. El lector nativo de menciones también elegía el mapa vigente para sus filtros antes de aplicar el corte de estudio. Cambiar sólo la autorización dejaba esos filtros ligados a la última carga.

## Registro de decisiones

- Comparar identificadores dentro de la transacción de lectura. Ante una diferencia, recorrer sólo los padres por clave de mapa, con el mismo workspace y familia en cada salto. La unión elimina repeticiones si hay un ciclo.
- Mantener el control de la proyección por `rights_hash`, vigencia y marcadores pendientes. Revalidar los permisos por raíz al calcular el periodo y reutilizar el resultado sólo durante la misma sesión y versión de proyección.
- Resolver las asignaciones históricas con la ronda y las correcciones de escucha aplicadas a los ítems del mapa base. Mantener las dos comprobaciones de población nativa al paginar menciones.
- Conservar las revisiones y enlaces ya emitidos. El equipo recibe `mapa_reemplazado` cuando pierde la continuidad y el barrido deja de reintentar ese trabajo.

## Resultado y retrospectiva

Para reproducir en la base desechable de CI, ejecutar la suite de PostgreSQL de lectores y publicaciones bajo `infrastructure/db/study-book`. La prueba retiene 44 de 204 raíces hasta el final del primer capítulo y compara los resultados antes y después de incorporarlas. Las pruebas de recuperación en Studio comprueban la conservación del recibo. `node --test scripts/study-browser/reading.mjs` comprueba el aviso en Chromium y WebKit a 390 y 1440 píxeles. El PR y la entrega del auditor registran los resultados de CI.

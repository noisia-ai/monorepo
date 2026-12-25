# Fuentes · recuperación de búsquedas y resumen de captura

## Progreso

- [x] Corregir en #961 la continuidad diaria y semanal, la intervención manual, las fallas prolongadas de servicio, los tramos pendientes y la pausa por formato.
- [x] Reproducir en PostgreSQL 17 una renovación durante la captura y una pérdida de recibo en Maps con páginas ya guardadas.
- [x] Separar el estado de la red del historial, ordenar TikTok y mostrar al equipo resultados por término en ambos idiomas.
- [x] Verificar la compatibilidad con compras anteriores al registro de conteos.
- [ ] Verificar las dos revisiones en CI, incluido journey. Registrar los resultados por commit en la entrega del auditor.

## Sorpresas y descubrimientos

Una reserva y una descarga del mismo recibo pueden ocurrir bajo licencias distintas. El intento original y su recibo identifican la compra. El proveedor principal de TikTok permite escoger la región del proxy, sin garantizar el origen de cada publicación. La alternativa tampoco filtra por idioma.

## Registro de decisiones

- La 0413 de #961 separa la continuación del lote sellado y la ventana diaria. La 0414 conserva la firma original y permite una sola sucesora. El permiso actual debe mantener los usos permitidos y la firma anterior debe coincidir al reconstruirla con los derechos retirados.
- Con recibo se lee la compra original. Sin acuse de envío y con una reserva ambigua se contabiliza el máximo reservado y se conserva el hueco junto a las páginas recuperadas. Ningún reintento salta los límites del conector.
- TikTok usa la proporción observada en el idioma del plan para ordenar nuevas solicitudes de la misma revisión. Los empates conservan el orden aprobado. El país queda como etiqueta.
- Cada página diaria lleva el índice del término. El resumen usa el lote de importación y los registros guardados para separar nuevas y duplicadas. En lotes anteriores de término único se puede reconstruir el total a partir del libro de solicitudes y la importación. Si se desconoce el idioma de las filas se muestra una raya. Los lotes diarios antiguos sin atribución quedan fuera del desglose.

## Resultado y retrospectiva

Pruebas sintéticas con respuestas simuladas en `infrastructure/db/migrations/signal-mfp-connectors.integration.test.ts`, `source-discovery.test.ts` y `apps/studio/scripts/journey-source-history.test.tsx`. Para repetirlas, inicializar una base aislada con el esquema de CI en PostgreSQL 17, ejecutar con `node --import tsx --test` y comprobar también el inventario de publicación en `scripts/release/backup.test.mjs`. El inventario debe registrar ambas migraciones incluso cuando hay huecos de numeración. El cierre se documenta en PROGRESO.md, «Para el auditor · A.17». Sin proveedores reales ni cambios de entorno.

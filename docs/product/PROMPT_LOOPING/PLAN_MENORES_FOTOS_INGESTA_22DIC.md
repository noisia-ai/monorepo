# Seguimiento de fotos e ingesta diaria · 22 dic

## Progreso

- [x] Reproducir la reserva de una foto que ya se compró y cambió de cajas. Comparar el hash previo y el vigente en PostgreSQL.
- [x] Reproducir la asignación de cajas a una foto anterior y la selección de una franja demasiado delgada. Verificar el marco de presentación con Chromium sin red.
- [x] Reproducir seis cambios de vigencia sobre una pausa y el descarte de códigos de red.
- [x] Reproducir permisos EXECUTE explícitos y comprobar la migración 0405 en una base efímera.

## Sorpresas y descubrimientos

El sello puede cambiar sin sustituir el permiso diario. Retirar la pausa no basta si la nueva corrida tiene exactamente la misma ventana y la clave de negocio recupera la fila anterior. Los permisos por defecto de 0318 ya protegían una instalación nueva. La prueba de actualización concede primero los permisos en una transacción que revierte al terminar.

## Registro de decisiones

Usar el identificador de la pausa retirada al repetir esa misma ventana. Antes de enumerar el trabajo, el programador vuelve a consultar la autoridad con el mismo orden de candados que Continuar. Sólo se retiran pausas automáticas diarias. Un error SQL no equivale a perder autorización.

La consulta de cobertura asocia la clave del JPEG al hash de la escena completa. Para resolver borrador, revisión y publicación se exige esa misma clave. La reserva reconoce el hash original de la foto movida, sin usar sus cajas anteriores para renderizarla.

El horneado mide la luminancia de todas las cajas en el JPEG final y descarta la colocación si falla cualquiera. Una lámina se renderiza como un marco indivisible de 1920 por 1080. Cada caja se evalúa por la escala que admite en ambas dimensiones. Se coloca el marco una sola vez dentro de la que admite mayor escala. Repartirlo entre cajas separadas pondría texto sobre píxeles no medidos o duplicaría el contenido. El lector estrecho separa foto y texto.

## Resultado y retrospectiva

La prueba de reservas registra una sola llamada. El JPEG antiguo no obtiene cajas nuevas y la banda delgada pierde ante una caja con mayor escala útil. Se preservan las pausas válidas, se retiran las obsoletas y se conservan los códigos de red conocidos sin registrar mensajes. Para repetir, usar PostgreSQL 17 con pgvector y el entorno local aislado del workflow mfp-postgres. Ejecutar las pruebas de data-readers, continuous, connectors y source-engine. Desde apps/studio ejecutar con entorno vacío node --test --import tsx ../../scripts/journey/study-photos.test.mjs. Evidencia de CI en la entrega al auditor.

# Ensayo conjunto del 22 de diciembre

## Objetivo

Verificar con proveedores simulados la combinación de los PR antiguos y las pantallas actuales. La rama `codex/ensayo-conjunto-22dic` es desechable. El auditor integra cada cambio por su PR original. No publicar el ensayo, ejecutar migraciones locales ni acceder a los ambientes compartidos.

## Progreso

1. Verificados en develop #737, #722, #666, #675, #711, #713, #754 y #723. Rebasados sobre `217b44727` los seis pendientes #721, #605, #730, #712, #718 y #555.
2. En [#879](https://github.com/noisia-ai/monorepo/pull/879) se juntan esos seis en el orden indicado, #851, #852 y el seguimiento de estabilidad #878. La base ya incluye #855, #861, #862, #865 y #867.
3. Revisar en el último commit del ensayo `verify`, `migrated-schema` con sus cuatro suites, `container-smoke`, `gallery` y `journey`. En las trazas de PostgreSQL 17 buscar la comprobación del inventario al terminar 0402 y en el último archivo, y la validación de arranque tras aplicar el esquema. Confirmar ambas anchuras y motores en el recorrido.
4. Durante la integración comparar cada diez minutos los SHA de develop y las ramas abiertas. Resolver en las ramas propias los conflictos reproducidos. Anotar para el auditor los de otras ramas. Registrar SHA y resultados en la entrega local. Repetir la comprobación de archivos con `node scripts/production/reset-inventory.mjs` y la de nombres con `node scripts/release/variables.mjs`.

## Sorpresas y decisiones

- #873 reserva 0403. Las páginas de familias de #730 pasan sin cambios a 0404. Sus disparadores ya existían en 0271 y 0282. El inventario sólo debe reconocer la primera declaración.
- Cuando #605 y una migración se juntan, hay que incluir el archivo nuevo en el inventario ordenado de la misma revisión. Integrar #605 después de las migraciones permite regenerarlo una sola vez.
- #712 consume la previsualización de #711. #718 usa la navegación de Datos de #862 y la apertura de documento de #867. #555 mantiene también las pruebas de #723.
- La medición de cuadros de la galería se separa de las compilaciones paralelas. El recorrido espera el documento correcto y un editor hidratado sin aumentar los plazos.

## Resultado y retrospectiva

Se reprodujeron dos fallos de combinación antes de enviar el ensayo. Pasaron las 29 pruebas locales de arranque e inventario tras ajustar el corte. El estado de CI por SHA queda en el PR de ensayo y en la entrega del auditor. El ensayo antiguo #785 conserva comprobaciones de los siete tiempos y de ambos interruptores guardados que faltaban en el corte inicial. Revisar su equivalencia antes de cerrarlo.

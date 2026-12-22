# Fuentes tras aprobar un brief, 22 de diciembre

## Objetivo y reproducción

Una aprobación debe conservar el trabajo humano, sumar las búsquedas de Monid y dejar una razón visible al equipo si la preparación debe esperar. Probar con PostgreSQL desechable en los escenarios de signal-mfp-connectors y signal-mfp-source-locks, sin proveedores reales. Ejecutar typecheck, lint, pruebas del paquete y Studio journey sobre cada rama de develop. Sin despliegues ni fusiones.

## Progreso

- #863 reproduce y corrige el bloqueo durante el cambio de plan.
- En codex/fuentes-plan-existente se comprueban dos aprobaciones, el reloj de recuperación, un borrador, las cuentas y el perfil de marca.
- Después se verifica la aprobación manual desde el navegador, la categoría de #864 y las revisiones menores de #844, #850 y #860.

## Sorpresas y descubrimientos

El reloj sólo consultaba planes existentes. Un perfil ausente eliminaba incluso el contexto necesario para explicar el bloqueo. El bloqueo compartido del plan terminaba en exclusivo al retirarlo.

## Registro de decisiones

Resolver la concurrencia de #863 junto con la primera corrección porque cada nueva versión de Fuentes retira el plan anterior. Tomar el encargo, la sesión, el candado de preparación del espacio y las cuentas antes del plan. Reutilizar los originales de fuente y políticas, y enlazar versiones de consultas y espacios del plan con sus predecesores. Guardar la espera por revisión en el diario y volver a comprobar permisos durante la recuperación.

## Resultado y retrospectiva

PostgreSQL reprodujo 40P01 con conexiones independientes. Pasaron los tres caminos de concurrencia y los ocho casos nuevos de aprobación. La evidencia de cada entrega y el estado de CI se registran en PROGRESO.md para el auditor.

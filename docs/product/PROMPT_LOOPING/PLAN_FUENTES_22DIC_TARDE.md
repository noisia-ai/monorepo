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

## Revisión nocturna del 22 de diciembre

### Progreso

En #871 la prueba con sesiones independientes reprodujo el bloqueo entre la aprobación y la reserva de una corrida en cola. Ahora las dos operaciones terminan para los cuatro estados cerrables y para dos encargos de la misma marca. El GET del equipo responde aunque otra sesión retenga la edición. Se probaron además la aprobación manual inválida, el reintento fallido, el espacio de marca retirado y la renovación diaria de SentiOne. Los siguientes pasos son rebasar #864 y #873, probar la liquidación de una página tras una publicación humana y verificar el chat de #872 en WebKit móvil.

### Sorpresas y decisiones

La aprobación protege el cambio de estado con un savepoint. El bloqueo mutuo se ve en PostgreSQL y la aprobación devuelve éxito, aunque la corrida anterior siga pendiente. La prueba comprueba también el estado final. El orden común pasa por encargo, sesión, espacio, planes de Fuentes, corridas cerrables, cuentas y plan de adquisición. La recuperación omite las cuentas ocupadas sin interpretar una selección parcial como autorización. El intento fallido se anota después del rollback.

Los eventos de revisión sólo se pueden firmar sobre un borrador. Para la renovación diaria se sigue la cadena de copias idénticas del servicio hasta el evento original. Se conserva la pausa de la consulta humana cuando hace falta una entrada activa para Monid. El panel sólo lee y explica al equipo las colecciones que requieren corrección.

### Resultado y retrospectiva

Pasaron los 25 casos de conectores y la prueba con conexiones independientes en PostgreSQL desechable. La tabla de evidencia de cada PR se mantiene en PROGRESO.md, sección «Para el auditor · revisión Fuentes 22-dic noche». No se habilitan conectores ni se programan despliegues.

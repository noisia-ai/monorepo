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

## Segundo hito y entrega de Fuentes

- En #872 el recorrido de edición manual exige la revisión 3 y comprueba el chat antes de permitir que llegue la actualización de la página. Pasó en Chromium y WebKit con ambos idiomas y anchos.
- En #864 se repite la resolución de la categoría aunque el plan no cambie. La prueba sin industria y la de industria añadida después pasan en PostgreSQL.
- En codex/fuentes-menores se probó el respaldo en Studio con el actor interno sin organización, la recuperación de un intento, el cambio de plan en envío e importación, la cancelación sin cuenta, la limpieza y el aislamiento del actor. La autorización del sello impedía importar una página que ya se había enviado. La migración 0403 permite terminar la página con recibo, actor y consulta originales y conserva los controles de vigencia. También guarda los fallos de borrado para limitar los avisos.
- El reloj de Fuentes y los reintentos conservan el control de gasto. Si el resultado es incierto y falta una referencia recuperable, la persona sólo puede cerrar la corrida. La cola de borrado espera de cinco minutos a un día según los fallos de cada objeto.
- La migración pasó desde cero con 365 migraciones, al igual que los 22 casos de conectores, la concurrencia, el motor incremental y el respaldo real con datos sintéticos. El hito independiente de retención y medición se trabaja en codex/brief-menores. Consultar la sección «Fuentes 22-dic tarde» en PROGRESO.md para los controles remotos.

## Integración con la ingesta diaria

Mientras se validaba el cambio, develop incorporó #847. Las ramas se rebasaron sobre ba8138821. Se mantienen los diccionarios de ingesta y Fuentes, y las reglas de autorización de la ingesta diaria. La sustitución completa del sello rompió dos importaciones diarias con 23514. Por eso 0403 modifica sólo el predicado del plan y comprueba la presencia del control de 0399. Pasaron las 24 pruebas de ingesta continua y las 22 de conectores. Con el encargo bloqueado por la aprobación, el recolector diario ocupaba la cuenta y la prueba obtuvo 55P03. El recolector ahora toma primero el encargo y luego la cuenta. La misma prueba pasó con dos sesiones y una conexión de observación.

## Revisión nocturna del 22 de diciembre

### Progreso

En #871 la prueba con sesiones independientes reprodujo el bloqueo entre la aprobación y la reserva de una corrida en cola. Ahora las dos operaciones terminan para los cuatro estados cerrables y para dos encargos de la misma marca. El GET del equipo responde aunque otra sesión retenga la edición. Se probaron además la aprobación manual inválida, el reintento fallido, el espacio de marca retirado y la renovación diaria de SentiOne. Se rebasaron #864 y #873 con la corrección del orden de bloqueo. La revisión de #872 incluye el chat en WebKit móvil.

### Sorpresas y decisiones

La aprobación protege el cambio de estado con un savepoint. El bloqueo mutuo se ve en PostgreSQL y la aprobación devuelve éxito, aunque la corrida anterior siga pendiente. La prueba comprueba también el estado final. El orden común pasa por encargo, sesión, espacio, planes de Fuentes, corridas cerrables, cuentas y plan de adquisición. La recuperación omite las cuentas ocupadas sin interpretar una selección parcial como autorización. El intento fallido se anota después del rollback.

Los eventos de revisión sólo se pueden firmar sobre un borrador. Para la renovación diaria se sigue la cadena de copias idénticas del servicio hasta el evento original. Se conserva la pausa de la consulta humana cuando hace falta una entrada activa para Monid. El panel sólo lee y explica al equipo las colecciones que requieren corrección.

### Resultado y retrospectiva

Pasaron los 25 casos de conectores y la prueba con conexiones independientes en PostgreSQL desechable. La tabla de evidencia de cada PR se mantiene en PROGRESO.md, sección «Para el auditor · revisión Fuentes 22-dic noche». No se habilitan conectores ni se programan despliegues.

En #873 el ensayo con publicación humana falló al buscar el lote de importación. La liquidación y el sello de 0403 verifican que el intento de esa página salió a más tardar al retirarse el plan, con la conexión, la consulta y la corrida originales. Se mantuvieron las restricciones de acceso y las comprobaciones de vigencia. Pasaron los casos de sustitución por una persona y por Fuentes durante el envío y la importación. El caso con envío un microsegundo después del retiro quedó rechazado. La base desechable instaló 366 migraciones, incluidas 0403 y 0405. Aplicar la migración antes del worker.

# Del alta a las fuentes

## Alcance y progreso

La base es el diario privado de alta del hito 1 y la cola de conectores. No se requiere otra migración. El agente interviene en el alta con Sonnet 5.5. El servidor valida propuestas estructuradas y ejecuta las decisiones de la persona. En paralelo, el equipo sigue pudiendo editar directamente el brief.

- Hito 2 implementado para el primer encargo vinculado al alta con diario. La conversación propone con una fuente web devuelta o un archivo de llamada autorizado. El cliente propone en la revisión compartida. El equipo acepta, descarta o edita. La vista está en `/brief-review/[engagementId]`, con enlace desde el editor. Se necesita sesión y el destinatario debe tener acceso a esa marca.
- Hito 3 implementado en la misma transacción de aprobación. Requiere también `NOISIA_AGENT_SOURCES_ENABLED` y `NOISIA_CONNECTORS_ENABLED`. El tráfico sólo se puede encolar con `NOISIA_CONNECTOR_TRAFFIC_ENABLED`. Todos nacen apagados. La propuesta de alta de Sonnet 5.5 se valida en el catálogo. La construcción de consultas a partir de identidades persistidas es determinista y no añade una llamada pagada.

## Decisiones

- Se necesitan `NOISIA_AGENT_ENABLED`, `NOISIA_AGENT_TOOLS_ENABLED` y `NOISIA_AGENT_BRIEF_ENABLED`. Todas están apagadas por omisión. Cambiar el catálogo cambia la huella de la sesión remota. Usar conversaciones nuevas al activarlo. El paso de propuesta vive en el presupuesto del turno que ya tiene reserva y recibo. Revisar o compartir localmente no hace ninguna llamada pagada.
- La propuesta nunca cambia una revisión. El diario guarda el estado en `sharedBrief`, separado de los turnos. El cierre remoto conserva ese estado. El bloqueo de la revisión es el mismo que usa el editor. Si se adelanta otra persona, el equipo puede descartar o volver a editar el cambio sobre la versión actual.
- Compartir fija únicamente respuestas públicas con autoría humana. El enlace lleva el secreto en el fragmento, caduca a los 30 días y se comprueba por sesión, organización, marca, destinatario y concesión vigente. Al revocar se quitan sus propuestas pendientes. El servidor deniega la siguiente acción, la pantalla revisa al recuperar visibilidad y cada 30 segundos. La revocación no recupera copias que la persona haya hecho antes.
- No se manda la conversación al navegador cliente. La página se sirve dinámica y sin contenido del brief hasta validar la acción. Una persona con rol de lectura no puede enviar cambios. La aprobación del brief sigue en el editor del equipo.

## Sorpresas y verificación

El control de roles de db detectó una segunda lista local. Se reutiliza `BRAND_CLIENT_ROLES_V1`. La prueba de rutas exige proteger también la página fuera de marca. En PostgreSQL 17 de CI el ensayo parte de las identidades de prueba, vincula el alta al encargo y comprueba el aislamiento del diario y los cambios de revisión.

Desde `apps/studio` ejecutar `node --import tsx ../../scripts/studio-brief-browser.mjs`. Usa la pantalla y los comandos reales, actores y almacenamiento en memoria, y bloquea la red externa. Recorre escritorio y móvil en Chromium y WebKit. Las pruebas de `src/lib/agent-tools` ejercitan concurrencia, acceso retirado, doble envío e identidad del origen.

## Resultado y retrospectiva

El recorrido local de revisión funciona a 375, 390 y 1440 px. Falta probar con identidad alojada y una sesión remota en un ambiente autorizado. La vista se limita al encargo vinculado al alta con agente. El editor de encargos anteriores sigue disponible.

## Hito 3 · De la revisión aprobada a la captura

### Progreso
La aprobación se confirma primero. La preparación abre otra transacción, vuelve a bloquear el encargo y comprueba el actor, sus permisos, la marca, el espacio y la revisión. Ante un error revierte sólo esa preparación y hace un reintento. El aviso de pendiente no contiene material. Repetir la misma aprobación permite recuperar una preparación pendiente.

### Sorpresas y decisiones
- Un plan sin fuente autorizada permite preparar espacios y mostrar las consultas de CSV. No inventamos licencias, cuentas o proyectos. Al dar de alta una fuente gobernada el mismo operador puede completar la preparación pendiente sin aprobar de nuevo.
- Con una fuente inequívoca y sin consultas vigentes, se crea una versión por espacio en un borrador propio. Se derivan frases literales de la identidad, con OR y hasta 500 caracteres. Se registran la revisión del brief en `origin_reference_id`, el operador y la decisión de revisión antes de promover. Se conservan los borradores y consultas de operadores. Para la primera ventana se toman siete fechas civiles del espacio. La frecuencia es manual.
- La aprobación nunca otorga derechos de descarga. La captura automática necesita permiso de proceso, datos gobernados, cobertura, autorización para la versión y el actor, vigencia, tarifa y ambos interruptores. En otro caso se ofrece CSV.

### Resultado y retrospectiva
La prueba en PostgreSQL de CI fuerza dos fallos después de aprobar, recupera la preparación tras declarar derechos, verifica tres versiones sin duplicados y ejecuta una importación con clasificador simulado. El ensayo no contacta proveedores. Queda fuera la provisión externa de cuentas.

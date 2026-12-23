# Propuestas al brief por chat

Objetivo. El destinatario autorizado de una revisión solicita un cambio público y confirma la propuesta redactada por Cliente. Sólo el equipo puede escribir una nueva revisión.

## Progreso
En codex/propuestas-brief-chat desde develop, tras #870 y #876. Seis pruebas fallaron en la primera ejecución de brief-session, reviews, client-reading, platform y review-pages con el contrato nuevo. Repetir desde apps/studio con node --test --import tsx src/lib/agent-tools/{brief-session,reviews,client-reading,platform}.test.ts src/lib/review-pages.test.ts.

## Sorpresas y descubrimientos
La herramienta figuraba en el perfil pero el texto pedía sólo lecturas y el servidor las imponía. El flujo manual existente aceptaba propuestas sobre una revisión antigua y no ponía límite por enlace.

## Registro de decisiones
Usar el bloqueo de reviewManagedBrief y el diario existente, una vista previa por enlace, cinco propuestas abiertas entre formulario y chat. Conservar la copia compartida después de una decisión. Una nueva revisión requiere un enlace actualizado para proponer. El auditor publica el perfil.

## Resultado y retrospectiva
Las 63 pruebas del contrato, la confirmación y la revisión pasan. El cliente sólo confirma una vista previa preparada por el servidor, con un motivo literal, y la decisión queda restringida al destinatario del mismo enlace. Los destinatarios de sólo lectura conservan su acceso a la revisión. El recorrido de CI comprueba el aviso del equipo y el paso de la revisión 7 a la 8.

La verificación de 0403 bloqueaba el arranque del recorrido al buscar un predicado que ya no figura en la migración. Tras la integración de #920 se retiró la corrección duplicada de las dos ramas. Se conserva el verificador de develop sin modificar el SQL.

La galería fallaba al montar el brief sin la consulta del aviso. La prueba aislada ahora comprueba el enlace del equipo y su ausencia para el cliente en los tres tamaños. Los ocho controles de CI pasaron antes del rebase sobre 92b136342, que incluye #902 y #920. Repetir los ocho en el nuevo commit.

Pasaron 94 pruebas de regresión y 5 de integración PostgreSQL. El recorrido local acotado a la propuesta, con PostgreSQL, Redis, el perfil simulado y el navegador real, pasó en Chromium y WebKit a 1440 y 390. Detectó que una pestaña abierta tardaba 30 segundos en mostrar la decisión. Ahora se comprueba cada 4 segundos mientras hay propuestas pendientes, sin solapar peticiones. Se valida también tras recargar. El recorrido completo se ejecuta en CI.

## Revisión del auditor del 23 de diciembre
Rebase sobre 4b87cb20d, con #914 y el verificador de #920. El aviso de la página consulta sólo el conteo de propuestas del cliente en una sentencia de lectura de la marca y el encargo. La confirmación y las decisiones mantienen los bloqueos del flujo de escritura. Un 403 se presenta como revisión no disponible. Se conservan las últimas mil decisiones del diario en conjunto y sólo se proyectan las del enlace vigente, sin su identificador.

Pasaron cinco pruebas de PostgreSQL local, 95 pruebas de contratos y las seis vistas del brief, incluido el acceso denegado. El registro externo conserva los resultados y los enlaces a CI.

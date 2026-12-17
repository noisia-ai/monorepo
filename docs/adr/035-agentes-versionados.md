# ADR 035 · Agentes de Noisia en Claude Platform

Decisión del 17 de diciembre de 2026. Sustituye las partes de la ADR 034 relativas a un único agente remoto, herramientas inyectadas por sesión y almacenamiento. Conserva su interfaz, permisos, derechos de datos, recibos y entregas por versión.

## Selección y mínimo privilegio

La persona conversa con Noisia. Studio conoce la pantalla, la audiencia y el envío humano, así que selecciona directamente el perfil. El alta empieza antes de que exista una marca. Fuentes prepara la captura desde el brief aprobado. Analista propone una lectura y Studio calcula las cifras. Estudio prepara, cotiza, corrige y comparte. Cliente tiene una definición independiente y sólo obtiene lecturas autorizadas o propuestas para el brief concedido. El servidor vuelve a comprobar el actor y la capacidad en cada llamada. Al cambiar de tarea se transmiten referencias autorizadas, nunca el historial completo de otro perfil.

Sonnet 5.5 conversa y propone motivos. Estudio llama directamente a escribir sobre la estimación vigente de la edición. El servicio de composición ya reserva el gasto, invoca al modelo de escritura y genera un recibo. Delegar antes de verificar esa reserva duplicaría el costo y permitiría que el redactor reemplazara su propia cotización. El perfil Redactor se conserva versionado e inactivo. Los hilos secundarios se rechazan. Sonnet 4.6 sigue siendo el único juez. El evaluador de outcomes tiene contexto independiente, pero la documentación local no identifica ni permite fijar su modelo. Queda apagado.

## Publicación de configuraciones

La fuente revisable está en `infrastructure/claude-platform`. Cada encabezado es JSON válido como YAML y el cuerpo contiene las instrucciones estables. `scripts/claude-platform/apply.sh` invoca `ant apply --dry-run` sobre la lista cerrada de recursos con ant 2.18 o posterior. El auditor revisa una configuración cloud aislada, cinco habilidades y seis agentes, incluido el perfil inactivo de Redactor. Sólo el auditor autorizado ejecuta `scripts/claude-platform/apply.sh --yes` y conserva el `claude-lock.json` generado en ese directorio. No inventar un lock ni usar prune. Comprobar que Estudio no tenga delegaciones ni workflows activos.

Redactor se mantiene en el inventario para evaluar su habilidad de forma aislada. Permanece inactivo en Studio. Estudio escribe directamente sin `multiagent`. Sus versiones se pueden publicar y revertir por separado.

Studio lee las parejas `NOISIA_AGENT_<PERFIL>_ID` y `NOISIA_AGENT_<PERFIL>_VERSION`, con ALTA, FUENTES, ANALISTA, ESTUDIO, REDACTOR y CLIENTE, más `NOISIA_AGENT_ENVIRONMENT_ID` y `NOISIA_AGENT_BUDGET_CENTS`. Esto permite promover y revertir versiones sin mezclar identificadores de cuentas ni depender de archivos en la imagen. Cambiar agente o versión cambia la identidad de sesión. La API de creación sólo acepta mensajes de usuario u outcomes como eventos iniciales. Enviar el primer mensaje de usuario con el contexto dinámico separado de la definición. Nunca promover el mensaje humano a instrucciones del sistema. Las operaciones asíncronas conservan el tope y la pausa.

## Aislamiento, continuidad y memoria

La base conserva autoridad sobre marca, brief, revisiones, evidencia y publicaciones. Una memoria de equipo por marca conserva preferencias y vocabulario. Proteger sus escrituras también frente al acceso por archivos y bash. El contenedor sólo puede devolver agregados validados por el servidor. El cliente no recibe habilidades internas, memoria ni contenedor con herramientas. Archivar la memoria al dar de baja la marca.

Persistir cada evento antes de ejecutar, y su resultado antes del acuse. Tratar los resultados inciertos como reservados y reconciliar desde el historial. Rechazar herramientas de hilos secundarios. El webhook firmado comunica cambios de estado. Un evento de inactividad por sí solo no demuestra que una publicación exista.

## Prosa y tarjetas verificadas · 17 de diciembre

El cierre del turno es texto. Un cierre antiguo durante la transición aporta como máximo su mensaje. El servidor descarta su estado y nunca gasta otro envío para reparar el formato. La pregunta final sólo determina si el alta sigue esperando una pista. Una respuesta no ejecuta operaciones.

En el equipo se separan la prosa, los pasos y las tarjetas que genera el servidor. Una tarjeta válida sobrevive si se omite el texto por contener importes o identificadores. El estudio conserva hasta cinco tarjetas anteriores del turno. El fragmento del enlace se entrega fuera del texto.

Para el cliente el riesgo incluye cifras en palabras, citas implícitas y paráfrasis falsas. Se admiten introducciones editoriales completas o una línea íntegra que el servidor coteja con la página recién leída. Si el agente agrega otra afirmación se sustituye toda la introducción. Los hechos vienen del lector tipado o de la página publicada autorizada en ese momento. Es deliberadamente más restrictivo con la voz del cliente. El modelo no recibe permiso para atribuir una cita por haber devuelto un número válido. No se hidrata el cierre original.

## Una petición humana por operación · 17 de diciembre

El agente propone una operación tipada. El servidor revalida actor, capacidad, organización, marca, espacio, encargo y revisión. Para los cambios sensibles interpreta una vez la petición en una llamada aislada y sin herramientas. Sólo incluye el texto humano actual, la clase de paso ofrecido y el número de la revisión visible. No envía historial, propuesta del agente, archivos, ejemplos de la marca ni memoria. Una clasificación ausente, dudosa o fuera del esquema impide la operación. La clasificación es probabilística y requiere evaluar negaciones, lenguaje indirecto y ambigüedad en cada idioma antes de promover versiones.

El servidor exige coincidencia de acción y destino, texto literal para la corrección, revisión verificada para publicar y dirección humana única para compartir. Sólo conserva como referencia anterior el resumen criptográfico del último destinatario humano utilizado con éxito. Una petición combinada comparte después de publicar esa misma revisión. Un turno de reanudación no concede facultades nuevas. Una estimación interna se recalcula y se vincula al plan antes de guardar la reserva. Una entrega incierta conserva la reserva.

El presupuesto configurado se divide dentro del mismo límite. El equipo reserva un cuarto redondeado hacia arriba para interpretar peticiones, con mínimo de tres centavos. Analista y Estudio rechazan la configuración antes de abrir sesión si no caben una revisión y un centavo de conversación (mínimo total de cuatro). Se descuentan los tokens efectivamente comunicados y se registra un recibo separado. Sólo el envío de continuar amplía el límite. El cliente carece de revisor, memoria y herramientas de cambio.

Una pausa del servicio de redacción guarda la operación pedida. El botón Continuar envía sólo una referencia derivada de la sesión, el turno y la oferta. El servidor vuelve a comprobar la capacidad, la versión, la evidencia y la estimación. Retoma la misma sección mediante una reserva con control de concurrencia, sin consultar al orquestador ni tomar una nueva petición del navegador. La pausa del presupuesto de conversación sigue una ruta distinta.

## Análisis libre y salida comprobable · 17 de diciembre

En las sesiones de Analista y Estudio con archivo adjunto, el agente puede ejecutar un comando arbitrario de análisis en el entorno remoto aislado. Se comprueban las restricciones de red, hosts, MCP y gestores de paquetes antes de subir el archivo. La memoria montada es de sólo lectura. Studio nunca ejecuta el comando. Las salidas del terminal y la prosa libre de una sesión con archivo se descartan.

El archivo sintético o anonimizado admite hasta 256 000 bytes y 5 000 respuestas. Se acepta una columna `score`, varias preguntas `q1` a `q12` con enteros entre 0 y 10 o una tabla `group,count` de grupos A a Z. Sin etiquetas libres. En la carpeta de salida del contenedor se espera respectivamente `summary.json`, `survey.json` o `table.json`. Sólo `archivo__incorporar` lee el archivo esperado en la sesión actual. Rechaza duplicados, claves adicionales, tamaños fuera de límite y resultados distintos de los que el servidor calcula con la entrada. Devuelve el cálculo local. Para admitir otro resultado hay que añadir su esquema, su comprobación independiente y su presentación.

La libertad de cálculo no amplía el catálogo de salidas publicables. Los grupos pequeños pueden seguir siendo sensibles aunque estén codificados. Se reservan para el equipo autorizado y no se publican automáticamente. El ciclo de limpieza sigue el del archivo de sesión, incluido el registro de una subida sin sesión.

## Retención del consumo

El outbox conserva todos los eventos de corridas sin terminar, incluidas las pausadas, aunque ya se hayan entregado. Al reanudar, el disparador resta los cargos ya asentados para calcular el siguiente incremento. Podar esas filas duplicaría consumo. El envío exitoso sólo marca la entrega. El primer cargo positivo de un paso de estudio lleva su estimado, mientras que una pausa sin gasto queda registrada sin estimado. Una corrida sin persona se identifica por su función, por ejemplo `system:fuentes`. Si falta configuración de entrega, el worker lo registra al arrancar y conserva la cola.

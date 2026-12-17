# ADR 035 · Agentes de Noisia en Claude Platform

Decisión del 17 de diciembre de 2026. Sustituye las partes de la ADR 034 relativas a un único agente remoto, herramientas inyectadas por sesión y almacenamiento. Conserva su interfaz, permisos, derechos de datos, recibos y entregas por versión.

## Selección y mínimo privilegio

La persona conversa con Noisia. Studio conoce la pantalla, la audiencia y el envío humano, así que selecciona directamente el perfil. El alta empieza antes de que exista una marca. Fuentes prepara la captura desde el brief aprobado. Analista propone una lectura y Studio calcula las cifras. Estudio prepara, cotiza, corrige y comparte. Cliente tiene una definición independiente y sólo obtiene lecturas autorizadas o propuestas para el brief concedido. El servidor vuelve a comprobar el actor y la capacidad en cada llamada. Al cambiar de tarea se transmiten referencias autorizadas, nunca el historial completo de otro perfil.

Sonnet 5.5 conversa y propone motivos. Estudio llama directamente a escribir sobre la estimación vigente de la edición. El servicio de composición ya reserva el gasto, invoca al modelo de escritura y genera un recibo. Delegar antes de verificar esa reserva duplicaría el costo y permitiría que el redactor reemplazara su propia cotización. El perfil Redactor se conserva versionado e inactivo. Los hilos secundarios se rechazan. Sonnet 4.6 sigue siendo el único juez. El evaluador de outcomes tiene contexto independiente, pero la documentación local no identifica ni permite fijar su modelo. Queda apagado.

## Publicación de configuraciones

La fuente revisable está en `infrastructure/claude-platform`. Cada encabezado es JSON válido como YAML y el cuerpo contiene las instrucciones estables. `scripts/claude-platform/apply.sh` invoca `ant apply --dry-run` sobre la lista cerrada de recursos con ant 2.18 o posterior. El auditor revisa una configuración cloud aislada, cinco habilidades y seis agentes, incluido Redactor antes de Estudio. Sólo el auditor autorizado ejecuta `scripts/claude-platform/apply.sh --yes` y conserva el `claude-lock.json` generado en ese directorio. No inventar un lock ni usar prune. Comprobar que Estudio no tenga delegaciones ni workflows activos.

Al volver a aplicar Redactor, publicar también una versión de Estudio y actualizar juntas `NOISIA_AGENT_REDACTOR_VERSION` y `NOISIA_AGENT_ESTUDIO_VERSION`, incluso al revertir. Comprobar la pareja en el lock antes de moverla.

Studio lee las parejas `NOISIA_AGENT_<PERFIL>_ID` y `NOISIA_AGENT_<PERFIL>_VERSION`, con ALTA, FUENTES, ANALISTA, ESTUDIO, REDACTOR y CLIENTE, más `NOISIA_AGENT_ENVIRONMENT_ID` y `NOISIA_AGENT_BUDGET_CENTS`. Esto permite promover y revertir versiones sin mezclar identificadores de cuentas ni depender de archivos en la imagen. Cambiar agente o versión cambia la identidad de sesión. La API de creación sólo acepta mensajes de usuario u outcomes como eventos iniciales. Enviar el primer mensaje de usuario con el contexto dinámico separado de la definición. Nunca promover el mensaje humano a instrucciones del sistema. Las operaciones asíncronas conservan el tope y la pausa.

## Aislamiento, continuidad y memoria

La base conserva autoridad sobre marca, brief, revisiones, evidencia y publicaciones. Una memoria de equipo por marca conserva preferencias y vocabulario. Proteger sus escrituras también frente al acceso por archivos y bash. El contenedor sólo puede devolver agregados validados por el servidor. El cliente no recibe habilidades internas, memoria ni contenedor con herramientas. Archivar la memoria al dar de baja la marca.

Persistir cada evento antes de ejecutar, y su resultado antes del acuse. Tratar los resultados inciertos como reservados y reconciliar desde el historial. Rechazar herramientas de hilos secundarios. El webhook firmado comunica cambios de estado. Un evento de inactividad por sí solo no demuestra que una publicación exista.

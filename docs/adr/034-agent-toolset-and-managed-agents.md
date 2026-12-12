# ADR 034 · Herramientas compartidas y Claude Managed Agents

12 de diciembre de 2026 · Decisión de diseño para el alta. Integración pendiente. El [catálogo 82](../product/82_NOISIA_AGENT_TOOLS.md) define las operaciones, permisos y evaluaciones.

## Decisión

Usar Claude Managed Agents para orquestar el alta. Studio conserva la autoridad sobre personas, material, dinero y cambios de producto. Un solo registro versionado de herramientas sirve al alta, a Insights y al estudio. Cada sesión conoce únicamente las operaciones permitidas para su tarea y su actor. Fuentes queda reservado para NOI-162.

El [plan de R18](../product/PROMPT_LOOPING/PLAN_R18_ALTA_CONVERSACIONAL.md) describe el chat. En el corte `9a29ec02`, `apps/studio/src/lib/onboarding/script.ts:19` ofrece dos formularios y `apps/studio/src/lib/onboarding/conversation-service.ts:121` avanza por guion. Sigue siendo la ruta de respaldo. Se sustituye la propuesta H4 de orquestar turnos con sondeo en Studio por un servicio de sesión que recibe eventos, ejecuta herramientas propias y transmite una proyección por SSE. Los manejadores son funciones de dominio compartidas con las rutas actuales. El modelo carece de credenciales de base, cookies, rutas arbitrarias y acceso a secretos.

El fundador decidió borrar la sesión remota al cerrar cada alta y comparar Haiku, Sonnet y Opus antes de fijar el modelo del alta. Sonnet 5.5 es candidato permitido en esa comparación. Esta decisión se limita al alta. Siguen vigentes Sonnet 4.6 para juicio del motor, [ADR 015](015-signal-semantic-cascade-and-topic-contracts.md), [032](032-workspace-native-monitoring-and-insights.md) y [033](033-listening-and-studies-on-shared-corpus.md). La prueba comparativa requiere adaptar primero los recibos y precios que hoy suponen Sonnet 4.6. No se cambian aquí modelos, tarifas ni datos.

## Qué se comparte

Una conversación de producto puede tener varias sesiones remotas. Al compartir una versión del brief, el cliente sigue en el mismo hilo visible con su propia proyección y contexto remoto nuevo. No hereda el historial privado del equipo. El servidor reconstruye el contexto desde la revisión autorizada. Si cambian los derechos, corta el flujo, invalida referencias y reduce o vuelve a construir el contexto antes de otro turno. Revocar al invitado invalida también sus lecturas históricas y derivados. La transcripción sólo acompaña a quien tiene derecho sobre ella.

El alta actual comprueba equipo en `apps/studio/src/lib/onboarding/onboarding-api.ts:24`. La capacidad de editar un brief compartido requiere una concesión específica sobre marca, encargo y revisión. No se infiere de un correo ni de tener el enlace. Sólo un alta que ya tenga el permiso del producto puede crear una marca. Compartir el brief nunca concede el alta, permisos de equipo ni acceso a la sesión original.

## Ciclo de una operación

1. Autenticar en Studio y comprobar en base estado activo, tipo, rol, organización, marca o alcance previo al alta, encargo y capacidad. Vincular el actor y el idioma a la sesión. Crear una sesión con versión de agente, modelo, entorno mínimo, presupuesto y registro permitido. La [beta](https://platform.claude.com/docs/en/managed-agents/overview) documenta `managed-agents-2026-04-01`. Fijar versión del SDK y comprobarla en la prueba de integración.
2. Una acción humana se registra con secuencia e idempotencia. Sólo se envían a Claude los datos mínimos autorizados. Material y páginas son datos sin autoridad. Deshabilitar shell, editor, red general, herramientas externas y memoria compartida. Configurar `type: "custom"` para operaciones propias y, sólo para investigación aislada, `agent_toolset_20260401` con `web_search` restringida y el resto deshabilitado. Ver [herramientas](https://platform.claude.com/docs/en/managed-agents/tools) y [dominios](https://platform.claude.com/docs/en/managed-agents/tools-web-restrictions).
3. Recibir `agent.custom_tool_use` y registrar su identidad antes de ejecutar. Validar nombre, versión, esquema, referencias, derechos vigentes y presupuesto. Revisar `evaluated_permission`. Con `ask` la respuesta `user.tool_confirmation` procede únicamente de un envío humano vinculado al contenido y destinatario exactos. Si falta ese envío, devolver a la interfaz el borrador listo para enviar. Jamás convertir un texto del modelo o del material en consentimiento. Para lecturas y borradores autorizados, resolver sin interacción extra.
4. Reservar la operación de forma atómica. Revalidar la revisión y el alcance dentro de la escritura. Guardar efecto, recibo y evento de salida en la misma transacción local cuando sea posible. Para correo o proveedor, usar una bandeja de salida persistente, clave externa estable y conciliación. Una entrega incierta se investiga antes de repetirla. Reproyectar incluso los resultados recuperados de caché.
5. Responder con `user.custom_tool_result` y `custom_tool_use_id` del evento original. Un uso permitido puede contestarse en cuanto llega. En `session.status_idle` distinguir `stop_reason.type`. Con `requires_action` resolver las llamadas pendientes por identidad, con `end_turn` esperar el siguiente mensaje y con `budget_reached` pausar. Un turno puede producir varias llamadas. Serializar escrituras sobre una misma ficha. Una desconexión del navegador no cancela ni duplica trabajo.
6. En la reconexión al proveedor abrir primero el flujo y recuperar el historial faltante, deduplicar por evento y reconstruir acciones pendientes. En el navegador reanudar desde la secuencia local. El texto parcial es efímero y nunca ejecuta herramientas. Ver [eventos y recuperación](https://platform.claude.com/docs/en/managed-agents/events-and-streaming).

## Un entregable por versión

El agente de estudio consulta el precedente editorial permitido y sus correcciones antes de componer y tras renderizar. El contrato versionado de 82 separa datos, redacción, fuentes y fragmentos del código del constructor. Un renderizador fijado a una versión del kit produce el HTML que sirve Studio y del que salen los derivados. Reutilizar el exportador del [PR #414](https://github.com/noisia-ai/monorepo/pull/414) cuando esté disponible. Las comprobaciones automáticas y la comparación editorial quedan registradas por separado. No publicar una revisión diferente de la enviada.

## Persistencia y cierre

La 0311, `infrastructure/db/migrations/0311_brand_onboarding_conversations.sql:21` y `:49`, conserva conversación, ficha y seis tipos de evento. No tiene una columna para la sesión del proveedor ni cubre participantes, revisiones compartidas o entregas pendientes. Hace falta persistencia aditiva privada para vínculos por audiencia, intentos, deduplicación de eventos remotos, recibos, envíos y borrados pendientes. El registro visible se reconstruye con los tipos de 0311. Un cliente nunca descarga el registro interno para filtrarlo en el navegador.

Al completar o descartar el alta, cerrar nuevas operaciones y marcar cada sesión remota para borrado duradero. Si sigue corriendo, emitir `user.interrupt` por separado y esperar estado eliminable. Borrar, verificar ausencia con la misma cuenta y guardar fecha, resultado y correlación interna mínima. Si falla, reintentar con espera creciente y alertar al operador. Limpiar por separado archivos subidos al proveedor y recursos temporales. Archivar conserva el historial. No reabrir una sesión pendiente de borrado. Retener localmente sólo lo permitido por el contrato y los derechos de cada material. Ver [operaciones de sesión](https://platform.claude.com/docs/en/managed-agents/session-operations) y [supervisión](https://platform.claude.com/docs/en/managed-agents/secure-deployment-monitoring).

Managed Agents conserva historial y no ofrece ZDR ni cobertura HIPAA para estas sesiones según la [descripción de la plataforma](https://platform.claude.com/docs/en/managed-agents/overview). Si el contrato exige retención cero, mantener el material fuera del servicio. Dar acceso al formulario actual. Borrar al cierre no sustituye ese requisito.

## Dinero y continuidad

El costo se estima con la tarifa vigente versionada por modelo, tokens, tiempo y búsqueda. Guardar consumo del proveedor y de herramientas propias por separado, en microdólares, sin cobrar dos veces conceptos incluidos. Consultar [modelos](https://platform.claude.com/docs/en/about-claude/models/overview) y [precios](https://platform.claude.com/docs/en/about-claude/pricing) al implementar. Toda acción pagada tiene reserva previa y recibo. Una estimación caduca si cambia la entrada, la tarifa o el alcance.

En [presupuestos de sesión](https://platform.claude.com/docs/en/managed-agents/budgets), `budget.max_list_cost.amount` representa centavos enteros como cadena y `currency` es USD. Convertir hacia abajo tras apartar saldo para la petición en curso y los consumos externos. Sin margen suficiente, pausar antes de iniciar. La plataforma comprueba entre solicitudes y puede exceder el valor en la última. El límite propio también controla el trabajo local y las reservas concurrentes. Al pausar, «Continuar» del operador autorizado concede el siguiente tramo dentro de la política. Actualizar el presupuesto acumulado a un valor válido mayor que el consumo reanuda la sesión. No reenviar el mensaje inicial ni quitar el límite. El cliente ve un estado neutro, sin importes ni facultad de gasto.

## Alternativas y prueba de viabilidad

| Opción | Consecuencia |
|---|---|
| Guion actual | Previsible y útil como respaldo. No elige el siguiente trabajo por la evidencia que falta. |
| Messages y Tool Runner | Obliga a mantener el ciclo, la recuperación tras cortes, las pausas y la persistencia de cada turno. |
| Agent SDK | Requiere ejecutar y aislar procesos prolongados y controlar su ciclo de vida. |
| Managed Agents | Delega ese ciclo. Asumimos una API beta, retención remota y conciliación de eventos con el producto. |

Tras el 18 de diciembre, probar con material ficticio y dos herramientas, `material.leer` y `marca.proponer_valores`. Primero simular eventos, desconexión, edición concurrente y presupuesto. En un ensayo posterior instrumentado, comprobar nombres reales de eventos de búsqueda, deltas de texto y su configuración, reanudación, permisos, límite efectivo y borrado. Hasta verificar los deltas, mostrar pasos y mensajes completos. Exigir que una repetición dé un solo efecto, que el cliente no vea datos privados ni en SSE ni en errores y que la revocación impida la siguiente acción. Si la beta no permite aislar herramientas o borrar la historia, desactivar el agente con el interruptor del producto y seguir con el formulario. El experimento de modelos queda descrito en 82. Este ADR no ejecuta el ensayo.

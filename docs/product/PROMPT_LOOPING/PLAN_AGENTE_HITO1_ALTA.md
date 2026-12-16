# Alta de marca con el asistente de Noisia

## Objetivo y límites

Un nombre público basta para empezar. Studio conserva la autoridad, la ficha, las correcciones y el gasto. Sólo el equipo con permiso de alta usa esta conversación. El registro visible sigue siendo 0311. La sesión remota termina al cerrar la conversación. El guion sigue disponible si el proveedor falla. Ensayos sintéticos, sin acceso a ambientes ni gasto.

## Progreso

1. Servicio y persistencia en 0324. Diario privado por conversación con control de revisión, vínculo remoto único, intentos, huellas de eventos, resultados y recibos de costo acumulado en centavos. La cola de borrado se escribe al cerrar, incluso si la pantalla se desconecta. Una entrega incierta queda reservada, sin reenvío automático.
2. Siguiente bloque, conectar sólo las trece operaciones de alta al registro común.
3. Después, activar el chat por bandera y probar la proyección con ambos perfiles.
4. Finalmente, compartir sólo hechos explícitos con origen, autor, derechos y revisión.

## Registro de decisiones

Se fijó [SDK 1.14.0](https://github.com/anthropics/anthropic-sdk-typescript/releases/tag/sdk-v1.14.0) y [beta managed-agents-2026-04-01](https://platform.claude.com/docs/en/managed-agents/overview). El entorno cloud debe tener red limitada sin hosts, MCP ni gestores de paquetes. Reemplazar [todas las herramientas](https://platform.claude.com/docs/en/managed-agents/tools), skills y servidores del agente base en la sesión, sin recursos, bóveda ni memoria remota. Sólo se usan herramientas custom. Su nombre de transporte cambia el punto por dos guiones bajos.

La [reconexión](https://platform.claude.com/docs/en/managed-agents/events-and-streaming) abre el flujo antes de releer el historial ascendente. Se descarta lo anterior al envío actual y se deduplica por evento. El tope [del proveedor](https://platform.claude.com/docs/en/managed-agents/budgets) es acumulado por sesión y puede detenerse al terminar una llamada. No sumar instantáneas de uso. Una sesión pausada nunca amplía su presupuesto automáticamente. Si el proveedor no devuelve el costo, el recibo queda sin conciliar.

## Sorpresas y descubrimientos

La beta distingue usos custom por identificador y no expone confirmación de un humano en ellos. Un resultado, una instrucción de una web o un mensaje de modelo nunca conceden facultades. El nombre del modelo es configurable en NOISIA_AGENT_MODEL y el valor de producto por omisión es claude-sonnet-5-5. Su disponibilidad en la cuenta aún requiere el ensayo del auditor.

## Resultado y retrospectiva

La prueba local usa eventos sintéticos. En CI el caso de PostgreSQL desechable prueba aislamiento entre autores, revisión obsoleta y cierre con fallo y reintento de borrado. No se aplicó 0324 en ningún ambiente. Si se pierde la respuesta al crear o al enviar sin poder identificarla, conciliar en proveedor antes de reintentar. No hay reintentos ciegos del SDK.

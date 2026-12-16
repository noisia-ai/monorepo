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

### Bloque 2 · herramientas

El catálogo de alta filtra nueve operaciones del contrato compartido y añade cuatro con esquemas estrictos. El servidor convierte nombres, deduce autor y alcance, comprueba la revisión y conserva las fuentes que llegaron en bloques de búsqueda del proveedor. Descarta credenciales, parámetros y fragmentos de URL. No visita los enlaces devueltos. La selección de una fuente no comprueba por sí sola que la fuente demuestre el dato.

El servicio de investigación recibe sólo el nombre público y el idioma, sin notas ni transcripción. Usa el modelo y recibos de investigación existentes. El de contexto necesita un encargo vinculado con la revisión aprobada. El límite local de tres operaciones pagadas distintas por sesión protege de cambios repetidos de nombre. Cada una necesita una cotización vigente de cinco minutos, reserva en el servicio y recibo por operación. La creación sigue ocurriendo exclusivamente al enviar la última tarjeta de la persona. La herramienta recupera el resultado vinculado y no acepta argumentos de consentimiento.

Pruebas A1 a A3 con datos inventados, incluidos material sin autoridad, origen falso, corrección, denegación del cliente y recuperación. Compartir o invitar queda fuera de las trece herramientas de este hito.

### Bloque 3 · alta

El alta conserva su guion cuando las banderas están apagadas o el transporte falla. Con NOISIA_CONVERSATIONAL_ONBOARDING, NOISIA_AGENT_TOOLS_ENABLED y NOISIA_AGENT_ENABLED activas, el mensaje de la persona pasa al servicio. Las señales visibles son eventos 0311. El envío final del formulario sigue en el servidor. Al reabrir la lista o cerrar se atiende la cola duradera de borrado. Los huecos del brief se conservan en el diario privado, nunca se comparten como respuestas.

Un reintento HTTP sólo puede retomar una operación del mismo mensaje ya registrada con identificador de envío. Las novedades de la ficha no cambian la huella de la solicitud humana. El transporte sigue deduplicando los usos de herramienta. Un envío de resultado sin acuse exige conciliación si el historial no lo resuelve.

El auditor prepara el agente y entorno aislado, verifica 0324, configura ANTHROPIC_API_KEY, NOISIA_AGENT_ID, NOISIA_AGENT_VERSION, NOISIA_AGENT_ENVIRONMENT_ID y NOISIA_AGENT_BUDGET_CENTS y prueba con una identidad ficticia antes de habilitar otros usos. Verificar una pista ante homónimos, citas de investigación, ficha, rechazo de un cliente, gasto por operación y borrado. Modelo por NOISIA_AGENT_MODEL. La investigación y la propuesta de contexto conservan sus proveedores y topes propios. No se probó el servicio remoto.

### Bloque 4 · memoria compartida

readSkillMemory se llama en el servidor con una sesión y un lector autorizado por habilidad. Debe volver a resolver en cada lectura la organización, marca, espacio, hilo, directorio y permisos. El contrato exige que el lector aporte autores de la ficha y las revisiones validadas del vocabulario. Las cuatro habilidades futuras todavía no tienen un lector conectado. No se duplica el almacenamiento ni se delega memoria al proveedor.

Los hechos incluyen origen, autor y revisión. En el brief el autor es quien compartió la revisión. Un enlace sin ese dato queda fuera hasta volver a compartir. El campo de ficha se toma sólo de una corrección humana con autor, y una corrección o retiro humano de vocabulario prevalece frente a otra sugerencia. Se comprueba el enlace actual y la selección exacta de la revisión incluso para el equipo. El destinatario sólo ve esa revisión. skillContext elimina identificadores, autores y metadatos privados antes del modelo.

Se comprobaron cambios de ámbito, permisos, estado de cuenta, ambas banderas, corrección y revocación con fuentes sintéticas. Queda el ensayo remoto limitado del auditor y la conexión de cada nueva habilidad al lector correspondiente.

### Seguimiento de sesiones y memoria entre habilidades

La lista programa la limpieza con `after` de Next una vez autenticada la persona. Los borrados pendientes sobreviven a la interrupción del proceso en la cola de base de datos.

`readSkillMemory` y `skillContext` sólo se usan en pruebas. Falta conectar el lector al abrir una segunda habilidad sobre una marca ya creada. El alta inicial carece de una marca y un espacio autorizados. En el servidor de la habilidad de destino se volverán a resolver sesión, organización, marca, espacio, hilo y permisos antes de cargar la revisión elegida, los autores y las correcciones de vocabulario. Sólo la salida de `skillContext` podrá entrar como datos del modelo. Probar cambio de marca, revocación entre turnos y ausencia de notas, identificadores y transcripciones antes de habilitarlo.

# Agentes de plataforma y estudio navegable

## Progreso

1. Configuraciones, habilidades, ADR 035 y sesiones fijadas por versión. Validar contratos en el simulador y con las 144 evaluaciones.
2. Asociar la memoria y los archivos al ámbito de la marca. Comprobar el aislamiento y la baja. Procesar tareas lentas e hilos y deduplicar avisos firmados.
3. Recorrer el estudio completo en una vista continua y probar escritorio y celular en ambos motores.

## Sorpresas y descubrimientos

El SDK 1.14.0 reconoce las memorias, los agentes múltiples y mensajes de sistema, pero carece de async_tools. El SDK 1.22.0 está fijado y admite las cuatro funciones. El servidor sólo permite mensajes de usuario y outcomes al crear una sesión.

## Registro de decisiones

Aplicar ADR 035. Mantener la reserva antes de trabajo pagado. Validar versiones, alcances y entorno aún en simulación. La entrega no necesita llamar a ninguna cuenta de proveedor.

## Resultado y retrospectiva

El registro del auditor conserva las ejecuciones, límites de la simulación y riesgos de activación. No aplicar la migración ni el manifiesto desde el entorno de desarrollo.

### Memoria y archivos

La 0338 conserva recibos de estudio. La 0339 crea la reserva única de memoria, la retención de adjuntos y la entrada de avisos. El alta reserva antes de crear. Si la creación se corta, reconciliar por metadata.slot y enlazar sólo el recurso original. El cambio de organización y la baja retiran el vínculo en la transacción. La siguiente limpieza vuelve a intentar el archivo remoto.

Los apuntes son frases del catálogo de preferencias. El equipo puede borrar o redactar versiones históricas con forgetNote. El contenedor sólo puede ejecutar las dos instrucciones Python revisadas. Se admite score de 0 a 10 en CSV de hasta 5,000 filas. Al cambiar el archivo cambia la conversación. El servidor contrasta el resumen con la entrada. La simulación usa Python 3 sin pandas, sin afirmar qué contiene el entorno del proveedor.

### Continuidad

La sesión registra cada reserva antes de invocar y cada resultado antes de enviarlo. Las ediciones se ordenan en segundo plano. Las consultas independientes y el control de permisos pueden avanzar mientras se escribe. Un único hilo de redacción por turno debe coincidir en identidad y versión, también al volver a leer los eventos. Las reservas sin respuesta confirmada no se repiten.

Tras aplicar 0339 y activar las herramientas, registrar en el workspace del proveedor un destino HTTPS con la ruta /api/agents/webhook de Studio para session.status_idled y session.status_terminated. Configurar ANTHROPIC_WEBHOOK_SIGNING_KEY sólo en Studio. Conservar cuerpo y encabezados webhook-id, webhook-signature y webhook-timestamp sin transformar. El SDK comprueba HMAC y antigüedad. La recepción es idempotente. El aviso del equipo requiere además un estudio terminado en el mismo contexto y autor. El lector nunca recibe esos eventos. La simulación altera un byte, envía dos veces el mismo aviso válido y exige una sola fila y un aviso.

### Preguntas y fuentes

La 0340 separa el cargo de preguntas y conectores del de estudios en el mismo diario y recibo. Ask Noisia delega sólo el plan de lectura. El servidor vuelve a resolver los derechos, consulta las vistas existentes y conserva un desplazamiento del término en lugar del texto original. El agente de fuentes sólo recibe la revisión autorizada. La propuesta ocurre fuera del bloqueo de la transacción y se vuelve a comprobar al preparar las consultas reales. El cliente usa su propio agente sin archivos. Las pruebas del planificador anterior siguen usando un transporte local inyectado y el recorrido rechaza cualquier intento de planificar por Messages.

### Lectura en línea

El servidor verifica la publicación antes de agregar el adaptador de lectura en el marco opaco, con su propio hash CSP. El PDF, el PPTX y el original sellado siguen su recorrido anterior. UiPresentation integra miniaturas, desplazamiento continuo, teclado, pantalla completa y enlace personal. La galería se abre en /ui/study. La selección en WebKit móvil necesitó distinguir un toque de un gesto de desplazamiento. Prueba local con 21 láminas en Chromium y WebKit a 1440 y 390, con ratón o toque y gesto horizontal simulado. En CI se comprueban las 21 páginas y los enlaces desde la edición inmutable.

### Recibos por pregunta

El proveedor acumula el cargo en la sesión. Al reservar se guarda el saldo inicial para restarlo al terminar, también si hubo una pausa. Si el saldo inicial falta o el final retrocede, se omite la cifra en pantalla y se conserva el recibo de la sesión. El recorrido pide dos lecturas consecutivas y comprueba que el equipo ve uno y dos centavos con tres acumulados, y que el cliente no recibe esa línea.

### Frontera del contenedor

El SDK permite omitir la decisión en eventos antiguos. Las sesiones nuevas usan herramientas asíncronas y sólo ejecutan llamadas personalizadas con permiso explícito. Una solicitud de autorización recibe una denegación automática si no corresponde a una operación de archivo admitida. Si faltan las opciones de red de MCP o de gestores de paquetes, se rechaza la sesión antes de adjuntar archivos. Se retira la marca de codificación inicial del CSV para que Python vea el mismo encabezado que validó Studio.

Se reprodujeron los tres fallos antes de corregirlos. Se recorrieron los 144 planes simulados de la ficha 82 contra los seis catálogos mediante el transporte. Los planes futuros siguen en el arnés y las herramientas ausentes se excluyen del despacho. El recorrido con PostgreSQL verifica por separado las herramientas reales, las concesiones y los efectos.

### Recuperación de la memoria

La siguiente sesión de equipo busca un vínculo incompleto por la reserva original. Revisa las páginas del proveedor, exige coincidencia de nombre y metadata.slot y rechaza almacenes ambiguos o archivados. Si el listado completo no encuentra nada, sólo un proceso puede renovar la reserva tras dos minutos. No hay conexión de base esperando al proveedor. El recorrido interrumpe el enlace después del alta y comprueba que se recupera exactamente el mismo almacén al preparar fuentes.

### Reanudar por función

La aprobación de una pregunta del cliente se ofrece al equipo con permiso de proceso desde Resumen aunque Estudios esté apagado. La concesión queda ligada a la función, al hilo y a la pausa mostrada. El lector puede volver a pedir su pregunta, pero nunca ampliar el presupuesto por sí mismo. El aviso de Estudios sólo consulta sus propias sesiones.

En Importaciones el operador puede continuar una preparación de fuentes pausada. Se comprueba otra vez el encargo vigente, la revisión, el actor y el permiso de procesamiento. Abrir la pantalla no crea sesiones ni memorias y un reintento automático no puede ampliar el tope. El recorrido simula ambos límites y sólo acepta una ampliación por sesión.

### Estimación del paso antes del envío

En el brief y al configurar una importación se muestra al operador el máximo estimado del paso de Fuentes si puede procesar. Si la estimación falta o cambió, la aprobación y la configuración manual se conservan y se omite el paso opcional. El servidor compara la cifra con la configuración vigente y sigue verificando capacidades y revisión. Se muestra también la estimación al equipo al preguntar o liberar una pausa. El cliente no recibe la cifra. El importe mostrado es la asignación conservadora de un paso. El costo observado procede del recibo.

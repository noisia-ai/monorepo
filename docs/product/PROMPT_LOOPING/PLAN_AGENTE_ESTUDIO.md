# Estudio por conversación

## Objetivo

El equipo prepara, cotiza, escribe, corrige y comparte T&B en la conversación gestionada. Cada destinatario consulta sólo la edición que puede abrir. El recorrido de CI usa un proveedor simulado, PostgreSQL 17 desechable, Chromium y WebKit en dos anchos, equipo y dos roles de cliente.

## Progreso

1. Separar la publicación del fallo de PPTX. Reproducido el defecto de espacios entre tramos. La prueba de captura pasa con renglones mixtos y láminas desplazadas.
2. Conectar el contrato y los permisos de herramientas con el estudio guiado, las revisiones del libro, el tema por capas y la encuesta independiente.
3. Conectar la sesión gestionada, el chat y el recorrido. Verificar que las salidas del agente corresponden a los resultados de las herramientas y que la entrega, el retiro, la cotización y la reanudación respetan su alcance.

## Sorpresas y descubrimientos

La restricción de 0336 ya acepta una entrega con PDF y sin PPTX cuando los tres campos de presentación son nulos. Un fallo en esa última conversión no requiere cambiar el esquema.

## Registro de decisiones

El servidor autoriza al actor y comprueba el envío humano para publicar, compartir o gastar. Mantener la redacción, las reservas y los recibos que ya usa el estudio en línea. Los archivos del kit y los datos de encuesta no se envían al agente. Mantener la medición y las cifras de la encuesta por separado.

## Resultado y retrospectiva

Se registran las pruebas y los SHA de entrega en el traspaso al auditor. Los límites de esta tanda excluyen contrastes privados, imágenes y clips, llamadas pagadas, entornos remotos y aplicación manual de migraciones.

### Entrega por pasos

El #624 conserva web y PDF y el #625 aporta memoria, revisiones, comparativa y redacción parcial. Ambos pasaron CI. El tercer cambio reúne ambos con las once herramientas, el chat y la prueba de recorrido. La misma clave `estudio.leer` ya servía informes de Ask Noisia. El permiso entregado por el servidor selecciona el contrato aplicable.

### Encendido por el auditor

Tras 0335 y 0336 aplicar 0337 y verificar aislamiento de sesiones y privilegios. Habilitar la función studies de la organización y configurar el agente gestionado aislado sin red con `NOISIA_AGENT_ID`, `NOISIA_AGENT_VERSION`, `NOISIA_AGENT_ENVIRONMENT_ID`, `NOISIA_AGENT_MODEL`, `NOISIA_AGENT_BUDGET_CENTS` y `ANTHROPIC_API_KEY` de servidor. Mantener los workers, los topes y las tarifas de escritura del estudio en línea. Validar Chromium, fuentes y el kit de render. Activar `NOISIA_AGENT_TOOLS_ENABLED`, `NOISIA_AGENT_ENABLED` y al final `NOISIA_AGENT_STUDIES_ENABLED`. Para retirar sólo el chat de estudio apagar la última.

En Estudios en línea, pedir el estudio con el nombre del brief y el sujeto. Tras ver cada precio, enviar «Inicia el estudio», «Continúa» o «Mide el plan» según el estado. Pedir la cotización de escritura y después «Escribe el borrador». Probar «Cambia el título del capítulo 2 a Entrega a tiempo», «Usa el tema de la marca» y «Agrega la encuesta al capítulo 2». La comparación requiere una única encuesta lista con puntuación. Revisar la vista previa y pedir «Publica la revisión 4» usando el número actual. «Comparte la revisión 4 con lectora@example.invalid» genera un enlace individual, sin envío de correo. «Revoca la revisión 4 a lectora@example.invalid» lo invalida. Un lector sólo recibe texto de la edición vigente para su enlace, incluso si el modelo propone otra cosa.

### Operación y alcance de la primera edición

- Para preparar o lanzar el estudio rigen los mismos interruptores de la pantalla guiada. Revisar `NOISIA_DATA_OS_ENABLED`, `NOISIA_DATA_OS_SERVING_ENABLED`, `NOISIA_SIGNAL_WORKSPACE_API_ENABLED` y `NOISIA_SIGNAL_LISTENING_ENABLED`. El estudio usa la política y el mapa vigentes de la marca, en todo el periodo. El agente propone con Sonnet 5.5 y la medición conserva Sonnet 4.6. El servicio de escritura reserva antes de despachar y usa Opus 5.5 sólo para redactar.
- Revisar `NOISIA_STUDY_CAP_MICRO_USD`, `NOISIA_STUDY_XL_CAP_MICRO_USD`, `NOISIA_STUDY_XL_INPUT_USD_PER_MTOK`, `NOISIA_STUDY_XL_OUTPUT_USD_PER_MTOK` y `NOISIA_STUDY_XL_MODEL`. Las cotizaciones son válidas cinco minutos para la misma acción y el mismo contenido. Un rechazo HTTP definido no se cobra. Si la respuesta se pierde después del envío, revisar el recibo antes de repetir.
- Para «Usa el tema de la marca» cargar previamente las selecciones del catálogo en `study_theme_layers`, por organización y marca. Cada revisión conserva los valores efectivos. La versión inicial admite las opciones cerradas del kit existente. No se admiten rutas a archivos ni estilos enviados por el modelo.
- El chat recupera conclusiones, capítulos, acciones, apertura y comparación de la publicación sellada. Las dos partes usan la misma sesión gestionada de producto con memoria separada por actor y alcance. El enlace sólo autoriza al destinatario con su concesión vigente. Cambiar el enlace inicia otro contexto. La pantalla mantiene hasta doce intercambios durante la visita. La limpieza de sesiones con más de siete días de inactividad es incremental.
- `estudio.contrastar` espera el índice privado. `estudio.ilustrar` y `estudio.clip` quedan fuera de la tanda. El simulador prueba el protocolo y los efectos de las llamadas. La comprensión del modelo y la calidad de su redacción real requieren una evaluación posterior autorizada.

### Verificación repetible

Ejecutar los tests de Studio y db. En CI, Studio journey importa la encuesta desde las herramientas, usa tres roles y dos navegadores en ambos anchos. Verifica la cotización y las reservas, el corte, las revisiones, el enlace de cada persona, el capítulo y la revocación. La aceptación privada compara los estudios del flujo guiado y de la conversación por separado. Conservar las capturas del artefacto `studio-journey` y comprobar las diferencias por lámina frente al PDF. El entorno desechable bloquea salidas a proveedores.

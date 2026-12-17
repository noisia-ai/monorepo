# Agentes que conversan · 17 de diciembre

La meta es completar un estudio en conversación, corregirlo, publicarlo y consultarlo con los permisos del destinatario. Los seis perfiles se actualizan a partir del lock de #637. El auditor aplica versiones y migraciones. Las pruebas de esta serie usan datos sintéticos y servicios simulados.

## Progreso

- Se abrieron #638–645 para la revisión de #626–636. Las ramas de propuestas diferidas y descripciones incluyen el cambio del que dependen (#639 y #642 respectivamente).
- Consumo en revisión. Aplicar 0341 y después 0342 al desplegar. Desde 0342 el desglose mensual se computa sobre los recibos nuevos. El historial de la página cubre también periodos anteriores y se consulta aparte.
- Las pruebas de conversación, la mesa aislada y la evaluación están descritas en la continuación de este plan.

## Sorpresas y descubrimientos

Las sesiones informan centavos acumulados. Las notificaciones pueden repetirse y una herramienta puede haber terminado cuando se pierde su respuesta. Hay que identificar cada efecto y guardar su resultado antes de devolverlo. Un cambio del 17 de diciembre retiró los importes de la experiencia también para el equipo.

## Registro de decisiones

El estudio usa el servicio de redacción directamente. Fuentes reserva por revisión. La medición guarda la diferencia de cada turno y su máximo reservado. Si falta un importe se indica pendiente. Los eventos se guardan en la misma transacción que el recibo y conservan su UUID al reintentar la entrega después de una respuesta de Studio. Se envían hasta 25 por visita con configuración completa. Una interrupción deja expirar la reserva en dos minutos. La falta de tráfico pospone el envío, sin afectar la consulta interna. Los perfiles y versiones sólo corresponden a operaciones de agentes. Las llamadas directas del motor pueden carecer de perfil, usuario, marca o modelo. Los registros sin actor se quedan en la base. No se inventan identidades.

## Resultado y retrospectiva

Para comprobarlo, ejecutar typecheck y test de Studio y db y revisar el recorrido de CI con Postgres desechable. El recorrido abre la aplicación en ambos motores a 1440 y 390, recorre los tres perfiles y guarda capturas. Verificar la ausencia de importes incluso en la hidratación, los recibos de Consumo y el envío simulado. La evaluación con proveedores reales queda para el auditor.

## Continuación de la revisión · 17 de diciembre

- #646 conserva los estimados por turno y contabiliza sólo importes liquidados en el resumen. Si la marca se crea después de la sesión, 0342 completa su atribución a partir de la conversación del mismo actor. La relación no reenvía telemetría ya entregada.
- #647 acota búsquedas con una pista humana, incluso tras varias pausas. #648 contiene cinco habilidades. #649 añade prosa acompañada por los datos verificados. #650 separa la interpretación de autoridad de la ejecución, comprueba el destinatario y sólo retoma la escritura reservada. #651 comprueba las salidas de los archivos en el servidor. Se conservan los CSV de una pregunta y se admiten varias preguntas y tablas agrupadas.
- El [guion de evaluación](EVALUACION_AGENTES_CONVERSAN.md) de #652 separa la cuenta real de las pruebas con transportes simulados. #653 evita iniciar una preparación sintética al final de la ventana de cinco minutos de su cotización. El seguimiento de Fuentes conserva el idioma de la conversación y vuelve a resolver el acceso para mostrar el resultado.

### Hallazgos

Una primera escritura produce 21 páginas. La encuesta agrega la página 22 después de la revisión. La interfaz abre la revisión que terminó de redactarse al pulsar Continuar. No se debe sumar en un mes el saldo autorizado en cada envío porque varios turnos pueden consumir el mismo saldo. Las notificaciones ya enviadas antes de existir una marca siguen sin atribución en el destino externo. El registro interno sí asocia esos recibos al crear la marca.

### Decisiones y resultado

- Para Analista y Estudio se exigen cuatro centavos de configuración como mínimo. Una partición menor impedía iniciar la revisión de autoridad después de una pausa. Los demás perfiles conservan su configuración anterior.
- La sesión con archivo tiene memoria de sólo lectura y salida cerrada. Una lectura útil debe ser reproducible desde los datos de entrada. El cliente sólo recibe hechos comprobados y puede recibir una introducción neutra en lugar de una paráfrasis del modelo.
- El recorrido guarda capturas a 1440 y 390 en Chromium y WebKit. Verificar las pruebas de PostgreSQL, la galería, el recorrido y la compilación en los últimos commits de cada PR. La evaluación lingüística y las versiones de cuenta siguen a cargo del auditor. Sin cambiar el lock de #637, el resultado esperado de la simulación de despliegue son seis perfiles y cinco habilidades actualizados, entorno sin cambios y ninguna identidad nueva.

### Prueba conjunta y reanudación

El recorrido conjunto incluye las dos migraciones, el webhook, el catálogo de habilidades, las protecciones de Consumo, la vista de lectura y el límite de la sesión. La rama final se revisa después de los PR por tema. Las ramas que modificaban las mismas líneas se ordenaron por dependencia para conservar los parches de la revisión.

La prueba con dos preguntas y 5.000 filas interrumpe al agente después de producir el archivo y antes de incorporar el resumen. El botón de continuación debe recuperar ese resultado verificable, sin repetir el cálculo ni conceder una facultad nueva. El servidor asocia la continuación de Estudio a la pausa concreta y al hilo, que incluye una huella del archivo. Preguntas comprueba la clave y el texto de la pregunta que se detuvo. La prueba también impide trasladar la autorización a otra sesión, otra carga u otra pregunta.

En el lector, la carga tardía del marco podía deshacer el paso a miniaturas y un cambio de tamaño a cero podía sugerir una vuelta a la portada. La galería abre la copia de lectura, navega, simula la carga tardía en la segunda lámina, verifica el modo de miniaturas y conserva la posición durante las capturas. El caso falló antes de la corrección y pasó después en Chromium y WebKit, a 390 y 1440.

La reentrega tras una respuesta HTTP perdida recupera el intento reservado en el servidor aunque ya se haya liberado la pausa. Se exige la misma sesión y el mismo turno en curso o su resultado final. La prueba falló antes de la corrección con un cambio de revisión y ahora recupera la respuesta sin volver a elevar el límite.

El auditor debe aplicar 0341 y 0342 en orden antes de desplegar los lectores de Consumo y el código que registra llamadas de escucha. Cada débito directo del ciclo genera su evento en la misma sentencia. Las reservas y los totales acumulados de corridas quedan fuera para evitar duplicados. El recorrido usa dos ciclos sintéticos para comprobar el aislamiento y el saldo.

Una desconexión que agotó los reintentos deja un cursor recuperable, separado del bloqueo de un turno activo. La continuación debe reclamar ese cursor con la revisión vigente antes de procesar herramientas. Reservar otro mensaje invalida la recuperación para evitar mezclar efectos o consumo. El ensayo reproduce ambas salidas con un solo aumento del tope.

## Ajustes previos a la segunda versión · 17 de diciembre

### Progreso

La referencia es develop en cca2410e9. Se mantienen el lock y la cuenta sin cambios. En Studio, la aclaración del alta es una herramienta explícita. Las preguntas del equipo y el estudio pueden devolver prosa sin plan. Las cotizaciones se quedan en el servidor. Los resultados de la mesa se eliminan al incorporarlos y al cerrar la sesión. El perfil Redactor queda inactivo y no condiciona la versión de Estudio.

### Descubrimientos y decisiones

Una pregunta de cortesía no debe detener la siguiente tarjeta. El intérprete sólo ve un paso ofrecido todavía vigente y cerrado. Una respuesta perdida interrumpe la suscripción para recuperar el intento. Se verifica la confirmación por identificador en el historial. El consumo de una corrida se liquida al salir de ejecución, descontando lo ya registrado en pausas. La redacción reconciliada conserva un solo débito. El intérprete suma sus microdólares también al cerrar el recibo. Se corrigen directamente 0341 y 0342 porque sólo se ejercitaron en bases desechables.

### Operación y verificación

El worker consulta el buzón al arrancar y cada 30 segundos. Configurar POSTHOG_KEY y POSTHOG_HOST en el servicio del worker. Sin ellas no envía. Un ciclo sin persona usa system:motor. El recorrido ejecuta el verificador de esquema y contrasta cargos de escritura, corridas reanudadas y gasto del intérprete antes y después de caducar la sesión. El auditor conserva la publicación de versiones, las migraciones y el despliegue.

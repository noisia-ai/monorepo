# Cliente en estudios, historias y brief · 22 dic

La persona invitada debe poder preguntar sobre la edición publicada o la revisión que se le compartió. La rama es `codex/agente-cliente` y el destino es `develop`.

## Progreso

- El inventario previo está en PROGRESO.md. La prueba inicial reprodujo la falta de lector de brief compartido, proyección segura, aviso neutral y conversación de brief.
- Se conectó la conversación compartida al brief y al reproductor. En escritorio y en historias se verifica el texto de la apertura y la conclusión con la misma edición que muestra Studio.
- Se agregaron los casos cliente-11 a 13 para evaluación posterior. El doble de journey prueba el enlace ajeno, la revisión congelada, el borrador posterior, la revocación y el control de pausa del equipo en la marca.

## Sorpresas y descubrimientos

El brief sintético ya había reemplazado la pregunta propuesta por el agente al compartir la revisión 7. La respuesta correcta es la misma que figura en esa revisión. Algunas opciones se guardan como códigos. La ficha y la conversación comparten su traducción. El diccionario de hidratación usa gzip y su orden de claves es el del catálogo de lectura.

Tras responder en la página, WebKit recibió la ruta de historias y conservó la pantalla anterior en dos ejecuciones seguidas. El recorrido pasó en los cuatro pares tras abrir un documento nuevo en cada cambio de vista del destinatario y conservar posición, fragmento e historial.

La galería falló en las seis variantes del brief porque el simulador no exportaba la nueva acción. Ambos simuladores comprueban ahora el diálogo. Se probaron los roles de equipo y cliente y los anchos 375, 390 y 1440. El recorrido adicional en Chromium y WebKit conserva la propuesta de cambio y la revocación.

## Registro de decisiones

Se conservan el diario y la aprobación de preguntas por el equipo. El lector del brief expone los nombres de los campos al planificador y Studio resuelve el valor de la revisión bajo autorización renovada. La respuesta excluye la prosa libre del proveedor. En historias se comprueban marca, destinatario, identificador público y enlace. Al abrir el panel se detiene la reproducción. Un enlace rechazado o un error interno sólo producen un aviso local.

Con la llegada del evaluador de #666 se reprodujo el rechazo del caso 61 y la consulta de una herramienta retirada de Fuentes. La simulación usa ahora el catálogo completo y comprueba las tarjetas del nuevo perfil. Las pruebas del evaluador pasan sin credenciales. Se conserva la reserva y el límite explícito de la ejecución real.

## Resultado y retrospectiva

Para repetir en apps/studio, ejecutar `node --import tsx --test src/lib/agent-tools/{brief-session,client-reading,platform,study-chat,conversation-prose}.test.ts`. En la raíz ejecutar `node --test scripts/eval/{conversaciones,cliente}.test.mjs scripts/journey/privacy.test.mjs`, typecheck y lint. Studio journey usa las dos resoluciones y ambos motores. Cada entrada a la página se contrasta con la actividad anterior y sólo una pregunta explícita puede iniciar un turno. El resultado de CI y las capturas se entregan en PROGRESO.md. El auditor conserva la publicación de cliente.md y la evaluación real.

## Revisión del 22 de diciembre

- Progreso. En rojo quedaron la lectura de una conclusión con precio, el filtrado de consumo, el acceso sin perfil, la ausencia del campo y el chat con la bandera apagada. Pasaron las 36 pruebas específicas y los dos recorridos del brief a 375, 390 y 1440.
- Descubrimiento. Las dos rutas de lectura del estudio y la respuesta guardada aplicaban reglas de prosa a contenido ya publicado.
- Decisión. Comprobar los fragmentos autorizados con la misma regla de privacidad, conservar el control de prosa generada y exigir el perfil cliente y la capacidad de preguntas en página y acción. Sólo la falta de campo tras revalidar el enlace devuelve la frase localizada.
- Resultado. El precio del combo y el enlace público permanecen visibles. Un consumo, tope, identificador o prompt sigue excluido. Repetir también studies.test.ts, study-access.test.ts y scripts/studio-brief-browser.mjs.

## Revisión del 23 de diciembre

- Progreso. Se reprodujeron las diez frases legítimas bloqueadas, los renglones de precio y presupuesto y la falta del calificador de presupuesto de corrida.
- Descubrimientos. El arnés de ajustes ya está en develop en aa5fbff6e. El rebase quitó su copia y mantuvo los controles de archivos y de navegación del lector.
- Decisiones. En fragmentos ya publicados, buscar indicadores internos y celdas de diagnóstico completas. Mantener las validaciones de la respuesta redactada y de las claves internas.
- Resultado. Repetir en Studio con node --test --import tsx src/lib/agent-tools/client-reading.test.ts src/i18n/reader-messages.test.ts src/lib/business-features.test.ts. La autorización, el catálogo y las frases en los dos idiomas pasan en local. El auditor publica el perfil.

## Tercera revisión del 23 de diciembre

- Progreso. En la rama de seguimiento de #870, catorce casos fallaron antes de modificar el filtro y los lectores.
- Descubrimientos. Una cantidad al principio de una frase se interpretaba como una celda de diagnóstico. Los saltos de línea del original también tenían el efecto de una separación de celdas.
- Decisiones. Las expresiones ambiguas requieren un calificador interno o una celda completa. Conservar la validación del documento compartido. Comprobar cada fragmento antes de unir la respuesta y revisar el resultado de nuevo al devolverlo. Si todo el cuerpo está restringido, no responder con el título aislado.
- Resultado. En Studio, ejecutar `node --test --import tsx src/lib/agent-tools/{client-reading,studies}.test.ts`. Los 65 casos incluyen precios, cobertura de telefonía, publicaciones multilínea, importes internos, diagnósticos y fragmentos de las dos clases de edición. No se modificó el perfil.

## Revisión de #902

- Progreso. Catorce casos adicionales reprodujeron el escape de topes con moneda al final, muestras de conversación y totales de procesamiento.
- Descubrimientos y decisiones. Los límites automáticos tienen calificador explícito. Se reconoce la moneda en ambas posiciones de una celda. Para distinguir una muestra de conversación de otras muestras, se verifican las unidades y los verbos de procesamiento de la revisión.
- Resultado. En Studio, `node --test --import tsx src/lib/agent-tools/{client-reading,studies}.test.ts` pasa de 14 fallos a 79 aciertos. La proyección de conversación y la lectura de campo del brief usan el mismo filtro.

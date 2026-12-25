# B.7 · Actualizar un estudio con lo que llegó después

## Objetivo y límites

Desde una composición del agente, el equipo ve las fechas del estudio y de la marca si hay nuevas raíces admisibles en una ampliación. Un clic prepara otra edición del mismo estudio. El equipo puede dejar la instantánea tal como está y sólo Publicar sustituye la entrega. Cliente, enlace, descargas y edición publicada conservan su alcance hasta ese acto.

Partimos de origin/develop en e465f0560 y de ADR 036, secciones 1 y 4. La rama es codex/actualizar-estudio-b7. PostgreSQL 17 desechable, datos sintéticos y agente simulado. Sin llamadas pagadas, UAT, despliegues, cambios en bases compartidas ni fusiones. Se reserva 0416 para el estado de actualización. Las referencias, los recursos, las versiones y el mecanismo de publicación existentes mantienen la identidad del estudio.

## Secuencia y pruebas

1. Reproducir el caso de un estudio terminado al que le llega una carga. Comprobar en el servidor equipo, capacidad de procesamiento, organización, marca, estudio, vigencia de derechos, familia y ascendencia. Distinguir una nueva raíz de un cambio de configuración o de la sustitución de la familia.
2. Fijar bajo el bloqueo de composición la revisión de partida, el mapa destino, el periodo y una medición con las preguntas del estudio. El doble clic comparte operación. El estado persistente permite continuar tras interrumpir el proceso. Una segunda carga no mueve el destino. Reutilizar las respuestas disponibles y el procesamiento habitual con sus topes. Evitar nuevas aprobaciones editoriales.
3. Ejecutar cada consulta guardada con el corte de la edición. Mantener los periodos explícitos de comparación. Sustituir las referencias en todo el documento y comprobar el permiso de las citas. El agente recibe los cambios de evidencia para corregir únicamente textos que dejaron de sostenerse. Rechazar respuestas fuera de alcance y cambios de estructura. Guardar la versión y sus motivos de cambio de manera indivisible. Una edición concurrente del equipo invalida un resultado atrasado.
4. Mostrar en ambos idiomas el aviso, el avance, la recuperación y los cambios por lámina e historia. Mantener el botón de publicación existente, con validaciones y resolución común para escritorio e historias. Verificar que el cliente nunca recibe el aviso ni el informe interno.
5. Registrar rojo y verde en PostgreSQL 17, pruebas de edición con agente simulado, Chromium y WebKit a 390 y 1440, typecheck, lint, suites de los paquetes tocados, build y CI incluido journey. Abrir PR contra develop y entregar en PROGRESO.md bajo «Para el auditor · B.7».

## Progreso

- [x] Leídos el encargo, el estado de develop, los PR abiertos, ADR 036 y las rutas de composición y publicación.
- [x] Reproducción, medición y reanudación.
- [x] Edición selectiva, interfaz y verificación del enlace.
- [ ] CI y entrega al auditor.

## Sorpresas y descubrimientos

El mapa del estudio está fijado desde B.6c. Los lectores de motivos usan el resultado de la medición de Signal. Cambiar sólo el mapa de las consultas de corpus dejaría dos cortes distintos en el documento.

Al ordenar de nuevo por volumen, otro motivo podía ocupar la clave local de la cita anterior. La prueba con dos motivos reprodujo la pérdida de la cita. Se conserva la posición del motivo original aunque cambie su volumen. En móvil, la navegación automática a historias impedía atender el aviso en la edición publicada. Se mantiene en pantalla el aviso del equipo mientras tiene una actualización pendiente.

## Registro de decisiones

La medición de la edición se separa del estudio original para mantener la evidencia de cada corte. La revisión nueva pertenece al mismo estudio para que se conserven sus recursos y la publicación siga usando su transacción de sustitución. Las pruebas del proveedor se hacen con un doble local.

La fila de 0416 enlaza el número de revisión de partida con una medición privada de Signal. El trabajador reutiliza las preguntas de motivos y el plan, sin abrir una aprobación. Studio reclama la edición después de la medición mediante el temporizador de recuperación. Una concesión vencida puede recuperarse y el titular anterior pierde la capacidad de guardar. Se reutiliza el registro de reservas del revisor para la llamada editorial, con una serie separada y su mismo límite. Una respuesta incierta conserva la reserva.

Las referencias de la edición nueva se guardan bajo el estudio original. Cada detalle de una gráfica publicada busca la medición que correspondía al número de revisión publicado. Si una cita pierde permiso, la reemplaza una verificada para el mismo motivo, dirección y país cuando lo tenía. Si falta evidencia admisible, se interrumpe la actualización antes de guardar. El equipo conserva su edición anterior.

## Resultado y retrospectiva

En PostgreSQL 17, las pruebas de data-readers.postgres.test.ts y study-publications.postgres.test.ts comprueban el doble clic, la reanudación, otra proyección, el reemplazo de la familia, la cita y el enlace. El caso B.7 resuelve ambas vistas con rol cliente y vuelve a ejecutar las referencias antes de publicar. La prueba de edition-update.test.ts limita el alcance de las ediciones y reading.mjs comprueba el flujo en los dos navegadores y anchos. La medición final y el turno editorial se simulan. La prueba ejecuta el paso real del trabajador que evita la segunda aprobación. El cierre de CI y el registro de entrega se consignan fuera del repositorio en PROGRESO.md, sección «Para el auditor · B.7».

# Recorrido automático del 22 de diciembre

## Objetivo y alcance

Probar una marca nueva desde el alta hasta la actualización diaria en el mismo espacio de trabajo. Cada navegador recorre la aprobación por el equipo y por un administrador de cliente con marcas distintas. La ejecución sólo usa PostgreSQL y Redis desechables, almacenamiento local y respuestas simuladas. Quedan fuera los proveedores reales, UAT y las fusiones.

## Progreso

- [x] Revisar los cinco PR y las dependencias. #839, #848 y #853 ya están integrados. Las correcciones se entregaron en #844, #850 y #860.
- [x] Partir de develop y apilar el recorrido sobre #844 y #847. Conservar las correcciones posteriores en ramas propias.
- [x] Ejecutar el alta, los tres turnos del brief y la aprobación. Comprobar las cuatro redes, las palabras de la investigación y el actor de sistema en PostgreSQL.
- [x] Ejecutar el adaptador Monid con respuestas locales y el importador real. Comprobar los umbrales de adopción y la extensión del mapa con 22, 31 y 40 raíces.
- [x] Medir y componer el estudio, revisarlo y abrir la publicación con los dos perfiles de cliente.
- [x] Encender la ingesta en la interfaz y verificar una única actualización por red y el nuevo total en Escucha.
- [x] Comprobar Chromium y WebKit, medir cada trabajo y revisar la base de la rama.
- [x] Rebasar sobre la nueva revisión de #847 tras el fallo del control de hidratación del recorrido anterior. Reutilizar la comprobación de privacidad de las demás páginas también en Ajustes.
- [x] Confirmar los controles de #844, #850, #860, #863, #864, #866 y #867, todos con journey. Registrar cada ejecución y los reintentos en PROGRESO.md.
- [x] Rebasar sobre develop tras la integración de #844, #850 y #860. Validar las 364 migraciones con #847 (431f005d4) y la corrección de lectura de #867. La sección «Para el auditor · recorrido e2e» de PROGRESO.md identifica el último SHA comprobado y los trabajos de CI.

## Sorpresas y descubrimientos

- Al procesar varias redes a la vez, el importador y el avance del plan podían bloquearse mutuamente. #863 conserva la lectura compartida del plan vigente. La prueba de actualización de las cuatro redes fallaba con un bloqueo exclusivo y ahora pasa.
- La primera consolidación fallaba porque la categoría estaba vacía. #864 reutiliza la identidad de categoría de Brand OS. El caso de Grocery falló y después pasó con los otros doce escenarios de conectores. En el escenario adicional con un análisis previo, CI detectó numeric_parent_context_changed. La categoría nueva alteraba la identidad de la marca. Se reprodujo en PostgreSQL local y se restringió la inicialización a marcas sin ejecuciones nativas. Volvieron a pasar la admisión incremental y los trece escenarios.
- La pregunta interna de investigación sólo la edita el equipo. En la variante de cliente la aprobación usa la revisión del documento que puede editar su titular.

- El recorrido anterior rechazó un fragmento de hidratación en la pantalla interna de tópicos. La cadena comprimida puede contener USD seguido de un dígito. La revisión 4a7be0ca0 de #847 comprueba el contenido descomprimido y el texto contiguo. Pasaron las 17 pruebas dirigidas, incluida la que detecta importes dentro de la compresión.

- Con CPU limitada, tres de seis cambios de vista en el lector compartido se interrumpieron al abrir la evidencia o resolver un enlace anterior. #867 da a cada destino su documento autorizado, conserva el fragmento y permite completar un cuadro antes de redirigir. Pasaron seis intentos con CPU limitada, tres lecturas por navegador y ancho y 26 pruebas del lector.

## Registro de decisiones

- Conservar el trabajo journey existente y añadir recorrido con dos navegadores en paralelo. El límite es de quince minutos por navegador. El comando local es `bash scripts/journey/run.sh chromium` o `bash scripts/journey/run.sh webkit` desde la raíz.
- El servidor de la prueba descarta el entorno heredado. La red de Node y los navegadores queda restringida a la máquina local. Los importes de prueba se contabilizan con respuestas sintéticas.
- El primer mes crea el mapa. Cada ventana posterior extiende el anterior y cuenta las evaluaciones nuevas y las clasificaciones copiadas. Un trigger temporal en la base desechable fecha la aprobación 24 horas antes. Adelantar sólo el reloj de Node producía un recibo futuro que PostgreSQL rechazó correctamente. No se modificó el sello de importación.
- El chat ejecuta la medición con el worker y el estudio guardado. La composición reproduce los turnos editoriales de prueba con la marca, las redes, el total y las citas de la importación. La revisión usa el registro de lotes real con respuestas y capturas simuladas. Se prueba la publicación web con adjuntos sintéticos. El trabajo journey existente conserva sus pruebas de exportación.
- En la misma marca, antes de publicar se comprueba que el cliente no tiene visor. Después de publicar se crea otro borrador y se comprueba que su título y los identificadores privados siguen fuera de la pantalla y las respuestas del cliente.

## Resultado y retrospectiva

La primera ejecución de CI del nuevo trabajo tardó 4 min 29 s en Chromium y 6 min 12 s en WebKit. Chromium completó ambos casos con 44 raíces y cuatro URL nuevas distintas. La vista de 30 días pasó de 22 a 26 menciones. Tras el rebase pasaron 17 pruebas de privacidad, ingesta y aceptación, además de typecheck y lint. Con #844 integrado, el ensayo local conjunto tardó 4 min 24 s en Chromium y 4 min 23 s en WebKit, compilación incluida. El informe de ejecución y los enlaces a CI se mantienen en PROGRESO.md, sección «Para el auditor · recorrido e2e».

## Revisión independiente del 22 de diciembre por la noche

### Progreso

- [x] Separar en una rama de trabajo el parche de pruebas de ccd2e4687 y su documentación. Conservar las pruebas de navegador nuevas de develop.
- [x] Comprobar el programador, la reserva, la entrega por BullMQ y la reanudación por el equipo desde Fuentes.
- [x] Comprobar cada clasificación en la cola de extensión y las asignaciones de los tópicos tras descubrir el nuevo.
- [x] Publicar con las cifras de los lectores, una revisión bloqueante y comprobaciones de acceso en dos anchos.
- [ ] Rebasar sólo el recorrido cuando #864 esté integrado, ejecutar ambos navegadores y comprobar los controles del PR.
- [x] Entregar el respaldo de navegación de #867 en el PR #894.

### Sorpresas y descubrimientos

La extensión conserva el catálogo existente. El descubrimiento de un tópico que no estaba en ese catálogo corresponde al ciclo de Escucha. La medición de estudios y la publicación del documento tienen registros de avance separados.

La licencia de Monid permite métricas y prohíbe extractos. Historias exige evidencia verificable. La importación manual aporta doce originales sintéticos con permiso de cita y país MX. Son adicionales a las cuarenta menciones de Monid. Se refrescan los atributos y la vista de lectura con los procesos del worker.

Al iniciar la configuración manual después del histórico se retiró el plan con cuatro conexiones y el segundo plan no tenía conexiones diarias. #906 corrigió ambos órdenes. Antes de aprobar, el recorrido exige que el equipo ya tenga un plan humano vigente en signal_acquisition_plans y que el cliente parta sin él. En ambos casos signal_source_plans debe estar vacía para esa marca hasta la aprobación. En el caso del cliente el equipo prepara SentiOne después del histórico. Se comprueban las cuatro redes antes y después, y el programador debe usarlas en el ciclo diario.

### Registro de decisiones

Usar servicios locales desechables. Permitir que el worker use el adaptador Monid con transporte de prueba y ciclos cortos. Conservar el plazo de próxima consulta de cada plan en PostgreSQL. Cerrar las colas en cada corte para medir exactamente esa tanda antes de que avance la siguiente.

El proveedor de revisión recibe las imágenes de las láminas durante la publicación y devuelve un hallazgo alto en la portada. Exigir cero publicaciones hasta que el equipo resuelva ese hallazgo con una justificación firmada. Contrastar totales, meses, redes, motivos y citas con las menciones de PostgreSQL. Verificar la lectura del cliente en 1440 y 390 px.

### Resultado y retrospectiva

Las evidencias de las ejecuciones nuevas se registran en PROGRESO.md bajo «Para el auditor · revisión 866-867». Las comprobaciones históricas de la sección anterior corresponden a la versión previa a la revisión.

### Rebase final del 23 de diciembre

Después de integrar #864 se conservaron dos commits. Al entrar #883, #906 y #721 se mantuvieron las pruebas de Historias, la base separada de proveedores y la verificación del esquema antes de iniciar Studio. La prueba de inventario sobre PostgreSQL 17 y ambos navegadores fallaron antes de iniciar el recorrido porque el marcador de 0403 esperaba el estado de cancelación de un borrador de la migración. El SQL integrado comprueba el recibo y que el envío preceda al retiro del plan. El verificador exige ambas condiciones además de la columna de fallos. Pasaron los ocho casos de inventario con PostgreSQL desechable y almacenamiento simulado, incluido el rechazo del corte parcial. No se modificó el SQL de la migración.


### Revisión del 23 de diciembre

Se incorporaron las pruebas de tableros y el verificador de 0403 de #920 al rebasar sobre develop. Al omitir la configuración del equipo, la aserción previa a la aprobación falló con cero planes humanos frente a uno esperado. La configuración del cliente ocurre después del histórico para que la retirada accidental de sus conexiones quede cubierta por el mismo recorrido.

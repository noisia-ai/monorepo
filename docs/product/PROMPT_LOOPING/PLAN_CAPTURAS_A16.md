# A.16 · Continuidad de las capturas y calidad de las pruebas automáticas

## Objetivo y alcance

Partimos de develop e465f0560. Esta rama cubre los puntos 2 a 6. El lugar de las reseñas y el recálculo desde el archivo pertenecen al PR independiente #957. Todo el ensayo usa transportes simulados y PostgreSQL 17 desechable. Quedan libres 0413 y 0414. No hay cambios de esquema.

## Progreso

- Reproducidos el cierre de una ventana con pendientes, la pérdida de términos y semanas independientes, el rechazo de una prueba por autenticación y el ciclo de recuperación de un cierre fallido.
- Reproducidos en Fuentes el fallo antiguo que dominaba la red, el aviso de vacío para duplicados y la falta de fechas. Verificados los textos del componente en español e inglés.
- Reproducida la revisión prematura de una importación sin clasificación y la selección de palabras sin vínculo con la categoría. Actualizado el recorrido sintético para que la proyección llegue antes de proponer etiquetas.

## Sorpresas y descubrimientos

El primer periodo del recorrido descubría etiquetas antes de clasificar la primera mención. Ahora se clasifican las 17 iniciales y el proveedor de foco se simula en la proyección de ese entorno efímero. Las cinco menciones del término adoptado se incorporan en la ampliación siguiente, junto con las nueve del mes. Se conserva el control de la muestra rechazada y de la consulta diaria.

## Registro de decisiones

- El cursor privado conserva término, página y unidad de trabajo. El adaptador separa sólo el intervalo o padre fallido y permite continuar con los demás. Tras agotar la ruta y su respaldo sólo se difiere una vez el fallo temporal con coste confirmado en cero. Toda nueva reserva pasa por los controles habituales. Los huecos persistentes dejan la ventana incompleta y fuera de la cobertura diaria.
- Un 401 o 403 de servicio conserva la prueba de término. Tras esperas de 1, 5 y 30 minutos requiere revisión. Un coste desconocido o ya incurrido exige conciliación. La recuperación de un cierre usa la misma compra y tiene límite.
- La actividad actual de la red y el detalle histórico se calculan por separado. El detalle conserva el periodo afectado.
- La admisión automática exige foco en la categoría e idioma del plan. Se limita a vocabulario gobernado o etiquetas compuestas ligadas a los términos aprobados. Las candidatas automáticas antiguas sin este filtro caducan. Se conserva la prueba explícita del equipo.

## Resultado y retrospectiva

Para reproducir, ejecutar las suites de CI de conectores y continuidad en la base sintética, las pruebas de source-discovery, monid y journey-source-history, y el recorrido de Chromium y WebKit con scripts/journey/run.sh. Verificar que la página pagada se importa una vez, el primer término se retoma después de los otros dos, Facebook retoma sólo la semana omitida y el candidato rechazado por idioma o foco no genera reserva. La evidencia por ejecución y los límites observados quedan en la entrega local de A.16.

## Revisión A.17 de #961

### Progreso y comprobación

Los seis escenarios fallaron antes de la corrección en PostgreSQL 17. Repetir la suite sintética de conectores con los escenarios cadence, authLong, weeklyGap, manualGap, inFlight y circuit. Los seis pasan, incluida la coexistencia de la ventana diaria y la recuperación de un término anterior. Continuidad y conectores suman 77 pruebas. Una búsqueda incompleta se sigue mostrando con fechas aunque la red ya esté trabajando.

### Descubrimientos y decisiones

La fecha hasta la que se intentó capturar permite programar lo nuevo. No demuestra cobertura. Un lote ya sellado tampoco admite agregar páginas. La migración 0413 conserva la exclusión entre corridas normales y permite una recuperación independiente por consulta y modo. Cada original admite una única continuación con vínculo dentro del mismo espacio y sin reabrir el lote. La solicitud manual usa la misma recuperación con una nueva autorización del equipo. La automática hereda los límites restantes.

Se reintenta el servicio sin repetir una página cobrada. Dos respuestas consecutivas de formato inválido cobradas en la misma red, cuenta y espacio frenan nuevas compras durante 24 horas. Las lecturas de recibos existentes quedan disponibles. El reemplazo del plan conserva las páginas pagadas y marca el pendiente como incompleto.

### Resultado y límites

No se reconstruye un cursor ausente o sin evidencia de que se puede volver a pedir. Sólo se ensayó el esquema en PostgreSQL local desechable. La renovación de la licencia, los recibos perdidos y el desglose por término continúan en la rama siguiente de A.17.

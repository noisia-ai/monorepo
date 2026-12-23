# Historias y continuidad del estudio

## Objetivo y reproducción

Completar la secuencia de composición con un estudio sintético, sin intervención manual ni tráfico de pago. El caso de control omite la base, interrumpe un turno, pierde un lote de revisión y recibe historias con una gráfica extensa, voces largas y una cifra de más. Trabajar en codex/kfc-v10-historias desde develop. El operador conserva el despliegue y la publicación del perfil.

## Progreso

- [x] Revisé la secuencia, el diario de turnos, los límites y la escritura de revisiones.
- [x] Probar y corregir reanudación, total y revisión.
- [x] Probar y corregir historias, adaptación y voces.
- [x] Simular la secuencia y comprobar las vistas.
- [ ] Verificar CI con journey y galería.

## Sorpresas y descubrimientos

Continuar puede conceder presupuesto adicional. Un turno cerrado conserva el resultado en el diario aunque se repita la llamada.

## Registro de decisiones

Reanudar una desconexión con la misma clave. Para trabajo adicional, reservar un nuevo intento mediante el avance ordinario bajo bloqueo. Conservar los cargos sin recibo como reservas. Una edición personal siempre conserva su autoría.

El límite de barras es de siete filas en total. La versión móvil usa las seis primeras categorías y agrupa las demás cuando puede sumar la medida visible. No suma porcentajes ni reconstruye datos ocultos. La compuerta recalcula el resultado a partir de la lámina. La referencia original queda en el documento. El segundo intento sólo relaja orden, capítulo completo, cifra por pantalla y límites móviles. La publicación sigue ejecutando todas las compuertas.

La opción cortas de citas.candidatas busca originales completos. Conserva el corte de la marca y la pertenencia al motivo. El perfil queda en el repositorio para publicación por el operador.

## Resultado y retrospectiva

Seis fallos de control quedaron en verde. PostgreSQL confirmó la reserva independiente de ambos intentos del revisor y la exclusión de solicitudes concurrentes. El recorrido sintético pasó de una pausa en apertura a seis historias guardadas con un pendiente de dos cifras. Las capturas de las dos escenas se generan en journey-screens/kfc-v10 con node --test scripts/journey/kfc-v10.test.mjs desde la raíz. Se cubren Chromium y WebKit a 390 y 1440 px. Ejecutar en Studio con node --import tsx --test src/lib/study-agent/kfc.test.ts. Usar PostgreSQL de prueba local para el registro de costes.

## Revisión del 23 de diciembre

- Progreso. Se reprodujeron la sugerencia manual rechazada, el contador perdido tras ajustar la lista y los fallos transitorios que saltaban etapas. El recorrido intercala historias.lista entre el rechazo y la corrección.
- Descubrimientos. El filtro de país redundante descartaba originales sin etiqueta, aunque ya pertenecían al mercado de la edición. Las comprobaciones del borrador se repetían para descontar incidencias anteriores.
- Decisiones. Un único pase distingue el texto de escena del de la página. Se conservan las comprobaciones de datos y publicación. Cada intento usa la asignación existente. Se esperan 5 y 30 segundos con el latido activo. Si faltan plan o hallazgos el siguiente intento sigue en esa unidad, con una espera adicional tras el tercero. En historias se conservan las gráficas compactas de conversión y de árbol hasta siete filas, como pidió el auditor. La agrupación de barras ordena de mayor a menor.
- Resultado y retrospectiva. La aceptación manual conserva el pendiente. El lector en PostgreSQL conserva originales sin país en un único mercado. Repetir desde Studio las pruebas de kfc, mobile-stories y recovery, y desde la raíz el recorrido sintético anterior. Las pruebas y la CI se detallan en PROGRESO.md.

## Tercera revisión del 23 de diciembre

- Progreso. Las tres escrituras fallaron con una gráfica sin referencia en la lámina 10. Una escena con otra referencia rota heredó también el error de la 10. Los avisos de apertura, cierre y revisión persistían en revisiones corregidas.
- Descubrimientos. La comprobación única de la versión candidata atribuía a las historias incidencias previas. El identificador de regla y la lámina distinguen ese antecedente sin depender del texto traducido.
- Decisiones. Sólo si hay bloqueos se consulta el estado anterior. Para la lista y las historias se excluyen las historias antiguas del punto de comparación. Se guardan todos los pendientes del documento y la respuesta de rechazo indica los nuevos. El editor y la etapa de apertura comprueban la misma referencia del total antes de retirar el aviso.
- Resultado. En Studio, ejecutar `node --test --import tsx src/lib/study-agent/{mobile-stories,kfc}.test.ts`. Pasan los 39 casos, entre ellos las tres escrituras sin reintento, la atribución a otra lámina y el total ausente. Las pruebas de publicación siguen aplicándose al documento completo.

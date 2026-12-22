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

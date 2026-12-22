# Historias y continuidad del estudio

## Objetivo y reproducción

Completar la secuencia de composición con un estudio sintético, sin intervención manual ni tráfico de pago. El caso de control omite la base, interrumpe un turno, pierde un lote de revisión y recibe historias con una gráfica extensa, voces largas y una cifra de más. Trabajar en codex/kfc-v10-historias desde develop. El operador conserva el despliegue y la publicación del perfil.

## Progreso

- [x] Revisé la secuencia, el diario de turnos, los límites y la escritura de revisiones.
- [x] Probar y corregir reanudación, total y revisión.
- [ ] Probar y corregir historias, adaptación y voces.
- [ ] Simular la secuencia, comprobar las vistas y verificar CI.

## Sorpresas y descubrimientos

Continuar puede conceder presupuesto adicional. Un turno cerrado conserva el resultado en el diario aunque se repita la llamada.

## Registro de decisiones

Reanudar una desconexión con la misma clave. Para trabajo adicional, reservar un nuevo intento mediante el avance ordinario bajo bloqueo. Conservar los cargos sin recibo como reservas. Una edición personal siempre conserva su autoría.

## Resultado y retrospectiva

Seis fallos de control quedaron en verde. PostgreSQL confirmó la reserva independiente de ambos intentos del revisor y la exclusión de solicitudes concurrentes. Ejecutar en Studio con node --import tsx --test src/lib/study-agent/kfc.test.ts. Usar PostgreSQL de prueba local para el registro de costes.

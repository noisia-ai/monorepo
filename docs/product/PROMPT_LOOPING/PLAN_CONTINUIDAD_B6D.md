# B.6d · Continuidad de estudios y revisión parcial

## Alcance

Base de partida a3af86b0c, que ya incluye #965. Primero corregir #959 en su rama. Mantener la 0416. Si hace falta una migración adicional, sólo 0417. Después completar la continuidad con datos vivos y el guardado parcial de revisión. PR contra develop, pruebas rojas y verdes con dobles y PostgreSQL 17 desechable, CI y journey. Sin UAT, proveedores pagados, despliegue, cambios de bases compartidas ni fusión.

## Progreso

- [x] Leer la tanda, comprobar los PR y rebasar #959.
- [x] Reproducir y corregir a–g de #959, incluidas las reservas y los permisos.
- [x] Probar lecturas durante una ampliación, revocación, recuperación y terminación de capítulos.
- [ ] Guardar grupos independientes, limitar el alcance a hallazgos y corregir los mensajes y el tablero.
- [ ] Probar 26 láminas, reintento de tres, agotamiento, historias y compuertas.
- [ ] Ejecutar suites, build, CI con journey y registrar la entrega en PROGRESO.md.

## Sorpresas y descubrimientos

El mapa queda fijado pero la comprobación actual de disponibilidad depende de que la proyección de toda la marca esté al día. El editor de actualizaciones guarda su respuesta antes de que sea validada por el documento.

## Registro de decisiones

Trazar por separado la autorización actual y la población del estudio. La ausencia de permiso sigue siendo terminal. Las reservas inciertas no se borran. Los grupos que compartan una dependencia se validan y guardan juntos. La publicación conserva sus compuertas completas.

## Resultado y retrospectiva

Los 77 casos de PostgreSQL y las 44 pruebas de lectura en navegador pasaron. La selección puede adelantarse a la proyección, por lo que se comprueba la ascendencia de ambas y se leen las licencias vigentes. La segunda parte continúa en codex/revision-parcial-b6d, desde develop. La evidencia de cada hito se registra en el apartado del auditor, incluidos los límites de la simulación.

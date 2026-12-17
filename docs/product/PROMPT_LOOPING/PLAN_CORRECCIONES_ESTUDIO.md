# Correcciones del estudio y comparación de aceptación

## Objetivo y verificación

Sobre develop con #618, corregir la evidencia y la edición (#619), la vida de los trabajos, cobros y publicación (#620) y la experiencia completa (#621). Mantener un comparador de sólo lectura en un PR aparte. Ejecutar los tests de Studio, db y workers afectados. CI prueba PostgreSQL 17 y, con `bash scripts/journey/run.sh`, el recorrido completo de tres roles y cuatro combinaciones de navegador y ancho. Comparar con referencias sintéticas. Ninguna conexión a entornos reales, despliegue o llamada pagada.

## Progreso

- #619. Distinguir evidencia, texto del equipo y prosa generada. Trazar la capa a su post original. Quitar cifras que parecen avalar propuestas. Abrir fuentes desde el visor aislado.
- #620. Reservar y liquidar por intento, registrar en el estudio y permitir conciliación. Conservar el documento publicado independientemente del mapa y limpiar el PDF retirado.
- #621. Integrar con el estudio terminado, su presupuesto y mensajes de error. Probar recarga, revisión, publicación y retiro.
- Comparador. Alinear por significado y separar dirección, cobertura, capa y objetivo.

## Sorpresas y descubrimientos

La prueba literal agregada por motivo pierde la referencia al post al salir del worker. Las dos citas visibles no son necesariamente esos posts.

## Registro de decisiones

Conservar el vínculo en estado privado, fuera de la salida de cliente. Sin vínculo verificable, usar `unclear`. Actualizar 0335 antes de su primera aplicación, sin otra migración.

## Resultado y retrospectiva

Los resultados por revisión se registran en los PR y en la entrega local al auditor.

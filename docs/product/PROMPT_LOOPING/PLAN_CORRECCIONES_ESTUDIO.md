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

## Recorrido del 17 de diciembre

- #619 y #620 pasaron las suites de CI sobre `e6f7d64fa`. Se corrigió 0335 en el archivo aún sin aplicar. Un intento rechazado libera la reserva. Un envío incierto bloquea un segundo envío y sólo se cierra una vez con recibo.
- #621 pasó el [recorrido integrado](https://github.com/noisia-ai/monorepo/actions/runs/49964206856) en Chromium y WebKit a 1440 y 390. En cada marca se simulan rechazo, borrador inválido con cargo, conexión interrumpida y caída tras el envío. El equipo continúa, modifica la pregunta y el hallazgo, publica e importa de nuevo. Se elimina el mapa anterior y dos personas autorizadas aún leen y descargan la revisión. La retirada corta los accesos y conserva la huella sin el PDF.
- #622 aporta `scripts/journey/acceptance/study.mjs` en una rama independiente. Las señales medidas y el libro se evalúan por separado. Los ausentes cuentan en el denominador. El worker puede apartar motivos tras aprobar el libro. Deben identificarse como ausentes de la medición. Las referencias y los informes privados quedan fuera de Git.

La revisión sólo se publica cuando se imprime correctamente. El equipo conserva la edición y puede volver a publicar tras instalar Chromium. La reproducción local con ambos navegadores comprobó también que las fuentes abren sin acceso a la ventana del lector. Esa comprobación se incorpora al recorrido con la fuente sintética interceptada y el proxy cerrado a la red.

Queda fuera del ensayo la aceptación con referencias reales. El umbral de 80 % se evalúa para cada dirección por separado. Los resultados sintéticos sólo prueban el cálculo.

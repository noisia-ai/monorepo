# Calidad de la composición de estudios

Base 8f496fb6b de develop. Rama codex/calidad-estudio-v11. El objetivo es usar el corte de la edición en lecturas, revisar y reparar una vez sin pedir aprobación, y comunicar sólo comparaciones que los datos permiten. Verificar imágenes, voz, historias y selección explícita de publicación.

## Progreso
- Revisados los lectores, la autorización de estudio y los PR en curso. Reproducir los ocho grupos de defectos con datos sintéticos. Ejecutar las pruebas de Studio con node --import tsx --test desde apps/studio en un entorno vacío. Para las pruebas de PostgreSQL usar sólo una instancia local desechable. Guardar capturas sintéticas de las láminas 3, 4 y 7 y de las dos primeras historias.

- Puntos 1 y 8 verificados. La prueba anual pasó de 53 a 1 200 menciones. PostgreSQL local pasó los 53 casos de lectores y la selección con dos publicaciones.

- Puntos 2 y 3 verificados con 158 pruebas y la galería sintética en Chromium. El turno de revisión recibe comprobaciones y hallazgos antes de escribir. Tras las escrituras vuelve a medir las láminas cambiadas y conserva los hallazgos de las demás. La publicación conserva su revisión completa. Una regresión adicional demostró que una corrección podía borrar el aviso de un lote incompleto. El recibo ahora conserva qué láminas siguen pendientes al revisar sólo una parte del lote.

- Puntos 4 y 5 cubiertos con siete regresiones, 224 pruebas verdes y los 53 casos de PostgreSQL. Hay capturas sintéticas de referencia de tres láminas y dos historias.

- Las historias admiten voz de apertura, validan fechas y citas y conservan la foto. El recorrido de fotos pasó 25 casos. El de composición guardó dos cambios en un turno y terminó con las cuatro combinaciones de Chromium y WebKit a 390 y 1440. Se guardaron los cinco pares de imágenes sintéticas.

## Sorpresas y descubrimientos
El lector de motivos usa los límites del mapa si faltan fechas. La sesión compartida calcula en ese caso los últimos treinta días respecto a hoy.

Al cargar historias y páginas en el mismo proceso reproduje la pérdida del contexto de idioma en UiStudyCompare. Registrar el cargador sólo durante la importación conserva la caché compartida. El fallo observado localmente no identifica por sí solo la causa del incidente remoto.

El lector exige enteros en la salida del estudio. Si una dirección tiene entre una y cuatro menciones, se ocultan los complementos y el saldo. La gráfica además descartaba una dirección comprobada si otra era cero. Se conserva la protección y se muestran volúmenes cuando la dirección está incompleta.

Una fecha de la nota escrita con otros espacios disparaba la regla de cifra extra. La apertura sólo aceptaba portada, pregunta, base y respuestas, así que no era posible guardar una cita en ella. Las fotos con ambos márgenes oscuros necesitan un segundo encuadre.

## Registro de decisiones
- Usar el mismo mapa autorizado e intervalo local de la marca en ambos lectores. No modificar el motor, workers ni Fuentes. Los proveedores se simulan. La publicación del perfil corresponde al auditor.

## Resultado y retrospectiva
Los ocho grupos tienen controles sintéticos y pruebas de regresión. La galería de referencia se reconstruyó sin datos privados. Para repetir, ejecutar los tests de Studio, los de study-book en PostgreSQL desechable y el recorrido de CI, incluyendo las pruebas de fotos y de composición. Verificar en el registro local las capturas y los enlaces del PR. El auditor conserva la comprobación con la foto y los registros de la ejecución original, ausentes en el entorno local.

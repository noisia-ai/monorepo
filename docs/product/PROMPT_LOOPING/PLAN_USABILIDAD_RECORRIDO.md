# Usabilidad del recorrido de Studio

## Progreso

Base db5cc0cda. Reproducción con seis páginas reales, sesión y transporte sintéticos en Chromium y WebKit a 390, 768, 1440 y 1920 px. Primer cambio en UiPage, UiTable y `5.4 del documento 84. Siguen la familia de texto, las fichas móviles, la edición y entrega del brief y los cambios de Búsquedas, Importaciones, Alta y Consumo. Cada cambio se prueba y se entrega en una rama independiente de develop. La tabla, las capturas y los PR se registran por etapa en .data/codex/PROGRESO.md.

## Sorpresas y descubrimientos

El armazón limitaba toda el alta a 720 px. A 1920 quedaban 416 px de chat y 280 de ficha. En el brief el resumen terminaba cientos de píxeles antes que la acción de la cabecera. Consumo ya compartía límite en esta revisión.

## Registro de decisiones

Las páginas declaran su ancho útil en UiPage y conservan el borde inicial del armazón. La ficha del alta ocupa hasta 420 px y el chat hasta 720. Mantener la interfaz independiente del perfil y de la preparación de datos en curso. Conservar el permiso de sesión y la revisión elegida en cada lectura compartida. Sólo pruebas sintéticas y simulaciones locales. Las verificaciones de esquema corresponden al PostgreSQL de CI.

## Resultado y retrospectiva

Para repetir el control compilar los tokens, correr las pruebas de Studio y abrir las vistas con sesión sintética en scripts/studio-ui-browser.mjs. Medir el rectángulo de cabecera, la unión de los paneles visibles y el ancho del formulario o tabla dentro de la hoja. Verificar que al reducir el ancho se apilen los paneles sin desplazar el documento horizontalmente. Revisar los resultados de cada PR, incluidos verify y migrated-schema, antes de la entrega.

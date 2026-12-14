# Pendientes del sistema de Studio · 14 de diciembre de 2026

## Objetivo y alcance

Cerrar las variantes pendientes de Fuentes, Configurar tópicos y Contexto de marca. Alinear la navegación y la interfaz de Studio. Reparar los estados de publicación y la lectura de Tópicos y Lo que sabemos. Base de comparación fe1b4ad0 de develop. Un PR independiente por tema. Sólo componentes del sistema y datos sintéticos, sin acceso a ambientes, motor, bases ni proveedores.

## Progreso

| Trabajo | Evidencia y resultado |
|---|---|
| Fuentes #503 | Fuente preparada, formulario con zona horaria, comparación de consultas largas, historial, diagnóstico y vectores. Se comprobó el contenido del formulario sin enviarlo a proveedores. |
| Configurar tópicos #504 | Preguntas extensas, proceso activo, estudio terminado y editor alternativo con edición, lectura y denegación. Se comprobó la selección y edición en un catálogo de 24 conceptos. |
| Contexto de marca #505 | Panel clásico, formularios, revisión y acceso a la cotización según permiso. |
| Encabezados #506 | El H1 comparte etiqueta con la navegación. Se retiró Beta. Las pruebas comparan las dos traducciones y ejercitan las páginas en navegador. |
| Preparar y publicar #507 | Estados tipados de reporte, publicación y corrida, incluidos borradores y cancelación. |
| Red principal #508 | El pie compara la misma red con su participación anterior en puntos porcentuales. |
| Momentum #509 | Las exclusiones del cálculo alimentan el desplegable. Caso de 27 nombres entre 49 tópicos. |
| Sentimiento #510 | Contraste del neutral, estabilidad de la gráfica y comprobación del anillo pintado. |
| Serie temporal #511 | El intervalo diario llega hasta la fecha seleccionada. Los días ausentes no se interpretan como ceros. |
| Cobertura #512 | La respuesta inicial y las recargas del cliente conservan la disponibilidad y quitan los conteos de cobertura. Las ayudas internas se entregan al equipo. |

## Sorpresas y descubrimientos

- Los nombres largos y las fechas se solapaban en el historial. En el editor alternativo el estado de consolidación desplazaba el formulario.
- La dona llegó a dibujarse en los cuatro casos antes del cambio, con escaso contraste. La primera ejecución de la guardia de navegador con los nuevos datos detectó un desplazamiento que también se investigó retrasando las fuentes.
- La lectura de Monitoreo agrega por día observado. Un filtro más amplio que los datos terminaba dibujando un eje corto. El caso sintético reproduce el defecto, pero no permite fechar la última observación de una marca real.
- La proyección del cliente conservaba seis contadores internos. Ocultar una línea en pantalla habría dejado esos valores en la respuesta del servidor.

## Registro de decisiones

- Separar el nombre y la fecha del historial, mantener la zona horaria durante la búsqueda y situar la consolidación después del editor.
- Conservar el umbral de 20 en cada periodo. El crecimiento ya se ajusta por la variación del volumen total. Un mínimo proporcional excluiría temas de nicho con igual evidencia.
- Reservar al equipo los detalles de cobertura. Usar indicadores booleanos para distinguir un dato ausente de un cero explícito. El cliente conserva las cifras por etiqueta. Al cambiar de módulo sin recargar, la ayuda debe depender de los permisos de la sesión y seguir disponible para el equipo.
- Precargar los dos archivos de Product Sans de Studio. La guardia de desplazamiento conserva el límite anterior.

## Resultado y retrospectiva

Se probaron componentes y pantallas locales con respuestas simuladas a 1440 con ratón y 390 con toque, tanto en Chromium como en WebKit. Las 13 rutas con encabezado se comprobaron en ambos idiomas. Hay capturas locales anteriores y posteriores por tema en `.data/codex/pendientes`. La evidencia no mide el rendimiento de una base real ni reproduce sesiones autenticadas contra un servicio externo.

Para repetir la verificación, ejecutar `corepack pnpm --filter @noisia/studio typecheck`, `lint`, `test` y `build` en el mismo paquete y `node --test scripts/studio-ui-browser.mjs`. La suite de navegador cubre la galería y el recorrido de marca. Las variantes adicionales del editor y de permisos constan en la evidencia local. Al integrar las tres primeras ramas recalcular los recuentos de `ui-system.frozen.json` sobre el código resultante y comprobar que cada cifra desciende. Conservar en los controles compartidos el envío de valores de radio y la selección inicial, el foco y la obligatoriedad de campos.

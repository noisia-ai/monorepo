# Pendientes del sistema de Studio · 14 de diciembre

## Objetivo y progreso
Completar las variantes de Fuentes, Configurar tópicos y Contexto. Unificar H1 y navegación en ambos idiomas. Revisar estados de publicación, red principal, exclusiones de momentum, sentimiento, continuidad y privacidad de Monitoreo. PR independientes desde develop. La bitácora por variante y la evidencia local quedan en `.data/codex/PROGRESO.md` y `.data/codex/pendientes`.

- Fuentes. Se verificaron la preparación, historial, formulario, diagnóstico y vectores con datos sintéticos. El resto se comprueba por tema en su PR.

## Sorpresas y decisiones
Los nombres largos y la fecha del historial se solapaban. Se mantienen completos en filas separadas. La zona horaria conserva su valor durante la búsqueda. Se comprueba el FormData que recibe el manejador. Sólo se usan piezas compartidas.

## Resultado y retrospectiva
Para reproducir, arrancar las pruebas de Studio y `node --test scripts/studio-ui-browser.mjs`. Revisar cada variante en el armazón real con Chromium y WebKit, a 1440 con ratón y 390 con toque, antes y después. Revisar desborde, foco, desplazamiento, permisos y consola. Ninguna prueba requiere proveedores ni ambientes remotos. La prueba visual con datos sintéticos no mide rendimiento de la base.

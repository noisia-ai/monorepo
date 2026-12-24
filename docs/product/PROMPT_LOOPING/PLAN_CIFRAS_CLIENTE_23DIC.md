# Cifras del cliente en Escucha y Estudios · seguimiento C

## Objetivo y límites

En la vista cliente y en la vista previa de Escucha y Estudios, la base de volumen es la conversación recolectada en las fechas y filtros aplicados. Una etiqueta puede abarcar una parte de esa conversación. Las cifras del trabajo de clasificación, la muestra y la cobertura quedan fuera del JSON, del HTML y de la hidratación del cliente. Se mantienen la autorización, los permisos de evidencia, los recuentos de navegación y los diagnósticos privados. El cambio parte de develop en cf7d74282. No modifica la generación de los estudios, el almacenamiento ni las consultas. Toda comprobación usa datos ficticios.

## Progreso

- [x] Reproducir la clasificación parcial en Resumen en los dos idiomas. Comparar lector, administrador cliente y vista previa con el acceso interno.
- [x] Revisar la lectura inicial, el refresco, las preguntas y las tarjetas mensuales de Resumen. Revisar el tablero, el detalle del mapa y las rutas anteriores de Tópicos.
- [x] Probar Menciones y la apertura de un estudio publicado. Corregir también el informe anterior de Triggers & Barriers, incluido el texto para lectores de pantalla.
- [x] Contrastar el resultado en Chromium y WebKit, en escritorio de 1440 px y teléfono de 390 px.
- [x] Abrir [PR #939](https://github.com/noisia-ai/monorepo/pull/939) contra develop. Verificar la compilación de producción y el catálogo de ambos idiomas.
- [x] Corregir la prueba de galería que exigía al cliente dividir por las respuestas. Pasaron los cuatro casos de cliente y equipo en cada motor.
- El resultado definitivo de CI, incluido journey, se registra por commit en el PR y en la entrega de PROGRESO.md. El auditor decide la integración.

## Sorpresas y descubrimientos

El centro de la gráfica podía representar dos cosas distintas. En la reproducción sintética aparecía el tono mayoritario, 820, al aplicar el filtro de cliente. Con el componente anterior sin ese indicador aparecía la suma de tonos, 1,710. Las etiquetas positivas, neutrales y negativas del ejemplo son 615, 820 y 275. El volumen recolectado es 3,849. El detalle de un tópico aún enviaba el número sin clasificar. Las preguntas reconstruían la base al sumar las respuestas y el mapa dividía por las menciones asignadas. El informe anterior de estudios usaba la cifra codificada aunque ya disponía del corpus filtrado.

La primera galería esperaba 72.5 % para 145 respuestas de 200 con ambas audiencias. El simulador ahora aplica el lector real de preguntas. El cliente ve 0.4 % sobre las 34,802 menciones recolectadas. El equipo conserva el detalle sobre 200 respuestas. La prueba verifica también el cambio a una segunda pregunta.

## Registro de decisiones

- Usar la base del corte para porcentajes, balance, comparaciones y texto de ayuda. La gráfica deja el arco restante vacío. Al elegir un tono, el centro cambia a la etiqueta seleccionada. Quitar la selección restaura el total. Si falta la serie de volumen, usar el resumen de las mismas fechas y evitar el acumulado histórico.
- Recalcular el balance mensual con el volumen de su propia ventana. Usar el texto localizado que corresponde al nuevo cálculo. Si falta esa base, retirar sólo la tarjeta afectada o su comparación. El editor de mapa sin base compatible conserva los conteos de cada tópico y omite el porcentaje de asignadas para clientes.
- El adaptador de gráficas conserva por compatibilidad el campo sample_size como duplicado del conteo público de cada etiqueta o periodo. Las pruebas distinguen ese valor de una muestra interna. Los conteos de resultados filtrados y de páginas siguen permitiendo navegar sin revelar estadísticas de procesamiento.
- El tablero actual calcula la participación sobre el volumen del corte. Los estudios terminados ya entregaban resultados cualitativos sin publicar sus recuentos internos. Ambos conservan sus permisos.

## Reproducción y verificación

Desde apps/studio, con las dependencias del lockfile instaladas, ejecutar con Bash y sin credenciales de servicios.

```bash
node --require ../../scripts/journey/offline.cjs --test --test-concurrency=2 --import tsx \
  src/i18n/reader-messages.test.ts \
  src/lib/data-os/{signal-monitoring-pending-metrics-ui.test.tsx,signal-workspace-topics-ui.test.ts,signal-listening-map-reads.test.tsx,signal-listening-cycle-ui.test.ts,workspace-monitoring-insights.test.ts,signal-workspace-mentions-native-ui.test.ts,signal-finished-studies.test.tsx,signal-workspace-navigation-mounted.test.tsx,signal-workspace-topic-inspection-route.test.ts}
```

Para comprobar el navegador desde la raíz, ejecutar una vez con cada motor.

```bash
for engine in chromium webkit; do
  STUDIO_BROWSER="$engine" RUNNER_TEMP="$HOME/Documents/Noisia/auditor/codex/cifras-cliente-23/$engine" \
    node --require ./scripts/journey/offline.cjs --test --test-name-pattern='Brand shell|^Phone (client|team)-listening(-1440)?$' scripts/studio-ui-browser.mjs
done
```

## Resultado y retrospectiva

En la base original fallaron las 20 comprobaciones de Resumen de respuesta, HTML, propiedades e hidratación real. Fallaron además las de detalle, lectura mensual, preguntas, informes anteriores y volumen ausente. En la versión corregida se verificaron los mismos casos y las dos interacciones de la gráfica. Las 16 capturas comparativas, los registros de pruebas y la entrega final se conservan en Documents/Noisia/auditor/codex/cifras-cliente-23. Las pruebas y las instrucciones para repetirlas viajan con el cambio. El resultado definitivo de los controles remotos corresponde al último commit del PR.

# Analista en las pantallas de marca · 22 dic

El equipo debe poder preguntar desde Resumen, Tópicos, Menciones o Estudios y comprobar la respuesta en la misma población que está viendo. La rama es `codex/agente-analista` y el destino es `develop`.

## Progreso

- Inventario de los seis perfiles registrado en PROGRESO.md antes de cambiar el código.
- Cuatro regresiones reproducidas en insights y corregidas. Se verifican los filtros de la lista, la pertenencia del tópico, la dispersión y el lector compartido de interacciones.
- Se probaron además dos regresiones de gráficas sobre series por tópico y datos escasos. Los casos de evaluación 11 a 13 están disponibles en el evaluador.
- El recorrido aislado visitó las cuatro pantallas en Chromium y WebKit a 1440 y 390. La verificación final exige que el KPI de la lista filtrada coincida con la cifra visible antes de capturar.

## Sorpresas y descubrimientos

El mapa permite pertenencias superpuestas. La suma de los tópicos contaría algunas menciones varias veces. El contador animado podía enseñar una cifra intermedia al capturar. El diccionario comprimido de hidratación requiere descompresión antes del control de privacidad.

El recorrido remoto también reprodujo una espera al volver a abrir el enlace de historias después de Atrás. El paso de nueva visita usa el mismo documento nuevo que la corrección de #847 y verifica estado HTTP, ruta, posición, fragmento y privacidad. La navegación anterior con Atrás se sigue verificando en la misma pestaña.

## Registro de decisiones

Se reutilizan los lectores de cada pantalla para sus totales y los lectores de study-data para agregaciones compatibles. Si un filtro carece de representación se devuelve indisponibilidad. La herramienta de lectura de Analista admite gráfica, métrica y agrupación. Sólo el auditor publica esa versión. La biblioteca de estudios valida las columnas, bases y límites. Se usa el total verificado para una tendencia automática con celdas pequeñas y se explica la alternativa cuando se pidió un tipo incompatible.

Con la llegada del evaluador de #666 se reprodujo el rechazo del caso 61 y la consulta de una herramienta retirada de Fuentes. La simulación usa ahora el catálogo completo y comprueba las tarjetas del nuevo perfil. Las pruebas del evaluador pasan sin credenciales. Se conserva la reserva y el límite explícito de la ejecución real.

## Resultado y retrospectiva

Para repetir en local sin proveedor, ejecutar desde apps/studio `node --import tsx --test src/lib/agent-tools/{insights,platform}.test.ts`. Desde la raíz ejecutar `node --test scripts/eval/{conversaciones,analista}.test.mjs scripts/journey/privacy.test.mjs`, typecheck y lint. La comprobación con las dos resoluciones y los dos motores se encuentra en Studio journey, con las capturas de escucha. Los resultados de CI y las rutas de evidencia se registran en PROGRESO.md. Se reserva al auditor la evaluación real.

## Seguimiento de la revisión de #869

- Progreso. Comparación de las dos pantallas y del tópico seleccionado con PostgreSQL migrado, diez preguntas idénticas y pruebas del periodo del cliente y la tarjeta. Repetir data-readers.postgres.test.ts en PostgreSQL efímero, insights.test.ts y platform.test.ts en Studio.
- Descubrimientos. Las cifras coinciden en el corte corto. La validación de respuestas rechazaba series de más de 366 días aunque el periodo era válido. La ruta de métricas sólo evaluaba la consulta y dejaba cero referencias.
- Decisiones. Mantener los lectores de pantalla. Aceptar una cifra por día hasta los dos extremos del intervalo permitido. Usar el registro de referencias de study-data, que verifica el contenido ante conflictos. Acotar al calendario real del cliente tanto antes de planificar como al leer, incluyendo comparaciones.
- Resultado. 50 pruebas de PostgreSQL y 28 de Analista y plataforma en verde. La serie de 730 días llega completa. Las 19 sugerencias usan mensajes y las filas permanecen fuera de la gráfica.
- Seguimiento de CI. El catálogo compartido reserva «embudo» y «funnel» para el equipo. La sugerencia describe la conversión por etapas en los dos idiomas. Desde apps/studio, `node --test --import tsx src/i18n/reader-messages.test.ts src/lib/agent-tools/insights.test.ts` pasó de dos rechazos a 34 pruebas en verde sin cambiar la protección del lector.

## Revisión del 23 de diciembre

- Progreso. La suite de preguntas reprodujo la falta de datos de hoy y ayer, la comparación y el inicio del periodo dentro de la semana. La prueba con PostgreSQL usa la misma función resolve que la acción. Sólo se aporta la identidad sintética.
- Descubrimientos. La fuente anterior de prueba imponía UTC y ocultaba una diferencia de una mención en el borde del día. Resumen y Tópicos toman la zona del workspace.
- Decisiones. Intersectar los periodos relativos y cada comparación con el calendario vigente. Un día posterior a la última mención devuelve cero con su fecha real, sin trasladar otra cifra. Los extremos explícitos se verifican antes de planificar y de leer. Las 19 sugerencias en español usan artículo.
- Resultado. Repetir en Studio con node --test --import tsx src/lib/agent-tools/insights.test.ts src/i18n/reader-messages.test.ts y en la base desechable con el caso data-readers.postgres.test.ts. Incluye las dos pantallas y el tópico seleccionado.
- Seguimiento de CI. El arnés de business-features.test.ts cargaba la acción sin su módulo de alcance. Reproduje un fallo en 46 pruebas y pasaron las 46 al cargar los dos módulos reales. La prueba exige que tanto la pregunta directa como la apertura de capítulo comprueben el interruptor de la organización real y que ninguna acceda al workspace deshabilitado.

## Tercera revisión del 23 de diciembre

- Progreso. Siete casos en rojo cubrieron el tamaño de la semana y del mes, la comparación, el historial insuficiente, el fin de pantalla en hoy y la fecha de los datos en ambos idiomas.
- Descubrimientos. Intersectar los intervalos por separado comparaba cinco días con siete. La fecha final de pantalla también impedía consultar un periodo relativo.
- Decisiones. Derivar la ventana previa del intervalo efectivo. Si no cabe entera, omitir la comparación. Validar las fechas de pantalla cuando se usan y volver a validar el plan antes de leer. En un día vacío posterior al último dato se muestra esa fecha en la tarjeta.
- Resultado. En Studio, ejecutar `node --test --import tsx src/lib/business-features.test.ts src/lib/agent-tools/insights.test.ts src/i18n/reader-messages.test.ts`. Pasan las 53 pruebas. Las 51 pruebas de data-readers.postgres.test.ts pasaron en PostgreSQL local tras aplicar 366 migraciones.

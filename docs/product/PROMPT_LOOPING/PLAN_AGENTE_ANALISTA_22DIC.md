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

# Emociones en Escucha

Propuesta para revisión · 16 de diciembre · sin implementación ni llamadas.

## Qué decisión ayuda a tomar

Una entrega puede generar entusiasmo por recibir el producto, alivio porque llegó a tiempo o frustración porque tardó. La campaña, el soporte y el equipo de operaciones tomarían decisiones distintas. Propongo medir **una emoción expresada por la persona respecto al asunto de la conversación**. El sentimiento conserva su lectura aparte. Evitar inferir estados psicológicos, usar el tono de la marca como voz del consumidor o atribuir a quien comparte una noticia las emociones de su protagonista.

| Emoción | Señal mínima | Ejemplo sintético ES | Synthetic example EN |
|---|---|---|---|
| Entusiasmo · Excitement | Ganas explícitas de participar o celebrar | ¡Qué emoción estrenarlo mañana! | I can’t wait to try it tomorrow! |
| Confianza · Trust | Seguridad al depender del producto o servicio | Sé que puedo contar con el soporte. | I know I can rely on support. |
| Alivio · Relief | Se resuelve una preocupación previa | Por fin llegó antes del viaje. ¡Qué descanso! | It arrived before my trip. What a relief! |
| Inquietud · Concern | Temor a una consecuencia todavía incierta | Me preocupa que pierdan mi pedido. | I’m worried they might lose my order. |
| Frustración · Frustration | Obstáculo activo, enfado o esfuerzo repetido | ¡Otra vez se trabó al pagar! Ya me harté. | Checkout froze again. I’m fed up. |
| Decepción · Disappointment | Una expectativa queda incumplida | Me hacía ilusión y al final me dejó frío. | I was looking forward to it and felt let down. |

Un registro informativo o una valoración sin emoción explícita queda **sin señal**. Para ironía, emoción ajena o dos emociones igual de fuertes se admite **indeterminada**. Ante una secuencia clara manda el desenlace referido al mismo asunto. Conservar una abstención técnica aparte si falta contexto, hay restricciones o el clasificador carece de confianza. Ninguna de estas salidas es una séptima emoción. No descartar textos breves por su longitud.

## Cómo obtenerla

1. Fijar marca, versión de taxonomía, idioma, derechos y corte. Una observación por raíz deduplicada. Un comentario cuenta cuando es una raíz propia. Usar sólo el contexto autorizado y distinguir el autor del padre.
2. Seguir [ADR 015](../adr/015-signal-semantic-cascade-and-topic-contracts.md) y la [ruta vigente del piloto](PROMPT_LOOPING/PLAN_PILOTO_ETIQUETADO_MASIVO.md). Reusar vectores compatibles por huella de texto, modelo y segmentación. Calcular únicamente los faltantes. BERTopic guiado agrupa expresiones y conserva el ruido como estrato.
3. Sonnet 4.6 recibe **una muestra por grupo** con ejemplos centrales, frontera y contraejemplos. Devuelve pistas y ambigüedades para la rúbrica cerrada. No propagar por mayoría la emoción del grupo. Nunca Claude por mención.
4. Con la rúbrica ya evaluada, JEV clasifica cada raíz una sola vez entre las seis clases y las dos salidas de abstención. Comparar por clase la calibración y los errores en desarrollo. Congelar versión, umbrales y huella antes del conjunto reservado. Versionar también idioma, reglas de contexto y diccionario. Reintentar sólo fallos técnicos con la misma llave. Registrar reserva, consumo efectivo y estado por llamada.
5. Publicar en bloque un corte coherente, invalidar al retirar derechos y conservar la lectura anterior si falla la preparación. La [consulta actual](../../infrastructure/db/signal-workspace-monitoring-sql.ts#L75-L82) toma la última cadena de `emotion` por raíz. Antes de conectarla, exigir la versión del corte y separar las abstenciones. El lector actual por sí solo no demuestra que se haya efectuado esa medición.

## Acuerdo de dos jueces ciegos antes del ensayo

El estudio de acuerdo se hace una vez por versión de la rúbrica, fuera del procesamiento de marcas. El conjunto de referencia se prepara como parte del diseño y se puede reutilizar. El ensayo de JEV calcula el acuerdo de ambos archivos antes de su primera llamada pagada. Una corrida de Escucha nunca solicita aprobación ni espera a que alguien etiquete sus menciones. En la ruta operativa se conserva el juicio de Sonnet por grupo y la clasificación de JEV por raíz.

- Seleccionar 600 raíces sintéticas o autorizadas sin solapamiento de hilos. Reservar 400 aleatorias estratificadas por idioma, red y semana, y 200 difíciles por texto corto, ironía, mezcla, ruido y clases raras. Registrar pesos de selección. Informar el bloque difícil aparte para no alterar la prevalencia. Ocultar marca, sentimiento previo, grupo, predicción y dictamen del otro juez. Dos jueces ciegos Sonnet 4.6 reciben los mismos casos en lotes de 20 con orden distinto, la misma rúbrica bilingüe y el mismo contexto permitido. Cada juez trabaja en una sesión independiente, sin acceso al archivo del otro. Como comparten modelo, pueden coincidir en el mismo error. Este ejercicio de calibración queda separado de la ruta operativa de ADR 015.
- **Antes de gastar en el clasificador**, congelar ambos archivos y medir coincidencia exacta, matriz de confusión, acuerdo positivo por clase y κ de Cohen sobre las ocho opciones. Calcular intervalos del 95 % por remuestreo de hilos. Un acuerdo alto dominado por «sin señal» exige revisar las clases raras. Publicar internamente la matriz previa al arbitraje.
- Tras medir el acuerdo se ejecuta el ensayo de JEV sin esperar una decisión humana. Se informa por separado el resultado frente a cada juez y sobre los casos con consenso. La revisión humana se hace después del ensayo y examina también una muestra de coincidencias. Como criterio de diseño propongo revisar toda pareja que se confunda en más de una de cada cinco decisiones positivas. Si no se distinguen, ajustar definiciones o unir clases y medir de nuevo con casos inéditos. Resolver desacuerdos para la referencia conservando ambos originales. Respetar la división por hilo de 300 casos de desarrollo y 300 de prueba fijada antes de mostrar los lotes.
- En la prueba ciega medir precisión, exhaustividad, F1 macro, abstención, sesgo en puntos porcentuales y error por red e idioma. Comparar con la clase mayoritaria y con una predicción basada sólo en sentimiento. Si la evidencia de una clase es insuficiente, reservarla para el equipo y ampliar su muestra. La calidad se mide siempre. No hay requisito de precisión global de 90 %.

## Presupuesto de referencia en USD

Escenarios de planeación, sin consultar ambientes ni tarifas actuales. Para el corte de referencia usé las 102,401 raíces indicadas por el auditor. Supongo una pasada JEV con ocho opciones, comparable en volumen al piloto de 83,962 raíces [con USD 8.821096 de JEV](PROMPT_LOOPING/PLAN_PILOTO_ETIQUETADO_MASIVO.md#L473) y [USD 3.071449 de vectores](PROMPT_LOOPING/PLAN_PILOTO_ETIQUETADO_MASIVO.md#L284). Para cada grupo de mil raíces, redondeando hacia arriba, supongo 3,000 tokens de entrada y 400 de salida a [3 y 15 USD por millón](PROMPT_LOOPING/PLAN_TOPIC_CONSOLIDATION_SIGNAL_PARITY_2026-09-12.md#L189), USD 0.015 por grupo.

| Raíces | Grupos | Juicio por grupo en total | JEV | Con vectores existentes | Con todos los vectores nuevos |
|---:|---:|---:|---:|---:|---:|
| 102,401 | 103 | 1.545 | 10.76 | **12.30** | **16.05** |
| 500,000 | 500 | 7.500 | 52.53 | **60.03** | **78.32** |

Se redondea al final. Para N raíces, G grupos y F raíces sin vector, el costo del corte en USD es `N × 8.821096 / 83962 + G × 0.015 + F × 3.071449 / 83962`. Con el doble de grupos añadir 1.545 o 7.50. Las 600 predicciones iniciales representarían unos USD 0.063 de JEV, reutilizables si la versión queda congelada. Los dos jueces agregan un costo único estimado de USD 1.26 por versión de la rúbrica. Con 30 lotes por juez, 4,000 tokens de entrada y 600 de salida por lote, el cálculo es `2 × 30 × (4000 × 3 + 600 × 15) / 1000000`. El ensayo con JEV suma USD 1.323. Registrar consumo por llamada, con tope automático y recibo por lote. Las cifras excluyen revisión humana posterior, CPU, almacenamiento, reintentos y traducción. Validar tokens reales del piloto antes de extrapolar. Ninguna cantidad autoriza gasto.

## Qué ve el cliente

En [Escucha → Resumen](../../apps/studio/src/components/signal-v2/SignalV2BrandMonitoring.tsx#L1940), una tarjeta de barras ordenada por menciones con cada emoción y un enlace a Menciones con los mismos filtros, periodo, lente y permisos. Usar como denominador la conversación recolectada dentro de esos filtros. Si 120 de 1,000 expresan confianza, se muestra 12 %. Las barras pueden sumar menos de 100 %. Explicarlo en la ayuda. Comparar sólo cortes equivalentes. Cuando no hay medición válida, ocultar la tarjeta y conservar el resto de Resumen. Una medición completa sin emociones expresadas admite un estado vacío.

La respuesta de cliente sólo incluye etiqueta, cifra de conversación, proporción y comparación permitida. Excluir del JSON, HTML, hidratación y errores todo diagnóstico, muestra, acuerdo, cobertura, volumen procesado, costo, identificador de ejecución o explicación de modelo. El equipo revisa esas medidas en Procesamiento. Antes de publicar, verificar igualdad de cifras con Menciones, aislamiento entre organizaciones y revocación de evidencia.

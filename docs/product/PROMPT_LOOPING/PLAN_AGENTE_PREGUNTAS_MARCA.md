# Hito 4 · Preguntas en Panorama

## Alcance y progreso

El panel vive en Panorama. Requiere `NOISIA_AGENT_TOOLS_ENABLED` y `NOISIA_AGENT_INSIGHTS_ENABLED` en el servidor. Ambas deben estar activas y la segunda nace apagada. No hay migración ni permisos nuevos. Para desactivar, apagar la segunda. Un cambio de marca o filtro descarta la conversación visible. Los permisos se calculan de nuevo en cada solicitud. La respuesta se obtiene de nuevo al repetir la pregunta con la misma clave.

1. El servidor resuelve a la persona, el slug, la organización, la marca y el espacio activo. Comprueba el rol y la capacidad en cada lector. Cada herramienta usa el registro y la proyección comunes. El navegador no aporta los identificadores.
2. El equipo y los clientes con lectura pueden preguntar sin cotización. ⌘K abre Ask Noisia. En Panorama pasa el texto al editor sin enviarlo. Desde otras páginas de marca abre el panel de Panorama sin transferir el texto. El planificador Sonnet 5.5 recibe sólo la pregunta y responde con un plan cerrado. El término debe estar en la pregunta. Sólo el equipo recibe el gasto.
3. Panorama devuelve la serie del periodo. Menciones aplica los filtros y la búsqueda literal. Tópicos elige el mayor crecimiento absoluto en la misma instantánea de 0317. Las comparaciones usan el periodo anterior de igual duración. El día de la semana usa la vista de 0316 exclusivamente para el equipo. La consulta libre no interviene.
4. La pregunta sobre un informe abre el primer capítulo con resumen de la publicación visible elegida. Al abrir el enlace se vuelven a leer las publicaciones autorizadas y se comprueba la huella de contenido. Retirar o modificar ese contenido invalida el enlace.

## Decisiones y límites

- Una raíz con varias etiquetas cuenta una vez en el total. Las gráficas muestran cifras de sus propios lectores. No se suman las etiquetas para inferir la población. Si un filtro de Panorama no existe en Tópicos se informa la limitación. Los textos de evidencia son datos y se muestran sin pasarlos al proveedor.
- Para comparar posturas hace falta la correspondencia aprobada de cuatro etiquetas en el mismo mapa. `NOISIA_AGENT_POSITION_TOPICS` sólo en servidor admite un objeto por espacio. Cada valor es una lista de dos entradas con `label`, `support` y `opposition`. Las últimas dos son referencias públicas distintas del catálogo de Tópicos. Sin las cuatro referencias válidas no se infiere postura a partir del sentimiento.
- El servidor necesita la migración 0326 para el libro de recibos y `ANTHROPIC_API_KEY` sólo para la planificación pagada. Por actor y marca, 30 minutos de inactividad cierran la sesión. La reserva por pregunta cubre 8192 tokens de entrada y 1024 de salida. Al consumir el tramo de USD 0.10 la sesión se pausa, y Continuar amplía el tramo. Se conserva la idempotencia al reanudar o cambiar de sesión. No hay monto diario ni mensual. Una entrega incierta conserva la reserva. El recibo guarda consumo, plan, posiciones del término y huellas, sin preguntas ni evidencia. La tabla de recibos mantiene la llave al cambiar de sesión. PostgreSQL serializa las reservas por cuenta y libera el bloqueo antes del transporte. La prueba de CI compite por una misma llave y vuelve a leer su liquidación.
- La disponibilidad de la comparación de postura depende de la configuración de cada espacio. Los ejemplos de evaluación son sintéticos. No se probó la precisión del modelo remoto ni su costo real.

## Comprobación y retrospectiva

En `apps/studio`, `node --import tsx --test src/lib/agent-tools/insights.test.ts` ejecuta I1 a I3 con el servicio y transporte simulado. `node --import tsx ../../scripts/studio-questions-browser.mjs` abre el panel para ambos roles a 1440 y 390 en Chromium y WebKit. La prueba de PostgreSQL de CI `studio-classified-postgres-check.ts` compara las tres cifras con los lectores del producto para el mismo periodo y huso. El log marca `INSIGHT_PARITY`. El ensayo detectó que el primer tópico no siempre es el que más creció y que la primera publicación no siempre es la solicitada. Ambas selecciones tienen regresión.

## Ampliación del 16 de diciembre

Las dos semanas de volumen abarcan 14 días. Sólo una comparación explícita entre semanas separa dos periodos de siete días. El ensayo de navegador cubre la paleta, la edición y la reanudación con transporte simulado en ambos roles. Antes de activar, comprobar la tarifa y la disponibilidad de las tablas de recibos.

# Hito 4 · Preguntas en Panorama

## Alcance y progreso

El panel vive en Panorama. Requiere `NOISIA_AGENT_TOOLS_ENABLED` y `NOISIA_AGENT_INSIGHTS_ENABLED` en el servidor. Ambas deben estar activas y la segunda nace apagada. No hay migración ni permisos nuevos. Para desactivar, apagar la segunda. Un cambio de marca o filtro descarta la conversación visible. Los permisos se calculan de nuevo en cada solicitud. La respuesta se obtiene de nuevo al repetir la pregunta con la misma clave.

1. El servidor resuelve a la persona, el slug, la organización, la marca y el espacio activo. Comprueba el rol y la capacidad en cada lector. Cada herramienta usa el registro y la proyección comunes. El navegador no aporta los identificadores.
2. La persona con permiso de proceso del equipo ve el estimado antes de enviar. El planificador sólo recibe la pregunta, nunca el resultado ni las credenciales del espacio. La salida de Sonnet 5.5 debe cumplir el esquema cerrado y los literales deben existir en la pregunta. El resto de lectores usa interpretación local en español e inglés. Ningún lector cliente puede gastar ni recibir información de facturación.
3. Panorama devuelve la serie del periodo. Menciones aplica los filtros y la búsqueda literal. Tópicos elige el mayor crecimiento absoluto en la misma instantánea de 0317. Las comparaciones usan el periodo anterior de igual duración. El día de la semana usa la vista de 0316 exclusivamente para el equipo. La consulta libre no interviene.
4. La pregunta sobre un informe abre el primer capítulo con resumen de la publicación visible elegida. Al abrir el enlace se vuelven a leer las publicaciones autorizadas y se comprueba la huella de contenido. Retirar o modificar ese contenido invalida el enlace.

## Decisiones y límites

- Una raíz con varias etiquetas cuenta una vez en el total. Las gráficas muestran cifras de sus propios lectores. No se suman las etiquetas para inferir la población. Si un filtro de Panorama no existe en Tópicos se informa la limitación. Los textos de evidencia son datos y se muestran sin pasarlos al proveedor.
- Para comparar posturas hace falta la correspondencia aprobada de cuatro etiquetas en el mismo mapa. `NOISIA_AGENT_POSITION_TOPICS` sólo en servidor admite un objeto por espacio. Cada valor es una lista de dos entradas con `label`, `support` y `opposition`. Las últimas dos son referencias públicas distintas del catálogo de Tópicos. Sin las cuatro referencias válidas no se infiere postura a partir del sentimiento.
- El servidor necesita `REDIS_URL` para el libro de recibos y `ANTHROPIC_API_KEY` sólo para la planificación pagada. El tramo es de USD 0.10, con máximo diario de USD 1 por actor y marca. Se reserva antes del envío, y sólo una pausa registrada admite Continuar. Una entrega incierta conserva la reserva. El recibo guarda consumo, plan, posiciones del término y huellas, sin preguntas ni evidencia. La ventana de idempotencia es de 90 días. Usar Redis persistente sin expulsión y un espacio separado por ambiente.
- La disponibilidad de la comparación de postura depende de la configuración de cada espacio. Los ejemplos de evaluación son sintéticos. No se probó la precisión del modelo remoto ni su costo real.

## Comprobación y retrospectiva

En `apps/studio`, `node --import tsx --test src/lib/agent-tools/insights.test.ts` ejecuta I1 a I3 con el servicio y transporte simulado. `node --import tsx ../../scripts/studio-questions-browser.mjs` abre el panel para ambos roles a 1440 y 390 en Chromium y WebKit. La prueba de PostgreSQL de CI `studio-classified-postgres-check.ts` compara las tres cifras con los lectores del producto para el mismo periodo y huso. El log marca `INSIGHT_PARITY`. El ensayo detectó que el primer tópico no siempre es el que más creció y que la primera publicación no siempre es la solicitada. Ambas selecciones tienen regresión.

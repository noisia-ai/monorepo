# A.12 · Recuperación de capturas y estado por red

## Progreso

Partimos de develop en 1dbbb5b35. El objetivo es que una búsqueda interrumpida conserve las páginas que ya entregó, respete el límite aprobado y explique en Fuentes qué pasará con cada red. La verificación usa respuestas sintéticas, transporte simulado y PostgreSQL local con las migraciones completas. Quedan fuera UAT, compras reales, despliegues y fusiones.

- [x] Distinguir el final de Instagram, los rechazos y las fallas temporales del proveedor.
- [x] Probar la descarga de TikTok hasta el cierre y registrar códigos seguros.
- [x] Reanudar lecturas, acotar reintentos y continuar por la ruta de respaldo cuando se pueda.
- [x] Mostrar estado y cantidad por red en español e inglés, incluso en cero.
- [x] Aplicar el mercado aprobado donde la ruta lo admita y conservar la procedencia de cada fila.
- [x] Evitar inferencias débiles y recorrer sólo los lotes pertinentes al completar etiquetas.

## Sorpresas y descubrimientos

Una operación completada puede contener un HTTP 504 del proveedor. Releer el mismo resultado devuelve el mismo error. El adaptador ahora distingue ese caso de una descarga interrumpida. En Instagram la combinación exacta de COMPLETED, costo cero, found falso, data nula y reason not_found equivale a una página vacía. Los formatos inesperados siguen siendo errores.

La descarga sintética de 1,2 MB con cursor numérico, 30 publicaciones y 15 en el periodo pasó incluso antes de la corrección de diagnóstico. El cierre guardó el recibo de 1880 microdólares y limpió el punto de recuperación. La causa histórica de TikTok queda sin comprobar. Las pruebas de error sí reprodujeron la pérdida de la causa. Se distinguen download, size, format, timeout y storage, incluido el cierre en base de datos, sin volcar contenido ni enlaces.

## Registro de decisiones

- Un 429 o 5xx final con costo cero explícito permite volver a pedir la página tras 20 segundos. Si vuelve a fallar, se pasa al respaldo tras 25 segundos cuando existe. El respaldo admite un reintento. Los demás 4xx son rechazos. Al agotar las opciones se importan las páginas anteriores y se conserva el estado parcial. Ese cierre permite continuar la captura diaria.
- Un acuse de Monid pendiente de conciliación conserva su reserva. Tras cinco lecturas fallidas, el programador recupera el mismo intento y permite dos lecturas más, con esperas de 320 y 640 segundos. Un resultado desaparecido o irrecuperable cierra el intento con el cargo conocido o, si se desconoce, con la reserva máxima. Sin acuse verificable se requiere revisión para evitar duplicar la compra.
- El respaldo descarta el cursor específico del proveedor anterior. Antes de otra compra se revisan autorización, saldo, cuota y tope de la misma corrida. Un respaldo vacío ya utilizado cuenta como tal para la exploración. Si Maps encuentra un lugar pero agota las solicitudes de reseñas, la prueba del término se cierra y el siguiente puede avanzar. La reparación de ubicación de Maps sigue a cargo de dispatch.
- Fuentes agrupa por red de la revisión vigente, incluye la captura diaria y cuenta menciones canónicas importadas. Explica reintentos, pausas, fallas y resultados parciales sin mostrar importes ni identificadores del proveedor.

### Mercado de TikTok

| Ruta en el adaptador | Comportamiento |
| --- | --- |
| ScrapeCreators, /tiktok/search-keyword | Sólo se envía region cuando hay un único mercado reconocido. Es el país del proxy. La [referencia de búsqueda](https://docs.scrapecreators.com/v1/tiktok/search/keyword/) no documenta un parámetro de idioma. El [ejemplo de Monid](https://monid.ai/blog/guides/tiktok-data-behind-an-ai-video-ad) muestra resultados diversos. |
| UnlimitedScrapers, /tiktok/search-keyword | El [esquema público](https://api.unlimitedscrapers.com/openapi.json) de búsqueda de videos v1 y v2 no declara filtros de idioma o región. Se conservan consulta, periodo, cantidad, campos y cursor del adaptador. |
| AnyAPI, /tiktok.video_comments y EveryInfra, /tiktok/comments | Se recogen comentarios de la URL encontrada con su paginación. Las recetas actuales no envían región ni idioma. |

El país nunca excluye filas por omisión. Se conservan las etiquetas de origen, incluidas region y desc_language. Si falta idioma, se quitan menciones, enlaces y hashtags antes de inferir. Se requieren cuatro palabras, 16 letras, confianza de al menos 0,35 y ventaja de 0,15 sobre el segundo idioma. Completar etiquetas preserva valores existentes, incluidas inferencias históricas. El recorrido usa lotes completados de Monid, membresías paginadas y coincidencia de source_file_id, fuente y espacio de trabajo.

## Resultado y retrospectiva

Para repetir la comprobación desde la raíz con dependencias instaladas, ejecutar estas pruebas. Para las integraciones usar únicamente la base efímera migrada del flujo PostgreSQL de CI.

- `node --import tsx --test services/workers/src/providers/monid.test.ts`
- `cd apps/studio && node --import tsx --test scripts/journey-source-history.test.tsx`
- `node --import tsx --test --test-concurrency=1 infrastructure/db/migrations/signal-mfp-connectors.integration.test.ts infrastructure/db/migrations/signal-mfp-continuous.integration.test.ts`

Las pruebas fallaron primero en fin de lista, HTTP interno, diagnóstico, reanudación, estado por red, mercado, idioma y plan de consulta. Pasaron tras las correcciones, incluidas las de respaldo vacío y continuidad diaria. La prueba de 93 000 filas sintéticas comprueba el plan de ejecución por página y recorre 4000 filas de Monid. Los tiempos locales no predicen los de un entorno real. El cierre de CI, incluido journey, se registra con el commit evaluado en la entrega al auditor.

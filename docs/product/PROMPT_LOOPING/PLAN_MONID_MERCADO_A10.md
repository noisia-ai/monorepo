# A.10 · Idioma del mercado y etiquetas de Monid

## Progreso

- [x] Rebasar #940 sobre develop y verificar sus diez controles, incluido journey.
- [x] Reproducir la pérdida de idioma en consultas, capturas diarias e históricas. Propagarlo desde la revisión aprobada de la marca y usar el idioma del paso o plan como respaldo.
- [x] Probar extracción, detección local y reutilización de páginas. Comprobar la mención y su observación en PostgreSQL.
- [x] Probar simulación, aplicación, aislamiento y segunda aplicación del recálculo.
- [x] Medir la mezcla sintética sin credenciales. La entrega y el estado de CI se registran en PROGRESO.md, sección «Para el auditor · A.10».

## Sorpresas y descubrimientos

El importador de CSV normaliza códigos por truncamiento. No encontré un detector por texto en esa ruta. El adaptador y el recálculo comparten ahora `infrastructure/db/monid-labels.ts` y tinyld 1.3.4, local y sin servicios externos. El idioma reconocido del proveedor prevalece. La detección sobre un máximo de 4096 caracteres puede equivocarse en textos cortos o mixtos. Sin idioma identificable, por ejemplo solo un emoji, se deja nulo. La columna es de dos caracteres.

El objeto de recuperación se elimina al liquidar el intento. Las páginas reutilizables conservan filas normalizadas. Una ubicación descartada antes de guardar el CSV puede ser irrecuperable. El recálculo lee el texto y los campos retenidos en `raw_metadata.row`. No restaura objetos caducados ni altera observaciones firmadas.

## Registro de decisiones

La revisión aprobada del mismo cliente determina el idioma incluso para pasos antiguos. México da `es` con una conversación en inglés. Mercados con idiomas distintos conservan el idioma de respaldo. La clave de reutilización incluye el cuerpo enviado. Se conserva la consulta aprobada y se evita añadir un filtro de país por defecto. Una restricción geográfica explícita ya presente en el término o la ubicación de Maps se conserva.

| Red | Búsqueda principal y respaldo | Alcance del idioma |
|---|---|---|
| X | [EveryInfra](https://everyinfra.com/en/blog/apify-twitter-scraper-alternative) y [Apify](https://apify.com/apidojo/tweet-scraper) | Operador `lang:es` en `keyword` y `tweetLanguage: es` en el respaldo. |
| Noticias | [EveryInfra](https://everyinfra.com/en/google-news-api) y [LiteScrape](https://litescrape.com/docs/google-news) | Idioma de edición mediante `language` y `hl`. Puede haber artículos en otro idioma. Sin `country` ni `gl`. |
| TikTok | [ScrapeCreators](https://docs.scrapecreators.com/v1/tiktok/search/keyword/) y [UnlimitedScrapers](https://unlimitedscrapers.com/docs) | Búsqueda por palabra y periodo. No se usa una región como sustituto de idioma. |
| Instagram | AnyAPI y EveryInfra | Hashtag exacto. Agregar un operador cambiaría el hashtag. |
| Facebook | AnyAPI | Texto, fechas y límite. Sin parámetro de idioma confirmado para `facebook.search_posts`. |
| YouTube | Crawl4AI | Texto, límite y cursor. Sin parámetro de idioma confirmado para `/youtube/search`. |
| Maps | Crawl4AI | Lugar de búsqueda y reseñas por identificador. La ubicación de búsqueda nunca acredita el país de una reseña. |

Se usaron contratos locales y documentación pública. No se ejecutó [inspect autenticado](https://docs.monid.ai/cli/inspect.html) ni una compra. En rutas sin selector de idioma confirmado se conserva la petición compatible. Los comentarios se consultan por URL o identificador. Toda fila devuelta sigue a la ingesta aunque difiera del idioma solicitado. Se priorizan país y lugar de la publicación, después autor, página, medio o canal. Maps también puede usar el país del lugar devuelto. No se geocodifican ciudades ni se deduce el país del texto, idioma o brief.

## Ejecución para el auditor

Desde la raíz, con DATABASE_URL y el UUID del espacio en WORKSPACE_ID. Para una base remota aislada, verificar el destino y configurar NOISIA_REMOTE_DATABASE_TARGET con el valor correspondiente (staging, preview o throwaway) y NOISIA_MONID_LABELS_ALLOW_REMOTE=true. Se aplican las protecciones de lectura y escritura de seeds/connection.ts.

```sh
corepack pnpm --filter @noisia/db exec tsx scripts/backfill-monid-labels.ts --workspace "$WORKSPACE_ID"
corepack pnpm --filter @noisia/db exec tsx scripts/backfill-monid-labels.ts --workspace "$WORKSPACE_ID" --apply
corepack pnpm --filter @noisia/db exec tsx scripts/backfill-monid-labels.ts --workspace "$WORKSPACE_ID"
```

La primera orden simula. Revisar los totales antes de aplicar. Solo entran menciones con etiquetas incompletas cuyo lote de origen Monid v1 está completo y coincide en espacio y fuente. Cada lote de hasta 500 filas se guarda por separado y se puede reanudar repitiendo el comando. Se respetan las etiquetas existentes. Si se recupera el idioma y existe idioma del brief se actualiza también `language_mismatch`. Se mantienen los disparadores de invalidación de Signal.

`scanned` cuenta candidatas, `changed` filas recuperables y `written` filas actualizadas. `missingLanguage` y `missingCountry` cuentan las que seguirían sin señal. Sin altas concurrentes la última simulación debe dar `changed=0` aunque queden nulos.

## Resultado y retrospectiva

Reproducir con `node --import tsx --test services/workers/src/providers/monid.test.ts`. La prueba de integración vive en `signal-mfp-connectors.integration.test.ts` y utiliza el PostgreSQL desechable de CI.

| Red | Entrada | Devueltas | Español | Con idioma | Con país |
|---|---:|---:|---:|---:|---:|
| X | 3364 | 590 | 590 | 590 | 589 |
| Facebook | 388 | 388 | 387 | 388 | 387 |
| Noticias | 190 | 190 | 190 | 190 | 189 |
| Instagram | 141 | 141 | 141 | 141 | 140 |
| YouTube | 15 | 15 | 15 | 15 | 14 |
| Total | 4098 | 1324 | 1323 | 1324 | 1319 |

X simula 590 es, 1650 en, 302 ja, 185 zh, 117 pt, 78 id, 77 fr y 365 restantes asignadas a de. El simulador interpreta el operador recibido. En las demás redes se sintetizaron textos sin código, incluido uno en inglés que se conserva. Las señales geográficas sintéticas rotan entre MX, AR, US y ES y falta una por red. Estas cifras prueban el contrato y las ausencias deliberadas. No predicen la cobertura de la base histórica.

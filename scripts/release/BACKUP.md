# Inventario privado antes del corte

El auditor ejecuta el inventario desde la raíz. El plan local `node scripts/release/backup.mjs` no conecta a ningún servicio. El inventario real lee cada tabla pública y descarga cada objeto para calcular su SHA-256. Reservar tiempo y capacidad de transferencia. El resultado es un manifiesto de comparación. Los archivos, el respaldo de Postgres y la recuperación de Redis se guardan aparte.

1. Detener admisión y drenar escrituras. Guardar en el registro privado los despliegues activos de Studio y workers, la versión de sus variables y el historial SQL aplicado sin huecos. Tomar los SHA completos de cada despliegue en Railway, no de la rama local. Contrastar con los recibos del release. Un SHA identifica código, no la configuración de una reconstrucción.
2. En una sesión protegida cargar únicamente las referencias necesarias. No pegar valores en la terminal, capturas ni PR. Usar un rol de lectura con visibilidad completa. Una política que pudiera filtrar filas detiene el conteo. El script exige TLS verificable al host directo, la referencia del proyecto coherente en ambos servicios y el puerto explícito. No admite parámetros de conexión ni redirecciones de Storage.
3. Conservar el archivo de salida fuera del repositorio, con permisos privados. Ejecutar `node scripts/release/backup.mjs --execute --target promote-uat` desde esa sesión. Guardar sólo la salida JSON completa si el proceso termina con código cero. Repetir la verificación en la restauración aislada con los pines de ese proyecto y la misma clave de alias.
4. Comparar `counts`, `storage` y `migration`. El orden es estable. Cada bucket y objeto tiene un alias HMAC. Se conservan duplicados y buckets vacíos. Si falta un objeto, el tamaño no coincide, el catálogo cambia, falla un permiso o hay timeout, no se emite un manifiesto parcial. Mantener congeladas las escrituras e investigar antes de abrir tráfico.

| Fuente privada | Nombres necesarios |
|---|---|
| Registro del corte | `RELEASE_TARGET` (promote-uat), `RELEASE_STUDIO_SHA`, `RELEASE_WORKER_SHA`, `RELEASE_APPLIED_THROUGH` |
| Proyecto y conexión directa | `RELEASE_PROJECT_REF`, `RELEASE_DB_HOST`, `RELEASE_DB_PORT`, `RELEASE_DB_NAME`, `RELEASE_DB_USER`, `DATABASE_URL` |
| Objetos privados | `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` |
| Gestor de secretos | `BACKUP_INVENTORY_KEY` independiente, aleatoria de al menos 32 caracteres, estable al verificar la copia |

El conteo usa una instantánea de sólo lectura, con las particiones incluidas en su raíz. Las tablas sin nombre reconocido en las migraciones reciben alias. La última versión sale de los archivos SQL numerados del checkout. Se cotejan la función de cargos y el disparador de interpretaciones, y desde 0345 también las tablas y disparadores declarados en los archivos a ambos lados de `RELEASE_APPLIED_THROUGH`. También comprueba columnas y validación del diario, índices concurrentes válidos, procedencia de decisiones, avance de importación, recuperación por página y retiro de las dos funciones antiguas cuando el archivo correspondiente existe en el corte. El control rechaza versiones desconocidas y cortes parciales. Si una migración cambia sólo datos o funciones, o retira una marca anterior, añadir un marcador específico antes de promover. El catálogo sólo da indicios del esquema aplicado. El resultado identifica como declarados los SHA y la última migración. Comprobar también el historial completo, pues un disparador presente no prueba que se aplicó toda la secuencia.

La lectura de Storage ocurre fuera de la transacción larga. Dos consultas de catálogo enmarcan las descargas. Esto no sustituye detener las escrituras ni demuestra que la copia sea restaurable. En CI, PG17 aporta los conteos y marcadores reales con un catálogo y un transporte de Storage sintéticos.

### Al añadir una migración

La 0396 se reconoce por dos columnas de recuperación y tres restricciones validadas, una por tabla. Un resultado intermedio entre cero y cinco falla tanto antes como después del corte. Para 0397 y 0400 bastan la tabla de sesiones y el índice concurrente válido, respectivamente.

En el mismo PR revisa qué detecta `scripts/release/backup.mjs` para el archivo numerado. Se reconocen las tablas, los disparadores nuevos y los índices concurrentes listos y válidos. Para un cambio de columnas, restricciones o funciones, añade una señal de catálogo específica en `verifyMigrationCut`, su cantidad esperada en `lateMarkers` y casos de ausencia, presencia y aplicación parcial en `backup.test.mjs`. Una función reemplazada necesita una señal que distinga ambas definiciones. Si cambia una señal anterior, ajusta los dos cortes. Si el catálogo no permite distinguirlos, conserva el rechazo y documenta la evidencia que falta.

Ejecuta `node --test scripts/release/backup.test.mjs`. El recorrido verifica el último corte antes de cargar datos sintéticos y la integración de PostgreSQL 17 comprueba el inventario completo con almacenamiento simulado. El valor declarado en `RELEASE_APPLIED_THROUGH` corresponde al último archivo aplicado en el destino, que puede ir detrás de la rama.

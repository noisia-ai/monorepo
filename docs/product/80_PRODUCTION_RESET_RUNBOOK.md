# Producción de Studio · 12 de diciembre de 2026

## Arranque y comparación del corte · 16 de diciembre

En Studio, `next start` comprueba los requisitos en la fase de servidor de producción. Compilar, ejecutar pruebas y usar el servidor de desarrollo no exigen credenciales. En workers se comprueban después de cargar el entorno y antes de crear clientes y colas. Ambos usan `infrastructure/db/runtime-environment.mjs`. Al arrancar se listan las funciones activas y nombres de variables. Si falta alguna, el proceso termina y enumera los nombres por función sin mostrar valores. Corregir en el gestor del servicio y repetir el arranque. Conservar las comprobaciones adicionales del perfil UAT mientras corresponda.

### Cambios de configuración desde el 12 de diciembre

La columna de ausencia describe el arranque con la función indicada activa. Las banderas sólo habilitan funciones cuando se activan explícitamente. Las opciones de organización no reemplazan el interruptor del servicio ni los controles de acceso. La búsqueda híbrida y las preguntas se preparan para #603 y #568, respectivamente. Comprobar el commit elegido antes de habilitarlas.

| Servicio | Variable | Cuándo se exige | Si falta |
|---|---|---|---|
| Ambos | `DATABASE_URL` | Siempre | No arranca la conexión a datos |
| Ambos | `REDIS_URL` | Siempre | No arrancan colas ni coordinación |
| Ambos | `SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY` | En pareja al configurar almacenamiento | Una pareja parcial impide arrancar. Sin ambas no hay archivos |
| Studio | `KINDE_POST_LOGIN_ALLOWED_URL_REGEX` | Opcional, patrón válido si se define | Una expresión inválida detiene el arranque. Comprobar origen y ruta de continuación en el paso 2 |
| Studio | `RESEND_API_KEY` | Invitaciones, parte del servicio de producción | Sin llave se puede crear el acceso sin enviar correo |
| Studio | `RESEND_FROM_EMAIL` | Invitaciones, dominio verificado | Si se omite, se usa el remitente de respaldo |
| Studio | `NOISIA_CONVERSATIONAL_ONBOARDING` | Opcional | Se ocultan las entradas de alta |
| Studio | `NOISIA_AGENT_TOOLS_ENABLED` | Interruptor general | Sin herramientas, brief asistido ni preguntas |
| Studio | `NOISIA_AGENT_ENABLED` | Opcional con herramientas | No inicia sesiones administradas |
| Studio | `ANTHROPIC_API_KEY` | Herramientas con agente administrado o preguntas activas | No arranca esa configuración |
| Studio | `NOISIA_AGENT_<PERFIL>_ID` | ALTA con agente administrado, BRIEF con el chat de brief, ANALISTA con preguntas, ESTUDIO con estudios, CLIENTE con preguntas o estudios, FUENTES con brief, fuentes y conectores | Identidades distintas por perfil |
| Studio | `NOISIA_AGENT_ENVIRONMENT_ID` | Agente administrado | No arranca sin entorno |
| Studio | `NOISIA_AGENT_<PERFIL>_VERSION` | Agente administrado, entero positivo | No arranca sin versión válida |
| Studio | `NOISIA_AGENT_BUDGET_CENTS` | Agente administrado, entero de 1 a 10000, mínimo 4 con estudios o preguntas | No arranca sin tope válido |
| Studio | `NOISIA_AGENT_BRIEF_ENABLED` | Opcional con el agente administrado | No hay sesión de brief compartido |
| Studio | `NOISIA_AGENT_SOURCES_ENABLED` | Opcional con brief y conectores | Sin planificación asistida de fuentes |
| Studio | `NOISIA_AGENT_INSIGHTS_ENABLED` | Opcional con herramientas | Preguntas desactivadas |
| Studio | `NOISIA_AGENT_POSITION_TOPICS` | Opcional para preguntas | Sin correspondencias de postura específicas del espacio |
| Ambos | `NOISIA_CONNECTORS_ENABLED` | Opcional | Sin conectores ni tráfico |
| Ambos | `NOISIA_CONNECTOR_TRAFFIC_ENABLED` | Opcional con conectores | Se conserva la configuración sin capturar |
| Workers | `NOISIA_CONNECTOR_QUEUE_NAMESPACE` | Tráfico activo, exclusivo del ambiente | No arranca la captura |
| Workers | `MONID_API_KEY` | Tráfico activo y cuenta Monid activa | Se comprueba antes de iniciar los consumidores |
| Workers | `SENTIONE_FREE_API_KEY` | Tráfico activo y cuenta SentiOne activa | Se detiene el arranque. No se sustituye por la credencial de pago |
| Workers | `CONNECTOR_TEST_MAX_MENTIONS_PER_SLOT` | Excluir de producción | Sin reducción propia del ensayo |
| Ambos | `NOISIA_STUDY_AUTHOR_INPUT_USD_PER_MTOK` | Opcional, positiva cuando `NOISIA_SIGNAL_LISTENING_ENABLED` está activo | Tarifa de entrada predeterminada de la sección siguiente |
| Ambos | `NOISIA_STUDY_AUTHOR_OUTPUT_USD_PER_MTOK` | Opcional, positiva cuando `NOISIA_SIGNAL_LISTENING_ENABLED` está activo | Tarifa de salida predeterminada de la sección siguiente |
| Ambos | `NOISIA_WORKSPACE_EMBEDDINGS_PROVIDER_ENABLED` | Opcional | Búsqueda sólo por texto y sin generación de vectores |
| Ambos | `VOYAGE_API_KEY` | Proveedor de vectores habilitado | Configuración incompleta impide arrancar. Un fallo de transporte durante una búsqueda conserva el texto |
| Workers | `TYPESAFE_API_KEY` | Proveedor JEV habilitado | Se detiene el arranque |
| Workers | `NOISIA_MONITORING_INSIGHTS_ANTHROPIC_API_KEY` | Interpretaciones de Monitoreo habilitadas | Se detiene el arranque |
| Workers | `ANTHROPIC_API_KEY` | Motor y juicio habilitados o interpretación sin credencial dedicada | Se detiene el arranque |
| Workers | `NOISIA_MASS_LABELING_ANTHROPIC_API_KEY` | Alternativa para la interpretación masiva | Sin ella el perfil masivo usa la general. Si sólo existe la dedicada, no habilitar trabajos de otros perfiles que requieren la general |

### Orden y paridad de esquema

El [inventario de este corte](80_MIGRATIONS_2026-12.txt) enumera los 370 archivos de `14747d187` en el mismo orden que `db:smoke:migrations`, desde 0000 hasta 0408. Los saltos son intencionales. No incluir reservas de otros PR antes de integrarlos. Cada PR que añade una migración debe actualizar el inventario en el mismo commit, incluso si ocupa un hueco. Al cerrar el corte regenerar desde el commit exacto y cotejar con el registro de aplicación del auditor. En la promoción del mismo clúster sólo corresponden los pendientes. No volver a aplicar los ya ejecutados. Los archivos que terminan en `_concurrent.sql` se ejecutan por separado en autocommit y se comprueba la validez del índice antes de continuar.

```sh
git ls-tree -r --name-only "$COMMIT" infrastructure/db/migrations/ | LC_ALL=C sed -nE 's|^infrastructure/db/migrations/([0-9]{4}_[^/]+\.sql)$|\1|p' | LC_ALL=C sort
```

El auditor guarda una referencia de UAT tras la última migración prevista y antes de mover los dominios. Repite la misma [consulta de huellas](../../scripts/release/schema-fingerprints.sql) después de promover, con el mismo propietario, versión mayor y ruta de esquemas. En psql, desde la raíz, sobre la conexión correspondiente:

```sql
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL search_path=pg_catalog, public, agent_read, extensions;
\i scripts/release/schema-fingerprints.sql
ROLLBACK;
```

Comparar todas las filas por sección, cantidad y SHA-256. Una diferencia exige localizar el objeto antes de avanzar. La consulta cubre relaciones, columnas, índices y su validez, restricciones, vistas, secuencias, tipos, políticas, RLS, funciones, disparadores, permisos de tabla y columna y extensiones de los esquemas de aplicación. No acredita contenidos, la posición de las secuencias, servicios externos ni el historial de ejecución. Completar con `verify-public-schema.sql` y la inspección de rutinas del paso 1. No usar el esquema de la producción antigua como referencia de UAT.

## Tarifas del autor de estudios

Studio y worker comparten `NOISIA_STUDY_AUTHOR_INPUT_USD_PER_MTOK` y `NOISIA_STUDY_AUTHOR_OUTPUT_USD_PER_MTOK`. Para Sonnet 5.5, si se omiten, usan 2 y 10 USD por millón de tokens, respectivamente. Ambas son configuración de precio, sin secretos. Si cambia la tarifa, actualizar los dos servicios juntos. Un valor vacío, negativo o inválido impide la escritura guiada. La estimación cubre cuatro lecturas y una consolidación con la salida presupuestada de la receta, 4.096 tokens de contexto por llamada y aproximadamente 3,2 caracteres por token. Se estima también una relectura por paso con la salida completa permitida, hasta 12.000 caracteres de la respuesta previa y 64 tokens para el diagnóstico. El total contempla diez despachos posibles. Cada despacho sigue sujeto al tope y al recibo de consumo. El equipo ve la estimación antes de crear el estudio.

## Promover UAT

**Procedimiento vigente para NOI-140, 141, 59, 142 y 160.** Studio y worker siguen en `studio-uat` y `workers-uat`. Se conserva su Postgres, Storage y Redis. Es el único ambiente de producto hasta el primer cliente. El sitio público queda en su servicio y revisión actuales. La producción anterior queda pausada durante unas dos semanas, sin borrar proyectos, datos ni código. Ninguno de estos pasos se ejecutó en ambientes para preparar el documento.

El [contraste de variables](80c_VARIABLES_23_DIC.md) complementa el inventario del apartado 7. En CI, `verify` corre `node scripts/release/plan.mjs --develop --through latest`, repite el plan con HEAD y ejecuta `node scripts/release/smoke.mjs` sin credenciales. El último archivo de cada árbol simula el punto de llegada. Nunca acredita la última migración aplicada. Las opciones de simulación se rechazan en modo de ejecución. En PostgreSQL 17 la verificación exige cero hallazgos, incluida la presencia del lector de 0316.

### 1. Preparar el corte

1. **Auditor.** Registrar en el inventario privado el SHA de cada despliegue activo, proyecto, ambiente, servicios, dominios, DNS y TTL, aplicación de identidad, conexión a datos, nombres de buckets y colas, versión de configuración y última migración aplicada. Sólo referencias al gestor de secretos. Anotar también el SHA de rescate y el último momento en que ambos sistemas admitieron escrituras. Comprobar los dos checks del SHA elegido de develop.
2. **Fundador con Railway y DNS.** Contrastar las referencias del repo con la consola. El origen mencionado para pruebas es `studio-uat-uat.up.railway.app`, el destino previsto es `studio.noisia.ai`. El dominio raíz `noisia.ai` y su alias `www` deben seguir sirviendo exactamente la web actual. Guardar los destinos DNS originales y reducir previamente el TTL de Studio. Si un nombre difiere, usar los registros reales en todo el procedimiento. Nunca cambiar el dominio raíz para promover Studio.
3. **Fundador con GitHub y Railway.** Mantener main y sus protecciones. Desconectar los despliegues automáticos de Studio y workers antiguos desde main y de los promovidos desde cualquier rama mientras haya un solo ambiente. Registrar la revisión del sitio y conservar su fuente y sus reglas independientes. No sustituir main por develop. Para desacoplar la web en el futuro, crear una rama de preservación desde el SHA exacto de la web con su lockfile y paquetes. Comparar antes de apuntar el servicio a ella. El sitio sigue donde está durante este corte.
4. **Auditor.** Desde el checkout de integración, ejecutar `node scripts/release/site.mjs origin/main origin/main` como control y `node scripts/release/site.mjs "$SITE_BEFORE" "$SITE_AFTER"` con referencias reales antes y después de cualquier cambio de fuente. Exige igualdad de rutas de App Router (incluidos patrones dinámicos), árbol web, configuración de build, paquetes y dependencias. No prueba slugs publicados ni contenido de CMS. Comparar además sitemap, portada en ambos idiomas, rutas retiradas, un detalle y un recurso estático por HTTP. En el corte d2e30e66 frente a 0811ce4c el control dio 25 frente a 18 patrones, 24 bajas y 17 altas. El cambio de paquete en `apps/website/railway.json` explica por qué una sustitución es peligrosa.
5. **Fundador con Supabase.** Verificar respaldo recuperable y retención de ambos proyectos, guardar también objetos de buckets privados y su inventario de tamaños y hashes. Los [respaldos de la base](https://supabase.com/docs/guides/platform/backups) no incluyen esos objetos. Ampliar el cómputo del proyecto UAT con margen de conexiones y disco, conservar los endpoints y comprobar reconexión del pool. Asegurar que los usuarios, organizaciones, datos de prueba e invitaciones existentes tienen un destino conocido. Desactivar accesos de prueba y aislar material ajeno al lanzamiento sin borrar nada. No ejecutar semillas ni recrear public.
6. **Auditor.** Suspender temporalmente importaciones, altas, automatismos y nuevas admisiones pagadas en el origen. Dejar terminar los trabajos activos, reconciliar recibos ambiguos, contar pendientes y verificar que sólo un grupo de consumidores usará esas colas. Guardar el punto de recuperación de Redis y el inventario de trabajos por estado. Nunca conectar simultáneamente los dos stacks al mismo Redis.

#### Verificación de permisos antes de promover

El auditor ejecuta [verify-public-schema.sql](../../scripts/release/verify-public-schema.sql) en una sesión privada de sólo lectura con visibilidad del catálogo de la base a promover. El archivo contiene un único SELECT. Con un perfil local ya configurado puede usar `psql -X --set ON_ERROR_STOP=on --file scripts/release/verify-public-schema.sql`. Verificar antes el destino del perfil y registrar el commit y el número de hallazgos sin incluir la cadena de conexión.

El resultado esperado es **cero filas**. Si falla la consulta o devuelve filas, conservar el entorno actual e investigar el objeto y el rol indicados antes de promover. Comprueba esquema no vacío, presencia de ambos roles, RLS en tablas de public, acceso efectivo a relaciones, columnas y secuencias, concesiones a PUBLIC y permisos predeterminados explícitos. No prueba la semántica de las políticas, el contenido de la base, otros esquemas ni una restauración de archivos.

El informe incluye `function_execute` para cada firma de función o procedimiento de `public` y `agent_read` con EXECUTE efectivo para los roles de API o concedido a PUBLIC, incluido el valor predeterminado de PostgreSQL. Revisar cada caso, especialmente las funciones con privilegios del propietario. No revocar en bloque. `reader_missing` indica que aún no está el rol de la 0316. Los demás avisos `reader_*` cubren atributos y membresías del rol, acceso al esquema public, uso y creación en agent_read, lectura de sus dos vistas, otros permisos de relación y funciones ejecutables en ambos esquemas. Antes de retirar USAGE a PUBLIC comprobar las cuentas de servicio que dependen de ese permiso. El script sólo informa.

En CI, `mfp-postgres.yml` arranca PostgreSQL 17 desechable con pgvector. `db:smoke:migrations` exige esquema vacío, aplica los archivos numerados en orden y registra cada nombre. Después `signal-mfp-release-schema.integration.test.ts` corre el mismo SELECT en una transacción de lectura y comprueba que detecta desviaciones creadas en otra transacción que se revierte. Sólo el SELECT es para el auditor. Nunca ejecutar el ensayo de creación de esquema sobre el ambiente a promover.

### 2. Identidad, correo y configuración

| Quién | Cambiar o verificar | Conservar |
|---|---|---|
| Fundador con Kinde | Añadir en la aplicación del stack promovido la [callback y salida exactas](https://docs.kinde.com/get-started/connect/callback-urls/) de ambos orígenes durante la transición. Callback `https://studio.noisia.ai/api/auth/kinde_callback`, salida al origen HTTPS configurado con su ruta exacta. Registrar también la variante del origen UAT, sin comodines. | Mismo emisor, cliente, secreto y sujetos de UAT. Validar que el token incluye correo verificado. No intercambiar el emisor con el de la producción vieja. |
| Fundador con Railway | Cambiar `KINDE_SITE_URL` y `NEXT_PUBLIC_APP_URL` al origen canónico. Revisar `KINDE_POST_LOGIN_REDIRECT_URL` hacia `/auth/continue` y `KINDE_POST_LOGOUT_REDIRECT_URL` hacia la salida registrada. Reconstruir Studio después de todo cambio NEXT_PUBLIC. | `NEXT_PUBLIC_APP_NAME` si no cambia. Sólo valores públicos en ese prefijo. Mantener `KINDE_ISSUER_URL`, `KINDE_CLIENT_ID`, `KINDE_CLIENT_SECRET` y la barrera de refresh del mismo ambiente. |
| Fundador con Railway y auditor | Revisar que NODE_ENV sea de producción, eliminar overrides locales y direcciones de prueba, revisar allowlists y los flags de gasto, límites y recibos. Verificar qué configuración de compilación usa realmente el worker, incluido `services/workers/railway.uat.json`. | DATABASE_URL, DATABASE_SSL, REDIS_URL, las cuatro colas, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY y buckets de UAT. Preservar las referencias de proveedor sólo si son las destinadas al servicio. No copiar secretos de la producción vieja. |
| Fundador con DNS y correo | Configurar `RESEND_FROM_EMAIL` del dominio verificado y su `RESEND_API_KEY`. Verificar SPF, DKIM, DMARC y que los enlaces de una invitación controlada usen Studio canónico. | Mantener el remitente y DNS de la web independientes. |
| Auditor | Conectar `NOISIA_WORKER_FATAL_WEBHOOK_URL` a un receptor HTTPS privado. Probar con incidente sintético y comprobar recepción, ausencia de datos de negocio y cierre. Configurar monitor externo de `/api/health`, 5xx y backlog. | El gancho #385 no envía nada si falta la variable. No provocar una caída real para probarlo. |

**Retorno de Kinde.** El fundador configura `KINDE_POST_LOGIN_ALLOWED_URL_REGEX` en Studio junto con `KINDE_SITE_URL`. El SDK evalúa el destino antes de resolver rutas relativas. Dejar la variable vacía permite destinos externos. Copiar el valor de un solo ambiente, sin comillas ni delimitadores. El auditor prueba una invitación y el inicio de sesión normal. Ambos deben pasar por `/auth/continue`, que valida `next` y el rol.

UAT antes de la promoción

```text
KINDE_POST_LOGIN_ALLOWED_URL_REGEX=^(?:https://studio-uat-uat\.up\.railway\.app)?/auth/continue(?:\?next=[^#\s]*)?$
```

Producción al cambiar el dominio

```text
KINDE_POST_LOGIN_ALLOWED_URL_REGEX=^(?:https://studio\.noisia\.ai)?/auth/continue(?:\?next=[^#\s]*)?$
```

**Correo obligatorio para promover Studio.** Según la revisión del auditor del 15 de diciembre, `studio-uat` carecía de `RESEND_API_KEY`. El fundador configura esa llave y `RESEND_FROM_EMAIL` en el servicio promovido con el dominio verificado. El auditor invita a un buzón controlado sin cuenta y comprueba la recepción, el registro con el correo invitado y la llegada al Panorama de la marca después de verificar el correo. Repetir con la liga copiada y comprobar que una cuenta ajena sigue sin acceso. La persona escribe su correo en Kinde. Las ligas no contienen su dirección. Omitir la consulta en logs y capturas, compartir la liga únicamente con su destinatario. Si el envío está desactivado, Personas lo indica y permite copiar la liga.

Las cookies anteriores no deben viajar entre hosts. Invalidar sesiones antiguas, retirar cookies de dominio compartido y verificar Secure, HttpOnly y SameSite en el navegador. Exigir nueva autenticación en ventana limpia y probar también una sesión antigua, refresh concurrente, ruta profunda y logout. No añadir middleware de Kinde ni prefetch protegido. Tras estabilizar, quitar del cliente promovido las URLs de prueba que ya no se utilicen. Conservar el inventario para revertir.

### 3. Release y prueba de salida

1. **Auditor.** `git fetch origin`, seleccionar el SHA de develop con CI verde y ejecutar `node scripts/release/plan.mjs --through "$RELEASE_APPLIED_THROUGH"` usando la última migración **aplicada sin huecos**. El auditor informó que ya aplicó 0313 antes de integrar 0312. No tomar el número máximo como prueba de que 0312 existe ni repetir 0313 por aparecer en el plan. El listado local no conoce el registro remoto. Comparar la lista con el historial y las huellas SQL, incluidos huecos y ramas pendientes. Aplicar únicamente los archivos faltantes compatibles, en orden con el propietario habitual. Usar transacciones salvo para los archivos `_concurrent.sql`, que requieren autocommit y comprobar la validez del índice. Verificar objetos, privilegios y RLS después de cada archivo. Si falla, revertir la transacción, detener el avance, mantener el código compatible y preparar una corrección hacia adelante. Si falla por `lock_timeout`, revertir y reintentar con un timeout mayor en la ejecución del auditor, sin editar la migración versionada. En 0313 el worker leía `signal_workspace_features` y el auditor necesitó 25 segundos. Verificar el timeout efectivo si el archivo fija su propio límite. Nunca ejecutar el reset de CI aquí.
2. **Auditor.** Con el checkout limpio en la raíz, fijar en un entorno protegido `RELEASE_TARGET` a `promote-uat`, `RELEASE_SHA`, `RELEASE_PROJECT_ID`, `RELEASE_ENVIRONMENT_ID`, `RELEASE_APPLIED_THROUGH` y el token de proyecto `RAILWAY_TOKEN` limitado al ambiente promovido. Comparar IDs con el inventario privado. Ejecutar en el corte futuro `node scripts/release/plan.mjs --through "$RELEASE_APPLIED_THROUGH" --execute --target promote-uat`. Sólo el auditor aplica SQL. El ejecutor rechaza pendientes, discrepancias con origin/develop y destinos implícitos. Usa [railway up](https://docs.railway.com/cli/up) sobre un archivo del commit, sin archivos locales. Espera el SUCCESS del despliegue identificado por mensaje único antes de avanzar del worker a Studio. Si la CLI cambia su formato o expira la espera, inspeccionar el despliegue existente antes de repetir. No cambia DNS. Comprobar las versiones, health y consumo único de colas.
3. **Auditor.** En UAT ya debe existir un administrador. Comprobar su sesión y no volverlo a crear. Sólo en una instalación sin administrador y con 0312, configurar temporalmente `NOISIA_BOOTSTRAP_FOUNDER_EMAILS` con el correo exacto del primer titular. El primer acceso requiere correo verificado, emisor y sujeto válidos, sin invitación ni organización. Exigir que el registro de cierre esté vacío y no haya administrador activo. Retirar la variable al terminar. Como alternativa controlada para una cuenta verificada ya vinculada y sin asignaciones, usar el script de alta. Fijar `INITIAL_ADMIN_EMAIL`, `INITIAL_ADMIN_SUBJECT`, `KINDE_ISSUER_URL`, `DATABASE_URL` directa con TLS verificable, sin parámetros y puerto explícito, y los pines `RELEASE_DB_HOST`, `RELEASE_DB_PORT`, `RELEASE_DB_NAME`, `RELEASE_DB_USER` además de RELEASE_TARGET. `node scripts/release/admin.mjs` muestra el plan. Con `--execute --target promote-uat` promueve sólo al titular vinculado sin grants en una transacción y comprueba el cierre persistente. Retirar la configuración temporal. Una suspensión posterior no reabre el alta. Nunca habilitar un dominio entero.
4. **Fundador con Railway y DNS.** En ventana de mantenimiento, liberar únicamente el dominio de Studio del servicio antiguo, añadirlo a studio-uat y seguir los [registros de verificación y destino](https://docs.railway.com/networking/domains/working-with-domains) que indique Railway. Comprobar resolución, certificado, HTTPS y callback antes de reabrir escrituras. El worker no necesita dominio público. Confirmar que la web sigue en su servicio y comparar las rutas de nuevo.
5. **Auditor.** `node scripts/release/smoke.mjs` imprime el plan. Para la lectura sin gasto usar `--execute --target promote-uat`, RELEASE_TARGET, `SMOKE_ORIGIN` idéntico a KINDE_SITE_URL, una sesión efímera `SMOKE_COOKIE` y los identificadores sintéticos `SMOKE_BRAND_ID`, `SMOKE_WORKSPACE_ID`. Usa siete GET sin redirecciones. Comprueba el alta existente por la asociación marca-workspace, fuentes, preguntas, Tópicos, Monitoreo y el detalle de un estudio terminado. La fixture debe tener datos y permisos de lectura. Sólo con servidor sintético local en loopback con proveedores simulados, `--create` y `SMOKE_ORGANIZATION_ID` sustituyen los dos IDs y permiten un único POST de alta. El simulador aporta los resultados. Una marca nueva vacía no tiene estudio terminado. La prueba sin gasto no valida una corrida real. Para NOI-160 queda demostrar en la interfaz todo el recorrido de §6, incluyendo las pasadas pendientes, sin usar scripts.
6. **Auditor.** Abrir a una cuenta interna y una de cliente, comprobar organización, permisos, suspensión, mensajes de error y cierre de sesión, luego habilitar trabajo de forma gradual. Ante un cruce de datos, loop de login, gasto inesperado o duplicación de trabajos cerrar admisión y pasar a recuperación.

### 4. Pausa, restauración y regreso

- **Fundador con Railway y Supabase.** Retirar tráfico del producto antiguo y desactivar sus tareas programadas. Tras drenar, detener sus despliegues activos conservando servicios, variables y revisiones. Usar las [acciones del despliegue](https://docs.railway.com/deployments/deployment-actions), sin eliminar el servicio. Pausar el proyecto de base antiguo sólo si el plan lo permite y ningún consumidor, incluida la web, lo requiere. En otro caso dejarlo aislado, sin escritores y con respaldo vigente. Registrar la fecha de revisión a catorce días. No programar borrado.
- **Auditor en CI.** `node --test scripts/release/*.test.mjs` verifica los límites. La suite migrada invoca `scripts/release/restore.mjs` en el contenedor efímero de PG17. Crea otra base desde template0, verifica que esté vacía, restaura pg_dump en una transacción y compara DDL, ACL y conteos de cada tabla pública. Si cambia la representación de un CHECK, contrasta sus expresiones con una restauración independiente de sólo esquema en otra base vacía. Una discrepancia o un nombre ocupado aborta. No prueba objetos de Storage, Redis, secretos ni restauración administrada. Para un incidente real restaurar en destino aislado, comprobar también esos objetos y los recibos posteriores al respaldo antes de admitir tráfico.
- **Auditor y fundador.** Si sólo falla código, volver a las revisiones compatibles anteriores de ambos servicios y sus variables, reconstruir si cambió el origen público y repetir humo. Si falla la promoción, detener escrituras y consumidores nuevos, conservar el delta de datos y recibos, reactivar primero base y Redis antiguos, luego servicios antiguos con configuración original. Reponer DNS, dominio y retornos originales, invalidar sesiones y verificar login, web y colas. Si ya hubo escrituras en el stack promovido, mantener sólo lectura hasta reconciliarlas. No reproducir trabajos pagados por defecto. Documentar el punto recuperado y la pérdida potencial antes de reabrir.

---

**Archivo histórico del plan de instalación vacía.** Las secciones siguientes conservan el inventario y los motivos del cambio. Sólo la sección Promover UAT dirige el corte. Se retiraron los comandos de sustitución de main y el alta automática por correo.

## 1. Topología y secuencia

| Servicio | Fuente en Git | Preparación del entorno nuevo |
|---|---|---|
| Studio | `apps/studio/railway.json`, `apps/studio/package.json` | Railpack. Node 20 y pnpm 10.33.2. Compilar con `corepack pnpm --filter @noisia/studio build` y arrancar con `corepack pnpm --filter @noisia/studio start`. El proceso escucha en PORT. Revisar /api/health y después la variante profunda desde red privada. La básica responde incluso con configuración incompleta. |
| Worker | `services/workers/railway.json`, `services/workers/Dockerfile`, `services/workers/src/index.ts:44–81` | Usar Dockerfile del repo y `corepack pnpm --filter @noisia/workers start`. Incluye Python, dependencias fijadas y módulos de procesamiento. No usar el perfil UAT. Iniciar una réplica con proveedores desactivados y verificar heartbeat, identidad de cola y recuperación antes de escalar. |
| Postgres | `supabase/config.toml:27–36`, `.github/workflows/mfp-postgres.yml` | Proyecto nuevo, PostgreSQL 17, vector disponible y pgcrypto en extensions. Base separada, TLS validado y privilegios mínimos. El compose de `infrastructure/docker` usa pg16 para desarrollo. |
| Redis | `services/workers/src/queues`, `apps/studio/src/lib/queue` | Instancia independiente compatible con BullMQ, transporte cifrado y sin expulsión de trabajos. Separar también barrera de refresh y nombres de colas. No copiar tareas pendientes. |
| Storage | `apps/studio/src/lib/data-os/workspace-import-storage.ts:31–90`, `lib/engagements/transcript-storage.ts` | Buckets privados separados para imports, archivos y transcripciones. Credencial privilegiada sólo en servidor. Probar enlace de carga limitado a objeto, caducidad, integridad y lectura con actor distinto. |
| Kinde | `apps/studio/src/lib/auth/session.ts`, `redirects.ts`, `app/api/auth` | Aplicación propia de producción. Registrar el origen HTTPS y callback /api/auth/kinde_callback, retorno /auth/continue y salida al sitio previsto. Verificar titularidad del correo. El rol se resuelve en la DB. Conservar la barrera Redis de refresh y prefetch desactivado en rutas protegidas. |
| Correo y modelos | `lib/email.ts`, `lib/engagements/paid-agent-call.ts`, `services/workers/src/providers` | Remitente verificado. Credenciales específicas de producción. Para juicio sólo Sonnet 4.6, vectores Voyage y clasificación TypeSafe. Fijar topes y registrar recibos e idempotencia antes de habilitar gasto. |

1. Capturar el SHA de código, versiones de imágenes, inventario de nombres y copia recuperable descrita en §4. Separar el despliegue público de la rama que cambiará. Preparar red, DNS y secretos nuevos sin reutilizar UAT.
2. Crear DB, storage y Redis vacíos. Construir el esquema y catálogos como en §2. Verificar que el usuario de aplicación no pueda administrar infraestructura. Probar políticas con roles de cliente y equipo. No publicar API de datos genérica sobre tablas internas.
3. Iniciar primero los workers del SHA elegido. Los consumidores query-engine y tb-analysis y varios drenadores arrancan desde index aun con engine-analysis apagado. Data OS habilita los consumidores adicionales. Reconciliar que no haya ejecuciones previas y que productor y consumidor vean la misma instancia. Mantener desactivados trabajos de prueba, recuperación UAT y shadow. Los targets de `packages/query-engine/src/data-os.ts` son para uso no productivo. No declarar producción como staging.
4. Configurar identidad y levantar Studio en acceso restringido, hacer el primer ingreso, probar suspensión y otorgamiento por marca. Verificar health profundo, lectura con sesión y ninguna credencial en bundles o logs.
5. Hacer la prueba de salida de §6 con presupuestos de producción definidos para esa prueba futura. Pasar tráfico al entorno nuevo gradualmente y vigilar latencia, 401/403, 5xx, backlog, jobs sin heartbeat, costos y reservas sin cierre. Si hay acceso cruzado, pérdida de integridad o gasto duplicado, aislar escrituras y seguir §4.

## 2. Base limpia · NOI-140

Desde la raíz del commit elegido, el operador obtiene la lista y sus huellas sin cargar configuración. El segundo script sólo contiene consultas y se entrega al auditor para usarlo después con acceso de lectura.

```sh
node scripts/production/reset-inventory.mjs
git ls-files 'infrastructure/db/migrations/[0-9][0-9][0-9][0-9]_*.sql' | LC_ALL=C sort
```

En el corte revisado hay **370 archivos** en `b89ba089d` desde 0000 hasta 0408. Hay huecos legítimos. La migración 0000 crea, entre otras, las tablas de identidad y organización. No empezar en 0001. Excluir SQL de pruebas no numerado. El manifiesto calculado con las rutas y SHA-256 de los archivos tiene huella `d76a0e140438796fce00c3892890d5eb91b5aa3f8a67aebd55a80d1b5371b57d`. Volver a calcular al cambiar el SHA.

1. Usar el trabajo migrated-schema de CI como ensayo desechable. `infrastructure/db/scripts/smoke-migrations.ts:322–360` verifica esquema público vacío, comprueba vector, prepara extensions, instala pgcrypto, fija search_path a public, extensions y pg_temp y aplica en orden léxico, una transacción por archivo. La emulación de roles y la limpieza de esquema pertenecen exclusivamente al Postgres local de CI. La prueba especial de recibos de 0254 usa fixtures.
2. En un proyecto nuevo, comprobar que existen los roles del proveedor, que public está vacío y que las extensiones y search_path coinciden con el ensayo. Usar un ejecutor de release con privilegios temporales, conexión directa y registro externo de SHA, archivo, digest, inicio, duración y resultado. Aplicar cada SQL numerado completo en una transacción, abortando al primer fallo. Conservar el historial de archivos aplicados fuera del esquema hasta que se cree el registro de release. Verificar tablas e índices de verifySchema y contrastar catálogo y ACL con `scripts/production/reset-audit.sql`. Comparar funciones, triggers, vistas y políticas con la referencia de CI. Revocar privilegios de instalación al terminar.
4. Sembrar únicamente catálogos desde `seeds/methodologies.ts` (manifiestos YAML de `docs/product/10_methodology_seeds`) y `seeds/signal-metric-catalog.ts` (definiciones y fórmulas versionadas). Referencias de ensayo en paquete db, `db:seed:methodologies` y `db:seed:signal-metrics`. Portar esas funciones al ejecutor seguro, comprobar claves y versiones, repetir en el ensayo para demostrar idempotencia y excluir semillas generales, QA, memoria, marcas y demos. Las políticas y permisos por marca deben crearse para la nueva entidad.

**Consolidación.** Conservar la cadena en el primer corte para mantener equivalencia con CI. Después se puede derivar una base desde un esquema limpio ensayado, comparando objetos, propietarios, extensiones, permisos, políticas, triggers y contenido de catálogos. Un volcado sólo de esquema omite cambios de datos, secuencias inicializadas, verificaciones intermedias y trazabilidad de correcciones. Conservar la cadena original para auditoría y comenzar la serie nueva sólo tras demostrar equivalencia. Identificar las tablas candidatas en un plan separado, sin DDL de borrado aquí.

## 3. Sustituir main · NOI-141

La comparación de `d2e30e66` con `cc8011bd` dio 238 commits exclusivos de main, 176 sin merge y 62 merges. Se revisaron asunto y archivos por commit, incluidos los cambios de merge respecto del primer padre, y la diferencia final de árboles. Ningún parche equivalente en git cherry. No se validó visualmente el sitio ni se revisó manualmente cada línea.

| Área que tocó el commit | Commits, con solapamiento | Decisión |
|---|---:|---|
| Studio, worker, db, query-engine | 0 | No se identificó hotfix de producto que rescatar. |
| apps/website-next | 78 | Preservar el sitio desplegable y su configuración en una rama propia. No existe en el corte de develop. |
| apps/website | 7 | La diferencia neta elimina 17 archivos y modifica 7. Conservar la retirada de dashboards en la línea de 324147d9 y el cambio de destino de compilación de 86adfd67. No reactivar el sitio anterior de develop. |
| packages/pitch-kit, packages/motion, packages/kb | 146, 26, 11 | Preservar las versiones de main y dependencias con el sitio. Revisar el traslado comercial por separado. |
| lockfile, docs, AGENTS y habilidades | 9, 8, 4, 3 | Mantener con su árbol original. No copiar el lockfile a ciegas. |

La versión pública apunta al paquete website-next desde la configuración de website. Antes de mover main, anclar el servicio web a la rama de preservación y al mismo SHA probado, con su lockfile y paquetes compartidos. Desacoplar también cualquier despliegue automático del producto hasta completar el corte. La etiqueta guarda historia y contenido sensible antiguo. Conservar el acceso privado.

## 4. Recuperación · NOI-59

- **Antes del corte.** Registrar identificadores de despliegues de Studio, worker y sitio, inventario de nombres, huellas, DNS, referencia de secreto y hora UTC. Guardar copia cifrada de DB y objetos de storage por separado. Comprobar en el plan contratado qué ventana de restauración y recuperación a un instante existe. Si no existe, programar copias lógicas y réplica de objetos con versiones. Restringir acceso, documentar retención y probar restauración en proyecto aislado. La copia de SQL no contiene por sí misma los bytes de los buckets.
- **Ensayo de restauración.** Comprobar extensiones, roles, políticas y permisos, conteos agregados, catálogo, checksum de objetos y lectura por usuario sintético. Medir la pérdida de datos posible según el último respaldo recuperable y el tiempo de recuperación real. No afirmar un RPO o RTO sin medirlos. Mantener internet saliente, correo, ingesta y consumo de colas apagados en el ensayo.
- **Falla de migración.** Revertir la transacción del archivo en curso, registrar código y huella sin datos. Comparar el último éxito con el manifiesto. En una instalación sin tráfico, preferir otro proyecto vacío y repetir la secuencia corregida. Tras abrir escrituras, conservar el historial ya aplicado y preparar corrección hacia adelante en un PR. No reaplicar un archivo de resultado incierto ni ejecutar rollback destructivo.
- **Falla de aplicación.** Detener admisión y consumidores, guardar las escrituras nuevas, verificar compatibilidad del esquema y volver al despliegue previo de Railway de ambos servicios y su configuración compatible. Si el despliegue no se conserva, redesplegar su SHA archivado. Si los esquemas son incompatibles, conmutar el conjunto completo a su base, buckets y Redis anteriores o a mantenimiento. No conectar código viejo a la DB nueva. Mantener el sitio aislado.
- **Después del cambio.** Conciliar recibos, ejecuciones de resultado incierto y trabajos en curso antes de reanudar el consumo. No reencolar llamadas pagadas a ciegas. Si hubo usuarios nuevos, resolver sus escrituras en un entorno aislado y conservar los originales. La restauración del servicio no requiere reescribir Git.

## 5. Aviso de errores · NOI-142

Propongo Better Stack mediante un webhook de incidentes HTTPS que acepte el formato del equipo o un adaptador privado. No se creó cuenta. El gancho de worker se entrega por separado en `services/workers/src/process-errors.ts`. Sin NOISIA_WORKER_FATAL_WEBHOOK_URL debe conservar la salida actual y no enviar nada. Con destino configurado envía sólo servicio, severidad y clase de evento, sin excepción, stack, usuario, workspace, cuerpos ni configuración. Establecer deduplicación por servicio y clase y agrupar caídas repetidas. El aviso es de mejor esfuerzo y no reemplaza el reinicio del proceso.

Probar primero contra un receptor sintético, verificar que caída del receptor no prolongue la terminación, y comprobar aparte la compatibilidad con el proveedor. Añadir alerta externa por falta de heartbeat y monitoreo HTTP de Studio. El gancho de proceso no detecta por sí mismo errores recuperados, jobs fallidos ni un proceso que deja de emitir latidos.

## 6. Prueba de salida sin terminal · NOI-160

Una persona del equipo debe poder dar de alta una marca real en el entorno nuevo y llegar al entregable sin consola. No se hizo esa prueba esta noche.

1. Crear organización y marca, iniciar el brief por formulario o transcripción privada y revisar la propuesta de contexto. Verificar idioma inicial en inglés y alternativa es-MX.
2. Definir categoría, preguntas y postura. `StudyStance.tsx` ya usa GET y PUT de study-stance. Cambiar entre consumo y posición desde el selector y comprobar la persistencia. El modo CLI study-stance es una alternativa. Verificar que el cambio propaga una nueva lectura.
3. Configurar fuentes, importar CSV, comprobar carga, período y deduplicación. Preparar corpus y mapa, ejecutar escucha, consultar progreso y reanudar desde la UI sin duplicar gasto. El equipo ve límites y recibos.
4. Verificar relevancia para publicaciones y comentarios, posición, filtros y agregados. En `services/workers/scripts/signal-listening-run.ts:190–218` existen focus, focus-comments-estimate, focus-comments, position y focus-activate. No se encontró una acción equivalente para lanzar cada pasada y activar sus líneas desde la UI del corte. R19 debe demostrar automatización o darles entrada de producto. El filtro de relevancia por sí solo no ejecuta una pasada. focus-universe, focus-labels y focus-activation son herramientas de diagnóstico.
5. Ejecutar estudio asociado al brief y comprobar que el agente produce el entregable. Invitar lector y administrador cliente. Validar que ven únicamente su marca y la conversación recolectada, más hallazgos terminados, sin estados de procesamiento, topes, muestras ni identificadores de corrida en las respuestas. Probar suspensión, revocación, acceso cruzado y caché tras cambiar de usuario.
6. Registrar por paso tiempo, estado, versión, errores redactados y si fue necesaria intervención de terminal. Mientras una pasada imprescindible dependa de CLI, la prueba sigue incompleta.

## 7. Configuración por servicio

Inventario estático de referencias a variables en código de runtime y constantes de nombres. Se excluyen scripts, pruebas, seeds y archivos con valores locales. El inventario local de nombres detecta studio (149), worker (131), db (45), engine (21). Las dos últimas son bibliotecas dentro de los procesos consumidores. Configurar en el proceso que ejecuta esa función. El ejemplo de Studio también enumera opciones históricas sin lectura comprobada. No transportar el archivo de ejemplo entero. La detección estática no cubre todos los nombres construidos en ejecución o leídos por SDK.

“Sí” indica dependencia de arranque o health. “Por función” depende del módulo habilitado. “Aislamiento” requiere alinear ambos extremos si comparten infraestructura. Usar nombres independientes en producción. “Excluir” deja fuera opciones de pruebas o funciones fuera del corte. No incluir valores en control de versiones. Las credenciales se inyectan desde el gestor de secretos únicamente en servidor.

| Servicio | Variable | Necesidad | Secreta | Origen |
|---|---|---|---|---|
| worker | `NOISIA_WORKER_FATAL_WEBHOOK_URL` | Opcional, gancho separado | Sí | Receptor de incidentes |
| studio, worker, db | `ANTHROPIC_API_KEY` | Proveedor activo | Sí | Credencial de producción de Anthropic |
| studio | `ANTHROPIC_MODEL_BRAND_OS` | Por función | No | Configuración de modelo y proveedor del motor |
| studio, worker | `ANTHROPIC_MODEL_DEFAULT` | Por función | No | Configuración de modelo y proveedor del motor |
| worker | `ANTHROPIC_MODEL_ENGINE` | Por función | No | Configuración de modelo y proveedor del motor |
| worker | `ANTHROPIC_MODEL_ENGINE_SYNTHESIS` | Por función | No | Configuración de modelo y proveedor del motor |
| worker | `ANTHROPIC_MODEL_SIGNAL_PULSE` | Por función | No | Configuración de modelo y proveedor del motor |
| studio | `ANTHROPIC_MODEL_STUDY_INTAKE` | Por función | No | Configuración de modelo y proveedor del motor |
| studio | `ANTHROPIC_STUDY_INTAKE_MAX_TOKENS` | Opcional | No | Configuración operativa del servicio |
| studio | `ANTHROPIC_STUDY_INTAKE_TIMEOUT_MS` | Opcional | No | Configuración operativa del servicio |
| studio | `ANTHROPIC_STUDY_INTAKE_WEB_SEARCH_MAX_USES` | Opcional | No | Configuración operativa del servicio |
| studio, worker | `DATABASE_SSL` | TLS obligatorio | No | Configuración de conexión de Postgres |
| studio, worker, db | `DATABASE_URL` | Sí | Sí | Conexión privada de producción de Postgres |
| engine | `EMBEDDING_DIMENSIONS` | Opcional | No | Configuración operativa del servicio |
| engine | `EMBEDDING_MODEL` | Por función | No | Configuración de modelo y proveedor del motor |
| engine | `EMBEDDING_PROVIDER` | Por función | No | Configuración de modelo y proveedor del motor |
| worker | `ENGINE_ALLOW_DETERMINISTIC_SYNTHESIS` | Excluir | No | Sin uso en este corte |
| worker | `ENGINE_CODING_BATCH_DELAY_MS` | Opcional | No | Configuración operativa del servicio |
| worker | `ENGINE_CODING_BATCH_RETRIES` | Opcional | No | Configuración operativa del servicio |
| worker | `ENGINE_CODING_BATCH_SIZE` | Opcional | No | Configuración operativa del servicio |
| worker | `ENGINE_CODING_BATCH_TIMEOUT_MS` | Opcional | No | Configuración operativa del servicio |
| worker | `ENGINE_CODING_MAX_FAILED_FRACTION` | Opcional | No | Configuración operativa del servicio |
| engine | `ENGINE_DISABLE_LLM_CODING` | Opcional | No | Configuración operativa del servicio |
| worker | `ENGINE_FIXTURE_BATCH_SIZE` | Excluir | No | Sin uso en este corte |
| worker | `ENGINE_MAX_UNITS` | Opcional | No | Configuración operativa del servicio |
| worker | `ENGINE_MAX_UNITS_HARD_CAP` | Opcional | No | Configuración operativa del servicio |
| worker | `ENGINE_RETRIEVE_STATEMENT_TIMEOUT_MS` | Opcional | No | Configuración operativa del servicio |
| worker | `HOSTNAME` | Entorno | No | Runtime y plataforma |
| studio | `KINDE_CLIENT_ID` | Sí | No | Aplicación de identidad de producción y dominio canónico |
| studio | `KINDE_CLIENT_SECRET` | Sí | Sí | Aplicación de identidad de producción y dominio canónico |
| studio | `KINDE_ISSUER_URL` | Sí | No | Aplicación de identidad de producción y dominio canónico |
| studio | `KINDE_POST_LOGIN_ALLOWED_URL_REGEX` | Opcional | No | Patrón de retorno del dominio de Studio indicado arriba |
| studio | `KINDE_POST_LOGIN_REDIRECT_URL` | Sí | No | Aplicación de identidad de producción y dominio canónico |
| studio | `KINDE_POST_LOGOUT_REDIRECT_URL` | Sí | No | Aplicación de identidad de producción y dominio canónico |
| studio | `KINDE_SITE_URL` | Sí | No | Aplicación de identidad de producción y dominio canónico |
| studio | `NEXT_PUBLIC_APP_NAME` | Recomendada | No | Dominio y nombre público del producto |
| studio | `NEXT_PUBLIC_APP_URL` | Recomendada | No | Dominio y nombre público del producto |
| studio, worker | `NODE_ENV` | Entorno | No | Runtime y plataforma |
| db | `NOISIA_BRAND_CONTEXT_POLICY_CREATOR_USER_ID` | Por función | No | Tarifario versionado y límites del servicio |
| db | `NOISIA_BRAND_CONTEXT_POLICY_DAILY_CAP_MICRO_USD` | Por función | No | Tarifario versionado y límites del servicio |
| db | `NOISIA_BRAND_CONTEXT_POLICY_VALID_UNTIL` | Por función | No | Tarifario versionado y límites del servicio |
| worker, db | `NOISIA_CONCEPT_MEMBERSHIP_ENABLED` | Por función | No | Configuración de la versión y dependencias disponibles |
| studio, worker | `NOISIA_CONCEPT_MEMBERSHIP_PROVIDER_ENABLED` | Por función | No | Configuración de la versión y dependencias disponibles |
| studio | `NOISIA_CSV_UPLOAD_DIR` | Por función | No | Imagen y almacenamiento temporal privado |
| worker | `NOISIA_DATA_OS_ANALYZE_ALLOW_REMOTE` | Excluir | No | Sin uso en este corte |
| worker | `NOISIA_DATA_OS_BACKFILL_ALLOW_REMOTE` | Excluir | No | Sin uso en este corte |
| studio | `NOISIA_DATA_OS_ENABLED` | Por función | No | Configuración de la versión y dependencias disponibles |
| worker | `NOISIA_DATA_OS_EVIDENCE_ALLOW_REMOTE` | Excluir | No | Sin uso en este corte |
| worker | `NOISIA_DATA_OS_PREFLIGHT_ALLOW_REMOTE` | Excluir | No | Sin uso en este corte |
| studio, worker | `NOISIA_DATA_OS_QUEUE_NAME` | Aislamiento | No | Nombres idénticos entre productor y consumidor |
| worker | `NOISIA_DATA_OS_REVIEW_QUEUE_ALLOW_REMOTE` | Excluir | No | Sin uso en este corte |
| studio | `NOISIA_DATA_OS_SERVING_ENABLED` | Por función | No | Configuración de la versión y dependencias disponibles |
| worker | `NOISIA_DATA_OS_SERVING_SMOKE_ALLOW_REMOTE` | Excluir | No | Sin uso en este corte |
| worker | `NOISIA_DATA_OS_SHADOW_ALLOW_REMOTE` | Excluir | No | Sin uso en este corte |
| worker | `NOISIA_DATA_OS_VERIFY_ALLOW_REMOTE` | Excluir | No | Sin uso en este corte |
| worker | `NOISIA_DATA_OS_WORKER_CONCURRENCY` | Opcional | No | Configuración operativa del servicio |
| worker, engine | `NOISIA_DATA_OS_WORKER_ENABLED` | Por función | No | Configuración de la versión y dependencias disponibles |
| engine | `NOISIA_DATA_OS_WORKER_REMOTE_APPROVED` | Excluir | No | Sin uso en este corte |
| engine | `NOISIA_DATA_OS_WORKER_RUNS_ENABLED` | Por función | No | Configuración de la versión y dependencias disponibles |
| studio | `NOISIA_ENABLE_LOCAL_AUTH_OVERRIDE` | Excluir | No | Sin uso en este corte |
| engine | `NOISIA_ENGINE_ALLOW_OPUS` | Excluir | No | Sin uso en este corte |
| engine | `NOISIA_ENGINE_FIXTURE_CODING_ENABLED` | Excluir | No | Sin uso en este corte |
| worker | `NOISIA_ENGINE_INLINE_SMOKE` | Excluir | No | Sin uso en este corte |
| engine | `NOISIA_ENGINE_LLM_ENABLED` | Por función | No | Configuración de la versión y dependencias disponibles |
| studio, worker | `NOISIA_ENGINE_QUEUE_NAME` | Aislamiento | No | Nombres idénticos entre productor y consumidor |
| worker | `NOISIA_ENGINE_RATE_LIMIT_DURATION_MS` | Opcional | No | Configuración operativa del servicio |
| worker | `NOISIA_ENGINE_RATE_LIMIT_MAX` | Opcional | No | Configuración operativa del servicio |
| engine | `NOISIA_ENGINE_RUNTIME_ENABLED` | Por función | No | Configuración de la versión y dependencias disponibles |
| worker | `NOISIA_ENGINE_WORKER_CONCURRENCY` | Opcional | No | Configuración operativa del servicio |
| studio | `NOISIA_INTERNAL_EMAIL_DOMAINS` | Excluir | No | Sin uso en este corte |
| worker | `NOISIA_JEV_CONCURRENCY` | Opcional | No | Configuración operativa del servicio |
| worker, db | `NOISIA_JEV_INPUT_USD_PER_MTOK` | Por función | No | Tarifario versionado y límites del servicio |
| studio, worker | `NOISIA_JEV_PROVIDER_ENABLED` | Por función | No | Configuración de la versión y dependencias disponibles |
| studio | `NOISIA_KINDE_REFRESH_BARRIER_HMAC_KEY` | Por función | Sí | Gestor de secretos del entorno |
| studio | `NOISIA_KINDE_REFRESH_BARRIER_TTL_SECONDS` | Opcional | No | Configuración operativa del servicio |
| worker | `NOISIA_KNOWLEDGE_ANALYSIS_TIMEOUT_MS` | Opcional | No | Configuración operativa del servicio |
| studio | `NOISIA_KNOWLEDGE_UPLOAD_DIR` | Por función | No | Imagen y almacenamiento temporal privado |
| worker | `NOISIA_LISTENING_MAX_IN_FLIGHT` | Opcional | No | Configuración operativa del servicio |
| worker | `NOISIA_LISTENING_PAGE_SIZE` | Opcional | No | Configuración operativa del servicio |
| studio | `NOISIA_LOCAL_AUTH_EMAIL` | Excluir | No | Sin uso en este corte |
| studio, worker | `NOISIA_MASS_LABELING_ANTHROPIC_API_KEY` | Proveedor activo | Sí | Credencial de producción de Anthropic |
| worker, db | `NOISIA_MASS_LABELING_ENABLED` | Por función | No | Configuración de la versión y dependencias disponibles |
| studio, worker, db | `NOISIA_MENTION_FACETS_ENABLED` | Por función | No | Configuración de la versión y dependencias disponibles |
| studio, worker | `NOISIA_MENTION_FACETS_PROVIDER_ENABLED` | Por función | No | Configuración de la versión y dependencias disponibles |
| studio | `NOISIA_MFP_ENABLED` | Por función | No | Configuración de la versión y dependencias disponibles |
| studio, worker | `NOISIA_MFP_HYBRID_ENABLED` | Por función | No | Configuración de la versión y dependencias disponibles |
| studio, worker | `NOISIA_MFP_HYBRID_LEDGER_READY` | Por función | No | Configuración de la versión y dependencias disponibles |
| worker | `NOISIA_MFP_IN_FLIGHT_PAGES` | Opcional | No | Configuración operativa del servicio |
| db | `NOISIA_MFP_PROCESSING_DAILY_CAP_MICRO_USD` | Por función | No | Tarifario versionado y límites del servicio |
| worker, db | `NOISIA_MONITORING_INSIGHTS_ANTHROPIC_API_KEY` | Proveedor activo | Sí | Credencial de producción de Anthropic |
| studio, worker, db | `NOISIA_MONITORING_INSIGHTS_ENABLED` | Por función | No | Configuración de la versión y dependencias disponibles |
| studio, worker | `NOISIA_QUERY_ENGINE_QUEUE_NAME` | Aislamiento | No | Nombres idénticos entre productor y consumidor |
| studio | `NOISIA_README_API_KEYS_BY_EMAIL` | Excluir al inicio | Sí | Credenciales por integrador con alcance explícito |
| studio | `NOISIA_README_DEFAULT_API_KEY` | Excluir al inicio | Sí | Credenciales por integrador con alcance explícito |
| studio, worker, engine | `NOISIA_REMOTE_DATABASE_TARGET` | Excluir | No | Sin uso en este corte |
| studio | `NOISIA_REPORTING_API_KEYS` | Excluir al inicio | Sí | Credenciales por integrador con alcance explícito |
| studio, worker, engine | `NOISIA_RUNTIME_PROFILE` | Opcional | No | Configuración operativa del servicio |
| db | `NOISIA_SEMANTIC_CONTEXT_HARD_CAP_MICRO_USD` | Por función | No | Tarifario versionado y límites del servicio |
| studio, db | `NOISIA_SEMANTIC_CONTEXT_HARD_CAP_USD` | Por función | No | Tarifario versionado y límites del servicio |
| studio, db | `NOISIA_SEMANTIC_CONTEXT_INPUT_USD_PER_MILLION_TOKENS` | Por función | No | Tarifario versionado y límites del servicio |
| studio, db | `NOISIA_SEMANTIC_CONTEXT_MAX_INPUT_TOKENS` | Opcional | No | Configuración operativa del servicio |
| studio, db | `NOISIA_SEMANTIC_CONTEXT_MAX_OUTPUT_TOKENS` | Opcional | No | Configuración operativa del servicio |
| studio, db | `NOISIA_SEMANTIC_CONTEXT_MODEL` | Por función | No | Configuración de modelo y proveedor del motor |
| studio, db | `NOISIA_SEMANTIC_CONTEXT_MODEL_VERSION` | Por función | No | Configuración de modelo y proveedor del motor |
| studio, db | `NOISIA_SEMANTIC_CONTEXT_OUTPUT_USD_PER_MILLION_TOKENS` | Por función | No | Tarifario versionado y límites del servicio |
| studio, db | `NOISIA_SEMANTIC_CONTEXT_PRICING_VERSION` | Por función | No | Tarifario versionado y límites del servicio |
| studio | `NOISIA_SEMANTIC_CONTEXT_PROVIDER` | Por función | No | Configuración de modelo y proveedor del motor |
| studio | `NOISIA_SHOW_ENGINE_BETA_PANEL` | Opcional | No | Configuración operativa del servicio |
| studio | `NOISIA_SIGNAL_ACQUISITION_QUERY_INPUT_USD_PER_MILLION` | Por función | No | Tarifario versionado y límites del servicio |
| studio | `NOISIA_SIGNAL_ACQUISITION_QUERY_MAX_INPUT_TOKENS` | Opcional | No | Configuración operativa del servicio |
| studio | `NOISIA_SIGNAL_ACQUISITION_QUERY_MAX_OUTPUT_TOKENS` | Opcional | No | Configuración operativa del servicio |
| studio | `NOISIA_SIGNAL_ACQUISITION_QUERY_MODEL` | Por función | No | Configuración de modelo y proveedor del motor |
| studio | `NOISIA_SIGNAL_ACQUISITION_QUERY_OUTPUT_USD_PER_MILLION` | Por función | No | Tarifario versionado y límites del servicio |
| studio | `NOISIA_SIGNAL_ACQUISITION_QUERY_PRICING_VERSION` | Por función | No | Tarifario versionado y límites del servicio |
| studio | `NOISIA_SIGNAL_AD_HOC_MATERIALIZATION_ENABLED` | Por función | No | Configuración de la versión y dependencias disponibles |
| studio | `NOISIA_SIGNAL_CHAT_ALLOW_OPUS` | Excluir | No | Sin uso en este corte |
| studio | `NOISIA_SIGNAL_CHAT_LLM_ENABLED` | Por función | No | Configuración de la versión y dependencias disponibles |
| worker | `NOISIA_SIGNAL_INTEREST_DECISION_BATCH_ENABLED` | Por función | No | Configuración de la versión y dependencias disponibles |
| worker | `NOISIA_SIGNAL_INTEREST_DECISION_BATCH_PROVIDER_ENABLED` | Por función | No | Configuración de la versión y dependencias disponibles |
| worker | `NOISIA_SIGNAL_INTEREST_DECISION_MATERIALIZATION_ENABLED` | Por función | No | Configuración de la versión y dependencias disponibles |
| worker | `NOISIA_SIGNAL_INTEREST_DECISION_PREPARATION_ENABLED` | Por función | No | Configuración de la versión y dependencias disponibles |
| studio, worker | `NOISIA_SIGNAL_INTEREST_DECISION_V2_ENABLED` | Por función | No | Configuración de la versión y dependencias disponibles |
| worker | `NOISIA_SIGNAL_INTERPRETATIONS_ENABLED` | Por función | No | Configuración de la versión y dependencias disponibles |
| worker | `NOISIA_SIGNAL_INTERPRETATIONS_LLM_ENABLED` | Por función | No | Configuración de la versión y dependencias disponibles |
| worker | `NOISIA_SIGNAL_INTERPRETATION_BUDGET_CAP_USD` | Por función | No | Tarifario versionado y límites del servicio |
| worker | `NOISIA_SIGNAL_INTERPRETATION_MODEL` | Por función | No | Configuración de modelo y proveedor del motor |
| studio, worker | `NOISIA_SIGNAL_LISTENING_ENABLED` | Por función | No | Configuración de la versión y dependencias disponibles |
| studio | `NOISIA_SIGNAL_OPERATIONAL_READ_MODE` | Opcional | No | Configuración operativa del servicio |
| studio | `NOISIA_SIGNAL_PULSE_LIVE_API_ENABLED` | Por función | No | Configuración de la versión y dependencias disponibles |
| studio | `NOISIA_SIGNAL_PULSE_LIVE_RENDER_ENABLED` | Por función | No | Configuración de la versión y dependencias disponibles |
| worker | `NOISIA_SIGNAL_REFRESH_SCHEDULER_ENABLED` | Por función | No | Configuración de la versión y dependencias disponibles |
| studio, worker | `NOISIA_SIGNAL_SEMANTIC_RESOLUTION_QUEUE_NAME` | Aislamiento | No | Nombres idénticos entre productor y consumidor |
| worker | `NOISIA_SIGNAL_STRATEGIC_OUTBOX_BATCH_SIZE` | Opcional | No | Configuración operativa del servicio |
| worker | `NOISIA_SIGNAL_STRATEGIC_OUTBOX_INTERVAL_MS` | Opcional | No | Configuración operativa del servicio |
| worker | `NOISIA_SIGNAL_STRATEGIC_OUTBOX_LEASE_SECONDS` | Opcional | No | Configuración operativa del servicio |
| worker | `NOISIA_SIGNAL_STRATEGIC_OUTBOX_MAX_ATTEMPTS` | Opcional | No | Configuración operativa del servicio |
| worker | `NOISIA_SIGNAL_STRATEGIC_STEP_BATCH_SIZE` | Opcional | No | Configuración operativa del servicio |
| worker | `NOISIA_SIGNAL_STRATEGIC_STEP_INTERVAL_MS` | Opcional | No | Configuración operativa del servicio |
| worker | `NOISIA_SIGNAL_STRATEGIC_STEP_LEASE_SECONDS` | Opcional | No | Configuración operativa del servicio |
| worker | `NOISIA_SIGNAL_STRATEGIC_STEP_MAX_ATTEMPTS` | Opcional | No | Configuración operativa del servicio |
| studio | `NOISIA_SIGNAL_TB_INPUT_USD_PER_MTOK` | Por función | No | Tarifario versionado y límites del servicio |
| studio | `NOISIA_SIGNAL_TB_MAX_BUDGET_USD` | Por función | No | Tarifario versionado y límites del servicio |
| studio, worker | `NOISIA_SIGNAL_TB_MAX_INPUT_TOKENS_PER_CALL` | Opcional | No | Configuración operativa del servicio |
| studio | `NOISIA_SIGNAL_TB_MODEL` | Por función | No | Configuración de modelo y proveedor del motor |
| studio | `NOISIA_SIGNAL_TB_OUTPUT_USD_PER_MTOK` | Por función | No | Tarifario versionado y límites del servicio |
| studio, worker | `NOISIA_SIGNAL_TB_PAID_RUN_APPROVED` | Excluir | No | Sin uso en este corte |
| studio | `NOISIA_SIGNAL_TB_PRICING_VERSION` | Por función | No | Tarifario versionado y límites del servicio |
| studio, worker | `NOISIA_SIGNAL_TOPIC_EDITORIAL_BATCH_ENABLED` | Por función | No | Configuración de la versión y dependencias disponibles |
| studio, worker | `NOISIA_SIGNAL_TOPIC_EDITORIAL_BATCH_PROVIDER_ENABLED` | Por función | No | Configuración de la versión y dependencias disponibles |
| studio, worker | `NOISIA_SIGNAL_TOPIC_EDITORIAL_ENABLED` | Por función | No | Configuración de la versión y dependencias disponibles |
| worker | `NOISIA_SIGNAL_TOPIC_EDITORIAL_GLOBAL_STAGE_ENABLED` | Por función | No | Configuración de la versión y dependencias disponibles |
| worker | `NOISIA_SIGNAL_TOPIC_EDITORIAL_GLOBAL_STAGE_PROVIDER_ENABLED` | Por función | No | Configuración de la versión y dependencias disponibles |
| studio, worker | `NOISIA_SIGNAL_TOPIC_EDITORIAL_PROVIDER_ENABLED` | Por función | No | Configuración de la versión y dependencias disponibles |
| studio | `NOISIA_SIGNAL_TOPIC_EDITORIAL_QUOTE_KEY` | Por función | Sí | Gestor de secretos del entorno |
| studio | `NOISIA_SIGNAL_WORKSPACE_API_ENABLED` | Por función | No | Configuración de la versión y dependencias disponibles |
| studio, worker, engine | `NOISIA_TB_ANALYSIS_QUEUE_NAME` | Aislamiento | No | Nombres idénticos entre productor y consumidor |
| worker, db, engine | `NOISIA_TOPIC_EVALUATION_ENABLED` | Por función | No | Configuración de la versión y dependencias disponibles |
| db | `NOISIA_TOPIC_EVALUATION_ESTIMATED_INPUT_TOKENS` | Opcional | No | Configuración operativa del servicio |
| db | `NOISIA_TOPIC_EVALUATION_HARD_CAP_MICRO_USD` | Por función | No | Tarifario versionado y límites del servicio |
| db | `NOISIA_TOPIC_EVALUATION_INPUT_USD_PER_MILLION` | Por función | No | Tarifario versionado y límites del servicio |
| db | `NOISIA_TOPIC_EVALUATION_MAX_INPUT_TOKENS` | Opcional | No | Configuración operativa del servicio |
| db | `NOISIA_TOPIC_EVALUATION_MAX_OUTPUT_TOKENS` | Opcional | No | Configuración operativa del servicio |
| db | `NOISIA_TOPIC_EVALUATION_MODEL` | Por función | No | Configuración de modelo y proveedor del motor |
| db | `NOISIA_TOPIC_EVALUATION_OUTPUT_USD_PER_MILLION` | Por función | No | Tarifario versionado y límites del servicio |
| db | `NOISIA_TOPIC_EVALUATION_PRICING_VERSION` | Por función | No | Tarifario versionado y límites del servicio |
| studio | `NOISIA_TOPIC_RULE_SUGGESTION_BUDGET_MICRO_USD` | Por función | No | Tarifario versionado y límites del servicio |
| studio, worker | `NOISIA_TOPIC_RULE_SUGGESTION_CANDIDATE_KEY` | Por función | Sí | Gestor de secretos del entorno |
| studio, worker | `NOISIA_TOPIC_RULE_SUGGESTION_ENABLED` | Por función | No | Configuración de la versión y dependencias disponibles |
| studio, worker | `NOISIA_TOPIC_RULE_SUGGESTION_RUN_KEY` | Por función | Sí | Gestor de secretos del entorno |
| studio, worker | `NOISIA_TOPIC_RULE_SUGGESTION_WORKSPACE_ID` | Por función | Restringida | Cuenta técnica o alcance de la función |
| worker | `NOISIA_TYPESAFE_ACCOUNT_ID` | Por función | Restringida | Cuenta técnica o alcance de la función |
| worker | `NOISIA_TYPESAFE_ACCOUNT_INPUT_TPS` | Opcional | No | Configuración operativa del servicio |
| worker | `NOISIA_TYPESAFE_ACCOUNT_RPS` | Opcional | No | Configuración operativa del servicio |
| studio, worker | `NOISIA_UAT_DATABASE_PROJECT_REF_SHA256` | Excluir | No | Sin uso en este corte |
| worker | `NOISIA_UAT_RECOVERY_APPROVED` | Excluir | No | Sin uso en este corte |
| studio, worker | `NOISIA_UAT_REDIS_IDENTITY_SHA256` | Excluir | No | Sin uso en este corte |
| worker | `NOISIA_UAT_STARTUP_MODE` | Excluir | No | Sin uso en este corte |
| worker | `NOISIA_WORKER_DB_POOL_MAX` | Opcional | No | Configuración operativa del servicio |
| studio, db | `NOISIA_WORKSPACE_EMBEDDINGS_MAX_COST_MICRO_USD` | Por función | No | Tarifario versionado y límites del servicio |
| studio, worker, db | `NOISIA_WORKSPACE_EMBEDDINGS_PROVIDER_ENABLED` | Por función | No | Configuración de la versión y dependencias disponibles |
| worker | `NOISIA_WORKSPACE_ENGINE_MODULE_ROOT` | Por función | No | Imagen y almacenamiento temporal privado |
| worker | `NOISIA_WORKSPACE_ENGINE_PYTHON` | Por función | No | Imagen y almacenamiento temporal privado |
| worker | `NOISIA_WORKSPACE_ENGINE_SCRATCH_ROOT` | Por función | No | Imagen y almacenamiento temporal privado |
| worker | `NOISIA_WORKSPACE_INCREMENTAL_PROJECTION_ENABLED` | Por función | No | Configuración de la versión y dependencias disponibles |
| studio, worker | `NOISIA_WORKSPACE_INTERPRETATION_AUTHORIZED_UNTIL` | Por función | No | Tarifario versionado y límites del servicio |
| studio | `NOISIA_WORKSPACE_INTERPRETATION_BUDGET_TIMEZONE` | Por función | No | Tarifario versionado y límites del servicio |
| studio | `NOISIA_WORKSPACE_INTERPRETATION_DAILY_CAP_MICRO_USD` | Por función | No | Tarifario versionado y límites del servicio |
| studio, worker | `NOISIA_WORKSPACE_INTERPRETATION_ENABLED` | Por función | No | Configuración de la versión y dependencias disponibles |
| studio | `NOISIA_WORKSPACE_INTERPRETATION_MAX_COST_MICRO_USD` | Por función | No | Tarifario versionado y límites del servicio |
| worker | `NOISIA_WORKSPACE_NUMERIC_PRODUCER_ENABLED` | Por función | No | Configuración de la versión y dependencias disponibles |
| worker | `NOISIA_WORKSPACE_TOPIC_PROGRESS_ENABLED` | Por función | No | Configuración de la versión y dependencias disponibles |
| engine | `OPENAI_API_KEY` | Excluir | Sí | Sin uso en este corte |
| engine | `OPENAI_EMBEDDING_MODEL` | Excluir | No | Sin uso en este corte |
| studio | `PORT` | Entorno | No | Runtime y plataforma |
| studio, worker | `RAILWAY_ENVIRONMENT` | Entorno | No | Runtime y plataforma |
| worker | `RAILWAY_REPLICA_ID` | Entorno | No | Runtime y plataforma |
| studio | `README_WEBHOOK_SECRET` | Excluir al inicio | Sí | Credenciales por integrador con alcance explícito |
| studio, worker | `REDIS_URL` | Sí | Sí | Instancia Redis exclusiva de producción |
| studio | `RESEND_API_KEY` | Para promover con correo | Sí | Servicio de correo y remitente verificado |
| studio | `RESEND_FROM_EMAIL` | Para promover con correo | No | Servicio de correo y remitente verificado |
| worker | `SEMANTIC_MENTION_EMBED_LIMIT` | Opcional | No | Configuración operativa del servicio |
| studio, worker | `SUPABASE_SERVICE_ROLE_KEY` | Archivos | Sí | Proyecto nuevo y buckets privados de producción |
| studio, worker | `SUPABASE_STORAGE_BUCKET_CORPUS_FILES` | Archivos | No | Proyecto nuevo y buckets privados de producción |
| studio, worker | `SUPABASE_STORAGE_BUCKET_IMPORTS` | Archivos | No | Proyecto nuevo y buckets privados de producción |
| studio | `SUPABASE_STORAGE_BUCKET_TRANSCRIPTS` | Archivos | No | Proyecto nuevo y buckets privados de producción |
| studio, worker | `SUPABASE_URL` | Archivos | No | Proyecto nuevo y buckets privados de producción |
| worker | `TB_ALLOW_DUPLICATE_STEP6_SKIP` | Excluir | No | Sin uso en este corte |
| worker | `TB_OPEN_PASS_MAX_SAMPLE` | Opcional | No | Configuración operativa del servicio |
| worker | `TB_STEP6_ONLY_SKIP_QUALITY_GATES` | Excluir | No | Sin uso en este corte |
| studio, worker | `TYPESAFE_API_KEY` | Proveedor activo | Sí | Credencial de producción de TypeSafe |
| studio, worker | `VERCEL_ENV` | Entorno | No | Runtime y plataforma |
| studio, worker, db, engine | `VOYAGE_API_KEY` | Proveedor activo | Sí | Credencial de producción de Voyage |
| engine | `VOYAGE_EMBEDDING_MODEL` | Por función | No | Configuración de modelo y proveedor del motor |

### Alta de marca al promover Studio

Conservar NOISIA_CONVERSATIONAL_ONBOARDING activa en Studio al promover el servicio. Verificar con equipo que se ofrece Nueva marca en Marcas, Clientes y la ficha de cliente, y que abre /new/brand. Al desactivarla los tres accesos se ocultan y la página devuelve 404. Ningún cliente adquiere este permiso. Esta bandera no activa las llamadas del agente.

## Recuperar una escritura de estudio interrumpida

Antes de `message_start` los errores de transporte y de estado HTTP dejan recibo sin uso. El worker reintenta dentro del límite de intentos. Un rechazo o una respuesta inválida con uso conserva el cargo. Una negativa en la búsqueda opcional de motivos adicionales conserva el estudio medido.

Para `study_author_delivery_unknown`, el operador consulta `study-status --study <id>` de `services/workers/scripts/signal-listening-run.ts`. En `outstanding_dispatches` busca el envío y, si llegó, el identificador del mensaje. Coteja con el recibo del proveedor. Sin evidencia del importe, la exposición sigue pendiente. Con el cargo efectivo, incluso si el proveedor acreditó cero, usa el mismo programa con `study-reconcile --workspace <id> --actor <id> --study <id> --dispatch <envío> --receipt <referencia> --micro-usd <importe>`. El actor necesita permiso de proceso. Se registra el cargo una sola vez y por separado del reinicio. Continuar desde Estudios reutiliza las respuestas útiles y conserva el límite. No se reconcilian estimaciones.

### Versiones y tráfico del corte

El auditor compara los nombres con [80c](80c_VARIABLES_23_DIC.md). Registrar la versión anterior de cada perfil activo para poder volver atrás. Verificar que los identificadores sean distintos, que la versión pertenezca al perfil y que el tope y los recibos sigan vigentes. Conservar la versión compatible de Estudios para reanudar ediciones anteriores. Los nombres de esta tabla son condicionales. No habilitar perfiles por el solo hecho de que aparezcan aquí.

| Servicio | Variable | Cuándo | Secreta | Procedencia o función |
|---|---|---|---|---|
| studio | `NOISIA_AGENT_ALTA_ID` | Perfil en uso | No | Identidad exclusiva del perfil |
| studio | `NOISIA_AGENT_ALTA_VERSION` | Perfil en uso | No | Versión publicada y fijada del perfil |
| studio | `NOISIA_AGENT_BRIEF_ID` | Perfil en uso | No | Identidad exclusiva del perfil |
| studio | `NOISIA_AGENT_BRIEF_VERSION` | Perfil en uso | No | Versión publicada y fijada del perfil |
| studio | `NOISIA_AGENT_FUENTES_ID` | Perfil en uso | No | Identidad exclusiva del perfil |
| studio | `NOISIA_AGENT_FUENTES_VERSION` | Perfil en uso | No | Versión publicada y fijada del perfil |
| studio | `NOISIA_AGENT_ANALISTA_ID` | Perfil en uso | No | Identidad exclusiva del perfil |
| studio | `NOISIA_AGENT_ANALISTA_VERSION` | Perfil en uso | No | Versión publicada y fijada del perfil |
| studio | `NOISIA_AGENT_ESTUDIO_ID` | Perfil en uso | No | Identidad exclusiva del perfil |
| studio | `NOISIA_AGENT_ESTUDIO_VERSION` | Perfil en uso | No | Versión publicada y fijada del perfil |
| studio | `NOISIA_AGENT_REDACTOR_ID` | Perfil en uso | No | Identidad exclusiva del perfil |
| studio | `NOISIA_AGENT_REDACTOR_VERSION` | Perfil en uso | No | Versión publicada y fijada del perfil |
| studio | `NOISIA_AGENT_CLIENTE_ID` | Perfil en uso | No | Identidad exclusiva del perfil |
| studio | `NOISIA_AGENT_CLIENTE_VERSION` | Perfil en uso | No | Versión publicada y fijada del perfil |
| studio | `NOISIA_AGENT_ESTUDIO_LEGACY_VERSION` | Edición heredada o regreso | No | Versión previa compatible con el estudio guardado |
| studio, db | `NOISIA_AGENT_TOOLS_ENABLED` | Por función | No | Activación de la capacidad correspondiente |
| studio | `NOISIA_AGENT_BRIEF_ENABLED` | Por función | No | Activación de la capacidad correspondiente |
| studio | `NOISIA_AGENT_INSIGHTS_ENABLED` | Por función | No | Activación de la capacidad correspondiente |
| studio, db | `NOISIA_AGENT_SOURCES_ENABLED` | Por función | No | Activación de la capacidad correspondiente |
| studio, db | `NOISIA_AGENT_STUDIES_ENABLED` | Por función | No | Activación de la capacidad correspondiente |
| studio, db | `NOISIA_AGENT_ENABLED` | Por función | No | Sesiones administradas |
| studio, db | `NOISIA_STUDY_AGENT_ENABLED` | Por función | No | Autor de estudios |
| studio | `NOISIA_AGENT_BUDGET_CENTS` | Sesiones administradas | No | Tope por sesión |
| studio | `NOISIA_AGENT_ENVIRONMENT_ID` | Sesiones administradas | No | Entorno del proveedor |
| studio | `NOISIA_AGENT_WEBHOOK_ENABLED` | Por función | No | Recepción de eventos |
| studio | `ANTHROPIC_WEBHOOK_SIGNING_KEY` | Webhook activo | Sí | Firma del proveedor |
| studio, worker, db | `NOISIA_CONNECTORS_ENABLED` | Por función | No | Mantener alineado entre servicios |
| studio, worker, db | `NOISIA_CONNECTOR_TRAFFIC_ENABLED` | Por función | No | Mantener alineado entre servicios |
| worker | `NOISIA_CONNECTOR_QUEUE_NAMESPACE` | Tráfico de conectores | No | Espacio exclusivo de las colas de captura |
| worker | `MONID_API_KEY` | Tráfico y cuenta Monid activa | Sí | Credencial del proveedor |
| worker | `SENTIONE_FREE_API_KEY` | Tráfico y cuenta SentiOne activa | Sí | Credencial gratuita del proveedor |
| worker | `NOISIA_AUTOMATIC_PROCESSING_ENABLED` | Por función | No | Procesamiento inicial del worker de Data OS |

**Secuencia de actualización.** Tras comprobar el esquema y las colas, desplegar primero workers. Comprobar arranque y consumo único antes de desplegar Studio del mismo SHA. Si falla un consumidor, mantener Studio en su versión anterior y reconciliar los trabajos pendientes antes de abrir tráfico.

**Ingesta continua.** La 0399 guarda el permiso por workspace en `signal_ingestion_changes`. Consultar la última decisión de la marca y la vigencia de la delegación por conexión. Comprobar cuenta, derechos y límites antes de programar la siguiente ventana. La revocación debe retirar la delegación diaria. El procesamiento inicial automático es independiente de ese permiso. Revisar su interruptor expresamente porque el worker de Data OS lo inicia salvo desactivación explícita.

### Captura por conectores · activación separada

- El auditor aplica 0322 antes de desplegar los lectores. Mantener `NOISIA_CONNECTORS_ENABLED` y `NOISIA_CONNECTOR_TRAFFIC_ENABLED` apagadas en Studio y workers. La primera muestra los controles al equipo. La segunda habilita comandos y tráfico.
- En Studio, `NEXT_PUBLIC_APP_URL` debe ser el origen servido, con esquema, host y puerto si corresponde. Verificarlo al compilar y al ejecutar. Una discrepancia con Origin bloquea los comandos.
- Sólo en workers, comparar los proveedores activos de `signal_connector_accounts` con las credenciales disponibles. Para Monid se usa `MONID_API_KEY`. Para SentiOne se usa `SENTIONE_FREE_API_KEY`. Si ambas cuentas están activas se requieren las dos. La importación manual CSV no requiere una credencial de captura. Nunca usar `SENTIONE_API_KEY` como respaldo. Comprobar su huella contra la cuenta y los saldos antes de habilitar tráfico. Usar `REDIS_URL` y un `NOISIA_CONNECTOR_QUEUE_NAMESPACE` exclusivo del ambiente. `CONNECTOR_TEST_MAX_MENTIONS_PER_SLOT` se reserva para ensayos fuera de producción.
- Cada tramo vuelve a validar derechos, permisos, versión y vigencia. La ventana gratuita conserva el minuto cotizado, incluso al continuar. Cualquier operador con permisos de proceso e importación puede retomar el cursor. La programación sólo retoma un tramo pausado al vencer la cadencia y con delegación vigente. Revisar los comandos por actor y los recibos por intento antes de conciliar.

### Detener el clasificador con trabajo en vuelo

Aplicar 0364 antes de recuperar manualmente recibos en páginas. El auditor configura un plazo de terminación que cubra la llamada más lenta, sus reintentos de transporte, la escritura y la relectura del objeto. Medirlo primero con transporte sintético. Enviar SIGTERM una vez. El consumidor deja las reservas sin enviar para el próximo turno y espera las respuestas en vuelo, su diario, la liquidación y la aplicación antes de cerrar las conexiones. Verificar que el proceso terminó con código cero y que al reanudar se conservan los recibos ya liquidados.

Si el supervisor fuerza la salida, inspeccionar los estados pendientes y los desconocidos antes de relanzar. La recuperación comprueba organización de trabajo, corrida, identificador de llamada, longitud y SHA-256 individual además de la huella del objeto comprimido. Un envío sin evidencia sigue como desconocido. No reenviar a ciegas ni aumentar el tope. La vía anterior de objetos individuales sigue disponible.

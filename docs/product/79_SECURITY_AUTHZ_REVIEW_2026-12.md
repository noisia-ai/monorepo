# Seguridad y derechos de datos · NOI-58 · 12 de diciembre de 2026

**Resultado provisional.** Hay exposiciones de datos internos y permisos incompatibles con la app única. El reinicio con datos vacíos no corrige estos caminos. Prioridad inmediata para la suspensión de cuentas, los alcances de la API pública y las políticas de lectura y gasto del workspace.

Corte de referencia del mapa en `cc8011bd`. Las líneas son las de antes de los parches. `S/` significa `apps/studio/src/`, `D/` significa `infrastructure/db/`, `W/` significa `services/workers/src/` y `A/` significa `S/app/api/data-os/signal/[workspaceId]/`. Revisión estática de entradas, guardias y contratos. Se ejecutaron pruebas locales con datos sintéticos. No se observaron sesiones, llamadas, respuestas reales, configuración de identidad, grants remotos ni tráfico. La matriz final identifica la primera barrera por operación. Las comprobaciones de SQL dinámico y los campos no proyectados necesitan pruebas de integración. No se certifica que no existan otras fugas.

## Hallazgos y correcciones separadas

P0 indica control administrativo o cruce general de organizaciones. P1 indica datos reservados, gasto o escritura fuera del rol. P2 indica una condición de riesgo que depende de configuración o de un consumidor. P3 indica endurecimiento. Las referencias a PR indican propuestas independientes, pendientes de integración.

| Nivel | Evidencia | Escenario y consecuencia | Corrección |
|---|---|---|---|
| P0 | `S/lib/auth/session.ts:15,88–102`, `S/app/api/team/users/[id]/route.ts:13–15` | Un administrador suspendido con sesión válida conserva su rol. PATCH comprueba rol y omite estado. Puede reactivar su propia cuenta o cambiar privilegios de otra. La escritura de sesión conserva la suspensión pero devuelve la fila. | **Arreglado en #377.** El PATCH de usuarios responde 403 a una sesión que no está activa antes de leer el cuerpo, así que un suspendido no puede reactivarse ni cambiar a otra cuenta; la prueba del administrador suspendido cubre la ruta. Queda como endurecimiento, fuera de #377: rechazar la cuenta inactiva en el acceso común de las API, conservar la página de suspensión y volver a comprobar actor activo en la transacción de administración. |
| P1 | `S/app/api/team/invitations/route.ts:18–28`, `team/invitations/[id]/route.ts:11`, `organizations/route.ts:10`, `organizations/[id]/route.ts:12,55` bajo S/app/api | La misma sesión podía listar o crear invitaciones, cancelarlas y cambiar organizaciones. | #377 exige estado activo en los seis handlers. Quedan las rutas protegidas de marca, por ejemplo `S/app/api/brands/route.ts:8–19`, para R18 en #14. |
| P1 | `S/app/api/auth/me/route.ts:15–38` | Un cliente con una concesión antigua todavía sin revocar obtenía nombre, slug e ID de una marca ajena después de cambiar de organización. El perfil de un suspendido también respondía. | #377 exige rol y tipo consistentes, estado activo, organización coincidente y concesión vigente. Sin organización devuelve cero marcas. |
| P1 | `A/studies/route.ts:27–29`, `A/studies/[studyId]/route.ts:18–19`, `D/signal-study.ts:1346–1375` | Con can_view, la lista incluía trabajos en marcha, gastos, topes, cotización y último corte. El detalle incluía todo output. La interfaz ocultaba parte después de descargarlo. Un administrador cliente con capacidades delegadas podía iniciar trabajos. | #374 proyecta sólo estudios terminados, descripción y dirección, ordena en servidor y excluye conteos, costos y notas. Crear, continuar, cancelar, descartar y promover requieren equipo. La consulta conserva workspace y estudio juntos. |
| P1 | `W/workers/signal-study-job.ts:489–501`, `D/signal-study.ts:1346–1359`, `A/studies/[studyId]/route.ts:18–19` | El detalle recuperaba extractos y enlaces guardados al terminar el estudio. Aunque la sesión siga autorizada sobre la marca, pudo vencer la licencia o retirarse el derecho a mostrar el texto. La copia guardada carece de referencia a la mención original para revalidar derechos. | #374 omite todos los extractos guardados y enlaces para cliente. Se mantiene el hallazgo editorial. **Para R19** guardar referencias y recuperar evidencia sólo después de validar vigencia, inclusión y huella del texto en la lectura. Revisar también la conservación del material en el servidor. |
| P1 | `A/listening/map/mentions/route.ts:16–27`, `D/signal-listening-configuration.ts:35–43`, `D/signal-listening-edits.ts:300–312,348–357` | Un lector autorizado de la marca consulta un tema confirmado. Se valida workspace pero se toma texto del mapa y URL de la mención sin comprobar en esta consulta si aún se permite publicar lista y extracto. El bloqueo de temas probables no cubre la retirada de derechos. | **Para R19, #323**. Aplicar los predicados de `D/signal-workspace-topics-serving.ts:649–680` antes de contar y paginar. Exigir fuente, licencia y retención vigentes, usos de métricas, lista y texto en la misma procedencia e integridad del texto. Probar revocación posterior a la construcción del mapa. |
| P1 | `A/labeling/route.ts:13–30`, `D/signal-mass-labeling-product.ts:126–173` | Un lector obtenía IDs de mapa y ejecución, precios, estado de proveedor y conteos. Con capacidades delegadas también había escritura de configuración y arranque de trabajo. | #375 reserva al equipo estado, acciones, cambios de configuración y sugerencias. Las comprobaciones específicas de DB siguen vigentes. |
| P1 | `A/listening/metrics/route.ts:18–20`, `D/signal-listening-configuration.ts:419–465`, `D/signal-listening-edits.ts:243`, `S/lib/data-os/signal-listening-api.ts:107` | Un lector veía answered y totales reconstruibles desde distribución, cruces y tendencia. El mapa exponía cycle_id, ronda y motivos internos. El administrador cliente podía editar preguntas y lanzar una pasada con capacidades delegadas. | #376 reserva la configuración y el arranque al equipo. El mapa indica disponibilidad y conserva la edición por capacidad. #390 conserva las tablas con sus conteos por opción, tema y periodo, que son producto del cliente, y sólo quita `answered` y `revision` de lo que recibe un lector cliente. |
| P1 | `A/memberships/route.ts:91–107`, `D/signal-concept-memberships.ts:54–68,333,516–531` | Un lector de una marca con la función habilitada recibía población, estimaciones, corrida y huellas internas. Un administrador delegado podía pedir pruebas o procesar. | #378 restringe estado, prueba y configuración, incluidos POST y PATCH. Pruebas con ambos roles cliente. |
| P1 | `A/monitoring/monthly-insights/route.ts:11–12`, `D/signal-monitoring-insights.ts:132–150` | El lector recibía ID, saldo reservado y liquidado, error de corrida, disponibilidad del proveedor y presupuesto aun sin poder refrescar. | #379 separa la lectura de las tarjetas del recibo. La cotización y el POST ya exigen rol gestor. |
| P1 | `A/topics/analysis/route.ts:15,26`, `S/lib/data-os/signal-workspace-analysis.ts:37–46,148,214–235`, `D/signal-workspace-capabilities.ts:47–53` | La lectura exige can_view y devuelve ejecuciones y límites del proveedor. Un client_admin con acceso admin de marca puede tener can_request_processing y disparar análisis bajo política vigente. | **Para R19, #14**. Separar gestión de lectura, exigir audiencia interna para todas las acciones de procesamiento, revisar también reintentos y cotizaciones. Eliminar la delegación de gasto en DB y probar los caminos antiguo y gobernado. |
| P1 | `S/lib/data-os/workspace-corpus-embeddings.ts:25–63`, `A/corpus/embeddings/route.ts:10` | La lectura y cotización añaden flags, costo máximo y estado con can_view. La mutación admite capacidad delegada. | **Para R19, #14**. Reservar preparación pagada, lectura de trabajos y cotización al equipo. Repetir la comprobación dentro de la transacción. |
| P1 | `S/lib/data-os/signal-brand-context-processing-quote.ts:215–232`, `A/brand-context/processing-quote/route.ts:10–30` | El flujo de autogestión anterior puede exponer al cliente autorizado los límites de hoy y permite iniciar procesamiento desde una ruta directa. | **Para R18 y R19, #14**. Restringir GET y POST al equipo, retirar las capacidades delegadas y revisar las rutas de procesamiento del mismo flujo. |
| P1 | `S/lib/reporting/public-api.ts:1081–1109` | Una credencial con outputs omitidos o vacíos en JSON recibe alcance global. El formato compacto permite lo mismo sin alcance. Un error de provisión puede dar a un integrador todos los informes publicados. | **Para R18, #14**. Rechazar configuración incompleta, exigir lista explícita por organización y comprobar publicación al obtener el detalle. No provisionar comodines en el reinicio. |
| P1 | `D/signal-processing-policy.ts:38,73–77`, `A/processing-policy/route.ts:11–20` | Con permiso de lectura se consulta el identificador de política, el tope diario, exposición, remanente y acciones. | **Para R19, #14**. Exigir equipo para leer la política. La finalización clásica sí comprueba administrador interno activo en `D/signal-classic-policy-completion.ts:47–50`. |
| P1 | `D/signal-workspace-incremental-candidates.ts:9–11,27–31`, `S/lib/data-os/signal-workspace-analysis.ts:125–129`, `S/lib/data-os/incremental-editorial-quote.ts:33–36` | El lector podía consultar claves de ejecución y reglas de incorporación. Un administrador cliente con capacidad delegada podía obtener el costo y modelo de la siguiente pasada. | #384 añade audiencia de equipo en candidatos y cotización, después de obtener contexto y antes de consultar la operación. |
| P1 | `S/lib/data-os/signal-consumer-signal-reader.ts:23–45`, `S/lib/data-os/signal-workspace-monitoring-native.ts:100–109`, `packages/query-engine/src/signal-workspace-topics-serving-v1.ts:153–161`, `S/lib/data-os/signal-workspace-mentions-native.ts:150–157` | La proyección superior conserva datos anidados. En el camino nativo un cliente puede recibir el identificador de ejecución cuando existe, población técnica y raíces elegibles para el modelo. Menciones añade estado del procesamiento y conteos retenidos. | #388 retira la población técnica, la huella de metadatos y los contadores de elegibilidad anidados. **Pendiente:** `source_engine_execution_id` sigue llegando al cliente en Monitoreo (`S/lib/data-os/signal-workspace-monitoring-native.ts:110`); se retira en el mismo lector de #388, en un PR aparte, y `generation_id` se queda porque es el de navegación. **Para R18 y R19, #14** quedan los datos internos de menciones. Usar listas permitidas recursivas en la proyección y los lectores, también para SSR. Distinguir el identificador de navegación de tópicos del de ejecución. Actualizar el contrato protegido `S/lib/data-os/signal-workspace-monitoring-native.test.ts:85–94` y probar ambos roles cliente. |
| P1 | `A/corpus/readiness/route.ts:14–22`, `S/lib/data-os/workspace-corpus-readiness.ts:23–30`, `D/signal-workspace-corpus-readiness.ts:192–205` | Un lector con can_view recibe registros leídos, excluidos y duplicados, elegibilidad de derechos y semántica, raíces pendientes y errores de conciliación. | **Para R19, #14**. Restringir el diagnóstico al equipo. Mantener sólo volumen de conversación recolectada en la vista cliente. |
| P1 | `A/corpus/preparation/route.ts:25–47`, `S/lib/data-os/workspace-corpus-preparation.ts:22–50`, `D/signal-workspace-corpus-preparation-management.ts:19–23,52–56,97–105,163–165` | Un lector ve fases, cifras procesadas, errores y revisiones de las pasadas. Un administrador cliente con capacidad de importar puede solicitar preparación, porque el servicio usa ese permiso también para procesar. | **Para R19, #14**. Separar permiso de importación del de procesamiento. Reservar la preparación al equipo tanto en HTTP como en la escritura transaccional. |
| P1 | `A/topics/computation/route.ts:15–26`, `D/signal-workspace-topic-computation-management.ts:47–54,76,116,142–145` | El lector de la marca puede consultar la última corrida, la activa, el ID de vectores y prototipos faltantes. El valor can_execute falso en el JSON no restringe la lectura. | **Para R19, #14**. Restringir la vista operativa completa, incluido el detalle por ejecución, y probar los dos roles cliente con y sin clave de idempotencia. |
| P1 | `A/releases/route.ts:33–47`, `S/lib/data-os/signal-strategic-releases.ts:88–105,137–149,569–580` | Aunque se filtran publicaciones y artefactos visibles, el historial de un cliente incluye la instantánea, el análisis base cuando existe y el total de métricas internas. | **Para R18, #14**. Proyectar el entregable publicado por lista permitida en current e history. Conservar versiones y revisiones en servidor. |
| P2 | `A/lineage/route.ts:15–35`, `S/lib/data-os/signal-workspace-serving.ts:1610–1626,1655–1671` | Un cliente de monitoreo puede recibir claves y estados de materialización, huellas de fórmula y de datos y hora de cálculo. Sólo quality_state se recorta aquí. | **Para R19, #14**. Reservar trazabilidad técnica al equipo y probar la consulta sin filtro de métrica. |
| P3 | `S/app/api/health/route.ts:46–62` | Una consulta al estado revela nombres de variables y capacidades faltantes y perfil de ejecución. | **Para R18, #14**. Responder sólo disponibilidad pública y separar los diagnósticos internos. |
| P1 condicional | `S/lib/auth/session.ts:36–63`, `S/lib/auth/roles.ts:106–118` | La identidad se une por correo. Con correos sin verificar en el proveedor, una coincidencia podría heredar la fila o invitación. Cualquier dominio de arranque configurado concede administración en primer acceso. No hay evidencia local de la política del proveedor. | **Para R18, #14**. Verificar propiedad del correo en la identidad autenticada antes de vincular o invitar, fijar vínculo estable y no habilitar bootstrap de dominio general. |
| P1 condicional | `D/migrations/0000_concerned_nextwave.sql:1,33,178` y anexo | Si un rol expuesto conserva privilegios efectivos, tablas sin RLS permiten lecturas por fuera de Studio. El SQL versionado no basta para afirmar que exista acceso remoto. | **Para auditor y R19**. Verificar catálogo, grants heredados y políticas. Planificar migración futura de revocación y RLS con rol servidor dedicado y pruebas negativas. |
| P2 | `S/lib/reporting/public-api.ts:1077,1130–1143`, `S/lib/reporting/public-route-handlers.ts:78,110` | La llave por query puede quedar en historial o logs. El CSV entrecomilla delimitadores pero una celda no confiable puede interpretarse como fórmula. El handler registra errores completos. | Retirar query tras inventariar integradores, usar cabecera, neutralizar celdas al generar CSV para hojas de cálculo y registrar sólo códigos y correlación. #14. |
| P2 | `S/app/api/team/invitations/route.ts:26–31`, `S/lib/engagements/engagement-api.ts:19–39` | Una mutación autenticada por cookies acepta JSON sin comprobar origen en el handler. Un contexto de navegador que adjunte cookies podría inducir una acción. No se verificaron atributos reales de cookie. | Validar origen canónico y Fetch Metadata en mutaciones, exigir tipo de contenido por ruta y token donde haga falta. Mantener callbacks y API por llave separados. Probar multipart, orígenes hermanos y solicitudes sin Origin. |
| P2 | `S/lib/db.ts:53`, `W/db/client.ts:17` | La conexión cifrada omite la verificación de certificado por defecto. Un destino no auténtico podría recibir datos. | Para R19 y plataforma en #14, distribuir CA y verificar host y cadena antes del corte. |
| P2 | `W/workers/tb-step-6-synthesis.ts:225–241` | Si el interruptor de pruebas queda activo, un trabajo finaliza sin encolar controles de calidad. También se prepara una vista previa de texto en el resultado del paso. | Omitir TB_STEP6_ONLY_SKIP_QUALITY_GATES, hacer que el worker productivo ignore el atajo y minimizar las vistas previas. Archivo de #14. |
| P3 | `S/lib/data-os/signal-workspace-context.ts:30–38`, `A/topics/_lib.ts:32–67` | Un lector puede recibir nombres de banderas o códigos no catalogados de excepciones. | Sustituir por códigos públicos estables y conservar diagnóstico redactado en servidor. |

## Controles contrastados y límites

- **Navegación y sesión.** `S/lib/navigation/app-navigation.ts:100` compara tipo y rol. `S/lib/auth/app-guards.ts` resuelve acceso de marca y sección en servidor. El menú de equipo no protege la URL. `S/lib/auth/redirects.ts:52–66` valida ruta relativa, barras y controles, decodifica y excluye API. Mantener origen canónico también en los enlaces de invitación. `auth/setup` devuelve 404. La única acción de servidor localizada es `S/app/actions/locale.ts`, de preferencia de idioma.
- **Workspace.** `S/lib/data-os/signal-workspace-context.ts:25–69` comprueba sesión, suspensión, rol, UUID, resolución y actividad. `signal-workspace.ts:87–95` comprueba organización y acceso de marca para cliente. Los themes se aceptan por organización, excepción que se debe decidir antes de exponerlos. No asumir que can_view implica autorización para el contenido del payload. Verificar por separado SSR, respuestas de red y cachés.
- **Fuentes.** `S/app/api/data-os/_lib/load-import.ts:9–19` exige can_import_mentions. `acquisition-plan/imports/route.ts:35–44` usa el workspace resuelto para conector e historial. `packages/query-engine/src/signal-acquisition-plan-v1.ts:272–280` admite CSV de 1 a 2 000 000 000 bytes y cuatro tipos, incluido binario genérico. `S/lib/data-os/workspace-async-import.ts:398–416` compara bytes y partes. El tipo declarado no verifica el contenido. Probar cabecera, codificación, tamaño efectivo y fórmulas en salida sin modificar el texto recolectado. Revisar con R19 los roles cliente con can_import_mentions y separar carga de configuración de fuentes.
- **Brief, transcripción y gasto.** `D/brand-client-access.ts:68–74` vuelve a comprobar actor interno activo y gestor. `D/brand-engagements.ts:91–97,200–205` enlaza encargo y marca. `D/brand-call-transcripts.ts:108,162` limita por autor antes de vincular, luego admite al equipo interno. `D/brand-intake-agent-runs.ts:215,360,378` asocia recibos al actor. `S/lib/engagements/paid-agent-call.ts:20–48` reserva antes de llamar, conserva resultados y trata desenlace incierto sin repetir la llamada. `S/lib/data-os/brand-research-service.ts:78–87` calcula techo y limita búsquedas. No se identificó descarga directa de URL arbitraria en esa ruta de investigación. Tratar brief y transcript como datos no confiables, sin herramientas que resuelvan marcas por texto libre. Probar dos organizaciones con fixtures antes de habilitar herramientas.
- **Datos del cliente.** Revisar también `S/lib/data-os/signal-consumer-signal-reader.ts` y la carga inicial de SignalV2WorkspacePage. La proyección de overview cubre población, coverage, serie e indicadores. En inspección y página se aplica al bundle. La evidencia de consumidores está reservada al equipo. `A/listening/map/mentions/route.ts:21` impide el nivel probable. `D/signal-listening-edits.ts:421–422` limita la raíz al workspace y mapa. Quedan por validar las combinaciones de segmentos, filtros, fallback importado, archivos signed URL y derechos de redistribución de texto y enlaces. No se revisaron contratos comerciales.
- **Secretos y errores.** NEXT_PUBLIC_APP_NAME y NEXT_PUBLIC_APP_URL son referencias de presentación y origen. No se identificó una clave pública por nombre. La clave de servicio se usa para storage desde servidor. No se leyeron valores ni se verificaron bundles desplegados. `W/process-errors.ts` intenta redactar secretos, pero no convierte en segura cualquier propiedad de error. Probar logs con marcadores sintéticos y revisar el artefacto por nombres de variables antes del corte.

## Comprobaciones adicionales del workspace

- **Menciones y filtros.** `A/mentions/attributes/route.ts:13–23` pasa el actor de sesión y el workspace resuelto. `D/signal-workspace-topics-serving.ts:1881–1902` exige can_view, toma el mapa de ese workspace y obtiene países con esa misma clave. Devuelve opciones de filtro sin los conteos usados para ordenarlas. Comprobar a la vez que no se incluya texto con derechos retirados en ejemplos, resaltados y enlaces firmados.
- **Configuración.** `A/study-stance/route.ts:16–36` exige equipo tanto para leer como para cambiar. `A/listening/cycle/route.ts:11–39` comprueba equipo y vincula el ciclo al workspace de la sesión al solicitar continuación. `A/governance/route.ts:89–106` añade tipo interno al contexto de gestión. `A/sources/route.ts:55–58` exige operador interno para configurar una fuente.
- **Renovación editorial.** En `A/topics/consolidation/editorial/renewal/route.ts:11–20` la cotización viaja al servicio, que primero comprueba can_view en `D/signal-topic-editorial-renewal.ts:24–30`. La función SQL de `D/migrations/0184_signal_topic_editorial_renewal.sql:24–60` vuelve a comprobar actor, dueño, workspace, política, trabajo previo y recibos en curso. No se infiere acceso general a la cotización sólo por la comprobación de lectura. La mutación limita el importe y usa referencia de cotización e idempotencia en `D/signal-topic-editorial-renewal.ts:35–48`. Falta contrastar la versión instalada y los permisos delegados.
- **Pruebas pendientes del corte.** Para cada mutación usar dos organizaciones ficticias y un lector, administrador cliente, analista, administrador interno y suspendido. Variar el identificador de la URL y luego el del cuerpo conservando la sesión. Exigir rechazo antes de encolar o reservar y ninguna diferencia de visibilidad que permita enumeración. Para lecturas repetir con sesión revocada, caché caliente, lectura inicial y paginada. Comparar el JSON completo y los datos SSR con el conjunto de campos acordado, incluidos objetos anidados. No enviar solicitudes a proveedores.

## Consultas para el auditor

Sólo lectura. Ejecutar con visibilidad del catálogo. La primera lista tablas que carecen de RLS o conservan privilegios. Incluye permisos heredados para los dos roles si existen. Repetir en la base vacía antes de habilitar el acceso. Las otras tres devuelven únicamente conteos. La cuarta dimensiona la presencia de extractos, sin mostrar contenidos ni concluir que exista una infracción.


```sql
WITH tables AS (
  SELECT c.oid, c.relname, c.relrowsecurity, c.relforcerowsecurity,
         EXISTS (SELECT FROM aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
                 WHERE a.grantee = 0) AS public_grant
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relkind IN ('r','p')
), checks AS (
  SELECT t.*, r.rolname,
         has_table_privilege(r.oid, t.oid, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')
         OR has_any_column_privilege(r.oid, t.oid, 'SELECT, INSERT, UPDATE, REFERENCES') AS has_access
  FROM tables t LEFT JOIN pg_roles r ON r.rolname IN ('anon','authenticated')
)
SELECT relname, relrowsecurity, relforcerowsecurity, public_grant, rolname, has_access
FROM checks WHERE NOT relrowsecurity OR public_grant OR has_access OR rolname IS NULL
ORDER BY relname, rolname;

SELECT count(*) AS grants_outside_organization
FROM public.user_brand_access a JOIN public.users u ON u.id=a.user_id
JOIN public.brands b ON b.id=a.brand_id
WHERE a.revoked_at IS NULL AND u.user_type='client'
  AND (u.organization_id IS NULL OR u.organization_id IS DISTINCT FROM b.organization_id);

SELECT count(*) AS delegated_admin_grants
FROM public.user_brand_access a JOIN public.users u ON u.id=a.user_id
WHERE a.revoked_at IS NULL AND u.status='active' AND u.primary_role='client_admin'
  AND a.access_level='admin';

SELECT count(*) AS completed_studies_with_stored_excerpts
FROM public.signal_studies s
WHERE s.status = 'completed'
  AND jsonb_path_exists(s.output::jsonb, '$.motives[*].verbatims[*]');
```

## Anexo de tablas

Barrido estático de 290 archivos SQL numerados 0000–0309 en orden léxico. Se normalizaron comillas, se siguieron CREATE TABLE y DROP TABLE y se buscaron ENABLE ROW LEVEL SECURITY, REVOKE ALL por tabla o lista y bucles con nombres enumerados y roles condicionales. Las marcas dicen qué **no quedó demostrado en archivos**. SQL dinámico, permisos por defecto, funciones, particiones, recreaciones y privilegios añadidos después pueden cambiar el resultado. Cada número es la migración donde se identificó la creación de la tabla. No se ejecutó SQL.

Se detectaron 404 nombres. Para 106 hay evidencia de RLS. Para 92 se identificaron también las tres revocaciones. Quedan 312 por contrastar.

### Falta evidencia de RLS, public, anon, authenticated (260)

- 0000 · `authors`, `brand_seeds`, `brands`, `competitors`, `import_batches`, `mentions`, `methodologies`, `organizations`, `study_corpora`, `themes`, `user_brand_access`, `users`
- 0002 · `memory_brand`, `memory_industry`, `query_iterations`
- 0006 · `corpus_snapshots`, `corpus_snapshot_mentions`, `cleanup_actions`
- 0007 · `tb_analyses`, `tb_findings`, `tb_finding_citations`, `tb_mention_codings`, `tb_recommendations`, `tb_quality_gates`, `tb_pipeline_steps`
- 0008 · `published_outputs`
- 0010 · `brand_knowledge_sources`
- 0015 · `semantic_embeddings`
- 0016 · `tb_insights`, `tb_open_signals`
- 0018 · `invitations`
- 0019 · `corpus_entities`
- 0024 · `corpus_snapshot_aggregates`
- 0025 · `engine_analyses`, `engine_findings`, `engine_codings`, `engine_finding_citations`, `engine_pipeline_steps`
- 0026 · `query_packs`, `mention_query_sources`, `canonical_signals`, `signal_observations`, `signal_observation_evidence`
- 0030 · `signal_composer_edits`
- 0033 · `engine_run_mention_map`
- 0034 · `data_sources`, `source_sync_runs`, `report_periods`, `signal_period_metrics`, `marketing_moves`, `chart_aggregates`, `performance_records`
- 0035 · `data_assets`, `data_asset_fields`, `data_contracts`, `data_quality_rules`, `data_quality_results`, `brand_os_profiles`, `brand_os_objectives`, `brand_os_briefs`, `brand_os_audiences`, `brand_os_products`, `brand_os_claims`, `brand_os_campaigns`, `brand_os_competitors`, `brand_os_events`, `brand_os_seed_sets`, `brand_os_seed_terms`, `brand_os_links`, `knowledge_chunks`, `knowledge_assertions`, `knowledge_assertion_links`, `knowledge_assertion_review_events`, `knowledge_usage_events`, `taxonomies`, `taxonomy_terms`, `taxonomy_term_edges`, `methodology_taxonomy_bindings`, `tagging_rule_sets`, `tagging_model_versions`, `intelligence_entities`, `entity_aliases`, `entity_links`, `record_entity_links`, `record_tags`, `record_feature_values`, `tag_review_events`, `lineage_edges`, `metric_definitions`, `semantic_models`, `metric_materializations`, `dashboard_data_refs`
- 0036 · `data_observations`
- 0037 · `query_validation_runs`, `query_validation_attempts`, `query_validation_mentions`, `corpus_assessments`, `corpus_assessment_mentions`
- 0043 · `data_asset_records`
- 0045 · `tb_strategic_opportunities`, `tb_opportunity_findings`, `tb_action_studio`, `tb_action_findings`
- 0046 · `analysis_artifacts`, `analysis_evidence_groups`, `analysis_evidence_links`, `analysis_artifact_relations`, `analysis_artifact_review_events`, `published_output_artifacts`
- 0047 · `signal_workspaces`, `signal_workspace_corpora`
- 0048 · `signal_refresh_policies`, `signal_data_watermarks`, `signal_refresh_runs`, `signal_data_invalidations`, `signal_interpretation_freshness`
- 0052 · `metric_interpretation_runs`, `metric_interpretations`, `metric_interpretation_evidence`
- 0053 · `tb_finding_structured_evidence_refs`
- 0054 · `tb_temporal_metrics`, `tb_finding_temporal_comparisons`, `signal_workspace_releases`, `signal_workspace_release_artifacts`, `signal_workspace_current_releases`
- 0057 · `signal_taxonomy_profiles`
- 0059 · `signal_workspace_reports`, `signal_population_definitions`, `signal_workspace_population_pointers`, `signal_mention_import_memberships`, `signal_mention_study_memberships`, `signal_mention_attributions`, `signal_population_memberships`, `signal_snapshot_watermarks`, `signal_workspace_report_current_releases`
- 0060 · `signal_operational_serving_shadow_results`
- 0061 · `signal_operational_shadow_requests`
- 0062 · `signal_strategic_run_outbox`, `tb_analysis_context_refs`, `tb_reusable_assertion_review_events`
- 0064 · `signal_mention_attribution_review_events`
- 0065 · `signal_semantic_resolution_runs`, `signal_semantic_resolution_run_items`
- 0067 · `signal_mention_governance_events`
- 0068 · `signal_population_policy_bundles`, `signal_population_policy_entities`, `signal_population_policy_compilations`, `signal_governed_view_bindings`, `signal_governed_view_binding_events`
- 0069 · `signal_quality_policies`, `signal_retention_policies`, `signal_licensing_policies`, `signal_licensing_policy_usages`, `signal_provenance_policy_bindings`, `signal_data_governance_policy_events`, `signal_governed_view_population_derivations`, `signal_data_governance_evaluations`, `signal_data_governance_evaluation_items`, `signal_data_governance_invalidations`
- 0071 · `signal_governed_brand_binding_set_operations`, `signal_governed_brand_binding_set_operation_items`
- 0074 · `signal_strategic_run_controls`, `signal_strategic_sealed_sample_items`, `signal_strategic_budget_reservations`, `signal_strategic_step_outbox`, `signal_strategic_step_outbox_events`, `signal_strategic_review_release_operations`, `signal_strategic_release_promotion_operations`
- 0078 · `signal_governance_control_operations`
- 0079 · `signal_workspace_import_outbox`, `signal_workspace_import_events`
- 0082 · `signal_semantic_review_projection_state`, `signal_semantic_review_projection_items`, `signal_semantic_review_projection_aggregates`, `signal_semantic_review_projection_dirty_roots`, `signal_semantic_review_projection_outbox`, `signal_semantic_resolution_child_batches`, `signal_semantic_resolution_child_outbox`, `signal_semantic_resolution_item_attempts`, `signal_semantic_resolution_run_events`
- 0084 · `signal_competitor_lifecycle_events`, `signal_acquisition_plans`, `signal_acquisition_reference_decisions`, `signal_acquisition_slots`, `signal_acquisition_query_versions`, `signal_acquisition_plan_events`, `signal_provider_mention_observations`, `signal_provider_mention_observation_terms`
- 0086 · `signal_acquisition_query_review_events`
- 0087 · `signal_classification_operations`, `signal_classification_events`, `signal_labeling_function_versions`, `signal_classification_approval_policies`, `signal_tagging_model_version_events`, `signal_classification_generations`, `signal_classification_generation_items`, `signal_classification_assignments`, `signal_classification_gold_set_versions`, `signal_classification_gold_items`, `signal_classification_evaluations`, `signal_classification_evaluation_slices`, `signal_classification_projection_runs`
- 0090 · `signal_topic_discovery_review_packets`, `signal_topic_discovery_reviews`, `signal_topic_discovery_review_decisions`, `signal_topic_discovery_outlier_decisions`, `signal_topic_discovery_review_events`
- 0091 · `signal_semantic_context_generations`, `signal_semantic_context_element_versions`, `signal_semantic_context_events`
- 0092 · `signal_semantic_context_proposal_runs`, `signal_semantic_context_budget_reservations`, `signal_semantic_context_proposal_outbox`, `signal_semantic_context_proposal_run_events`
- 0094 · `signal_semantic_context_proposal_revalidations`
- 0097 · `signal_semantic_context_merge_edges`, `signal_semantic_context_review_annotations`
- 0107 · `signal_topic_evaluation_runs`, `signal_topic_evaluation_reservations`, `signal_topic_evaluation_outbox`, `signal_topic_evaluation_input_evidence`, `signal_topic_evaluation_candidates`, `signal_topic_evaluation_candidate_evidence`, `signal_topic_evaluation_events`
- 0108 · `signal_topic_evaluation_candidate_review_operations`, `signal_topic_evaluation_candidate_revisions`, `signal_topic_evaluation_candidate_review_events`
- 0110 · `signal_topic_evaluation_successor_operations`
- 0112 · `signal_topic_evaluation_v2_snapshots`, `signal_topic_evaluation_v2_clusters`, `signal_topic_evaluation_v2_cluster_memberships`, `signal_topic_evaluation_v2_runs`, `signal_topic_evaluation_v2_retrievals`, `signal_topic_evaluation_v2_retrieval_evidence`, `signal_topic_evaluation_v2_model_turns`, `signal_topic_evaluation_v2_candidates`, `signal_topic_evaluation_v2_candidate_revisions`, `signal_topic_evaluation_v2_candidate_evidence`, `signal_topic_evaluation_v2_rankings`
- 0113 · `signal_topic_evaluation_v2_execution_authorizations`
- 0115 · `signal_topic_evaluation_v2_candidate_review_operations`, `signal_topic_evaluation_v2_candidate_editorial_revisions`, `signal_topic_evaluation_v2_candidate_review_events`
- 0122 · `signal_topic_evaluation_v2_result_import_receipts`, `signal_topic_evaluation_v2_archived_refinements`
- 0123 · `signal_topic_contract_draft_versions`, `signal_topic_contract_draft_trial_receipts`
- 0124 · `signal_topic_rule_cohort_versions`, `signal_topic_rule_cohort_trial_receipts`
- 0125 · `signal_topic_rule_suggestion_receipts`, `signal_topic_rule_suggestion_draft_links`
- 0126 · `signal_topic_rule_suggestion_executions`
- 0127 · `signal_topic_catalog_operations`, `signal_topic_membership_overrides`, `signal_topic_membership_operations`
- 0128 · `signal_topic_classification_outbox`, `signal_topic_embedding_calls`
- 0181 · `signal_topic_consolidation_snapshots`, `signal_topic_consolidation_bindings`, `signal_topic_consolidation_activation_operations`

### Falta evidencia de RLS (32)

- 0155 · `signal_processing_policy_versions`, `signal_processing_policy_actions`, `signal_processing_admissions`
- 0156 · `signal_brand_context_processing_receipts`
- 0163 · `signal_semantic_context_automatic_cohort_validations`
- 0174 · `signal_topic_consolidation_artifacts`, `signal_topic_consolidation_runs`, `signal_topic_atomic_groups`, `signal_topic_atomic_group_roots`, `signal_topic_atomic_group_evidence`, `signal_topic_consolidation_communities`, `signal_topic_consolidation_community_members`, `signal_topic_consolidation_revisions`, `signal_topic_editorial_concepts`, `signal_topic_consolidation_decisions`
- 0211 · `signal_interest_decision_owners_v1`, `signal_interest_decision_request_keys_v1`, `signal_interest_decision_owner_admissions_v1`, `signal_interest_decision_pages_v1`, `signal_interest_decision_requests_v1`, `signal_interest_decision_request_roots_v1`, `signal_interest_decision_batches_v1`, `signal_interest_decision_calls_v1`, `signal_interest_decision_root_evidence_v1`, `signal_interest_decision_batch_polls_v1`, `signal_interest_decision_platform_benchmarks_v1`, `signal_interest_decision_prepublication_evaluations_v1`, `signal_interest_decision_model_bootstrap_keys_v1`
- 0212 · `signal_defined_interest_selection_operations`, `signal_defined_interest_selections`
- 0220 · `signal_interest_decision_provider_inventories_v1`
- 0243 · `signal_workspace_features`

### Falta evidencia de anon, authenticated (14)

- 0159 · `signal_brand_context_source_reconciliations`
- 0207 · `signal_topic_editorial_global_continuations_v2`
- 0221 · `signal_labeler_versions`, `signal_labeling_runs`, `signal_labeling_calls`, `signal_workspace_labelers`
- 0222 · `signal_entity_context_versions`, `signal_entity_context_affected_roots`
- 0223 · `signal_mention_facet_labels`, `signal_mention_facet_overrides`
- 0226 · `signal_concept_memberships`, `signal_concept_membership_overrides`
- 0259 · `signal_hybrid_membership_routes`, `signal_hybrid_membership_decisions`

### Falta evidencia de RLS, anon, authenticated (6)

- 0202 · `signal_topic_editorial_global_stages_v2`, `signal_topic_editorial_global_stage_requests_v2`, `signal_topic_editorial_global_stage_calls_v2`, `signal_topic_editorial_global_stage_batches_v2`, `signal_topic_editorial_global_stage_batch_items_v2`, `signal_topic_editorial_global_stage_catalog_v2`

## Matriz por operación viva

Rutas relativas a `S/app`. Añadir `/route.ts` y usar la línea del verbo. Se muestran las funciones visibles en el handler y las delegaciones relevantes, en orden de aparición. Los verbos comparten la clasificación de su ruta. Las líneas no prueban el uso de cada verbo por separado. Un guard común sólo acredita el primer control, no el aislamiento de campos o del SQL posterior. Los hallazgos de arriba prevalecen sobre el nombre de cualquier función.

| Verbo y línea | Ruta | Guardia o entrada delegada | Acción o segundo control |
|---|---|---|---|
| GET L3 | `/api/auth/[kindeAuth]` | handleAuth | Respuesta del handler |
| GET L9 | `/api/auth/kinde_callback` | handleKindeCallbackRequest | Respuesta del handler |
| GET L8 | `/api/auth/me` | getAuthenticatedAppUser | Respuesta del handler |
| GET L7 | `/api/auth/setup` | Cierre 404 | Respuesta del handler |
| GET L9 | `/api/brand-context/preparation-quote` | getAuthenticatedAppUser | canCreateBrandOrTheme, quoteBrandContextPreparationForActorV1 |
| DELETE L10 | `/api/brands/[id]/access/invitations/[invitationId]` | engagementActor | engagementResponse |
| DELETE L10 | `/api/brands/[id]/access/members/[userId]` | engagementActor | engagementResponse |
| POST L19 | `/api/brands/[id]/access` | engagementActor | jsonBody, engagementValue, sendEmail |
| DELETE L12 | `/api/brands/[id]/competitors/[competitorId]` | getAuthenticatedAppUser | canCreateBrandOrTheme, loadClientBrandContextAccessV1, getBrandDetailForUser, retireSignalCompetitorsV1, refreshAutomaticBrandContextKnowledgeV1 |
| POST L12 | `/api/brands/[id]/competitors` | getAuthenticatedAppUser | canCreateBrandOrTheme, loadClientBrandContextAccessV1, getBrandDetailForUser, createOrReactivateSignalCompetitorsV1, prepareAfterCompetitorMutation |
| DELETE L59 | `/api/brands/[id]/competitors` | getAuthenticatedAppUser | canCreateBrandOrTheme, loadClientBrandContextAccessV1, getBrandDetailForUser, retireSignalCompetitorsV1, prepareAfterCompetitorMutation |
| POST L9 | `/api/brands/[id]/engagements/[engagementId]/approve` | engagementActor | jsonBody, engagementResponse |
| POST L9 | `/api/brands/[id]/engagements/[engagementId]/archive` | engagementActor | engagementResponse |
| POST L11 | `/api/brands/[id]/engagements/[engagementId]/brand-os-proposal/apply` | engagementActor | jsonBody, engagementResponse, brandOsProposalDeps |
| POST L9 | `/api/brands/[id]/engagements/[engagementId]/brand-os-proposal/estimate` | engagementActor | engagementResponse, brandOsProposalDeps |
| POST L14 | `/api/brands/[id]/engagements/[engagementId]/brand-os-proposal` | engagementActor | jsonBody, engagementResponse, brandOsProposalDeps |
| GET L10 | `/api/brands/[id]/engagements/[engagementId]` | engagementActor | engagementResponse |
| PUT L17 | `/api/brands/[id]/engagements/[engagementId]` | engagementActor | jsonBody, engagementValue, engagementResponse |
| GET L8 | `/api/brands/[id]/engagements` | engagementActor | engagementResponse |
| POST L14 | `/api/brands/[id]/engagements` | engagementActor | jsonBody, engagementResponse |
| PATCH L21 | `/api/brands/[id]/knowledge/[sourceId]` | getAuthenticatedAppUser | canCreateBrandOrTheme, loadClientBrandContextAccessV1, getBrandDetailForUser, domainMutationErrorResponse, lockClientBrandContextAccessV1 |
| DELETE L119 | `/api/brands/[id]/knowledge/[sourceId]` | getAuthenticatedAppUser | canCreateBrandOrTheme, loadClientBrandContextAccessV1, getBrandDetailForUser, domainMutationErrorResponse, lockClientBrandContextAccessV1 |
| GET L15 | `/api/brands/[id]/knowledge` | getAuthenticatedAppUser | canCreateBrandOrTheme, loadClientBrandContextAccessV1, getBrandDetailForUser |
| POST L45 | `/api/brands/[id]/knowledge` | getAuthenticatedAppUser | canCreateBrandOrTheme, loadClientBrandContextAccessV1, getBrandDetailForUser, lockClientBrandContextAccessV1, reconcileAndEnsureBrandContextAfterCommittedMutationV1 |
| PATCH L26 | `/api/brands/[id]` | getAuthenticatedAppUser | canCreateBrandOrTheme, loadClientBrandContextAccessV1, canonicalClientBrandUpdateRequestV1, getBrandDetailForUser, brandContextDomainMutationErrorResponse |
| DELETE L284 | `/api/brands/[id]` | getAuthenticatedAppUser | canCreateBrandOrTheme, getBrandDetailForUser, permanentlyDeleteBrand |
| POST L9 | `/api/brands/call-transcripts/[transcriptId]/intake/estimate` | transcriptActor | jsonBody, engagementResponse, transcriptIntakeDeps |
| POST L15 | `/api/brands/call-transcripts/[transcriptId]/intake` | transcriptActor | jsonBody, engagementResponse, transcriptIntakeDeps |
| GET L15 | `/api/brands/call-transcripts/[transcriptId]` | transcriptActor | engagementResponse |
| POST L14 | `/api/brands/call-transcripts` | transcriptActor | engagementResponse, transcriptFileFromRequest, uploadTranscript |
| POST L32 | `/api/brands/intake-suggestions` | getAuthenticatedAppUser | canCreateBrandOrTheme, estimateBrandResearch, runBrandResearch |
| GET L7 | `/api/brands` | getAuthenticatedAppUser | canAccessStudio, listBrandsForUser |
| POST L30 | `/api/brands` | getAuthenticatedAppUser | createBrandForActorV1 |
| GET L31 | `/api/data-os/signal/[workspaceId]/acquisition-plan/brief` | loadSignalAcquisitionBriefContextProductV1 | managed, domainError |
| POST L42 | `/api/data-os/signal/[workspaceId]/acquisition-plan/brief` | loadSignalWorkspaceContextForManagement | managed, rejected, sealSignalAcquisitionBriefFromOperatorProductV1, domainError |
| GET L17 | `/api/data-os/signal/[workspaceId]/acquisition-plan/imports/[importBatchId]` | loadSignalWorkspaceContextForImport | resolveWorkspaceImportConnectorV1, operatorError, loadWorkspaceImportV1 |
| POST L37 | `/api/data-os/signal/[workspaceId]/acquisition-plan/imports/[importBatchId]` | loadSignalWorkspaceContextForImport | resolveWorkspaceImportConnectorV1, operatorError, finalizeWorkspaceImportUploadV1, retryWorkspaceImportFromStorageV1, failWorkspaceImportUploadV1 |
| GET L22 | `/api/data-os/signal/[workspaceId]/acquisition-plan/imports` | loadSignalWorkspaceContextForImport | operatorError, resolveWorkspaceConnectorByKeyV1, loadWorkspaceAcquisitionImportHistoryV1 |
| POST L56 | `/api/data-os/signal/[workspaceId]/acquisition-plan/imports` | loadSignalWorkspaceContextForImport | operatorError, resolveWorkspaceConnectorByKeyV1, createWorkspaceImportUploadV1 |
| POST L10 | `/api/data-os/signal/[workspaceId]/acquisition-plan/promote` | loadSignalWorkspaceContextForManagement | withSignalAcquisitionTransactionV1 |
| GET L25 | `/api/data-os/signal/[workspaceId]/acquisition-plan/query-generation` | managed | rejected, loadSignalAcquisitionQueryGenerationPreflightProductV1, domainError |
| POST L44 | `/api/data-os/signal/[workspaceId]/acquisition-plan/query-generation` | loadSignalWorkspaceContextForManagement | managed, rejected, generateSignalAcquisitionQueryDraftsProductV1, domainError |
| POST L5 | `/api/data-os/signal/[workspaceId]/acquisition-plan/reference-decisions` | loadSignalWorkspaceContextForManagement | withSignalAcquisitionTransactionV1 |
| GET L19 | `/api/data-os/signal/[workspaceId]/acquisition-plan` | loadSignalWorkspaceContextForImport | loadSignalAcquisitionPlanProductV1, rejected |
| POST L30 | `/api/data-os/signal/[workspaceId]/acquisition-plan` | loadSignalWorkspaceContextForManagement | managed, missingKey, invalid, withSignalAcquisitionTransactionV1, rejected |
| GET L20 | `/api/data-os/signal/[workspaceId]/acquisition-plan/slots/[slotKey]/query-versions/[queryVersion]` | managed | loadSignalAcquisitionQueryDraftDetailProductV1, domainError |
| POST L34 | `/api/data-os/signal/[workspaceId]/acquisition-plan/slots/[slotKey]/query-versions/[queryVersion]` | loadSignalWorkspaceContextForManagement | managed, rejected, withSignalAcquisitionTransactionV1, domainError |
| POST L5 | `/api/data-os/signal/[workspaceId]/acquisition-plan/slots/[slotKey]/query-versions` | loadSignalWorkspaceContextForManagement | withSignalAcquisitionTransactionV1 |
| POST L16 | `/api/data-os/signal/[workspaceId]/admin-mentions/[mentionId]/governance` | handleSignalAdminMentionGovernanceMutation | Respuesta del handler |
| GET L24 | `/api/data-os/signal/[workspaceId]/admin-mentions` | loadSignalWorkspaceContextForStrategicReview | loadSignalWorkspaceCanonicalMentionByIdV1, loadSignalAdminMentionOperatorV1, signalJsonResponse, resolveSignalAdminMentionOperatorFilterIdsV1, loadSignalWorkspaceCanonicalMentionsV1 |
| GET L26 | `/api/data-os/signal/[workspaceId]/brand-context/processing-quote` | getBrandContextProcessingQuote | Respuesta del handler |
| POST L30 | `/api/data-os/signal/[workspaceId]/brand-context/processing-quote` | startBrandContextProcessing | Respuesta del handler |
| GET L21 | `/api/data-os/signal/[workspaceId]/brand-monitoring` | loadSignalWorkspaceModuleContext | resolveSignalClientEvidenceServingScopeV1, loadSignalBrandMonitoringV1, scheduleSignalBrandMonitoringShadowV1, signalBackendErrorResponse |
| GET L15 | `/api/data-os/signal/[workspaceId]/breakdowns` | loadSignalWorkspaceModuleContext | canonicalSignalDimension, loadSignalBreakdownV1, signalMaterializationResultResponse, signalBackendErrorResponse |
| GET L15 | `/api/data-os/signal/[workspaceId]/comparison` | loadSignalWorkspaceModuleContext | loadSignalComparisonV1, signalMaterializationResultResponse, signalBackendErrorResponse |
| GET L6 | `/api/data-os/signal/[workspaceId]/corpus/embeddings/quote` | loadSignalWorkspaceContextForTopics | quoteWorkspaceCorpusEmbeddingsForActorV1, embeddingFailedResponse |
| GET L8 | `/api/data-os/signal/[workspaceId]/corpus/embeddings` | loadSignalWorkspaceContextForTopics | loadWorkspaceCorpusEmbeddingsForActorV1, embeddingFailedResponse |
| POST L20 | `/api/data-os/signal/[workspaceId]/corpus/embeddings` | loadSignalWorkspaceContextForTopics | requestWorkspaceCorpusEmbeddingsForActorV1, embeddingFailedResponse |
| GET L23 | `/api/data-os/signal/[workspaceId]/corpus/preparation` | loadSignalWorkspaceContextForTopics | loadWorkspaceCorpusPreparationForActorV1, failed |
| POST L34 | `/api/data-os/signal/[workspaceId]/corpus/preparation` | loadSignalWorkspaceContextForTopics | requestWorkspaceCorpusPreparationForActorV1, failed |
| GET L11 | `/api/data-os/signal/[workspaceId]/corpus/readiness` | loadSignalWorkspaceContextForTopics | loadWorkspaceCorpusReadinessForActorV1 |
| GET L87 | `/api/data-os/signal/[workspaceId]/facets` | loadSignalWorkspaceContextForTopics | loadMentionFacetBrowserForActorV1, loadMentionFacetsStatusForActorV1, getServingFacets, loadMentionFacetsAvailabilityV1 |
| POST L115 | `/api/data-os/signal/[workspaceId]/facets` | loadSignalWorkspaceContextForTopics | confirmMentionFacetsForActorV1, requestMentionFacetsForActorV1 |
| PATCH L166 | `/api/data-os/signal/[workspaceId]/facets` | loadSignalWorkspaceContextForTopics | overrideMentionFacetsForActorV1 |
| GET L84 | `/api/data-os/signal/[workspaceId]/governance` | loadSignalWorkspaceContextForManagement | loadSignalGovernancePreparationForWorkspaceV1, forbiddenGovernance |
| POST L99 | `/api/data-os/signal/[workspaceId]/governance` | loadSignalWorkspaceContextForManagement | forbiddenGovernance, executeSignalGovernanceControlCommandInTransactionV1 |
| GET L13 | `/api/data-os/signal/[workspaceId]/imports/setup` | loadSignalWorkspaceContextForImport | loadWorkspaceManualImportSetupProductV1, rejected |
| POST L23 | `/api/data-os/signal/[workspaceId]/imports/setup` | loadSignalWorkspaceContextForImport | rejected, prepareWorkspaceManualImportInTransactionV1 |
| GET L13 | `/api/data-os/signal/[workspaceId]/interpretations` | loadSignalWorkspaceModuleContext | loadSignalInterpretationsV1, signalJsonResponse, signalBackendErrorResponse |
| GET L11 | `/api/data-os/signal/[workspaceId]/labeling` | loadSignalWorkspaceContextForTopics | Respuesta del handler |
| POST L25 | `/api/data-os/signal/[workspaceId]/labeling` | loadSignalWorkspaceContextForTopics | signalWorkspaceFeatureEnabledV1, loadMassLabelingProductStatusV2, enableMassLabelingProductV2, requestMassLabelingProductV2, enqueueMassLabelingExtensionV2 |
| GET L10 | `/api/data-os/signal/[workspaceId]/labeling/settings` | loadSignalWorkspaceContextForTopics | readsWholeListeningSetup, getMassLabelingStudyPolicyV1 |
| PUT L23 | `/api/data-os/signal/[workspaceId]/labeling/settings` | loadSignalWorkspaceContextForTopics | updateMassLabelingStudyPolicyV1 |
| GET L10 | `/api/data-os/signal/[workspaceId]/labeling/settings/suggestions` | loadSignalWorkspaceContextForTopics | loadMassLabelingLexiconSuggestionsV1 |
| POST L21 | `/api/data-os/signal/[workspaceId]/labeling/settings/suggestions` | loadSignalWorkspaceContextForTopics | dismissMassLabelingLexiconSuggestionV1 |
| GET L13 | `/api/data-os/signal/[workspaceId]/lineage` | loadSignalWorkspaceModuleContext | loadSignalLineageV1, signalJsonResponse, signalBackendErrorResponse |
| GET L21 | `/api/data-os/signal/[workspaceId]/listening/cycle` | access | getSignalListeningCycleStateV1 |
| POST L29 | `/api/data-os/signal/[workspaceId]/listening/cycle` | access | continueSignalListeningCycleForWorkspaceV1, requestSignalListeningCycleV1 |
| POST L10 | `/api/data-os/signal/[workspaceId]/listening/map/edits` | loadSignalWorkspaceContextForTopics | applySignalListeningHumanEditV1 |
| GET L13 | `/api/data-os/signal/[workspaceId]/listening/map/mentions` | loadSignalWorkspaceContextForTopics | readsConsumerSignalV1, readSignalListeningTopicMentionsV1 |
| GET L13 | `/api/data-os/signal/[workspaceId]/listening/map` | loadSignalWorkspaceContextForTopics | readsConsumerSignalV1, readSignalListeningMapV1 |
| GET L10 | `/api/data-os/signal/[workspaceId]/listening/metrics` | loadSignalWorkspaceContextForTopics | readSignalListeningQuestionMetricsV1 |
| GET L23 | `/api/data-os/signal/[workspaceId]/listening` | access | estimateSignalListeningV1, getSignalListeningStateV1 |
| PUT L39 | `/api/data-os/signal/[workspaceId]/listening` | access | saveSignalListeningQuestionsV1 |
| POST L49 | `/api/data-os/signal/[workspaceId]/listening` | access | requestSignalListeningV1 |
| GET L14 | `/api/data-os/signal/[workspaceId]/memberships/configuration` | loadSignalWorkspaceContextForTopics | loadMembershipConfigurationForActorV1 |
| PATCH L20 | `/api/data-os/signal/[workspaceId]/memberships/configuration` | loadSignalWorkspaceContextForTopics | configureMembershipForActorV1 |
| GET L32 | `/api/data-os/signal/[workspaceId]/memberships/preview` | loadSignalWorkspaceContextForTopics | loadMembershipPreviewForActorV1 |
| POST L59 | `/api/data-os/signal/[workspaceId]/memberships/preview` | loadSignalWorkspaceContextForTopics | requestMembershipsForActorV1 |
| GET L87 | `/api/data-os/signal/[workspaceId]/memberships` | loadSignalWorkspaceContextForTopics | loadMembershipStatusForActorV1 |
| POST L113 | `/api/data-os/signal/[workspaceId]/memberships` | loadSignalWorkspaceContextForTopics | replayMembershipsForActorV1, confirmMembershipsForActorV1, requestMembershipsForActorV1 |
| PATCH L151 | `/api/data-os/signal/[workspaceId]/memberships` | loadSignalWorkspaceContextForTopics | overrideMembershipsForActorV1, selectMembershipForActorV1 |
| GET L12 | `/api/data-os/signal/[workspaceId]/mentions/attributes` | loadSignalWorkspaceContextForTopics | loadSignalWorkspaceMentionAttributeOptionsV1, nativeMentionsErrorResponseV1 |
| GET L24 | `/api/data-os/signal/[workspaceId]/mentions` | loadSignalWorkspaceContextForTopics | loadSignalWorkspaceModuleContext, loadNativeSignalMentionsV1, nativeMentionsErrorResponseV1, loadSignalMentionByIdV1, loadSignalMentionsV1 |
| GET L13 | `/api/data-os/signal/[workspaceId]/metric-groups` | loadSignalWorkspaceModuleContext | loadSignalMetricGroupsV1, signalJsonResponse, signalBackendErrorResponse |
| GET L7 | `/api/data-os/signal/[workspaceId]/monitoring/monthly-insights/quote` | loadSignalWorkspaceContextForTopics | requireMonitoringInsightManagerV1, quoteWorkspaceMonitoringInsightsV1, monitoringInsightErrorV1 |
| GET L8 | `/api/data-os/signal/[workspaceId]/monitoring/monthly-insights` | loadSignalWorkspaceContextForTopics | loadWorkspaceMonitoringInsightsV1, monitoringInsightErrorV1 |
| POST L15 | `/api/data-os/signal/[workspaceId]/monitoring/monthly-insights` | loadSignalWorkspaceContextForTopics | requireMonitoringInsightManagerV1, requestWorkspaceMonitoringInsightsV1, loadWorkspaceMonitoringInsightsV1, monitoringInsightErrorV1 |
| POST L9 | `/api/data-os/signal/[workspaceId]/processing-policy/completion` | loadSignalWorkspaceContextForTopics | completeSignalClassicPolicyV1 |
| GET L11 | `/api/data-os/signal/[workspaceId]/processing-policy` | loadSignalWorkspaceContextForTopics | loadSignalProcessingPolicyForActorV1 |
| GET L31 | `/api/data-os/signal/[workspaceId]/releases` | loadSignalWorkspaceContext | loadSignalStrategicReleasesV1, signalJsonResponse, signalBackendErrorResponse |
| POST L54 | `/api/data-os/signal/[workspaceId]/releases` | loadSignalWorkspaceContext | canManageSignalStrategicReleases, createSignalStrategicReleaseDraft, promoteSignalStrategicRelease, signalBackendErrorResponse |
| GET L14 | `/api/data-os/signal/[workspaceId]/reports/triggers-barriers/authority` | loadSignalWorkspaceContextForManagement | loadSignalStrategicProductStatusForWorkspaceV1 |
| POST L24 | `/api/data-os/signal/[workspaceId]/reports/triggers-barriers/authority` | loadSignalWorkspaceContextForManagement | reconcileSignalStrategicProductAuthorityInTransactionV1 |
| GET L11 | `/api/data-os/signal/[workspaceId]/reports/triggers-barriers/runs/[analysisId]` | loadSignalWorkspaceContextForManagement | loadSignalTbStrategicRunStatus, signalBackendErrorResponse |
| DELETE L35 | `/api/data-os/signal/[workspaceId]/reports/triggers-barriers/runs/[analysisId]` | loadSignalWorkspaceContextForManagement | requestSignalTbStrategicRunCancel, signalBackendErrorResponse |
| GET L36 | `/api/data-os/signal/[workspaceId]/reports/triggers-barriers/runs` | loadSignalWorkspaceContextForManagement | preflightSignalTbStrategicRun, signalBackendErrorResponse |
| POST L80 | `/api/data-os/signal/[workspaceId]/reports/triggers-barriers/runs` | loadSignalWorkspaceContextForManagement | assertSignalTbStrategicLaunchRequest, prepareSignalTbStrategicRun, launchSignalTbStrategicRunV2, signalBackendErrorResponse |
| GET L16 | `/api/data-os/signal/[workspaceId]` | loadSignalWorkspaceModuleContext | resolveSignalModuleServingScopeV1, loadSignalWorkspaceHomeV1, finalizeSignalModuleServingScopeV1, signalJsonResponse, signalBackendErrorResponse |
| POST L26 | `/api/data-os/signal/[workspaceId]/semantic-context/annotations` | loadSignalWorkspaceContextForSemanticContextManagement | semanticContextResponse, annotateSignalSemanticContextElementProductV2, semanticContextError |
| POST L29 | `/api/data-os/signal/[workspaceId]/semantic-context/decisions` | loadSignalWorkspaceContextForSemanticContextManagement | semanticContextResponse, bulkApproveSignalSemanticContextElementsProductV2, rejectSignalSemanticContextElementProductV2, decideSignalSemanticContextElementProductV2, semanticContextError |
| POST L9 | `/api/data-os/signal/[workspaceId]/semantic-context/elements/[elementKey]/commands` | loadSignalWorkspaceContextForSemanticContextManagement | semanticContextResponse, editSignalSemanticContextElementProductV1, semanticContextError |
| GET L17 | `/api/data-os/signal/[workspaceId]/semantic-context/elements` | loadSignalWorkspaceContextForSemanticContextManagement | loadSignalSemanticContextCreationGuidanceProductV1, semanticContextResponse, semanticContextError |
| POST L31 | `/api/data-os/signal/[workspaceId]/semantic-context/elements` | loadSignalWorkspaceContextForSemanticContextManagement | semanticContextResponse, createSignalSemanticContextElementProductV1, semanticContextError |
| POST L46 | `/api/data-os/signal/[workspaceId]/semantic-context/locale-authority` | loadSignalWorkspaceContextForSemanticContextManagement | semanticContextResponse, decideSignalSemanticContextLocaleAuthorityProductV1, semanticContextError |
| POST L22 | `/api/data-os/signal/[workspaceId]/semantic-context/merge` | loadSignalWorkspaceContextForSemanticContextManagement | semanticContextResponse, mergeSignalSemanticContextElementsProductV2, semanticContextError |
| GET L4 | `/api/data-os/signal/[workspaceId]/semantic-context/preflight` | loadSignalWorkspaceContextForSemanticContextManagement | loadSignalSemanticContextProposalPreflightProductV1, semanticContextResponse, semanticContextError |
| POST L9 | `/api/data-os/signal/[workspaceId]/semantic-context/proposals/[runKey]/retry` | loadSignalWorkspaceContextForSemanticContextManagement | semanticContextResponse, retrySignalSemanticContextProposalRunProductV1, semanticContextError |
| GET L8 | `/api/data-os/signal/[workspaceId]/semantic-context/proposals/[runKey]` | loadSignalWorkspaceContextForSemanticContextManagement | loadSignalSemanticContextProposalRunProductV1, semanticContextResponse, semanticContextError |
| POST L15 | `/api/data-os/signal/[workspaceId]/semantic-context/proposals` | loadSignalWorkspaceContextForSemanticContextManagement | semanticContextResponse, startSignalSemanticContextProposalRunProductV1, semanticContextError |
| GET L10 | `/api/data-os/signal/[workspaceId]/semantic-context/publish/preflight` | loadSignalWorkspaceContextForSemanticContextManagement | loadSignalSemanticContextPublicationPreflightProductV2, semanticContextResponse, semanticContextError |
| GET L24 | `/api/data-os/signal/[workspaceId]/semantic-context/reconcile` | loadSignalWorkspaceContextForSemanticContextManagement | loadBrandContextPreparationForWorkspaceV1, semanticContextResponse, semanticContextError |
| POST L41 | `/api/data-os/signal/[workspaceId]/semantic-context/reconcile` | loadSignalWorkspaceContextForTopics | semanticContextResponse, reconcileClientBrandContextForWorkspaceV1, refreshAutomaticBrandContextKnowledgeV1, reconcileSignalBrandOsForBrandMutationV1, ensureBrandContextPreparationForWorkspaceV1 |
| GET L12 | `/api/data-os/signal/[workspaceId]/semantic-context/review/[elementKey]` | loadSignalWorkspaceContextForSemanticContextManagement | loadSignalSemanticContextReviewDetailProductV1, semanticContextResponse, semanticContextError |
| GET L15 | `/api/data-os/signal/[workspaceId]/semantic-context/review` | loadSignalWorkspaceContextForSemanticContextManagement | loadSignalSemanticContextReviewPageProductV1, semanticContextResponse, semanticContextError |
| GET L12 | `/api/data-os/signal/[workspaceId]/semantic-context/review/summary` | loadSignalWorkspaceContextForSemanticContextManagement | loadSignalSemanticContextReviewSummaryProductV1, semanticContextResponse, semanticContextError |
| GET L8 | `/api/data-os/signal/[workspaceId]/semantic-context` | loadSignalWorkspaceContextForSemanticContextManagement | loadSignalSemanticContextGenerationProductV1, semanticContextResponse, semanticContextError |
| POST L17 | `/api/data-os/signal/[workspaceId]/semantic-context` | loadSignalWorkspaceContextForSemanticContextManagement | semanticContextResponse, createSignalSemanticContextDraftProductV1, semanticContextError |
| GET L15 | `/api/data-os/signal/[workspaceId]/series` | loadSignalWorkspaceModuleContext | loadSignalSeriesV1, signalMaterializationResultResponse, signalBackendErrorResponse |
| GET L17 | `/api/data-os/signal/[workspaceId]/sources` | loadSignalWorkspaceContextForSourceRead | listWorkspaceDataSources |
| POST L50 | `/api/data-os/signal/[workspaceId]/sources` | loadSignalWorkspaceContextForManagement | createWorkspaceConnectorSourceProductInTransactionV1, createWorkspaceDataSourceProductInTransactionV1 |
| POST L11 | `/api/data-os/signal/[workspaceId]/studies/[studyId]/promotions` | loadSignalWorkspaceContextForTopics | promoteSignalStudyMotivesV1 |
| GET L11 | `/api/data-os/signal/[workspaceId]/studies/[studyId]` | loadSignalWorkspaceContextForTopics | readSignalStudiesV1 |
| POST L24 | `/api/data-os/signal/[workspaceId]/studies/[studyId]` | loadSignalWorkspaceContextForTopics | cancelSignalStudyV1, discardSignalStudyV1, continueSignalStudyV1 |
| GET L23 | `/api/data-os/signal/[workspaceId]/studies` | access | readSignalStudiesV1 |
| POST L35 | `/api/data-os/signal/[workspaceId]/studies` | access | briefOfStudy, requestSignalStudyV1, linkStudyToBrandEngagementV1, loadBrandEngagementV1 |
| GET L15 | `/api/data-os/signal/[workspaceId]/study-stance` | loadSignalWorkspaceContextForTopics | readsWholeListeningSetup, getSignalStudyStanceV1 |
| PUT L28 | `/api/data-os/signal/[workspaceId]/study-stance` | loadSignalWorkspaceContextForTopics | readsWholeListeningSetup, setSignalStudyStanceV1 |
| GET L8 | `/api/data-os/signal/[workspaceId]/topic-evaluation/full-evidence/candidates` | loadSignalWorkspaceContextForSemanticContextManagement | semanticContextResponse, loadSignalTopicEvaluationV2CandidatesProduct, semanticContextError |
| GET L21 | `/api/data-os/signal/[workspaceId]/topics-narratives/[kind]/[termKey]/evidence` | loadSignalWorkspaceContextForTopics | loadSignalWorkspaceModuleContext, loadNativeSignalTopicEvidenceV1, resolveSignalClientEvidenceServingScopeV1, loadSignalTaxonomyEvidenceV1, signalBackendErrorResponse |
| GET L8 | `/api/data-os/signal/[workspaceId]/topics-narratives/[kind]/[termKey]/inspection` | loadSignalWorkspaceContextForTopics | readsConsumerSignalV1, loadNativeSignalTopicReadBundleV1 |
| GET L17 | `/api/data-os/signal/[workspaceId]/topics-narratives/[kind]/[termKey]/lineage` | loadSignalWorkspaceModuleContext | loadSignalTaxonomyLineageV1, signalBackendErrorResponse |
| GET L19 | `/api/data-os/signal/[workspaceId]/topics-narratives/[kind]/[termKey]` | loadSignalWorkspaceContextForTopics | loadSignalWorkspaceModuleContext, loadNativeSignalTopicDetailV1, loadSignalTaxonomyTermDetailV1, signalBackendErrorResponse |
| GET L10 | `/api/data-os/signal/[workspaceId]/topics-narratives/consumers/evidence` | loadSignalWorkspaceContextForTopics | readsConsumerSignalV1, loadMassLabelingConsumerEvidenceV1 |
| GET L40 | `/api/data-os/signal/[workspaceId]/topics-narratives/insights` | loadSignalWorkspaceModuleContext | loadSignalTaxonomyInsightsV1, signalJsonResponse, signalBackendErrorResponse |
| POST L93 | `/api/data-os/signal/[workspaceId]/topics-narratives/insights` | loadSignalWorkspaceContextForManagement | resolveSignalOperationalReadScopeV1, prepareSignalTaxonomyInsightPacketV1, loadSignalTaxonomyInsightsV1, enqueueSignalTaxonomyInsights |
| GET L9 | `/api/data-os/signal/[workspaceId]/topics-narratives/monitoring` | loadSignalWorkspaceContextForTopics | readsConsumerSignalV1, loadNativeSignalTopicsPageV1 |
| GET L7 | `/api/data-os/signal/[workspaceId]/topics-narratives/page` | loadSignalWorkspaceContextForTopics | readsConsumerSignalV1, loadNativeSignalTopicsPageV1 |
| GET L25 | `/api/data-os/signal/[workspaceId]/topics-narratives` | loadSignalWorkspaceContextForTopics | readsConsumerSignalV1, loadSignalWorkspaceModuleContext, loadNativeSignalTopicsV1, loadSignalTopicsNarrativesOverviewV1, scheduleSignalTopicsNarrativesShadowV1 |
| GET L17 | `/api/data-os/signal/[workspaceId]/topics/[termKey]/commands` | loadSignalWorkspaceContextForTopics | loadNativeTopicSelectionV1 |
| POST L27 | `/api/data-os/signal/[workspaceId]/topics/[termKey]/commands` | loadSignalWorkspaceContextForTopics | selectNativeTopicSignalV1, loadSignalTopicsManagementProductV1, setSignalTopicLifecycleProductV1, startSignalTopicCatalogExecutionProductV1 |
| GET L13 | `/api/data-os/signal/[workspaceId]/topics/[termKey]/decision` | loadSignalWorkspaceContextForTopics | Respuesta del handler |
| POST L24 | `/api/data-os/signal/[workspaceId]/topics/[termKey]/decision` | loadSignalWorkspaceContextForTopics | Respuesta del handler |
| GET L9 | `/api/data-os/signal/[workspaceId]/topics/[termKey]/defined-interest-selection` | loadSignalWorkspaceContextForTopics | loadDefinedInterestSelectionProductV1 |
| POST L20 | `/api/data-os/signal/[workspaceId]/topics/[termKey]/defined-interest-selection` | loadSignalWorkspaceContextForTopics | mutateDefinedInterestSelectionProductV1 |
| POST L8 | `/api/data-os/signal/[workspaceId]/topics/[termKey]` | loadSignalWorkspaceContextForTopics | updateSignalTopicProductV1 |
| GET L5 | `/api/data-os/signal/[workspaceId]/topics/analysis/incremental-quote` | loadSignalWorkspaceContextForTopics | quoteWorkspaceIncrementalEditorialForActorV1 |
| GET L7 | `/api/data-os/signal/[workspaceId]/topics/analysis` | loadSignalWorkspaceContextForTopics | loadWorkspaceAnalysisForActorV1 |
| POST L20 | `/api/data-os/signal/[workspaceId]/topics/analysis` | loadSignalWorkspaceContextForTopics | requestWorkspaceAnalysisForActorV1 |
| GET L11 | `/api/data-os/signal/[workspaceId]/topics/computation` | loadSignalWorkspaceContextForTopics | loadWorkspaceTopicComputationResultsForActorV1, loadWorkspaceTopicComputationForActorV1 |
| POST L30 | `/api/data-os/signal/[workspaceId]/topics/computation` | loadSignalWorkspaceContextForTopics | requestWorkspaceTopicComputationForActorV1 |
| GET L6 | `/api/data-os/signal/[workspaceId]/topics/consolidation/activation` | loadSignalWorkspaceContextForTopics | loadWorkspaceTopicConsolidationActivationV1 |
| POST L12 | `/api/data-os/signal/[workspaceId]/topics/consolidation/activation` | loadSignalWorkspaceContextForTopics | prepareWorkspaceTopicConsolidationActivationV1, mutateWorkspaceTopicConsolidationActivationV1 |
| GET L7 | `/api/data-os/signal/[workspaceId]/topics/consolidation/census` | loadSignalWorkspaceContextForTopics | loadWorkspaceTopicAtomicCensusPageV1 |
| POST L10 | `/api/data-os/signal/[workspaceId]/topics/consolidation/edition` | loadSignalWorkspaceContextForTopics | editSignalTopicConsolidationConceptV1 |
| GET L9 | `/api/data-os/signal/[workspaceId]/topics/consolidation/editorial/outcomes/legacy` | loadSignalWorkspaceContextForTopics | loadWorkspaceTopicLegacyEditorialOutcomesPageV1 |
| GET L11 | `/api/data-os/signal/[workspaceId]/topics/consolidation/editorial/outcomes` | loadSignalWorkspaceContextForTopics | withTimings, loadWorkspaceTopicEditorialOutcomesPageV2 |
| GET L9 | `/api/data-os/signal/[workspaceId]/topics/consolidation/editorial/renewal` | loadSignalWorkspaceContextForTopics | quoteSignalTopicEditorialRenewalV1 |
| POST L23 | `/api/data-os/signal/[workspaceId]/topics/consolidation/editorial/renewal` | loadSignalWorkspaceContextForTopics | renewSignalTopicEditorialExecutionV1 |
| GET L11 | `/api/data-os/signal/[workspaceId]/topics/consolidation/editorial` | loadSignalWorkspaceContextForTopics | loadWorkspaceTopicEditorialBatchStatusV2ForActor, loadWorkspaceTopicEditorialForActorV1, canSupersedeFailedLegacyEditorialWithBatchV2ForActor, loadSignalTopicEditorialStartV2, quoteWorkspaceTopicEditorialBatchV2ForActor |
| POST L50 | `/api/data-os/signal/[workspaceId]/topics/consolidation/editorial` | loadSignalWorkspaceContextForTopics | authorizeWorkspaceTopicEditorialBatchV2ForActor, loadSignalTopicEditorialStartV2, enqueueSignalTopicEditorialStartV2, completeWorkspaceTopicEditorialBatchV2ForActor, retryWorkspaceTopicEditorialPreparationV2ForActor |
| GET L7 | `/api/data-os/signal/[workspaceId]/topics/consolidation/members` | loadSignalWorkspaceContextForTopics | loadWorkspaceTopicAtomicGroupMembersV1 |
| GET L8 | `/api/data-os/signal/[workspaceId]/topics/consolidation` | loadSignalWorkspaceContextForTopics | loadWorkspaceTopicConsolidationForActorV1 |
| POST L20 | `/api/data-os/signal/[workspaceId]/topics/consolidation` | loadSignalWorkspaceContextForTopics | requestWorkspaceTopicConsolidationForActorV1 |
| POST L8 | `/api/data-os/signal/[workspaceId]/topics/executions/[executionId]/results/[rootId]` | loadSignalWorkspaceContextForTopics | correctSignalTopicMembershipProductV1 |
| GET L8 | `/api/data-os/signal/[workspaceId]/topics/executions/[executionId]/results` | loadSignalWorkspaceContextForTopics | loadSignalTopicExecutionResultsProductV1 |
| GET L6 | `/api/data-os/signal/[workspaceId]/topics/incremental-candidates` | loadSignalWorkspaceContextForTopics | signalWorkspaceFeatureEnabledV1, loadSignalIncrementalDiscoveryCandidatesV1 |
| GET L16 | `/api/data-os/signal/[workspaceId]/topics` | loadSignalWorkspaceContextForTopics | loadSignalTopicsManagementProductV1 |
| POST L29 | `/api/data-os/signal/[workspaceId]/topics` | loadSignalWorkspaceContextForTopics | createSignalTopicProductV1, adoptSignalTopicProductV1 |
| GET L15 | `/api/data-os/signal/[workspaceId]/triggers-barriers/findings/[findingId]/evidence` | loadSignalWorkspaceContext | loadSignalTriggersBarriersCutV2, notAvailable, loadSignalTriggersBarriersFindingV2, loadSignalTriggersBarriersEvidenceV2, signalJsonResponse |
| GET L14 | `/api/data-os/signal/[workspaceId]/triggers-barriers/findings/[findingId]` | loadSignalWorkspaceContext | loadSignalTriggersBarriersCutV2, notAvailable, loadSignalTriggersBarriersFindingV2, signalJsonResponse, signalBackendErrorResponse |
| GET L13 | `/api/data-os/signal/[workspaceId]/triggers-barriers` | loadSignalWorkspaceContext | loadSignalTriggersBarriersOverviewV2, notAvailable, signalJsonResponse, signalBackendErrorResponse |
| GET L18 | `/api/health` | assertStudioUatIdentity | import |
| PATCH L11 | `/api/organizations/[id]` | getAuthenticatedAppUser | canManageTeam |
| DELETE L54 | `/api/organizations/[id]` | getAuthenticatedAppUser | canManageTeam, getOrganizationDeleteBlockers |
| POST L9 | `/api/organizations` | getAuthenticatedAppUser | canCreateBrandOrTheme |
| GET L6 | `/api/public/openapi.yaml` | readFile | Respuesta del handler |
| GET L5 | `/api/public/v1/reports/[outputId]/[[...path]]` | handlePublicV1ReportGET | Respuesta del handler |
| GET L5 | `/api/public/v1/reports` | handlePublicV1ReportsGET | Respuesta del handler |
| GET L5 | `/api/public/v2/reports/[outputId]/[[...path]]` | handlePublicV2ReportGET | Respuesta del handler |
| GET L5 | `/api/public/v2/reports` | handlePublicV2ReportsGET | Respuesta del handler |
| DELETE L10 | `/api/team/invitations/[id]` | getAuthenticatedAppUser | canManageTeam |
| GET L17 | `/api/team/invitations` | getAuthenticatedAppUser | canManageTeam, listPendingInvitations |
| POST L25 | `/api/team/invitations` | getAuthenticatedAppUser | canManageTeam, sendEmail |
| PATCH L12 | `/api/team/users/[id]` | getAuthenticatedAppUser | canManageTeam, isInternalRole |
| GET L9 | `/auth/continue/complete` | getAuthenticatedAppUser | canonicalAppUrl, noStoreRedirect |
| GET L14 | `/auth/continue` | getAuthenticatedAppUser | canonicalAppUrl, noStoreRedirect |
| GET L14 | `/auth/session/refresh` | import | deriveSessionRefreshBarrierKey, getRedisSessionRefreshBarrier |
| GET L17 | `/go/brand/[id]/[[...rest]]` | requireTeamUser | loadAppBrandSlugById |

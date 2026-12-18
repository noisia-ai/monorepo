# Mapa del código vivo · 18 de diciembre de 2026

Corte medido en `7fc2ad210`. La segunda fila proyecta las cuatro limpiezas independientes, sin contar dos veces sus archivos comunes. Las filas de retiro siguen presentes hasta que el auditor integre cada PR. El [anexo del 12 de diciembre](78_ROUTE_DECISIONS_2026-12.md) conserva las decisiones anteriores.

| Corte | Manejadores HTTP | Páginas | Archivos | Líneas físicas |
|---|---:|---:|---:|---:|
| develop | 260 | 44 | 1618 | 380071 |
| Tras #673 a #676 | 229 | 44 | 1559 | 368485 |

El recuento incluye TS, TSX, JS y MJS de Studio (src y scripts), workers (src y scripts), db, motor, tipos, UI, bloques, humanizer y metodologías. Excluye declaraciones, tests y fixtures en directorios propios. Las rutas incluyen auth, go y el render de la galería. El sitio público está fuera. Las líneas son físicas, sin ponderar. Los 144 manejadores vivos y los 122 dudosos del 12-dic sumaban 266. Las diez piezas muertas de ese corte eran archivos, no diez rutas adicionales.

## Qué cambió

| Área | Evidencia y decisión |
|---|---|
| Marca · #673 | BrandOverview y BrandProgress ya llevan al siguiente paso. Se retiran el resumen sin lector, los atajos repetidos y los textos de la guía anterior. Se conserva el progreso por etapa. |
| Corpus · #674 | Los asistentes de estudios, limpieza y temas que construían 29 direcciones ya no están montados. ApproveAnalysisButton, SignalComposer y SignalMonthlyDataPanel aún enlazan al análisis y sus resultados. Se mantienen sus rutas. |
| Tópicos · #675 | Nueve paneles sin montaje y dos rutas de preparación sin consumidores. El contrato público todavía anuncia la evaluación de tópicos. Se conserva. |
| Fuentes · #676 | La pantalla actual usa el plan de adquisición. Se retiran el importador sin montar y el separador de consultas anterior. La apertura directa de una mención ya viaja en la lectura de lista. Se preservan las importaciones y su URL de seguimiento. |

## Alcance de la comprobación

Desde páginas, layouts, rutas, entrada de workers y scripts se siguieron imports relativos, alias, reexportaciones y carga dinámica literal. Se cruzaron plantillas de URL, segmentos concatenados, enlaces, redirecciones, scripts y OpenAPI. Una referencia puede ser un contrato, un recorrido de CI o una entrada externa. Este método no mide tráfico. Los nombres de archivo y línea remiten al corte inicial. Un método puede compartir la ruta con otro consumidor.

Las entradas de consola se conservan cuando tienen invocación independiente. En `scripts/`, dev-corpus prepara datos aislados, journey y studio prueban recorridos, eval compara agentes y motores, providers y signal-operator validan integraciones, production y release asisten al auditor. Los scripts del worker y del motor incluyen operaciones manuales de clasificación y recuperación. Un script ejecutable sin imports entrantes no basta para inferir abandono. Los archivos de soporte de pruebas incluyen evaluation, skill-memory, las políticas HTTP y los fixtures de Signal. El lector de XLSX corre en un hilo aislado. next-intl carga i18n/request por configuración.

### Entradas de consola y comprobación

| Árbol en el corte | Referencia o uso que lo mantiene |
|---|---|
| `apps/studio/scripts` · 33 entradas | El manifiesto de Studio declara las tareas de publicación, relleno y revisión. Las restantes incluyen importación manual, muestras de evaluación, ensayo de identidad y pruebas de aislamiento de vistas. |
| `services/workers/scripts` · 18 entradas | Las pasadas de escucha y muestras ciegas son del motor. Los supervisores comprueban importación y procesamiento. Los tres archivos MTS de recuperación se ejecutan por consola. |
| `scripts/data-os-*.sh` · 5 entradas | El manifiesto raíz y `verify-data-os-readiness.ts` comprueban estos comandos y el ejemplo operativo. No forman parte del procedimiento de promoción. |
| `scripts/studio-*` y `scripts/study-preview-browser.mjs` · 13 entradas | Los recorridos de galería y navegación usan estos archivos, incluidas las plantillas sintéticas. |
| `scripts/production` y `scripts/release` · 10 entradas | Consultas e inventario históricos del documento 80 y operaciones del auditor. Las instrucciones actuales son las de Promover UAT. |

Los cuatro scripts MTS anteriores se revisan como entradas manuales y quedan fuera del total de líneas de TS, TSX, JS y MJS. Las tareas de consola no se ejecutaron contra servicios para clasificarlas.

## Páginas

Cada ruta de página es una entrada del router. Los enlaces antiguos se resuelven desde next.config.mjs y go/brand. La raíz, el portal y la sesión reciben entradas externas.

| Archivo bajo apps/studio/src/app | Función |
|---|---|
| `(app)/brands/page.tsx` | Acceso y redirección |
| `(app)/brief-review/[engagementId]/page.tsx` | Navegación y acceso directo |
| `(app)/clients/[org]/page.tsx` | Navegación y acceso directo |
| `(app)/clients/page.tsx` | Navegación y acceso directo |
| `(app)/new/brand/page.tsx` | Navegación y acceso directo |
| `(app)/settings/noisia/page.tsx` | Navegación y acceso directo |
| `(app)/settings/noisia/usage/page.tsx` | Navegación y acceso directo |
| `(app)/settings/page.tsx` | Navegación y acceso directo |
| `(app)/team/page.tsx` | Navegación y acceso directo |
| `(app)/ui/page.tsx` | Galería del sistema |
| `(app)/ui/study/page.tsx` | Galería del sistema |
| `(app-brand)/brands/[slug]/briefs/[engagementId]/page.tsx` | Espacio de marca |
| `(app-brand)/brands/[slug]/briefs/page.tsx` | Espacio de marca |
| `(app-brand)/brands/[slug]/page.tsx` | Acceso y redirección |
| `(app-brand)/brands/[slug]/settings/operations/page.tsx` | Espacio de marca |
| `(app-brand)/brands/[slug]/settings/people/page.tsx` | Espacio de marca |
| `(app-brand)/brands/[slug]/settings/profile/page.tsx` | Espacio de marca |
| `(app-brand)/brands/[slug]/settings/topics/page.tsx` | Espacio de marca |
| `(app-brand)/brands/[slug]/sources/imports/page.tsx` | Espacio de marca |
| `(app-brand)/brands/[slug]/sources/processing/page.tsx` | Espacio de marca |
| `(app-brand)/brands/[slug]/sources/searches/page.tsx` | Espacio de marca |
| `(app-brand)/brands/[slug]/studies/[id]/page.tsx` | Espacio de marca |
| `(app-brand)/brands/[slug]/studies/manage/page.tsx` | Espacio de marca |
| `(app-brand)/brands/[slug]/studies/manage/review/[analysisId]/page.tsx` | Espacio de marca |
| `(app-brand)/brands/[slug]/studies/online/page.tsx` | Espacio de marca |
| `(app-brand)/brands/[slug]/studies/runs/page.tsx` | Espacio de marca |
| `(app-workspace)/brands/[slug]/listening/mentions/page.tsx` | Espacio de marca |
| `(app-workspace)/brands/[slug]/listening/page.tsx` | Espacio de marca |
| `(app-workspace)/brands/[slug]/listening/topics/page.tsx` | Espacio de marca |
| `(app-workspace)/brands/[slug]/studies/page.tsx` | Espacio de marca |
| `login/page.tsx` | Acceso y redirección |
| `page.tsx` | Acceso y redirección |
| `portal/page.tsx` | Acceso y redirección |
| `signal/[outputId]/manage/brand-os/page.tsx` | Navegación y acceso directo |
| `signal/[outputId]/manage/data/page.tsx` | Navegación y acceso directo |
| `signal/[outputId]/manage/topics/page.tsx` | Navegación y acceso directo |
| `signal/[outputId]/mentions/page.tsx` | Navegación y acceso directo |
| `signal/[outputId]/page.tsx` | Acceso y redirección |
| `signal/[outputId]/reports/triggers-barriers/page.tsx` | Navegación y acceso directo |
| `signal/[outputId]/settings/page.tsx` | Navegación y acceso directo |
| `signal/[outputId]/topics-narratives/page.tsx` | Navegación y acceso directo |
| `signal/brands/new/page.tsx` | Acceso y redirección |
| `signal/page.tsx` | Navegación y acceso directo |
| `unauthorized/page.tsx` | Navegación y acceso directo |

## Inventario HTTP

| Ruta de archivo sin route.ts | Métodos | Estado | Evidencia |
|---|---|---|---|
| `/(app)/ui/study/render` | GET | Conservar | StudyExample.tsx:26 |
| `/api/agents/webhook` | POST | Conservar | Entrega entrante de eventos firmados |
| `/api/auth/[kindeAuth]` | GET | Conservar | brand-entry.ts:10 |
| `/api/auth/kinde_callback` | GET | Conservar | Retorno externo de Kinde |
| `/api/auth/me` | GET | Conservar | Contrato 08 · GET /api/auth/me |
| `/api/auth/setup` | GET | Conservar | Cierre explícito del SDK, 404 para no exponer tokens |
| `/api/brand-context/preparation-quote` | GET | Conservar | BrandContextPreparationNotice.tsx:52 |
| `/api/brands/[id]/access/invitations/[invitationId]` | DELETE | Conservar | BrandAccessManager.tsx · URL compuesta |
| `/api/brands/[id]/access/members/[userId]` | DELETE | Conservar | BrandAccessManager.tsx · URL compuesta |
| `/api/brands/[id]/access` | POST | Conservar | BrandAccessManager.tsx:61 |
| `/api/brands/[id]/competitors/[competitorId]` | DELETE | Conservar | CompetitorManager.tsx:106 |
| `/api/brands/[id]/competitors` | DELETE, POST | Conservar | CompetitorManager.tsx:77 |
| `/api/brands/[id]/engagements/[engagementId]/approve` | POST | Conservar | BriefEditor.tsx · URL compuesta |
| `/api/brands/[id]/engagements/[engagementId]/archive` | POST | Conservar | BriefEditor.tsx · URL compuesta |
| `/api/brands/[id]/engagements/[engagementId]/brand-os-proposal/apply` | POST | Conservar | BrandOsProposal.tsx · URL compuesta |
| `/api/brands/[id]/engagements/[engagementId]/brand-os-proposal/estimate` | POST | Conservar | BrandOsProposal.tsx · URL compuesta |
| `/api/brands/[id]/engagements/[engagementId]/brand-os-proposal` | POST | Conservar | BrandOsProposal.tsx:61 |
| `/api/brands/[id]/engagements/[engagementId]` | GET, PUT | Conservar | Studies.tsx:168 |
| `/api/brands/[id]/engagements` | GET, POST | Conservar | Studies.tsx:131 |
| `/api/brands/[id]/knowledge/[sourceId]` | DELETE, PATCH | Conservar | KnowledgeBaseManager.tsx:97 |
| `/api/brands/[id]/knowledge` | GET, POST | Conservar | KnowledgeBaseManager.tsx:68 |
| `/api/brands/[id]` | DELETE, PATCH | Conservar | AdminEntityActions.tsx:31 |
| `/api/brands/call-transcripts/[transcriptId]/intake/estimate` | POST | Conservar | CallIntake.tsx · URL compuesta |
| `/api/brands/call-transcripts/[transcriptId]/intake` | POST | Conservar | CallIntake.tsx · URL compuesta |
| `/api/brands/call-transcripts/[transcriptId]` | GET | Conservar | CallIntake.tsx:108 |
| `/api/brands/call-transcripts` | POST | Conservar | CallIntake.tsx · URL compuesta |
| `/api/brands/intake-suggestions` | POST | Conservar | BrandOsForm.tsx:151 |
| `/api/brands` | GET, POST | Conservar | BrandOsForm.tsx:329 |
| `/api/corpora/[id]/approve` | POST | Retirar #674 | Sólo el asistente retirado · sin llamada, enlace, tarea ni contrato vigente |
| `/api/corpora/[id]/assess` | POST | Retirar #674 | Sólo el asistente retirado · sin llamada, enlace, tarea ni contrato vigente |
| `/api/corpora/[id]/assessment-noise` | POST | Retirar #674 | Sólo el asistente retirado · sin llamada, enlace, tarea ni contrato vigente |
| `/api/corpora/[id]/cleanup-actions/[actionId]/revert` | POST | Retirar #674 | Sólo el asistente retirado · sin llamada, enlace, tarea ni contrato vigente |
| `/api/corpora/[id]/cleanup/apply` | POST | Retirar #674 | Sólo el asistente retirado · sin llamada, enlace, tarea ni contrato vigente |
| `/api/corpora/[id]/cleanup/preview` | POST | Retirar #674 | Sólo el asistente retirado · sin llamada, enlace, tarea ni contrato vigente |
| `/api/corpora/[id]/engine-analysis/[analysisId]/signal-output` | GET, POST | Retirar #674 | Sólo el asistente retirado · sin llamada, enlace, tarea ni contrato vigente |
| `/api/corpora/[id]/engine-analysis` | GET, POST | Retirar #674 | Sólo el asistente retirado · sin llamada, enlace, tarea ni contrato vigente |
| `/api/corpora/[id]/engine-analysis/selected` | GET, POST | Conservar | ApproveAnalysisButton.tsx:134 |
| `/api/corpora/[id]/entities/[entityId]` | DELETE, PATCH | Retirar #674 | Sólo el asistente retirado · sin llamada, enlace, tarea ni contrato vigente |
| `/api/corpora/[id]/entities` | GET, POST | Retirar #674 | Sólo el asistente retirado · sin llamada, enlace, tarea ni contrato vigente |
| `/api/corpora/[id]/knowledge` | GET, POST | Retirar #674 | Sólo el asistente retirado · sin llamada, enlace, tarea ni contrato vigente |
| `/api/corpora/[id]/mentions/bulk` | POST | Retirar #674 | Sólo el asistente retirado · sin llamada, enlace, tarea ni contrato vigente |
| `/api/corpora/[id]/mentions/csv-upload` | POST | Conservar | SignalMonthlyDataPanel.tsx:180 |
| `/api/corpora/[id]/query-iterations/[iterationId]/apply-adjustments` | POST | Retirar #674 | Sólo el asistente retirado · sin llamada, enlace, tarea ni contrato vigente |
| `/api/corpora/[id]/query-iterations/[iterationId]/approve` | POST | Retirar #674 | Sólo el asistente retirado · sin llamada, enlace, tarea ni contrato vigente |
| `/api/corpora/[id]/query-iterations/[iterationId]/evaluate` | POST | Retirar #674 | Sólo el asistente retirado · sin llamada, enlace, tarea ni contrato vigente |
| `/api/corpora/[id]/query-packs/materialize` | POST | Retirar #674 | Sólo el asistente retirado · sin llamada, enlace, tarea ni contrato vigente |
| `/api/corpora/[id]` | DELETE | Retirar #674 | Sólo el asistente retirado · sin llamada, enlace, tarea ni contrato vigente |
| `/api/corpora/[id]/run-engine` | POST | Retirar #674 | Sólo el asistente retirado · sin llamada, enlace, tarea ni contrato vigente |
| `/api/corpora/[id]/snapshots/[snapshotId]/restore` | POST | Retirar #674 | Sólo el asistente retirado · sin llamada, enlace, tarea ni contrato vigente |
| `/api/corpora/[id]/snapshots/compare` | POST | Retirar #674 | Sólo el asistente retirado · sin llamada, enlace, tarea ni contrato vigente |
| `/api/corpora/[id]/snapshots` | POST | Retirar #674 | Sólo el asistente retirado · sin llamada, enlace, tarea ni contrato vigente |
| `/api/corpora/[id]/sources/performance-upload` | POST | Retirar #674 | Sólo el asistente retirado · sin llamada, enlace, tarea ni contrato vigente |
| `/api/corpora/[id]/tb-analysis/[analysisId]/approve` | POST | Conservar | ApproveAnalysisButton.tsx:55 |
| `/api/corpora/[id]/tb-analysis/[analysisId]/signal-output` | GET, POST | Conservar | SignalComposer.tsx:122 |
| `/api/corpora/[id]/tb-analysis` | DELETE, GET, POST | Retirar #674 | Sólo el asistente retirado · sin llamada, enlace, tarea ni contrato vigente |
| `/api/corpora/intake-suggestions` | POST | Retirar #674 | Sólo el asistente retirado · sin llamada, enlace, tarea ni contrato vigente |
| `/api/corpora/preview/sources/performance-upload` | POST | Retirar #674 | Sólo el asistente retirado · sin llamada, enlace, tarea ni contrato vigente |
| `/api/corpora` | POST | Retirar #674 | Sólo el asistente retirado · sin llamada, enlace, tarea ni contrato vigente |
| `/api/corpora/source-preview` | POST | Retirar #674 | Sólo el asistente retirado · sin llamada, enlace, tarea ni contrato vigente |
| `/api/data-os/corpora/[id]/artifacts/[artifactId]/review` | GET, POST | Conservar | OpenAPI L654 |
| `/api/data-os/corpora/[id]/brand-os` | GET | Conservar | verify-data-os-readiness.ts · contrato verificado en CI |
| `/api/data-os/corpora/[id]/catalog` | GET | Conservar | verify-data-os-readiness.ts · contrato verificado en CI |
| `/api/data-os/corpora/[id]/knowledge` | GET | Conservar | verify-data-os-readiness.ts · contrato verificado en CI |
| `/api/data-os/corpora/[id]/lineage` | GET | Conservar | verify-data-os-readiness.ts · contrato verificado en CI |
| `/api/data-os/corpora/[id]/readiness` | GET | Conservar | output-refs.ts:331 |
| `/api/data-os/corpora/[id]/review-queue` | GET, POST | Conservar | verify-data-os-readiness.ts · contrato verificado en CI |
| `/api/data-os/corpora/[id]/source-health` | GET | Conservar | verify-data-os-readiness.ts · contrato verificado en CI |
| `/api/data-os/corpora/[id]/sources` | GET | Conservar | verify-data-os-readiness.ts · contrato verificado en CI |
| `/api/data-os/corpora/[id]/tags` | GET | Conservar | verify-data-os-readiness.ts · contrato verificado en CI |
| `/api/data-os/corpora/[id]/taxonomies` | GET | Conservar | verify-data-os-readiness.ts · contrato verificado en CI |
| `/api/data-os/pulse/[outputId]/corpus` | GET | Conservar | verify-data-os-readiness.ts · contrato verificado en CI |
| `/api/data-os/pulse/[outputId]/live` | GET | Conservar | verify-data-os-readiness.ts · contrato verificado en CI |
| `/api/data-os/pulse/[outputId]/metrics` | GET | Conservar | verify-data-os-readiness.ts · contrato verificado en CI |
| `/api/data-os/signal/[workspaceId]/acquisition-plan/brief` | GET, POST | Conservar | AcquisitionPlanManager.tsx:338 |
| `/api/data-os/signal/[workspaceId]/acquisition-plan/connectors` | GET, POST | Conservar | ConnectorStatus.tsx:26 |
| `/api/data-os/signal/[workspaceId]/acquisition-plan/imports/[importBatchId]` | GET, POST | Conservar | AcquisitionPlanManager.tsx:861 |
| `/api/data-os/signal/[workspaceId]/acquisition-plan/imports` | GET, POST | Conservar | AcquisitionPlanManager.tsx:373 |
| `/api/data-os/signal/[workspaceId]/acquisition-plan/promote` | POST | Conservar | AcquisitionPlanManager.tsx:694 |
| `/api/data-os/signal/[workspaceId]/acquisition-plan/query-generation` | GET, POST | Conservar | AcquisitionPlanManager.tsx:498 |
| `/api/data-os/signal/[workspaceId]/acquisition-plan/readiness` | GET | Conservar | OpenAPI L1446 |
| `/api/data-os/signal/[workspaceId]/acquisition-plan/reference-decisions` | POST | Conservar | AcquisitionPlanManager.tsx:712 |
| `/api/data-os/signal/[workspaceId]/acquisition-plan` | GET, POST | Conservar | AcquisitionPlanManager.tsx:321 |
| `/api/data-os/signal/[workspaceId]/acquisition-plan/slots/[slotKey]/query-versions/[queryVersion]` | GET, POST | Conservar | AcquisitionPlanManager.tsx:586 |
| `/api/data-os/signal/[workspaceId]/acquisition-plan/slots/[slotKey]/query-versions` | POST | Conservar | AcquisitionPlanManager.tsx:648 |
| `/api/data-os/signal/[workspaceId]/acquisition-plan/slots/[slotKey]/retire` | POST | Conservar | OpenAPI L1601 |
| `/api/data-os/signal/[workspaceId]/admin-mentions/[mentionId]/governance` | POST | Conservar | AdminBrandMentionsManager.tsx:540 |
| `/api/data-os/signal/[workspaceId]/admin-mentions` | GET | Conservar | AdminBrandMentionsManager.tsx:358 |
| `/api/data-os/signal/[workspaceId]/bootstrap` | GET | Conservar | OpenAPI L259 |
| `/api/data-os/signal/[workspaceId]/brand-context/processing-quote` | GET, POST | Conservar | ClientBrandContextProcessingQuote.tsx:91 |
| `/api/data-os/signal/[workspaceId]/brand-monitoring` | GET | Conservar | SignalV2BrandMonitoring.tsx:561 |
| `/api/data-os/signal/[workspaceId]/breakdowns` | GET | Conservar | OpenAPI L729 |
| `/api/data-os/signal/[workspaceId]/comparison` | GET | Conservar | OpenAPI L760 |
| `/api/data-os/signal/[workspaceId]/corpus/embeddings/quote` | GET | Conservar | WorkspaceCorpusEmbeddingsControls.tsx · URL compuesta |
| `/api/data-os/signal/[workspaceId]/corpus/embeddings` | GET, POST | Conservar | WorkspaceCorpusEmbeddingsControls.tsx:102 |
| `/api/data-os/signal/[workspaceId]/corpus/preparation` | GET, POST | Conservar | WorkspaceCorpusPreparationPanel.tsx:117 |
| `/api/data-os/signal/[workspaceId]/corpus/readiness` | GET | Conservar | WorkspaceCorpusReadinessPanel.tsx:56 |
| `/api/data-os/signal/[workspaceId]/facets` | GET, PATCH, POST | Conservar | MfpFacetWorkspace.tsx:17 |
| `/api/data-os/signal/[workspaceId]/governance` | GET, POST | Conservar | GovernancePreparationManager.tsx:84 |
| `/api/data-os/signal/[workspaceId]/governed-views/[viewKey]/promote` | POST | Conservar | GovernedViewsManager.tsx · URL compuesta |
| `/api/data-os/signal/[workspaceId]/governed-views/[viewKey]/withdraw` | POST | Conservar | GovernedViewsManager.tsx · URL compuesta |
| `/api/data-os/signal/[workspaceId]/governed-views` | GET, POST | Conservar | GovernedViewsManager.tsx:30 |
| `/api/data-os/signal/[workspaceId]/imports/setup` | GET, POST | Conservar | SelfServiceImportManager.tsx:73 |
| `/api/data-os/signal/[workspaceId]/interpretations` | GET | Conservar | OpenAPI L341 |
| `/api/data-os/signal/[workspaceId]/labeling` | GET, POST | Conservar | StudyLabelingControls.tsx:65 |
| `/api/data-os/signal/[workspaceId]/labeling/settings` | GET, PUT | Conservar | LabelingStudySettings.tsx:29 |
| `/api/data-os/signal/[workspaceId]/labeling/settings/suggestions` | GET, POST | Conservar | LabelingLexiconSuggestions.tsx:57 |
| `/api/data-os/signal/[workspaceId]/lineage` | GET | Conservar | OpenAPI L833 |
| `/api/data-os/signal/[workspaceId]/listening/cycle` | GET, POST | Conservar | ListeningCycle.tsx:37 |
| `/api/data-os/signal/[workspaceId]/listening/map/edits` | POST | Conservar | SignalListeningMap.tsx · URL compuesta |
| `/api/data-os/signal/[workspaceId]/listening/map/mentions` | GET | Conservar | SignalListeningMap.tsx · URL compuesta |
| `/api/data-os/signal/[workspaceId]/listening/map` | GET | Conservar | SignalListeningMap.tsx:94 |
| `/api/data-os/signal/[workspaceId]/listening/metrics` | GET | Conservar | SignalListeningMetrics.tsx · URL compuesta |
| `/api/data-os/signal/[workspaceId]/listening` | GET, POST, PUT | Conservar | ListeningQuestions.tsx:76 |
| `/api/data-os/signal/[workspaceId]/memberships/configuration` | GET, PATCH | Conservar | MfpMembershipConfiguration.tsx:95 |
| `/api/data-os/signal/[workspaceId]/memberships/preview` | GET, POST | Conservar | MfpMembershipControls.tsx · URL compuesta |
| `/api/data-os/signal/[workspaceId]/memberships` | GET, PATCH, POST | Conservar | MfpMembershipControls.tsx:12 |
| `/api/data-os/signal/[workspaceId]/mentions/attributes` | GET | Conservar | SignalMentionAttributeFilters.tsx:26 |
| `/api/data-os/signal/[workspaceId]/mentions` | GET | Conservar | ListeningMentionBar.tsx:43 |
| `/api/data-os/signal/[workspaceId]/metric-groups` | GET | Conservar | OpenAPI L320 |
| `/api/data-os/signal/[workspaceId]/monitoring/monthly-insights/quote` | GET | Conservar | useNativeMonitoringInsights.ts · URL compuesta |
| `/api/data-os/signal/[workspaceId]/monitoring/monthly-insights` | GET, POST | Conservar | useNativeMonitoringInsights.ts:23 |
| `/api/data-os/signal/[workspaceId]/populations/operational/shadow` | GET | Conservar | OpenAPI L1056 |
| `/api/data-os/signal/[workspaceId]/processing-policy/completion` | POST | Conservar | ClassicProcessingPolicyCompletion.tsx:18 |
| `/api/data-os/signal/[workspaceId]/processing-policy` | GET | Conservar | ClientProcessingJourney.tsx:34 |
| `/api/data-os/signal/[workspaceId]/releases` | GET, POST | Conservar | StrategicReleaseManager.tsx:36 |
| `/api/data-os/signal/[workspaceId]/reports/triggers-barriers/authority` | GET, POST | Conservar | StrategicAuthorityManager.tsx:30 |
| `/api/data-os/signal/[workspaceId]/reports/triggers-barriers/runs/[analysisId]/review` | POST | Conservar | ApproveAnalysisButton.tsx:54 |
| `/api/data-os/signal/[workspaceId]/reports/triggers-barriers/runs/[analysisId]` | DELETE, GET | Conservar | StrategicReportLauncher.tsx:47 |
| `/api/data-os/signal/[workspaceId]/reports/triggers-barriers/runs` | GET, POST | Conservar | StrategicReportLauncher.tsx:93 |
| `/api/data-os/signal/[workspaceId]` | GET | Conservar | signal-strategic-consumption.ts:1132 |
| `/api/data-os/signal/[workspaceId]/semantic-context/annotations` | POST | Conservar | OpenAPI L2987 |
| `/api/data-os/signal/[workspaceId]/semantic-context/corrections` | POST | Conservar | OpenAPI L2898 |
| `/api/data-os/signal/[workspaceId]/semantic-context/decisions` | POST | Conservar | OpenAPI L2802 |
| `/api/data-os/signal/[workspaceId]/semantic-context/diff` | GET | Conservar | OpenAPI L2014 |
| `/api/data-os/signal/[workspaceId]/semantic-context/elements/[elementKey]/commands` | POST | Conservar | OpenAPI L2962 |
| `/api/data-os/signal/[workspaceId]/semantic-context/elements` | GET, POST | Conservar | OpenAPI L2920 |
| `/api/data-os/signal/[workspaceId]/semantic-context/locale-authority` | POST | Conservar | OpenAPI L2821 |
| `/api/data-os/signal/[workspaceId]/semantic-context/merge` | POST | Conservar | OpenAPI L2876 |
| `/api/data-os/signal/[workspaceId]/semantic-context/preflight` | GET | Conservar | OpenAPI L2025 |
| `/api/data-os/signal/[workspaceId]/semantic-context/proposals/[runKey]/retry` | POST | Conservar | OpenAPI L2747 |
| `/api/data-os/signal/[workspaceId]/semantic-context/proposals/[runKey]/revalidate` | POST | Conservar | OpenAPI L2774 |
| `/api/data-os/signal/[workspaceId]/semantic-context/proposals/[runKey]` | GET | Conservar | OpenAPI L2728 |
| `/api/data-os/signal/[workspaceId]/semantic-context/proposals` | POST | Conservar | OpenAPI L2038 |
| `/api/data-os/signal/[workspaceId]/semantic-context/publish/preflight` | GET | Conservar | OpenAPI L2840 |
| `/api/data-os/signal/[workspaceId]/semantic-context/publish` | POST | Conservar | OpenAPI L2857 |
| `/api/data-os/signal/[workspaceId]/semantic-context/readiness` | GET | Conservar | OpenAPI L1907 |
| `/api/data-os/signal/[workspaceId]/semantic-context/reconcile` | GET, POST | Conservar | ClientBrandContextProcessingQuote.tsx:92 |
| `/api/data-os/signal/[workspaceId]/semantic-context/review/[elementKey]` | GET | Conservar | OpenAPI L1965 |
| `/api/data-os/signal/[workspaceId]/semantic-context/review` | GET | Conservar | OpenAPI L1920 |
| `/api/data-os/signal/[workspaceId]/semantic-context/review/summary` | GET | Conservar | OpenAPI L1949 |
| `/api/data-os/signal/[workspaceId]/semantic-context` | GET, POST | Conservar | SemanticContextPackManager.tsx:205 |
| `/api/data-os/signal/[workspaceId]/semantic-review/assertions/[assertionId]/history` | GET | Conservar | OpenAPI L1354 |
| `/api/data-os/signal/[workspaceId]/semantic-review/assertions/[assertionId]/review` | POST | Conservar | OpenAPI L1306 |
| `/api/data-os/signal/[workspaceId]/semantic-review/assertions/[assertionId]/supersede` | POST | Conservar | OpenAPI L1333 |
| `/api/data-os/signal/[workspaceId]/semantic-review/assertions` | POST | Conservar | OpenAPI L1286 |
| `/api/data-os/signal/[workspaceId]/semantic-review/candidates` | POST | Conservar | OpenAPI L1262 |
| `/api/data-os/signal/[workspaceId]/semantic-review/resolve/preflight` | GET | Conservar | OpenAPI L1161 |
| `/api/data-os/signal/[workspaceId]/semantic-review/resolve/resume` | POST | Conservar | OpenAPI L1180 |
| `/api/data-os/signal/[workspaceId]/semantic-review/resolve` | DELETE, GET, POST | Conservar | OpenAPI L1098 |
| `/api/data-os/signal/[workspaceId]/semantic-review` | GET | Conservar | OpenAPI L1069 |
| `/api/data-os/signal/[workspaceId]/series` | GET | Conservar | OpenAPI L702 |
| `/api/data-os/signal/[workspaceId]/sources/[sourceId]/imports/[importBatchId]` | GET, POST | Conservar | Enlace de seguimiento emitido por POST imports |
| `/api/data-os/signal/[workspaceId]/sources/[sourceId]/imports` | GET, POST | Conservar | OpenAPI L1013 |
| `/api/data-os/signal/[workspaceId]/sources` | GET, POST | Conservar | AcquisitionPlanManager.tsx:324 |
| `/api/data-os/signal/[workspaceId]/studies/[studyId]/promotions` | POST | Conservar | Studies.tsx · URL compuesta |
| `/api/data-os/signal/[workspaceId]/studies/[studyId]` | GET, POST | Conservar | Studies.tsx · URL compuesta |
| `/api/data-os/signal/[workspaceId]/studies` | GET, POST | Conservar | Studies.tsx:109 |
| `/api/data-os/signal/[workspaceId]/study-stance` | GET, PUT | Conservar | StudyStance.tsx:24 |
| `/api/data-os/signal/[workspaceId]/topic-discovery-review/draft` | POST | Conservar | OpenAPI L1761 |
| `/api/data-os/signal/[workspaceId]/topic-discovery-review/exports/[kind]` | GET | Conservar | OpenAPI L1826 |
| `/api/data-os/signal/[workspaceId]/topic-discovery-review/finalize` | POST | Conservar | OpenAPI L1809 |
| `/api/data-os/signal/[workspaceId]/topic-discovery-review/history` | GET | Conservar | OpenAPI L1838 |
| `/api/data-os/signal/[workspaceId]/topic-discovery-review/outliers` | GET, POST | Conservar | OpenAPI L1781 |
| `/api/data-os/signal/[workspaceId]/topic-discovery-review/proposals/[proposalKey]` | GET | Conservar | OpenAPI L1747 |
| `/api/data-os/signal/[workspaceId]/topic-discovery-review/proposals` | GET | Conservar | OpenAPI L1726 |
| `/api/data-os/signal/[workspaceId]/topic-discovery-review` | GET | Conservar | OpenAPI L1714 |
| `/api/data-os/signal/[workspaceId]/topic-discovery-review/supersede` | POST | Conservar | OpenAPI L1847 |
| `/api/data-os/signal/[workspaceId]/topic-evaluation/candidates/[candidateKey]/commands` | POST | Conservar | OpenAPI L2704 |
| `/api/data-os/signal/[workspaceId]/topic-evaluation/full-evidence/candidates/[candidateKey]/commands` | POST | Conservar | OpenAPI L2658 |
| `/api/data-os/signal/[workspaceId]/topic-evaluation/full-evidence/candidates/[candidateKey]/evidence` | GET | Conservar | OpenAPI L2184 |
| `/api/data-os/signal/[workspaceId]/topic-evaluation/full-evidence/candidates/[candidateKey]` | GET | Conservar | OpenAPI L2165 |
| `/api/data-os/signal/[workspaceId]/topic-evaluation/full-evidence/candidates/[candidateKey]/rule-draft` | GET, POST | Conservar | OpenAPI L2307 |
| `/api/data-os/signal/[workspaceId]/topic-evaluation/full-evidence/candidates/[candidateKey]/rule-draft/trial` | POST | Conservar | OpenAPI L2397 |
| `/api/data-os/signal/[workspaceId]/topic-evaluation/full-evidence/candidates/[candidateKey]/rule-suggestions/[receiptId]/draft` | POST | Conservar | OpenAPI L2274 |
| `/api/data-os/signal/[workspaceId]/topic-evaluation/full-evidence/candidates/[candidateKey]/rule-suggestions/execution` | GET, POST | Conservar | OpenAPI L2208 |
| `/api/data-os/signal/[workspaceId]/topic-evaluation/full-evidence/candidates/[candidateKey]/rule-suggestions` | GET | Conservar | OpenAPI L2247 |
| `/api/data-os/signal/[workspaceId]/topic-evaluation/full-evidence/candidates` | GET | Conservar | TopicsManager.tsx:578 |
| `/api/data-os/signal/[workspaceId]/topic-evaluation/full-evidence/cohorts/[runKey]` | GET, POST | Conservar | OpenAPI L2445 |
| `/api/data-os/signal/[workspaceId]/topic-evaluation/full-evidence/cohorts/[runKey]/trial` | POST | Conservar | OpenAPI L2589 |
| `/api/data-os/signal/[workspaceId]/topic-evaluation/full-evidence/evidence` | POST | Conservar | OpenAPI L2121 |
| `/api/data-os/signal/[workspaceId]/topic-evaluation/full-evidence` | GET, POST | Conservar | OpenAPI L2096 |
| `/api/data-os/signal/[workspaceId]/topic-evaluation` | GET, POST | Conservar | OpenAPI L2060 |
| `/api/data-os/signal/[workspaceId]/topic-evaluation/successor` | POST | Conservar | OpenAPI L2684 |
| `/api/data-os/signal/[workspaceId]/topics-narratives/[kind]/[termKey]/evidence` | GET | Conservar | SignalV2TopicsNarratives.tsx:499 |
| `/api/data-os/signal/[workspaceId]/topics-narratives/[kind]/[termKey]/inspection` | GET | Conservar | SignalV2WorkspaceTopics.tsx · URL compuesta |
| `/api/data-os/signal/[workspaceId]/topics-narratives/[kind]/[termKey]/lineage` | GET | Conservar | OpenAPI L951 |
| `/api/data-os/signal/[workspaceId]/topics-narratives/[kind]/[termKey]` | GET | Conservar | SignalV2TopicsNarratives.tsx:298 |
| `/api/data-os/signal/[workspaceId]/topics-narratives/consumers/evidence` | GET | Conservar | SignalConsumerEvidence.tsx:53 |
| `/api/data-os/signal/[workspaceId]/topics-narratives/insights` | GET, POST | Conservar | SignalV2TopicsNarratives.tsx:146 |
| `/api/data-os/signal/[workspaceId]/topics-narratives/monitoring` | GET | Conservar | SignalMentionAttributeFilters.tsx:50 |
| `/api/data-os/signal/[workspaceId]/topics-narratives/page` | GET | Conservar | SignalFinishedStudies.tsx:149 |
| `/api/data-os/signal/[workspaceId]/topics-narratives` | GET | Conservar | signal-workspace-module-shadow-smoke.ts:427 |
| `/api/data-os/signal/[workspaceId]/topics/[termKey]/commands` | GET, POST | Conservar | TopicSignalControls.tsx:46 |
| `/api/data-os/signal/[workspaceId]/topics/[termKey]/decision` | GET, POST | Conservar | DefinedInterestDecisionControls.tsx:104 |
| `/api/data-os/signal/[workspaceId]/topics/[termKey]/defined-interest-selection` | GET, POST | Conservar | DefinedInterestSignalControls.tsx:57 |
| `/api/data-os/signal/[workspaceId]/topics/[termKey]` | POST | Conservar | TopicsManager.tsx:274 |
| `/api/data-os/signal/[workspaceId]/topics/analysis/incremental-quote` | GET | Conservar | WorkspaceIncrementalEditorialControls.tsx:58 |
| `/api/data-os/signal/[workspaceId]/topics/analysis` | GET, POST | Conservar | useWorkspaceAnalysis.ts:24 |
| `/api/data-os/signal/[workspaceId]/topics/computation` | GET, POST | Conservar | useWorkspaceTopicComputation.ts:30 |
| `/api/data-os/signal/[workspaceId]/topics/consolidation/activation` | GET, POST | Conservar | WorkspaceTopicConsolidationActivationCard.tsx:324 |
| `/api/data-os/signal/[workspaceId]/topics/consolidation/census` | GET | Conservar | WorkspaceTopicAtomicCensus.tsx:34 |
| `/api/data-os/signal/[workspaceId]/topics/consolidation/edition` | POST | Conservar | WorkspaceTopicConsolidationActivationCard.tsx:426 |
| `/api/data-os/signal/[workspaceId]/topics/consolidation/editorial/outcomes/legacy` | GET | Conservar | WorkspaceTopicLegacyEditorialOutcomes.tsx:88 |
| `/api/data-os/signal/[workspaceId]/topics/consolidation/editorial/outcomes` | GET | Conservar | WorkspaceTopicEditorialOutcomes.tsx:102 |
| `/api/data-os/signal/[workspaceId]/topics/consolidation/editorial/renewal` | GET, POST | Conservar | WorkspaceTopicEditorialCard.tsx:158 |
| `/api/data-os/signal/[workspaceId]/topics/consolidation/editorial` | GET, POST | Conservar | WorkspaceTopicEditorialCard.tsx:129 |
| `/api/data-os/signal/[workspaceId]/topics/consolidation/members` | GET | Conservar | WorkspaceTopicAtomicMembers.tsx:34 |
| `/api/data-os/signal/[workspaceId]/topics/consolidation` | GET, POST | Conservar | WorkspaceTopicConsolidationCard.tsx:225 |
| `/api/data-os/signal/[workspaceId]/topics/executions/[executionId]/results/[rootId]` | POST | Conservar | TopicsManager.tsx:328 |
| `/api/data-os/signal/[workspaceId]/topics/executions/[executionId]/results` | GET | Conservar | TopicsManager.tsx:223 |
| `/api/data-os/signal/[workspaceId]/topics/incremental-candidates` | GET | Conservar | MfpDiscoveryAdoption.tsx · URL compuesta |
| `/api/data-os/signal/[workspaceId]/topics/preparation/quote` | GET | Retirar #675 | Sólo el asistente retirado · sin llamada, enlace, tarea ni contrato vigente |
| `/api/data-os/signal/[workspaceId]/topics/preparation` | GET, POST | Retirar #675 | Sólo el asistente retirado · sin llamada, enlace, tarea ni contrato vigente |
| `/api/data-os/signal/[workspaceId]/topics` | GET, POST | Conservar | MfpDiscoveryAdoption.tsx:9 |
| `/api/data-os/signal/[workspaceId]/triggers-barriers/findings/[findingId]/evidence` | GET | Conservar | SignalV2TriggersBarriers.tsx:287 |
| `/api/data-os/signal/[workspaceId]/triggers-barriers/findings/[findingId]` | GET | Conservar | SignalV2TriggersBarriers.tsx:208 |
| `/api/data-os/signal/[workspaceId]/triggers-barriers` | GET | Conservar | SignalV2BrandMonitoring.tsx:887 |
| `/api/data-os/signal/[workspaceId]/triggers-barriers/series` | GET | Conservar | OpenAPI L586 |
| `/api/health` | GET | Conservar | Sonda de disponibilidad |
| `/api/jobs/[id]` | GET | Conservar | SignalMonthlyDataPanel.tsx:373 |
| `/api/onboarding/conversations/[conversationId]/actions` | POST | Conservar | OnboardingConversation.tsx · base + acción |
| `/api/onboarding/conversations/[conversationId]/close` | POST | Conservar | OnboardingConversation.tsx · base + acción |
| `/api/onboarding/conversations/[conversationId]/drafts` | PUT | Conservar | OnboardingConversation.tsx · base + acción |
| `/api/onboarding/conversations/[conversationId]` | GET | Conservar | OnboardingConversation.tsx:76 |
| `/api/onboarding/conversations` | GET, POST | Conservar | OnboardingEntry.tsx:24 |
| `/api/organizations/[id]` | DELETE, PATCH | Conservar | TeamManager.tsx:493 |
| `/api/organizations` | POST | Conservar | BrandEditForm.tsx:105 |
| `/api/public/openapi.yaml` | GET | Conservar | Especificación descargable |
| `/api/public/v1/reports/[outputId]/[[...path]]` | GET | Conservar | OpenAPI L53 |
| `/api/public/v1/reports` | GET | Conservar | OpenAPI L35 |
| `/api/public/v2/reports/[outputId]/[[...path]]` | GET | Conservar | Contrato v2 de informes públicos |
| `/api/public/v2/reports` | GET | Conservar | OpenAPI L171 |
| `/api/pulse/[outputId]/corpus` | GET | Conservar | page.tsx · URL compuesta |
| `/api/readme/personalized-docs` | POST | Conservar | Integrador externo · public-api-readme.md |
| `/api/signal-v2/[outputId]/monthly-insights` | GET, POST | Conservar | SignalV2BrandMonitoring.tsx:1010 |
| `/api/signal/[outputId]/chat` | POST | Conservar | SignalCorpusChat.tsx:41 |
| `/api/signal/[outputId]/composer` | GET, POST | Conservar | SignalLiveComposer.tsx:506 |
| `/api/signal/[outputId]/corpus` | GET | Conservar | SignalCorpusExplorer.tsx · URL compuesta |
| `/api/signal/[outputId]/history` | GET | Conservar | SignalHistoricalOverview.tsx:124 |
| `/api/signal/[outputId]/monthly-analysis` | POST | Conservar | SignalMonthlyDataPanel.tsx:219 |
| `/api/signal/[outputId]/overview` | GET | Conservar | SignalDashboardCharts.tsx · URL compuesta |
| `/api/team/invitations/[id]` | DELETE | Conservar | TeamManager.tsx:829 |
| `/api/team/invitations` | GET, POST | Conservar | TeamManager.tsx:662 |
| `/api/team/users/[id]` | PATCH | Conservar | TeamManager.tsx:742 |
| `/api/themes/[id]` | DELETE | Retirar #674 | Sólo el asistente retirado · sin llamada, enlace, tarea ni contrato vigente |
| `/api/themes` | GET, POST | Retirar #674 | Sólo el asistente retirado · sin llamada, enlace, tarea ni contrato vigente |
| `/auth/continue/complete` | GET | Conservar | Alias de retorno externo con cookie de idioma |
| `/auth/continue` | GET | Conservar | Destino tras el login |
| `/auth/session/refresh` | GET | Conservar | Renovación desde los guardias de sesión |
| `/go/brand/[id]/[[...rest]]` | GET | Conservar | Redirecciones de next.config.mjs |

## Tablas para revisión posterior

En las migraciones se detectaron 445 nombres en CREATE TABLE. Estos 9 no aparecen por nombre SQL ni por su equivalente camelCase en los archivos retenidos fuera del esquema. Son candidatos para contrastar con catálogo, vistas, disparadores, claves foráneas, cambios de nombre y uso por consola. La búsqueda no asegura existencia actual ni autoriza borrado. No se modifican tablas ni datos.

`signal_connector_counts`, `signal_interest_decision_batch_polls_v1`, `signal_interest_decision_owner_admissions_v1`, `signal_interest_decision_provider_inventories_v1`, `signal_mention_content_revisions`, `signal_mention_text_digest_backfill_state`, `signal_semantic_context_automatic_cohort_validations`, `signal_topic_consolidation_request_keys`, `signal_topic_editorial_renewals`

De esos nueve, `import-revisions-check.ts` y `signal-mentions-text-digest-postgres-check.ts` ejercitan las revisiones y el backfill en dev-corpus. Las migraciones 0175 y 0184 incluyen lógica SQL para consolidación y renovación. Las tres tablas de decisión requieren revisar las funciones de 0211, 0216 y 0220. El esquema aún declara la validación de cohortes de 0163. Prioridad para el auditor de datos: comprobar si sigue previsto escribir `signal_connector_counts` (0322), sin consumidor estático visible.

# Mapa del código vivo · 12 de diciembre de 2026

[Segunda revisión de las 122 rutas A DECIDIR](78_ROUTE_DECISIONS_2026-12.md) con referencias y efectos de cada retiro.

Corte de `develop` en `cc8011bd`. El mapa mide alcance estático. Un archivo alcanzable puede estar detrás de una bandera. No hay telemetría de usuarios en esta medición.

| Estado | route.ts | page.tsx | Archivos de fuente | Líneas físicas |
|---|---:|---:|---:|---:|
| VIVO | 144 | 34 | 1002 | 247875 |
| MUERTO | 0 | 0 | 10 | 846 |
| A DECIDIR | 122 | 31 | 504 | 121636 |
| Total | 266 | 65 | 1516 | 370357 |

## Qué se conserva

| Subsistema | Estado | Evidencia y acción |
|---|---|---|
| App única | VIVO | `src/lib/navigation/app-navigation.ts` construye clientes, marcas, equipo, ajustes y secciones según audiencia. `(app-brand)/brands/[slug]/layout.tsx` resuelve acceso y monta AppShell. Las cuatro páginas de `(app-workspace)` llaman a requireBrandSection y SignalV2WorkspacePage. Conservar también los módulos importados de Studio. |
| Entrada | VIVO | Raíz, login, portal, unauthorized, auth y go. Conservar los puentes de URL de `legacy-routes.ts` y el cierre explícito de auth/setup. |
| Marca, permisos, brief y fuentes | VIVO | BrandAccessManager, BriefEditor, BrandOsProposal, CallIntake y AcquisitionPlanManager construyen las URL base y añaden acciones e identificadores. |
| Signal y Data OS | VIVO parcial | SignalV2BrandMonitoring elige el endpoint por módulo. SignalV2WorkspaceTopics alterna inspection y evidence. Se conservan también los href anunciados por homeCapabilities. No retirar el árbol entero. |
| API pública | VIVO como contrato, continuidad A DECIDIR | v1 y v2, más OpenAPI. La ausencia de fetch en Studio no prueba ausencia de integradores. Averiguar consumidores antes de cerrar. |
| Trabajos | VIVO | `services/workers/src/index.ts` arranca query-engine y tb-analysis. engine-analysis y data-os dependen de sus banderas. Data OS habilita resolución semántica, preparación, embeddings, clasificación, consolidación, editorial e insights. El scheduler de actualización tiene su propia condición. Conservar también los drenadores de importación, ejecución estratégica y revisión. |
| Operación | VIVO | Los partes locales de R18 y R19 y las tareas conjuntas se cruzaron con archivos y scripts versionados. El ejecutable localizado para las pasadas es `services/workers/scripts/signal-listening-run.ts:190–218` (focus, focus-comments, position, study-stance y activación). El motor se importa desde query-engine. No contar scripts privados como parte del repo. |
| Otras superficies | A DECIDIR | Revisar enlaces externos a signal, signal-v2, pulse, themes, informes y corpora/New Study. AdminEntityActions agrupa varias acciones en un archivo. Importarlo no prueba que todas se monten. El fallback mensual requiere un output antiguo. |
| Paneles sin montaje | A DECIDIR | WorkspaceSourcesManager, BrandTopicEvaluationPanels y TopicPreparationControls conservan pruebas de contrato y archivos ocupados en #14. Revisar al resolver ese PR. |
| Integraciones antiguas | A DECIDIR | #14 y #66 quedan fuera del borrado. Comparar su intención con develop antes de decidir su cierre. |

## Borrado independiente

La segunda pasada usó **todas** las páginas, layouts, handlers y scripts de Studio, incluso los de continuidad incierta. La búsqueda de nombre de archivo y símbolo sólo encontró referencias dentro de cada grupo. IterationCard usa los dos botones, StudioLoading usa StudioNav y FluidBackground importa su inicializador. Ningún grupo registra rutas o scripts. Conservar `SessionBadge` y los handlers de corpus. El catálogo Nav queda pendiente por los PR que ocupan ambos idiomas.

| Grupo MUERTO | Archivos relativos a apps/studio/src | Líneas |
|---|---|---:|
| Panel de iteraciones | `components/engine/EngineRunPanel.tsx`, `components/engine/IterationActionButtons.tsx`, `components/engine/IterationCard.tsx`, `components/engine/IterationEvaluateButton.tsx` | 427 |
| Marco visual anterior | `components/layout/StudioNav.tsx`, `components/layout/StudioLoading.tsx`, `components/layout/NoisiaLogo.tsx`, `components/layout/FluidBackground.tsx`, `lib/fluid-background.ts` | 386 |
| Pestañas de corpus | `components/corpus/CorpusNavTabs.tsx` | 33 |

## Cómo leer los conteos

Partir de git ls-files y contar líneas con splitlines. Universo TS, TSX, JS y MJS en src y scripts de Studio y workers, infrastructure/db y paquetes query-engine, types, ui, blocks, methodologies y humanizer. Excluir declaraciones, fixtures en carpeta, tests y specs. Seguir from, import directo o dinámico literal y require, resolver relativos, @/ y @noisia/ por archivo o index. Incluir reexportaciones y tipos de manera conservadora. Sumar i18n/request por configuración. Un archivo cuenta una vez. Las páginas importadas cuentan como código vivo aunque su URL anterior sea sólo un puente.

Cruzar literales /api/ y plantillas con los handlers, revisar bases con sufijos y separar contratos externos. Una ruta sin consumidor demostrado sigue accesible directamente y queda A DECIDIR. Los archivos restantes incluyen herramientas, pruebas auxiliares y módulos de uso incierto. El análisis no descarta llamadas externas, imports calculados ni ramas desactivadas. Las cifras de rutas son archivos, no verbos.

## Páginas

| Archivo bajo apps/studio/src/app | Estado del módulo |
|---|---|
| `(app)/brands/page.tsx` | VIVO |
| `(app)/clients/[org]/page.tsx` | VIVO |
| `(app)/clients/page.tsx` | VIVO |
| `(app)/new/brand/page.tsx` | VIVO |
| `(app)/settings/page.tsx` | VIVO |
| `(app)/team/page.tsx` | VIVO |
| `(app-brand)/brands/[slug]/access/page.tsx` | VIVO |
| `(app-brand)/brands/[slug]/briefs/[engagementId]/page.tsx` | VIVO |
| `(app-brand)/brands/[slug]/briefs/page.tsx` | VIVO |
| `(app-brand)/brands/[slug]/deliverables/manage/page.tsx` | VIVO |
| `(app-brand)/brands/[slug]/knowledge/setup/page.tsx` | VIVO |
| `(app-brand)/brands/[slug]/page.tsx` | VIVO |
| `(app-brand)/brands/[slug]/settings/brand-context/page.tsx` | VIVO |
| `(app-brand)/brands/[slug]/settings/page.tsx` | VIVO |
| `(app-brand)/brands/[slug]/sources/mentions/page.tsx` | VIVO |
| `(app-brand)/brands/[slug]/sources/page.tsx` | VIVO |
| `(app-workspace)/brands/[slug]/deliverables/page.tsx` | VIVO |
| `(app-workspace)/brands/[slug]/knowledge/mentions/page.tsx` | VIVO |
| `(app-workspace)/brands/[slug]/knowledge/page.tsx` | VIVO |
| `(app-workspace)/brands/[slug]/knowledge/topics/page.tsx` | VIVO |
| `login/page.tsx` | VIVO |
| `page.tsx` | VIVO |
| `portal/page.tsx` | VIVO |
| `pulse/[outputId]/deck/page.tsx` | A DECIDIR |
| `pulse/[outputId]/page.tsx` | A DECIDIR |
| `signal-v2/[outputId]/page.tsx` | A DECIDIR |
| `signal/[outputId]/deck/page.tsx` | A DECIDIR |
| `signal/[outputId]/manage/brand-os/page.tsx` | A DECIDIR |
| `signal/[outputId]/manage/data/page.tsx` | A DECIDIR |
| `signal/[outputId]/manage/topics/page.tsx` | A DECIDIR |
| `signal/[outputId]/mentions/page.tsx` | A DECIDIR |
| `signal/[outputId]/page.tsx` | A DECIDIR |
| `signal/[outputId]/reports/triggers-barriers/page.tsx` | A DECIDIR |
| `signal/[outputId]/settings/page.tsx` | A DECIDIR |
| `signal/[outputId]/topics-narratives/page.tsx` | A DECIDIR |
| `signal/brands/new/page.tsx` | A DECIDIR |
| `signal/page.tsx` | A DECIDIR |
| `studio/brands/[id]/brand-os/page.tsx` | VIVO |
| `studio/brands/[id]/data/discovery-review/page.tsx` | A DECIDIR |
| `studio/brands/[id]/data/governed-views/page.tsx` | A DECIDIR |
| `studio/brands/[id]/data/mentions/page.tsx` | VIVO |
| `studio/brands/[id]/data/page.tsx` | VIVO |
| `studio/brands/[id]/data/review/page.tsx` | A DECIDIR |
| `studio/brands/[id]/edit/page.tsx` | A DECIDIR |
| `studio/brands/[id]/page.tsx` | VIVO |
| `studio/brands/[id]/reports/page.tsx` | VIVO |
| `studio/brands/[id]/reports/runs/[analysisId]/page.tsx` | A DECIDIR |
| `studio/brands/[id]/settings/page.tsx` | VIVO |
| `studio/brands/[id]/topics/page.tsx` | VIVO |
| `studio/brands/new/page.tsx` | VIVO |
| `studio/brands/page.tsx` | A DECIDIR |
| `studio/corpora/[id]/analysis/[analysisId]/page.tsx` | A DECIDIR |
| `studio/corpora/[id]/analysis/page.tsx` | A DECIDIR |
| `studio/corpora/[id]/engine/page.tsx` | A DECIDIR |
| `studio/corpora/[id]/import/page.tsx` | A DECIDIR |
| `studio/corpora/[id]/mentions/page.tsx` | A DECIDIR |
| `studio/corpora/new/page.tsx` | A DECIDIR |
| `studio/data/page.tsx` | A DECIDIR |
| `studio/page.tsx` | A DECIDIR |
| `studio/reports/page.tsx` | A DECIDIR |
| `studio/settings/page.tsx` | VIVO |
| `studio/team/page.tsx` | VIVO |
| `studio/themes/[id]/page.tsx` | A DECIDIR |
| `studio/themes/page.tsx` | A DECIDIR |
| `unauthorized/page.tsx` | VIVO |

## Inventario HTTP

Cada ruta corresponde a su directorio bajo `apps/studio/src/app` más `/route.ts`. Los nombres cortos de consumidores se localizan bajo `apps/studio/src`. El verbo registrado no implica uso de todas las operaciones.

| Ruta | Métodos | Estado | Evidencia |
|---|---|---|---|
| `/api/auth/[kindeAuth]` | GET | VIVO | entrada de sesión, enlace, contrato público o healthcheck |
| `/api/auth/kinde_callback` | GET | VIVO | entrada de sesión, enlace, contrato público o healthcheck |
| `/api/auth/me` | GET | VIVO | entrada de sesión, enlace, contrato público o healthcheck |
| `/api/auth/setup` | GET | VIVO | entrada de sesión, enlace, contrato público o healthcheck |
| `/api/brand-context/preparation-quote` | GET | VIVO | components/brands/BrandContextPreparationNotice.tsx:52 |
| `/api/brands/[id]/access/invitations/[invitationId]` | DELETE | VIVO | BrandAccessManager.tsx:46 |
| `/api/brands/[id]/access/members/[userId]` | DELETE | VIVO | BrandAccessManager.tsx:46 |
| `/api/brands/[id]/access` | POST | VIVO | components/access/BrandAccessManager.tsx:38 |
| `/api/brands/[id]/competitors/[competitorId]` | DELETE | VIVO | components/brands/CompetitorManager.tsx:91 |
| `/api/brands/[id]/competitors` | POST, DELETE | VIVO | components/brands/CompetitorManager.tsx:62 |
| `/api/brands/[id]/engagements/[engagementId]/approve` | POST | VIVO | BriefEditor.tsx:101 |
| `/api/brands/[id]/engagements/[engagementId]/archive` | POST | VIVO | BriefEditor.tsx:101 |
| `/api/brands/[id]/engagements/[engagementId]/brand-os-proposal/apply` | POST | VIVO | BrandOsProposal.tsx:53 |
| `/api/brands/[id]/engagements/[engagementId]/brand-os-proposal/estimate` | POST | VIVO | BrandOsProposal.tsx:53 |
| `/api/brands/[id]/engagements/[engagementId]/brand-os-proposal` | POST | VIVO | components/engagements/BrandOsProposal.tsx:46 |
| `/api/brands/[id]/engagements/[engagementId]` | GET, PUT | VIVO | components/brands/Studies.tsx:106 |
| `/api/brands/[id]/engagements` | GET, POST | VIVO | components/brands/Studies.tsx:74 |
| `/api/brands/[id]/knowledge/[sourceId]` | PATCH, DELETE | VIVO | components/brands/KnowledgeBaseManager.tsx:79 |
| `/api/brands/[id]/knowledge` | GET, POST | VIVO | components/brands/KnowledgeBaseManager.tsx:50 |
| `/api/brands/[id]` | PATCH, DELETE | VIVO | components/brands/AdminEntityActions.tsx:79 |
| `/api/brands/call-transcripts/[transcriptId]/intake/estimate` | POST | VIVO | CallIntake.tsx:140 |
| `/api/brands/call-transcripts/[transcriptId]/intake` | POST | VIVO | CallIntake.tsx:140 |
| `/api/brands/call-transcripts/[transcriptId]` | GET | VIVO | components/engagements/CallIntake.tsx:106 |
| `/api/brands/call-transcripts` | POST | VIVO | CallIntake.tsx:140 |
| `/api/brands/intake-suggestions` | POST | VIVO | components/brands/BrandOsForm.tsx:150 |
| `/api/brands` | GET, POST | VIVO | components/brands/BrandOsForm.tsx:329 |
| `/api/corpora/[id]/approve` | POST | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/corpora/[id]/assess` | POST | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/corpora/[id]/assessment-noise` | POST | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/corpora/[id]/cleanup-actions/[actionId]/revert` | POST | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/corpora/[id]/cleanup/apply` | POST | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/corpora/[id]/cleanup/preview` | POST | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/corpora/[id]/engine-analysis/[analysisId]/signal-output` | POST, GET | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/corpora/[id]/engine-analysis` | GET, POST | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/corpora/[id]/engine-analysis/selected` | GET, POST | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/corpora/[id]/entities/[entityId]` | PATCH, DELETE | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/corpora/[id]/entities` | GET, POST | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/corpora/[id]/knowledge` | GET, POST | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/corpora/[id]/mentions/bulk` | POST | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/corpora/[id]/mentions/csv-upload` | POST | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/corpora/[id]/mentions` | GET | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/corpora/[id]/query-iterations/[iterationId]/apply-adjustments` | POST | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/corpora/[id]/query-iterations/[iterationId]/approve` | POST | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/corpora/[id]/query-iterations/[iterationId]/evaluate` | POST | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/corpora/[id]/query-iterations` | GET | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/corpora/[id]/query-packs/materialize` | POST | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/corpora/[id]` | DELETE | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/corpora/[id]/run-engine` | POST | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/corpora/[id]/snapshots/[snapshotId]/restore` | POST | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/corpora/[id]/snapshots/compare` | POST | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/corpora/[id]/snapshots` | POST | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/corpora/[id]/sources/performance-upload` | POST | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/corpora/[id]/tb-analysis/[analysisId]/approve` | POST | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/corpora/[id]/tb-analysis/[analysisId]/signal-output` | POST, GET | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/corpora/[id]/tb-analysis` | GET, POST, DELETE | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/corpora/intake-suggestions` | POST | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/corpora/preview/sources/performance-upload` | POST | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/corpora` | POST | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/corpora/source-preview` | POST | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/data-os/corpora/[id]/artifacts/[artifactId]/review` | GET, POST | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/data-os/corpora/[id]/brand-os` | GET | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/data-os/corpora/[id]/catalog` | GET | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/data-os/corpora/[id]/knowledge` | GET | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/data-os/corpora/[id]/lineage` | GET | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/data-os/corpora/[id]/readiness` | GET | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/data-os/corpora/[id]/review-queue` | GET, POST | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/data-os/corpora/[id]/source-health` | GET | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/data-os/corpora/[id]/sources` | GET | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/data-os/corpora/[id]/tags` | GET | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/data-os/corpora/[id]/taxonomies` | GET | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/data-os/pulse/[outputId]/corpus` | GET | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/data-os/pulse/[outputId]/live` | GET | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/data-os/pulse/[outputId]/metrics` | GET | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/data-os/signal/[workspaceId]/acquisition-plan/brief` | GET, POST | VIVO | components/admin/AcquisitionPlanManager.tsx:296 |
| `/api/data-os/signal/[workspaceId]/acquisition-plan/imports/[importBatchId]` | GET, POST | VIVO | components/admin/AcquisitionPlanManager.tsx:795 |
| `/api/data-os/signal/[workspaceId]/acquisition-plan/imports` | GET, POST | VIVO | components/admin/AcquisitionPlanManager.tsx:331 |
| `/api/data-os/signal/[workspaceId]/acquisition-plan/promote` | POST | VIVO | components/admin/AcquisitionPlanManager.tsx:628 |
| `/api/data-os/signal/[workspaceId]/acquisition-plan/query-generation` | GET, POST | VIVO | components/admin/AcquisitionPlanManager.tsx:447 |
| `/api/data-os/signal/[workspaceId]/acquisition-plan/readiness` | GET | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/data-os/signal/[workspaceId]/acquisition-plan/reference-decisions` | POST | VIVO | components/admin/AcquisitionPlanManager.tsx:646 |
| `/api/data-os/signal/[workspaceId]/acquisition-plan` | GET, POST | VIVO | components/admin/AcquisitionPlanManager.tsx:279 |
| `/api/data-os/signal/[workspaceId]/acquisition-plan/slots/[slotKey]/query-versions/[queryVersion]` | GET, POST | VIVO | components/admin/AcquisitionPlanManager.tsx:532 |
| `/api/data-os/signal/[workspaceId]/acquisition-plan/slots/[slotKey]/query-versions` | POST | VIVO | components/admin/AcquisitionPlanManager.tsx:582 |
| `/api/data-os/signal/[workspaceId]/acquisition-plan/slots/[slotKey]/retire` | POST | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/data-os/signal/[workspaceId]/admin-mentions/[mentionId]/governance` | POST | VIVO | components/admin/AdminBrandMentionsManager.tsx:584 |
| `/api/data-os/signal/[workspaceId]/admin-mentions` | GET | VIVO | components/admin/AdminBrandMentionsManager.tsx:394 |
| `/api/data-os/signal/[workspaceId]/bootstrap` | GET | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/data-os/signal/[workspaceId]/brand-context/processing-quote` | GET, POST | VIVO | components/brands/ClientBrandContextProcessingQuote.tsx:86 |
| `/api/data-os/signal/[workspaceId]/brand-monitoring` | GET | VIVO | components/signal-v2/SignalV2BrandMonitoring.tsx:513 |
| `/api/data-os/signal/[workspaceId]/breakdowns` | GET | VIVO | signal-workspace-home.ts:202 (href) |
| `/api/data-os/signal/[workspaceId]/comparison` | GET | VIVO | signal-workspace-home.ts:202 (href) |
| `/api/data-os/signal/[workspaceId]/corpus/embeddings/quote` | GET | VIVO | WorkspaceCorpusEmbeddingsControls.tsx:211 |
| `/api/data-os/signal/[workspaceId]/corpus/embeddings` | GET, POST | VIVO | components/admin/WorkspaceCorpusEmbeddingsControls.tsx:118 |
| `/api/data-os/signal/[workspaceId]/corpus/preparation` | GET, POST | VIVO | components/admin/WorkspaceCorpusPreparationPanel.tsx:65 |
| `/api/data-os/signal/[workspaceId]/corpus/readiness` | GET | VIVO | components/admin/WorkspaceCorpusReadinessPanel.tsx:42 |
| `/api/data-os/signal/[workspaceId]/facets` | GET, POST, PATCH | VIVO | components/brands/MfpFacetWorkspace.tsx:17 |
| `/api/data-os/signal/[workspaceId]/governance` | GET, POST | VIVO | components/admin/GovernancePreparationManager.tsx:71 |
| `/api/data-os/signal/[workspaceId]/governed-views/[viewKey]/promote` | POST | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/data-os/signal/[workspaceId]/governed-views/[viewKey]/withdraw` | POST | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/data-os/signal/[workspaceId]/governed-views` | GET, POST | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/data-os/signal/[workspaceId]/imports/setup` | GET, POST | VIVO | components/admin/SelfServiceImportManager.tsx:39 |
| `/api/data-os/signal/[workspaceId]/interpretations` | GET | VIVO | signal-workspace-home.ts:202 (href) |
| `/api/data-os/signal/[workspaceId]/labeling` | GET, POST | VIVO | components/brands/StudyLabelingControls.tsx:55 |
| `/api/data-os/signal/[workspaceId]/labeling/settings` | GET, PUT | VIVO | components/brands/LabelingStudySettings.tsx:14 |
| `/api/data-os/signal/[workspaceId]/labeling/settings/suggestions` | GET, POST | VIVO | components/brands/LabelingLexiconSuggestions.tsx:30 |
| `/api/data-os/signal/[workspaceId]/lineage` | GET | VIVO | signal-workspace-home.ts:202 (href) |
| `/api/data-os/signal/[workspaceId]/listening/cycle` | GET, POST | VIVO | components/brands/ListeningCycle.tsx:26 |
| `/api/data-os/signal/[workspaceId]/listening/map/edits` | POST | VIVO | SignalListeningMap.tsx:97,129 |
| `/api/data-os/signal/[workspaceId]/listening/map/mentions` | GET | VIVO | SignalListeningMap.tsx:97,129 |
| `/api/data-os/signal/[workspaceId]/listening/map` | GET | VIVO | components/signal-v2/SignalListeningMap.tsx:90 |
| `/api/data-os/signal/[workspaceId]/listening/metrics` | GET | VIVO | SignalListeningMetrics.tsx:40 |
| `/api/data-os/signal/[workspaceId]/listening` | GET, PUT, POST | VIVO | components/brands/ListeningQuestions.tsx:63 |
| `/api/data-os/signal/[workspaceId]/memberships/configuration` | GET, PATCH | VIVO | components/brands/MfpMembershipConfiguration.tsx:25 |
| `/api/data-os/signal/[workspaceId]/memberships/preview` | GET, POST | VIVO | MfpMembershipControls.tsx:18 |
| `/api/data-os/signal/[workspaceId]/memberships` | GET, POST, PATCH | VIVO | components/brands/MfpMembershipControls.tsx:12 |
| `/api/data-os/signal/[workspaceId]/mentions/attributes` | GET | VIVO | components/signal-v2/SignalMentionAttributeFilters.tsx:36 |
| `/api/data-os/signal/[workspaceId]/mentions` | GET | VIVO | components/signal-v2/SignalV2BrandMonitoring.tsx:510 |
| `/api/data-os/signal/[workspaceId]/metric-groups` | GET | VIVO | signal-workspace-home.ts:202 (href) |
| `/api/data-os/signal/[workspaceId]/monitoring/monthly-insights/quote` | GET | VIVO | useNativeMonitoringInsights.ts:23 |
| `/api/data-os/signal/[workspaceId]/monitoring/monthly-insights` | GET, POST | VIVO | components/signal-v2/useNativeMonitoringInsights.ts:23 |
| `/api/data-os/signal/[workspaceId]/populations/operational/shadow` | GET | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/data-os/signal/[workspaceId]/processing-policy/completion` | POST | VIVO | components/brands/ClassicProcessingPolicyCompletion.tsx:13 |
| `/api/data-os/signal/[workspaceId]/processing-policy` | GET | VIVO | components/brands/ClientProcessingJourney.tsx:35 |
| `/api/data-os/signal/[workspaceId]/releases` | GET, POST | VIVO | components/admin/StrategicReleaseManager.tsx:35 |
| `/api/data-os/signal/[workspaceId]/reports/triggers-barriers/authority` | GET, POST | VIVO | components/admin/StrategicAuthorityManager.tsx:25 |
| `/api/data-os/signal/[workspaceId]/reports/triggers-barriers/runs/[analysisId]/review` | POST | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/data-os/signal/[workspaceId]/reports/triggers-barriers/runs/[analysisId]` | GET, DELETE | VIVO | components/admin/StrategicReportLauncher.tsx:45 |
| `/api/data-os/signal/[workspaceId]/reports/triggers-barriers/runs` | GET, POST | VIVO | components/admin/StrategicReportLauncher.tsx:94 |
| `/api/data-os/signal/[workspaceId]` | GET | VIVO | lib/data-os/signal-workspace-home.ts:36 |
| `/api/data-os/signal/[workspaceId]/semantic-context/annotations` | POST | VIVO | SemanticContextReviewWorkbench.tsx:550 |
| `/api/data-os/signal/[workspaceId]/semantic-context/corrections` | POST | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/data-os/signal/[workspaceId]/semantic-context/decisions` | POST | VIVO | signal-semantic-context-review-ui.ts:298 |
| `/api/data-os/signal/[workspaceId]/semantic-context/diff` | GET | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/data-os/signal/[workspaceId]/semantic-context/elements/[elementKey]/commands` | POST | VIVO | signal-semantic-context-review-ui.ts:124 |
| `/api/data-os/signal/[workspaceId]/semantic-context/elements` | GET, POST | VIVO | signal-semantic-context-review-ui.ts:124 |
| `/api/data-os/signal/[workspaceId]/semantic-context/locale-authority` | POST | VIVO | signal-semantic-context-review-ui.ts:344 |
| `/api/data-os/signal/[workspaceId]/semantic-context/merge` | POST | VIVO | signal-semantic-context-review-ui.ts:492 |
| `/api/data-os/signal/[workspaceId]/semantic-context/preflight` | GET | VIVO | SemanticContextPackManager.tsx:400 |
| `/api/data-os/signal/[workspaceId]/semantic-context/proposals/[runKey]/retry` | POST | VIVO | SemanticContextPackManager.tsx:342 |
| `/api/data-os/signal/[workspaceId]/semantic-context/proposals/[runKey]/revalidate` | POST | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/data-os/signal/[workspaceId]/semantic-context/proposals/[runKey]` | GET | VIVO | SemanticContextPackManager.tsx:342 |
| `/api/data-os/signal/[workspaceId]/semantic-context/proposals` | POST | VIVO | SemanticContextPackManager.tsx:342 |
| `/api/data-os/signal/[workspaceId]/semantic-context/publish/preflight` | GET | VIVO | SemanticContextReviewWorkbench.tsx:647 |
| `/api/data-os/signal/[workspaceId]/semantic-context/publish` | POST | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/data-os/signal/[workspaceId]/semantic-context/readiness` | GET | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/data-os/signal/[workspaceId]/semantic-context/reconcile` | GET, POST | VIVO | components/brands/ClientBrandContextProcessingQuote.tsx:87 |
| `/api/data-os/signal/[workspaceId]/semantic-context/review/[elementKey]` | GET | VIVO | SemanticContextReviewWorkbench.tsx:350 |
| `/api/data-os/signal/[workspaceId]/semantic-context/review` | GET | VIVO | SemanticContextReviewWorkbench.tsx:350 |
| `/api/data-os/signal/[workspaceId]/semantic-context/review/summary` | GET | VIVO | SemanticContextReviewWorkbench.tsx:350 |
| `/api/data-os/signal/[workspaceId]/semantic-context` | GET, POST | VIVO | components/brands/SemanticContextPackManager.tsx:218 |
| `/api/data-os/signal/[workspaceId]/semantic-review/assertions/[assertionId]/history` | GET | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/data-os/signal/[workspaceId]/semantic-review/assertions/[assertionId]/review` | POST | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/data-os/signal/[workspaceId]/semantic-review/assertions/[assertionId]/supersede` | POST | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/data-os/signal/[workspaceId]/semantic-review/assertions` | POST | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/data-os/signal/[workspaceId]/semantic-review/candidates` | POST | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/data-os/signal/[workspaceId]/semantic-review/resolve/preflight` | GET | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/data-os/signal/[workspaceId]/semantic-review/resolve/resume` | POST | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/data-os/signal/[workspaceId]/semantic-review/resolve` | GET, DELETE, POST | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/data-os/signal/[workspaceId]/semantic-review` | GET | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/data-os/signal/[workspaceId]/series` | GET | VIVO | signal-workspace-home.ts:202 (href) |
| `/api/data-os/signal/[workspaceId]/sources/[sourceId]/imports/[importBatchId]` | GET, POST | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/data-os/signal/[workspaceId]/sources/[sourceId]/imports` | GET, POST | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/data-os/signal/[workspaceId]/sources` | GET, POST | VIVO | components/admin/AcquisitionPlanManager.tsx:282 |
| `/api/data-os/signal/[workspaceId]/studies/[studyId]/promotions` | POST | VIVO | Studies.tsx:148,209 |
| `/api/data-os/signal/[workspaceId]/studies/[studyId]` | GET, POST | VIVO | Studies.tsx:148,209 |
| `/api/data-os/signal/[workspaceId]/studies` | GET, POST | VIVO | components/brands/Studies.tsx:62 |
| `/api/data-os/signal/[workspaceId]/study-stance` | GET, PUT | VIVO | components/brands/StudyStance.tsx:13 |
| `/api/data-os/signal/[workspaceId]/topic-discovery-review/draft` | POST | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/data-os/signal/[workspaceId]/topic-discovery-review/exports/[kind]` | GET | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/data-os/signal/[workspaceId]/topic-discovery-review/finalize` | POST | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/data-os/signal/[workspaceId]/topic-discovery-review/history` | GET | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/data-os/signal/[workspaceId]/topic-discovery-review/outliers` | GET, POST | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/data-os/signal/[workspaceId]/topic-discovery-review/proposals/[proposalKey]` | GET | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/data-os/signal/[workspaceId]/topic-discovery-review/proposals` | GET | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/data-os/signal/[workspaceId]/topic-discovery-review` | GET | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/data-os/signal/[workspaceId]/topic-discovery-review/supersede` | POST | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/data-os/signal/[workspaceId]/topic-evaluation/candidates/[candidateKey]/commands` | POST | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/data-os/signal/[workspaceId]/topic-evaluation/full-evidence/candidates/[candidateKey]/commands` | POST | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/data-os/signal/[workspaceId]/topic-evaluation/full-evidence/candidates/[candidateKey]/evidence` | GET | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/data-os/signal/[workspaceId]/topic-evaluation/full-evidence/candidates/[candidateKey]` | GET | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/data-os/signal/[workspaceId]/topic-evaluation/full-evidence/candidates/[candidateKey]/rule-draft` | GET, POST | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/data-os/signal/[workspaceId]/topic-evaluation/full-evidence/candidates/[candidateKey]/rule-draft/trial` | POST | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/data-os/signal/[workspaceId]/topic-evaluation/full-evidence/candidates/[candidateKey]/rule-suggestions/[receiptId]/draft` | POST | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/data-os/signal/[workspaceId]/topic-evaluation/full-evidence/candidates/[candidateKey]/rule-suggestions/execution` | GET, POST | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/data-os/signal/[workspaceId]/topic-evaluation/full-evidence/candidates/[candidateKey]/rule-suggestions` | GET | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/data-os/signal/[workspaceId]/topic-evaluation/full-evidence/candidates` | GET | VIVO | components/brands/TopicsManager.tsx:446 |
| `/api/data-os/signal/[workspaceId]/topic-evaluation/full-evidence/cohorts/[runKey]` | GET, POST | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/data-os/signal/[workspaceId]/topic-evaluation/full-evidence/cohorts/[runKey]/trial` | POST | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/data-os/signal/[workspaceId]/topic-evaluation/full-evidence/evidence` | POST | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/data-os/signal/[workspaceId]/topic-evaluation/full-evidence` | GET, POST | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/data-os/signal/[workspaceId]/topic-evaluation` | GET, POST | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/data-os/signal/[workspaceId]/topic-evaluation/successor` | POST | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/data-os/signal/[workspaceId]/topics-narratives/[kind]/[termKey]/evidence` | GET | VIVO | components/signal-v2/SignalV2TopicsNarratives.tsx:504 |
| `/api/data-os/signal/[workspaceId]/topics-narratives/[kind]/[termKey]/inspection` | GET | VIVO | SignalV2WorkspaceTopics.tsx:171 |
| `/api/data-os/signal/[workspaceId]/topics-narratives/[kind]/[termKey]/lineage` | GET | VIVO | signal-topics-narratives-serving.ts:497 |
| `/api/data-os/signal/[workspaceId]/topics-narratives/[kind]/[termKey]` | GET | VIVO | components/signal-v2/SignalV2TopicsNarratives.tsx:298 |
| `/api/data-os/signal/[workspaceId]/topics-narratives/consumers/evidence` | GET | VIVO | components/signal-v2/SignalConsumerEvidence.tsx:51 |
| `/api/data-os/signal/[workspaceId]/topics-narratives/insights` | GET, POST | VIVO | components/signal-v2/SignalV2TopicsNarratives.tsx:146 |
| `/api/data-os/signal/[workspaceId]/topics-narratives/monitoring` | GET | VIVO | components/signal-v2/SignalV2BrandMonitoring.tsx:653 |
| `/api/data-os/signal/[workspaceId]/topics-narratives/page` | GET | VIVO | SignalV2BrandMonitoring.tsx:444 |
| `/api/data-os/signal/[workspaceId]/topics-narratives/profiles/[profileId]` | GET, POST | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/data-os/signal/[workspaceId]/topics-narratives/profiles/[profileId]/tags/[tagId]` | GET, POST | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/data-os/signal/[workspaceId]/topics-narratives/profiles` | GET, POST | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/data-os/signal/[workspaceId]/topics-narratives` | GET | VIVO | components/signal-v2/SignalV2BrandMonitoring.tsx:512 |
| `/api/data-os/signal/[workspaceId]/topics/[termKey]/commands` | GET, POST | VIVO | components/brands/TopicSignalControls.tsx:35 |
| `/api/data-os/signal/[workspaceId]/topics/[termKey]/decision` | GET, POST | VIVO | components/brands/DefinedInterestDecisionControls.tsx:92 |
| `/api/data-os/signal/[workspaceId]/topics/[termKey]/defined-interest-selection` | GET, POST | VIVO | components/brands/DefinedInterestSignalControls.tsx:53 |
| `/api/data-os/signal/[workspaceId]/topics/[termKey]` | POST | VIVO | components/brands/TopicsManager.tsx:262 |
| `/api/data-os/signal/[workspaceId]/topics/analysis/incremental-quote` | GET | VIVO | components/brands/WorkspaceIncrementalEditorialControls.tsx:74 |
| `/api/data-os/signal/[workspaceId]/topics/analysis` | GET, POST | VIVO | components/brands/useWorkspaceAnalysis.ts:32 |
| `/api/data-os/signal/[workspaceId]/topics/computation` | GET, POST | VIVO | components/brands/useWorkspaceTopicComputation.ts:30 |
| `/api/data-os/signal/[workspaceId]/topics/consolidation/activation` | GET, POST | VIVO | components/brands/WorkspaceTopicConsolidationActivationCard.tsx:179 |
| `/api/data-os/signal/[workspaceId]/topics/consolidation/census` | GET | VIVO | components/brands/WorkspaceTopicAtomicCensus.tsx:34 |
| `/api/data-os/signal/[workspaceId]/topics/consolidation/edition` | POST | VIVO | components/brands/WorkspaceTopicConsolidationActivationCard.tsx:281 |
| `/api/data-os/signal/[workspaceId]/topics/consolidation/editorial/outcomes/legacy` | GET | VIVO | components/brands/WorkspaceTopicLegacyEditorialOutcomes.tsx:88 |
| `/api/data-os/signal/[workspaceId]/topics/consolidation/editorial/outcomes` | GET | VIVO | components/brands/WorkspaceTopicEditorialOutcomes.tsx:102 |
| `/api/data-os/signal/[workspaceId]/topics/consolidation/editorial/renewal` | GET, POST | VIVO | components/brands/WorkspaceTopicEditorialCard.tsx:172 |
| `/api/data-os/signal/[workspaceId]/topics/consolidation/editorial` | GET, POST | VIVO | components/brands/WorkspaceTopicEditorialCard.tsx:143 |
| `/api/data-os/signal/[workspaceId]/topics/consolidation/members` | GET | VIVO | components/brands/WorkspaceTopicAtomicMembers.tsx:34 |
| `/api/data-os/signal/[workspaceId]/topics/consolidation` | GET, POST | VIVO | components/brands/WorkspaceTopicConsolidationCard.tsx:128 |
| `/api/data-os/signal/[workspaceId]/topics/executions/[executionId]/results/[rootId]` | POST | VIVO | components/brands/TopicsManager.tsx:316 |
| `/api/data-os/signal/[workspaceId]/topics/executions/[executionId]/results` | GET | VIVO | components/brands/TopicsManager.tsx:211 |
| `/api/data-os/signal/[workspaceId]/topics/incremental-candidates` | GET | VIVO | MfpDiscoveryAdoption.tsx:11 |
| `/api/data-os/signal/[workspaceId]/topics/preparation/quote` | GET | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/data-os/signal/[workspaceId]/topics/preparation` | GET, POST | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/data-os/signal/[workspaceId]/topics` | GET, POST | VIVO | components/brands/MfpDiscoveryAdoption.tsx:9 |
| `/api/data-os/signal/[workspaceId]/triggers-barriers/findings/[findingId]/evidence` | GET | VIVO | components/signal-v2/SignalV2TriggersBarriers.tsx:287 |
| `/api/data-os/signal/[workspaceId]/triggers-barriers/findings/[findingId]` | GET | VIVO | components/signal-v2/SignalV2TriggersBarriers.tsx:208 |
| `/api/data-os/signal/[workspaceId]/triggers-barriers` | GET | VIVO | components/signal-v2/SignalV2BrandMonitoring.tsx:787 |
| `/api/data-os/signal/[workspaceId]/triggers-barriers/series` | GET | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/health` | GET | VIVO | entrada de sesión, enlace, contrato público o healthcheck |
| `/api/jobs/[id]` | GET | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/organizations/[id]` | PATCH, DELETE | VIVO | components/team/TeamManager.tsx:467 |
| `/api/organizations` | POST | VIVO | components/brands/BrandEditForm.tsx:93 |
| `/api/public/openapi.yaml` | GET | VIVO | entrada de sesión, enlace, contrato público o healthcheck |
| `/api/public/v1/reports/[outputId]/[[...path]]` | GET | VIVO | entrada de sesión, enlace, contrato público o healthcheck |
| `/api/public/v1/reports` | GET | VIVO | entrada de sesión, enlace, contrato público o healthcheck |
| `/api/public/v2/reports/[outputId]/[[...path]]` | GET | VIVO | entrada de sesión, enlace, contrato público o healthcheck |
| `/api/public/v2/reports` | GET | VIVO | entrada de sesión, enlace, contrato público o healthcheck |
| `/api/pulse/[outputId]/chart/[dataRef]` | GET | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/pulse/[outputId]/corpus` | GET | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/pulse/[outputId]/moves` | GET | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/pulse/[outputId]/overview` | GET | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/pulse/[outputId]/signals/[signalId]` | GET | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/pulse/[outputId]/signals` | GET | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/readme/personalized-docs` | POST | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/signal-v2/[outputId]/brand-monitoring` | GET | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/signal-v2/[outputId]/facets` | GET | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/signal-v2/[outputId]/mentions` | GET | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/signal-v2/[outputId]/monthly-insights` | GET, POST | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/signal/[outputId]/chat` | POST | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/signal/[outputId]/composer` | GET, POST | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/signal/[outputId]/corpus` | GET | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/signal/[outputId]/history` | GET | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/signal/[outputId]/monthly-analysis` | POST | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/signal/[outputId]/overview` | GET | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/signal/[outputId]/share` | POST | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/team/invitations/[id]` | DELETE | VIVO | components/team/TeamManager.tsx:785 |
| `/api/team/invitations` | GET, POST | VIVO | components/team/TeamManager.tsx:607 |
| `/api/team/users/[id]` | PATCH | VIVO | components/team/TeamManager.tsx:720 |
| `/api/themes/[id]` | DELETE | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/api/themes` | GET, POST | A DECIDIR | Sin enlace concluyente desde las raíces |
| `/auth/continue/complete` | GET | VIVO | entrada de sesión, enlace, contrato público o healthcheck |
| `/auth/continue` | GET | VIVO | entrada de sesión, enlace, contrato público o healthcheck |
| `/auth/session/refresh` | GET | VIVO | entrada de sesión, enlace, contrato público o healthcheck |
| `/go/brand/[id]/[[...rest]]` | GET | VIVO | entrada de sesión, enlace, contrato público o healthcheck |

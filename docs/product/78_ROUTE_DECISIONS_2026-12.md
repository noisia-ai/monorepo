> Histórico del 12-dic. Para decisiones actuales, ver el [mapa del 18-dic](78_LIVE_CODE_MAP_2026-12.md).

# Anexo 78 · Segunda revisión de las rutas pendientes

Se revisaron las 122 entradas A DECIDIR del mapa de diciembre. Hay **13 retiros propuestos en cuatro PR y 109 rutas que se conservan**. El conteo se refiere al corte cb320b56. Los PR de borrado son independientes. Mientras estén abiertos, las rutas continúan en develop.

## Decisiones para el fundador

Las rutas con usuario conocido o contrato siguen protegidas. La decisión es si mantener el flujo completo o preparar un reemplazo. Un contrato en OpenAPI no acredita tráfico real. Antes de retirar los flujos anteriores conviene identificar a los integradores externos y los informes que todavía se consultan.

| Flujo | Rutas conservadas | Uso y efecto de retirarlo |
|---|---:|---|
| Corpus y nuevo estudio | 31 | Cargar, limpiar y comparar menciones y preparar análisis. Se perderían el asistente y las acciones sobre estudios anteriores. |
| Catálogo de corpus | 11 | Revisar fuentes, etiquetas y calidad. Se perdería la inspección de datos que todavía comprueban los scripts. |
| Pulse con datos en vivo | 3 | Servir métricas y evidencia al informe anterior. Se perdería la alternativa a los datos publicados. |
| Plan de adquisición | 2 | Comprobar si el plan está listo y retirar espacios de captura. Se perdería el mantenimiento del plan. |
| Inicio del workspace | 1 | Cargar el estado y permisos iniciales. Se perdería el inicio de lectores compatibles. |
| Vistas publicadas | 3 | Promover y retirar versiones de la vista de una marca. Se perdería el control editorial de ese cambio. |
| Comprobación de población | 1 | Comparar el conjunto de menciones antes de cambiarlo. Se perdería la comparación en paralelo. |
| Revisión de informe | 1 | Revisar un análisis antes de entregarlo. Se perdería esa revisión por corrida. |
| Contexto de marca | 5 | Corregir y publicar conocimiento. Se perderían comparación, validación y publicación anteriores. |
| Revisión semántica | 9 | Resolver candidatos, conservar decisiones y reanudar lotes. Se perderían las acciones y el historial de revisión. |
| Importaciones | 2 | Crear y seguir cargas desde una fuente. Se perdería la consulta del progreso por lote. |
| Descubrimiento de tópicos | 9 | Revisar propuestas, excepciones e historial. Se perdería la preparación de un mapa desde el panel anterior. |
| Validación de tópicos | 15 | Comparar candidatos, revisar evidencia y probar reglas. Se perderían pruebas y borradores de clasificación. |
| Preparación de tópicos | 2 | Consultar y pedir preparación. Se perderían las acciones del panel antiguo. El acceso de equipo se revisa en #412. |
| Serie de estudios | 1 | Comparar el resultado entre periodos. Se perdería la serie histórica. |
| Trabajos | 1 | Seguir una tarea en cola. Se perdería el seguimiento desde los asistentes. |
| Pulse anterior | 1 | Explorar menciones desde el informe publicado. Se conserva corpus. Las otras cinco lecturas duplican lo que se presenta en servidor. |
| Documentación personalizada | 1 | Atender el webhook firmado que usa un integrador externo. Se perdería la personalización. |
| Signal V2 por informe | 1 | Cargar y solicitar la lectura mensual en informes previos. Se conserva monthly-insights. Los tres lectores restantes tienen reemplazo por workspace. |
| Informes anteriores | 7 | Abrir historial, corpus, conversación y compartir el entregable. Se perderían enlaces y acciones de informes ya emitidos. |
| Temas | 2 | Crear y administrar un tema independiente. Se perdería la gestión de esa entidad anterior. |

## Comprobación de los trece retiros

Se cruzaron las rutas con código de pantallas, workers, CLIs y scripts, especificación OpenAPI, enlaces, plantillas de URL y redirecciones. Se buscaron prefijos y sufijos por separado, parámetros, helpers compartidos e imports. Se revisaron también los usos de tipos y funciones internas antes de eliminar los adaptadores. No se consultó tráfico real. Un integrador no documentado o una URL generada fuera del repo sigue siendo un riesgo.

| Familia | Pantallas y enlaces | Procesos y contrato |
|---|---|---|
| Listados de corpus | La página de menciones llama listMentionsForCorpus (L61) y corpora.ts llama listQueryIterationsForCorpus (L1547). Las URL de acciones usan sufijos adicionales. | Sin referencia a los dos GET en workers, scripts, CLI, OpenAPI o redirecciones. Se conservan las acciones y los lectores de servidor. |
| Pulse | El único prefijo se pasa al explorador, que añade corpus. Ni el informe ni el deck piden las otras cinco rutas. | Sin worker, CLI, script u operación OpenAPI. Se mantienen la API pública y la rama data-os/pulse. |
| Signal V2 por informe | Los dos fetch del prefijo añaden monthly-insights. Las demás lecturas montan el workspace. | Sin referencias del prefijo en procesos o contrato. Los lectores compartidos permanecen. |
| Perfiles de taxonomía | La configuración pinta perfiles en memoria. No hay enlaces, redirecciones ni peticiones al sufijo profiles ni al hijo tags. | Sin referencias de ejecución en procesos o contrato. Sólo los tres handlers importan los adaptadores retirados. El almacén continúa. |

## Cruce individual

Una referencia a un componente indica el lugar donde se construye la URL. Una a un verificador señala dependencia de inventario. Las líneas corresponden al corte, no al archivo tras fusionar.

| Ruta | Flujo | Acción y evidencia |
|---|---|---|
| `/api/corpora/[id]/approve` | Corpus y nuevo estudio | Conservar · EngineWizard.tsx:2654 |
| `/api/corpora/[id]/assess` | Corpus y nuevo estudio | Conservar · EngineWizard.tsx:2677 |
| `/api/corpora/[id]/assessment-noise` | Corpus y nuevo estudio | Conservar · EngineWizard.tsx:2609 |
| `/api/corpora/[id]/cleanup-actions/[actionId]/revert` | Corpus y nuevo estudio | Conservar · CorpusMaintenancePanel.tsx:858 |
| `/api/corpora/[id]/cleanup/apply` | Corpus y nuevo estudio | Conservar · CorpusMaintenancePanel.tsx:201 |
| `/api/corpora/[id]/cleanup/preview` | Corpus y nuevo estudio | Conservar · CorpusMaintenancePanel.tsx:165 |
| `/api/corpora/[id]/engine-analysis/[analysisId]/signal-output` | Corpus y nuevo estudio | Conservar · SignalPulseReviewComposer.tsx:45 |
| `/api/corpora/[id]/engine-analysis` | Corpus y nuevo estudio | Conservar · EngineMethodologyBetaPanel.tsx:165 |
| `/api/corpora/[id]/engine-analysis/selected` | Corpus y nuevo estudio | Conservar · ApproveAnalysisButton.tsx:134 |
| `/api/corpora/[id]/entities/[entityId]` | Corpus y nuevo estudio | Conservar · EngineWizard.tsx:1189 |
| `/api/corpora/[id]/entities` | Corpus y nuevo estudio | Conservar · EngineWizard.tsx:1189 |
| `/api/corpora/[id]/knowledge` | Corpus y nuevo estudio | Conservar · NewStudyForm.tsx:953 |
| `/api/corpora/[id]/mentions/bulk` | Corpus y nuevo estudio | Conservar · MentionsBrowser.tsx:112 |
| `/api/corpora/[id]/mentions/csv-upload` | Corpus y nuevo estudio | Conservar · CsvUploadForm.tsx:48 |
| `/api/corpora/[id]/mentions` | Corpus y nuevo estudio | Retiro en #426 |
| `/api/corpora/[id]/query-iterations/[iterationId]/apply-adjustments` | Corpus y nuevo estudio | Conservar · EngineWizard.tsx:1981 |
| `/api/corpora/[id]/query-iterations/[iterationId]/approve` | Corpus y nuevo estudio | Conservar · EngineWizard.tsx:2039 |
| `/api/corpora/[id]/query-iterations/[iterationId]/evaluate` | Corpus y nuevo estudio | Conservar · EngineWizard.tsx:1810 |
| `/api/corpora/[id]/query-iterations` | Corpus y nuevo estudio | Retiro en #426 |
| `/api/corpora/[id]/query-packs/materialize` | Corpus y nuevo estudio | Conservar · EngineWizard.tsx:825 |
| `/api/corpora/[id]` | Corpus y nuevo estudio | Conservar · AdminEntityActions.tsx:27 |
| `/api/corpora/[id]/run-engine` | Corpus y nuevo estudio | Conservar · EngineWizard.tsx:669 |
| `/api/corpora/[id]/snapshots/[snapshotId]/restore` | Corpus y nuevo estudio | Conservar · CorpusMaintenancePanel.tsx:505 |
| `/api/corpora/[id]/snapshots/compare` | Corpus y nuevo estudio | Conservar · CorpusMaintenancePanel.tsx:527 |
| `/api/corpora/[id]/snapshots` | Corpus y nuevo estudio | Conservar · CorpusMaintenancePanel.tsx:483 |
| `/api/corpora/[id]/sources/performance-upload` | Corpus y nuevo estudio | Conservar · NewStudyForm.tsx:2956 |
| `/api/corpora/[id]/tb-analysis/[analysisId]/approve` | Corpus y nuevo estudio | Conservar · ApproveAnalysisButton.tsx:55 |
| `/api/corpora/[id]/tb-analysis/[analysisId]/signal-output` | Corpus y nuevo estudio | Conservar · SignalComposer.tsx:122 |
| `/api/corpora/[id]/tb-analysis` | Corpus y nuevo estudio | Conservar · TbAnalysisRunPanel.tsx:167 |
| `/api/corpora/intake-suggestions` | Corpus y nuevo estudio | Conservar · NewStudyForm.tsx:579 |
| `/api/corpora/preview/sources/performance-upload` | Corpus y nuevo estudio | Conservar · NewStudyForm.tsx:2955 |
| `/api/corpora` | Corpus y nuevo estudio | Conservar · NewStudyForm.tsx:918 |
| `/api/corpora/source-preview` | Corpus y nuevo estudio | Conservar · NewStudyForm.tsx:682 |
| `/api/data-os/corpora/[id]/artifacts/[artifactId]/review` | Catálogo de corpus | Conservar · openapi.yaml:654 |
| `/api/data-os/corpora/[id]/brand-os` | Catálogo de corpus | Conservar · verify-data-os-readiness.ts:107–117 |
| `/api/data-os/corpora/[id]/catalog` | Catálogo de corpus | Conservar · verify-data-os-readiness.ts:107–117 |
| `/api/data-os/corpora/[id]/knowledge` | Catálogo de corpus | Conservar · verify-data-os-readiness.ts:107–117 |
| `/api/data-os/corpora/[id]/lineage` | Catálogo de corpus | Conservar · verify-data-os-readiness.ts:107–117 |
| `/api/data-os/corpora/[id]/readiness` | Catálogo de corpus | Conservar · verify-data-os-readiness.ts:107–117 |
| `/api/data-os/corpora/[id]/review-queue` | Catálogo de corpus | Conservar · verify-data-os-readiness.ts:107–117 |
| `/api/data-os/corpora/[id]/source-health` | Catálogo de corpus | Conservar · verify-data-os-readiness.ts:107–117 |
| `/api/data-os/corpora/[id]/sources` | Catálogo de corpus | Conservar · verify-data-os-readiness.ts:107–117 |
| `/api/data-os/corpora/[id]/tags` | Catálogo de corpus | Conservar · verify-data-os-readiness.ts:107–117 |
| `/api/data-os/corpora/[id]/taxonomies` | Catálogo de corpus | Conservar · verify-data-os-readiness.ts:107–117 |
| `/api/data-os/pulse/[outputId]/corpus` | Pulse con datos en vivo | Conservar · verify-data-os-readiness.ts:118–120, openapi.yaml:6386 |
| `/api/data-os/pulse/[outputId]/live` | Pulse con datos en vivo | Conservar · verify-data-os-readiness.ts:118–120, openapi.yaml:6386 |
| `/api/data-os/pulse/[outputId]/metrics` | Pulse con datos en vivo | Conservar · verify-data-os-readiness.ts:118–120, openapi.yaml:6386 |
| `/api/data-os/signal/[workspaceId]/acquisition-plan/readiness` | Plan de adquisición | Conservar · openapi.yaml:1446 |
| `/api/data-os/signal/[workspaceId]/acquisition-plan/slots/[slotKey]/retire` | Plan de adquisición | Conservar · openapi.yaml:1601 |
| `/api/data-os/signal/[workspaceId]/bootstrap` | Inicio del workspace | Conservar · openapi.yaml:259 |
| `/api/data-os/signal/[workspaceId]/governed-views/[viewKey]/promote` | Vistas publicadas | Conservar · GovernedViewsManager.tsx:22–31,73–74 |
| `/api/data-os/signal/[workspaceId]/governed-views/[viewKey]/withdraw` | Vistas publicadas | Conservar · GovernedViewsManager.tsx:22–31,73–74 |
| `/api/data-os/signal/[workspaceId]/governed-views` | Vistas publicadas | Conservar · GovernedViewsManager.tsx:22–31,73–74 |
| `/api/data-os/signal/[workspaceId]/populations/operational/shadow` | Comprobación de población | Conservar · openapi.yaml:1056 |
| `/api/data-os/signal/[workspaceId]/reports/triggers-barriers/runs/[analysisId]/review` | Revisión de informe | Conservar · openapi.yaml:535 |
| `/api/data-os/signal/[workspaceId]/semantic-context/corrections` | Contexto de marca | Conservar · openapi.yaml:2898 |
| `/api/data-os/signal/[workspaceId]/semantic-context/diff` | Contexto de marca | Conservar · openapi.yaml:2014 |
| `/api/data-os/signal/[workspaceId]/semantic-context/proposals/[runKey]/revalidate` | Contexto de marca | Conservar · openapi.yaml:2774 |
| `/api/data-os/signal/[workspaceId]/semantic-context/publish` | Contexto de marca | Conservar · openapi.yaml:2857 |
| `/api/data-os/signal/[workspaceId]/semantic-context/readiness` | Contexto de marca | Conservar · openapi.yaml:1907 |
| `/api/data-os/signal/[workspaceId]/semantic-review/assertions/[assertionId]/history` | Revisión semántica | Conservar · openapi.yaml:1354 |
| `/api/data-os/signal/[workspaceId]/semantic-review/assertions/[assertionId]/review` | Revisión semántica | Conservar · openapi.yaml:1306 |
| `/api/data-os/signal/[workspaceId]/semantic-review/assertions/[assertionId]/supersede` | Revisión semántica | Conservar · openapi.yaml:1333 |
| `/api/data-os/signal/[workspaceId]/semantic-review/assertions` | Revisión semántica | Conservar · openapi.yaml:1286 |
| `/api/data-os/signal/[workspaceId]/semantic-review/candidates` | Revisión semántica | Conservar · openapi.yaml:1262 |
| `/api/data-os/signal/[workspaceId]/semantic-review/resolve/preflight` | Revisión semántica | Conservar · openapi.yaml:1161 |
| `/api/data-os/signal/[workspaceId]/semantic-review/resolve/resume` | Revisión semántica | Conservar · openapi.yaml:1180 |
| `/api/data-os/signal/[workspaceId]/semantic-review/resolve` | Revisión semántica | Conservar · openapi.yaml:1098 |
| `/api/data-os/signal/[workspaceId]/semantic-review` | Revisión semántica | Conservar · openapi.yaml:1069 |
| `/api/data-os/signal/[workspaceId]/sources/[sourceId]/imports/[importBatchId]` | Importaciones | Conservar · WorkspaceSourcesManager.tsx:118,209,225 |
| `/api/data-os/signal/[workspaceId]/sources/[sourceId]/imports` | Importaciones | Conservar · openapi.yaml:1013 |
| `/api/data-os/signal/[workspaceId]/topic-discovery-review/draft` | Descubrimiento de tópicos | Conservar · openapi.yaml:1761 |
| `/api/data-os/signal/[workspaceId]/topic-discovery-review/exports/[kind]` | Descubrimiento de tópicos | Conservar · openapi.yaml:1826 |
| `/api/data-os/signal/[workspaceId]/topic-discovery-review/finalize` | Descubrimiento de tópicos | Conservar · openapi.yaml:1809 |
| `/api/data-os/signal/[workspaceId]/topic-discovery-review/history` | Descubrimiento de tópicos | Conservar · openapi.yaml:1838 |
| `/api/data-os/signal/[workspaceId]/topic-discovery-review/outliers` | Descubrimiento de tópicos | Conservar · openapi.yaml:1781 |
| `/api/data-os/signal/[workspaceId]/topic-discovery-review/proposals/[proposalKey]` | Descubrimiento de tópicos | Conservar · openapi.yaml:1747 |
| `/api/data-os/signal/[workspaceId]/topic-discovery-review/proposals` | Descubrimiento de tópicos | Conservar · openapi.yaml:1726 |
| `/api/data-os/signal/[workspaceId]/topic-discovery-review` | Descubrimiento de tópicos | Conservar · openapi.yaml:1714 |
| `/api/data-os/signal/[workspaceId]/topic-discovery-review/supersede` | Descubrimiento de tópicos | Conservar · openapi.yaml:1847 |
| `/api/data-os/signal/[workspaceId]/topic-evaluation/candidates/[candidateKey]/commands` | Validación de tópicos | Conservar · openapi.yaml:2704 |
| `/api/data-os/signal/[workspaceId]/topic-evaluation/full-evidence/candidates/[candidateKey]/commands` | Validación de tópicos | Conservar · openapi.yaml:2658 |
| `/api/data-os/signal/[workspaceId]/topic-evaluation/full-evidence/candidates/[candidateKey]/evidence` | Validación de tópicos | Conservar · openapi.yaml:2184 |
| `/api/data-os/signal/[workspaceId]/topic-evaluation/full-evidence/candidates/[candidateKey]` | Validación de tópicos | Conservar · openapi.yaml:2165 |
| `/api/data-os/signal/[workspaceId]/topic-evaluation/full-evidence/candidates/[candidateKey]/rule-draft` | Validación de tópicos | Conservar · openapi.yaml:2307 |
| `/api/data-os/signal/[workspaceId]/topic-evaluation/full-evidence/candidates/[candidateKey]/rule-draft/trial` | Validación de tópicos | Conservar · openapi.yaml:2397 |
| `/api/data-os/signal/[workspaceId]/topic-evaluation/full-evidence/candidates/[candidateKey]/rule-suggestions/[receiptId]/draft` | Validación de tópicos | Conservar · openapi.yaml:2274 |
| `/api/data-os/signal/[workspaceId]/topic-evaluation/full-evidence/candidates/[candidateKey]/rule-suggestions/execution` | Validación de tópicos | Conservar · openapi.yaml:2208 |
| `/api/data-os/signal/[workspaceId]/topic-evaluation/full-evidence/candidates/[candidateKey]/rule-suggestions` | Validación de tópicos | Conservar · openapi.yaml:2247 |
| `/api/data-os/signal/[workspaceId]/topic-evaluation/full-evidence/cohorts/[runKey]` | Validación de tópicos | Conservar · openapi.yaml:2445 |
| `/api/data-os/signal/[workspaceId]/topic-evaluation/full-evidence/cohorts/[runKey]/trial` | Validación de tópicos | Conservar · openapi.yaml:2589 |
| `/api/data-os/signal/[workspaceId]/topic-evaluation/full-evidence/evidence` | Validación de tópicos | Conservar · openapi.yaml:2121 |
| `/api/data-os/signal/[workspaceId]/topic-evaluation/full-evidence` | Validación de tópicos | Conservar · openapi.yaml:2096 |
| `/api/data-os/signal/[workspaceId]/topic-evaluation` | Validación de tópicos | Conservar · openapi.yaml:2060 |
| `/api/data-os/signal/[workspaceId]/topic-evaluation/successor` | Validación de tópicos | Conservar · openapi.yaml:2684 |
| `/api/data-os/signal/[workspaceId]/topics-narratives/profiles/[profileId]` | Taxonomía anterior | Retiro en #423 |
| `/api/data-os/signal/[workspaceId]/topics-narratives/profiles/[profileId]/tags/[tagId]` | Taxonomía anterior | Retiro en #423 |
| `/api/data-os/signal/[workspaceId]/topics-narratives/profiles` | Taxonomía anterior | Retiro en #423 |
| `/api/data-os/signal/[workspaceId]/topics/preparation/quote` | Preparación de tópicos | Conservar · TopicPreparationControls.tsx:38,138 |
| `/api/data-os/signal/[workspaceId]/topics/preparation` | Preparación de tópicos | Conservar · TopicPreparationControls.tsx:38,138 |
| `/api/data-os/signal/[workspaceId]/triggers-barriers/series` | Serie de estudios | Conservar · openapi.yaml:586 |
| `/api/jobs/[id]` | Trabajos | Conservar · TbAnalysisRunPanel.tsx:190 |
| `/api/pulse/[outputId]/chart/[dataRef]` | Pulse anterior | Retiro en #422 |
| `/api/pulse/[outputId]/corpus` | Pulse anterior | Conservar · pulse/[outputId]/page.tsx:268 y SignalCorpusExplorer.tsx:291 |
| `/api/pulse/[outputId]/moves` | Pulse anterior | Retiro en #422 |
| `/api/pulse/[outputId]/overview` | Pulse anterior | Retiro en #422 |
| `/api/pulse/[outputId]/signals/[signalId]` | Pulse anterior | Retiro en #422 |
| `/api/pulse/[outputId]/signals` | Pulse anterior | Retiro en #422 |
| `/api/readme/personalized-docs` | Documentación personalizada | Conservar · docs/api/public-api-readme.md:23 |
| `/api/signal-v2/[outputId]/brand-monitoring` | Signal V2 por informe | Retiro en #424 |
| `/api/signal-v2/[outputId]/facets` | Signal V2 por informe | Retiro en #424 |
| `/api/signal-v2/[outputId]/mentions` | Signal V2 por informe | Retiro en #424 |
| `/api/signal-v2/[outputId]/monthly-insights` | Signal V2 por informe | Conservar · SignalV2BrandMonitoring.tsx:908,939 |
| `/api/signal/[outputId]/chat` | Informes anteriores | Conservar · SignalCorpusChat.tsx:41 |
| `/api/signal/[outputId]/composer` | Informes anteriores | Conservar · SignalLiveComposer.tsx:379 |
| `/api/signal/[outputId]/corpus` | Informes anteriores | Conservar · SignalCorpusExplorer.tsx:291 y componentes de signal |
| `/api/signal/[outputId]/history` | Informes anteriores | Conservar · SignalHistoricalOverview.tsx:124 |
| `/api/signal/[outputId]/monthly-analysis` | Informes anteriores | Conservar · SignalMonthlyDataPanel.tsx:219 |
| `/api/signal/[outputId]/overview` | Informes anteriores | Conservar · SignalDashboardCharts.tsx:322 |
| `/api/signal/[outputId]/share` | Informes anteriores | Conservar · DeckRuntime.tsx:145 |
| `/api/themes/[id]` | Temas | Conservar · AdminEntityActions.tsx:207 |
| `/api/themes` | Temas | Conservar · NewStudyForm.tsx:2799 |

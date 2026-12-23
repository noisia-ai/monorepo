# Campos de Studio · inventario para R18

Corte `c8b4374a`. Sólo lectura. Encontré **76 candidatos** en 33 archivos. 69 sin regla específica detectable y 7 con estilo local, clases no resueltas o propiedades dinámicas. Las cifras cuentan sitios JSX, una vez por declaración. Una fila repetida por datos cuenta una vez.

Las cifras del corte son históricas. Las filas marcadas «Retirado en #675» ya no requieren trabajo de interfaz. Se conserva el lector de evidencia F063.

## Qué revisar primero

1. Cliente. Empezar por filtros y paginación de Menciones, los desplegables del estudio terminado y el mapa de escucha. Verificar sobre todo el foco de teclado, opciones activas y estados deshabilitados.
2. Equipo. Seguir por configuración de estudio, edición de Tópicos y propuestas del contexto de marca. Reutilizar los campos existentes antes de añadir variantes.
3. Herramientas de revisión, adquisición y preparación. En las pantallas anteriores, confirmar que la URL sigue en uso antes de invertir en cambios visuales.

## Sistema actual y cobertura

En `apps/studio/src/app/globals.css:1070–1076` se heredan fuente, cursor y foco. Eso solo deja el aspecto nativo. En `workspace-shell.css:1186` vive `.admin-button`, en 1420 `.admin-table` y en 1687–1715 `.admin-field` y `.admin-form-field` con controles descendientes, borde, radio, padding y altura. El segundo incluye textarea. Signal también usa reglas específicas en `app/signal-v2/signal-v2.css`. En `components/admin/WorkspaceSelect.tsx` ya hay WorkspaceSelect y WorkspaceSelectField, con opciones, búsqueda y estado deshabilitado. WorkspaceTimezoneField reutiliza ese selector. En `components/ui` hay iconos y StatusPill.

| Familia propuesta | Propiedades | Casos |
|---|---|---:|
| Disclosure · details y summary | summary, open, onToggle, children, disabledReason | 37 |
| Field · texto, área y selector existente | id, name, label, kind, value, options, onChange, hint, error, disabled | 17 |
| Choice · casilla y radio | id, name, type, label, checked, onChange, disabled | 13 |
| Button · admin-button | type, variant, icon, children, busy, disabled, onClick | 9 |

Las primeras 4 familias cubren 76 de 76 (100.0%). Es el mínimo entre estas familias, por número de sitios. Mantener semántica nativa, etiqueta accesible, descripción de error y foco visible. Usar en-US y es-MX.

## Cómo leer las tablas

Analicé 1158 aperturas JSX de producción con el AST de TypeScript en `apps/studio/src`. Excluí pruebas. Separé checkbox y radio de input. Contrasté las clases de la etiqueta y las de sus ancestros con selectores de las seis hojas de Studio usando PostCSS. Una regla cosmética o de caja en una clase se considera señal, sin garantizar que se aplique. No conté como prueba de estilo las reglas generales del navegador. Los selectores compuestos, condiciones, portales y componentes que reenvían propiedades requieren inspección visual. Una casilla puede seguir siendo nativa aunque el contenedor tenga estilo. No se abrió ningún ambiente.

| Control | Total | Sin regla o por revisar |
|---|---:|---:|
| button | 734 | 9 |
| checkbox | 45 | 12 |
| details | 41 | 18 |
| input | 155 | 4 |
| radio | 3 | 1 |
| select | 62 | 8 |
| summary | 41 | 19 |
| table | 24 | 0 |
| textarea | 53 | 5 |

ancestro × 276, clase × 795, oculto × 11, revisar × 7, sin regla × 69.

Cada P representa una página y sus layouts. Cada F representa un archivo. Se siguieron imports estáticos y dinámicos con ruta literal. Un componente condicional puede figurar en varias páginas. Por eso las columnas de páginas no se suman. El detalle por F permite ubicar todos los campos compartidos sin repetir líneas por cada URL. Las rutas son patrones de Next, incluidos accesos anteriores y redirects.

## Pantallas

| ID | Ruta | Sitios | Candidatos | Desglose de candidatos | Archivos con candidatos |
|---|---|---:|---:|---|---|
| P01 | `/brands` | 11 | 1 | button × 1 | F134 |
| P02 | `/brands/[slug]` | 12 | 1 | button × 1 | F134 |
| P03 | `/brands/[slug]/access` | 19 | 1 | button × 1 | F134 |
| P04 | `/brands/[slug]/briefs` | 14 | 1 | button × 1 | F134 |
| P05 | `/brands/[slug]/briefs/[engagementId]` | 31 | 6 | button × 1, checkbox × 5 | F084, F134 |
| P06 | `/brands/[slug]/deliverables` | 144 | 8 | button × 5, details × 2, summary × 1 | F104, F105, F106, F112, F134 |
| P07 | `/brands/[slug]/deliverables/manage` | 29 | 2 | button × 1, checkbox × 1 | F025, F134 |
| P08 | `/brands/[slug]/knowledge` | 144 | 8 | button × 5, details × 2, summary × 1 | F104, F105, F106, F112, F134 |
| P09 | `/brands/[slug]/knowledge/mentions` | 144 | 8 | button × 5, details × 2, summary × 1 | F104, F105, F106, F112, F134 |
| P10 | `/brands/[slug]/knowledge/setup` | 233 | 27 | button × 1, details × 7, input × 1, select × 6, summary × 7, textarea × 5 | F050, F051, F053, F054, F060, F062, F071, F072, F073, F134 |
| P11 | `/brands/[slug]/knowledge/topics` | 144 | 8 | button × 5, details × 2, summary × 1 | F104, F105, F106, F112, F134 |
| P12 | `/brands/[slug]/settings` | 20 | 2 | button × 1, select × 1 | F056, F134 |
| P13 | `/brands/[slug]/settings/brand-context` | 171 | 8 | button × 1, checkbox × 6, details × 1 | F038, F059, F086, F134 |
| P14 | `/brands/[slug]/sources` | 138 | 9 | button × 1, details × 3, summary × 5 | F012, F018, F020, F021, F029, F134 |
| P15 | `/brands/[slug]/sources/mentions` | 91 | 5 | button × 5 | F104, F112, F134 |
| P16 | `/clients` | 11 | 1 | button × 1 | F134 |
| P17 | `/clients/[org]` | 11 | 1 | button × 1 | F134 |
| P18 | `/new/brand` | 68 | 4 | button × 1, checkbox × 3 | F038, F086, F134 |
| P19 | `/settings` | 15 | 1 | button × 1 | F134 |
| P20 | `/team` | 46 | 1 | button × 1 | F134 |
| P21 | `/` | 0 | 0 | — | — |
| P22 | `/login` | 0 | 0 | — | — |
| P23 | `/portal` | 0 | 0 | — | — |
| P24 | `/pulse/[outputId]` | 33 | 0 | — | — |
| P25 | `/pulse/[outputId]/deck` | 12 | 0 | — | — |
| P26 | `/signal` | 4 | 0 | — | — |
| P27 | `/signal-v2/[outputId]` | 144 | 8 | button × 5, details × 2, summary × 1 | F104, F105, F106, F112, F134 |
| P28 | `/signal/[outputId]` | 205 | 8 | button × 5, details × 2, summary × 1 | F104, F105, F106, F112, F134 |
| P29 | `/signal/[outputId]/deck` | 12 | 0 | — | — |
| P30 | `/signal/[outputId]/manage/brand-os` | 86 | 4 | button × 1, checkbox × 3 | F038, F086, F134 |
| P31 | `/signal/[outputId]/manage/data` | 112 | 7 | button × 1, details × 3, summary × 3 | F012, F021, F029, F134 |
| P32 | `/signal/[outputId]/manage/topics` | 232 | 27 | button × 1, details × 7, input × 1, select × 6, summary × 7, textarea × 5 | F050, F051, F053, F054, F060, F062, F071, F072, F073, F134 |
| P33 | `/signal/[outputId]/mentions` | 144 | 8 | button × 5, details × 2, summary × 1 | F104, F105, F106, F112, F134 |
| P34 | `/signal/[outputId]/reports/triggers-barriers` | 144 | 8 | button × 5, details × 2, summary × 1 | F104, F105, F106, F112, F134 |
| P35 | `/signal/[outputId]/settings` | 144 | 8 | button × 5, details × 2, summary × 1 | F104, F105, F106, F112, F134 |
| P36 | `/signal/[outputId]/topics-narratives` | 144 | 8 | button × 5, details × 2, summary × 1 | F104, F105, F106, F112, F134 |
| P37 | `/signal/brands/new` | 56 | 4 | button × 1, checkbox × 3 | F038, F086, F134 |
| P38 | `/studio` | 21 | 1 | button × 1 | F134 |
| P39 | `/studio/brands` | 26 | 1 | button × 1 | F134 |
| P40 | `/studio/brands/[id]` | 19 | 1 | button × 1 | F134 |
| P41 | `/studio/brands/[id]/brand-os` | 174 | 8 | button × 1, checkbox × 6, details × 1 | F038, F059, F086, F134 |
| P42 | `/studio/brands/[id]/data` | 141 | 9 | button × 1, details × 3, summary × 5 | F012, F018, F020, F021, F029, F134 |
| P43 | `/studio/brands/[id]/data/discovery-review` | 39 | 3 | button × 1, radio × 1, select × 1 | F026, F134 |
| P44 | `/studio/brands/[id]/data/governed-views` | 24 | 3 | button × 1, details × 1, summary × 1 | F019, F134 |
| P45 | `/studio/brands/[id]/data/mentions` | 98 | 5 | button × 5 | F104, F112, F134 |
| P46 | `/studio/brands/[id]/data/review` | 94 | 7 | button × 7 | F022, F112, F134 |
| P47 | `/studio/brands/[id]/edit` | 18 | 1 | button × 1 | F134 |
| P48 | `/studio/brands/[id]/reports` | 32 | 2 | button × 1, checkbox × 1 | F025, F134 |
| P49 | `/studio/brands/[id]/reports/runs/[analysisId]` | 38 | 1 | button × 1 | F134 |
| P50 | `/studio/brands/[id]/settings` | 27 | 2 | button × 1, select × 1 | F056, F134 |
| P51 | `/studio/brands/[id]/topics` | 240 | 27 | button × 1, details × 7, input × 1, select × 6, summary × 7, textarea × 5 | F050, F051, F053, F054, F060, F062, F071, F072, F073, F134 |
| P52 | `/studio/brands/new` | 60 | 4 | button × 1, checkbox × 3 | F038, F086, F134 |
| P53 | `/studio/corpora/[id]/analysis` | 18 | 1 | button × 1 | F134 |
| P54 | `/studio/corpora/[id]/analysis/[analysisId]` | 38 | 1 | button × 1 | F134 |
| P55 | `/studio/corpora/[id]/engine` | 88 | 1 | button × 1 | F134 |
| P56 | `/studio/corpora/[id]/import` | 18 | 1 | button × 1 | F134 |
| P57 | `/studio/corpora/[id]/mentions` | 45 | 1 | button × 1 | F134 |
| P58 | `/studio/corpora/new` | 93 | 6 | button × 1, checkbox × 3, input × 2 | F038, F083, F086, F134 |
| P59 | `/studio/data` | 22 | 1 | button × 1 | F134 |
| P60 | `/studio/reports` | 22 | 1 | button × 1 | F134 |
| P61 | `/studio/settings` | 18 | 1 | button × 1 | F134 |
| P62 | `/studio/team` | 49 | 1 | button × 1 | F134 |
| P63 | `/studio/themes` | 22 | 1 | button × 1 | F134 |
| P64 | `/studio/themes/[id]` | 23 | 1 | button × 1 | F134 |
| P65 | `/unauthorized` | 0 | 0 | — | — |

## Ubicaciones para revisión

Rutas relativas a `apps/studio/src/`. El guion indica que no se encontró una página por imports literales.

| ID | Archivo y líneas | Control | Veces | Señal | Pantallas |
|---|---|---|---:|---|---|
| F012 | `components/admin/AcquisitionPlanManager.tsx:1036` | details | 1 | sin regla | P14, P31, P42 |
| F012 | `components/admin/AcquisitionPlanManager.tsx:1036` | summary | 1 | sin regla | P14, P31, P42 |
| F018 | `components/admin/GovernancePreparationManager.tsx:180` | summary | 1 | sin regla | P14, P42 |
| F019 | `components/admin/GovernedViewsManager.tsx:69` | details | 1 | sin regla | P44 |
| F019 | `components/admin/GovernedViewsManager.tsx:69` | summary | 1 | sin regla | P44 |
| F020 | `components/admin/LazyGovernancePreparation.tsx:50` | summary | 1 | sin regla | P14, P42 |
| F021 | `components/admin/SelfServiceImportManager.tsx:111` | details | 1 | sin regla | P14, P31, P42 |
| F021 | `components/admin/SelfServiceImportManager.tsx:111` | summary | 1 | sin regla | P14, P31, P42 |
| F022 | `components/admin/SemanticReviewQueue.tsx:784, 786, 1121, 1126` | button | 4 | sin regla | P46 |
| F025 | `components/admin/StrategicReportLauncher.tsx:262` | checkbox | 1 | sin regla | P07, P48 |
| F026 | `components/admin/TopicDiscoveryReviewWorkbench.tsx:457` | radio | 1 | sin regla | P43 |
| F026 | `components/admin/TopicDiscoveryReviewWorkbench.tsx:465` | select | 1 | sin regla | P43 |
| F029 | `components/admin/WorkspaceCorpusReadinessPanel.tsx:91` | details | 1 | sin regla | P14, P31, P42 |
| F029 | `components/admin/WorkspaceCorpusReadinessPanel.tsx:92` | summary | 1 | sin regla | P14, P31, P42 |
| F038 | `components/brands/BrandOsForm.tsx:417` | checkbox | 1 | sin regla | P13, P18, P30, P37, P41, P52, P58 |
| F039 | `components/brands/BrandTopicEvaluationPanels.tsx:15` · Retirado en #675 | summary | 1 | sin regla | — |
| F050 | `components/brands/LabelingLexiconSuggestions.tsx:19` | details | 1 | sin regla | P10, P32, P51 |
| F050 | `components/brands/LabelingLexiconSuggestions.tsx:20` | summary | 1 | sin regla | P10, P32, P51 |
| F051 | `components/brands/LabelingStudySettings.tsx:78` | details | 1 | sin regla | P10, P32, P51 |
| F051 | `components/brands/LabelingStudySettings.tsx:79` | select | 1 | sin regla | P10, P32, P51 |
| F051 | `components/brands/LabelingStudySettings.tsx:78` | summary | 1 | sin regla | P10, P32, P51 |
| F051 | `components/brands/LabelingStudySettings.tsx:51, 68` | textarea | 2 | sin regla | P10, P32, P51 |
| F053 | `components/brands/ListeningQuestions.tsx:110` | select | 1 | sin regla | P10, P32, P51 |
| F053 | `components/brands/ListeningQuestions.tsx:109` | textarea | 1 | sin regla | P10, P32, P51 |
| F054 | `components/brands/MfpDiscoveryAdoption.tsx:35` | select | 1 | sin regla | P10, P32, P51 |
| F056 | `components/brands/MfpMembershipConfiguration.tsx:13` | select | 1 | sin regla | P12, P50 |
| F059 | `components/brands/SemanticContextReviewWorkbench.tsx:899, 1064, 1099` | checkbox | 3 | sin regla | P13, P41 |
| F059 | `components/brands/SemanticContextReviewWorkbench.tsx:694` | details | 1 | revisar | P13, P41 |
| F060 | `components/brands/Studies.tsx:232` | details | 1 | sin regla | P10, P32, P51 |
| F060 | `components/brands/Studies.tsx:135` | input | 1 | sin regla | P10, P32, P51 |
| F060 | `components/brands/Studies.tsx:174, 180` | select | 2 | sin regla | P10, P32, P51 |
| F060 | `components/brands/Studies.tsx:232` | summary | 1 | sin regla | P10, P32, P51 |
| F060 | `components/brands/Studies.tsx:137` | textarea | 1 | sin regla | P10, P32, P51 |
| F062 | `components/brands/StudyStance.tsx:24` | select | 1 | sin regla | P10, P32, P51 |
| F065 | `components/brands/TopicCandidateRuleDraft.tsx:256` · Retirado en #675 | details | 1 | sin regla | — |
| F065 | `components/brands/TopicCandidateRuleDraft.tsx:256` · Retirado en #675 | summary | 1 | sin regla | — |
| F067 | `components/brands/TopicPreparationControls.tsx:232` · Retirado en #675 | details | 1 | sin regla | — |
| F067 | `components/brands/TopicPreparationControls.tsx:234` · Retirado en #675 | input | 1 | sin regla | — |
| F067 | `components/brands/TopicPreparationControls.tsx:232` · Retirado en #675 | summary | 1 | sin regla | — |
| F068 | `components/brands/TopicRuleCohortManager.tsx:157` · Retirado en #675 | details | 1 | revisar | — |
| F068 | `components/brands/TopicRuleCohortManager.tsx:186` · Retirado en #675 | details | 1 | sin regla | — |
| F068 | `components/brands/TopicRuleCohortManager.tsx:157, 186` · Retirado en #675 | summary | 2 | sin regla | — |
| F071 | `components/brands/TopicsManager.tsx:444, 648` | details | 2 | sin regla | P10, P32, P51 |
| F071 | `components/brands/TopicsManager.tsx:445, 648` | summary | 2 | sin regla | P10, P32, P51 |
| F071 | `components/brands/TopicsManager.tsx:634` | textarea | 1 | sin regla | P10, P32, P51 |
| F072 | `components/brands/WorkspaceAnalysisControls.tsx:190` | details | 1 | sin regla | P10, P32, P51 |
| F072 | `components/brands/WorkspaceAnalysisControls.tsx:190` | summary | 1 | sin regla | P10, P32, P51 |
| F073 | `components/brands/WorkspaceIncrementalEditorialControls.tsx:158` | details | 1 | revisar | P10, P32, P51 |
| F073 | `components/brands/WorkspaceIncrementalEditorialControls.tsx:159` | summary | 1 | sin regla | P10, P32, P51 |
| F083 | `components/corpus/NewStudyForm.tsx:1489, 2479` | input | 2 | revisar | P58 |
| F084 | `components/engagements/BrandOsProposal.tsx:175, 188, 212, 225, 237` | checkbox | 5 | sin regla | P05 |
| F086 | `components/engagements/CallIntake.tsx:332, 345` | checkbox | 2 | sin regla | P13, P18, P30, P37, P41, P52, P58 |
| F104 | `components/signal-v2/SignalFilterControls.tsx:309, 313` | button | 2 | sin regla | P06, P08, P09, P11, P15, P27, P28, P33, P34, P35, P36, P45 |
| F105 | `components/signal-v2/SignalFinishedStudies.tsx:73` | details | 1 | sin regla | P06, P08, P09, P11, P27, P28, P33, P34, P35, P36 |
| F105 | `components/signal-v2/SignalFinishedStudies.tsx:74` | summary | 1 | sin regla | P06, P08, P09, P11, P27, P28, P33, P34, P35, P36 |
| F106 | `components/signal-v2/SignalListeningMap.tsx:36` | details | 1 | revisar | P06, P08, P09, P11, P27, P28, P33, P34, P35, P36 |
| F112 | `components/signal-v2/SignalV2Mentions.tsx:474, 477` | button | 2 | sin regla | P06, P08, P09, P11, P15, P27, P28, P33, P34, P35, P36, P45, P46 |
| F134 | `components/workspace/WorkspaceShell.tsx:272` | button | 1 | revisar | P01, P02, P03, P04, P05, P06, P07, P08, P09, P10, P11, P12, P13, P14, P15, P16, P17, P18, P19, P20, P27, P28, P30, P31, P32, P33, P34, P35, P36, P37, P38, P39, P40, P41, P42, P43, P44, P45, P46, P47, P48, P49, P50, P51, P52, P53, P54, P55, P56, P57, P58, P59, P60, P61, P62, P63, P64 |

## Control de cobertura

Lista de todas las declaraciones incluidas, también las ocultas y las que tienen señal de estilo. Cada número es una línea.

| ID | Archivo | Total | Control y líneas |
|---|---|---:|---|
| F001 | `app/signal/[outputId]/page.tsx` | 3 | button 295, 1537, 1538 |
| F002 | `app/studio/brands/[id]/brand-os/page.tsx` | 3 | details 82 · summary 83 · table 97 |
| F003 | `app/studio/brands/[id]/page.tsx` | 1 | table 104 |
| F004 | `app/studio/brands/page.tsx` | 1 | table 103 |
| F005 | `app/studio/corpora/[id]/analysis/[analysisId]/page.tsx` | 4 | details 239, 309 · summary 240, 310 |
| F006 | `app/studio/data/page.tsx` | 4 | button 63 · input 60, 62 · table 66 |
| F007 | `app/studio/error.tsx` | 1 | button 23 |
| F008 | `app/studio/reports/page.tsx` | 4 | button 59 · input 56, 58 · table 62 |
| F009 | `app/studio/themes/[id]/page.tsx` | 1 | table 81 |
| F010 | `app/studio/themes/page.tsx` | 1 | table 92 |
| F011 | `components/access/BrandAccessManager.tsx` | 8 | button 85, 89, 92, 139, 169, 180 · input 157 · select 162 |
| F012 | `components/admin/AcquisitionPlanManager.tsx` | 73 | button 814, 817, 818, 819, 822, 825, 834, 854, 867, 879, 900, 901, 902, 903, 909, 913, 925, 929, 929, 941, 943, 947, 947, 947, 947, 991, 1003, 1009, 1017, 1039, 1049, 1049, 1050 · checkbox 966, 983, 984, 989, 1035 · details 1004, 1036 · input 913, 924, 985, 985, 986, 1017, 1017, 1044, 1045, 1045 · radio 1037, 1040 · select 923, 943, 982, 987, 1006, 1017, 1017, 1034, 1038, 1041 · summary 1004, 1036 · textarea 941, 943, 980, 981, 1007, 1017, 1017, 1017, 1017 |
| F013 | `components/admin/AdminBrandFilters.tsx` | 3 | button 76 · input 47, 56 |
| F014 | `components/admin/AdminBrandMentionsManager.tsx` | 18 | button 665, 695, 698, 701, 704, 707, 759, 768, 780, 791, 800, 813, 821, 937, 941, 946, 950 · textarea 992 |
| F015 | `components/admin/AdminDashboard.tsx` | 3 | button 37, 168 · table 140 |
| F016 | `components/admin/AdminMentionOperatorPanel.tsx` | 8 | details 353, 394, 424, 500 · summary 354, 395, 425, 501 |
| F017 | `components/admin/AdminThemeFilters.tsx` | 3 | button 78 · input 48, 57 |
| F018 | `components/admin/GovernancePreparationManager.tsx` | 27 | button 157, 170, 234, 235, 346, 378, 379, 383 · details 179 · input 252, 253, 254, 274, 325, 326, 353, 354 · select 255, 272, 273, 275, 291, 311, 324 · summary 180 · table 148 · textarea 360 |
| F019 | `components/admin/GovernedViewsManager.tsx` | 6 | button 72, 73, 74 · details 69 · summary 69 · table 59 |
| F020 | `components/admin/LazyGovernancePreparation.tsx` | 3 | button 53 · details 47 · summary 50 |
| F021 | `components/admin/SelfServiceImportManager.tsx` | 11 | button 103, 113, 114, 117, 118, 119 · details 111 · input 109, 110, 111 · summary 111 |
| F022 | `components/admin/SemanticReviewQueue.tsx` | 30 | button 625, 635, 671, 696, 708, 729, 784, 786, 915, 923, 955, 1121, 1126, 1146, 1166, 1238, 1276, 1348, 1349, 1352, 1353, 1406, 1421, 1422 · checkbox 1036 · input 843, 853, 941, 1412 · textarea 1417 |
| F023 | `components/admin/StrategicAuthorityManager.tsx` | 2 | button 52, 53 |
| F024 | `components/admin/StrategicReleaseManager.tsx` | 2 | button 61 · table 55 |
| F025 | `components/admin/StrategicReportLauncher.tsx` | 10 | button 166, 176, 423 · checkbox 262 · input 237, 238, 239, 259 · textarea 257, 258 |
| F026 | `components/admin/TopicDiscoveryReviewWorkbench.tsx` | 21 | button 359, 383, 383, 395, 407, 433, 440, 440, 447, 453, 457 · details 446 · input 389 · radio 457 · select 423, 461, 465 · summary 446 · table 401 · textarea 447, 453 |
| F027 | `components/admin/WorkspaceCorpusEmbeddingsControls.tsx` | 4 | button 336, 338, 340, 344 |
| F028 | `components/admin/WorkspaceCorpusPreparationPanel.tsx` | 2 | button 191, 194 |
| F029 | `components/admin/WorkspaceCorpusReadinessPanel.tsx` | 3 | button 73 · details 91 · summary 92 |
| F030 | `components/admin/WorkspaceSelect.tsx` | 4 | button 183, 214 · input 182, 205 |
| F031 | `components/admin/WorkspaceSourcesManager.tsx` | 14 | button 269, 277, 304, 305, 339, 378, 402, 402, 407 · input 331, 332, 360 · table 281, 395 |
| F032 | `components/analysis/ApproveAnalysisButton.tsx` | 3 | button 92, 117, 120 |
| F033 | `components/analysis/SignalComposer.tsx` | 8 | button 212, 262, 266 · checkbox 188, 224 · input 174, 178 · textarea 182 |
| F034 | `components/analysis/SignalPulseReviewComposer.tsx` | 5 | button 116, 119 · input 93, 97 · textarea 101 |
| F035 | `components/analysis/TbAnalysisRunPanel.tsx` | 3 | button 246, 281 · checkbox 321 |
| F036 | `components/brands/AdminEntityActions.tsx` | 4 | button 41, 99, 160, 227 |
| F037 | `components/brands/BrandEditForm.tsx` | 10 | button 199, 261, 362, 367 · input 211, 216, 230, 243, 252, 277 |
| F038 | `components/brands/BrandOsForm.tsx` | 29 | button 61, 461, 568, 588, 639, 714, 752, 753, 869, 891, 909, 1051, 1071, 1088, 1224 · checkbox 417 · input 368, 373, 382, 386, 562, 847, 1022, 1032, 1173, 1184 · textarea 647, 699, 722 |
| F039 | `components/brands/BrandTopicEvaluationPanels.tsx` · Retirado en #675 | 2 | details 14 · summary 15 |
| F040 | `components/brands/ClassicProcessingPolicyCompletion.tsx` | 1 | button 21 |
| F041 | `components/brands/ClientBrandContextProcessingQuote.tsx` | 2 | button 323, 346 |
| F042 | `components/brands/ClientCorpusPreparationStep.tsx` | 2 | button 227, 231 |
| F043 | `components/brands/ClientProcessingJourney.tsx` | 1 | button 79 |
| F044 | `components/brands/CompetitorManager.tsx` | 4 | button 146, 168, 184 · textarea 160 |
| F045 | `components/brands/DefinedInterestDecisionControls.tsx` | 4 | button 209, 211, 213, 216 |
| F046 | `components/brands/DefinedInterestSignalControls.tsx` | 3 | button 121, 123, 125 |
| F047 | `components/brands/FullEvidenceTopicCandidateManager.tsx` · Retirado en #675 | 9 | button 97, 148, 150, 151, 153 · input 121 · textarea 124, 127, 130 |
| F048 | `components/brands/FullEvidenceTopicEvaluationStatus.tsx` · Retirado en #675 | 2 | button 57, 74 |
| F049 | `components/brands/KnowledgeBaseManager.tsx` | 14 | button 125, 161, 202, 205 · details 135, 173 · input 145, 186, 190 · select 191 · summary 137, 174 · textarea 158, 199 |
| F050 | `components/brands/LabelingLexiconSuggestions.tsx` | 6 | button 42, 50, 52, 55 · details 19 · summary 20 |
| F051 | `components/brands/LabelingStudySettings.tsx` | 14 | button 43, 71, 74, 90 · checkbox 64 · details 78 · input 48, 57, 66, 86 · select 79 · summary 78 · textarea 51, 68 |
| F052 | `components/brands/ListeningCycle.tsx` | 3 | button 38, 47, 49 |
| F053 | `components/brands/ListeningQuestions.tsx` | 14 | button 103, 116, 120, 122, 126, 128, 140, 149 · checkbox 112 · input 114, 115 · select 110 · table 142 · textarea 109 |
| F054 | `components/brands/MfpDiscoveryAdoption.tsx` | 4 | button 29, 38, 43 · select 35 |
| F055 | `components/brands/MfpFacetWorkspace.tsx` | 23 | button 78, 104, 105, 106, 108, 114, 119, 121, 135, 153, 157, 158, 159 · checkbox 123, 126, 144 · input 152 · select 115, 117, 142, 146, 149, 150 |
| F056 | `components/brands/MfpMembershipConfiguration.tsx` | 4 | button 11, 19 · checkbox 17 · select 13 |
| F057 | `components/brands/MfpMembershipControls.tsx` | 16 | button 32, 43, 45, 47, 50, 63, 68, 75, 76, 79, 80, 97 · checkbox 56, 65, 71 · select 61 |
| F058 | `components/brands/SemanticContextPackManager.tsx` | 16 | button 431, 432, 433, 440, 441, 453, 455, 468, 479, 479, 509 · checkbox 479 · details 454, 467 · summary 454, 467 |
| F059 | `components/brands/SemanticContextReviewWorkbench.tsx` | 65 | button 684, 725, 731, 732, 733, 734, 747, 756, 758, 809, 933, 933, 933, 933, 933, 933, 933, 933, 991, 997, 999, 1000, 1017, 1017, 1083, 1085, 1102, 1103, 1113, 1113, 1123, 1126, 1126, 1139 · checkbox 744, 899, 1064, 1099 · details 694 · input 691, 877, 886, 970, 972, 974, 980, 1022, 1022, 1022, 1022, 1126, 1126, 1126 · select 801, 885, 964, 976, 1022, 1032, 1043, 1053, 1059, 1125 · summary 695 · textarea 1043 |
| F060 | `components/brands/Studies.tsx` | 17 | button 50, 141, 161, 193, 240 · checkbox 230 · details 232 · input 135, 186, 188 · select 174, 180 · summary 232 · table 143, 222, 226 · textarea 137 |
| F061 | `components/brands/StudyLabelingControls.tsx` | 7 | button 68, 84, 95, 101, 109, 120, 123 |
| F062 | `components/brands/StudyStance.tsx` | 1 | select 24 |
| F063 | `components/brands/TopicCandidateEvidence.tsx` | 3 | button 14, 30, 33 |
| F064 | `components/brands/TopicCandidateRefinementSuggestion.tsx` · Retirado en #675 | 5 | button 19, 36, 38 · details 26 · summary 26 |
| F065 | `components/brands/TopicCandidateRuleDraft.tsx` · Retirado en #675 | 15 | button 194, 209, 220, 221, 222, 223, 274, 276, 278, 279 · checkbox 263 · details 256 · summary 256 · textarea 252, 258 |
| F066 | `components/brands/TopicEvaluationManager.tsx` · Retirado en #675 | 15 | button 90, 92, 98, 113, 119, 137, 150, 152, 152, 154 · checkbox 133 · input 143 · textarea 144, 145, 146 |
| F067 | `components/brands/TopicPreparationControls.tsx` · Retirado en #675 | 7 | button 243, 245, 248, 250 · details 232 · input 234 · summary 232 |
| F068 | `components/brands/TopicRuleCohortManager.tsx` · Retirado en #675 | 14 | button 150, 156, 160, 165, 170, 172, 173, 174 · checkbox 148 · details 157, 186 · summary 157, 186 · table 182 |
| F069 | `components/brands/TopicRuleSuggestionExecution.tsx` · Retirado en #675 | 3 | button 78, 83, 84 |
| F070 | `components/brands/TopicSignalControls.tsx` | 2 | button 153, 157 |
| F071 | `components/brands/TopicsManager.tsx` | 35 | button 330, 384, 401, 432, 437, 458, 509, 511, 512, 515, 518, 521, 525, 527, 531, 533, 604, 610, 620, 622 · checkbox 498 · details 444, 476, 497, 648 · input 399, 493 · select 451, 495 · summary 445, 477, 497, 648 · textarea 494, 634 |
| F072 | `components/brands/WorkspaceAnalysisControls.tsx` | 10 | button 122, 205, 207, 209, 211, 213, 216 · details 190 · input 192 · summary 190 |
| F073 | `components/brands/WorkspaceIncrementalEditorialControls.tsx` | 8 | button 110, 128, 137, 144, 150, 157 · details 158 · summary 159 |
| F074 | `components/brands/WorkspaceInterpretationAdmissionControls.tsx` | 3 | button 52, 57 · input 47 |
| F075 | `components/brands/WorkspaceTopicAtomicCensus.tsx` | 5 | button 48, 56, 80, 82 · input 54 |
| F076 | `components/brands/WorkspaceTopicAtomicMembers.tsx` | 3 | button 46, 59, 61 |
| F077 | `components/brands/WorkspaceTopicConsolidationActivationCard.tsx` | 11 | button 106, 116, 118, 135, 137, 139, 144 · checkbox 87, 97 · input 111 · textarea 113 |
| F078 | `components/brands/WorkspaceTopicConsolidationCard.tsx` | 1 | button 97 |
| F079 | `components/brands/WorkspaceTopicEditorialCard.tsx` | 10 | button 101, 102, 103, 104, 105, 268, 287, 293 · checkbox 55, 285 |
| F080 | `components/brands/WorkspaceTopicEditorialOutcomes.tsx` | 5 | button 124, 137, 167, 168, 169 |
| F081 | `components/brands/WorkspaceTopicLegacyEditorialOutcomes.tsx` | 5 | button 108, 124, 147, 148, 149 |
| F082 | `components/corpus/CsvUploadForm.tsx` | 3 | button 83 · input 77, 81 |
| F083 | `components/corpus/NewStudyForm.tsx` | 33 | button 1015, 1033, 1040, 1052, 1060, 1136, 1144, 1243, 1416, 1485, 1511, 1653, 1657, 1677, 1682, 1686, 1745, 1975, 2042, 2043, 2350, 2476, 2496, 2522 · details 2121 · input 1410, 1489, 1970, 1997, 2168, 2479 · summary 2122 · textarea 2219 |
| F084 | `components/engagements/BrandOsProposal.tsx` | 10 | button 147, 152, 156, 268 · checkbox 175, 188, 212, 225, 237 · input 201 |
| F085 | `components/engagements/BriefEditor.tsx` | 10 | button 174, 205, 208, 211, 220 · input 125, 151, 161, 195 · textarea 148 |
| F086 | `components/engagements/CallIntake.tsx` | 13 | button 264, 281, 300, 302, 307, 311, 360 · checkbox 332, 345 · input 256, 273 · select 249 · textarea 279 |
| F087 | `components/engagements/NewEngagementForm.tsx` | 3 | button 51 · input 45 · select 39 |
| F088 | `components/engine/CopyQueryButton.tsx` | 2 | button 27, 37 |
| F089 | `components/engine/CorpusMaintenancePanel.tsx` | 16 | button 130, 268, 280, 318, 346, 435, 443, 446, 570, 591, 670, 716, 732, 927 · input 562 · textarea 307 |
| F090 | `components/engine/DataOsReadinessPanel.tsx` | 2 | details 36 · summary 37 |
| F091 | `components/engine/EngineMethodologyBetaPanel.tsx` | 10 | button 321, 325, 395, 416, 424, 497, 500 · input 486, 490 · textarea 494 |
| F092 | `components/engine/EngineWizard.tsx` | 37 | button 728, 857, 1228, 1277, 1305, 1306, 1533, 1589, 1850, 2213, 2227, 2244, 2343, 2371, 2383, 2485, 2768, 2783, 2828, 2838, 2898, 2939, 2947 · checkbox 1273 · details 2072, 2515 · input 1253, 1576, 1600 · summary 2073, 2516 · textarea 1257, 1261, 1265, 1269, 2357, 2819 |
| F093 | `components/filters/ReportFilterPanel.tsx` | 21 | button 133, 140, 146, 235, 253, 264, 293, 297, 301, 371, 384, 391, 394, 405, 421, 444, 465, 468, 471, 517 · input 160 |
| F094 | `components/mentions/MentionResourcePrimitives.tsx` | 14 | button 92, 139, 155, 241, 284, 331, 375, 407, 590, 603, 621, 624 · input 84 · table 368 |
| F095 | `components/mentions/MentionsBrowser.tsx` | 6 | button 170, 302, 310 · checkbox 162, 212 · input 292 |
| F096 | `components/onboarding/OnboardingConversation.tsx` | 10 | button 88, 89, 108, 196, 268, 269, 277, 282 · input 142 · textarea 139 |
| F097 | `components/onboarding/OnboardingEntry.tsx` | 1 | button 35 |
| F098 | `components/signal-v2/MonthlyInsightCarousel.tsx` | 3 | button 179, 238, 269 |
| F099 | `components/signal-v2/NativeMonitoringInsightControls.tsx` | 4 | button 17, 24, 27, 30 |
| F100 | `components/signal-v2/SignalAnalyticsFilter.tsx` | 15 | button 254, 307, 328, 337, 346, 355, 405, 433, 436, 450, 532, 535, 772, 793 · input 730 |
| F101 | `components/signal-v2/SignalConsumerEvidence.tsx` | 1 | button 71 |
| F102 | `components/signal-v2/SignalDataScopeFilter.tsx` | 2 | button 65, 92 |
| F103 | `components/signal-v2/SignalEvidenceDrawer.tsx` | 2 | button 109, 131 |
| F104 | `components/signal-v2/SignalFilterControls.tsx` | 8 | button 309, 313, 342, 356, 386, 451 · input 335, 441 |
| F105 | `components/signal-v2/SignalFinishedStudies.tsx` | 3 | button 64 · details 73 · summary 74 |
| F106 | `components/signal-v2/SignalListeningMap.tsx` | 13 | button 201, 208, 220, 227, 229, 237, 238 · checkbox 191 · details 36 · input 196 · select 225 · summary 36 · table 199 |
| F107 | `components/signal-v2/SignalListeningMetrics.tsx` | 4 | select 73 · table 79, 83, 87 |
| F108 | `components/signal-v2/SignalMentionAttributeFilters.tsx` | 2 | select 48, 55 |
| F109 | `components/signal-v2/SignalMetricHelp.tsx` | 1 | button 126 |
| F110 | `components/signal-v2/SignalTopicsPrimitives.tsx` | 2 | button 40, 70 |
| F111 | `components/signal-v2/SignalV2BrandMonitoring.tsx` | 15 | button 1286, 1315, 1419, 1475, 1513, 1539, 1552, 1598, 1605, 1827, 1912, 1934, 2380, 2634 · input 1938 |
| F112 | `components/signal-v2/SignalV2Mentions.tsx` | 14 | button 423, 426, 428, 457, 474, 477, 519, 527, 566, 587, 589, 733, 975 · select 583 |
| F113 | `components/signal-v2/SignalV2RouteSkeleton.tsx` | 3 | button 60, 253, 254 |
| F114 | `components/signal-v2/SignalV2TopicsNarratives.tsx` | 10 | button 560, 571, 612, 625, 734, 743, 830, 951, 974, 1038 |
| F115 | `components/signal-v2/SignalV2TriggersBarriers.tsx` | 5 | button 378, 392, 504, 743, 839 |
| F116 | `components/signal-v2/SignalV2WorkspaceTopics.tsx` | 11 | button 97, 103, 247, 274, 284, 318, 319, 338, 341, 346 · select 261 |
| F117 | `components/signal-v2/SignalWorkspaceTopicDetail.tsx` | 2 | button 62, 102 |
| F118 | `components/signal/FindingDetailWorkspace.tsx` | 4 | button 114 · select 86, 95, 105 |
| F119 | `components/signal/SignalCorpusChat.tsx` | 2 | button 120 · textarea 113 |
| F120 | `components/signal/SignalCorpusExplorer.tsx` | 8 | button 475, 580, 630, 634 · input 468, 554, 565 · select 656 |
| F121 | `components/signal/SignalDashboardCharts.tsx` | 1 | button 610 |
| F122 | `components/signal/SignalDataOsTimeline.tsx` | 1 | select 57 |
| F123 | `components/signal/SignalHistoricalOverview.tsx` | 6 | button 184, 222, 246, 250, 262, 266 |
| F124 | `components/signal/SignalLiveComposer.tsx` | 12 | button 560, 591, 592, 605, 613, 627, 635, 649, 657, 681, 701, 770 |
| F125 | `components/signal/SignalMonthlyDataPanel.tsx` | 6 | button 294, 299 · input 257, 270, 281 · select 262 |
| F126 | `components/signal/SignalOpportunitiesExplorer.tsx` | 1 | button 44 |
| F127 | `components/signal/SignalReportShell.tsx` | 9 | button 332, 351, 355, 381, 382, 406, 420 · input 375, 379 |
| F128 | `components/signal/SignalTriggerExplorer.tsx` | 4 | button 71, 92, 93, 94 |
| F129 | `components/signal/deck/DeckRuntime.tsx` | 12 | button 175, 181, 201, 215, 226, 243, 254, 269 · input 200, 207, 275, 276 |
| F130 | `components/team/TeamManager.tsx` | 31 | button 84, 87, 94, 95, 96, 97, 223, 426, 429, 514, 517, 578, 581, 647, 650, 670, 764, 768, 770, 806 · input 401, 405, 411, 415, 421, 489, 493, 499, 503, 509, 635 |
| F131 | `components/workspace/AdminShell.tsx` | 4 | button 148, 269, 288 · input 281 |
| F132 | `components/workspace/AppShell.tsx` | 1 | button 66 |
| F133 | `components/workspace/RouteLoadingStatus.tsx` | 1 | button 16 |
| F134 | `components/workspace/WorkspaceShell.tsx` | 10 | button 85, 188, 200, 203, 272, 484, 503, 627, 642, 648 |

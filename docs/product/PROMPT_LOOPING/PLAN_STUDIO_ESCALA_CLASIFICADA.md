# Studio con clasificación · 14 de diciembre

## Progreso
- Base e06ebfe8. Reproducir en PostgreSQL 17 de CI con un pool de diez conexiones. Cargar una marca de septiembre a noviembre, otras marcas de fondo, resultados de clasificación, escucha y preparación. Tomar medidas antes de modificar los lectores.
- Comparar primera apertura, repetición, cambio de periodo, lecturas físicas y planes. Confrontar los resultados completos y comprobar la invalidación. Medir ocho escritores concurrentes en el esquema desechable.

## Sorpresas y descubrimientos
La ruta de Resumen llega por BrandOverview, getAdminBrandWorkspace y loadOverviewAnalysis. SignalV2WorkspacePage pide el resumen nativo para Monitoreo, la página de tópicos para Entregables y la población paginada para Menciones. La consulta de distribución por pregunta está en listening/metrics y en un CLI. Medirla aparte.

## Registro de decisiones
Un trabajo separado, sólo sobre PostgreSQL efímero. No demorar la suite normal de migraciones. Mantener la separación entre los tópicos de la ronda final de escucha y las pertenencias del mapa de clasificación. No cambiar el cálculo ni sus reglas de acceso.

## Resultado y retrospectiva
Pendiente de CI. Recoger resultados en el PR y en el registro local del auditor.

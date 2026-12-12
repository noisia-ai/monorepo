# Ramas de producto

| Rama | Qué conserva | Cómo trabajar |
|---|---|---|
| develop | Integración de Studio, workers, motor y datos. Fuente del candidato que promueve UAT. | Crear ramas desde origin/develop y abrir PR hacia develop. El auditor revisa, integra y despliega el commit elegido. |
| main | Línea de producción anterior y versión actual del sitio público. La configuración de website compila website-next. | No sustituir ni publicar directamente. Separar el despliegue automático del producto del sitio y conservar la revisión completa de la web. |
| Ramas de trabajo | R18 mantiene pantallas y alta de marca. R19 mantiene motor y datos servidos. | Verificar PR abiertos para evitar conflictos, comprobar rama antes de commit, verificar CI y consultar estado real en GitHub. |

El [mapa de código](product/78_LIVE_CODE_MAP_2026-12.md) y la [revisión de seguridad](product/79_SECURITY_AUTHZ_REVIEW_2026-12.md) son cortes fechados. Para el lanzamiento rige la promoción de UAT descrita en el [runbook](product/80_PRODUCTION_RESET_RUNBOOK.md). La producción previa se pausa. Los inventarios de ramas anteriores se referencian en [historia](HISTORY.md).

# AGENTS.md — Noisia

Trabaja desde `origin/develop`. La integración es `develop`. Las instrucciones del paquete se suman a éstas. Los hitos en los documentos históricos describen su fecha.

## Producto y responsables

- R18 lleva la app única de Studio, las pantallas, el alta de marca desde el brief y el recorrido cliente.
- R19 lleva relevancia, postura, comentarios, etiquetado, Tópicos, Estudios, workers y datos servidos.
- El auditor revisa e integra los PR, aplica migraciones, despliega el SHA elegido y vigila el gasto. Coordina los cambios compartidos según los PR abiertos.
- El plan de salida promueve el stack de UAT a producción. La instalación previa se pausa. El sitio público mantiene su fuente y revisión. No mover main ni apuntar el sitio a develop.

Lee el [mapa vivo](docs/product/78_LIVE_CODE_MAP_2026-12.md), la [revisión de permisos y datos](docs/product/79_SECURITY_AUTHZ_REVIEW_2026-12.md), el [procedimiento de producción](docs/product/80_PRODUCTION_RESET_RUNBOOK.md) y [las ramas](docs/BRANCHES.md). Contrasta cada corte con el código y los PR actuales. El cambio de plan a promoción prevalece sobre las instrucciones de instalación vacía. Los avisos de Data OS, Pulse, las ventanas SQL y los pilotos anteriores están en [historia](docs/product/PROMPT_LOOPING/STATUS_HISTORY_AGENTS_BANNERS.md).

## Reglas del fundador

- **Ruta de etiquetado:** la de ADR 015. Vectores Voyage, luego BERTopic guiado, luego Claude sólo por grupo (sobre una muestra), luego JEV como clasificador por mención. **No uses Claude por mención ni pongas la precisión de 90% como requisito. Escucha no exige cita literal; la evidencia de T&B se rige por R16.**
- **Separación R16:** Signal sirve la Escucha genérica configurada en Brand OS; las metodologías son Estudios versionados sobre el mismo corpus. No hay preguntas metodológicas fijas en workers. Sólo Sonnet 4.6 para juicio, sin puertas humanas intermedias; las ediciones posteriores del humano prevalecen. En T&B, R16 exige evidencia literal verificada para capas y verbatims, sin convertirla en requisito de pertenencia temática ni en Claude por mención.
- El costo nunca decide si se mide la calidad. Todo uso pagado requiere tope y recibo. Nada de Opus para juicio. El agente arma el entregable.
- El cliente recibe la conversación recolectada y los resultados visibles. Conserva conteos de menciones por etiqueta, roots por opción y la edición de mapa para client_admin con permiso. Excluye del JSON, HTML, errores y datos de hidratación muestras, embudo, κ, cobertura interna, totales analizados o procesados, prompts, costos, estimaciones, topes e IDs de corrida.
- Inglés primero. Mantén en-US y es-MX en `apps/studio/messages`.

## Trabajo seguro

1. Lee `docs/AGENT_GUARDRAILS.md` y los AGENTS anidados. Ejecuta `git fetch origin`, revisa cambios locales y PR abiertos. Crea una rama por tema desde origin/develop. Respeta los archivos en curso y revisa `git branch --show-current` antes de cada commit.
2. Nunca hagas commit, push, merge ni force sobre main. PR contra develop, título breve imperativo y evidencia de pruebas, riesgos y límites. El auditor fusiona. Revisa CODEOWNERS para auth, datos, dinero, CI y despliegues.
3. Kinde autentica. La base decide estado activo, rol, organización, marca, workspace y operación. Comprueba cada ID y capacidad en servidor. Conserva los controles en la transacción. El SQL de rutas pertenece a `@noisia/db`.
4. No publicar llaves, valores de entorno, nombres de clientes, marcas reales ni menciones. Usa datos sintéticos. No lanzar proveedores, SQL remoto, migraciones ni despliegues como parte de una prueba local. Aísla las colas y simula los proveedores.
5. Las migraciones son de avance, numeradas y verificadas a mano. No editar SQL aplicado. Los snapshots de Drizzle tienen desfase. Revisa el siguiente número libre, RLS y revocaciones a PUBLIC, anon y authenticated. Evita cambios destructivos.
6. El sitio público, KB, kit comercial y herramientas de otros agentes tienen flujos independientes. Conserva sus archivos fuera de cambios de producto. La base de conocimiento está en `packages/kb/README.md`, los contratos públicos en `docs/api/openapi.yaml` y las decisiones en `docs/adr/`.

- **Do NOT re-add Kinde middleware** to `apps/studio`, and **do NOT enable `<Link>` prefetch** on protected routes — both reintroduce a prod login loop (Kinde refresh-token reuse detection). See `apps/studio/AGENTS.md` + ADR / `docs/HISTORY.md`.

## Consumo · decisión del fundador del 17 de diciembre de 2026

El servidor estima el costo y lo registra con el recibo. Sólo se muestra en Ajustes → Consumo y en PostHog. Nunca se muestran montos en la experiencia del equipo o del cliente, ni en la hidratación. El tope automático pausa el trabajo y Continuar lo reanuda en un clic.

## Desarrollo y validación

Node 20, corepack y pnpm 10.33.2. Usa `corepack pnpm install --frozen-lockfile` cuando falten dependencias. Studio usa Next.js App Router. Los workers consumen BullMQ. Los scripts del motor y las operaciones de db requieren revisar sus efectos antes de ejecutarlos.

```sh
corepack pnpm typecheck
corepack pnpm lint
corepack pnpm test
corepack pnpm --filter @noisia/studio build
```

Acota los comandos por paquete cuando corresponda. Si cambias rutas, incluye `corepack pnpm --filter @noisia/db test`. Prueba funciones o handlers reales y registra lo omitido. El esquema se ensaya en PostgreSQL 17 desechable de CI. Comprueba verify y migrated-schema antes de informar que un PR está listo.

### ExecPlans

Para trabajo de varias horas o de varios PR, trabaja con un **ExecPlan**: un documento vivo y autocontenido en `docs/product/PROMPT_LOOPING/PLAN_*.md`.
- Mantén al día sus secciones de Progreso, Sorpresas y descubrimientos, Registro de decisiones, y Resultado y retrospectiva.
- Avanza de hito en hito sin pedir los siguientes pasos.
- Anota cada cambio de rumbo en el registro de decisiones.
- El plan debe permitir retomar el trabajo leyendo sólo ese archivo.

No pongas avisos de estado en este archivo. Mantenlo por debajo de 32 KiB.

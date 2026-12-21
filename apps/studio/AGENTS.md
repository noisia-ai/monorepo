# AGENTS.md — apps/studio

R18 mantiene la aplicación única de Studio. Lee el AGENTS raíz y los documentos 78, 79 y 80. Trabaja desde develop. Los layouts en `src/app/(app)`, `(app-brand)` y `(app-workspace)` conducen a la experiencia vigente. Revisa también la navegación, los redirects y las rutas en `src/app/api`. Una URL antigua puede ser un adaptador activo.

## Auth — the #1 rule

**Kinde authenticates, our DB authorizes.** Roles/orgs/brand access come from Supabase, not
from the Kinde token (`lib/auth/session.ts`, `lib/auth/roles.ts`, `lib/auth/guards.ts`).

- **Do NOT add Kinde middleware** (`src/middleware.ts` was removed on purpose) and **do NOT
  enable `<Link>` prefetch** on protected routes (`prefetch={false}` everywhere). Both
  reintroduce a prod login loop via Kinde's refresh-token reuse detection. See `docs/HISTORY.md`
  Phase 4 and ADR `docs/adr/006-kinde-roles-and-studio-permissions.md`.
- Per-page guards (`requirePortalUser` / `getSignalOutputForUser`) protect routes, not middleware.
- Suspended users: `status==="suspended"` is rejected in guards; never overwrite role/org on upsert.

Exige estado activo y alcance por organización y marca antes de consultar o mutar. Prueba ambas audiencias y el contenido serializado en API y SSR. Una acción reservada al equipo incluye sus estimaciones, estado y diagnósticos. Mantén la edición autorizada del mapa y los conteos de producto del cliente.

## Interfaz

Inglés por omisión, traducciones en en-US y es-MX. Para las interfaces nuevas usa sólo las piezas del registro @noisia (doc 84 `7). Las primitivas viven en `src/components/ui/primitives` y las composiciones en `src/components/ui`. Reutiliza una pieza antes de ampliarla. Agrega cada pieza nueva a la galería y a registry.json con sus estados. Usa el tema generado desde packages/ui-tokens. No crees archivos CSS ni estilos por pantalla. Las hojas antiguas sólo pueden reducirse. No dibujes íconos a mano. Usa Phosphor y SignalSourceIcon para redes. ECharts mediante UiChart es el único motor de gráficas. Verifica en Chromium y WebKit a 1440 con ratón y 390 con toque. El entregable lo arma un agente. Conserva los lectores compactos y paginados.

Según la ADR 036, el estudio del agente se compone libremente con `UiStudySlide`. El documento imprimible reutiliza esas piezas y las gráficas de ECharts en SVG. Sólo la edición anterior conserva la receta fija de Pitch Kit de `kit.lock.json`, con `study-xl.css` y la curva SVG de la receta.

## Signal V2 — preserve the shared system

Para cambiar una pantalla compartida consulta estos documentos.

- `docs/product/38_SIGNAL_LOADING_AND_NAVIGATION_STANDARD.md`;
- `docs/product/42_SIGNAL_WORKSPACE_DATA_OWNERSHIP.md` when changing ingestion/serving;
- `docs/product/43_SIGNAL_V2_FRONTEND_SYSTEM.md` when changing UI;
- `docs/product/44_SIGNAL_WORKSPACE_DATA_PLANE_HANDOFF.md` for the current migration.

`SignalV2ModuleHeader`, the persistent shell/navigation, shared filters,
`SignalEChart`/runtime, module skeletons and `SignalEvidenceDrawer` are governed patterns.
Do not create per-module replacements. A backend migration must keep compact/paginated
serving; never hydrate Signal from a complete snapshot or `published_outputs.payload`.

## Consumo · decisión del fundador del 17 de diciembre de 2026

El servidor estima el costo y lo registra con el recibo. Sólo se muestra en Ajustes → Consumo y en PostHog. Nunca se muestran montos en la experiencia del equipo o del cliente, ni en la hidratación. El tope automático pausa el trabajo y Continuar lo reanuda en un clic.

## Pruebas

Desde la raíz usa `corepack pnpm --filter @noisia/studio` seguido de typecheck, lint, test y build. Al cambiar rutas ejecuta también la suite de db. Las pruebas locales usan sesiones sintéticas y dobles de colas y proveedores. No inicies workers contra una cola compartida para verificar una pantalla.

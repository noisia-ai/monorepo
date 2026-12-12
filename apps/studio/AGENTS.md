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

Inglés por omisión, traducciones en en-US y es-MX. Usa CSS global en globals.css, workspace-shell.css y signal-v2/signal-v2.css. Reutiliza los campos y controles compartidos. El entregable lo arma un agente. Conserva los lectores compactos y paginados.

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

## Pruebas

Desde la raíz usa `corepack pnpm --filter @noisia/studio` seguido de typecheck, lint, test y build. Al cambiar rutas ejecuta también la suite de db. Las pruebas locales usan sesiones sintéticas y dobles de colas y proveedores. No inicies workers contra una cola compartida para verificar una pantalla.

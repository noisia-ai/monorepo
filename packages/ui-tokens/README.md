# Noisia interface values

`tokens.json` is the one source of the interface's values: colour, type, space, radius, elevation, motion and touch size. Nothing in the product writes a colour, a size or a radius that does not come from here.

- Studio's CSS variables (`apps/studio/src/components/ui/tokens.css`) are generated from it: `node packages/ui-tokens/build.mjs`. A Studio test fails if the generated file is stale.
- A mobile app would read the same file.
- The values start from the ones the website (`apps/website-next/src/styles/tokens.css`) and the Pitch Kit already share.

The system, its components and its rules are described in `docs/product/81_NOISIA_UI_SYSTEM.md`.

## Studies

- `motion.chart-*` controls chart entry, easing, staggering, drawing and updates. `motion.story-*` sets scene entry, displacement, exit and the long press to pause. Text uses the existing `ease`.
- `plot` holds numeric ECharts geometry, smoothing, opacity and label sizes. Its `story-*` sizes use a logical width of 1080.
- `scene` gives the automatic duration of each scene in milliseconds, independent of entry and exit.

Keep these groups flat. The `chart` group is reserved for colour aliases.

## Study canvas

The `study` group defines the 1920 × 1080 presentation canvas. Numeric values are pixels before scaling. The frame, content area, title, figures, card radius, spacing and artwork fade follow the dense study layout in Pitch Kit. The reader scales the entire canvas and leaves the list view fluid. Inspect the generated `--ui-study-*` values in the canvas disclosure at `/ui/study-page`.

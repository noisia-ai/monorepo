# Noisia interface values

`tokens.json` is the one source of the interface's values: colour, type, space, radius, elevation, motion and touch size. Nothing in the product writes a colour, a size or a radius that does not come from here.

- Studio's CSS variables (`apps/studio/src/components/ui/tokens.css`) are generated from it: `node packages/ui-tokens/build.mjs`. A Studio test fails if the generated file is stale.
- A mobile app would read the same file.
- The values start from the ones the website (`apps/website-next/src/styles/tokens.css`) and the Pitch Kit already share.

The system, its components and its rules are described in `docs/product/81_NOISIA_UI_SYSTEM.md`.

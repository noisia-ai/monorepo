# AGENTS.md — packages/pitch-kit

The Noisia pitch system: a shared deck engine, a growing library of reusable slides,
builders for PDF + editable PPTX, and a bridge to Signal insights. The invocable skill is
`.claude/skills/noisia-pitch/SKILL.md` — read it for the build flow. This file is the
operative rulebook for anyone (human or agent) editing the kit itself.

**Before building a deck, also read `LEARNINGS.md`** — field-tested copy, terminology,
pricing and visual rules distilled from real client decks (política incluida).

## What's here
- `engine/` — `noisia-tokens.css` (brand palette/type), `deck.css` (slide layout), `deck-components.css` (reusable layout components: bars, split bars, tables, T&B matrix, kanban, mirror, verbatim cards, the de-noising funnel, the brand comparison grid, the heat matrix, mobility cards, the journey frame, per-slide backgrounds…), `deck-stage.js` (16:9 viewer + print→PDF + PPTX capture), `deck-template.html` (shell). **Single source of truth** — decks copy these, they don't fork them.
- `CANON.md` — the contract for the whole system: the six deliverable families, the source hierarchy when two docs disagree, the cross-cutting hard rules, and the kit's own backlog. Start here, and keep it current: **a new handoff document is never the answer.** If you learned something reusable it belongs in the rulebook that owns that layer, referenced from the canon.
- `COPY_RULES.md` · `ICONS.md` · `LAYOUTS.md` · `CHARTS.md` — the word / icon / layout / chart rulebooks every deck passes through.
- `LEARNINGS.md` — the field record: what real client feedback taught us about copy, MX political terminology, pricing shape, icons and render gotchas. It is a log, not a rulebook: when a learning hardens into a rule it moves into the rulebook that owns it and stays here as the note of where it came from.
- `DATA.md` — the execution manual for a corpus: inventory, streaming ETL, quality gates, output contracts. `commercial/` — the commercial family (openers, overview, offer, proposal, one-pager) in native PPTX for Google Slides, with its own rulebook `commercial/COMMERCIAL.md`, canonical copy, recipes, builder and the claude.ai skill packager. `PROPOSALS.md` now only points there. `INTERNAL.md` — decks for the team, where several client-facing rules invert. `PROMPTS.md` — the entry-point prompt. `templates/` — provenance and script, copied into each working folder.
- `DATA_DELIVERY.md` — the Data family: when the product is the file, not a deck (a sample in the schema the client's system already ingests, the data package of a study, a feed). `CONNECTORS.md` — the continuous feeds from the listening source to a partner's destination, with the isolation rule and the runbook. Connector code lives in private repos, never here.
- `VIDEO.md` — the video family: clip (/insights, TikTok), social (LinkedIn, Reels), study video and deck motion; brand rules that never change, style options with their purpose, audio with ElevenLabs, the two engines (the website's motion runtime and Remotion). Videos are built with `packages/motion` (`builders/build-video.mjs`; read its README). `HUMAN_SIGNALS.md` — Noisia's creative direction: the method that scripts any story from a business question to a human moment, and the Kinetic Cinema language for atmosphere imagery. Evidence is always a real post, never one of those images.
- `MULTIBRAND.md` — industry and multi-brand studies: pick one of three types in the plan, then its queries, comparison, colour and who the client is.
- `METHODOLOGY.md` — the fourth rulebook: how a study gets its content (sourcing/LQL, streaming ETL, data reality checks, T&B tagging, and the per-study provenance + changelog record). Design rulebooks say how a deck *looks*; this one says how it *earns its truth*.
- `slides/` — reusable slide templates + `catalog.json` (the machine-readable index agents read).
- `builders/` — `build-pdf.mjs` (headless Chrome → PDF, no npm dep), `build-pptx.py` (python-pptx → editable PPTX from its own `deck.json` spec), `build-pptx-dom.py` + `capture-dom.js` (any finished deck's `index.html` → editable PPTX captured from the rendered DOM: native text, boxes and straight SVG marks, curves as PNG, one background image per slide; the way to give a client a study or report in PPTX), `qa-render.py` (renders every slide, flags edge overflow, builds contact sheets), `gen-backgrounds.py` (per-slide background blobs and the baked grain tile; `--tone` for white label), `check-queries.py` (validates listening queries before they are pasted), `check-styles.py` (forbidden styles, `zoom`, size or background overrides of engine classes, content titles above the study scale; warns when a deck redefines an engine class), `leak-check.py` (briefing names, process words and the figures reviewer: analysed or sample counts never reach a deck), `qa-layout.py` (gaps, overflow, charts that do not fill their `.cslot`, broken images and backgrounds, overlaps, title lines, sibling alignment, one size per role, filler lines, inline icons at cap height, one figure per label), `check-quotes.py` (quoted phrases literal in their source; verbatims with link and date; emails, phones, @handles, creator marks and mojibake, in the deck and in its sources), `check-corpus.py` (the sold corpus: total version per query, by export, dated API reading or declared parts, the network difference, and `--market` for one market's deck; reads `work/corpus.json`), `sentione-api.js` (dashboard totals without downloading, pasted in the user's tab; `__sentione.read()` writes the dated API reading check-corpus accepts), `textfix.py` (repairs UTF-8 read as cp1252/latin-1 at the source, for the ETL), `check-deck.py` (references to slides the piece does not have; cover, index, sub-covers and closing taken from their fragment), `check-plan.py` (a T&B plan carries the layer axis into its codebook), `check-pdf.py` (the exported PDF: links alive, backgrounds on every page, cover resolution), `pdf-nav.py` (run by `build-pdf.mjs`: internal links as GoTo, compression only above 7 MB that never touches the cover or sub-covers), `qa-study.py` (runs every gate above in one command, with `work/qa.json`), `snippets.py` (`cta()`, the link of a quote with no URL shown or to a page of the deck; `journey()`/`journey_mini()`, `mini_bars()`, `mx_map()`, `TermMap`, `homelink()`/`lockup()`/`logo_height()` for co-branding), `cover-fade.py` (full-bleed study cover with the fade baked in and a luminance check behind the copy), with tests in `builders/tests/`, `check-delivery.py` (the gates of a data delivery: target schema, provider traces, monthly series and fill by network, manifest).
- `signal/` — `fetch-insights.mjs` (pulls metrics/quotes from the Signal public reporting API).
- `assets/` — brand logos/backgrounds, and `icons.json` with the Iconoir and Simple Icons glyphs already extracted, so no deck installs npm packages to draw an icon. `examples/` — sanitized demo decks only; `examples/study-demo/build.py` assembles every study fragment with sample data and passes `qa-study.py`.

## Rules
1. **The repo is PUBLIC. No client data here — ever.** No client names, real numbers, findings, or third-party logos. Real decks live in a local working folder (or `examples/_local/`, gitignored). Templates are generic with `{{PLACEHOLDER}}`s.
2. **Content comes from `packages/kb`.** Positioning, methodology definitions and principles are canon there — reference, don't restate or contradict.
3. **Signal numbers are deterministic.** Metrics fetched via `signal/fetch-insights.mjs` are used as-is; never hand-edit a number. Keep every quote's source.
4. **The kit must learn.** When you build something reusable, contribute it back (see below). When you only consume existing slides, don't.
5. **Brand fidelity.** Use the tokens in `engine/noisia-tokens.css`; don't introduce off-palette colors or fonts. Canvas is 1920×1080.
6. **Copy passes `COPY_RULES.md`.** Humanize + client-ready sanitize every word: no internal/purpose/navigation text on a slide (the header-right is always `noisia.ai`), no AI tells, no emojis; in Spanish keep standard tech anglicisms (**Dashboard**, not "Panel de control"). Noisia is complex; the press is simple.
7. **The offer is Reportes / Estudios** (Data is a capability, not a third column). The catalog — R1-R3 and E1-E5 — lives in `packages/kb/02-services/product-model.md`; use those names. Foundation/Intelligence/Strategy are internal calibration of depth, **not** the commercial story: they don't belong on a slide. If the real work doesn't fit a catalog product, propose a custom scope honestly.
8. **Sell the question, not the method** — in sales decks: proposals, credentials, product. There a methodology name never goes on a slide; use the question it answers. **A delivered study is the exception**: its frame slide is titled with the method's name, in English, whatever the deck's language (`COPY_RULES.md`).
9. **Never write the SLIDES marker sequence inside an HTML comment** in `deck-template.html` or a fragment. An HTML comment ends at its first closing marker, so everything after it renders as visible text on the deck. This bit us once already.
10. **The engine is linked, not inlined.** A deck links `noisia-tokens.css`, `deck.css` and `deck-components.css`, in that order, and its own `<style>` block covers only what is specific to that deck. Redefining a component class inline is how the kit quietly stops being shared. If an inline class shows up in a second deck, promote it (contribution loop below). The one exception is commercial credentials (`commercial/credentials`): it links `noisia-tokens.css` for the palette, but its components follow the commercial kit (`noisia_pptx`), so `.card`, `.chip` and `.foot` live in its own `base.css`.
11. **Icons are real, layouts are canonical.** Every glyph comes from Iconoir (semantic) or Simple Icons (brands) — never hand-drawn (`ICONS.md`). Build reports/studies from the two canonical shapes and shared components (`LAYOUTS.md` + `engine/deck-components.css`), don't re-invent structure or CSS per deck.

## 🔁 Contribution loop (how the kit grows)
When you create a reusable slide / rule / builder improvement:
1. **Sanitize** — strip all client specifics down to a generic template.
2. **Add** the fragment at `slides/<id>/<id>.html`.
3. **Register** it in `slides/catalog.json` (id, name, file, category, `when`, variants, placeholders, plus `height` and `fits_with`: what the slide occupies and what else fits with it. Measure them once so the next person does not discover them by rendering). A missing or stale catalog entry is the only real bug here — the catalog is how the next agent discovers your slide.
4. **PR it** (branch → PR, CI green). **The kit lives on `main`.** It is documentation, not product, so there is no long-lived kit branch: each change goes in a short branch cut from `main`, merges by PR, and the branch is deleted. Additions under `slides/**` are exempt from Code-Owner review (see root `.github/CODEOWNERS`) so they land fast.

## 🔀 When a deck session learns something

Several sessions run at once on this machine, and more than one may be pointed at this same folder.
**A session building a deck does not edit the kit.** Two sessions writing the same rulebook at the
same time overwrite each other with no warning, and an uncommitted edit left in the tree gets mixed
into whatever the next session commits. It has already happened once; it came out fine only
because that session happened to be careful.

The default, for every deck session:

1. **Write what you learned in the case folder**, never in the repo:
   `<case>/CAMBIOS_PROPUESTOS_AL_PITCH_KIT.md`, from `templates/CAMBIOS_PROPUESTOS_AL_PITCH_KIT.md`.
   It is a report: what the kit says today, what happened, what you propose, and where it goes.
   Your `PROVENANCE_AND_CHANGELOG.md` keeps the case's own decisions; the CAMBIOS file is what is
   meant to reach the kit.
2. **Say which of your decisions were exceptions for this case.** An exception recorded in a case
   file is not canon, and the next session will read it as a rule unless you say otherwise.
3. **Stop there.** One session, the one the user asks to integrate, verifies the claims against the
   repo, folds them in, and commits.

Only if the user explicitly asks a deck session to edit the kit itself:

- Before touching anything, run `git status`. **If there are changes you did not make, stop and ask.**
  They belong to another session.
- Cut a short branch from an up-to-date `main`, additive edits only, nothing with client data.
- **Commit before you finish.** Never leave the tree dirty for the next session to inherit.
- Leave a short record of what you changed in the case folder, so the integration can be checked.

## Building a deck
See `.claude/skills/noisia-pitch/SKILL.md`. Short version: assemble `deck-template.html` + chosen `slides/*` fragments into a working `index.html`, fill placeholders, then `build-pdf.mjs` and/or `build-pptx.py`.

## Don't
- ❌ Fork `deck-stage.js`/tokens per deck (decks copy the shared engine, they don't diverge it).
- ❌ Add a slide fragment without a `catalog.json` entry.
- ❌ Commit a real client deck or any PII to this package.

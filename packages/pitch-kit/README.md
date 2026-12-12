# Noisia Pitch Kit

The starter guide for every Noisia deliverable: studies and reports (HTML engine to PDF), sales
decks (native PPTX for Google Slides), internal decks, and data deliveries (files and feeds, no
deck). The name stayed "pitch kit" from when it only made pitches; renaming it would break the
paths every working chat already uses. Built for the team working with Codex / Claude Code.

**Start here:** read `CANON.md` — the contract for the whole system (families, source hierarchy,
hard rules, where everything lives). Then invoke the skill `.claude/skills/noisia-pitch/SKILL.md`
(or just ask your agent to "armar un pitch para <cliente>"). Editing the kit itself? Read
`AGENTS.md`. Starting a run from a blank chat? Copy the prompt in `PROMPTS.md`.

## Layout
```
engine/      brand engine: noisia-tokens.css, deck.css, deck-stage.js, deck-template.html
slides/      reusable slide templates + catalog.json (the index of what's available)
builders/    build-pdf.mjs (→ PDF, needs Chrome) · build-pptx.py (→ editable PPTX from a deck.json spec, needs python-pptx) · build-pptx-dom.py (→ editable PPTX of a finished deck's index.html, captured from the DOM; needs Chrome, python-pptx, Pillow) · build-portable.mjs (→ ONE self-contained .html; no repo/Node needed to view+print) · qa-render.py (→ renders every slide, flags overflow, builds contact sheets) · gen-backgrounds.py (→ a background blob per slide, plus the grain tile) · check-queries.py (→ validates queries before pasting) · check-styles.py (→ fails the build on forbidden styles, zoom, size or background overrides of engine classes and oversized content titles; warns on engine class clashes) · leak-check.py (→ briefing names, process words, and the figures reviewer: no analysed or sample counts) · qa-layout.py (→ fails on gaps, overflow, charts that don't fill their box, broken images, overlaps, long titles, misaligned siblings, off-scale sizes, filler, big icons, one label with two figures) · qa-study.py (→ every gate of a study in one command) · check-deck.py (→ references to missing slides, template slides off their fragment) · check-plan.py (→ T&B carries the layer axis) · check-pdf.py (→ links, backgrounds and cover resolution in the PDF) · snippets.py (→ `cta()` for quote links) · check-quotes.py (→ every quoted phrase literal in its source, every verbatim with link and date) · check-corpus.py (→ the corpus that is sold: total version per query, network difference, total in the deck) · cover-fade.py (→ full-bleed study cover with the fade baked in, checks the copy stays on white) · tests/ (`python3 -m unittest discover builders/tests`) · wait-export.py (→ waits for an export, counts and archives it) · sentione-api.js (→ dashboard totals without downloading) · check-delivery.py (→ data delivery gates and manifest)
signal/      fetch-insights.mjs (pull metrics/quotes from the Signal public API)
assets/      brand logos / backgrounds / icons.json (95 Iconoir glyphs + 6 Simple Icons, already extracted)
templates/   PROVENANCE_AND_CHANGELOG.md + GUION_POR_SLIDE.md, copied into each working folder
examples/    sanitized demo decks only (examples/_local/ is gitignored for real work)
```

## Quick build
```bash
# 1. assemble a working deck (outside the repo, or in examples/_local/)
mkdir -p examples/_local/mydeck
cp engine/{noisia-tokens.css,deck.css,deck-stage.js} assets/logo_norm.svg examples/_local/mydeck/
cp engine/deck-template.html examples/_local/mydeck/index.html
#   → paste slide fragments from slides/<id>/<id>.html into index.html, fill {{PLACEHOLDERS}}

# 2a. PDF
node builders/build-pdf.mjs examples/_local/mydeck/index.html examples/_local/mydeck/deck.pdf

# 2b. editable PPTX  (pip install python-pptx)
python3 builders/build-pptx.py examples/_local/mydeck/deck.json examples/_local/mydeck/deck.pptx

# 2c. editable PPTX of the finished deck itself  (pip install python-pptx pillow; Chrome)
python3 builders/build-pptx-dom.py examples/_local/mydeck/index.html examples/_local/mydeck/deck.pptx
```

## The rulebooks
`CANON.md` is the contract and the index; the rest are the layers it points to.

| File | Owns |
|---|---|
| `CANON.md` | Families, source hierarchy, cross-cutting rules, definition of done |
| `LAYOUTS.md` | Slide sequences, the cover, the framework slide, the method slide |
| `COPY_RULES.md` | Every word that shows on a slide |
| `ICONS.md` | Icons, platform marks, asset names, textures |
| `CHARTS.md` | Bars, lines, axes, platform colour, and the no-gradient rule |
| `METHODOLOGY.md` | What you may claim and how strongly |
| `DATA.md` | How the corpus is processed: ETL, quality gates, output contracts |
| `MULTIBRAND.md` | Industry and multi-brand studies: the three types, scope and queries, comparison, form, who the client is, bad practices |
| `SENTIONE.md` | Operating the listening tool end to end from the chat: projects, totals, exports, what the user does |
| `commercial/` | Sales decks in native, editable PPTX: openers, tailored overview, offer with prices, proposal, one-pager. `COMMERCIAL.md` is the rulebook; `build_skill.py` packages it as the claude.ai skill `noisia-comercial` |
| `INTERNAL.md` | Decks for the team: status, operation, product and its state |
| `DATA_DELIVERY.md` | The Data family: samples in the client's schema, data packages, what never goes out, the delivery gates |
| `CONNECTORS.md` | Continuous feeds to a partner: isolation, cycle rules, gates, "in production", runbook |
| `VIDEO.md` | The video family: clip (/insights, TikTok), social (LinkedIn, Reels), study video and deck motion. Brand rules, style options with their purpose, audio, engines and render. Built with `packages/motion` |
| `HUMAN_SIGNALS.md` | Noisia's creative direction: the Human Signals method for scripting a story from a business question to a human moment, and Kinetic Cinema for atmosphere imagery |
| `PROMPTS.md` | The parameterized prompt that starts a run |

## Two principles
- **The repo is public → no client data here.** Templates only. Real decks — and each study's
  provenance record — stay in `examples/_local/` (gitignored).
- **The kit learns.** Build a new reusable slide → sanitize it → add to `slides/` + `catalog.json` → PR. Next teammate inherits it. See `AGENTS.md` → contribution loop.

# Methodology — how a study earns its truth

> The criteria rulebook. `LAYOUTS.md`, `COPY_RULES.md` and `ICONS.md` govern how a deck **looks
> and reads**. This one governs how it **gets its content**: sourcing, what the data has to survive
> before you trust it, how T&B is tagged, and the provenance record that lets the kit evolve.
> A study that skips this is a nice-looking deck with numbers nobody can defend.
>
> **Boundary:** this file says *what you may claim and how strongly*. `DATA.md` says *how the
> processing is executed* — inventory, streaming ETL, quality gates, output contracts. When you
> are at the keyboard with the export open, you want `DATA.md`. `CANON.md` orders both.
>
> Client-safe by design: everything here is generic. Real inputs, numbers and verbatims live
> in `examples/_local/<study>/` (gitignored), never in a tracked file.

## The pipeline

```
brief → scope decisions → listening queries → ETL (streaming) → T&B tagging → verbatims
      → build deck (LAYOUTS/COPY/ICONS) → render-verify slide by slide → PDF → provenance record
```

Advisor before builder: close scope with the client, agree what to listen for, run the ETL once
over the right thing, then build. Never start slides before the corpus is real.

## 1. Sourcing — SentiOne LQL (or any listening tool)

Reference: `https://listen.help.sentione.com/reference/listen-query-language`. Supported:
`AND` / `OR` / `NOT`, parentheses, `"exact phrases"`, wildcard `*` (prefix, min 4 chars). **No
NEAR/proximity.** Language/country/window/sources are set in the UI, **never** as boolean clauses.

Hard rules, learned the hard way:
- **Exploratory mode for T&B: `ANCHOR AND NOT NOISE`.** Never gate discovery on theme phrases
  ("me convenció", "me frena"). Triggers/barriers are tagged *after* ingest, not queried for.
  Gating on themes pre-decides the answer and kills the finding.
- **One independent pack per competitor.** Never merge competitors into one query. Each gets its
  own `entity_key` and its own CSV.
- **Contextualize every homonym.** Bare brand/category words that collide with common language
  must carry a disambiguating anchor (rental context, market, `Mexico`, etc.) or the corpus fills
  with noise. Add a `NOT (...)` list of the known collisions preemptively. Context words count
  too: a town that is also a common surname, or a city name, brings in authors and long articles
  that have nothing to do with the subject. A local press site can carry the anchor on every page
  (a sidebar); exclude the domain or require the anchor in the body (`DATA.md` §8).
- **A shared NOISE list.** For the category anchor, exclude the obvious off-domain senses up front
  (e.g. the housing/tax/objects senses of a rental word) and say what you cut.
- **Accents are not documented, so cover both spellings.** The LQL reference says nothing about how
  accented characters are matched. Assume they are not folded: every accented term goes in twice,
  with and without the accent, or half a Spanish-language corpus never shows up. The tool has been seen
  folding accents, Latin diacritics included (`ă` matched `a`); until a controlled test settles it, both spellings still go in, since it costs nothing. In a
  Cyrillic-script query, `й` is a letter, not an accent: it does not get a twin.
- **The unaccented variant can be a word of another language.** In a Portuguese query, `diaria`,
  `salario` and `migrantes` without their accents are Spanish words, and they brought in more
  Spanish (7,885) than Portuguese (2,386). When a query covers a language that shares roots with
  another, the ETL filters by detected language or by country for that export.
- **An exact phrase of two common words does not guarantee their order.** A two-word brand
  phrase brought back home remedies "at home" and a party in another country: 9 of 28 rows of the
  brand query were noise from that branch. When the phrase is common language, add an anchor that
  cannot be anything else (handle, domain, address), or leave it out and recover it after ingest.
- **Wildcards are prefix only, ≥4 chars.** `rent*` catches rent/renta/rental/rented; pair it with a
  subject anchor so it doesn't catch unrelated words.
- **Porting the client's booleans from another tool.** When the client already has queries built
  in another listening tool, reuse their logic but clean it before pasting: drop section comment
  markers (`<<<...>>>`), turn `-(...)` into `NOT (...)`, expand single-character wildcards (`?`) by
  hand, and remove field operators (`title:`, `author:`, `site:`, `subreddit:`, `url:`,
  `engagingWith:`) and every proximity operator. None of them parse.
- **"Invalid query format" does not say where.** First rule out the editor: typing or pasting over a
  selection deletes the opening `("`, so clear the field with Delete and paste again. Then split the
  query in halves and paste each half until the broken clause shows up: a leftover `NEAR` or a field
  operator.
- **One query per client subcategory, each anchored to the brand.** When the study will be compared
  against a client metric with its own categories, each query is `(brand anchor) AND (that
  subcategory's terms)`, so every export maps to one client category. The overlap between those
  exports is measured and deduplicated after ingest (`DATA.md` §9), never by merging queries.
- **In a small market, measure every query before the plan.** Run each one in the results preview
  and put the table of volumes inside the plan the client approves. In one study it changed the
  scope: the client brand had about a hundred mentions in three months, and two competitors anchored
  to the country had a few dozen and a handful, almost all noise. The preview gives the order of
  magnitude to decide scope, never a total (`SENTIONE.md` §2).

- **`rawText:` demands the subject in the post's own text, at collection time.** In one study 74%
  of the main query's rows carried the anchor only in the parent post, and the export weighed
  1.42 GB. Wrapping **only the anchor** in `rawText:(...)` in Advanced Query fixed it; the context
  can still come from the parent, which is what lets "mine is X" under a category post come in.
  Language and country behave differently, and the kit used to say both were ignored:
  - **Country never filters social.** With Advanced Query the country rule greys out or does not
    move the count; as a source rule it covers news sites almost only (2,555 mentions against
    626,363 unfiltered over three months); with Mexico ticked in the mentions view, TikTok, Reddit
    and video drop to zero. The market goes in the query as anchors and is resolved in the ETL
    (`Country` column plus text signals). A total is reported by language, never as a country's
    total.
  - **Language is mixed, so test it per study.** It applied in one case (a topic went from 8,105 to
    2,523 with the language ticked, keeping 99.3% of the forms that exist only in that language), and
    the edit screen says Advanced Query respects it; in another, with Spanish ticked, 901 of 1,535
    mentions came back in English. Run one anchor in the preview with and without the language; if
    the total drops and the sample is right, the filter works. "Spanish (es-mx)" is a separate value
    from "Spanish": tick both. Profile the first export every time either way, and keep the gate C
    check in the ETL as the net.
  How to operate the tool, read its totals and export: `SENTIONE.md`.
- **The whole category first, then the questions** (`DATA.md` §2.6), and **local vocabulary before
  accepting a small figure** (`DATA.md` §2.7): read the first mentions, add the local ways of naming
  the product, count again; with vocabulary of its own the country filter can come off.
- **Measure how people name the category before closing the query.** Many give an opinion without
  the term: in an industry study, a large share of people's voices named the effect (the water, the
  power bill, the jobs) and never the category; they came in only because they commented on a post
  that named it. Three families widen the query:
  - **institutional vocabulary**, the names the industry and the government use;
  - **effect + place searches**: the effect's conversation by place, and what share of it already
    names the category, which also compares the category against other industries. They count words
    that appear together and are not read: size and trend only, never posture;
  - **names of projects and collectives**.

  A big city name contaminates a place search (a state capital next to "water" brought in football):
  cut by the state's name, not its capital's.
- **Job and labour queries: first-person anchors work, condition words do not.** "Job", "contract",
  "schedule" or "training" as context brought business news and homonyms (a job title that is a
  judge in another country, a uniform that is clothing); an anchor in the first person inside
  `rawText:` ("I work at", "when I worked as") brought the people. First-person anchors built from
  complaints tilt the query toward barriers: balance them with positive ones and declare it. Trades
  that share the conversation (hotel and restaurant) get separate anchors, kept as a flag, so the
  study can cut one out.
- **Estimate the people's voice with the strict criterion before the plan promises it.** A plan
  sized the voice with the lax criterion (the parent thread is about the subject) and the pilot,
  with the strict one (the person speaks from their own experience), found several times less. Read a sample with the strict criterion first, and promise that.
- **Cross the sources the scope sheet promises against what listening brings today** before it goes
  out. One promised Facebook groups, which the tool no longer collects (see "What each source does
  not bring" below).
- **Press that mentions the industry only in passing is tagged, never deleted.** Each mention is
  tagged "about" or "in passing"; by default only what is about the topic shows, and "in passing" is
  a filter like the country, so nothing is lost (`MULTIBRAND.md` §2).
- **Every query in two versions:** without `rawText:` for the total volume, with it for the analysis.
  One query brought 1,019,192 mentions in the first and 173,214 in the second, with the subject in the
  post's own text in over 99%. The client needed to see the total; the analysis needed the clean one.
  The query generator writes both in one document, each with its TikTok words underneath.
- **What each source does not bring**, from the source's documentation on 19 Oct 2026; re-check the
  date before relying on it: YouTube is deleted after 30 days; Telegram, Snapchat, WhatsApp and Twitch
  are not sources; Instagram brings only posts from business accounts, without comments; Facebook
  groups are no longer collected. In a study about how protests are organised, that defines what can
  be claimed: the study describes the public layer, not the organisation.
- **TikTok: one word per rule.** Two-word rules ("brand + match") returned 16,286 rows, of which 53
  named the brand. TikTok carries no country (resolve it in the ETL), its counts are not compared
  with other sources, and a brand name that is noise on its own in every language stays out; its
  product-line names go in. The `rawText:` version can keep TikTok, or any network whose comments
  carry the anchor only in the parent video, at a fraction of its weight: compare the network mix
  of what gets coded with the counter's (`DATA.md` §7).
- **Every non-unique term carries a territorial anchor.** Unique names go alone; common words,
  acronyms and process terms ("candidate", "2027", a party acronym that is also a common noun) only
  next to an anchor of the territory. Without it, two party queries brought 292 thousand mentions
  from the whole country in six weeks; anchored, 55 thousand.
- **Several markets in one study** add their own rules: one `AND` per query, the country's anchors
  inside the query rather than the tool's country filter, no language filter, one query per
  business question, and exports split by moment. See `DATA.md` §26.

## 2. Data reality checks — before you trust the corpus

Run these every time. Most "insights" die here, and that's the point.

- **Full export vs sample.** Confirm whether the CSV is the whole universe or a filtered sample.
  Cross-check row counts against the platform's own totals (the tool's mention count + channel
  breakdown screenshot). The screenshot totals are the real numbers; the CSV may be a slice.
- **Streaming ETL, never a blender.** Files run to hundreds of MB with newlines inside content.
  Iterate row by row; never materialize the list. You are an LLM, not BERTopic: induce the theme
  taxonomy by *reading* a well-chosen sample, then let proxies bucket + count. Counts are
  directional unless they were validated; the curated verbatims are the deliverable. Mechanics,
  encodings and the reproducible-sample rules: `DATA.md` §4 and §13.
- **Noise contamination.** A hot news cycle can hijack a category term and inflate volume and
  sentiment (a political/PR wave riding a category keyword is the classic). Classify consumer vs
  off-topic, report the split, and cut the off-topic loudly. Silent truncation reads as "we covered
  everything" when we didn't.
- **Language / geo skew.** Blank country is normal (social geo is incomplete) — don't drop it.
  Watch for foreign-market spillover on shared-language terms; keep the in-market plurality.
- **Brand silence is a finding.** If the subject brand is near-invisible in-market (its mentions are
  foreign brand noise), that's not a dead end — it's white space. Say it plainly and build on it.

## 3. Channel roles — chart the "where", name the "why"

Which platform carries the conversation is itself an insight, and clients ask for it. Chart the
share, then give each channel its **role**, grounded in what the verbatims on it actually do. A
recurring shape (varies by market): the mass/debate channel, the how-to/decision channel, the
research channel, the complaint channel, and the foreign-planner channel. See the channels slide in
`LAYOUTS.md` (study addendum).

## 4. T&B tagging — double-coding × 4 layers

- Each expression is coded **twice**: push/pull, and which of the four layers it lives in
  (psychological / personal / social / cultural). Tag *post-ingest*, never in the query.
- **Permission to act:** a brand moves psychological + personal fully, social partially, and only
  *aligns* with cultural.
- **Read the cultural dictionary against the corpus domain, not only against the subject.** A
  second failure mode showed up in a public-safety-heavy corpus: `patrimonio` was a criminal
  category and `identidad` came from prosecutors' records. Both words look cultural and neither
  was. Before a term goes into the cultural layer, sample where it actually appears.
- **The cultural layer is defined by normative language, not by category vocabulary.** In a craft
  textile category, `artesan*`, `telar`, `bordado` and `tradición` are the *subject*, not a cultural
  motive: the whole corpus talks that way. What makes an expression cultural is the language of
  norms, appropriation, plagiarism, fair pay, authorship, royalties, heritage, who has the right to
  use what. Applying that distinction took one study's cultural layer from 1,607 mentions to 259,
  and only then did it mean anything.
- **No default layer, literal evidence, and `unclear` allowed.** A codebook that sent every
  accusation to "psychological" by default put 71% to 78% of the mentions in one layer, with a
  κ of 0.43 against a blind second coder. Recoded with no default, a literal fragment required
  as evidence for each layer and `unclear` as a valid answer: κ 0.85 on the dominant layer, and
  the largest layer at 44%. A mention without evidence of a layer stays without a layer; it is
  reported apart, never spread across the four.
- **When the query is the vocabulary of the problem, the balance of direction is partly the
  query's.** A corpus collected with the words of an accusation (child labour, exploitation,
  boycott) will come back mostly barrier. Say it on the slide that shows the balance, and where
  possible compare against the brand's own baseline: how much of everything said about the brand
  is about this at all. That ratio was the strongest number of the study where it happened.
- **Protest or conflict subjects: the stance on violence is its own field.** Direction is measured
  toward the mobilisation, with a named target, and a separate field records whether the mention
  condemns violence, justifies it, or neither. "I only condemn the rioters" was coded barrier by some
  agents and no direction by others. Split, it gave the central finding: 17% move closer, 19% away,
  28% condemn violence and 1% justify it, and 78% of those who condemn it do not turn against the
  movement.
- **When the subject is an alternative, a barrier to the conventional product is a trigger toward
  it.** Rejecting conventional antiperspirant for health reasons is a barrier relative to its own
  target, and the reason to buy the natural one. Record the target (`alternative` or
  `conventional`) and read the rejection of the conventional as a push toward the alternative.
- **Motives that can point both ways go in both directions from the start.** In sunscreen, "it
  damages reefs and cenotes" had no barrier code, because the environment only existed as a push.
  Agents split it between no motive and safety until it was unified after the fact.
- **If one category of the scheme takes more than half the corpus, the dictionary is wrong, not the
  corpus.** Check the rules before reporting. It has now happened twice, in two different
  methodologies: a cultural layer at 62% and an effort category at 81%, both caused by rules that
  were broader than their neighbours. This is the same check as the single-label guard in
  `DATA.md` §15, arriving from the other direction. The "where to act" kanban falls straight out of this.
- **A topics layer beside the two axes, in a paid study.** T&B says why and where a motive lives;
  topics say what people talk about. Without them there is no "topics by channel" and no good "in
  real life" slide. Topics are coded by two agents like the axes, and never added to them. The
  approved version of one paid study needed this layer to turn the T&B into a drill-down.
- **Verbatims are real, linked, and sourced** (platform mark + date + link to the post). Never
  invent one. Imperfections stay — they're information.

## 4.6 Coding with agents, and reading by sample

What held up across three markets:

- **An explicit codebook in a file**: theme, relevance, subtheme, tone, level (for football:
  national team, local league, Europe), language, translation, quotable or not, brand mentioned.
  It carries a rule for each edge case agents kept tripping on in a brand study: the brand only
  as an @handle while its product is the post's subject; resale of seasonal items; seasonal posts
  out of season (a "Christmas in July"); template or fan-campaign posts copied word for word (coded
  not relevant); and a brand the tool matched that the truncated text no longer shows (about 5% to
  7% of records).
- **Batches of 200 to 300 posts per agent**, JSONL output validated against the input: same line
  count, same ids, same order, every key present. Assigning codes with a keyword script is not
  coding and is not allowed.
- **Two samples with two jobs.** A random sample fixes precision and volume per theme (posts that use
  the theme's words × the share that really talk about it, with a Wilson interval in the internal
  record). A focus sample, matched on a strict experience pattern, is used only for subthemes, tone
  and quotes. The same product estimates the voice of people behind a brand or an actor: the
  sampled voice base (`DATA.md` §7) × the share coded person and relevant, with its Wilson
  interval. With about 300 per brand the top ranges overlap: brands whose ranges all overlap pair
  by pair are shown as a leading group, never in an exact order.
- **After the full coding, compare the axes by coder on the border themes.** The pilot can pass
  (kappa 0.81 to 0.94) and nine agents in separate batches can still split border cases differently:
  barrier ranged from 48% to 66% and no direction from 13% to 30%, by agent. If the spread passes
  about 15 points, write the rule for those cases and recode only them, blind. In one study that was
  1,711 mentions.
- **Emotion gets a human re-read before it is reported.** Agents read emoji and figurative phrases
  literally. Re-read each emotion class in person voice before it goes on a slide; corrections go
  in an overrides file that the summary script applies, with the codebook version bumped.
- **A pilot batch, blind-recoded, before the agents run.** One batch of about 200 coded by an
  agent and recoded blind by another, with κ per axis. Only when it passes do the other batches
  launch. In one study the pilot passed relevance (κ 0.80) and direction (κ 0.93), and the layer,
  checked the same way after the fact, failed at 0.43: checking it on the pilot would have saved a
  full recode.
- **Below about 20 mentions read, a theme is not shown as a percentage**, unless the whole corpus was
  read. With a census the percentage is real and it goes on the slide. **When the useful corpus is
  small (under about 3,000 posts), code all of it instead of sampling.** It removes the dilemma of
  inflating a number or showing four mentions: in one market the user, frustrated, asked to "invent
  the distribution"; coding the full corpus gave real percentages instead, and that is what shipped.
- **"Moved" is its own emotion, not sadness.** Every emotion list in a codebook carries `moved`
  (in Spanish copy, *conmovido*): tears at an ad, a parade, a reunion, a gift that landed. Coded as
  sadness, they read as grief on the chart. When a person rereads what was coded sadness, a good
  share turns out not to be (crying shown only with an emoji, a figurative "I'll cry", someone else's
  emotion), and the tears at an ad stay in sadness when the list has nowhere else to put them. `moved` only counts when the text says it:
  "made me cry" over an ad is `moved`, a crying emoji alone is not an emotion.
- **Subthemes are their own layer.** The share of a subtheme inside its theme comes from the reading;
  the monthly curve and the channel split come from the full corpus by word rule (or from the
  reading, in a census).
- **Brands are counted behind a double gate**: a term from the topic and a signal from the country.
  Without it, a record book and a city that share a beer's name inflated the counts.
- **Day of the week.** When the question arrives, the useful answer is a heatmap of theme × day,
  crossed with the fixture. The finding there was that conversation follows the calendar of matches,
  not a weekly ritual.
- **Intensity of a moment**: posts per day inside the event window against regular days, over the
  months with data. It lets a deck say "the tournament ran at N times its usual pace" without depending on the size of
  the download. **Download normal days too**, not only the moments: every peak is said as a multiple
  of a comparable day without the event (same weekday, same hour). "We need a normal day to compare
  against" was the user's note when a first cut had only the moments.
- **Read the conversation against the event's clock.** When the category has an event with a time
  (a match, a launch, an episode, a debate, a sale day), measure before, during, at the close and
  the day after, in local time and in five-minute blocks around each event. The real schedule can
  come from public sources (in one case, the automatic match threads of a fan forum carried kickoff
  and broadcaster). It answered a client's hypothesis with data: fans watch during the match, post
  after the whistle (3.7x in the next hour), and the day after is the biggest day.
- **Contradictions are measured, not opined.** When the client senses a paradox ("losing the rival
  matters more than winning"), it is measured in the same corpus with cuts by moment and by network,
  and marked directional. Clients asked for exactly this in a later round: "push more into the
  contradictions".

**Coding costs money: show the budget before launch.** In one study, eight batches of 200 in
parallel used up the account's spending limit halfway, at about 140 to 165 thousand tokens per
batch. Estimate tokens and cost from a measured batch, show them to the user before queueing, and
launch in rounds of about four agents. An agent cut off by a usage limit keeps its progress:
resume it with `SendMessage` ("continue where you stopped, write the output file and validate it")
instead of launching it again from zero.

Agents share the scratch folder, and they overwrote each other's helper files twice, in two
studies, and some wrote their working files outside it. **Give each agent its own folder, as an
absolute path in its brief**, and have the merge validate ids, order and allowed
values batch by batch before anything is added up; that check is what caught it the second time. Agents also return truncated or positional ids in their
summaries, so **quotes are always resolved against the file, never against the summary**. Quotes in
the original language are picked from the unfiltered exports (so local voice is not lost), verified
as a literal substring of the text, and, for X, against their source. In a study that goes public,
quotes or pieces carrying the names of private people are trimmed or dropped; in a study delivered
to the client, public material goes as it is (`LAYOUTS.md`, the gallery).

## 4.5 Before any count goes on a slide

Run the quality gates in `DATA.md` §21. A study does not move to deck while a gate that affects
its main conclusion is failing, and a count without formal validation is called **directional**,
using that word. The evidence hierarchy (`DATA.md` §20) decides the verb: *shows* vs *suggests*.

## 4.7 Search and paid media, the two layers beside the conversation

Search is what people do in private; social is what they do in public. Both paid studies of
October used them, and in both they produced a central finding: what people
search, what they talk about and what brands advertise are three different maps, and the gaps
between them are what a media team can act on ("searched, not talked about"). Search is a standard
layer of every study now, paid or freebie (`PROMPTS.md` flow); the paid-media layer stays for paid
studies. Neither is coded in T&B, and neither is added to the corpus.

**Search** (Searchbuzz for volume in ranges, 48-month series and Share of Search; Google Trends for
daily and hourly series and lift against control days):
- Searchbuzz always, next to Trends, because Trends drops small terms: in one small-market study
  Trends left the client brand below its threshold, with no series, while Searchbuzz showed it as
  the most searched brand of its category, and that contradiction was the finding;
- an anchor term rescales between batteries; it does not measure peaks of small terms;
- topics, not single terms; a mean of at least 10 before a series is read;
- control for the day of the week; one capture per query, kept in the case folder;
- evidence levels: proxy for interest, directional for a comparison, exploratory for a new term;
- **possession of a season**: searches for the brand with the season or its ritual over all the
  brand's own searches, in the season's months of the 48-month series. It separates the brands
  that own the season (ritual brands, a large share) from those that only dominate its volume (mass
  retailers, a share close to zero). "Per 10,000 of the brand's own mentions" does not work for a
  mass brand through the counter: a query with the brand alone never finishes counting
  (`SENTIONE.md` §7);
- the reproducible extraction: the URL builds the search
  (`/keywords?platform=&query=&country=&language=`), wait for it to load, press Export (a download:
  ask first), move the CSV to the case folder; the monthly series, which Export leaves out, is read
  from the chart's ECharts option in the DOM, without downloading (the node marked
  `_echarts_instance_`, its React fiber's `memoizedProps.option`); Share of Search exports its pie
  and its trend separately. TikTok comes without volume, some seeds return nothing, and the same tool covers Mercado Libre, Amazon, Walmart and
  Perplexity, useful for purchase-intent searches. Sending page data to a local receiver is blocked
  in the in-app browser and flagged as exfiltration: do not try it.

**Paid media** (the public ad libraries), coded against the same client hypotheses, so the study can
set what brands promise against what people ask for. What each library keeps, verified on
16 Oct 2026 in public browsing; re-check the date before relying on it:

| Library | Outside the EU and UK |
|---|---|
| Meta Ad Library | only **active** commercial ads, no history; its API does not cover them |
| Google Ads Transparency Center | history by country and date range |
| TikTok Ad Library | does not cover Mexico |

If the study period is over, Meta's paid media is a snapshot of the day of the query, and it is
said that way. In Meta Ad Library, facebook.com clears `localStorage` between searches and Chrome
blocks repeated Blob downloads: return each page's summary through `javascript_tool` as you go.
Creatives are downloaded from the public DOM (the image URL or the video poster of the
chosen cards, from the CDN, with download permission), with each one's Library ID recorded. They
pass the same Quality Gate as the gallery (`LAYOUTS.md`): in one study, three of six fell out.

## 4.8 Two methods in validation: trends and influence history

Two methods came out of real studies in Nov 2026 and are defined in the KB at T&B's level, each with
its definition (theory, axes, clinical tests) and its playbook (protocol and gates). Their prompt
blocks are in `PROMPTS.md`.

- **Cultural Momentum Mapping** (trends): two clocks per topic, the curve (more people talking,
  corrected for corpus growth and relevance, same quarter year on year) and the voice (discover,
  adopt, normalize, tire; and the life moment). The finding is where they disagree.
  `packages/kb/01-methodologies/cultural-momentum-mapping.md`.
- **Historia de influencias / Influence History** (generations): what shaped a generation while it
  grew up, read in today's conversation by vigencia (alive, transformed, inherited, memory), route
  and crossing with the category; the category's absence is measured as white space.
  `packages/kb/01-methodologies/historia-de-influencias.md`.

Neither is double coding like T&B: the trends method codes four independent axes on a weighted
sample, and influence history is multi-axis. What they share with every method here: labels after
ingest, never in the query; `sin_senal` shown and never redistributed; counts from the coded table.

## 4.9 Brands in the conversation: dominance and possession

Two different claims, measured differently, and a deck says which one it makes.

- **Dominance: who carries the conversation.** Measured in social voice only (no web, press or
  blogs), by network and by month, with the study's universe as the anchor. A brand ranking built
  over web and press is a ranking of what media publish. Say the benchmark brand's weight inside
  total voice too, even when it is close to nothing: in one seasonal study it was under 2%, and
  the deck said "almost nothing". Precision by actor enters the ranking, not only relevance: sellers
  and affiliates can be most of a mass brand's seasonal voice (`DATA.md` §12). The people-voice
  estimate and its leading group: §4.6.
- **Possession: who owns the moment.** The share of a brand's own attention that goes to the
  season or the territory. Through search it works (§4.7); through the listening counter it does
  not, for mass brands.
- **Discovered brands.** When the brief asks "which brands", the answer is an open ranking of the
  brands people name besides the benchmark, or the plan says why not. A `brand_named` field coded
  over voice; names normalised (aliases, spellings and handles to one brand); homonyms behind the
  double gate (§4.6); at most 10 voices per thread and at least 3 threads before a brand enters;
  the top five or six shown with their logos, each with a deep read of what people say about it.
- **Each question declares its base.** A question per brand is not answered from a seasonal
  corpus that carries a dozen pieces per brand (`DATA.md` §2).

## 4.10 GEO: the study's questions, asked to AI assistants

GEO is one of the study's sources from the plan on, next to conversation, search, ads and desk
(`DATA.md` §2.8), and it answers the same research questions. It reads what people get when they ask
an assistant instead of a search engine: whether the brand shows up, how it is described, which
brands get recommended and what sources the assistant leans on. In a small market it is often the
layer that makes a quiet brand readable: in one study the three assistants knew the client brand when
it was named and left it out of all six general answers, where the category leader appeared in three.

**Protocol:**
- **The questions, written down before asking**, in the consumer's words and the deck's language:
  the brand by name, the category with no brand ("what is the best X", "which X should I buy"), the
  brand against the leader, and one per research question that a person would actually type.
- **Three assistants at least** (ChatGPT, Gemini, Claude), each with web search on when it has it.
  If one cannot be run (a consent wall for connected apps, a login the user has not done), it is
  written as a limit on its rows and the others run: in one freebie two of three answered, and the
  study did not wait.
- **One new chat per question**, never a thread: an earlier answer steers the next.
- **Each app's default model, with memory and personalisation off.** In one study the account's
  memory pulled two answers toward another country. If a setting cannot be changed, it is written as
  a limit on that row. API or app is recorded per row; the API needs its key from the repo root's
  `.env.local`, like every tool key.
- **Date and mode per answer**, and the full text kept in the case folder (`inputs/geo/`).

**Output table**, one row per assistant × question: whether the brand is named, how it is described
(tone in plain words), which brands are recommended, and which sources are cited. The deck reads it
next to the other sources of the same question, not on a slide of its own at the end.

**Evidence level: directional, a picture of that day.** Answers change with the model and the date,
so the footnote says "answers from <date>". It is not coded in T&B and never added to the
conversation figure.

## 5. Provenance + changelog — how the system evolves

Every study keeps a `PROVENANCE_AND_CHANGELOG.md` in its local folder (`examples/_local/<study>/`).
Start from `templates/PROVENANCE_AND_CHANGELOG.md` and fill it as you work, not at the end.
It's the memory that makes the next study better and lets anyone reconstruct a number months later.
Minimum contents:

1. **Sources consumed** — every input file (briefs, brand decks, transcripts), the listening
   queries run, the corpus totals + channel mix per query, and which engine/kit version built it.
2. **Scope decisions** — the calls that shaped the study (agnostic vs brand, which markets/langs,
   window, the narrative spine, framing) and why.
3. **Method notes** — what was cut as noise, how themes were induced, any caveats on the numbers.
4. **Deck structure** — the slide list.
5. **Changelog** — edits after the first cut, as `v1 → v2` before/after with the reason. Client
   edits count: they teach the kit what the real audience wants.

## 6. Where things live

- **Tracked (public):** the kit — engine, builders, `slides/`, and the four rulebooks
  (`LAYOUTS` · `COPY_RULES` · `ICONS` · this file). Generic templates only.
- **Gitignored (`examples/_local/<study>/`):** the real deck, the raw data, and the provenance
  record — anything with client names, real numbers, or verbatims. Per `AGENTS.md` rule 1, none of
  that ever enters a tracked file.

## The prompting system

The entry-point prompt (a study handoff), these four rulebooks, and each study's provenance record
form a loop: the prompt starts a run, the rulebooks constrain it, the provenance record captures what
was learned, and that feeds the next prompt. Keep the loop closed and the kit compounds.

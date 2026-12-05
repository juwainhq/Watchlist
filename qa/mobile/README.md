# Mobile responsiveness checks

The public collection uses its existing **800px-and-below** breakpoint for the
hamburger/drawer, sticky navigation header, horizontal type tabs, card-text
wrapping, and safe-area-aware 16px gutters. Larger viewports retain the original sidebar, colors, typography,
and layout. The mobile grid uses two columns through 560px, three through 680px,
and four through 800px. A closed mobile sidebar is **not mounted**. While open,
it is a fixed overlay; mobile-only high-priority rules and minimal inline layout
styles prevent a legacy sidebar rule from revealing it or reserving a left gap.

## Regular regression tests

`npm test` includes the mobile menu's focus trap, Escape handling, focus return,
scroll-lock cleanup, desktop-resize cleanup, forced mobile visibility/full-width
layout, sticky-header stacking/anchor offsets, and a stylesheet-scope guard.
Published-title unit tests cover A–Z ordering, independent/combined filters,
search normalization, and immutable record/UUID handling. These checks need no
browser or additional dependencies. Inline-ranking tests additionally cover
category-only UUID writes, all 94 bundled identities, immutable regrouping,
RLS-filtered/failed responses, same-page/storage/Realtime events, stale-read
protection, account re-verification and cleanup. Homepage-card tests add
verified-admin/live-read gating, stable saved/bundled identities, exact labels,
category-only regrouping with preserved fields, and moved-Anime revelation
within the existing rendering budget without duplication or deleted-card revival.
Card-reveal tests cover the half-second long press, movement/scroll cancellation,
normal taps, release-click suppression, dismissal/timeout, keyboard access,
multi-touch, and complete listener/timer cleanup when a card unmounts.
Added-title tests cover the four category labels, exact normalized title/alias
matching, media-kind/year separation, MAL identity, missing legacy metadata,
pre-existing duplicate categories and immutable/current database records.
Admin publication tests cover complete fresh-draft defaults, independent saved
identities, metadata/MAL-field isolation, insert-only consecutive entries,
unconfirmed UUID responses, and confirmation text independent of the next draft.
Recently Added tests cover the immutable newest-ten limit, actual timestamp/time
zone ordering, stable UUID ties, missing-date handling, and unchanged recency on
re-ranking/enrichment. Genre tests cover provider/manual separators, compound
names, exact case-insensitive matching, multi-select OR, combined search/category
filters, per-tab options, full Anime datasets, and genre-aware cache revalidation.

## Optional browser comparison (Linux sandbox)

Install the optional test tools without changing the lockfile or app dependencies:

```sh
npm install --no-save --package-lock=false playwright-core@1.65.2 @sparticuz/chromium@158.0.0 pngjs@7.0.0
npm run build
npm run preview -- --mode pages --port 5173
```

Keep the preview running. **Before editing the app**, capture the known-good
build in a second terminal:

```sh
node scripts/mobile-smoke.mjs baseline
WATCHLIST_QA_FALLBACK=1 node scripts/mobile-smoke.mjs baseline
```

Rebuild after making changes, then compare against those original captures:

```sh
npm run build
node scripts/mobile-smoke.mjs check
npm run refresh:pages-fallback
WATCHLIST_QA_FALLBACK=1 node scripts/mobile-smoke.mjs check
```

The full `check` includes homepage-card re-ranking and hover/long-press access,
admin publish/reset, already-added search badges, Recently Added and genre
filtering. To run focused checks
without creating or changing visual baselines:

```sh
node scripts/card-ranking-smoke.mjs
WATCHLIST_QA_FALLBACK=1 node scripts/card-ranking-smoke.mjs
node scripts/card-editor-reveal-smoke.mjs
WATCHLIST_QA_FALLBACK=1 node scripts/card-editor-reveal-smoke.mjs
node scripts/admin-publish-smoke.mjs
WATCHLIST_QA_FALLBACK=1 node scripts/admin-publish-smoke.mjs
node scripts/added-titles-smoke.mjs
WATCHLIST_QA_FALLBACK=1 node scripts/added-titles-smoke.mjs
node scripts/collection-tools-smoke.mjs
WATCHLIST_QA_FALLBACK=1 node scripts/collection-tools-smoke.mjs
```

When comparing **pre-genre-row** captures, use `WATCHLIST_QA_HIDE_GENRE_ROW=1`
with `check`. This explicitly hides only the approved new row during historical
public-layout captures, so unrelated styles/geometry can still compare exactly.
It is reported as an approved visual exclusion, is forbidden in baseline mode,
and does not affect the separate genre scenarios: those assert the real row is
visible at desktop and all ten mobile widths. No baseline is replaced and no
pixel tolerance is relaxed. For baselines already containing the row, omit it.

`WATCHLIST_QA_URL` can override the default
`http://127.0.0.1:5173/watchlist/`. All collection data, configuration and artwork
are mocked. Admin publication and detail/homepage-card ranking scenarios also
mock Auth and insert/category writes. Realtime checks mock WebSocket frames,
including a separate visitor browser context.
Other external requests are blocked, and unexpected external writes
fail the check; it never imports titles or writes to the production database.
With `WATCHLIST_QA_FALLBACK=1`, the script starts a temporary, read-only server
that serves the repository's original `index.html` and snapshot files, not a
Vite-transformed page. `/src/main.jsx` deliberately returns 404, exercising the
actual branch-source fallback loader. Both CSS and JS snapshot loads are
asserted. This is important for repositories using Pages' legacy branch source.
Run browser checks sequentially, especially on their first run: serverless
Chromium extracts a shared temporary executable.

Screenshots, metrics and the JSON report go into ignored `results/build/` or
`results/fallback/` directories. `WATCHLIST_QA_OUTPUT` can select a separate
capture directory; `WATCHLIST_QA_DESKTOP_WIDTHS` can narrow desktop checks for
diagnostics (comma-separated widths). Baseline mode refuses to overwrite existing captures; archive them
before establishing another baseline. Do not capture a new baseline from a
modified build just to make a comparison pass. Keep the same browser/tool
versions for before/after comparisons. `npm ci` removes the optional tools again.

## Coverage

- Desktop: 801, 1024, 1280, 1440 and 1920px, both TV Shows and Anime. Sampled
  computed styles and element geometry must match **exactly**. Full-page PNGs
  also compare, allowing only small fixed-gradient/compositor rounding (no
  channel delta over 16/255, average channel delta below 0.1/255).
- Mobile: 320, 360, 375, 390, 430, 560, 600, 680, 768 and 800px. Checks include
  poster targets that never shrink versus baseline, no page overflow, edge padding,
  unbroken/long card text, one-row scrolling tabs, and selected-tab visibility.
- All four content types at 320, 560, 600 and 800px; missing/pending posters at
  320, 390 and 768px, including complete titles below the placeholder.
- Sticky header: scroll to multiple positions (including the bottom) at every
  mobile width, assert header top=0 and visible hamburger/Admin controls. Use
  actual taps to open/dismiss the drawer without a scroll jump and follow Admin
  from the scrolled page. Existing modal overlays must still cover the header.
- Admin published titles: mock a signed-in test session and all sixteen
  type/category combinations. Verify A–Z order, search, combined filters,
  empty/reset states, preserved add-title drafts, and responsive controls at
  320/390/768/1280px. Locally mocked DELETEs verify cancellation, denied-write
  preservation, and successful deletion by the original filtered UUID. No real
  credentials or production rows are used; metadata-provider requests must stay
  at zero while searching saved titles.
- Recently Added: ten newest database timestamps, scrambled response order,
  all types/categories, poster/date/type/category display and placement above
  the full A–Z list. Main-list filters do not hide recent additions. Cancelled,
  denied and confirmed UUID deletes from either list preserve/update both views;
  successful deletion fills the next newest slot and preserves the add-title
  draft. Publishing puts the new title in the recent section immediately.
- Genres: dynamic per-tab tags (including nonstandard fixture genres), exact
  multi-select OR matching combined with category/search, genre-only **All**,
  keyboard/focus and 44px mobile targets, horizontal scrolling without page
  overflow at all ten mobile widths, missing genres and empty tabs. Filtering
  finds an unmounted final Anime card without losing its 30-card batch budget.
  Genre-only database changes revalidate through the light index, removed
  selections are pruned, and cached tags/cards render before held live reads.
  Re-ranking preserves selected genres; explicit **Show** clears them.
- Admin publication/reset: consecutive manual entries and TMDB/AniList imports
  cover all four content types. After confirmation, every field, preview, search
  result/error/loading state and hidden Anime/MAL identity/personal field resets;
  type/category/provider defaults are TV Shows/Favorite/TMDB. The message and
  detail link still identify the submitted title. Rapid duplicate submits and
  lookup/publish races cannot reuse a draft. Late search responses cannot refill
  it or erase a newly typed entry. Failed/empty-response saves retain the complete
  draft. Every successful request is a distinct insert, never an update/upsert of
  a preceding show, on desktop and mobile without navigation or refresh.
- Inline re-ranking: public and non-admin detail pages have no edit control;
  admin membership must finish verifying before the dropdown appears. All four
  categories and content types, bundled TV/K-Drama/movie entries, optimistic
  labels, confirmed messages, denied/empty-save rollback and retry, reload/back
  navigation, sign-out in another tab, and 320/390/768px controls are exercised.
  Category-only writes preserve notes/artwork/scores/status. Bundled entries
  never duplicate or insert a saved show. A same-browser homepage is updated
  with Realtime deliberately unavailable (storage event); independent visitor
  home/detail pages are updated by mocked Postgres Changes frames without
  sharing the admin's login or local storage.
- Homepage-card re-ranking: visitors and non-admins have no controls or editable
  card class; pending membership and cached-only collection reads cannot enable
  editing. All four exact dropdown options, content types, and bundled originals
  are covered. Saves must be category-only, move cards without navigation or
  duplicate rows, and keep search/filter state. Persistent feedback survives an
  empty filtered source; the explicit **Show** action reveals the destination.
  Denied and empty-response writes offer retry, pending writes cannot duplicate,
  and confirmed changes survive reload and update same-browser/independent
  Realtime visitors. Anime destinations preserve the incremental card budget,
  including a previously unpaged section. Controls are separate from poster and
  title links; keyboard focus survives a card move, mobile targets fit at
  320/390/768px, and signing out during a save cannot restore admin controls.
- Drawer: slide animation, reduced motion, inert background/unmounted closed sidebar,
  focus trapping/return, Escape/backdrop/close-button/category dismissal,
  restored scrolling, desktop resize, and short landscape scrolling.
- Force-hide regression: at 320, 360, 375, 390, 430, 560, 600, 680, 768, 799
  and 800px, inject conflicting legacy `!important` rules **after** the app CSS.
  A closed sidebar must be absent from the DOM. Main content must remain exactly
  viewport-wide with a zero left offset when closed, open, and closed again.
  The visible hamburger opens a fixed, full-height overlay; both X and outside
  taps must remove it. The page must never overflow horizontally.

The initial mobile-only change was compared against the unmodified build of
`b46c5473ee3c7a5084a29eee3d5bd4e41188c40f`. The original compiled stylesheet also
remained byte-for-byte intact, with the mobile-only rules appended afterward.

The force-hide follow-up was compared against the unmodified branch-source
snapshot at `595ecf3acf5675e6aba88942a944d9198c9cb5b3` in both deployment modes.
Capture readiness waits for saved-title counts, artwork, styles and animations
to settle; comparisons must not mix pre-load and post-load tab geometry.

The published-title tools and sticky-header follow-up were compared against the
unmodified branch-source snapshot at
`11fc53cace975b946753d368a1d8237ef441e0ce`, captured separately in
`results/before-current/` before app changes. Both build and fallback checks
passed against those captures, with identical sampled public desktop styles and
geometry and zero significant pixel differences. All mobile sticky-header and
mocked admin checks passed in both modes, with no page errors, focus warnings,
metadata-provider searches from saved-title filtering, or production writes.
The clean-install regression suite passed **121/121** tests; the refreshed
fallback snapshot (`795bbd82abd3`) matches the clean build's JS and CSS.

The inline re-ranking change uses a separate pre-change capture of the
unmodified `4cad924423bfe809d08a829b8b252d9176dc4d36` branch-source snapshot in
`results/before-reranking/`. The inline-ranking build/fallback comparisons, before the subsequent requested
logo refresh, preserve sampled public desktop geometry/styles exactly and have
zero significant pixel differences. Capture readiness also waits for the independent saved-title and
bundled-category loads to become idle and paint, without relaxing the existing
visual-comparison tolerance. All inline-ranking scenarios use local fixtures;
no test re-ranks a production title. The additive production migration was
verified separately using schema/policy/grant/publication reads, and its new
override table was empty after setup.

The requested thin-outline bookmark refresh was compared separately against a
pre-icon-change build in `results/before-outline-logo/`. At 390px and 1280px,
collection, admin and detail headers keep the same markup (apart from the
bookmark’s `fill`/`stroke-width` attributes), size, color, position and text.
Both build and raw-fallback screenshots have zero changed pixels outside the
bookmark silhouette; the footer icon is untouched. Inline-ranking scenarios
were rerun successfully against both final, combined deployment modes. The
older full-page captures intentionally contain the filled logo, so an exact
comparison to those captures will now report this approved icon change; do not
replace historical captures or weaken the comparison tolerance to hide it.
The outline-logo follow-up’s clean-install regression suite passed **139/139**
tests, and its fallback snapshot `1f4e7d106237` matched that build.

## Loading-speed regression checks

The performance follow-up preserves the pre-performance outlined-logo snapshot
`1f4e7d106237` in `results/before-performance/assets/`. Original captures are
retained. Settled comparisons use `results/before-performance/verified/`,
captured from those **unchanged preserved assets**, not a post-edit build:

```sh
WATCHLIST_QA_FALLBACK=1 \
WATCHLIST_QA_BASELINE_ASSETS=qa/mobile/results/before-performance/assets \
WATCHLIST_QA_OUTPUT=qa/mobile/results/before-performance/verified \
node scripts/mobile-smoke.mjs baseline
```

This optional preserved-assets flag only works in raw-fallback baseline mode.
Settled screenshots now scroll through the fixture to activate lazy posters
before returning to the top; otherwise comparing off-screen skeletons to loaded
artwork would not test the final design. At 1920px Chromium’s legacy CSSOM can
serialize the same computed `auto` margins as either zero or used pixel values,
while geometry and Typed OM are identical. The harness compares computed auto
keywords through Typed OM and still checks all used element rects exactly.
No visual-comparison tolerance was relaxed. Build and raw-fallback checks pass
at all five desktop widths and all ten mobile widths; the existing navigation,
filter/deletion and inline-ranking scenarios still pass.

A separate **420-title** fixture checks loading behavior without first scrolling
through the page. With the optional browser tools and preview already running:

```sh
node scripts/performance-smoke.mjs
WATCHLIST_QA_FALLBACK=1 node scripts/performance-smoke.mjs
```

It verifies 30 initial cards, at most 30 per additional batch, all 420 titles
reachable without duplicates, visible-only poster requests, grey skeletons
without layout shift, full-dataset search/filter/random picks, 30-card direct
category links, preserved mobile grids, and deferred admin/detail chunks. Warm
visits render before deliberately delayed HTTP responses and use only a small
index; category/deletion changes revalidate without a full download. Cached
content remains usable with a visible outage warning and recovers on focus.
Blocked localStorage is tested too. All HTTP and WebSocket requests are mocked;
no performance test reads/writes the production collection.

Observed fixture results in both deployment modes: **30 initial cards**, **6
initial poster requests**, **1 cold full-data request**, and **0 warm full-data
requests** (one lightweight index request). The initial minified JS entry fell
from about **615 KB to 290 KB**; the SDK is now a separate ~219 KB chunk, and
admin/import/detail chunks are deferred. Entry-only savings must not be confused
with the total transfer after all requested service/route chunks load. Browser
reports are in `results/before-performance/` and `verified/`; the initial capture
directories were not overwritten. Unit coverage also includes TTL/project
isolation, coalescing, stale-write protection, malformed/private cache payloads,
quota/disabled storage, partial index fetches, compression round trips and every
Pages fallback chunk.

The performance follow-up passed **154/154** tests after a clean `npm ci`.
Its production build and all eight branch-source snapshot assets matched at
version `e08e5f3baaf7`; both browser performance modes and all layout/feature
checks passed, with zero production writes.

## Homepage-card re-ranking regression

The card-editor change uses a fresh pre-change capture of
`485a93dceddb6ae0fefbcf07431484e1d915f5bb` in
`results/before-card-reranking/`, preserving the approved taller outlined logo
and previous performance work. These captures were taken before editing and
were not replaced with the new build. Both Vite-build and raw-fallback full
checks pass: ten desktop comparisons (five widths, two tabs) have identical
sampled styles/geometry and **zero significant changed pixels**, and all ten
mobile widths, navigation, Admin management, detail re-ranking, and homepage
card scenarios pass. There are no page errors, focus warnings, or production
writes. Dedicated card-only reports are retained alongside the full reports.

Both 420-title performance checks also pass with **30 initial cards**, **6
initial poster requests**, **1 cold full-data read**, and **0 warm full-data
reads / 1 lightweight index request**. All titles remain reachable; full-data
search/filter/random selection, direct section links, cached outage recovery,
blocked storage, visible-only artwork and deferred route chunks are preserved.
The moved-Anime-card path separately verifies that revealing a destination does
not mount the entire list.

The homepage-card change passed **162/162** tests. Its production build and
all eight raw-fallback assets matched snapshot **`9f2eaa07c4af`**. Reports and
screenshots remain ignored local QA artifacts; all browser Auth, writes and
Realtime frames use local fixtures, not production credentials or title edits.
No additional schema migration is needed for homepage controls.

## Admin publish/reset regression

The new `admin-publish-smoke.mjs` scenarios reproduced a duplicate-submit race
before the fix, then passed in both build and raw-fallback modes. Local inserts
verify that the first row stays unchanged while subsequent titles receive new
UUIDs; the complete draft/search reset happens only after a valid confirmation.
Tests also hold metadata requests, exercise failed/empty responses, and start
editing the next draft while delayed callbacks and collection refreshes settle.
Dedicated reports/screenshots are in `results/admin-publish-reset/`.

Full build/fallback checks were rerun against the preserved public captures in
`results/before-card-reranking/`: all ten desktop comparisons have zero
significant pixel changes, all ten mobile widths pass, and Admin management,
detail/homepage re-ranking and publish/reset scenarios pass with no page errors
or focus warnings. Both performance modes preserve the 420-title fixture's
30-card initial batch, 6 initial poster requests, 1 cold full-data read and 0
warm full-data reads. All data and writes are mocked; production writes are zero.

The admin-reset follow-up passed **168/168** tests after a clean `npm ci`.
Its production build and all eight fallback assets matched **`24589bce3a78`**.
No new dependency, database migration, Auth or policy change was required.

## Recently Added and genre-filter regression

A fresh raw-fallback baseline of snapshot `24589bce3a78` was captured before
these additions in `results/before-recent-genres/`. Both focused collection-tools
runs and the full build/fallback checks pass. Historical comparisons use the
explicit genre-row exclusion described above: all ten desktop comparisons have
identical sampled styles/geometry and zero significant pixel changes outside
that requested addition. All ten mobile widths, navigation, Admin list tools,
detail/homepage re-ranking and publish/reset checks pass. Dedicated genre
scenarios always render the new row normally, including long scrollable labels.
Recent additions use actual `created_at` values retained as validated public
`createdAt` fields; no extra admin query or client-generated creation date is
needed. The existing small public index additionally checks genres so cached
filter options do not stay stale after a genre-only metadata change.

Both 420-title performance runs pass with the new row **visible**. It can put the
first poster just below the fixture's 900px fold: the initial **0** artwork
requests are correct visible-only behavior. The check asserts those posters
stay deferred, reveals only the first row, then observes **6** poster requests
and the same fixed grey skeletons. It does not hide the genre row or eagerly
request off-screen images. Results retain **30 initial cards**, 30-card scroll
batches, all 420 titles reachable, **1 cold full-data read**, and **0 warm full-data
reads / 1 lightweight index read**, including cached outage recovery and blocked
storage. Reports record initial and first-visible poster counts separately.

The combined suite passes **182/182** tests after a clean `npm ci`; the build and
all eight fallback assets match **`92e714634b34`**. Reports/screenshots are in the
ignored `results/before-recent-genres/` directory. All browser sessions, data,
provider lookups and writes are mocked; production writes, page errors and focus
warnings are zero. No new app dependency, schema, Auth or policy change is needed.

## Homepage pencil visibility regression

Only an authorized admin's hovered card reveals its existing pencil on a
fine-pointer device. On touch/pen input, a 500ms hold reveals that card's pencil
without following the poster link on release; the admin then taps the existing
native category dropdown. Short taps (including the hidden pencil's old hit
area) still open details, and native scrolling is never prevented. Moving more
than 10px cancels a hold. Another card/outside input, scrolling, Escape, focus
loss, selection, or four seconds after release dismisses the touch reveal.
Keyboard Tab access remains visible while the select has keyboard focus. Idle,
non-hovered, and unrelated saving cards have no pencil hit area or visible icon;
visitors/non-admins still have no editor in the DOM.

The focused browser check exercises these gestures at 320, 390, 768 and 1280px,
plus keyboard and confirmed category-only saves. To also compare card appearance,
capture **before editing** into a fresh directory (baseline mode refuses to
overwrite existing card captures):

```sh
WATCHLIST_QA_OUTPUT=qa/mobile/results/before-card-editor-reveal node scripts/card-editor-reveal-smoke.mjs baseline
# After editing and rebuilding, use the same original captures for both paths:
WATCHLIST_QA_OUTPUT=qa/mobile/results/before-card-editor-reveal node scripts/card-editor-reveal-smoke.mjs
WATCHLIST_QA_OUTPUT=qa/mobile/results/before-card-editor-reveal WATCHLIST_QA_FALLBACK=1 node scripts/card-editor-reveal-smoke.mjs
```

The preserved pre-change captures come from `57ab13678c6af5b3e675eb641a1d128baa627c70`.
All eight admin/visitor card comparisons require identical geometry, text/link
styles and pixels, excluding only the admin pencil's requested visibility area.
No card dimensions, artwork, typography, metadata, category choices or save
behavior are changed. Both complete build/raw-fallback checks also pass against
the original commit's public snapshot: ten desktop comparisons have identical
styles/geometry and zero significant pixel changes, all ten mobile widths pass,
and the existing navigation, detail/card ranking, publish/reset, Recent10 and
genre scenarios remain passing. Both performance modes preserve 30-card Anime
batches, visible-only artwork and cached collection reads.

A clean `npm ci`, **191/191** tests, production build and all eight fallback asset
byte checks pass at snapshot **`60de0448545e`**. Reports and screenshots stay in
the ignored results folder; Auth, data and writes are local fixtures. Production
writes, page errors and focus warnings are zero. No dependency, schema, Auth or
policy change is required.

## Already-added search results

The admin lookup reuses its uncached, paginated Supabase `shows` subscription to
label matching TMDB/AniList results **Already added · [current category]**. It
never uses the management list's active filters or the bundled originals as
proof of a saved database row. Exact normalized/alternate titles match within
movie/TV/anime identities; known different release years and conflicting MAL
IDs do not match. TV Shows/K-Dramas share TMDB's TV identity, and stable MAL IDs
recognize translated/renamed imports without confusing AniList native IDs.
Existing duplicate rows list their distinct categories in public section order.
No schema, Auth, RLS, provider credentials or publish behavior is changed.

The focused `added-titles-smoke.mjs` check mocks more than 500 saved titles to
verify pagination and no per-result DB reads. It checks current labels and
updates after a category event, an explicit local publication and deletion,
independence from management filters, loading/error/retry states, and unchanged
keyboard/touch selection with Publish still available. Screenshots cover
1280px and 390px; layout checks also cover 320px and 768px. Both provider result
lists remain selectable, and search/selection alone never sends a write.
All Auth, database and provider responses are local fixtures, not production.
Reports/screenshots stay ignored in `results/added-titles/`.

The added-badge follow-up passes **201/201** unit tests. Focused badge and
publish/reset browser checks pass on both the production build and raw Pages
fallback; the eight original admin/visitor card appearance comparisons and
hover/long-press scenarios also remain passing in both paths. The production
build and all eight fallback assets match snapshot **`0d9232a52009`**. All
production writes are zero; no app dependency or database change is needed.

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
browser or additional dependencies.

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

`WATCHLIST_QA_URL` can override the default
`http://127.0.0.1:5173/watchlist/`. All collection data, configuration and artwork
are mocked. Other external requests are blocked, and unexpected external writes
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

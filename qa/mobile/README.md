# Mobile responsiveness checks

The public collection uses its existing **800px-and-below** breakpoint for the
hamburger/drawer, horizontal type tabs, card-text wrapping, and safe-area-aware
16px gutters. Larger viewports retain the original sidebar, colors, typography,
and layout. The mobile grid uses two columns through 560px, three through 680px,
and four through 800px.

## Regular regression tests

`npm test` includes the mobile menu's focus trap, Escape handling, focus return,
scroll-lock cleanup, desktop-resize cleanup, and a stylesheet-scope guard. These
checks need no browser or additional dependencies.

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
```

Rebuild after making changes, then compare against those original captures:

```sh
npm run build
node scripts/mobile-smoke.mjs check
```

`WATCHLIST_QA_URL` can override the default
`http://127.0.0.1:5173/watchlist/`. All collection data, configuration and artwork
are mocked. Other external requests are blocked, and unexpected external writes
fail the check; it never imports titles or writes to the production database.

Screenshots, metrics and the JSON report go into the ignored `results/`
directory. Baseline mode refuses to overwrite existing captures; archive them
before establishing another baseline. Do not capture a new baseline from a
modified build just to make a comparison pass. Keep the same browser/tool
versions for before/after comparisons. `npm ci` removes the optional tools again.

## Coverage

- Desktop: 801, 1024, 1280, 1440 and 1920px, both TV Shows and Anime. Sampled
  computed styles and element geometry must match **exactly**. Full-page PNGs
  also compare, allowing only small fixed-gradient/compositor rounding (no
  channel delta over 16/255, average channel delta below 0.1/255).
- Mobile: 320, 360, 375, 390, 430, 560, 600, 680, 768 and 800px. Checks include
  larger poster targets versus baseline, no page overflow, edge padding,
  unbroken/long card text, one-row scrolling tabs, and selected-tab visibility.
- All four content types at 320, 560, 600 and 800px; missing/pending posters at
  320, 390 and 768px, including complete titles below the placeholder.
- Drawer: slide animation, reduced motion, inert background/closed sidebar,
  focus trapping/return, Escape/backdrop/close-button/category dismissal,
  restored scrolling, desktop resize, and short landscape scrolling.

The initial mobile-only change was compared against the unmodified build of
`b46c5473ee3c7a5084a29eee3d5bd4e41188c40f`. The original compiled stylesheet also
remained byte-for-byte intact, with the mobile-only rules appended afterward.

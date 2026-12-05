# Watchlist

A public static watchlist for GitHub Pages. It displays the original bundled titles alongside published records in Supabase. TV Shows, K-Dramas, Movies and Anime each have Favorites, Liked, Decent and Disliked sections. An authorized admin can sign in with Supabase Auth, search TMDB or AniList in the browser, edit the imported fields, and publish them, or import a MAL anime XML export. No Node server is needed for the site.

## Supabase setup

This branch is configured for the selected Supabase project using its **public anon key** in `public/watchlist-config.json`. The initial schema is in `supabase/migrations/20261204000000_create_watchlist_shows.sql`. The additive `20261204010000_add_anime_and_mal.sql` migration enables Anime and adds constrained, nullable MAL fields without changing existing data, Auth, grants or RLS policies. The additive `20261204020000_track_anime_metadata.sql` migration adds a nullable Anime metadata-state marker for safe background resumption; it does not modify existing records, Auth, grants or policies. The additive `20261204030000_add_inline_ranking.sql` migration adds admin-protected category overrides for bundled titles and publishes category changes through Supabase Realtime; it does not change existing rankings, notes, scores, Auth users, or existing policies. All four migrations have been applied to the selected project. Together they define:

- `shows`: `id`, `title`, `type` (`TV Show`, `K-Drama`, `Movie`, `Anime`), `category`, `poster_url`, `description`, `genre`, `tmdb_rating`, plus `release_year`, `note`, and `created_at`. Anime has a unique optional `mal_id`, `mal_rating` (community score), `mal_score` (personal 1–10 score), and `watch_status` (personal list status, not airing status). A nullable `mal_metadata_state` tracks XML background work (`pending`, `ready`, or `failed`); null preserves legacy/manual behavior. Anime never writes a score to `tmdb_rating`.
- `watchlist_admins`: the IDs of Supabase Auth users allowed to manage the watchlist.
- `bundled_title_categories`: a unique `(type, title)` key and `category` for original bundled entries. Only explicit re-ranks create a row; the original 94 entries, artwork and notes stay bundled. Public reads and admin-only insert/update policies use the same admin membership check.

Row-level security allows everyone to read shows. Only authenticated users listed in `watchlist_admins` can insert, update, or delete shows; each signed-in user can only read their own admin membership. MAL upserts use the same admin-only insert/update policies; no browser user can write the admin list. Do not disable these policies or use a service-role key on the frontend. The project currently permits account registration, but registering alone **does not** grant admin access.

To enable admin access:

1. In the Supabase Dashboard, open **Authentication → Users** and create an email/password account, or use an existing account you control. Set your desired password there; it is not stored in this repository. Because the requested password was shared in chat, a new, strong password is recommended.
2. Copy the user's UUID. In the Supabase Table Editor, add a row to `watchlist_admins` with that UUID in `user_id`. This must be done from the Dashboard or another trusted administrator, not from the public app.
3. Open **Admin** on the site and sign in with that account's email and password. If you see “not authorized,” check the membership row and the RLS policies.

For another Supabase project, apply all SQL migrations in filename order using the Supabase SQL editor and update the public URL and anon/publishable key in `public/watchlist-config.json`. Do not reapply the migration to the already-configured project. Accounts and Firestore records from the previous version are not automatically migrated; export/import any existing records separately. The original bundled collection remains visible.

## TMDB setup

Set `tmdbApiKey` in `public/watchlist-config.json` to a TMDB **v3 API key**. Search and title details then load directly from TMDB in the browser; manual entry still works without it. Everything in that JSON and every browser request is public. The TMDB key can be copied and abused, so use an appropriately restricted key if available and monitor quotas. The Supabase anon key is public by design; security depends on Auth and row-level security, not hiding it. **Never** put a service-role key, admin password, or other secret in the config or repository.

In Admin, **Search by title** searches automatically after a short pause (at least two characters). It searches movies and TV together; K-dramas are TV series on TMDB. You can include a release year, such as `Pay it Forward (2000)`. Select a match to import its title, year, description, genres, rating and `image.tmdb.org` poster URL. The content type is detected from the selected result and remains editable. API-key, connection and rate-limit failures show an error with a retry option instead of an empty result list.

Search results that match your saved Supabase collection show a small
**Already added · Favorites/Liked/Decent/Disliked** badge with their current
category. The check uses the full live database collection, independently of the
published-list filters, and updates after publication, deletion or re-ranking.
It does not make a database request for every result. Matching uses exact
normalized titles/alternate names, media kind and known release years; anime
imports also match by MAL ID, even when their English and XML titles differ.
The badge is informational: the result remains selectable and the existing
import/edit/publish flow is unchanged. While the collection is loading or cannot
be checked, a status/retry message is shown instead of claiming a match is new.

At the top of **Make it yours**, the highlighted **My Take** dropdown offers exactly **Favorite**, **Liked**, **Decent**, and **Disliked**. This personal rating is separate from the numeric TMDB score; Favorite maps to the public **Favorites** section. The form shows the selected content type and destination before publishing. After a successful save, a visible confirmation names the submitted title and destination (for example, **Psych has been added to TV Shows → Favorites.**) and links directly to that public section. Public sections have prominent **Favorites**, **Liked**, **Decent**, and **Disliked** headings under each content-type tab.

After a confirmed **Publish to site**, the add-title form and poster preview
reset completely: title, year, description, genre, rating, poster URL, note and
Anime/MAL fields are cleared; content type returns to **TV Shows**, My Take to
**Favorite**, and metadata source to **TMDB**. The provider search box, results,
loading state and lookup errors are cleared too. The success confirmation keeps
the title and destination that were actually submitted, even while you start
the next entry. No page refresh is needed.

Each manual publication inserts a new record rather than updating the previous
entry. Repeated submits and overlapping detail imports are blocked, and late
lookup responses cannot refill a reset draft. A failed or unconfirmed save
preserves the draft instead of clearing it. If the response is unconfirmed,
check **Your published titles** before retrying, since the write may have arrived.

At the top of **Your published titles**, **Recently Added** shows the last **10** saved titles across all content types, newest first by the database's `created_at` timestamp. Each card has its poster thumbnail, title, type, category, date added and a **Delete** button. It refreshes after publishing/importing and deleting; deleting a recent title removes it from both lists only after confirmation, then fills the open slot with the next newest title. Re-ranking or metadata recovery never makes an old title look newly added. Missing/invalid dates sort last and are labeled unavailable, rather than guessed. Recent additions stay visible independently of the management list's search/type/category filters.

Below that section, the full published list keeps its **A–Z order** and refreshes after publishing or MAL import. Its separate **Search published titles** field searches saved title names locally (case/accent-insensitive), without calling TMDB/AniList or changing your add-title draft. Content-type buttons (**TV Shows, K-Dramas, Movies, Anime**) and category buttons (**Favorites, Liked, Decent, Disliked**) combine with the search; **All types**, **All categories**, and **Reset filters** let you widen the results again. A live result count and clear empty state show what is being displayed. Each card has a **Delete** button with a confirmation prompt. The card is removed only after Supabase confirms the deletion; existing admin-only RLS policies apply. The original bundled titles are stored in `src/seed.js`/`src/data.js`, not Supabase, and are unchanged by this panel.

## Filter the collection by genre

Each homepage tab (**TV Shows, K-Dramas, Movies, Anime**) has a horizontally
scrollable row of genre tags. The options come from that tab's actual saved and
bundled titles, not a fixed list. Genres are deduplicated and sorted A–Z; common
manual-entry separators work alongside the providers' middle-dot format.

Select multiple tags to match **any selected genre**: Comedy + Romance shows
titles with Comedy **or** Romance. Genre selection combines with the existing
category filter and title search, so **Liked + Drama + a title search** applies
all three constraints. The genre row's **All** button clears only genres, leaving
the category/search intact. Switching content tabs starts with all genres; the
empty-state **Clear filters** button resets all three filters.

Filtering and result counts use the complete dataset, including Anime titles
not yet rendered in its 30-card batches. Tags remain available when other
filters have no matches; titles without genre metadata appear under **All**.
Filters are local and do not trigger metadata searches or additional database
requests. Cached data supplies tags immediately, with live genre changes checked
by the existing lightweight collection refresh. If a genre disappears from a
tab, its selection is removed rather than leaving an invisible filter. Public
posters, card re-ranking, detail links and normal incremental loading are kept.

## Quick re-ranking on homepage cards

Sign in through **Admin** with an authorized `watchlist_admins` account, then
return to the homepage. Hover over a poster card to reveal its small pencil;
only that card shows an icon, and moving away hides it. On touch screens,
**long-press the card for about half a second**, release, then tap the revealed
pencil. A normal tap still opens details; scrolling, tapping elsewhere, or a few
seconds of inactivity hides the pencil. Idle cards remain icon-free.
Keyboard users can Tab to the pencil to reveal and operate the native category
dropdown: **Favorite, Liked, Decent, Disliked**. Poster and title links still open
details normally.
Visitors and signed-in non-admins see no card editor or added card styling.
Controls appear only after admin membership and the relevant live collection
read are verified, never from cached data alone; signing out or changing
accounts hides them.

Selecting a different category starts the Supabase save immediately, without a
Save button or detail-page visit. Controls are disabled during the request.
After a matching database response confirms the change, the card moves to its
new section; the page does not navigate or clear the current search/filter.
A persistent homepage message shows saving, success, or an unconfirmed/failed
save with **Retry category save**, even when the move removes the last card
from the filtered view. **Show Favorites/Liked/Decent/Disliked** is an optional
explicit action that clears search/genre filters, selects the destination, and
scrolls there.
An unconfirmed response never reports success; retrying the same choice is safe.

This works for saved titles across all four content types and original bundled
titles, using the same category-only UUID/override path described below. Notes,
artwork, metadata and personal MAL fields are untouched, and originals are not
inserted as duplicate saved shows. Anime keeps its incremental rendering: a
just-moved title can be revealed without mounting the whole destination list.
The existing detail-page editor remains available as well.

## Re-rank directly from a detail page

Visitors (including signed-in accounts without `watchlist_admins` membership)
see only the current **My Take** category. No edit control is rendered. After
signing in as an authorized admin, open any title’s detail page and use the
category dropdown beside the label: **Favorite, Liked, Decent, Disliked**. There
is no separate Save button or admin-panel round trip.

Selecting a category immediately previews it and starts a Supabase save. The
control is disabled while saving; a small confirmation appears only after a
matching database row is returned. Failed/unconfirmed saves restore the last
known category on screen and offer **Retry save**. A lost response may still
have committed; retrying the same category is safe. The control remains hidden
until admin membership and the stored category are verified, and disappears
when signing out or changing accounts.

Saved titles update **only `shows.category`**, targeted by their actual UUID.
Bundled titles upsert only their category in `bundled_title_categories`, so they
move between homepage groups without duplication or changes to the bundled
source. Neither path changes notes, posters, metadata, MAL personal scores,
watch status or community ratings. Re-importing MAL XML retains its existing
score/status-to-category mapping and can replace a manual category choice.

Confirmed saves notify other same-origin tabs immediately. Supabase Realtime
also updates open homepage/detail pages in other browsers under the existing
public-read RLS; the migration enables `shows` and `bundled_title_categories` in
`supabase_realtime`. Pages refetch after a connection/reconnection, window focus
or back/forward-cache restoration. Older in-flight reads cannot undo a newer
category event, and metadata-only Anime updates do not cause a collection
refetch per poster. No manual page reload is needed. Live cross-browser updates
require an available Realtime connection; navigation/focus revalidates from the
database if a connection was interrupted.

## Collection artwork

TMDB collection posters use absolute `https://image.tmdb.org/t/p/w500/<poster_path>` URLs, including older saved paths and thumbnail URLs. Missing or broken artwork is resolved with the same exact-title/media/year TMDB lookup used by detail pages; unreliable bundled third-party hotlinks and the old TV-only fallback are no longer used. Lookups are shared, limited to four at a time, and cached as public metadata in session storage for up to 24 hours (the site also works with storage disabled). Failed image loads can refresh stale metadata once, without a retry loop. Working custom artwork is preserved.

Poster requests use viewport-triggered loading plus native `loading="lazy"`, asynchronous decoding, explicit dimensions, and no referrer/CORS requirement. Metadata recovery for missing/broken artwork also waits until the poster is visible. Priority hints apply only after visibility; off-screen cards do not start a recovery queue. Every poster keeps its existing 2:3 frame. A neutral grey skeleton fills that exact frame while loading (with reduced-motion support); the existing unavailable-artwork fallback remains when a lookup fails. Images therefore do not leave broken-image icons or shift the grid.

This product uses the TMDB API but is not endorsed or certified by TMDB.

## Anime and MyAnimeList imports

Anime search, details and artwork use the public **AniList GraphQL API** at `https://graphql.anilist.co`. Browser requests are unauthenticated JSON `POST`s; no API key, AniList login, MAL app registration or proxy is required. TMDB remains the metadata source for the other three content types. In Admin, choose **Anime · AniList**, or choose **Anime** as the content type, then select a title result. Its MAL ID (when mapped), synopsis, year, genres and **`coverImage.large`** poster are imported; My Take remains your choice. AniList's native ID is used only for the selected search result and is **never mistaken for a MAL ID**. You can also enter anime manually, with an optional MAL ID, personal score and watch status. Entering a personal MAL score suggests its mapped My Take category, which you can override before publishing.

Existing **MAL community ratings** remain labeled MAL and are preserved, as are personal MAL scores. AniList's 0–100 community scores are not imported into `mal_rating`; new AniList artwork/detail lookups leave that score unchanged/blank. This source switch needs no database migration, Auth change or new key.

### Sync from MAL (XML export)

List synchronization uses an explicit MAL XML export, not a discontinued username-list endpoint, automatic username polling or a scheduled sync. AniList is used only for public metadata, not private account/list access:

1. Sign in to Admin and select **Sync from MAL**.
2. Follow the link to [MAL's export page](https://myanimelist.net/panel.php?go=export) and download your **anime** list. Unzip/decompress the download first.
3. Select the `.xml` file (up to **10 MB / 10,000 entries**). A preview shows the export username, eligible counts by category, and skipped-entry reasons. No database changes happen until you press **Import … anime**.
4. The default scope is **All watched: Completed, Watching, On Hold and Dropped**, including every unscored entry in those statuses. You can optionally restrict the import to **Completed only**. **Plan to Watch** is always excluded because it is unwatched. A personal MAL score of **0, blank or missing** is unscored; it never causes an entry to be skipped.
5. **Save titles first.** The app writes titles directly from XML, personal scores, personal watch statuses and mapped categories in database-only batches of up to **100**. There are **no AniList lookups in this phase**. The **Titles saved** progress bar shows the confirmed saved count, such as **100 / 473**, and reaches **473 / 473** once everything is saved or already present. Entries are public under **Anime** immediately, with a local placeholder when there is no artwork.
6. **Posters and details fill in afterwards.** Once saving completes, an independent background phase fetches by exact MAL ID in batches of at most **3**, with **at least 2 seconds between every AniList request** (including retries) and a 2-second pause between completed batches. Its separate progress bar shows entries checked, posters confirmed saved, failures and the active request/retry countdown. Each fetched result is written to Supabase and shown in Admin immediately, without waiting for the other batch members. Admin publishing, deletion and sign-out are no longer blocked while it runs. Persisted posters appear incrementally in Admin; visible public collection/detail pages refresh persisted artwork without creating another AniList queue. Collections start polling at 10 seconds and back off to 60 seconds when nothing changes, resetting on progress/focus; missing posters with failed/ready markers are watched too.
7. **Pause or resume safely.** Keep the admin tab open to continue enrichment. Closing/navigating away or signing out stops that browser's background work; this is **not** a persistent server worker. XML data remains saved. After reopening Admin, click the always-visible **Retry missing posters** button; it is available even with the XML importer collapsed. It sends uncached GraphQL requests to AniList for every saved anime without a usable poster: exact `Media(idMal: $idMal, type: ANIME)` for MAL imports, or title search for manual entries without a MAL ID—**including failed, pending, legacy and previously ready-but-no-art records**. Already-saved artwork is skipped. No XML re-upload is needed. **Resume missing details** remains available for the broader metadata queue. A genuine no-art response is reported separately, not counted as a recovered poster, and stays eligible for another explicit poster retry. Re-import XML only to retry unconfirmed title saves or update your list fields.

| Personal MAL score | My Take / public section |
| --- | --- |
| 9–10 | Favorite / Favorites |
| 7–8 | Liked |
| 5–6 | Decent |
| 1–4 | Disliked |

When there is no personal score (0, blank or missing), the category comes from the personal watch status:

| Unscored watch status | My Take / public section |
| --- | --- |
| Completed | Liked |
| Watching | Liked |
| On Hold | Decent |
| Dropped | Disliked |

A valid 1–10 personal score always takes precedence over these status defaults. Unscored titles are stored with a **null personal score**, not a fabricated numeric rating; MAL community ratings remain separate. The preview reports unscored titles as **included**, not skipped. Personal MAL scores remain nullable; the background-state marker is separate from both personal and community ratings.

Re-import a fresh export to update scores, statuses and My Take. If an earlier import skipped unscored titles, re-import the same XML to add them; already-imported MAL IDs will not be duplicated. A database unique MAL ID and upsert prevent duplicates, including when the anime was first added through AniList search. Unchanged entries are not rewritten. The title-saving payload omits artwork, other metadata and hand-written notes, so re-imports preserve them even on a MAL-ID conflict. Background metadata uses UPDATE-only writes to fill missing metadata and mark progress; it never changes XML titles, My Take, personal score, watch status or notes, and cannot recreate a deleted record. Re-importing **does replace a matching anime's custom My Take with its current score mapping, or the watch-status default when unscored**. Nothing is deleted: out-of-scope or missing-from-export titles remain as they were. XML re-imports still match by MAL ID, never by title. Manual entries without a MAL ID can recover artwork through a unique exact title/alias (and year, when supplied); ambiguous or incomplete result sets fail visibly instead of choosing a random sequel/remake. Add entries through AniList search when possible to retain their mapped MAL IDs and avoid title-only duplicates. Publishing an already-saved MAL ID manually shows an error rather than duplicating it.

The XML is parsed locally with size/entry limits, structural validation and DTD/custom-entity rejection. The source XML, account identifiers, comments, tags and dates are not uploaded. Only the selected watchlist fields are written to Supabase; the export username is used only in the local preview. Public cards/details distinguish **MAL community rating**, **My MAL score**, **My Take** and **watch status**. Poster recovery/detail lookups retain the MAL ID when present; only entries without one use the guarded title-match fallback. Anime never calls TMDB or the retired Jikan API. The provider-specific Anime cache keys bypass stale/empty Jikan metadata without invalidating the existing TMDB cache.

One shared AniList queue conservatively spaces **every HTTP request and retry at least 2 seconds apart**. AniList also has [rate and burst limits](https://github.com/AniList/docs/blob/master/docs/guide/rate-limiting.md); it is not unlimited. Three-entry batches **do not** bypass it. Requests have a 12-second network timeout; network/timeouts, HTTP 429 and 5xx failures receive up to three attempts with backoff/Retry-After and `X-RateLimit-Reset` support. GraphQL `errors` are checked even on HTTP 200; partial/error responses are never mistaken for successful empty metadata. Rate-limit waits are visible, including cooldowns longer than the old 30-second cutoff (up to five minutes). **Background enrichment** can therefore take minutes for 400+ titles, but title saving is independent of that delay. Anime not found on AniList are recorded as retryable metadata failures, never failed XML saves. A full failed AniList batch or an exhausted individual 429 no longer abandons the rest of the list: each failure is visible and later batches continue after the shared cooldown. A server-requested cooldown over five minutes pauses with an explicit retry time. A failed/unconfirmed Supabase write pauses with a visible reason instead of downloading an entire queue that cannot be saved. Supabase metadata writes have a 30-second timeout so a stalled save cannot trap the worker forever; manually retry after checking connection/admin access.

During saving, **Stop after this save batch** waits for confirmation of the in-flight database batch, counts confirmed titles honestly, and skips future batches. Background **Pause** cancels queued/looked-up metadata but allows in-flight database updates to finish and reports them accurately. A disconnected write response may still have committed; the UI calls these saves **not confirmed**, never claims they were rolled back, and offers a duplicate-safe XML retry. Metadata failure/cancellation never deletes, loses or rolls back the already-saved XML list. Public poster/detail metadata retains the optional 24-hour session cache; private notes/list fields are not included in that cache.

This site is not affiliated with or endorsed by AniList or MyAnimeList.

## Loading performance and browser caching

- **Anime renders in batches of 30**, instead of mounting the entire 400+ title
  collection. More cards appear automatically as the end of a section enters
  view, with a keyboard-accessible **Load more** fallback. The final partial
  batch can be smaller. Category headings, complete counts, grids, card sizes
  and responsive breakpoints stay the same. Search and filters still inspect
  the full collection, and **Surprise me** still uses every eligible title, not
  just rendered cards. Changing a search/filter resets the rendered batch;
  direct category links start with that category’s batch rather than mounting
  hundreds of earlier cards. Previously loaded cards remain available as you
  scroll back up.
- **Public Supabase snapshots are cached per project in localStorage**, with a
  memory fallback when storage is blocked/full. Cached data is shown before a
  live request finishes. Within a **5-minute full-snapshot lifetime**, a small
  index checks IDs, categories, genres, artwork/list-state and identity changes without
  downloading every synopsis/note. Only added/changed records need full row
  fetches; deleted IDs disappear and category-only changes are patched. After
  five minutes the full snapshot is refreshed. Last-known snapshots can survive
  up to **24 hours** during an outage, accompanied by an explicit connection
  warning; focus/navigation retries live reads. Both full and index reads use
  500-row pages, so a 420-title collection normally needs one initial request.
- **Caching never authorizes an edit.** Sessions, passwords, tokens and admin
  membership are not stored in the public cache. Admin management bypasses
  cached reads; homepage cards and detail pages may show cached content
  immediately but keep their editors hidden until live category and admin checks
  finish. Confirmed re-ranks patch cached categories and open pages immediately.
  Publish/import, delete and metadata-save paths invalidate/update their affected
  public cache.
  Request coalescing and generation checks prevent older responses from undoing
  confirmed changes. Invalid, expired or uncacheable data cannot block live
  reads. This cache contains only title fields already public on the site;
  the separate TMDB/AniList metadata session cache retains its existing policy.
- **Production assets are minified and code-split.** Admin/XML-import, detail,
  and Supabase SDK code load separately, rather than all being embedded in the
  first entry script. Lossless gzip/Brotli sidecars are generated for assets
  over 1 KB, from final emitted bytes. GitHub Pages/CDNs negotiate their own
  compression; the sidecars are available to hosts configured to use them.
  Existing external poster URLs and image quality are unchanged.
- **Both Pages modes support lazy route chunks.** Branch-source fallback uses a
  tiny `app.js` bootstrap and the complete hashed `pages-fallback/assets/` tree,
  with relative chunk/CSS preloads and a version covering every asset. Always
  refresh/deploy that whole tree, not only the bootstrap and root stylesheet.

These optimizations do not change the MAL XML import’s 100-row write batches,
three-entry/two-second AniList recovery pacing, score distinctions, admin-only
RLS, inline re-ranking or the legacy Node server.

## Run locally

Requires Node.js 22.9 or newer for the repository's tests:

```sh
npm ci
npm run dev
```

Open the Vite URL. `npm test` checks the application logic and branch-source fallback. `npm run build` produces a static Pages site in `dist/`; `npm run preview -- --mode pages` previews it at `/watchlist/`. Supabase, TMDB and AniList require an internet connection. `npm test` includes synthetic MAL XML, score/status mapping, XML-first bulk saving and confirmed-count progress, idempotent/partial/cancelled imports, three-entry/two-second poster-recovery batches, immediate per-item saves, rate-limit/network retry progress and resume, metadata-only repository writes, public collection refresh, AniList throttling/retry and source-aware metadata tests; these tests do not write to the production collection.

The public collection's mobile-only drawer, sticky header and layout are scoped to screens up to 800px; desktop public styles stay unchanged. The hamburger and Admin link remain at the top while scrolling, and section anchors account for the sticky header. See [mobile responsiveness checks](qa/mobile/README.md) for the optional mocked browser regression comparison.

## GitHub Pages

In **Settings → Pages**, choose **GitHub Actions** as the source. The workflow builds and deploys `dist/` on pushes, subject to your `github-pages` environment's branch protections. It uses the configured Pages base path; the default local Pages build uses `/watchlist/` in `vite.config.js`. If the repository name or custom domain changes, update that default as well.

If you instead use **Deploy from a branch**, the checked-in `pages-fallback/` snapshot serves the app directly from the repository root. After changing frontend code, run `npm run refresh:pages-fallback` and commit `index.html` and the entire `pages-fallback/` directory (including hashed lazy/shared assets) alongside your changes. Both deployment modes load `public/watchlist-config.json`. The current Pages URL is `https://juwainhq.github.io/watchlist/`.

The previous Node/SQLite implementation, if used, stored entries separately; SQLite entries are not automatically migrated to Supabase. Preserve and export that data before switching and re-enter/import it into `shows` with the fields above.

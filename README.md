# Watchlist

A public static watchlist for GitHub Pages. It displays the original bundled titles alongside published records in Supabase. TV Shows, K-Dramas, Movies and Anime each have Favorites, Liked, Decent and Disliked sections. An authorized admin can sign in with Supabase Auth, search TMDB or AniList in the browser, edit the imported fields, and publish them, or import a MAL anime XML export. No Node server is needed for the site.

## Supabase setup

This branch is configured for the selected Supabase project using its **public anon key** in `public/watchlist-config.json`. The initial schema is in `supabase/migrations/20261204000000_create_watchlist_shows.sql`. The additive `20261204010000_add_anime_and_mal.sql` migration enables Anime and adds constrained, nullable MAL fields without changing existing data, Auth, grants or RLS policies. The additive `20261204020000_track_anime_metadata.sql` migration adds a nullable Anime metadata-state marker for safe background resumption; it does not modify existing records, Auth, grants or policies. All three migrations have been applied to the selected project. Together they define:

- `shows`: `id`, `title`, `type` (`TV Show`, `K-Drama`, `Movie`, `Anime`), `category`, `poster_url`, `description`, `genre`, `tmdb_rating`, plus `release_year`, `note`, and `created_at`. Anime has a unique optional `mal_id`, `mal_rating` (community score), `mal_score` (personal 1–10 score), and `watch_status` (personal list status, not airing status). A nullable `mal_metadata_state` tracks XML background work (`pending`, `ready`, or `failed`); null preserves legacy/manual behavior. Anime never writes a score to `tmdb_rating`.
- `watchlist_admins`: the IDs of Supabase Auth users allowed to manage the watchlist.

Row-level security allows everyone to read shows. Only authenticated users listed in `watchlist_admins` can insert, update, or delete shows; each signed-in user can only read their own admin membership. MAL upserts use the same admin-only insert/update policies; no browser user can write the admin list. Do not disable these policies or use a service-role key on the frontend. The project currently permits account registration, but registering alone **does not** grant admin access.

To enable admin access:

1. In the Supabase Dashboard, open **Authentication → Users** and create an email/password account, or use an existing account you control. Set your desired password there; it is not stored in this repository. Because the requested password was shared in chat, a new, strong password is recommended.
2. Copy the user's UUID. In the Supabase Table Editor, add a row to `watchlist_admins` with that UUID in `user_id`. This must be done from the Dashboard or another trusted administrator, not from the public app.
3. Open **Admin** on the site and sign in with that account's email and password. If you see “not authorized,” check the membership row and the RLS policies.

For another Supabase project, apply all SQL migrations in filename order using the Supabase SQL editor and update the public URL and anon/publishable key in `public/watchlist-config.json`. Do not reapply the migration to the already-configured project. Accounts and Firestore records from the previous version are not automatically migrated; export/import any existing records separately. The original bundled collection remains visible.

## TMDB setup

Set `tmdbApiKey` in `public/watchlist-config.json` to a TMDB **v3 API key**. Search and title details then load directly from TMDB in the browser; manual entry still works without it. Everything in that JSON and every browser request is public. The TMDB key can be copied and abused, so use an appropriately restricted key if available and monitor quotas. The Supabase anon key is public by design; security depends on Auth and row-level security, not hiding it. **Never** put a service-role key, admin password, or other secret in the config or repository.

In Admin, **Search by title** searches automatically after a short pause (at least two characters). It searches movies and TV together; K-dramas are TV series on TMDB. You can include a release year, such as `Pay it Forward (2000)`. Select a match to import its title, year, description, genres, rating and `image.tmdb.org` poster URL. The content type is detected from the selected result and remains editable. API-key, connection and rate-limit failures show an error with a retry option instead of an empty result list.

At the top of **Make it yours**, the highlighted **My Take** dropdown offers exactly **Favorite**, **Liked**, **Decent**, and **Disliked**. This personal rating is separate from the numeric TMDB score; Favorite maps to the public **Favorites** section. The form shows the selected content type and destination before publishing. After a successful save, a visible confirmation names the submitted title and destination (for example, **Psych has been added to TV Shows → Favorites.**) and links directly to that public section. Public sections have prominent **Favorites**, **Liked**, **Decent**, and **Disliked** headings under each content-type tab.

The **Your published titles** panel lists saved Supabase records in **A–Z order** and refreshes after publishing or MAL import. Its separate **Search published titles** field searches saved title names locally (case/accent-insensitive), without calling TMDB/AniList or changing your add-title draft. Content-type buttons (**TV Shows, K-Dramas, Movies, Anime**) and category buttons (**Favorites, Liked, Decent, Disliked**) combine with the search; **All types**, **All categories**, and **Reset filters** let you widen the results again. A live result count and clear empty state show what is being displayed. Each card has a **Delete** button with a confirmation prompt. The card is removed only after Supabase confirms the deletion; existing admin-only RLS policies apply. The original bundled titles are stored in `src/seed.js`/`src/data.js`, not Supabase, and are unchanged by this panel.

TMDB collection posters use absolute `https://image.tmdb.org/t/p/w500/<poster_path>` URLs, including older saved paths and thumbnail URLs. Missing or broken artwork is resolved with the same exact-title/media/year TMDB lookup used by detail pages; unreliable bundled third-party hotlinks and the old TV-only fallback are no longer used. Lookups are shared, limited to four at a time, and cached as public metadata in session storage for up to 24 hours (the site also works with storage disabled). Failed image loads can refresh stale metadata once, without a retry loop. Working custom artwork is preserved.

Grid images load eagerly with asynchronous decoding, explicit dimensions, and no referrer/CORS requirement. Every poster keeps a 2:3 frame and a local, styled placeholder while loading or when artwork is unavailable, so missing images do not leave broken-image icons or shift the grid.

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

If you instead use **Deploy from a branch**, the checked-in `pages-fallback/` snapshot serves the app directly from the repository root. After changing frontend code, run `npm run refresh:pages-fallback` and commit `index.html` and `pages-fallback/` alongside your changes. Both deployment modes load `public/watchlist-config.json`. The current Pages URL is `https://juwainhq.github.io/watchlist/`.

The previous Node/SQLite implementation, if used, stored entries separately; SQLite entries are not automatically migrated to Supabase. Preserve and export that data before switching and re-enter/import it into `shows` with the fields above.

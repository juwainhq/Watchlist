# Watchlist

A public static watchlist for GitHub Pages. It displays the original bundled titles alongside published records in Supabase. An authorized admin can sign in with Supabase Auth, search TMDB in the browser, edit the imported fields, and publish them. No Node server is needed for the site.

## Supabase setup

This branch is configured for the selected Supabase project using its **public anon key** in `public/watchlist-config.json`. The migration in `supabase/migrations/20261204000000_create_watchlist_shows.sql` was applied to that project. It creates:

- `shows`: `id`, `title`, `type`, `category`, `poster_url`, `description`, `genre`, `tmdb_rating`, plus `release_year`, `note`, and `created_at` for the existing UI.
- `watchlist_admins`: the IDs of Supabase Auth users allowed to manage the watchlist.

Row-level security allows everyone to read shows. Only authenticated users listed in `watchlist_admins` can insert, update, or delete shows; each signed-in user can only read their own admin membership. No browser user can write the admin list. Do not disable these policies or use a service-role key on the frontend. The project currently permits account registration, but registering alone **does not** grant admin access.

To enable admin access:

1. In the Supabase Dashboard, open **Authentication → Users** and create an email/password account, or use an existing account you control. Set your desired password there; it is not stored in this repository. Because the requested password was shared in chat, a new, strong password is recommended.
2. Copy the user's UUID. In the Supabase Table Editor, add a row to `watchlist_admins` with that UUID in `user_id`. This must be done from the Dashboard or another trusted administrator, not from the public app.
3. Open **Admin** on the site and sign in with that account's email and password. If you see “not authorized,” check the membership row and the RLS policies.

For another Supabase project, apply the SQL migration once using the Supabase SQL editor and update the public URL and anon/publishable key in `public/watchlist-config.json`. Do not reapply the migration to the already-configured project. Accounts and Firestore records from the previous version are not automatically migrated; export/import any existing records separately. The original bundled collection remains visible.

## TMDB setup

Set `tmdbApiKey` in `public/watchlist-config.json` to a TMDB **v3 API key**. Search and title details then load directly from TMDB in the browser; manual entry still works without it. Everything in that JSON and every browser request is public. The TMDB key can be copied and abused, so use an appropriately restricted key if available and monitor quotas. The Supabase anon key is public by design; security depends on Auth and row-level security, not hiding it. **Never** put a service-role key, admin password, or other secret in the config or repository.

In Admin, **Search by title** searches automatically after a short pause (at least two characters). It searches movies and TV together; K-dramas are TV series on TMDB. You can include a release year, such as `Pay it Forward (2000)`. Select a match to import its title, year, description, genres, rating and `image.tmdb.org` poster URL. The content type is detected from the selected result and remains editable. API-key, connection and rate-limit failures show an error with a retry option instead of an empty result list.

At the top of **Make it yours**, the highlighted **My Take** dropdown offers exactly **Favorite**, **Liked**, **Decent**, and **Disliked**. This personal rating is separate from the numeric TMDB score; Favorite maps to the public **Favorites** section. The form shows the selected content type and destination before publishing. After a successful save, a visible confirmation names the submitted title and destination (for example, **Psych has been added to TV Shows → Favorites.**) and links directly to that public section. Public sections have prominent **Favorites**, **Liked**, **Decent**, and **Disliked** headings under each content-type tab.

The **Your published titles** panel lists saved Supabase records and refreshes after publishing. Each card has a **Delete** button with a confirmation prompt. The card is removed only after Supabase confirms the deletion; existing admin-only RLS policies apply. The original bundled titles are stored in `src/seed.js`/`src/data.js`, not Supabase, and are unchanged by this panel.

Collection posters use absolute `https://image.tmdb.org/t/p/w500/<poster_path>` URLs, including older saved paths and thumbnail URLs. Missing or broken artwork is resolved with the same exact-title/media/year TMDB lookup used by detail pages; unreliable bundled third-party hotlinks and the old TV-only fallback are no longer used. Lookups are shared, limited to four at a time, and cached as public metadata in session storage for up to 24 hours (the site also works with storage disabled). Failed image loads can refresh stale metadata once, without a retry loop. Working custom artwork is preserved.

Grid images load eagerly with asynchronous decoding, explicit dimensions, and no referrer/CORS requirement. Every poster keeps a 2:3 frame and a local, styled placeholder while loading or when artwork is unavailable, so missing images do not leave broken-image icons or shift the grid.

This product uses the TMDB API but is not endorsed or certified by TMDB.

## Run locally

Requires Node.js 22.9 or newer for the repository's tests:

```sh
npm ci
npm run dev
```

Open the Vite URL. `npm test` checks the application logic and branch-source fallback. `npm run build` produces a static Pages site in `dist/`; `npm run preview` previews it at `/watchlist/`. Supabase and TMDB require an internet connection.

## GitHub Pages

In **Settings → Pages**, choose **GitHub Actions** as the source. The workflow builds and deploys `dist/` on pushes, subject to your `github-pages` environment's branch protections. It uses the configured Pages base path; the default local Pages build uses `/watchlist/` in `vite.config.js`. If the repository name or custom domain changes, update that default as well.

If you instead use **Deploy from a branch**, the checked-in `pages-fallback/` snapshot serves the app directly from the repository root. After changing frontend code, run `npm run refresh:pages-fallback` and commit `index.html` and `pages-fallback/` alongside your changes. Both deployment modes load `public/watchlist-config.json`. The current Pages URL is `https://juwainhq.github.io/watchlist/`.

The previous Node/SQLite implementation, if used, stored entries separately; SQLite entries are not automatically migrated to Supabase. Preserve and export that data before switching and re-enter/import it into `shows` with the fields above.

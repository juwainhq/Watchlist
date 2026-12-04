# Watchlist

A public watchlist with a private admin panel for adding TV shows, K-dramas and movies. Admins can search TMDB, choose a matching result, edit the imported poster URL, description, genre, rating, title and year, and select a content type and category before publishing. Published entries are publicly visible alongside the original collection.

## Local setup

Requires Node.js 22.5 or newer (the server uses Node's built-in SQLite module; `--env-file-if-exists` requires Node 22.9 or newer).

1. Run `npm install`.
2. Copy `.env.example` to `.env`. Set `ADMIN_PASSWORD` to a long, unique password and `TMDB_API_KEY` to a TMDB v3 API key or v4 API Read Access Token. These are server-only; never put them in `VITE_` variables or commit them. You can obtain a TMDB API credential from your TMDB account settings.
3. Run `npm run dev`. Visit the Vite URL, then open **Admin**. Sign in with the configured password. Search requires a working TMDB credential and network access to TMDB; manual entry still works if lookup is unavailable.
4. Run `npm test` and `npm run build` to validate.

## Production

Run `npm run build:server` then `NODE_ENV=production npm start`. The Node server serves the built frontend and the same-origin API. Set `ADMIN_PASSWORD`, `TMDB_API_KEY`, and `DATABASE_PATH` in the server environment. Set `PORT` and `HOST` if needed. Serve behind HTTPS; production session cookies have the Secure flag. The password protects the admin API as well as the panel; sessions are held in server memory for up to eight hours and are invalidated on restart. Login attempts are rate-limited in memory. For multi-instance deployment, use a shared authentication/rate-limiting solution and persistent database instead.

SQLite data defaults to `./data/watchlist.sqlite`, which is ignored by Git. Set `DATABASE_PATH` to a durable, backed-up volume: ephemeral/serverless filesystems will lose saved titles. This is a single-server deployment, not a distributed database. Original watchlist entries remain bundled in the frontend. The public API reads saved additions without authentication; only an authenticated admin can search TMDB or publish entries; the public detail lookup is restricted to bundled titles. No credentials are sent to the browser except the admin password submitted during login. Do not expose the server over plain HTTP in production.

This product uses the TMDB API but is not endorsed or certified by TMDB.

Every poster links to a shareable detail page. Saved additions use their edited metadata; the original bundled titles load their synopsis, genres, poster and audience rating from TMDB on demand when a server-side key is configured. The lookup checks the title and year before displaying a match and caches successful responses for 24 hours. Personal categories and notes always come from the watchlist. If TMDB cannot be reached or matched, the page still shows the curated information and indicates which details are unavailable.

## GitHub Pages (static collection)

In the repository's **Settings → Pages**, select **GitHub Actions** as the build and deployment source (not “Deploy from a branch”). Once this workflow is pushed, `.github/workflows/pages.yml` builds and deploys `dist/` on every branch push, or can be run manually from Actions. Because *any branch push* publishes that branch to the live site, restrict the workflow's `push` branches if you want only `main` to deploy. The default `npm run build` produces a static Pages build with the `/watchlist/` base path configured in `vite.config.js`; `npm run preview` serves that build locally. Change the base path if you use a different repository name or a root custom domain. Do not upload the repository's source `index.html` as the published site.

GitHub Pages cannot run the Node API or SQLite. The Pages build is therefore a read-only version of the bundled collection: the admin login/publishing, saved database entries, and live TMDB detail lookup require the Node server described above. The site explicitly indicates this in its UI. To use those features publicly, deploy the full application to a Node host with persistent storage rather than GitHub Pages.


If Pages is still set to **Deploy from a branch**, the repository root includes a checked-in static fallback so the site can render rather than showing a blank page. After modifying the frontend, run `npm run refresh:pages-fallback` and commit `index.html` and `pages-fallback/` along with the source changes; `npm test` checks that the snapshot is current. The Actions source is still recommended, because it builds from source automatically. The current repository's canonical Pages URL is `https://juwainhq.github.io/watchlist/` (lowercase).

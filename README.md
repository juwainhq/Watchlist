# Watchlist

A public, static watchlist for GitHub Pages. The collection includes the original bundled titles and entries stored in Cloud Firestore. An authenticated, explicitly authorized admin can search TMDB from the browser, edit the imported fields, choose a category and content type, and publish a title. No Node server is used by the site.

## One-time Firebase and TMDB setup

1. Create or select a Firebase project on the Spark (free) plan. Register a **web app** in Project settings and copy its Firebase web configuration. Create a Cloud Firestore database, starting in **production mode**. Firebase's free quotas and TMDB's usage limits still apply.
2. Enable **Email/Password** under Authentication → Sign-in method. Add your GitHub Pages hostname (for example `juwainhq.github.io`) under Authentication → Settings → Authorized domains. Add `localhost` if you will develop locally.
3. Create your admin user in Authentication → Users. Copy its **UID**, then in the Firestore console create a document at `admins/<UID>` with any field, such as `enabled: true`. Only the existence of this document grants access; setting `enabled` to false does not revoke it, so delete the document to revoke access. Never permit client writes to this collection.
4. In Firestore → Rules, replace the rules with the contents of [`firestore.rules`](firestore.rules) and **publish** them. These rules allow everyone to read titles, but only signed-in users whose UID exists in `admins` may write them. The rules validate title fields, and prevent clients from creating or changing admin records. Do not deploy with Firestore test-mode/open-write rules.
5. Edit [`public/watchlist-config.json`](public/watchlist-config.json): fill in the Firebase web app `apiKey`, `authDomain`, `projectId`, and `appId`, and set `tmdbApiKey` to a TMDB **v3 API key**. Commit the file with your deployment. Without Firebase config, the bundled collection remains visible but publishing and saved titles are unavailable. Without a TMDB key, manual entry is possible but automatic lookup is unavailable.
6. Deploy the site, open **Admin**, and sign in using the Firebase Authentication email and password created above. Search, choose the matching result, review/edit it, and publish. Entries appear for all visitors and persist across browsers.

**Public-key warning:** Everything in `watchlist-config.json` and all browser requests is public, including the TMDB API key. Firebase's web API key identifies the project; security comes from Authentication and Firestore rules, not from hiding that key. Apply appropriate Google Cloud API/key restrictions and quota monitoring without blocking the Firebase services your app uses. A TMDB key used directly in the browser can be copied and abused; use an appropriately scoped/restrictable key if available and check TMDB's terms. Never put a Firebase service-account key, private token, admin password, or other secret in the config or repository. Firebase and TMDB are external services and require an internet connection.

## Run locally

Requires Node.js 22.9 or newer for the repository's tests.

```sh
npm ci
npm run dev
```

Open the Vite URL. `npm test` runs the automated tests and checks that the branch-source fallback is up to date. `npm run build` produces the static Pages site in `dist/`; `npm run preview` previews it at `/watchlist/`.

## GitHub Pages

In **Settings → Pages**, choose **GitHub Actions** as the source. The workflow builds and deploys `dist/` on pushes (subject to your `github-pages` environment's branch protections). It uses the Pages-configured base path; the default local Pages build uses `/watchlist/` in `vite.config.js`. If the repository name or custom domain changes, update that default as well.

If you instead use **Deploy from a branch**, the checked-in `pages-fallback/` snapshot serves the app directly from the repository root. After changing frontend code, run `npm run refresh:pages-fallback` and commit `index.html` and `pages-fallback/` alongside your changes. `public/watchlist-config.json` is loaded by both deployment modes. Never commit private credentials to it.

The previous Node/SQLite implementation, if used, stored entries separately. SQLite entries are **not automatically migrated** to Firestore; preserve and export that data before switching and re-enter/import it into Firestore with the fields and rules in this repository. The original bundled watchlist remains visible in both modes.

This product uses the TMDB API but is not endorsed or certified by TMDB.

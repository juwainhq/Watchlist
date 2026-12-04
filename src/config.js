// This file is public configuration, not a secret store. Both the Vite build
// and the legacy branch-source fallback can load the same checked-in JSON.
let configPromise;
export async function loadSiteConfig(base, fetchImpl = fetch) {
  const urls = [`${base}watchlist-config.json`, `${base}public/watchlist-config.json`];
  for (const url of urls) {
    try {
      const response = await fetchImpl(url, {cache:'no-cache'});
      if (!response.ok || !response.headers.get('content-type')?.includes('json')) continue;
      const config = await response.json();
      if (config && typeof config === 'object') return config;
    } catch { /* Try the branch-source location. */ }
  }
  throw new Error('Site configuration could not be loaded. Check watchlist-config.json.');
}
export function getSiteConfig() {
  if (!configPromise) configPromise = loadSiteConfig(import.meta.env?.BASE_URL || '/').catch(error => { configPromise = undefined; throw error; });
  return configPromise;
}
export function hasFirebaseConfig(config) {
  const fb = config?.firebase;
  return Boolean(fb && ['apiKey', 'authDomain', 'projectId', 'appId'].every(key => typeof fb[key] === 'string' && fb[key].trim()));
}

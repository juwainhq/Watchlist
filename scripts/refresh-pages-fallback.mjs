// Generate a small, deliberately checked-in static snapshot for repositories
// still using GitHub Pages' "Deploy from a branch" source. Actions deployment
// remains preferred and does not depend on this snapshot.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';

execFileSync('npm', ['run', 'build'], { stdio: 'inherit' });
const html = readFileSync('dist/index.html', 'utf8');
const script = html.match(/<script[^>]+src="[^"]*\/assets\/([^"]+\.js)"/);
const css = html.match(/<link[^>]+href="[^"]*\/assets\/([^"]+\.css)"/);
if (!script || !css) throw new Error('Could not find the built JS and CSS in dist/index.html.');
const js = readFileSync(join('dist/assets', basename(script[1])));
const styles = readFileSync(join('dist/assets', basename(css[1])));
const version = createHash('sha256').update(js).update(styles).digest('hex').slice(0, 12);
mkdirSync('pages-fallback', { recursive: true });
copyFileSync(join('dist/assets', basename(script[1])), 'pages-fallback/app.js');
copyFileSync(join('dist/assets', basename(css[1])), 'pages-fallback/app.css');
const source = readFileSync('index.html', 'utf8');
if (!/data-pages-fallback-version="[^"]+"/.test(source)) throw new Error('Missing fallback version marker in index.html.');
writeFileSync('index.html', source.replace(/data-pages-fallback-version="[^"]+"/, `data-pages-fallback-version="${version}"`));
console.log(`Updated GitHub Pages branch-source snapshot (${version}).`);

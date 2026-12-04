import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, basename} from 'node:path';
import {createHash} from 'node:crypto';

test('branch-source fallback matches the current Pages build', () => {
  const out = mkdtempSync(join(tmpdir(), 'watchlist-pages-'));
  try {
    execFileSync(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '--mode', 'pages', '--outDir', out], {stdio:'pipe'});
    const html = readFileSync(join(out,'index.html'),'utf8');
    const js = html.match(/<script[^>]+src="[^"]*\/assets\/([^"]+\.js)"/);
    const css = html.match(/<link[^>]+href="[^"]*\/assets\/([^"]+\.css)"/);
    assert.ok(js && css, 'Pages build must reference bundled assets');
    const builtJs = readFileSync(join(out,'assets',basename(js[1])));
    const builtCss = readFileSync(join(out,'assets',basename(css[1])));
    assert.deepEqual(readFileSync('pages-fallback/app.js'), builtJs, 'Run npm run refresh:pages-fallback after editing the app');
    assert.deepEqual(readFileSync('pages-fallback/app.css'), builtCss, 'Run npm run refresh:pages-fallback after editing the app');
    const version = createHash('sha256').update(builtJs).update(builtCss).digest('hex').slice(0,12);
    assert.match(readFileSync('index.html','utf8'), new RegExp(`data-pages-fallback-version="${version}"`));
    assert.match(html, /src="\/watchlist\/assets\//);
    assert.doesNotMatch(html, /src="\/src\/main\.jsx"/);
  } finally { rmSync(out, {recursive:true,force:true}); }
});

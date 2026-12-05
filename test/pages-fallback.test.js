import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,readdirSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {brotliDecompressSync,gunzipSync} from 'node:zlib';
import {readPagesSnapshot} from '../scripts/pages-snapshot.mjs';

test('branch-source fallback includes the exact current entry, CSS and every lazy/shared chunk', () => {
  const out=mkdtempSync(join(tmpdir(),'watchlist-pages-'));
  try {
    execFileSync(process.execPath,['node_modules/vite/bin/vite.js','build','--mode','pages','--outDir',out],{stdio:'pipe'});
    const snapshot=readPagesSnapshot(out),html=readFileSync(join(out,'index.html'),'utf8');
    assert.equal(readFileSync('pages-fallback/app.js','utf8'),snapshot.bootstrap,'Refresh the Pages snapshot after frontend changes');
    assert.deepEqual(readFileSync('pages-fallback/app.css'),snapshot.styles);
    for(const [name,bytes] of snapshot.files)assert.deepEqual(readFileSync(join('pages-fallback/assets',name)),bytes,`Stale/missing fallback chunk: ${name}`);
    assert.deepEqual(readdirSync('pages-fallback/assets').sort(),[...snapshot.files.keys()].sort(),'old hashed chunks must not accumulate');
    assert.match(readFileSync('index.html','utf8'),new RegExp(`data-pages-fallback-version="${snapshot.version}"`));
    assert.match(html,/src="\/watchlist\/assets\//);assert.doesNotMatch(html,/src="\/src\/main\.jsx"/);
    const manifest=JSON.parse(readFileSync(join(out,'.vite/manifest.json'),'utf8'));
    assert.ok(manifest['src/Admin.jsx']?.isDynamicEntry);assert.ok(manifest['src/Detail.jsx']?.isDynamicEntry);
    assert.ok(snapshot.files.get(snapshot.entry).length<350000,'keep admin/XML and the SDK out of the initial entry');
    let compressed=0;
    for(const [name,bytes] of snapshot.files){
      if(bytes.length<1024||!name.endsWith('.js')&&!name.endsWith('.css'))continue;
      for(const [extension,decompress] of [['gz',gunzipSync],['br',brotliDecompressSync]]){
        const packed=readFileSync(join(out,'assets',`${name}.${extension}`));
        assert.ok(packed.length<bytes.length);assert.deepEqual(decompress(packed),bytes);compressed++;
      }
    }
    assert.ok(compressed>=6,'production assets must have valid compressed variants');
  }finally{rmSync(out,{recursive:true,force:true});}
});

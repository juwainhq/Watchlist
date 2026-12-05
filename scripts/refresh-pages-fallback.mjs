// Keep every hashed route/shared chunk together: renaming the real entry to
// app.js would let lazy routes import a second copy of the application runtime.
import {execFileSync} from 'node:child_process';
import {mkdirSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {readPagesSnapshot} from './pages-snapshot.mjs';

execFileSync('npm',['run','build'],{stdio:'inherit'});
const snapshot=readPagesSnapshot();
rmSync('pages-fallback/assets',{recursive:true,force:true});
mkdirSync('pages-fallback/assets',{recursive:true});
for(const [name,bytes] of snapshot.files){
  const path=join('pages-fallback/assets',name);mkdirSync(dirname(path),{recursive:true});writeFileSync(path,bytes);
}
writeFileSync('pages-fallback/app.js',snapshot.bootstrap);
writeFileSync('pages-fallback/app.css',snapshot.styles);
const source=readFileSync('index.html','utf8');
if(!/data-pages-fallback-version="[^"]+"/.test(source))throw new Error('Missing fallback version marker in index.html.');
writeFileSync('index.html',source.replace(/data-pages-fallback-version="[^"]+"/,`data-pages-fallback-version="${snapshot.version}"`));
console.log(`Updated GitHub Pages branch-source snapshot (${snapshot.version}, ${snapshot.files.size} assets).`);

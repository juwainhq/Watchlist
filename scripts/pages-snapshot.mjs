import {createHash} from 'node:crypto';
import {readFileSync,readdirSync} from 'node:fs';
import {join} from 'node:path';

export function readPagesSnapshot(out = 'dist') {
  const html=readFileSync(join(out,'index.html'),'utf8');
  const script=html.match(/<script[^>]+src="[^"]*\/assets\/([^"]+\.js)"/);
  const css=html.match(/<link[^>]+href="[^"]*\/assets\/([^"]+\.css)"/);
  if(!script||!css)throw new Error('Could not find the built JS and CSS entry assets.');
  const files=new Map();
  function walk(relative='') {
    for(const entry of readdirSync(join(out,'assets',relative),{withFileTypes:true})){
      const name=relative?`${relative}/${entry.name}`:entry.name;
      if(entry.isDirectory())walk(name);
      else if(!/\.(br|gz|map)$/.test(name))files.set(name,readFileSync(join(out,'assets',name)));
    }
  }
  walk();
  const hash=createHash('sha256');
  for(const [name,bytes] of [...files].sort(([a],[b])=>a.localeCompare(b,'en')))hash.update(name).update('\0').update(bytes);
  return {files,entry:script[1],css:css[1],styles:files.get(css[1]),bootstrap:`import './assets/${script[1]}';\n`,version:hash.digest('hex').slice(0,12)};
}

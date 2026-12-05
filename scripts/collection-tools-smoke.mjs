// Optional mocked recent additions and genre-filter checks; install the same optional browser
// tools documented in qa/mobile/README.md. Never reads/writes production rows.
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {createServer} from 'node:http';
import serverless,{inflate} from '@sparticuz/chromium';
import {setupLambdaEnvironment} from '../node_modules/@sparticuz/chromium/build/helper.js';
import {chromium} from 'playwright-core';
import {fallbackAsset} from './qa/fallback-files.mjs';
import {checkPublishedTitles} from './qa/published-titles.mjs';
import {checkGenreFilters} from './qa/genres.mjs';
const fallback=process.env.WATCHLIST_QA_FALLBACK==='1',directory=process.env.WATCHLIST_QA_OUTPUT||'qa/mobile/results/recent-genres';mkdirSync(directory,{recursive:true});
const files=new Map([['/watchlist/',['index.html','text/html']],['/watchlist/pages-fallback/app.js',['pages-fallback/app.js','text/javascript']],['/watchlist/pages-fallback/app.css',['pages-fallback/app.css','text/css']]]);
const server=fallback?createServer((request,response)=>{const pathname=new URL(request.url,'http://localhost').pathname,extra=fallbackAsset(pathname),file=files.get(pathname);if(request.method!=='GET'||!extra&&!file){response.writeHead(404);response.end();return;}response.writeHead(200,{'content-type':extra?.type||file[1]});response.end(extra?.body||readFileSync(file[0]));}):null;
if(server)await new Promise(resolve=>server.listen(0,'0.0.0.0',resolve));
const base=server?`http://127.0.0.1:${server.address().port}/watchlist/`:process.env.WATCHLIST_QA_URL||'http://127.0.0.1:5173/watchlist/';
await inflate(new URL('../node_modules/@sparticuz/chromium/bin/al2023.tar.br',import.meta.url).pathname);setupLambdaEnvironment('/tmp/al2023/lib');
const browser=await chromium.launch({executablePath:await serverless.executablePath(),args:serverless.args,headless:true});
const pixel=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==','base64');
try{
 const report={PASS:true,deployment:fallback?'branch-source fallback':'Vite build',publishedTitles:await checkPublishedTitles({browser,base,directory,pixel}),genres:await checkGenreFilters({browser,base,directory,pixel}),productionWrites:0};
 writeFileSync(`${directory}/${fallback?'fallback':'build'}-collection-tools-report.json`,JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
}finally{await browser.close();if(server)await new Promise(resolve=>server.close(resolve));}

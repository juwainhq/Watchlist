import {brotliCompressSync,gzipSync,constants} from 'node:zlib';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';

// Pages/CDNs negotiate their own compression. Sidecars also support hosts that
// serve precompressed assets. Compress final on-disk bytes, after Vite removes
// internal lazy-CSS markers; never ship a different stylesheet in a sidecar.
export function compressedAssets() {
  let directory;
  return {name:'precompressed-assets',apply:'build',configResolved(config){directory=config.build.outDir;},writeBundle(options,bundle) {
    const output=options.dir || directory;
    for(const file of Object.keys(bundle)){
      if(!/\.(js|css|svg|json)$/.test(file))continue;
      const path=join(output,file),bytes=readFileSync(path);if(bytes.length<1024)continue;
      for(const [extension,data] of [['gz',gzipSync(bytes,{level:9})],['br',brotliCompressSync(bytes,{params:{[constants.BROTLI_PARAM_QUALITY]:11}})]]){
        if(data.length<bytes.length)writeFileSync(`${path}.${extension}`,data);
      }
    }
  }};
}

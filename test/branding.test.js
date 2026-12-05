import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {Bookmark} from 'lucide-react';

test('all top-left logos use a thin unfilled bookmark at their existing sizes', () => {
  for (const [file,container,size] of [
    ['src/main.jsx','brand-icon',18],
    ['src/Admin.jsx','admin-brand',17],
    ['src/Detail.jsx','detail-brand',17],
  ]) {
    const source=readFileSync(file,'utf8');
    const logo=source.slice(source.indexOf(`className="${container}"`)).match(/<Bookmark\b[^>]*\/>/)?.[0];
    assert.ok(logo,`${file}: missing logo bookmark`);
    assert.match(logo,new RegExp(`size=\\{${size}\\}`));
    assert.match(logo,/strokeWidth=\{1\.5\}/);
    assert.match(logo,/fill="none"/);
    assert.doesNotMatch(logo,/color=|style=|className=/,'the existing container must still control color and position');
  }
});

test('the bookmark silhouette renders as an outlined current-color SVG, not a filled shape', () => {
  for (const size of [17,18]) {
    const svg=renderToStaticMarkup(React.createElement(Bookmark,{size,strokeWidth:1.5,fill:'none'}));
    assert.match(svg,new RegExp(`width="${size}"`));
    assert.match(svg,new RegExp(`height="${size}"`));
    assert.match(svg,/fill="none"/);
    assert.match(svg,/stroke="currentColor"/);
    assert.match(svg,/stroke-width="1\.5"/);
    assert.equal((svg.match(/<path\b/g)||[]).length,1,'keep a single clean bookmark silhouette');
  }
});

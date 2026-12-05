import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {Bookmark} from 'lucide-react';

test('all top-left logos use a larger thin unfilled bookmark without changing their color or shape', () => {
  for (const [file,container,size] of [
    ['src/main.jsx','brand-icon',24],
    ['src/Admin.jsx','admin-brand',24],
    ['src/Detail.jsx','detail-brand',24],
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

test('top-left bookmarks have no outer border, background shape or shadow without altering layout', () => {
  const css=readFileSync('src/polish.css','utf8');
  const rule=css.match(/\.brand-icon,\s*\.admin-brand > span,\s*\.detail-brand > span\s*\{([^}]+)\}/)?.[1];
  assert.ok(rule,'all three top-left logo variants must share the borderless treatment');
  const declarations=Object.fromEntries(rule.trim().split(';').filter(value=>value.trim()).map(value=>value.split(':').map(part=>part.trim())));
  assert.deepEqual(declarations,{border:'0','border-radius':'0',background:'none','box-shadow':'none'},'remove decoration only; existing dimensions, alignment, spacing and color must still apply');
});

test('top-left bookmark dimensions track the wordmark line height and scale proportionally', () => {
  const css=readFileSync('src/polish.css','utf8');
  const rule=css.match(/\.brand-icon > svg,\s*\.admin-brand > span > svg,\s*\.detail-brand > span > svg\s*\{([^}]+)\}/)?.[1];
  assert.ok(rule,'all three logo variants must follow their own wordmark font metrics');
  const declarations=Object.fromEntries(rule.trim().split(';').filter(value=>value.trim()).map(value=>value.split(':').map(part=>part.trim())));
  assert.deepEqual(declarations,{width:'1lh',height:'1lh'},'change only the icon dimensions; never stretch the silhouette or move the wordmark');
  assert.match(css,/\.brand-icon\s*\{\s*font:\s*700 18px 'Inter', sans-serif;\s*\}/,'collection icons must use the same font metrics as the 18px bold wordmark');
});

test('the bookmark silhouette renders as an outlined current-color SVG, not a filled shape', () => {
  for (const size of [24]) {
    const svg=renderToStaticMarkup(React.createElement(Bookmark,{size,strokeWidth:1.5,fill:'none'}));
    assert.match(svg,new RegExp(`width="${size}"`));
    assert.match(svg,new RegExp(`height="${size}"`));
    assert.match(svg,/fill="none"/);
    assert.match(svg,/stroke="currentColor"/);
    assert.match(svg,/stroke-width="1\.5"/);
    assert.equal((svg.match(/<path\b/g)||[]).length,1,'keep a single clean bookmark silhouette');
  }
});

/**
 * Short-chip / icon mapping sanity for selection-bar prefs.
 * Run: node scripts/test-selbar-chips.mjs
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(join(root, 'extensions/lookon/sidepanel.html'), 'utf8');
const js = readFileSync(join(root, 'extensions/lookon/sidepanel.js'), 'utf8');
const bar = readFileSync(join(root, 'extensions/lookon/selection-bar.js'), 'utf8');

assert.match(html, /id="selBarProtoBar"/);
assert.match(html, /id="selBarPoolOn"/);
assert.match(html, /id="selBarPoolOff"/);
assert.doesNotMatch(html, /id="selBarLayoutList"/);
assert.doesNotMatch(html, /id="selBarTplPick"/);
assert.match(js, /SEL_CHIP_ICON_SVG/);
assert.match(js, /function paintSelBarProto/);
assert.match(js, /function moveSelBarChip/);
assert.match(js, /selBarPoolOn/);
assert.match(bar, /ICON\.tpl/);
assert.match(bar, /shortLab/);
assert.match(bar, /iconKey/);

console.log('ok selbar chips');

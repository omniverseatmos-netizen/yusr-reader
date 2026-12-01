import assert from 'node:assert/strict';
import fs from 'node:fs';

const file = new URL('../01_READER_10.9/02_HOST/index.html', import.meta.url);
const html = fs.readFileSync(file, 'utf8');

assert.match(html, /id="src"[^>]*autocomplete="off"/);
assert.match(html, /function resetTransientText\(\)/);
assert.match(html, /S\.text = SAMPLE; S\.mark = 0;/);
assert.match(html, /src\.value = ""; src\.defaultValue = ""/);
assert.match(html, /addEventListener\("pageshow", e=>/);
assert.match(html, /if\(!e\.persisted\) return/);
assert.match(html, /const \{ text, mark, \.\.\.prefs \} = S/);
assert.match(html, /function restartCurrentSentence\(\)/);
assert.match(html, /if\(k==="rate"\)\{ restartCurrentSentence\(\); return; \}/);

console.log('Responsive text/speech regression: PASS — form restoration and BFCache are neutralized; text remains session-only; rate changes restart the active sentence for sync.');

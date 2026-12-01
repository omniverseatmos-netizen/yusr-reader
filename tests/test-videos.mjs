import assert from 'node:assert/strict';
import { readFile, stat, mkdtemp, copyFile, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import os from 'node:os'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const html=await readFile(path.join(root,'videos.html'),'utf8');
assert.match(html,/Content-Security-Policy/); assert.match(html,/media-src 'self'/); assert.match(html,/script-src 'self'/);
assert.ok(!/<script(?![^>]*src=)[^>]*>/.test(html)); assert.ok(!/\son[a-z]+=/i.test(html));
assert.ok(!/https?:\/\/(?!www\.w3\.org)[^"' ]*\.(mp4|js|jpg)/.test(html));
const refs=[...html.matchAll(/(?:src|href|poster)="\.\/([^"#]+)"/g)].map(m=>m[1]); assert.ok(refs.length>=10);
for(const r of refs){const s=await stat(path.join(root,r)); assert.ok(s.size>0,r); if(r.endsWith('.mp4')) assert.ok(s.size<95*1024*1024,r+' under GitHub limit');}
assert.equal((html.match(/<video /g)||[]).length,5); assert.match(html,/id="full" hidden/); assert.match(html,/id="level-full" hidden/); assert.match(html,/FULL_VIDEO_URL/);
for(const p of ['index.html','guide.html','roadmap.html']) assert.match(await readFile(path.join(root,p),'utf8'),/href="\.\/videos\.html"/);
const tmp=await mkdtemp(path.join(os.tmpdir(),'yusr-')); await copyFile(path.join(root,'videos.html'),path.join(tmp,'videos.html')); await writeFile(path.join(tmp,'SHA256SUMS.txt'),'x\n');
const run=a=>spawnSync('node',[path.join(root,'tools/set-full-video-url.mjs'),...(a?[a]:[])],{env:{...process.env,YUSR_SITE_ROOT:tmp},encoding:'utf8'});
assert.notEqual(run('http://bad.example/x').status,0); const ok=run('https://drive.google.com/file/d/ABC123/view?usp=sharing&x=1'); assert.equal(ok.status,0,ok.stderr);
assert.match(await readFile(path.join(tmp,'videos.html'),'utf8'),/ABC123\/view\?usp=sharing&amp;x=1/); assert.match(await readFile(path.join(tmp,'SHA256SUMS.txt'),'utf8'),/^[0-9a-f]{64}  videos\.html$/m);
console.log('PASS videos: CSP, local media, five videos, hidden full link, and helper tool');

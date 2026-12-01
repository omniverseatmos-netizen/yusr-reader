import assert from 'node:assert/strict';
import { readFile, access, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { STEPS, STYLE, VOICE } from '../tour/tour-data.mjs';
import { buildRequest, generateTourAudio, synthesizeStep, trimWav } from '../tools/generate-tour-audio.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
let n = 0; const pass = m => { n++; console.log('PASS', m); };

// 1) data integrity
const ids = STEPS.map(s => s.id);
assert.equal(new Set(ids).size, ids.length); assert.ok(ids.every(i => /^[a-z-]+$/.test(i))); pass('unique ascii step ids');
for (const s of STEPS) {
  assert.ok(s.title && s.text && Array.isArray(s.tryIt) && s.tryIt.length >= 1, s.id);
  assert.ok(s.text.length > 150 && s.text.length < 1000, `${s.id} length ${s.text.length}`);
  assert.ok(!/[A-Za-z0-9٠-٩]/.test(s.text), `${s.id}: narration must be Arabic-only (no latin letters/digits) so TTS reads it as written`);
  if (s.link) await access(path.join(root, s.link.replace(/^\.\//, '')));
}
pass('narration is Arabic-only, within limits, every link target exists');
assert.equal(STEPS[0].id, 'welcome'); assert.equal(STEPS.at(-1).id, 'closing');
const all = STEPS.map(s => s.text).join(' ');
for (const must of ['لا يشخّص الدسلكسيا', 'ذكاء اصطناعي محكوم بالسلامة', 'زونوس', 'اصطناعية']) assert.ok(all.includes(must), must);
for (const forbid of ['يعالج', 'نتائج مضمونة', 'تم اختباره مع أطفال', 'يشخّص الطفل']) assert.ok(!all.includes(forbid), forbid);
pass('narration keeps the honesty statements and avoids overclaims');

// 2) page safety
const html = await readFile(path.join(root, 'tour.html'), 'utf8');
assert.match(html, /Content-Security-Policy/); assert.match(html, /script-src 'self'/);
assert.ok(!/<script(?![^>]*\bsrc=)/i.test(html), 'no inline scripts'); assert.ok(!/https?:\/\//.test(html.replace(/<meta[^>]*>/g, '')), 'no external URLs');
pass('tour.html: CSP present, no inline script, no external URL');

// 2b) style prompt must be short and colon-terminated (a long multi-sentence directive got read aloud in the live run)
assert.ok(STYLE.length < 80 && STYLE.trim().endsWith(':') && !STYLE.includes('.'), 'STYLE must be one short colon-terminated directive');
assert.ok(!buildRequest('نص', { style: '' }).contents[0].parts[0].text.includes('اقرأ'), '--no-style sends the bare text');
{ const n = 24000 * 3, b = Buffer.alloc(44 + n * 2); b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) { const t = i / 24000; b.writeInt16LE(t > 1 && t < 2 ? 8000 : 0, 44 + i * 2); }
  const o = trimWav(b); assert.ok(o.length < b.length && (o.length - 44) / 48000 > 1.2 && (o.length - 44) / 48000 < 1.5); assert.equal(o.readUInt32LE(40), o.length - 44);
  const silent = Buffer.alloc(44 + 48000); silent.write('RIFF', 0); assert.equal(trimWav(silent).length, silent.length); }
pass('style prompt is short; silence trim keeps speech and never empties a clip');

// 3) generator (mocked provider)
const pcm = Buffer.alloc(48000); // 1s of silence at 24kHz mono 16-bit
const okResp = () => ({ ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ inlineData: { mimeType: 'audio/L16;codec=pcm;rate=24000', data: pcm.toString('base64') } }] } }] }) });
const req = buildRequest('نص تجريبي'); assert.equal(req.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName, VOICE); assert.ok(req.contents[0].parts[0].text.startsWith(STYLE));
const dir = await mkdtemp(path.join(tmpdir(), 'tour-'));
let calls = 0, seenKey = null;
const fetchImpl = async (url, init) => { calls++; seenKey = init.headers['x-goog-api-key']; assert.ok(!url.includes('SECRETKEY')); return okResp(); };
const r1 = await generateTourAudio({ apiKey: 'SECRETKEY', outDir: dir, steps: STEPS.slice(0, 2), fetchImpl });
assert.equal(calls, 2); assert.equal(seenKey, 'SECRETKEY'); assert.deepEqual((await readdir(dir)).sort(), ['manifest.json', 'welcome.wav', 'overview.wav'].sort());
const manifest = await readFile(path.join(dir, 'manifest.json'), 'utf8'); assert.ok(!manifest.includes('SECRETKEY')); assert.ok(JSON.parse(manifest).items.welcome.seconds > 0.9);
const wav = await readFile(path.join(dir, 'welcome.wav')); assert.equal(wav.subarray(0, 4).toString(), 'RIFF'); assert.equal(wav.length, 44 + 48000);
const r2 = await generateTourAudio({ apiKey: 'SECRETKEY', outDir: dir, steps: STEPS.slice(0, 2), fetchImpl }); assert.equal(calls, 2); assert.ok(r2.every(x => x.skipped));
pass('generator writes valid WAV + manifest without the key, and resumes (skips existing)');
let n503 = 0; const flaky = async () => (++n503 < 3 ? { ok: false, status: 503 } : okResp());
const a = await synthesizeStep({ apiKey: 'K', text: 'نص', fetchImpl: flaky, sleep: async () => {} }); assert.equal(a.attempts, 3);
await assert.rejects(() => synthesizeStep({ apiKey: 'K', text: 'نص', fetchImpl: async () => ({ ok: false, status: 400 }), sleep: async () => {} }), /provider_http_400/);
await assert.rejects(() => synthesizeStep({ apiKey: '', text: 'نص' }), /missing_api_key/);
pass('generator retries 503 up to 3 attempts, fails fast on 400, requires a key');
await rm(dir, { recursive: true });
console.log(`${n} tour tests passed`);

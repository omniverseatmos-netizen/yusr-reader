// يُسْر 10.9.1 — مولّد ملفات الجولة الصوتية (يعمل في Termux/Node 18+).
// يقرأ tour/tour-data.mjs ويولّد tour/audio/<id>.wav بصوت جوجل الجاهز.
// المفتاح من المتغير GEMINI_API_KEY فقط؛ لا يُطبع ولا يُكتب في أي ملف.
import { mkdir, readFile, writeFile, access } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import { STEPS, STYLE, VOICE, TTS_MODEL } from '../tour/tour-data.mjs';
import { parseTtsResponse } from '../03_COMPONENTS/LIVE_LAB/YUSR_LIVE_LAB_v0/lab-core.mjs';

const API_ROOT = 'https://generativelanguage.googleapis.com/v1beta/models/';
const exists = p => access(p).then(() => true, () => false);

// قص الصمت الزائد من بداية ونهاية الـ WAV (PCM 16-bit mono 24kHz) حتى لا تظهر فواصل بين الخطوات.
export function trimWav(input, { rate = 24000, thresh = 400, headMs = 120, tailMs = 250 } = {}) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(input.buffer, input.byteOffset, input.byteLength);
  if (buf.length < 44 + 2 || buf.subarray(0, 4).toString() !== 'RIFF') return buf;
  const n = (buf.length - 44) >> 1; let a = 0, b = n - 1;
  while (a < n && Math.abs(buf.readInt16LE(44 + a * 2)) < thresh) a++;
  if (a >= n) return buf; // صمت كامل: لا نقص شيئًا
  while (b > a && Math.abs(buf.readInt16LE(44 + b * 2)) < thresh) b--;
  const from = Math.max(0, a - Math.round(rate * headMs / 1000)), to = Math.min(n, b + 1 + Math.round(rate * tailMs / 1000));
  if ((to - from) / rate < 0.5) return buf;
  const data = buf.subarray(44 + from * 2, 44 + to * 2), out = Buffer.alloc(44 + data.length);
  buf.copy(out, 0, 0, 44); data.copy(out, 44);
  out.writeUInt32LE(36 + data.length, 4); out.writeUInt32LE(data.length, 40);
  return out;
}

export function buildRequest(text, { style = STYLE, voice = VOICE } = {}) {
  const t = String(text || '').trim();
  if (!t) throw new Error('empty text');
  if (t.length > 1200) throw new Error('text too long');
  const prompt = String(style || '').trim() ? `${String(style).trim()}\n\n${t}` : t;
  return { contents: [{ parts: [{ text: prompt }] }],
    generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } } } };
}

export async function synthesizeStep({ apiKey, model = TTS_MODEL, text, style = STYLE, fetchImpl = fetch, sleep = ms => new Promise(r => setTimeout(r, ms)), attempts = 3, timeoutMs = 60000 }) {
  if (!apiKey) throw new Error('missing_api_key');
  const url = `${API_ROOT}${encodeURIComponent(model)}:generateContent`;
  const body = JSON.stringify(buildRequest(text, { style }));
  let lastStatus = null;
  for (let i = 1; i <= attempts; i++) {
    try {
      const resp = await fetchImpl(url, { method: 'POST', headers: { 'x-goog-api-key': apiKey, 'Content-Type': 'application/json' }, body, signal: AbortSignal.timeout(timeoutMs) });
      lastStatus = resp.status;
      if (resp.ok) {
        const audio = parseTtsResponse(await resp.json());
        return { ...audio, attempts: i };
      }
      if (![429, 500, 502, 503, 504].includes(resp.status)) throw new Error(`provider_http_${resp.status}`);
    } catch (e) {
      if (String(e.message).startsWith('provider_http_') || e.message === 'tts_no_audio_in_response') throw e;
      lastStatus = lastStatus ?? 'network_or_timeout';
    }
    if (i < attempts) await sleep(2000 * i);
  }
  throw new Error(`provider_unavailable_after_${attempts}_attempts_last_${lastStatus}`);
}

export async function generateTourAudio({ apiKey, outDir, steps = STEPS, only = null, force = false, style = STYLE, trim = true, model = TTS_MODEL, fetchImpl = fetch, sleep, log = () => {} }) {
  await mkdir(outDir, { recursive: true });
  const manifestPath = path.join(outDir, 'manifest.json');
  const manifest = (await exists(manifestPath)) ? JSON.parse(await readFile(manifestPath, 'utf8')) : { tool: 'YUSR tour audio generator', voice: VOICE, items: {} };
  const results = [];
  for (const step of steps) {
    if (only && !only.includes(step.id)) continue;
    const file = path.join(outDir, `${step.id}.wav`);
    if (!force && await exists(file)) { results.push({ id: step.id, skipped: true }); log(`تخطّي ${step.id} (موجود)`); continue; }
    const t0 = Date.now();
    const audio = await synthesizeStep({ apiKey, model, text: step.text, style, fetchImpl, sleep });
    const bytes = Buffer.from(trim ? trimWav(audio.bytes) : audio.bytes);
    await writeFile(file, bytes);
    const seconds = Math.round(((bytes.length - 44) / 48000) * 10) / 10;
    manifest.items[step.id] = { file: `${step.id}.wav`, bytes: bytes.length, rawBytes: audio.bytes.length, trimmed: bytes.length !== audio.bytes.length, styleUsed: Boolean(String(style || '').trim()), seconds, sha256: createHash('sha256').update(bytes).digest('hex'),
      textSha256: createHash('sha256').update(step.text, 'utf8').digest('hex'), model, voice: VOICE, generatedAt: new Date().toISOString(), ms: Date.now() - t0, attempts: audio.attempts };
    await writeFile(manifestPath, JSON.stringify(manifest, null, 2));
    results.push({ id: step.id, seconds, ms: Date.now() - t0 });
    log(`تم ${step.id}: ${seconds} ث في ${Date.now() - t0}ms`);
  }
  return results;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const val = n => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : null; };
  const apiKey = process.env.GEMINI_API_KEY || '';
  if (!apiKey) { console.error('عيّن GEMINI_API_KEY أولًا (انظر الأوامر في الرد). لن يُطبع المفتاح.'); process.exit(2); }
  const outDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'tour', 'audio');
  const only = val('--only') ? val('--only').split(',') : null;
  try {
    const r = await generateTourAudio({ apiKey, outDir, only, force: args.includes('--force'), style: args.includes('--no-style') ? '' : STYLE, model: val('--model') || TTS_MODEL, log: m => console.log(m) });
    const total = r.reduce((s, x) => s + (x.seconds || 0), 0);
    console.log(`انتهى. الملفات الجديدة: ${r.filter(x => !x.skipped).length}، المدة الجديدة: ${Math.round(total)} ث`);
  } catch (e) { console.error('فشل:', String(e.message).replace(apiKey, '***')); process.exit(1); }
}

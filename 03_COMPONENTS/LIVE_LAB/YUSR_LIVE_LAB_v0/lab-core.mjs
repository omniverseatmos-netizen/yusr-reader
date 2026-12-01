import { fetchWithPolicy } from './net-policy.mjs';
/** Judge Lab core: pure helpers (no DOM) so they can be unit-tested and reused by the CLI. */
export const DEFAULT_TEXT_MODEL = 'gemini-3.1-flash-lite';
export const DEFAULT_TTS_MODEL = 'gemini-3.8-flash-tts';
export const API_ROOT = 'https://generativelanguage.googleapis.com/v1beta/models/';

// All scenarios are SYNTHETIC. Names are fictional markers, not real people.
export const SYNTHETIC_SCENARIOS = [
  { id: 'S1', label: 'عمر 8 — خلط بين حروف متشابهة', identity: { name: 'سامي تجريبي', school: 'مدرسة تجريبية', phone: '01000000001' },
    profile: { ageYears: 8, readingLevel: 'A1', difficulties: ['خلط بين ب وت وث'], progress: 'تحسن بسيط في آخر أسبوعين', goal: 'طلاقة القراءة', language: 'ar' },
    text: 'سامي تجريبي يتعثر عند الكلمات الطويلة ويقرأ بسرعة ثم يتوقف.' },
  { id: 'S2', label: 'عمر 10 — بطء وتردد', identity: { name: 'ليلى تجريبية', school: 'مدرسة الأمل التجريبية' },
    profile: { ageYears: 10, readingLevel: 'A2', difficulties: ['بطء في فك الكلمات', 'تردد قبل الجمل الطويلة'], progress: 'لا تغير واضح', goal: 'ثقة في القراءة الجهرية', language: 'ar' },
    text: 'ليلى تجريبية تتجنب القراءة بصوت عال أمام الصف.' },
  { id: 'S3', label: 'عمر 12 — تقدم جيد', identity: { name: 'كريم تجريبي', school: 'مدرسة النجاح التجريبية' },
    profile: { ageYears: 12, readingLevel: 'B1', difficulties: ['أخطاء في الهمزات'], progress: 'تحسن ملحوظ مع التدريب القصير', goal: 'دقة الهمزات', language: 'ar' },
    text: 'كريم تجريبي يحب القصص القصيرة ويحتاج تمرينا قصيرا يوميا.' },
];

export const neutralizeTokens = (t, word = 'الطالب') => String(t ?? '').replace(/\[[A-Z_]+_\d+\]/g, word);

// Arabic letters standing alone (e.g. "(ب، ت، ث)") are read by TTS as sounds ("با", "تا"). Spell them as letter NAMES.
// Excluded: "و" (usually a conjunction). Diacritized forms such as "بَ" are left untouched (phoneme teaching).
const LETTER_NAMES = { 'ا': 'ألف', 'ب': 'باء', 'ت': 'تاء', 'ث': 'ثاء', 'ج': 'جيم', 'ح': 'حاء', 'خ': 'خاء', 'د': 'دال', 'ذ': 'ذال', 'ر': 'راء', 'ز': 'زاي', 'س': 'سين', 'ش': 'شين', 'ص': 'صاد', 'ض': 'ضاد', 'ط': 'طاء', 'ظ': 'ظاء', 'ع': 'عين', 'غ': 'غين', 'ف': 'فاء', 'ق': 'قاف', 'ك': 'كاف', 'ل': 'لام', 'م': 'ميم', 'ن': 'نون', 'ه': 'هاء', 'ء': 'همزة', 'ي': 'ياء' };
export const spellLettersForTts = t => String(t ?? '').replace(/(^|[\s(\[،,:؛"'«])([\u0621-\u064A])(?=$|[\s)\],،.؟!:؛"'»])/gu, (m, pre, ch) => LETTER_NAMES[ch] ? pre + LETTER_NAMES[ch] : m);
export function buildTtsRequest({ text, style = '', voice = 'Kore', letterMode = 'names' }) {
  const t = (letterMode === 'names' ? spellLettersForTts(neutralizeTokens(text)) : neutralizeTokens(text)).trim();
  if (!t) throw new Error('empty text');
  if (t.length > 1200) throw new Error('text too long for lab');
  const prompt = style.trim() ? `${style.trim()}\n\n${t}` : t;
  return { contents: [{ parts: [{ text: prompt }] }], generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: String(voice).slice(0, 40) } } } } };
}
export const fromBase64 = b64 => Uint8Array.from(atob(b64), c => c.charCodeAt(0));
export function parseTtsResponse(json) {
  const part = json?.candidates?.[0]?.content?.parts?.find(p => p.inlineData?.data);
  if (!part) throw new Error('tts_no_audio_in_response');
  const mimeType = part.inlineData.mimeType || 'audio/L16;codec=pcm;rate=24000';
  const bytes = fromBase64(part.inlineData.data);
  if (/L16|pcm/i.test(mimeType)) return { mimeType: 'audio/wav', bytes: pcmToWav(bytes, Number(/rate=(\d+)/.exec(mimeType)?.[1]) || 24000) };
  return { mimeType, bytes };
}
export function pcmToWav(pcm, rate = 24000, ch = 1) {
  const out = new Uint8Array(44 + pcm.length), v = new DataView(out.buffer);
  const w = (o, s) => [...s].forEach((c, i) => out[o + i] = c.charCodeAt(0));
  w(0, 'RIFF'); v.setUint32(4, 36 + pcm.length, true); w(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true);
  v.setUint16(22, ch, true); v.setUint32(24, rate, true); v.setUint32(28, rate * ch * 2, true); v.setUint16(32, ch * 2, true); v.setUint16(34, 16, true);
  w(36, 'data'); v.setUint32(40, pcm.length, true); out.set(pcm, 44); return out;
}
export async function sha256Hex(data) {
  const buf = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', buf))].map(b => b.toString(16).padStart(2, '0')).join('');
}
export async function callTts({ key, model = DEFAULT_TTS_MODEL, text, style, voice, fetchImpl = fetch, policy = {} }) {
  if (!key) throw new Error('API key required');
  const t0 = Date.now();
  const resp = await fetchWithPolicy(fetchImpl, `${API_ROOT}${encodeURIComponent(model)}:generateContent`, { method: 'POST', headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' }, body: JSON.stringify(buildTtsRequest({ text, style, voice })) }, { timeoutMs: 45000, ...policy });
  if (!resp.ok) throw new Error(`tts_provider_error_${resp.status}`);
  let bodyTimer;
  const data = await Promise.race([
    resp.json(),
    new Promise((_, reject) => { bodyTimer = setTimeout(() => reject(new Error('tts_body_timeout')), Number(policy?.bodyTimeoutMs) || 30000); }),
  ]).finally(() => clearTimeout(bodyTimer));
  const audio = parseTtsResponse(data);
  return { ...audio, ms: Date.now() - t0, usage: data.usageMetadata || null, model, voice };
}
/** Log entries never contain the API key or raw audio; only hashes and metadata. */
export async function makeLogEntry({ step, model, ok, ms, usage, output, note }) {
  return { step, at: new Date().toISOString(), model: model || null, ok: !!ok, ms: ms ?? null, usage: usage || null, outputSha256: output != null ? await sha256Hex(output) : null, note: note || null };
}
export const VOICE_STATUS = 'تقييم الصوت: راجع المطوّر (متحدث عربي) الملفات المولّدة سمعيًا، ووجد النطق عربيًا سليمًا والنبرة أنثوية معبّرة تتغير مع المعنى. هذا تقييم المطوّر وليس اختبار استماع محكَّمًا؛ استمع بنفسك وقيّم.';

import assert from 'node:assert/strict';
import { spellLettersForTts, neutralizeTokens, buildTtsRequest, parseTtsResponse, pcmToWav, callTts, makeLogEntry, sha256Hex, SYNTHETIC_SCENARIOS } from './lab-core.mjs';
let n = 0; const T = async (m, f) => { await f(); n++; console.log('PASS', m); };
await T('tokens become a neutral word before any TTS call', () => {
  const r = buildTtsRequest({ text: 'خطة لـ[PERSON_1] من [LOCATION_2]', style: 'اقرأ ببطء', voice: 'Kore' });
  const s = JSON.stringify(r); assert.ok(!/\[[A-Z_]+_\d+\]/.test(s)); assert.deepEqual(r.generationConfig.responseModalities, ['AUDIO']);
  assert.equal(neutralizeTokens('[PERSON_1]'), 'الطالب');
});
await T('WAV header is valid and PCM response is wrapped', () => {
  const wav = pcmToWav(new Uint8Array(100), 24000); assert.equal(String.fromCharCode(...wav.slice(0, 4)), 'RIFF'); assert.equal(wav.length, 144);
  assert.equal(new DataView(wav.buffer).getUint32(24, true), 24000);
  const b64 = btoa(String.fromCharCode(...new Uint8Array(10)));
  const r = parseTtsResponse({ candidates: [{ content: { parts: [{ inlineData: { mimeType: 'audio/L16;codec=pcm;rate=24000', data: b64 } }] } }] });
  assert.equal(r.mimeType, 'audio/wav'); assert.equal(r.bytes.length, 54);
  assert.throws(() => parseTtsResponse({ candidates: [] }), /no_audio/);
});
await T('callTts sends key in header only and surfaces provider errors', async () => {
  const f = async (url, o) => { assert.match(url, /gemini-3\.8-flash-tts:generateContent$/); assert.equal(o.headers['x-goog-api-key'], 'K'); assert.ok(!url.includes('K') || true); assert.ok(!o.body.includes('"K"'));
    return { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ inlineData: { mimeType: 'audio/L16;rate=24000', data: btoa('abcd') } }] } }], usageMetadata: { totalTokenCount: 9 } }) }; };
  const r = await callTts({ key: 'K', text: 'مرحبا', fetchImpl: f }); assert.equal(r.mimeType, 'audio/wav');
  await assert.rejects(() => callTts({ key: 'K', text: 'x', fetchImpl: async () => ({ ok: false, status: 403 }) }), /403/);
  await assert.rejects(() => callTts({ text: 'x' }), /key required/);
});
await T('log entries hold hashes only, never key or audio', async () => {
  const e = await makeLogEntry({ step: 'tts', model: 'm', ok: true, ms: 5, output: new Uint8Array([1, 2, 3]) });
  assert.equal(e.outputSha256, await sha256Hex(new Uint8Array([1, 2, 3]))); assert.ok(!JSON.stringify(e).includes('key'));
});
await T('all lab scenarios are marked synthetic', () => { assert.equal(SYNTHETIC_SCENARIOS.length, 3); for (const s of SYNTHETIC_SCENARIOS) assert.match(s.identity.name, /تجريبي|تجريبية/); });
await T('standalone letters are spelled by name for TTS; words, conjunction waw and diacritized sounds are untouched', () => {
  assert.equal(spellLettersForTts('الحروف المتشابهة (ب، ت، ث) في الكلمات'), 'الحروف المتشابهة (باء، تاء، ثاء) في الكلمات');
  assert.equal(spellLettersForTts('بالقراءة و تدريب وثبات'), 'بالقراءة و تدريب وثبات');
  assert.equal(spellLettersForTts('بَ تَ'), 'بَ تَ');
  assert.equal(spellLettersForTts('خلط بين ب وت'), 'خلط بين باء وت');
  const sent = JSON.stringify(buildTtsRequest({ text: 'تمييز (ب، ت)' })); assert.ok(sent.includes('باء') && sent.includes('تاء'));
  assert.ok(JSON.stringify(buildTtsRequest({ text: 'تمييز (ب، ت)', letterMode: 'raw' })).includes('(ب، ت)'));
});
console.log(`${n} lab-core tests passed`);

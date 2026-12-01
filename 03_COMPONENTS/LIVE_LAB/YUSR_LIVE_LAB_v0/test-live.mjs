import assert from 'node:assert/strict';
import { MirrorVault, sealVault, openVault } from './mirror-vault.mjs';
import { runGeminiAgent, validatePayload } from './gemini-agent.mjs';
import { handler } from './netlify/functions/maestro-gemini.mjs';
let n = 0; const T = async (name, fn) => { await fn(); n++; console.log('PASS', name); };

const mk = () => { const v = new MirrorVault('teacher'); v.setIdentity('name', 'يوسف أحمد'); v.setIdentity('phone', '01012345678'); v.setIdentity('school', 'مدرسة النور'); return v; };

await T('real name/phone/school never reach the payload; age and difficulties stay', () => {
  const r = mk().prepareForModel({ profile: { ageYears: 9, readingLevel: 'A1', difficulties: ['خلط بين ب وت'], progress: 'تحسن في الطلاقة' }, text: 'يوسف يتعثر، اتصل بي على ٠١٠١٢٣٤٥٦٧٨ من مدرسة النور' });
  assert.equal(r.blocked, false);
  const s = JSON.stringify(r.payload);
  for (const bad of ['يوسف', '01012345678', 'النور']) assert.ok(!s.includes(bad), bad);
  assert.equal(r.payload.avatar.ageYears, 9);
  assert.deepEqual(r.payload.avatar.difficulties, ['خلط بين ب وت']);
});
await T('first-name-only and hamza/diacritic variants are caught', () => {
  const r = mk().prepareForModel({ profile: {}, text: 'يُوسُف و أحمد' });
  assert.ok(!r.payload.text.includes('وسف') && !r.payload.text.includes('أحمد'));
});
await T('token is stable across calls (avatar continuity) and reply rehydrates locally', () => {
  const v = mk(); const a = v.prepareForModel({ profile: {}, text: '' }).payload.avatar.studentRef;
  v.setIdentity('name', 'يوسف أحمد'); assert.equal(v.prepareForModel({ profile: {}, text: '' }).payload.avatar.studentRef, a);
  assert.equal(v.rehydrate(`خطة ل ${a}`), 'خطة ل يوسف أحمد');
});
await T('unknown email in free text is blocked, not sent', () => {
  const r = mk().prepareForModel({ profile: {}, text: 'راسل stranger@example.com' });
  assert.equal(r.blocked, true); assert.equal(r.payload, null);
});
await T('vault seals/opens with PIN; wrong PIN and wrong role fail', async () => {
  const v = mk(); const blob = await sealVault(v, 'teacher-pin-1');
  assert.ok(!JSON.stringify(blob).includes('يوسف'));
  assert.equal((await openVault(blob, 'teacher-pin-1', 'teacher')).data.identities.name.value, 'يوسف أحمد');
  await assert.rejects(() => openVault(blob, 'wrong-pin-xx', 'teacher'), /wrong_pin/);
  await assert.rejects(() => openVault(blob, 'teacher-pin-1', 'parent'), /wrong_pin/);
  await assert.rejects(() => sealVault(v, '123'), /PIN/);
});
await T('server rejects extra fields and identifier patterns', () => {
  assert.equal(validatePayload({ avatar: { avatarId: 'AV-1', name: 'x' }, text: '' }).ok, false);
  assert.equal(validatePayload({ avatar: { avatarId: 'AV-1' }, text: 'call 01012345678' }).ok, false);
  assert.equal(validatePayload({ avatar: { avatarId: 'AV-1', studentRef: '[PERSON_1]' }, text: 'تمرين' }).ok, true);
});
const good = '{"proposal":"نشاط قراءة قصير","rationale":"مناسب للمستوى","sessionPlan":null,"reviewFlags":[]}';
await T('Gemini tool loop: functionCall -> functionResponse -> JSON reply; key in header only', async () => {
  let calls = 0;
  const f = async (url, o) => { calls++; const b = JSON.parse(o.body);
    assert.match(url, /generativelanguage\.googleapis\.com\/v1beta\/models\/gemini-3\.1-flash-lite:generateContent$/);
    assert.equal(o.headers['x-goog-api-key'], 'k'); assert.ok(!url.includes('k=') && !o.body.includes('"k"'));
    assert.ok(!JSON.stringify(b.tools).includes('additionalProperties'));
    if (calls === 1) return { ok: true, json: async () => ({ candidates: [{ content: { role: 'model', parts: [{ functionCall: { name: 'create_session_plan', args: { goal: 'fluency', skillTags: ['pauses'], minutes: 8 } } }] } }] }) };
    assert.ok(b.contents.at(-1).parts[0].functionResponse.response.durationMinutes === 8);
    return { ok: true, json: async () => ({ candidates: [{ content: { role: 'model', parts: [{ text: '```json\n' + good + '\n```' }] } }], usageMetadata: { totalTokenCount: 321 } }) }; };
  const r = await runGeminiAgent({ payload: { avatar: { avatarId: 'AV-1' }, text: 'x' }, fetchImpl: f, env: { GEMINI_API_KEY: 'k', YUSR_AI_RETRY_DELAY_MS: '0' } });
  assert.equal(calls, 2); assert.equal(r.toolSteps, 1); assert.equal(r.reply.proposal, 'نشاط قراءة قصير');
});
await T('bad model schema and provider errors are rejected', async () => {
  const bad = async () => ({ ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: '{"proposal":"x","diagnosis":"dyslexia"}' }] } }] }) });
  await assert.rejects(() => runGeminiAgent({ payload: { avatar: { avatarId: 'A' }, text: '' }, fetchImpl: bad, env: { GEMINI_API_KEY: 'k', YUSR_AI_RETRY_DELAY_MS: '0' } }), /bad_model_schema/);
  await assert.rejects(() => runGeminiAgent({ payload: { avatar: { avatarId: 'A' }, text: '' }, fetchImpl: async () => ({ ok: false, status: 429 }), env: { GEMINI_API_KEY: 'k', YUSR_AI_RETRY_DELAY_MS: '0' } }), /429/);
  await assert.rejects(() => runGeminiAgent({ payload: { avatar: { avatarId: 'A' }, text: '' }, env: {} }), /GEMINI_API_KEY/);
});
await T('endpoint is disabled by default and rejects raw-PII payloads when enabled', async () => {
  assert.equal((await handler({ httpMethod: 'POST', headers: {}, body: '{}' })).statusCode, 503);
  process.env.YUSR_MAESTRO_ENABLED = '1'; process.env.YUSR_ALLOWED_ORIGINS = 'https://t.example'; process.env.GEMINI_API_KEY = 'k';
  assert.equal((await handler({ httpMethod: 'POST', headers: { origin: 'https://evil.example' }, body: '{}' })).statusCode, 403);
  const r = await handler({ httpMethod: 'POST', headers: { origin: 'https://t.example' }, body: JSON.stringify({ avatar: { avatarId: 'A' }, text: 'tel 01012345678' }) });
  assert.equal(r.statusCode, 422);
});
await T('minutes above the system cap are clamped and flagged; instructions hash and outbound evidence are returned', async () => {
  const over = '{"proposal":"x","rationale":"y","sessionPlan":{"goal":"g","minutes":30,"skillTags":[]},"reviewFlags":[]}';
  const f = async () => ({ ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: over }] } }] }) });
  const r = await runGeminiAgent({ payload: { avatar: { avatarId: 'A' }, text: '' }, fetchImpl: f, env: { GEMINI_API_KEY: 'k', YUSR_AI_RETRY_DELAY_MS: '0' } });
  assert.equal(r.reply.sessionPlan.minutes, 15); assert.match(r.reply.reviewFlags.at(-1), /30/);
  assert.match(r.instructionsSha256, /^[0-9a-f]{64}$/); assert.ok(r.outbound.bodyBytes > 0 && !JSON.stringify(r.outbound).includes('"k"'));
});
await T('one infra retry on 503 then success; persistent failure and hang are surfaced, not hidden', async () => {
  let c = 0; const ok = { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: '{"proposal":"p"}' }] } }] }) };
  const env = { GEMINI_API_KEY: 'k', YUSR_AI_RETRY_DELAY_MS: '0', YUSR_AI_TIMEOUT_MS: '50' }, payload = { avatar: { avatarId: 'A' }, text: '' };
  const r = await runGeminiAgent({ payload, fetchImpl: async () => (++c === 1 ? { ok: false, status: 503 } : ok), env });
  assert.equal(r.infraRetries, 1); assert.equal(c, 2);
  await assert.rejects(() => runGeminiAgent({ payload, fetchImpl: async () => ({ ok: false, status: 503 }), env }), /503/);
  const hang = (u, o) => new Promise((_, rej) => o.signal.addEventListener('abort', () => rej(Object.assign(new Error('x'), { name: 'AbortError' }))));
  await assert.rejects(() => runGeminiAgent({ payload, fetchImpl: hang, env }), /provider_timeout/);
});
console.log(`${n} live-AI staging tests passed`);

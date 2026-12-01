import assert from 'node:assert/strict';
import { callGemini, makeDiagnosticEvent, DEFAULT_MODEL } from './provider-client.mjs';
let count = 0;
const tests = [];
async function test(name, fn) { await fn(); tests.push(name); console.log('PASS', name); }
const ok = (text = 'OK') => ({ ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text }] } }], usageMetadata: { totalTokenCount: 3 } }) });
const response = (status, body, headers = {}) => ({ ok: false, status, statusText: 'Error', headers: { get: k => headers[k.toLowerCase()] || null }, text: async () => JSON.stringify(body) });
const base = { apiKey: 'TEST_SECRET_KEY', model: DEFAULT_MODEL, prompt: 'synthetic', sleep: async () => {}, timeoutMs: 30 };

await test('successful provider response returns status and never returns key', async () => {
  const r = await callGemini({ ...base, fetchImpl: async (url, init) => { assert.equal(init.headers['x-goog-api-key'], 'TEST_SECRET_KEY'); assert.ok(!url.includes('TEST_SECRET_KEY')); return ok(); } });
  assert.equal(r.httpStatus, 200); assert.equal(r.attempts, 1); assert.ok(!JSON.stringify(r).includes('TEST_SECRET_KEY'));
});
await test('agent request carries responseJsonSchema only when supplied, and probe never does', async () => {
  const schema = { type: 'object', properties: { a: { type: 'string' } }, required: ['a'], additionalProperties: false };
  let seen = null;
  await callGemini({ ...base, requestKind: 'agent', responseJsonSchema: schema, fetchImpl: async (u, init) => { seen = JSON.parse(init.body); return ok('{}'); } });
  assert.deepEqual(seen.generationConfig.responseJsonSchema, schema); assert.equal(seen.generationConfig.responseMimeType, 'application/json');
  await callGemini({ ...base, requestKind: 'agent', fetchImpl: async (u, init) => { seen = JSON.parse(init.body); return ok('{}'); } });
  assert.ok(!('responseJsonSchema' in seen.generationConfig));
  await callGemini({ ...base, requestKind: 'probe', responseJsonSchema: schema, fetchImpl: async (u, init) => { seen = JSON.parse(init.body); return ok(); } });
  assert.ok(!('responseJsonSchema' in seen.generationConfig) && !('responseMimeType' in seen.generationConfig));
});
await test('503 followed by 200 retries once and records the HTTP status', async () => {
  let n = 0;
  const r = await callGemini({ ...base, fetchImpl: async () => (++n === 1 ? response(503, { error: { code: 503, status: 'UNAVAILABLE', message: 'busy' } }) : ok()) });
  assert.equal(n, 2); assert.equal(r.attempts, 2); assert.equal(r.retryEvents[0].httpStatus, 503);
});
await test('persistent 503 stops after two attempts and retains last response details', async () => {
  let n = 0;
  await assert.rejects(() => callGemini({ ...base, fetchImpl: async () => { n++; return response(503, { error: { code: 503, status: 'UNAVAILABLE', message: 'busy' } }); } }), e => {
    assert.equal(n, 2); assert.equal(e.diagnostic.httpStatus, 503); assert.equal(e.diagnostic.googleStatus, 'UNAVAILABLE'); assert.equal(e.diagnostic.attempts, 2); return true;
  });
});
await test('503 followed by a timeout preserves the last observed 503 and final timeout phase', async () => {
  let n = 0;
  const fetchImpl = (url, init) => {
    n++;
    if (n === 1) return Promise.resolve(response(503, { error: { code: 503, status: 'UNAVAILABLE', message: 'busy' } }));
    return new Promise((resolve, reject) => init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))));
  };
  await assert.rejects(() => callGemini({ ...base, fetchImpl, timeoutMs: 5 }), e => {
    assert.equal(n, 2);
    assert.equal(e.diagnostic.category, 'local_timeout');
    assert.equal(e.diagnostic.httpStatus, null);
    assert.equal(e.diagnostic.lastObservedHttpStatus, 503);
    assert.equal(e.diagnostic.providerContact, 'response_received_on_prior_attempt');
    assert.equal(e.retryEvents[0].httpStatus, 503);
    assert.equal(e.diagnostic.lastProviderMessage, 'busy');
    return true;
  });
});
await test('401/400 invalid-key errors do not retry and are classified', async () => {
  let n = 0;
  await assert.rejects(() => callGemini({ ...base, fetchImpl: async () => { n++; return response(400, { error: { code: 400, status: 'INVALID_ARGUMENT', message: 'API_KEY_INVALID TEST_SECRET_KEY' } }); } }), e => {
    assert.equal(n, 1); assert.equal(e.diagnostic.category, 'invalid_api_key'); assert.ok(!JSON.stringify(e.diagnostic).includes('TEST_SECRET_KEY')); return true;
  });
});
await test('403 permission error is preserved with sanitized provider message', async () => {
  await assert.rejects(() => callGemini({ ...base, fetchImpl: async () => response(403, { error: { code: 403, status: 'PERMISSION_DENIED', message: 'API disabled' } }) }), e => {
    assert.equal(e.diagnostic.httpStatus, 403); assert.equal(e.diagnostic.category, 'permission_or_api_restriction'); return true;
  });
});
await test('404 model path does not retry', async () => {
  let n = 0;
  await assert.rejects(() => callGemini({ ...base, fetchImpl: async () => { n++; return response(404, { error: { code: 404, status: 'NOT_FOUND', message: 'model missing' } }); } }), e => {
    assert.equal(n, 1); assert.equal(e.diagnostic.category, 'model_or_endpoint_not_found'); return true;
  });
});
await test('429 quota error never retries and retains Retry-After', async () => {
  let n = 0;
  await assert.rejects(() => callGemini({ ...base, fetchImpl: async () => { n++; return response(429, { error: { code: 429, status: 'RESOURCE_EXHAUSTED', message: 'quota' } }, { 'retry-after': '30' }); } }), e => {
    assert.equal(n, 1); assert.equal(e.diagnostic.category, 'quota_or_rate_limit'); assert.equal(e.diagnostic.retryAfter, '30'); return true;
  });
});
await test('browser network/CORS failure is clearly classified and one retry maximum', async () => {
  let n = 0;
  await assert.rejects(() => callGemini({ ...base, fetchImpl: async () => { n++; throw new TypeError('Failed to fetch'); } }), e => {
    assert.equal(n, 2); assert.equal(e.diagnostic.category, 'browser_network_or_cors'); assert.equal(e.diagnostic.httpStatus, null); return true;
  });
});
await test('local timeout is classified, with no more than one retry', async () => {
  let n = 0;
  const hang = (url, init) => { n++; return new Promise((resolve, reject) => { init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))); }); };
  await assert.rejects(() => callGemini({ ...base, fetchImpl: hang, timeoutMs: 5 }), e => {
    assert.equal(n, 2); assert.equal(e.diagnostic.category, 'local_timeout'); assert.equal(e.diagnostic.providerContact, 'unknown'); return true;
  });
});
await test('empty candidate content is reported separately from HTTP failure', async () => {
  await assert.rejects(() => callGemini({ ...base, fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ candidates: [] }) }) }), e => {
    assert.equal(e.diagnostic.httpStatus, 200); assert.equal(e.diagnostic.category, 'empty_model_response'); return true;
  });
});
await test('diagnostic log has no key or prompt fields', async () => {
  const started = Date.now();
  const evt = makeDiagnosticEvent({ kind: 'test', model: DEFAULT_MODEL, ok: false, error: { diagnostic: { phase: 'provider_http_response', providerContact: 'response_received', category: 'quota_or_rate_limit', httpStatus: 429, attempts: 1, providerMessage: 'quota' } }, startedAt: started, localGate: { passed: true, reasonCodes: [] } });
  const text = JSON.stringify(evt);
  assert.ok(!text.includes('TEST_SECRET_KEY')); assert.ok(!Object.keys(evt).some(k => /promptText|requestBody/i.test(k))); assert.equal(evt.httpStatus, 429); assert.equal(evt.keyLogged, false);
});
console.log(`${tests.length}/${tests.length} provider-client tests passed`);

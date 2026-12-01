import assert from 'node:assert/strict';
import { buildLocalPayload } from './integrated-contract.mjs';
import { runIntegratedAgent, makeTeacherAudioPreview, DEFAULT_TTS_MODEL } from './integrated-agent.mjs';

const selection = { scenarioId: 'S1', ageBand: '9-10', readingLevel: 'emergent', skillNeed: 'letters', progressBand: 'stable', textFormId: 'letter', goalId: 'obj-letters' };
const payload = buildLocalPayload(selection);
let captured = null;
const providerFetch = async (url, init) => {
  captured = { url: String(url), init, body: JSON.parse(init.body) };
  const sent = JSON.parse(captured.body.contents[0].parts[0].text);
  const plan = {
    schemaVersion: 'yusr.rc321.plan.v1', status: 'ready_for_teacher_review', goalId: sent.teacherChoices.goalId,
    warmupOptionId: sent.allowedOptions.warmup[0].id,
    guidedOptionId: sent.allowedOptions.guidedReading[0].id,
    reflectionOptionId: sent.allowedOptions.reflection[0].id,
    rationaleCodes: ['skill_alignment', 'level_scaffold', 'text_form_alignment', 'teacher_goal_preserved'],
    reviewFlagCodes: [],
  };
  return { ok: true, status: 200, json: async () => ({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(plan) }] } }], usageMetadata: { totalTokenCount: 43 } }) };
};

const result = await runIntegratedAgent({ payload, apiKey: 'synthetic-test-key-never-real', fetchImpl: providerFetch });
assert.equal(result.validation.ok, true);
assert.match(captured.url, /gemini-3\.1-flash-lite:generateContent$/);
assert.equal(captured.init.headers['x-goog-api-key'], 'synthetic-test-key-never-real');
assert.equal(captured.body.generationConfig.responseMimeType, 'application/json');
assert.equal(captured.body.generationConfig.responseJsonSchema.additionalProperties, false);
const serializedPayload = captured.body.contents[0].parts[0].text;
for (const blocked of ['studentName', 'schoolName', 'phoneNumber', 'readingText', 'audioData']) assert.equal(serializedPayload.includes(blocked), false);
assert.equal(result.outbound.apiKeySentInHeaderOnly, true);
assert.equal(JSON.stringify(result.outbound).includes('synthetic-test-key-never-real'), false);

let ttsCalls = 0;
const ttsFetch = async () => {
  ttsCalls += 1;
  return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ inlineData: { data: 'AAAAAAAAAAA=', mimeType: 'audio/L16;codec=pcm;rate=24000' } }] } }] }) };
};
await assert.rejects(() => makeTeacherAudioPreview({ apiKey: 'synthetic-test-key-never-real', plan: { status: 'needs_teacher_attention' }, payload, fetchImpl: ttsFetch }), /teacher_approval_required_before_tts/);
assert.equal(ttsCalls, 0, 'TTS must not run before teacher approval');
const audio = await makeTeacherAudioPreview({ apiKey: 'synthetic-test-key-never-real', plan: result.plan, payload, voice: 'Kore', fetchImpl: ttsFetch });
assert.equal(ttsCalls, 1);
assert.equal(audio.model, DEFAULT_TTS_MODEL);
assert.ok(audio.bytes.length > 44);
console.log('Integrated agent tests: PASS — mocked provider, strict JSON, local revalidation, no identity fields, teacher gate before TTS');

// 503 overload is retried; authentication failures are not.
let overloadCalls = 0;
const recoveredProvider = async () => {
  overloadCalls++;
  if (overloadCalls <= 2) return { ok: false, status: 503, headers: { get: () => null }, json: async () => ({ error: { code: 503, status: 'UNAVAILABLE', message: 'temporary capacity overload' } }) };
  const plan = { schemaVersion: 'yusr.rc321.plan.v1', status: 'ready_for_teacher_review', goalId: payload.teacherChoices.goalId,
    warmupOptionId: payload.allowedOptions.warmup[0].id, guidedOptionId: payload.allowedOptions.guidedReading[0].id,
    reflectionOptionId: payload.allowedOptions.reflection[0].id, rationaleCodes: ['skill_alignment','level_scaffold','text_form_alignment','teacher_goal_preserved'], reviewFlagCodes: [] };
  return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(plan) }] } }] }) };
};
const recovered = await runIntegratedAgent({ payload, apiKey: 'synthetic-test-key-never-real', fetchImpl: recoveredProvider,
  env: { YUSR_AI_RETRY_DELAY_MS: 0, YUSR_AI_SLEEP_IMPL: async () => {}, YUSR_AI_RANDOM_IMPL: () => 0 } });
assert.equal(recovered.infraRetries, 2); assert.equal(recovered.attempts, 3); assert.equal(overloadCalls, 3); assert.equal(recovered.httpStatus, 200);
let authCalls = 0;
await assert.rejects(() => runIntegratedAgent({ payload, apiKey: 'synthetic-test-key-never-real', fetchImpl: async () => { authCalls++; return { ok: false, status: 401, headers: { get: () => null }, json: async () => ({ error: { code: 401, status: 'UNAUTHENTICATED', message: 'invalid key test fixture' } }) }; }, env: { YUSR_AI_SLEEP_IMPL: async () => { throw new Error('401 must not retry'); } } }), error => error.httpStatus === 401 && error.code === 'gemini_http_401');
assert.equal(authCalls, 1);
let paymentCalls = 0;
let paymentError = null;
try {
  await runIntegratedAgent({ payload, apiKey: 'synthetic-test-key-never-real', fetchImpl: async () => {
    paymentCalls++;
    return { ok: false, status: 402, headers: { get: () => null },
      json: async () => ({ error: { code: 402, status: 'PAYMENT_REQUIRED', message: 'synthetic prepay balance fixture' } }) };
  }, env: { YUSR_AI_SLEEP_IMPL: async () => { throw new Error('402 must not retry'); } } });
} catch (error) { paymentError = error; }
assert.equal(paymentCalls, 1, 'HTTP 402 payment/balance errors must not retry');
assert.equal(paymentError?.httpStatus, 402);
assert.match(paymentError?.userMessage || '', /رصيد الدفع المسبق/u);
let quotaCalls = 0;
const quotaWaits = [];
let quotaError = null;
try {
  await runIntegratedAgent({ payload, apiKey: 'synthetic-test-key-never-real', fetchImpl: async () => {
    quotaCalls++;
    return { ok: false, status: 429, headers: { get: key => key === 'retry-after' ? '0' : null },
      json: async () => ({ error: { code: 429, status: 'RESOURCE_EXHAUSTED', message: 'synthetic quota fixture' } }) };
  }, env: { YUSR_AI_SLEEP_IMPL: async ms => quotaWaits.push(ms), YUSR_AI_RANDOM_IMPL: () => 0 } });
} catch (error) { quotaError = error; }
assert.equal(quotaCalls, 2, 'HTTP 429 gets one retry maximum');
assert.deepEqual(quotaWaits, [30000], 'HTTP 429 minimum retry interval is 30 seconds');
assert.equal(quotaError?.httpStatus, 429);
assert.equal(quotaError?.attempts, 2);
assert.equal(quotaError?.retryEvents?.[0]?.source, 'quota_minimum_30s');
assert.match(quotaError?.userMessage || '', /30 ثانية/u);
let longRetryAfterCalls = 0;
let longRetryAfterError = null;
try {
  await runIntegratedAgent({ payload, apiKey: 'synthetic-test-key-never-real', fetchImpl: async () => {
    longRetryAfterCalls++;
    return { ok: false, status: 503, headers: { get: key => key === 'retry-after' ? '300' : null },
      json: async () => ({ error: { code: 503, status: 'UNAVAILABLE', message: 'synthetic long retry-after fixture' } }) };
  }, env: { YUSR_AI_SLEEP_IMPL: async () => { throw new Error('must not retry earlier than Retry-After'); }, YUSR_AI_RANDOM_IMPL: () => 0 } });
} catch (error) { longRetryAfterError = error; }
assert.equal(longRetryAfterCalls, 1);
assert.equal(longRetryAfterError?.retrySkippedReason, 'retry_wait_exceeds_staging_cap');
assert.match(longRetryAfterError?.userMessage || '', /لم نعد الطلب مبكرًا/u);
let persistentCalls = 0;
let persistentError = null;
try {
  await runIntegratedAgent({ payload, apiKey: 'synthetic-test-key-never-real', fetchImpl: async () => {
    persistentCalls++;
    return { ok: false, status: 503, headers: { get: key => key === 'x-goog-request-id' ? 'mock-request-503' : null },
      json: async () => ({ error: { code: 503, status: 'UNAVAILABLE', message: 'temporary load' } }) };
  }, env: { YUSR_AI_RETRY_DELAY_MS: 0, YUSR_AI_SLEEP_IMPL: async () => {}, YUSR_AI_RANDOM_IMPL: () => 0 } });
} catch (error) { persistentError = error; }
assert.equal(persistentCalls, 3);
assert.equal(persistentError?.phase, 'provider_http');
assert.equal(persistentError?.httpStatus, 503);
assert.equal(persistentError?.attempts, 3);
assert.equal(persistentError?.code, 'gemini_http_503');
assert.equal(persistentError?.providerStatus, 'UNAVAILABLE');
assert.equal(persistentError?.requestId, 'mock-request-503');
assert.match(persistentError?.userMessage || '', /لا يثبت أن المفتاح خاطئ/u);
let timeoutCalls = 0;
let timeoutAfter503Error = null;
try {
  await runIntegratedAgent({ payload, apiKey: 'synthetic-test-key-never-real', fetchImpl: async () => {
    timeoutCalls++;
    if (timeoutCalls <= 2) return { ok: false, status: 503,
      headers: { get: key => key === 'x-goog-request-id' ? `mock-timeout-${timeoutCalls}` : null },
      json: async () => ({ error: { code: 503, status: 'UNAVAILABLE', message: 'temporary overload' } }) };
    const error = new Error('synthetic final timeout'); error.name = 'AbortError'; throw error;
  }, env: { YUSR_AI_RETRY_DELAY_MS: 0, YUSR_AI_SLEEP_IMPL: async () => {}, YUSR_AI_RANDOM_IMPL: () => 0 } });
} catch (error) { timeoutAfter503Error = error; }
assert.equal(timeoutCalls, 3);
assert.equal(timeoutAfter503Error?.phase, 'provider_transport');
assert.equal(timeoutAfter503Error?.code, 'provider_timeout_after_http_503');
assert.equal(timeoutAfter503Error?.httpStatus, null, 'no final HTTP response was received for the timed-out attempt');
assert.equal(timeoutAfter503Error?.lastHttpStatus, 503);
assert.equal(timeoutAfter503Error?.attempts, 3);
assert.match(timeoutAfter503Error?.userMessage || '', /آخر استجابة HTTP من Google كانت 503/u);
assert.equal(timeoutAfter503Error?.requestId, 'mock-timeout-2');
console.log('Provider diagnostics tests: PASS (503 recovered/persistent, timeout after prior 503 preserves status and request ID, long Retry-After stop, 429 quota wait/one retry, 402 payment no retry, 401 no retry)');


// A Google HTTP 200 with a locally rejected plan must be classified as a response-validation failure.
let validationFetchCalls = 0;
let validationError = null;
try {
  await runIntegratedAgent({ payload, apiKey: 'synthetic-test-key-never-real', fetchImpl: async (_url, init) => {
    validationFetchCalls++;
    const sent = JSON.parse(JSON.parse(init.body).contents[0].parts[0].text);
    const invalidReadyPlan = {
      schemaVersion: 'yusr.rc321.plan.v1', status: 'ready_for_teacher_review', goalId: sent.teacherChoices.goalId,
      warmupOptionId: sent.allowedOptions.warmup[0].id,
      guidedOptionId: sent.allowedOptions.guidedReading[0].id,
      reflectionOptionId: sent.allowedOptions.reflection[0].id,
      rationaleCodes: ['skill_alignment', 'teacher_goal_preserved'],
      reviewFlagCodes: ['context_may_be_insufficient'],
    };
    return { ok: true, status: 200, headers: { get: key => key === 'x-goog-request-id' ? 'synthetic-response-validation-200' : null },
      json: async () => ({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(invalidReadyPlan) }] } }] }) };
  }});
} catch (error) { validationError = error; }
assert.equal(validationFetchCalls, 1);
assert.equal(validationError?.phase, 'response_validation');
assert.equal(validationError?.httpStatus, 200);
assert.equal(validationError?.code, 'local_output_gate_blocked');
assert.ok(validationError?.reasonCodes?.includes('ready_status_conflicts_with_review_flags'));
assert.equal(validationError?.requestId, 'synthetic-response-validation-200');
assert.match(validationError?.userMessage || '', /HTTP 200/u);

// The local privacy gate must be distinguishable from any provider failure and must not call fetch.
let blockedFetchCalls = 0;
let blockedError = null;
try {
  const invalidPayload = { ...payload, teacherChoices: { ...payload.teacherChoices, goalId: 'not-allowlisted' } };
  await runIntegratedAgent({ payload: invalidPayload, apiKey: 'synthetic-test-key-never-real', fetchImpl: async () => { blockedFetchCalls++; } });
} catch (error) { blockedError = error; }
assert.equal(blockedFetchCalls, 0);
assert.equal(blockedError?.phase, 'local_preproxy');
assert.equal(blockedError?.code, 'local_preproxy_blocked');
console.log('Integrated phase diagnostics: PASS — distinguishes local pre-proxy, HTTP provider, and HTTP 200 response-validation failures.');


for (const fixture of [
  { label: 'missing candidate', body: { candidates: [] }, phase: 'response_parse', code: 'gemini_candidate_missing' },
  { label: 'non-terminal response', body: { candidates: [{ finishReason: 'MAX_TOKENS', content: { parts: [{ text: '{}' }] } }] }, phase: 'response_completion', code: 'gemini_finish_reason_max_tokens' },
  { label: 'invalid JSON candidate', body: { candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '{bad json' }] } }] }, phase: 'response_parse', code: 'model_output_invalid_json' },
]) {
  let observed = null;
  try {
    await runIntegratedAgent({ payload, apiKey: 'synthetic-test-key-never-real', fetchImpl: async () => ({
      ok: true, status: 200, headers: { get: () => null }, json: async () => fixture.body,
    }) });
  } catch (error) { observed = error; }
  assert.equal(observed?.phase, fixture.phase, `${fixture.label} phase`);
  assert.equal(observed?.code, fixture.code, `${fixture.label} code`);
  assert.equal(observed?.httpStatus, 200, `${fixture.label} retains HTTP 200`);
}
console.log('Integrated response-body diagnostics: PASS — missing candidate, unfinished generation, and malformed JSON keep HTTP 200 and distinct phases.');

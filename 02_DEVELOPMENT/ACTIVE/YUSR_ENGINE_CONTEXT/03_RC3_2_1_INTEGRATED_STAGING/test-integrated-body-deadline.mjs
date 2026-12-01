import assert from 'node:assert/strict';
import { buildLocalPayload } from './integrated-contract.mjs';
import { runIntegratedAgent, makeTeacherAudioPreview } from './integrated-agent.mjs';
import { callTts } from '../02_LIVE_LAB_V0_2_RUNTIME/lab-core.mjs';

// RC3.2.2.5 regression: HTTP headers may arrive while the body stalls (weak mobile link). Must fail closed, never hang.
const payload = buildLocalPayload({ scenarioId: 'S1', ageBand: '9-10', readingLevel: 'emergent', skillNeed: 'letters', progressBand: 'stable', textFormId: 'letter', goalId: 'obj-letters' });
const KEY = 'synthetic-test-key-never-real';
const never = () => new Promise(() => {});
const env = { YUSR_AI_BODY_TIMEOUT_MS: 1000, YUSR_AI_MAX_RETRIES: 0 };
const guard = (p, ms = 6000) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('TEST_HANG')), ms))]);

// 1) HTTP 200, body never completes
await assert.rejects(guard(runIntegratedAgent({ payload, apiKey: KEY, env, fetchImpl: async () => ({ ok: true, status: 200, headers: new Headers(), json: never }) })),
  e => e.phase === 'response_parse' && e.code === 'provider_body_timeout' && e.httpStatus === 200 && !/AIza|synthetic-test-key/.test(e.message));

// 2) HTTP 503 error, error body never completes: status classification must survive
await assert.rejects(guard(runIntegratedAgent({ payload, apiKey: KEY, env, fetchImpl: async () => ({ ok: false, status: 503, headers: new Headers(), clone() { return this; }, json: never, text: never }) })),
  e => e.name === 'GeminiProviderError' && e.httpStatus === 503 && e.code === 'gemini_http_503');

// 3) TTS body never completes (large audio body on a weak link)
await assert.rejects(guard(callTts({ key: KEY, text: 'x', style: 's', voice: 'Kore', policy: { bodyTimeoutMs: 1000 }, fetchImpl: async () => ({ ok: true, status: 200, headers: new Headers(), json: never }) })),
  e => e.message === 'tts_body_timeout');

console.log('Integrated body-deadline test: PASS — stalled 200 body, stalled error body, and stalled TTS body all fail closed without hanging; status classification preserved; no key in message.');

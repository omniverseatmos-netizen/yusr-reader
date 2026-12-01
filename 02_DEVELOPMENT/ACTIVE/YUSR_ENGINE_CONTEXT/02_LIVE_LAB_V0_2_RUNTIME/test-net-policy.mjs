import assert from 'node:assert/strict';
import { fetchWithPolicy } from './net-policy.mjs';

const delays = [];
let calls = 0;
const response = await fetchWithPolicy(async () => {
  calls++;
  return calls < 3
    ? { ok: false, status: 503, headers: { get: () => null } }
    : { ok: true, status: 200, headers: { get: () => null } };
}, 'https://example.invalid', {}, {
  retryDelayMs: 1000, maxRetries: 3,
  sleepImpl: async ms => delays.push(ms), randomImpl: () => 0,
});
assert.equal(response.status, 200);
assert.equal(calls, 3);
assert.deepEqual(delays, [1000, 2000]);
assert.equal(response.yusrRetryDiagnostics.attempts, 3);

for (const status of [400, 401, 402, 403, 404]) {
  let permanentCalls = 0;
  const permanent = await fetchWithPolicy(async () => {
    permanentCalls++;
    return { ok: false, status, headers: { get: () => null } };
  }, 'https://example.invalid', {}, {
    sleepImpl: async () => { throw new Error(`${status} must not retry`); },
  });
  assert.equal(permanent.status, status);
  assert.equal(permanentCalls, 1, `HTTP ${status} must not be retried`);
}

const retryAfter = await fetchWithPolicy(async () => ({
  ok: false, status: 503,
  headers: { get: key => key === 'retry-after' ? '2' : null },
}), 'https://example.invalid', {}, {
  maxRetries: 1, sleepImpl: async ms => delays.push(ms), randomImpl: () => 0,
});
assert.equal(retryAfter.status, 503);
assert.equal(delays.at(-1), 2000);
assert.equal(retryAfter.yusrRetryDiagnostics.attempts, 2);

// Google quota guidance: HTTP 429 is handled separately, with a 30s minimum
// and at most one retry. Tests use a fake sleep to avoid real waiting.
let quotaCalls = 0;
const quotaDelays = [];
const quota = await fetchWithPolicy(async () => {
  quotaCalls++;
  return { ok: false, status: 429, headers: { get: () => null } };
}, 'https://example.invalid', {}, {
  maxRetries: 3, sleepImpl: async ms => quotaDelays.push(ms), randomImpl: () => 0,
});
assert.equal(quota.status, 429);
assert.equal(quotaCalls, 2, 'HTTP 429 gets one retry maximum');
assert.deepEqual(quotaDelays, [30000], 'HTTP 429 without Retry-After waits at least 30 seconds');
assert.equal(quota.yusrRetryDiagnostics.attempts, 2);
assert.equal(quota.yusrRetryDiagnostics.retryEvents[0].source, 'quota_minimum_30s');

let quotaHeaderCalls = 0;
const quotaHeaderDelays = [];
await fetchWithPolicy(async () => {
  quotaHeaderCalls++;
  return { ok: false, status: 429, headers: { get: key => key === 'retry-after' ? '60' : null } };
}, 'https://example.invalid', {}, {
  maxRetries: 3, sleepImpl: async ms => quotaHeaderDelays.push(ms), randomImpl: () => 0,
});
assert.equal(quotaHeaderCalls, 2);
assert.deepEqual(quotaHeaderDelays, [60000], 'HTTP 429 respects a longer Retry-After value');

let longWaitCalls = 0;
const tooLong = await fetchWithPolicy(async () => {
  longWaitCalls++;
  return { ok: false, status: 429, headers: { get: key => key === 'retry-after' ? '300' : null } };
}, 'https://example.invalid', {}, {
  maxRetries: 3, maxRetryAfterMs: 120000,
  sleepImpl: async () => { throw new Error('must not retry before long Retry-After'); }, randomImpl: () => 0,
});
assert.equal(longWaitCalls, 1);
assert.equal(tooLong.yusrRetryDiagnostics.retrySkippedReason, 'retry_wait_exceeds_staging_cap');

let persistentCalls = 0;
let persistentDelay = [];
const persistent = await fetchWithPolicy(async () => {
  persistentCalls++;
  return { ok: false, status: 503, headers: { get: () => null } };
}, 'https://example.invalid', {}, {
  maxRetries: 2, retryDelayMs: 1000, sleepImpl: async ms => persistentDelay.push(ms), randomImpl: () => 0,
});
assert.equal(persistent.status, 503);
assert.equal(persistentCalls, 3, 'two retries means three attempts total in the live staging policy');
assert.deepEqual(persistentDelay, [1000, 2000]);
assert.equal(persistent.yusrRetryDiagnostics.attempts, 3);

let timeoutCalls = 0;
let timeoutAfter503 = null;
try {
  await fetchWithPolicy(async () => {
    timeoutCalls++;
    if (timeoutCalls <= 2) return { ok: false, status: 503,
      headers: { get: key => key === 'x-goog-request-id' ? `mock-${timeoutCalls}` : null } };
    const error = new Error('synthetic request timeout'); error.name = 'AbortError'; throw error;
  }, 'https://example.invalid', {}, {
    timeoutMs: 15000, overallTimeoutMs: 45000, maxRetries: 2,
    retryDelayMs: 0, sleepImpl: async () => {}, randomImpl: () => 0,
  });
} catch (error) { timeoutAfter503 = error; }
assert.equal(timeoutCalls, 3);
assert.equal(timeoutAfter503?.code, 'provider_timeout_after_http_503');
assert.equal(timeoutAfter503?.lastHttpStatus, 503, 'final timeout must preserve the previous provider HTTP status');
assert.equal(timeoutAfter503?.attempts, 3);
assert.equal(timeoutAfter503?.terminalFailure, 'timeout');
assert.equal(timeoutAfter503?.retryEvents.filter(event => event.status === 503).length, 2);

console.log('Network retry policy tests: PASS (503 backoff, 3-attempt live cap, preserve last HTTP status after timeout, 429 quota wait, Retry-After and total deadline, no retry for permanent errors)');

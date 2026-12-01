/**
 * Network policy for staging requests. Retry only transient statuses/errors.
 * HTTP 429 has a separate quota policy: at most one retry and a 30s minimum
 * interval (or the longer Retry-After value). API keys are never persisted/logged.
 */
const RETRYABLE = new Set([429, 500, 502, 503, 504]);
const sleepDefault = ms => new Promise(resolve => setTimeout(resolve, ms));
const QUOTA_MIN_RETRY_MS = 30000;
function retryAfterMs(response, now = Date.now()) {
  const raw = response?.headers?.get?.('retry-after');
  if (!raw) return null;
  const seconds = Number(raw);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.round(seconds * 1000);
  const date = Date.parse(raw);
  return Number.isFinite(date) ? Math.max(0, date - now) : null;
}
function clampInteger(value, fallback, min, max) {
  const parsed = Number(value);
  return Number.isInteger(parsed) ? Math.max(min, Math.min(max, parsed)) : fallback;
}
function attachDiagnostics(response, attempts, retryEvents, retrySkippedReason = null) {
  try {
    Object.defineProperty(response, 'yusrRetryDiagnostics', {
      value: { attempts, retryEvents: [...retryEvents], retrySkippedReason }, enumerable: false,
    });
  } catch {}
  return response;
}
export async function fetchWithPolicy(fetchImpl, url, init, {
  timeoutMs = 15000, overallTimeoutMs = 120000, retryDelayMs = 1000,
  maxRetries = 2, maxRetryAfterMs = 120000,
  onAttempt, onRetry, sleepImpl = sleepDefault, randomImpl = Math.random,
} = {}) {
  const retries = clampInteger(maxRetries, 2, 0, 3);
  const baseDelay = clampInteger(retryDelayMs, 1000, 0, 8000);
  const perAttemptTimeout = clampInteger(timeoutMs, 15000, 1000, 60000);
  const totalBudget = clampInteger(overallTimeoutMs, 120000, perAttemptTimeout, 300000);
  const maxHeaderWait = clampInteger(maxRetryAfterMs, 120000, 0, 300000);
  const retryEvents = [];
  const startedAt = Date.now();
  const deadline = startedAt + totalBudget;
  for (let attempt = 0; ; attempt += 1) {
    const remainingMs = deadline - Date.now();
    if (remainingMs <= 0) {
      const finalError = new Error('provider_overall_deadline_exceeded');
      finalError.code = finalError.message;
      finalError.attempts = attempt;
      finalError.retryEvents = [...retryEvents];
      finalError.lastHttpStatus = [...retryEvents].reverse().find(item => Number.isInteger(item.status))?.status ?? null;
      finalError.terminalFailure = 'overall_deadline';
      throw finalError;
    }
    const attemptTimeoutMs = Math.max(1, Math.min(perAttemptTimeout, remainingMs));
    onAttempt?.({ attempt: attempt + 1, maxAttempts: retries + 1, timeoutMs: attemptTimeoutMs, elapsedMs: Date.now() - startedAt });
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), attemptTimeoutMs);
    try {
      const response = await fetchImpl(url, { ...init, signal: controller.signal });
      clearTimeout(timer);
      if (!RETRYABLE.has(response.status)) return attachDiagnostics(response, attempt + 1, retryEvents);

      // Quota/rate-limit responses are deliberately retried at most once.
      // Other transient server responses retain the bounded 1/2/4 second policy.
      const retryLimit = response.status === 429 ? Math.min(retries, 1) : retries;
      if (attempt >= retryLimit) return attachDiagnostics(response, attempt + 1, retryEvents);

      const headerDelay = retryAfterMs(response);
      const exponential = baseDelay * (2 ** attempt);
      const jitter = Math.floor(Math.max(0, Math.min(1, Number(randomImpl()) || 0)) * 250);
      const normalDelay = headerDelay ?? (exponential + jitter);
      const delayMs = response.status === 429 ? Math.max(QUOTA_MIN_RETRY_MS, normalDelay) : normalDelay;

      // Never retry earlier than the provider's Retry-After value. If it asks
      // for a wait beyond the staging safety cap, return the provider response
      // and let the UI report it instead of retrying too early.
      if (delayMs > maxHeaderWait) {
        return attachDiagnostics(response, attempt + 1, retryEvents, 'retry_wait_exceeds_staging_cap');
      }
      const remainingAfterResponse = deadline - Date.now();
      if (delayMs + 1000 >= remainingAfterResponse) {
        return attachDiagnostics(response, attempt + 1, retryEvents, 'retry_wait_exceeds_overall_deadline');
      }

      const source = response.status === 429
        ? (headerDelay !== null && headerDelay >= QUOTA_MIN_RETRY_MS ? 'retry_after_quota' : 'quota_minimum_30s')
        : (headerDelay === null ? 'exponential_backoff_jitter' : 'retry_after');
      const requestId = response?.headers?.get?.('x-request-id') || response?.headers?.get?.('x-goog-request-id') || response?.headers?.get?.('x-guploader-uploadid') || null;
      const event = { attempt: attempt + 1, status: response.status,
        statusText: String(response.statusText || '').slice(0, 48),
        requestId: requestId ? String(requestId).slice(0, 120) : null, delayMs, source };
      retryEvents.push(event);
      onRetry?.(event);
      try { await response.body?.cancel?.(); } catch {}
      await sleepImpl(delayMs);
    } catch (error) {
      clearTimeout(timer);
      const isAbort = error?.name === 'AbortError';
      if (attempt >= retries) {
        const terminalFailure = isAbort ? 'timeout' : 'network';
        const lastHttpStatus = [...retryEvents].reverse().find(item => Number.isInteger(item.status))?.status ?? null;
        const finalCode = lastHttpStatus
          ? `provider_${terminalFailure}_after_http_${lastHttpStatus}`
          : (isAbort ? 'provider_timeout' : 'provider_network_error');
        const finalError = new Error(finalCode);
        finalError.code = finalCode;
        finalError.attempts = attempt + 1;
        finalError.retryEvents = [...retryEvents];
        finalError.lastHttpStatus = lastHttpStatus;
        finalError.lastRequestId = [...retryEvents].reverse().find(item => item.requestId)?.requestId ?? null;
        finalError.terminalFailure = terminalFailure;
        throw finalError;
      }
      const delayMs = baseDelay * (2 ** attempt) + Math.floor(Math.max(0, Math.min(1, Number(randomImpl()) || 0)) * 250);
      const remainingAfterFailure = deadline - Date.now();
      if (delayMs + 1000 >= remainingAfterFailure) {
        const terminalFailure = isAbort ? 'timeout' : 'network';
        const lastHttpStatus = [...retryEvents].reverse().find(item => Number.isInteger(item.status))?.status ?? null;
        const finalCode = lastHttpStatus
          ? `provider_${terminalFailure}_after_http_${lastHttpStatus}`
          : (isAbort ? 'provider_timeout' : 'provider_network_error');
        const finalError = new Error(finalCode);
        finalError.code = finalCode;
        finalError.attempts = attempt + 1;
        finalError.retryEvents = [...retryEvents];
        finalError.lastHttpStatus = lastHttpStatus;
        finalError.lastRequestId = [...retryEvents].reverse().find(item => item.requestId)?.requestId ?? null;
        finalError.terminalFailure = terminalFailure;
        finalError.retrySkippedReason = 'retry_wait_exceeds_overall_deadline';
        throw finalError;
      }
      const event = { attempt: attempt + 1, status: null, delayMs, source: isAbort ? 'timeout_backoff' : 'network_backoff' };
      retryEvents.push(event);
      onRetry?.(event);
      await sleepImpl(delayMs);
    }
  }
}
export const policyFromEnv = env => ({
  timeoutMs: Number(env?.YUSR_AI_TIMEOUT_MS) || 30000,
  retryDelayMs: env?.YUSR_AI_RETRY_DELAY_MS != null ? Number(env.YUSR_AI_RETRY_DELAY_MS) : 1000,
  maxRetries: env?.YUSR_AI_MAX_RETRIES != null ? Number(env.YUSR_AI_MAX_RETRIES) : 3,
});

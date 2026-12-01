/** Network policy: hard timeout + ONE documented infrastructure retry (never counted as an independent generation attempt). */
const sleep = ms => new Promise(r => setTimeout(r, ms));
const RETRYABLE = new Set([429, 500, 502, 503, 504]);
export async function fetchWithPolicy(fetchImpl, url, init, { timeoutMs = 30000, retryDelayMs = 1500, onRetry } = {}) {
  for (let attempt = 0; ; attempt++) {
    const ctrl = new AbortController(); const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const r = await fetchImpl(url, { ...init, signal: ctrl.signal }); clearTimeout(timer);
      if (RETRYABLE.has(r.status) && attempt === 0) { onRetry?.(String(r.status)); await sleep(retryDelayMs); continue; }
      return r;
    } catch (e) {
      clearTimeout(timer);
      if (attempt === 0) { onRetry?.(e.name === 'AbortError' ? 'timeout' : 'network'); await sleep(retryDelayMs); continue; }
      throw new Error(e.name === 'AbortError' ? 'provider_timeout' : 'provider_network_error');
    }
  }
}
export const policyFromEnv = env => ({ timeoutMs: Number(env?.YUSR_AI_TIMEOUT_MS) || 30000, retryDelayMs: env?.YUSR_AI_RETRY_DELAY_MS != null ? Number(env.YUSR_AI_RETRY_DELAY_MS) : 1500 });

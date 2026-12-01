/**
 * Yusr Gemini provider client — staging diagnostics.
 * Never logs the API key, request body, or model output in the diagnostic event.
 * Browser key storage is memory-only; caller owns the input element.
 */
export const DEFAULT_MODEL = 'gemini-3.1-flash-lite';
export const MAX_ATTEMPTS = 2;
export const ATTEMPT_TIMEOUT_MS = 12000;
const RETRYABLE_HTTP = new Set([500, 502, 503, 504]);

function safeMessage(value, secret = '') {
  let s = String(value ?? '').replace(/[\r\n\t]+/g, ' ').trim();
  if (secret) s = s.split(secret).join('[REDACTED]');
  s = s.replace(/AIza[\w-]{20,}/g, '[REDACTED_KEY]');
  s = s.replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[REDACTED_EMAIL]');
  s = s.replace(/(?<!\d)(?:\+?20|0)?1[0125]\d{8,9}(?!\d)/g, '[REDACTED_PHONE]');
  return s.slice(0, 240);
}

function errorCategory(status, googleStatus, message) {
  const code = String(googleStatus || '').toUpperCase();
  if (status === 400 && /API_KEY_INVALID|API key not valid/i.test(`${code} ${message}`)) return 'invalid_api_key';
  if (status === 401) return 'unauthorized';
  if (status === 403) return 'permission_or_api_restriction';
  if (status === 404) return 'model_or_endpoint_not_found';
  if (status === 429 || code === 'RESOURCE_EXHAUSTED') return 'quota_or_rate_limit';
  if (RETRYABLE_HTTP.has(status)) return 'provider_unavailable';
  if (status >= 400) return 'provider_rejected_request';
  return 'provider_unclassified';
}

function friendlyError(category) {
  const map = {
    invalid_api_key: 'مفتاح API غير صالح بحسب رد Google. راجع المفتاح ثم جرّب اختبار الاتصال مرة واحدة.',
    unauthorized: 'Google رفضت المصادقة (401). تحقق من المفتاح.',
    permission_or_api_restriction: 'Google رفضت الإذن (403). تحقق من تفعيل Gemini API وقيود المفتاح والمشروع.',
    model_or_endpoint_not_found: 'لم يتم العثور على النموذج أو المسار (404). تحقق من اسم النموذج وتوافره.',
    quota_or_rate_limit: 'تم تجاوز الحصة أو معدل الطلبات (429). لا نعيد المحاولة تلقائيًا حتى لا نكرر الاستهلاك.',
    provider_unavailable: 'خدمة النموذج غير متاحة مؤقتًا (5xx). أجرينا محاولة إعادة واحدة فقط.',
    provider_rejected_request: 'Google رفضت الطلب. راجع رمز الخطأ وتفاصيله المنقحة.',
    browser_network_or_cors: 'تعذر الحصول على استجابة HTTP؛ قد يكون السبب الشبكة أو CORS أو انقطاع الاتصال.',
    local_timeout: 'انتهت مهلة الاتصال المحلية قبل وصول استجابة مؤكدة.',
    invalid_response_json: 'وصل رد HTTP، لكن تعذر قراءة JSON الخاص باستجابة Google.',
    empty_model_response: 'وصل رد ناجح من Google لكن لم يحتوِ على نص مولّد.',
  };
  return map[category] || 'فشل غير مصنف؛ راجع مرحلة الفشل والتفاصيل المنقحة.';
}

async function readProviderError(response, secret) {
  let raw = '';
  try { raw = await response.text(); } catch { /* body may be unavailable */ }
  let data = null;
  try { data = raw ? JSON.parse(raw) : null; } catch { /* non-JSON response */ }
  const err = data?.error || {};
  const message = safeMessage(err.message || raw || response.statusText || 'No provider message', secret);
  return {
    httpStatus: Number(response.status) || null,
    googleStatus: typeof err.status === 'string' ? err.status : null,
    googleCode: Number.isInteger(err.code) ? err.code : (Number(response.status) || null),
    providerMessage: message,
    retryAfter: response.headers?.get?.('retry-after') || null,
  };
}

function abortError() {
  const e = new Error('local_timeout');
  e.name = 'AbortError';
  return e;
}

export async function callGemini({ apiKey, model = DEFAULT_MODEL, prompt, fetchImpl = fetch, sleep = ms => new Promise(r => setTimeout(r, ms)), timeoutMs = ATTEMPT_TIMEOUT_MS, maxAttempts = MAX_ATTEMPTS, requestKind = 'agent', responseJsonSchema = null }) {
  const key = String(apiKey || '').trim();
  const modelName = String(model || DEFAULT_MODEL).trim();
  if (!key) throw Object.assign(new Error('missing_api_key'), { diagnostic: { phase: 'local_validation', providerContact: 'not_started', category: 'missing_api_key', attempts: 0, httpStatus: null } });
  if (!/^[a-zA-Z0-9._-]{3,100}$/.test(modelName)) throw Object.assign(new Error('invalid_model_name'), { diagnostic: { phase: 'local_validation', providerContact: 'not_started', category: 'invalid_model_name', attempts: 0, httpStatus: null } });
  if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 12000) throw Object.assign(new Error('invalid_prompt'), { diagnostic: { phase: 'local_validation', providerContact: 'not_started', category: 'invalid_prompt', attempts: 0, httpStatus: null } });

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelName)}:generateContent`;
  const body = JSON.stringify({
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    generationConfig: { temperature: 0.2, maxOutputTokens: requestKind === 'probe' ? 8 : 900, ...(requestKind === 'agent' ? { responseMimeType: 'application/json', ...(responseJsonSchema ? { responseJsonSchema } : {}) } : {}) },
  });
  const retryEvents = [];
  const startedAt = Date.now();
  let lastDiagnostic = null;

  for (let attempt = 1; attempt <= Math.max(1, Math.min(2, maxAttempts)); attempt++) {
    const controller = new AbortController();
    let timer;
    let receivedResponse = false;
    let receivedStatus = null;
    try {
      const timeoutPromise = new Promise((_, reject) => {
        timer = setTimeout(() => { controller.abort(); reject(abortError()); }, timeoutMs);
      });
      const response = await Promise.race([
        fetchImpl(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body, signal: controller.signal }),
        timeoutPromise,
      ]);
      if (!response || typeof response.ok !== 'boolean') throw new Error('invalid_fetch_response');
      receivedResponse = true;
      receivedStatus = Number(response.status) || null;
      if (!response.ok) {
        const details = await Promise.race([readProviderError(response, key), timeoutPromise]);
        clearTimeout(timer);
        const category = errorCategory(details.httpStatus, details.googleStatus, details.providerMessage);
        lastDiagnostic = { phase: 'provider_http_response', providerContact: 'response_received', category, ...details, attempts: attempt };
        if (RETRYABLE_HTTP.has(details.httpStatus) && attempt < 2) {
          retryEvents.push({ attempt, httpStatus: details.httpStatus, delayMs: 1200, reason: 'retryable_5xx' });
          await sleep(1200);
          continue;
        }
        if (details.httpStatus === 429) lastDiagnostic.friendly = friendlyError(category);
        throw Object.assign(new Error(category), { diagnostic: lastDiagnostic, retryEvents });
      }
      let data;
      try { data = await Promise.race([response.json(), timeoutPromise]); }
      catch (parseError) {
        if (parseError?.name === 'AbortError' || parseError?.message === 'local_timeout') throw parseError;
        clearTimeout(timer);
        lastDiagnostic = { phase: 'provider_response_parse', providerContact: 'response_received', category: 'invalid_response_json', httpStatus: response.status, attempts: attempt };
        throw Object.assign(new Error('invalid_response_json'), { diagnostic: lastDiagnostic, retryEvents });
      }
      clearTimeout(timer);
      const parts = data?.candidates?.[0]?.content?.parts || [];
      const text = parts.map(p => typeof p.text === 'string' ? p.text : '').join('').trim();
      if (!text) {
        lastDiagnostic = { phase: 'provider_response_parse', providerContact: 'response_received', category: 'empty_model_response', httpStatus: response.status, finishReason: data?.candidates?.[0]?.finishReason || null, promptFeedbackBlockReason: data?.promptFeedback?.blockReason || null, attempts: attempt };
        throw Object.assign(new Error('empty_model_response'), { diagnostic: lastDiagnostic, retryEvents });
      }
      return {
        text,
        model: modelName,
        httpStatus: response.status,
        attempts: attempt,
        retryEvents,
        elapsedMs: Date.now() - startedAt,
        usage: data?.usageMetadata ? { promptTokenCount: data.usageMetadata.promptTokenCount ?? null, candidatesTokenCount: data.usageMetadata.candidatesTokenCount ?? null, totalTokenCount: data.usageMetadata.totalTokenCount ?? null } : null,
        providerContact: 'response_received',
      };
    } catch (error) {
      clearTimeout(timer);
      if (error?.diagnostic) throw Object.assign(error, { retryEvents });
      const timedOut = error?.name === 'AbortError' || error?.message === 'local_timeout';
      const category = timedOut ? 'local_timeout' : 'browser_network_or_cors';
      const previousDiagnostic = lastDiagnostic;
      const lastObservedHttpStatus = receivedStatus ?? previousDiagnostic?.httpStatus ?? previousDiagnostic?.lastObservedHttpStatus ?? null;
      lastDiagnostic = {
        phase: receivedResponse ? 'provider_response_body' : 'browser_fetch',
        providerContact: receivedResponse ? 'response_received' : (previousDiagnostic?.providerContact === 'response_received' ? 'response_received_on_prior_attempt' : 'unknown'),
        category,
        httpStatus: receivedStatus,
        lastObservedHttpStatus,
        googleStatus: receivedResponse ? null : (previousDiagnostic?.googleStatus ?? null),
        googleCode: receivedResponse ? null : (previousDiagnostic?.googleCode ?? null),
        lastProviderMessage: previousDiagnostic?.providerMessage ?? previousDiagnostic?.lastProviderMessage ?? null,
        providerMessage: safeMessage(error?.message || error, key),
        attempts: attempt,
      };
      if (attempt < 2) {
        retryEvents.push({ attempt, httpStatus: null, delayMs: 900, reason: category });
        await sleep(900);
        continue;
      }
      lastDiagnostic.friendly = friendlyError(category);
      throw Object.assign(new Error(category), { diagnostic: lastDiagnostic, retryEvents });
    }
  }
  throw Object.assign(new Error('provider_unclassified'), { diagnostic: lastDiagnostic, retryEvents });
}

export function makeDiagnosticEvent({ kind, model, ok, result, error, startedAt, localGate = null }) {
  const d = error?.diagnostic || null;
  return {
    event: kind,
    at: new Date().toISOString(),
    model: model || DEFAULT_MODEL,
    ok: Boolean(ok),
    elapsedMs: Math.max(0, Date.now() - startedAt),
    providerContact: result?.providerContact || d?.providerContact || (localGate?.passed === false ? 'not_started' : 'unknown'),
    httpStatus: result?.httpStatus ?? d?.httpStatus ?? null,
    lastObservedHttpStatus: result?.httpStatus ?? d?.lastObservedHttpStatus ?? d?.httpStatus ?? null,
    attempts: result?.attempts ?? d?.attempts ?? 0,
    retryEvents: result?.retryEvents || error?.retryEvents || [],
    errorCategory: d?.category || null,
    googleStatus: d?.googleStatus || null,
    googleCode: d?.googleCode ?? null,
    providerMessage: d?.providerMessage || null,
    lastProviderMessage: d?.lastProviderMessage || null,
    phase: d?.phase || (localGate?.passed === false ? 'local_gate' : (ok ? 'completed' : 'unknown')),
    localGate: localGate ? { passed: Boolean(localGate.passed), reasonCodes: localGate.reasonCodes || [] } : null,
    responseSchemaValid: result?.responseSchemaValid ?? null,
    preflightPassed: result?.preflightPassed ?? null,
    keyLogged: false,
    promptLogged: false,
  };
}

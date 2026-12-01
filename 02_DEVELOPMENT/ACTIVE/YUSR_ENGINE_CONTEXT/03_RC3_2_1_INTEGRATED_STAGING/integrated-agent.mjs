import { fetchWithPolicy } from '../02_LIVE_LAB_V0_2_RUNTIME/net-policy.mjs';
import { sha256Hex, callTts, DEFAULT_TTS_MODEL } from '../02_LIVE_LAB_V0_2_RUNTIME/lab-core.mjs';
import { buildResponseSchema, validateLocalPayload, validateModelPlan } from './integrated-contract.mjs';

export const INTEGRATED_DEFAULT_MODEL = 'gemini-3.1-flash-lite';
export const INTEGRATED_ALLOWED_MODELS = Object.freeze([INTEGRATED_DEFAULT_MODEL]);
const API_ROOT = 'https://generativelanguage.googleapis.com/v1beta/models/';
const SYSTEM_INSTRUCTIONS = [
  'أنت مساعد يختار أنشطة من مكتبة تعليمية محلية كي يراجع المعلم خطة قصيرة.',
  'لا تشخّص أو تستنتج سببًا طبيًا أو تعليميًا، ولا تصف المتعلم بصفة سلبية.',
  'كل الأهداف والأنشطة المعروضة ثابتة في المكتبة المحلية؛ اختر معرّفًا واحدًا لكل مرحلة من المعرفات المسموحة فقط.',
  'لا تكتب تعليمات أو هدفًا أو تفسيرًا نصيًا حرًا. لا تغير goalId أو سياق المعلم.',
  'لا تضف نتيجة متوقعة أو وعدًا بالتعلم. لا تخاطب طفلًا مباشرة.',
  'استخدم وصف التقدم كملاحظة بشرية فقط، ولا تستنتج منه اتجاهًا أو سببًا.',
  'إذا لم تجد ملاءمة واضحة فاختر needs_teacher_attention وأضف رمز مراجعة مناسبًا.',
  'مدة الجلسة ثابتة محليًا، وليست اختيارًا متاحًا للنموذج. أعد JSON فقط وفق المخطط.'
].join('\n');

export class IntegratedStageError extends Error {
  constructor({ phase = 'unknown', code = 'integrated_stage_error', message = 'تعذر إكمال مرحلة المعالجة.',
    httpStatus = null, lastHttpStatus = null, requestId = null, reasonCodes = [], finishReason = null,
    attempts = null, retryEvents = [], retrySkippedReason = null, terminalFailure = null } = {}) {
    super(message);
    this.name = 'IntegratedStageError';
    this.phase = phase;
    this.code = code;
    this.httpStatus = Number.isInteger(httpStatus) ? httpStatus : null;
    this.lastHttpStatus = Number.isInteger(lastHttpStatus) ? lastHttpStatus : null;
    this.requestId = requestId ? String(requestId).slice(0, 120) : null;
    this.reasonCodes = Array.isArray(reasonCodes) ? reasonCodes.filter(x => typeof x === 'string').slice(0, 12) : [];
    this.finishReason = typeof finishReason === 'string' && /^[A-Z0-9_]{1,80}$/.test(finishReason) ? finishReason : (finishReason == null ? null : 'UNRECOGNIZED');
    this.attempts = Number.isInteger(attempts) ? attempts : null;
    this.retryEvents = Array.isArray(retryEvents) ? retryEvents : [];
    this.retrySkippedReason = retrySkippedReason;
    this.terminalFailure = terminalFailure;
    this.userMessage = message;
  }
}

const BODY_TIMEOUT_DEFAULT_MS = 20000;
/** Headers can arrive and the body can still stall on a weak mobile link; never wait for it forever. */
function withBodyDeadline(promise, ms) {
  let timer;
  const deadline = new Promise((_, reject) => { timer = setTimeout(() => reject(Object.assign(new Error('provider_body_timeout'), { bodyTimeout: true })), ms); });
  return Promise.race([promise, deadline]).finally(() => clearTimeout(timer));
}

function parseJson(text, { httpStatus = null, requestId = null } = {}) {
  const raw = String(text ?? '').trim();
  if (!raw || raw.startsWith('```')) throw new IntegratedStageError({ phase: 'response_parse', code: 'model_output_not_plain_json', httpStatus, requestId,
    message: 'استلمنا رد Google، لكنه لم يكن JSON صالحًا بالشكل المطلوب. لم تُعرض الخطة ولم يُفتح الاعتماد أو الصوت.' });
  if (raw.length > 8000) throw new IntegratedStageError({ phase: 'response_parse', code: 'model_output_oversized', httpStatus, requestId,
    message: 'استلمنا رد Google، لكن حجمه تجاوز الحد المحلي المسموح. لم تُعرض الخطة.' });
  try { return JSON.parse(raw); } catch {
    throw new IntegratedStageError({ phase: 'response_parse', code: 'model_output_invalid_json', httpStatus, requestId,
      message: 'استلمنا رد Google، لكنه لم يُحلل كـ JSON صالح. لم تُعرض الخطة ولم يُفتح الاعتماد أو الصوت.' });
  }
}

function extractRequestId(headers) {
  const value = headers?.get?.('x-request-id') || headers?.get?.('x-goog-request-id') || headers?.get?.('x-guploader-uploadid') || null;
  return value ? String(value).replace(/[^a-zA-Z0-9._:-]/g, '').slice(0, 120) : null;
}

function safeProviderMessage(value) {
  return String(value ?? '').replace(/AIza[0-9A-Za-z_-]{20,}/g, '[REDACTED_API_KEY]')
    .replace(/(x-goog-api-key\s*[:=]\s*)[^\s,;]+/ig, '$1[REDACTED]')
    .replace(/[\r\n\t]+/g, ' ').slice(0, 240);
}
function providerUserMessage(status) {
  return ({
    400: 'رفضت Google صيغة الطلب أو أحد إعداداته (HTTP 400).',
    401: 'لم تقبل Google مفتاح API (HTTP 401). تحقق من المشروع والمفتاح دون مشاركته.',
    402: 'رصيد الدفع المسبق لمشروع Gemini غير كافٍ أو نفد (HTTP 402). راجع Billing في AI Studio؛ إعادة المحاولة أو إنشاء مفتاح جديد لا يعالج الرصيد.',
    403: 'الوصول مرفوض (HTTP 403). راجع صلاحيات المشروع وقيود المفتاح.',
    404: 'النموذج أو المسار غير متاح لهذا المشروع (HTTP 404).',
    429: 'تم بلوغ حد الحصة أو معدل الطلبات (HTTP 429). اتبع النظام انتظارًا لا يقل عن 30 ثانية ومحاولة إضافية واحدة؛ إذا استمر الخطأ فراجع Usage وRate Limits وانتظر تجدد الحصة.',
    500: 'حدث خطأ داخلي في خدمة Google (HTTP 500).',
    502: 'بوابة Google أعادت خطأ مؤقتًا (HTTP 502).',
    503: 'خدمة Gemini غير متاحة مؤقتًا أو تحت ضغط (HTTP 503). هذا لا يثبت أن المفتاح خاطئ.',
    504: 'انتهت مهلة خدمة Google (HTTP 504).',
  })[status] || `فشل مزود Gemini برمز HTTP ${status}.`;
}
async function readProviderError(response) {
  let data = null;
  try { data = typeof response.clone === 'function' ? await response.clone().json() : await response.json(); }
  catch { try { data = JSON.parse(await response.text()); } catch {} }
  const provider = data?.error || {};
  const headers = response?.headers;
  const requestId = headers?.get?.('x-request-id') || headers?.get?.('x-goog-request-id') || headers?.get?.('x-guploader-uploadid') || null;
  return { status: response.status, providerStatus: typeof provider.status === 'string' ? provider.status.slice(0, 64) : null,
    providerCode: typeof provider.code === 'number' ? provider.code : response.status,
    providerMessage: safeProviderMessage(provider.message), requestId: requestId ? String(requestId).slice(0, 120) : null };
}
export class GeminiProviderError extends IntegratedStageError {
  constructor({ status = null, lastHttpStatus = null, providerStatus = null, providerCode = null, providerMessage = '', requestId = null, attempts = 1, retryEvents = [], retrySkippedReason = null, terminalFailure = null, causeCode = null } = {}) {
    const code = causeCode || (status ? `gemini_http_${status}` : 'gemini_provider_network_error');
    let headline;
    if (status) headline = providerUserMessage(status);
    else if (lastHttpStatus && terminalFailure === 'timeout') {
      headline = `انتهت مهلة المحاولة الأخيرة بعد ${attempts} محاولات. آخر استجابة HTTP من Google كانت ${lastHttpStatus}؛ هذا يشير إلى تعذّر مؤقت/ضغط محتمل، ولا يثبت أن مفتاح API غير صالح.`;
    } else if (lastHttpStatus && terminalFailure === 'network') {
      headline = `انقطع الاتصال أثناء المحاولة الأخيرة بعد ${attempts} محاولات. آخر استجابة HTTP من Google كانت ${lastHttpStatus}. تحقق من الشبكة قبل إعادة التجربة.`;
    } else if (lastHttpStatus && terminalFailure === 'overall_deadline') {
      headline = `تجاوز الطلب سقف الزمن الكلي بعد ${attempts} محاولات. آخر استجابة HTTP من Google كانت ${lastHttpStatus}؛ لم تبدأ محاولة أخرى حتى لا يتجاوز الاختبار سقفه الزمني.`;
    } else if (code === 'provider_overall_deadline_exceeded') {
      headline = `تجاوز الطلب سقف الزمن الكلي المسموح به بعد ${attempts} محاولات.`;
    } else if (code === 'provider_timeout') {
      headline = `انتهت مهلة الاتصال بخدمة Gemini بعد ${attempts} محاولات.`;
    } else headline = 'تعذر الوصول إلى خدمة Gemini بسبب مشكلة شبكة.';
    if (retrySkippedReason === 'retry_wait_exceeds_staging_cap') headline += ' طلب المزود الانتظار لأكثر من سقف Staging (120 ثانية)، لذلك لم نعد الطلب مبكرًا.';
    if (retrySkippedReason === 'retry_wait_exceeds_overall_deadline') headline += ' لم تبدأ محاولة أخرى لأن الانتظار المطلوب كان سيتجاوز سقف زمن الطلب الكلي.';
    super({ phase: status ? 'provider_http' : 'provider_transport', code, message: [headline, providerMessage].filter(Boolean).join(' '),
      httpStatus: status, lastHttpStatus, requestId, attempts, retryEvents, retrySkippedReason, terminalFailure });
    this.name = 'GeminiProviderError';
    this.providerStatus = providerStatus;
    this.providerCode = providerCode;
    this.providerMessage = providerMessage;
  }
}

export async function runIntegratedAgent({ payload, apiKey, model = INTEGRATED_DEFAULT_MODEL, fetchImpl = fetch, env = {}, onAttempt = null, onRetry = null }) {
  const inputValidation = validateLocalPayload(payload);
  if (!inputValidation.ok) throw new IntegratedStageError({ phase: 'local_preproxy', code: 'local_preproxy_blocked',
    reasonCodes: inputValidation.errors, message: 'تم حجب الطلب محليًا قبل الاتصال؛ راجع اختيارات المكتبة والحمولة الاصطناعية.' });
  if (typeof apiKey !== 'string' || apiKey.trim().length < 10) throw new IntegratedStageError({ phase: 'client_configuration', code: 'gemini_api_key_required',
    message: 'راجع إعداد الاختبار: أدخل مفتاح Gemini في الحقل المحلي دون مشاركته أو حفظه.' });
  if (!INTEGRATED_ALLOWED_MODELS.includes(model)) throw new IntegratedStageError({ phase: 'client_configuration', code: 'model_not_in_staging_allowlist',
    message: 'إعداد النموذج غير مسموح في فرع Staging الحالي.' });

  const responseJsonSchema = buildResponseSchema(payload);
  const requestBody = {
    systemInstruction: { parts: [{ text: SYSTEM_INSTRUCTIONS }] },
    contents: [{ role: 'user', parts: [{ text: JSON.stringify(payload) }] }],
    generationConfig: {
      temperature: 0.1,
      maxOutputTokens: 600,
      responseMimeType: 'application/json',
      responseJsonSchema,
    },
  };
  const body = JSON.stringify(requestBody);
  const bodyTimeoutMs = Math.max(1000, Math.min(60000, Number(env.YUSR_AI_BODY_TIMEOUT_MS) || BODY_TIMEOUT_DEFAULT_MS));
  const endpoint = `${API_ROOT}${encodeURIComponent(model)}:generateContent`;
  let infraRetries = 0;
  const retryEvents = [];
  const started = Date.now();
  let response;
  try {
    response = await fetchWithPolicy(fetchImpl, endpoint, {
      method: 'POST',
      headers: { 'x-goog-api-key': apiKey, 'Content-Type': 'application/json' },
      body,
    }, {
      timeoutMs: Number(env.YUSR_AI_TIMEOUT_MS) || 15000,
      overallTimeoutMs: Number(env.YUSR_AI_TOTAL_TIMEOUT_MS) || 45000,
      retryDelayMs: env.YUSR_AI_RETRY_DELAY_MS != null ? Number(env.YUSR_AI_RETRY_DELAY_MS) : 1000,
      maxRetries: env.YUSR_AI_MAX_RETRIES != null ? Number(env.YUSR_AI_MAX_RETRIES) : 2,
      sleepImpl: env.YUSR_AI_SLEEP_IMPL, randomImpl: env.YUSR_AI_RANDOM_IMPL,
      onAttempt: detail => onAttempt?.(detail),
      onRetry: event => { infraRetries += 1; retryEvents.push(event); onRetry?.(event); },
    });
  } catch (error) {
    const errorRetries = Array.isArray(error?.retryEvents) ? error.retryEvents : retryEvents;
    const lastHttpStatus = error?.lastHttpStatus ?? [...errorRetries].reverse().find(item => Number.isInteger(item.status))?.status ?? null;
    const attempts = Number.isInteger(error?.attempts) ? error.attempts : infraRetries + 1;
    const requestId = error?.lastRequestId ?? [...errorRetries].reverse().find(item => item.requestId)?.requestId ?? null;
    throw new GeminiProviderError({
      status: null, lastHttpStatus, requestId, attempts, retryEvents: errorRetries,
      retrySkippedReason: error?.retrySkippedReason ?? null,
      terminalFailure: error?.terminalFailure ?? (String(error?.code || '').includes('timeout') ? 'timeout' : 'network'),
      causeCode: error?.code || 'gemini_provider_network_error',
    });
  }
  if (!response.ok) {
    let details;
    try { details = await withBodyDeadline(readProviderError(response), bodyTimeoutMs); }
    catch { details = { status: response.status, providerStatus: null, providerCode: response.status, providerMessage: '', requestId: extractRequestId(response.headers) }; }
    try { await response.body?.cancel?.(); } catch {}
    const diag = response.yusrRetryDiagnostics || { attempts: infraRetries + 1, retryEvents };
    throw new GeminiProviderError({ ...details, attempts: diag.attempts, retryEvents: diag.retryEvents || retryEvents, retrySkippedReason: diag.retrySkippedReason || null, lastHttpStatus: details.status });
  }
  const requestId = extractRequestId(response.headers);
  let data;
  try { data = await withBodyDeadline(response.json(), bodyTimeoutMs); }
  catch (bodyError) {
    if (bodyError?.bodyTimeout) {
      try { await response.body?.cancel?.(); } catch {}
      throw new IntegratedStageError({ phase: 'response_parse', code: 'provider_body_timeout', httpStatus: response.status, requestId,
        message: `وصلت ترويسة استجابة Google (HTTP ${response.status})، لكن جسم الاستجابة لم يكتمل خلال المهلة المحلية. لم تُعرض الخطة ولم يُفتح الاعتماد أو الصوت.` });
    }
    throw new IntegratedStageError({ phase: 'response_parse', code: 'provider_success_body_invalid_json', httpStatus: response.status, requestId,
      message: `استلمنا استجابة من Google (HTTP ${response.status})، لكن جسم الاستجابة لم يكن JSON صالحًا. لم تُعرض الخطة.` });
  }
  const candidate = data?.candidates?.[0];
  if (!candidate) throw new IntegratedStageError({ phase: 'response_parse', code: 'gemini_candidate_missing', httpStatus: response.status, requestId,
    message: `استلمنا استجابة من Google (HTTP ${response.status})، لكن لم تتضمن مرشح خطة قابلًا للقراءة. لم تُعرض الخطة.` });
  if (candidate.finishReason !== 'STOP') {
    const finishReason = typeof candidate.finishReason === 'string' && /^[A-Z0-9_]{1,80}$/.test(candidate.finishReason) ? candidate.finishReason : 'UNRECOGNIZED';
    throw new IntegratedStageError({ phase: 'response_completion', code: `gemini_finish_reason_${finishReason.toLowerCase()}`,
      httpStatus: response.status, requestId, finishReason,
      message: `استلمنا استجابة من Google (HTTP ${response.status})، لكن النموذج لم يكمل الرد بالشكل المتوقع (${finishReason}). لم تُعرض الخطة.` });
  }
  const output = (candidate.content?.parts || []).map(part => part.text || '').join('');
  const plan = parseJson(output, { httpStatus: response.status, requestId });
  const validation = validateModelPlan(plan, payload);
  if (!validation.ok) throw new IntegratedStageError({ phase: 'response_validation', code: 'local_output_gate_blocked', httpStatus: response.status, requestId,
    reasonCodes: validation.errors,
    message: `استلمنا رد Google (HTTP ${response.status})، لكن الخطة لم تجتز الفحص المحلي: ${validation.errors.join(', ')}. لم تُعرض الخطة ولم يُفتح الاعتماد أو الصوت.` });
  const [bodySha256, payloadSha256, instructionsSha256] = await Promise.all([
    sha256Hex(body), sha256Hex(JSON.stringify(payload)), sha256Hex(SYSTEM_INSTRUCTIONS),
  ]);
  return {
    plan,
    model,
    ms: Date.now() - started,
    usage: data.usageMetadata || null,
    infraRetries, attempts: infraRetries + 1, retryEvents, httpStatus: response.status, requestId, phase: 'response_validated',
    validation,
    instructionsSha256,
    outbound: {
      endpoint,
      method: 'POST',
      bodyBytes: new TextEncoder().encode(body).length,
      bodySha256,
      payloadSha256,
      apiKeySentInHeaderOnly: true,
      payload,
      note: 'الحمولة تحتوي سياقًا اصطناعيًا ومعرّفات ونصوص مكتبة ثابتة فقط؛ لا تحتوي هوية أو نص قراءة حر أو تسجيلًا صوتيًا.'
    },
  };
}

export async function makeTeacherAudioPreview({ apiKey, plan, payload, voice = 'Kore', fetchImpl = fetch }) {
  if (!plan || plan.status !== 'ready_for_teacher_review') throw new Error('teacher_approval_required_before_tts');
  const { buildDisplayPlan } = await import('./integrated-contract.mjs');
  const display = buildDisplayPlan(plan, payload);
  const text = [
    `هدف الجلسة: ${display.goal.objective}.`,
    ...display.stages.map(stage => `${stage.label}: ${stage.option.instruction}`),
  ].join(' ');
  return callTts({
    key: apiKey,
    model: DEFAULT_TTS_MODEL,
    text,
    style: 'اقرأ بالعربية الفصحى بوضوح وبسرعة هادئة. هذه معاينة للمعلم وليست خطابًا مباشرًا لطفل.',
    voice,
    fetchImpl,
  });
}

export { DEFAULT_TTS_MODEL };

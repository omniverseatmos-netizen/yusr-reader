import {
  AGE_BANDS, READING_LEVELS, SKILL_NEEDS, getCatalogItem, getEvidenceFor,
} from '../01_CANONICAL_RC3_1_4_LIBRARY/guided-teaching-library.mjs';
import {
  SYNTHETIC_SCENARIOS, PROGRESS_BANDS, getCompatibleSkills, getCompatibleTextForms, getCompatibleGoals,
  getAllowedStageOptions, LIVE_STAGE_SPECS,
} from './integrated-catalog-adapter.mjs';
import { buildLocalPayload, buildDisplayPlan, validateLocalPayload, validateSelection } from './integrated-contract.mjs';
import { runIntegratedAgent, makeTeacherAudioPreview, INTEGRATED_DEFAULT_MODEL } from './integrated-agent.mjs';
import { sha256Hex } from '../02_LIVE_LAB_V0_2_RUNTIME/lab-core.mjs';

const $ = id => document.getElementById(id);
let payload = null;
let current = null;
let approved = false;
let ttsUsed = false;
let audioUrl = null;
let events = [];
let busy = false;

function addOptions(select, items, preferredId = null) {
  select.replaceChildren();
  for (const item of items) {
    const option = document.createElement('option');
    option.value = item.id;
    option.textContent = item.label;
    select.append(option);
  }
  if (preferredId && items.some(item => item.id === preferredId)) select.value = preferredId;
  else if (items.length) select.value = items[0].id;
}

function setText(id, value) { $(id).textContent = String(value ?? ''); }

function appendEvidenceText(container, tag, text, className = '') {
  const element = document.createElement(tag);
  if (className) element.className = className;
  element.textContent = text;
  container.append(element);
}

function renderEvidence() {
  const box = $('evidence-note');
  box.replaceChildren();
  appendEvidenceText(box, 'strong', 'أساس الاختيار ونطاق الدليل');
  const goal = getCatalogItem($('goal').value);
  if (!goal?.evidence) {
    appendEvidenceText(box, 'p', 'اختر هدفًا صالحًا لعرض مصادره وحدود تعميمها.');
    return;
  }
  const p = document.createElement('p');
  const strong = document.createElement('b');
  strong.textContent = `${goal.label}: `;
  p.append(strong, document.createTextNode(`${goal.evidence.strength}. ${goal.evidence.scope}`));
  box.append(p);
  for (const source of getEvidenceFor(goal)) {
    const line = document.createElement('p');
    line.className = 'subtle';
    const link = document.createElement('a');
    link.href = source.url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = `${source.title} (${source.year})`;
    line.append(document.createTextNode('مرجع: '), link, document.createTextNode(` — ${source.scope}`));
    box.append(line);
  }
  appendEvidenceText(box, 'p', 'قوة المصدر ونطاقه لا يثبتان فاعلية النشاط على طفل بعينه أو فاعلية يُسر.', 'subtle');
}

function selectedValues() {
  return {
    scenarioId: $('scenario').value,
    ageBand: $('age-band').value,
    readingLevel: $('reading-level').value,
    skillNeed: $('skill-need').value,
    progressBand: $('progress-band').value,
    textFormId: $('text-form').value,
    goalId: $('goal').value,
  };
}

function clearAudio() {
  if (audioUrl) URL.revokeObjectURL(audioUrl);
  audioUrl = null;
  $('player').pause();
  $('player').hidden = true;
  $('player').removeAttribute('src');
  $('download-audio').hidden = true;
  $('download-audio').removeAttribute('href');
  setText('voice-status', 'الصوت مقفول حتى موافقة المعلم. وقد راجع المطوّر (متحدث عربي) صوت Google الجاهز في تجارب سابقة ووجده سليم النطق ومعبّرًا؛ استمع إلى هذه المعاينة وقيّمها بنفسك.');
}

function clearPlanState(message = 'تغيرت الاختيارات؛ أعد فحص الحمولة المحلية.') {
  payload = null;
  current = null;
  approved = false;
  ttsUsed = false;
  $('generate').disabled = true;
  $('approve').disabled = true;
  $('reject').disabled = true;
  $('reset-plan').disabled = true;
  $('make-audio').disabled = true;
  $('plan').hidden = true;
  $('plan').replaceChildren();
  $('raw-plan').textContent = 'لا توجد استجابة بعد.';
  $('payload-preview').textContent = 'لا توجد حمولة بعد.';
  setText('preproxy-status', message);
  setText('agent-status', 'لم يبدأ الوكيل.');
  setText('validation', 'لم تبدأ مراجعة مخرجات النموذج.');
  clearAudio();
  updateGenerateEnabled();
}

function updateGenerateEnabled() {
  const keyPresent = $('api-key').value.trim().length >= 10;
  const permitted = $('live-consent').checked;
  $('generate').disabled = busy || !payload || !keyPresent || !permitted;
}

function updateGoalOptions(preferred = null) {
  const goals = getCompatibleGoals({
    need: $('skill-need').value,
    level: $('reading-level').value,
    age: $('age-band').value,
    textForm: $('text-form').value,
  });
  addOptions($('goal'), goals, preferred || $('goal').value);
  renderEvidence();
}

function updateTextForms(preferred = null) {
  const forms = getCompatibleTextForms({
    need: $('skill-need').value,
    level: $('reading-level').value,
    age: $('age-band').value,
  });
  addOptions($('text-form'), forms, preferred || $('text-form').value);
  updateGoalOptions();
}

function updateSkills(preferred = null) {
  const skills = getCompatibleSkills({ level: $('reading-level').value, age: $('age-band').value });
  addOptions($('skill-need'), skills, preferred || $('skill-need').value);
  updateTextForms();
}

function loadScenario(id) {
  const scenario = SYNTHETIC_SCENARIOS.find(item => item.id === id) || SYNTHETIC_SCENARIOS[0];
  $('age-band').value = scenario.ageBand;
  $('reading-level').value = scenario.level;
  $('progress-band').value = scenario.progressBand;
  updateSkills(scenario.need);
  $('text-form').value = scenario.textForm;
  updateGoalOptions();
  clearPlanState('تم تحميل سيناريو اصطناعي. افحص الحمولة محليًا قبل أي اتصال.');
}

function addPlanCard(parent, title, minutes, item) {
  const article = document.createElement('article');
  article.className = 'plan-card';
  appendEvidenceText(article, 'h3', `${title} · ${minutes} دقائق`);
  appendEvidenceText(article, 'p', item?.label || 'معرف غير متاح');
  appendEvidenceText(article, 'p', item?.instruction || '', 'hint');
  parent.append(article);
}

function renderPlan(result) {
  const display = buildDisplayPlan(result.plan, payload);
  const box = $('plan');
  box.replaceChildren();
  appendEvidenceText(box, 'h3', `هدف الجلسة: ${display.goal.objective}`);
  appendEvidenceText(box, 'p', `المدة الثابتة: ${display.durationMinutes} دقائق. يحددها النظام محليًا.` , 'hint');
  for (const stage of display.stages) addPlanCard(box, stage.label, stage.minutes, stage.option);
  appendEvidenceText(box, 'h3', 'أسباب الاختيار');
  for (const code of display.rationaleCodes) appendEvidenceText(box, 'p', rationaleLabel(code));
  if (display.reviewFlagCodes.length) {
    appendEvidenceText(box, 'h3', 'ملاحظات تتطلب مراجعة');
    for (const code of display.reviewFlagCodes) appendEvidenceText(box, 'p', reviewLabel(code), 'flag');
  }
  box.hidden = false;
  $('raw-plan').textContent = JSON.stringify(result.plan, null, 2);
  setText('validation', JSON.stringify(result.validation, null, 2));
  if (result.plan.status === 'ready_for_teacher_review') {
    setText('agent-status', 'اجتاز المقترح الفحص المحلي؛ ينتظر قرار المعلم. لا توجد موافقة تلقائية.');
    $('approve').disabled = false;
  } else {
    setText('agent-status', 'المقترح يحتاج انتباه المعلم؛ لن يُفتح الاعتماد أو الصوت. راجع الاختيارات وأعد المحاولة.');
    $('approve').disabled = true;
  }
  $('reject').disabled = false;
  $('reset-plan').disabled = false;
}

function rationaleLabel(code) {
  return ({
    skill_alignment: 'الأنشطة متصلة بالمهارة التي اختارها المعلم.',
    level_scaffold: 'الاختيارات تراعي مستوى القراءة الذي حدده المعلم.',
    text_form_alignment: 'الأنشطة متوافقة مع شكل المادة المختار.',
    teacher_goal_preserved: 'تم الحفاظ على هدف المعلم.',
    progress_context_respected: 'استُخدم وصف التقدم كملاحظة بشرية فقط.',
  })[code] || 'رمز مراجعة غير معروف.';
}
function reviewLabel(code) {
  return ({
    confirm_text_suitability: 'يجب مراجعة ملاءمة مادة القراءة الفعلية قبل الاستخدام.',
    check_letter_name_vs_sound: 'تحقق من التفريق بين اسم الحرف وصوته أو مقطعه المشكول.',
    context_may_be_insufficient: 'قد لا تكفي الاختيارات وحدها؛ يلزم تقدير المعلم.',
  })[code] || 'ملاحظة غير معروفة.';
}

async function logEvent(event, details = {}) {
  const entry = { event, at: new Date().toISOString(), synthetic: true };
  for (const key of ['ok', 'phase', 'code', 'reasonCodes', 'finishReason', 'model', 'ms', 'infraRetries', 'attempts', 'usage', 'httpStatus', 'lastHttpStatus', 'terminalFailure', 'providerStatus', 'providerCode', 'requestId', 'retryEvents', 'retrySkippedReason']) if (details[key] !== undefined) entry[key] = details[key];
  if (details.hashInput != null) entry.outputSha256 = await sha256Hex(details.hashInput);
  if (details.payloadSha256) entry.payloadSha256 = details.payloadSha256;
  if (details.instructionsSha256) entry.instructionsSha256 = details.instructionsSha256;
  if (details.note) entry.note = String(details.note).slice(0, 150);
  events.push(entry);
  setText('log', JSON.stringify(events, null, 2));
  $('download-log').disabled = false;
}

function refreshPayload() {
  clearPlanState('جارٍ فحص السياق المحلي…');
  try {
    const selection = selectedValues();
    const selectionCheck = validateSelection(selection);
    if (!selectionCheck.ok) throw new Error(selectionCheck.errors.join(','));
    payload = buildLocalPayload(selection);
    const result = validateLocalPayload(payload);
    if (!result.ok) throw new Error(result.errors.join(','));
    $('payload-preview').textContent = JSON.stringify(payload, null, 2);
    setText('preproxy-status', 'PASS — Local Pre-Proxy: سياق اصطناعي ومعرّفات ونصوص مكتبة ثابتة فقط؛ لا هوية أو نص قراءة أو صوت. لم يُرسل أي طلب بعد.');
  } catch (error) {
    payload = null;
    $('payload-preview').textContent = 'تم الحجب قبل الشبكة.';
    setText('preproxy-status', 'BLOCK — ' + String(error?.message || error));
  }
  updateGenerateEnabled();
}

// Initial closed choices from the single canonical RC3.1.4 library.
addOptions($('scenario'), SYNTHETIC_SCENARIOS, 'S1');
addOptions($('age-band'), AGE_BANDS, '9-10');
addOptions($('reading-level'), READING_LEVELS, 'emergent');
addOptions($('skill-need'), SKILL_NEEDS, 'letters');
addOptions($('progress-band'), PROGRESS_BANDS, 'stable');
addOptions($('voice'), [
  { id: 'Kore', label: 'Kore' }, { id: 'Puck', label: 'Puck' }, { id: 'Charon', label: 'Charon' },
  { id: 'Zephyr', label: 'Zephyr' }, { id: 'Aoede', label: 'Aoede' }, { id: 'Fenrir', label: 'Fenrir' },
], 'Kore');
$('scenario').addEventListener('change', () => loadScenario($('scenario').value));
$('age-band').addEventListener('change', () => { updateSkills(); clearPlanState(); });
$('reading-level').addEventListener('change', () => { updateSkills(); clearPlanState(); });
$('skill-need').addEventListener('change', () => { updateTextForms(); clearPlanState(); });
$('text-form').addEventListener('change', () => { updateGoalOptions(); clearPlanState(); });
$('goal').addEventListener('change', () => { renderEvidence(); clearPlanState(); });
$('progress-band').addEventListener('change', () => clearPlanState());
$('api-key').addEventListener('input', updateGenerateEnabled);
$('live-consent').addEventListener('change', updateGenerateEnabled);
$('prepare').addEventListener('click', refreshPayload);
$('clear').addEventListener('click', () => {
  $('scenario').value = 'S1';
  loadScenario('S1');
  $('live-consent').checked = false;
  $('api-key').value = '';
  clearPlanState('تمت إعادة ضبط السياق والموافقة.');
});

$('generate').addEventListener('click', async () => {
  if (busy || !payload) return setText('agent-status', 'جهّز الحمولة المحلية أولًا.');
  if (!$('live-consent').checked) return setText('agent-status', 'الموافقة الصريحة مطلوبة قبل أي اتصال حي.');
  const apiKey = $('api-key').value.trim();
  if (apiKey.length < 10) return setText('agent-status', 'أدخل مفتاح Gemini صالحًا للاختبار الحي.');
  const preflight = validateLocalPayload(payload);
  if (!preflight.ok) return setText('agent-status', 'BLOCK — ' + preflight.errors.join(','));
  current = null; approved = false; ttsUsed = false;
  clearAudio();
  $('plan').replaceChildren(); $('plan').hidden = true;
  $('approve').disabled = true; $('reject').disabled = true; $('reset-plan').disabled = true; $('make-audio').disabled = true;
  $('generate').disabled = true; busy = true;
  setText('agent-status', 'جارٍ استدعاء Gemini بعد نجاح Local Pre-Proxy…');
  setText('validation', 'في انتظار الاستجابة والفحص المحلي.');
  const started = Date.now();
  try {
    const result = await runIntegratedAgent({
      payload, apiKey, model: INTEGRATED_DEFAULT_MODEL,
      onAttempt: detail => setText('agent-status', `جارٍ إرسال المحاولة ${detail.attempt} من ${detail.maxAttempts} (مهلة هذه المحاولة ${Math.ceil(detail.timeoutMs / 1000)} ثانية)…`),
      onRetry: event => setText('agent-status', Number.isInteger(event.status)
        ? `استجابة Google المؤقتة HTTP ${event.status}. إعادة المحاولة ${event.attempt} بعد ${Math.ceil(event.delayMs / 1000)} ثانية…`
        : `انتهت مهلة/تعذر اتصال المحاولة ${event.attempt}. إعادة المحاولة بعد ${Math.ceil(event.delayMs / 1000)} ثانية…`),
    });
    current = result;
    renderPlan(result);
    await logEvent('live_agent_plan', { ok: true, phase: result.phase || 'response_validated', model: result.model, ms: result.ms, infraRetries: result.infraRetries, attempts: result.attempts, httpStatus: result.httpStatus, requestId: result.requestId, retryEvents: result.retryEvents,
      usage: result.usage, hashInput: JSON.stringify(result.plan), payloadSha256: result.outbound.payloadSha256,
      instructionsSha256: result.instructionsSha256 });
  } catch (error) {
    const phase = String(error?.phase || 'unknown');
    const headline = error?.userMessage || String(error?.message || error).slice(0, 220);
    const retryCount = Number.isInteger(error?.attempts) ? error.attempts : undefined;
    const retrySuffix = retryCount ? ` عدد المحاولات: ${retryCount}.` : '';
    if (phase === 'local_preproxy') {
      setText('agent-status', 'تم حجب الطلب محليًا قبل الاتصال: ' + headline);
    } else if (phase === 'client_configuration') {
      setText('agent-status', 'راجع إعداد الاختبار: ' + headline);
    } else if (['response_validation', 'response_parse', 'response_completion'].includes(phase)) {
      setText('agent-status', headline + retrySuffix);
    } else {
      setText('agent-status', 'تعذر اتصال Gemini: ' + headline + retrySuffix);
    }
    await logEvent('live_agent_plan', { ok: false, phase, code: error?.code || 'integrated_stage_error',
      reasonCodes: error?.reasonCodes ?? undefined, finishReason: error?.finishReason ?? undefined,
      ms: Date.now() - started, infraRetries: Math.max(0, (retryCount || 1) - 1), attempts: retryCount,
      httpStatus: error?.httpStatus ?? undefined, lastHttpStatus: error?.lastHttpStatus ?? undefined,
      terminalFailure: error?.terminalFailure ?? undefined, providerStatus: error?.providerStatus ?? undefined,
      providerCode: error?.providerCode ?? undefined, requestId: error?.requestId ?? undefined,
      retryEvents: error?.retryEvents ?? undefined, retrySkippedReason: error?.retrySkippedReason ?? undefined,
      note: String(error?.code || phase || 'integrated_stage_error').slice(0, 80) });
  } finally {
    busy = false;
    updateGenerateEnabled();
  }
});

$('approve').addEventListener('click', async () => {
  if (!current || current.plan.status !== 'ready_for_teacher_review' || approved) return;
  approved = true;
  $('approve').disabled = true; $('reject').disabled = true; $('make-audio').disabled = false;
  setText('agent-status', 'اعتمد المعلم الخطة للمعاينة فقط. لم تُنشر ولم تُرسل إلى طفل.');
  await logEvent('teacher_approved_preview', { ok: true, hashInput: JSON.stringify(current.plan) });
});
$('reject').addEventListener('click', async () => {
  if (!current) return;
  approved = false;
  $('approve').disabled = true; $('reject').disabled = true; $('make-audio').disabled = true;
  setText('agent-status', 'رفض المعلم المقترح؛ لم يتم إنشاء صوت.');
  await logEvent('teacher_rejected', { ok: true, hashInput: JSON.stringify(current.plan) });
});
$('reset-plan').addEventListener('click', async () => {
  if (current) await logEvent('plan_reset', { ok: true, hashInput: JSON.stringify(current.plan) });
  clearPlanState('تم إنهاء المقترح. أعد فحص السياق لبدء محاولة جديدة.');
});
$('make-audio').addEventListener('click', async () => {
  if (!approved || !current || ttsUsed) return setText('voice-status', 'الصوت مقفول حتى الموافقة، ومتاح بمحاولة واحدة لكل خطة.');
  if (!$('live-consent').checked) return setText('voice-status', 'أعد تفعيل الموافقة الصريحة قبل الاتصال.');
  const key = $('api-key').value.trim();
  if (key.length < 10) return setText('voice-status', 'أدخل مفتاح Gemini مرة أخرى للمعاينة الصوتية.');
  ttsUsed = true;
  $('make-audio').disabled = true;
  setText('voice-status', 'جارٍ إنشاء معاينة صوتية واحدة بعد الموافقة…');
  const started = Date.now();
  try {
    const audio = await makeTeacherAudioPreview({ apiKey: key, plan: current.plan, payload, voice: $('voice').value });
    if (audioUrl) URL.revokeObjectURL(audioUrl);
    audioUrl = URL.createObjectURL(new Blob([audio.bytes], { type: audio.mimeType }));
    $('player').src = audioUrl; $('player').hidden = false;
    $('download-audio').href = audioUrl; $('download-audio').download = 'YUSR_10.9_teacher_preview.wav'; $('download-audio').hidden = false;
    setText('voice-status', `اكتملت معاينة المعلم. النموذج: ${audio.model}؛ الصوت: ${audio.voice}؛ الزمن: ${audio.ms}ms. راجع المطوّر (متحدث عربي) صوت Google الجاهز سابقًا ووجده سليم النطق؛ استمع وقيّم هذه المعاينة بنفسك.`);
    await logEvent('teacher_preview_tts', { ok: true, model: audio.model, ms: audio.ms, usage: audio.usage,
      hashInput: audio.bytes, note: `voice=${audio.voice};bytes=${audio.bytes.length}` });
  } catch (error) {
    setText('voice-status', 'فشل TTS: ' + String(error?.message || error).slice(0, 180));
    await logEvent('teacher_preview_tts', { ok: false, ms: Date.now() - started, note: String(error?.message || error) });
  }
  $('make-audio').disabled = true;
});
$('download-log').addEventListener('click', () => {
  const blob = new Blob([JSON.stringify({ tool: 'YUSR 10.9 Integrated Staging', synthetic: true, events }, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'yusr-rc3224-staging-log.json'; anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});
window.addEventListener('pagehide', () => {
  $('api-key').value = '';
  if (audioUrl) URL.revokeObjectURL(audioUrl);
});

// Initialize default S1 context without invoking any network request.
loadScenario('S1');

import { AGE_BANDS, READING_LEVELS, SKILL_NEEDS, TEXT_FORMS, getObjectiveOptions, getGuidedOptions, getCatalogItem } from '../YUSR_ENGINE_CONTEXT/01_CANONICAL_RC3_1_4_LIBRARY/guided-teaching-library.mjs';
import { callGemini, DEFAULT_MODEL, makeDiagnosticEvent } from './provider-client.mjs';
import { buildPrompt, validateLocalRequestPayload, validateModelProposal, PRIVACY_CONTRACT, AGENT_PROPOSAL_JSON_SCHEMA } from './agent-gates.mjs';

const $ = id => document.getElementById(id);
const log = [];
let requestPayload = null;
let lastProposal = null;
let keyRevision = 0;
let testedKeyRevision = null;
let approved = false;

function fillSelect(id, options, selected) {
  const el = $(id); el.replaceChildren();
  for (const opt of options) {
    const node = document.createElement('option');
    node.value = opt.id; node.textContent = opt.label; el.append(node);
  }
  if (selected && options.some(o => o.id === selected)) el.value = selected;
}

function defaultsForScenario() {
  const map = {
    'letter-confusion': { age: '6-8', level: 'emergent', skill: 'letters', form: 'letter' },
    'low-confidence-reader': { age: '9-10', level: 'developing', skill: 'fluency', form: 'connected-short' },
    'older-struggling-reader': { age: '11-13', level: 'connected', skill: 'decoding', form: 'multisyllabic' },
  };
  return map[$('scenario').value];
}

function selectedOptions() {
  return {
    goal: getCatalogItem($('goal').value),
    warmup: getCatalogItem($('warmup').value),
    guided: getCatalogItem($('guided').value),
    reflection: getCatalogItem($('reflection').value),
  };
}

function refillCatalog() {
  const defaults = defaultsForScenario();
  const age = $('age').value || defaults.age;
  const level = $('level').value || defaults.level;
  const skill = $('skill').value || defaults.skill;
  let form = $('form').value || defaults.form;
  const availableForms = TEXT_FORMS.filter(item => item.levels.includes(level) && item.ageBands.includes(age));
  fillSelect('form', availableForms, form);
  form = $('form').value;
  const goals = getObjectiveOptions({ need: skill, level, age, textForm: form });
  const warmups = getGuidedOptions({ stage: 'warmup', need: skill, level, age, textForm: form });
  const guided = getGuidedOptions({ stage: 'guided-reading', need: skill, level, age, textForm: form });
  const reflections = getGuidedOptions({ stage: 'reflection', need: skill, level, age, textForm: form });
  fillSelect('goal', goals, $('goal').value);
  fillSelect('warmup', warmups, $('warmup').value);
  fillSelect('guided', guided, $('guided').value);
  fillSelect('reflection', reflections, $('reflection').value);
  return { goals, warmups, guided, reflections };
}

function buildPayload() {
  const selected = selectedOptions();
  return {
    schemaVersion: 'yusr.rc323.input.v1',
    teacherContext: {
      scenarioId: $('scenario').value,
      ageBand: $('age').value,
      readingLevel: $('level').value,
      skillNeed: $('skill').value,
      progressBand: $('progress').value,
    },
    teacherChoices: {
      goalId: $('goal').value,
      warmupId: $('warmup').value,
      guidedReadingId: $('guided').value,
      reflectionId: $('reflection').value,
      textFormId: $('form').value,
    },
    selectedLibrary: {
      goal: selected.goal ? { id: selected.goal.id, label: selected.goal.label, instruction: selected.goal.objective } : null,
      warmup: selected.warmup ? { id: selected.warmup.id, label: selected.warmup.label, instruction: selected.warmup.instruction } : null,
      guidedReading: selected.guided ? { id: selected.guided.id, label: selected.guided.label, instruction: selected.guided.instruction } : null,
      reflection: selected.reflection ? { id: selected.reflection.id, label: selected.reflection.label, instruction: selected.reflection.instruction } : null,
    },
    privacyContract: PRIVACY_CONTRACT,
  };
}

function showLocalGate() {
  refillCatalog();
  requestPayload = buildPayload();
  const result = validateLocalRequestPayload(requestPayload);
  $('payload').textContent = JSON.stringify(requestPayload, null, 2);
  $('localStatus').className = 'status ' + (result.passed ? 'ok' : 'bad');
  $('localStatus').textContent = result.passed
    ? 'PASS — الحمولة اصطناعية ومطابقة للقوائم المغلقة. أصبحت مؤهلة لاختبار الاتصال؛ لم يُرسل أي طلب بعد.'
    : 'BLOCK — فشل فحص الحمولة المحلية: ' + result.reasonCodes.join(', ');
  $('probe').disabled = !result.passed;
  $('generate').disabled = !result.passed || testedKeyRevision !== keyRevision || Boolean(lastProposal && !approved && lastProposal.state === 'awaiting_teacher_approval');
  $('approve').disabled = !lastProposal || lastProposal.state !== 'awaiting_teacher_approval';
  $('reject').disabled = !lastProposal || lastProposal.state !== 'awaiting_teacher_approval';
  return result;
}

function setStatus(id, text, mode = '') { $(id).className = 'status' + (mode ? ' ' + mode : ''); $(id).textContent = text; }

async function logEvent(entry) {
  log.push(entry);
  $('log').textContent = JSON.stringify(log, null, 2);
  $('download').disabled = false;
}

async function testConnection() {
  const gate = showLocalGate();
  if (!gate.passed) return;
  const key = $('apiKey').value.trim();
  if (!key) return setStatus('providerStatus', 'أدخل مفتاح Gemini API أولًا.', 'bad');
  if (!$('consent').checked) return setStatus('providerStatus', 'فعّل تأكيد استخدام البيانات الاصطناعية قبل الاتصال.', 'bad');
  $('probe').disabled = true; $('generate').disabled = true;
  setStatus('providerStatus', 'جارٍ اختبار اتصال Google بطلب اصطناعي قصير…');
  const startedAt = Date.now();
  try {
    const result = await callGemini({ apiKey: key, model: DEFAULT_MODEL, prompt: 'أجب بكلمة واحدة فقط: OK', requestKind: 'probe' });
    testedKeyRevision = keyRevision;
    $('generate').disabled = false;
    setStatus('providerStatus', `نجح اختبار الاتصال — HTTP ${result.httpStatus} · ${result.elapsedMs}ms · ${result.attempts} محاولة. لم تُرسل اختيارات المكتبة في هذا الاختبار.`, 'ok');
    const event = makeDiagnosticEvent({ kind: 'gemini_connection_probe', model: result.model, ok: true, result, startedAt, localGate: gate });
    await logEvent(event);
  } catch (error) {
    testedKeyRevision = null;
    const d = error.diagnostic || {};
    const code = d.httpStatus ? `HTTP ${d.httpStatus}${d.googleStatus ? ' · ' + d.googleStatus : ''}` : (d.category || error.message);
    const lastSeen = d.lastObservedHttpStatus && d.lastObservedHttpStatus !== d.httpStatus ? ` آخر استجابة HTTP مرصودة: ${d.lastObservedHttpStatus}.` : '';
    setStatus('providerStatus', `${d.friendly || categoryText(d.category)} ${code}.${lastSeen} مرحلة الفشل: ${d.phase || 'unknown'}؛ الاتصال بالمزوّد: ${d.providerContact || 'unknown'}؛ المحاولات: ${d.attempts || 0}.`, 'bad');
    const event = makeDiagnosticEvent({ kind: 'gemini_connection_probe', model: DEFAULT_MODEL, ok: false, error, startedAt, localGate: gate });
    await logEvent(event);
  } finally {
    $('probe').disabled = false;
    $('generate').disabled = testedKeyRevision !== keyRevision || !validateLocalRequestPayload(requestPayload).passed;
  }
}

function categoryText(category) {
  const map = {
    invalid_api_key: 'مفتاح API غير صالح.',
    unauthorized: 'فشل المصادقة.',
    permission_or_api_restriction: 'مشكلة إذن أو تقييد API.',
    model_or_endpoint_not_found: 'اسم النموذج أو المسار غير متاح.',
    quota_or_rate_limit: 'تم تجاوز الحصة أو معدل الطلبات.',
    provider_unavailable: 'خدمة Google غير متاحة مؤقتًا.',
    provider_rejected_request: 'Google رفضت الطلب؛ راجع رسالة المزود المنقحة في سجل JSON.',
    browser_network_or_cors: 'تعذر تأكيد اتصال المتصفح؛ افحص الشبكة أو CORS.',
    local_timeout: 'انتهت المهلة المحلية.',
    invalid_response_json: 'رد Google ليس JSON صالحًا.',
    empty_model_response: 'رد Google ناجح لكنه بلا نص.',
    missing_api_key: 'مفتاح API مفقود.',
  };
  return map[category] || 'فشل غير مصنف.';
}

async function generateLiveProposal() {
  const gate = showLocalGate();
  if (!gate.passed) return;
  const key = $('apiKey').value.trim();
  if (!key || testedKeyRevision !== keyRevision) {
    testedKeyRevision = null;
    $('generate').disabled = true;
    return setStatus('providerStatus', 'أعد اختبار الاتصال بعد إدخال المفتاح أو تغييره.', 'bad');
  }
  if (!$('consent').checked) return setStatus('providerStatus', 'فعّل تأكيد استخدام البيانات الاصطناعية قبل الاتصال.', 'bad');
  $('generate').disabled = true; $('approve').disabled = true; $('reject').disabled = true;
  setStatus('proposalStatus', 'جارٍ إرسال الاختيارات الاصطناعية إلى Gemini…');
  const startedAt = Date.now();
  try {
    const prompt = buildPrompt(requestPayload);
    const result = await callGemini({ apiKey: key, model: DEFAULT_MODEL, prompt, requestKind: 'agent', responseJsonSchema: AGENT_PROPOSAL_JSON_SCHEMA });
    const checked = validateModelProposal(result.text, requestPayload);
    lastProposal = checked; approved = false;
    $('proposal').textContent = JSON.stringify({ state: checked.state, responseValidation: checked.responseValidation, plan: checked.parsed, approval: checked.approval }, null, 2);
    $('preflight').textContent = JSON.stringify(checked.preflight, null, 2);
    const valid = checked.responseValidation.valid;
    const passed = checked.preflight?.passed === true;
    const duration = '2+5+2 = 9 دقائق';
    if (valid && passed) {
      setStatus('proposalStatus', `وصل رد Gemini واجتاز مخطط JSON وPreflight. الحالة: بانتظار موافقة المعلم للمعاينة فقط. ${duration}.`, 'ok');
    } else {
      setStatus('proposalStatus', `وصل رد Gemini لكن لم يجتز فحص المخرجات. لا يمكن الاعتماد. الحالة: ${checked.state}. راجع تفاصيل JSON وPreflight.`, 'bad');
    }
    $('approve').disabled = checked.state !== 'awaiting_teacher_approval';
    $('reject').disabled = checked.state !== 'awaiting_teacher_approval';
    const loggedResult = { ...result, responseSchemaValid: valid, preflightPassed: passed };
    await logEvent(makeDiagnosticEvent({ kind: 'gemini_live_agent_plan', model: result.model, ok: valid && passed, result: loggedResult, startedAt, localGate: gate }));
  } catch (error) {
    const d = error.diagnostic || {};
    $('proposal').textContent = 'لا توجد استجابة صالحة.';
    $('preflight').textContent = 'لم يبدأ Preflight لعدم وجود مقترح صالح.';
    const details = d.httpStatus ? `HTTP ${d.httpStatus}${d.googleStatus ? ' · ' + d.googleStatus : ''}` : (d.category || error.message);
    const lastSeen = d.lastObservedHttpStatus && d.lastObservedHttpStatus !== d.httpStatus ? ` آخر استجابة HTTP مرصودة: ${d.lastObservedHttpStatus}.` : '';
    setStatus('proposalStatus', `${d.friendly || categoryText(d.category)} ${details}.${lastSeen} المرحلة: ${d.phase || 'unknown'}؛ اتصال Google: ${d.providerContact || 'unknown'}؛ المحاولات: ${d.attempts || 0}.`, 'bad');
    await logEvent(makeDiagnosticEvent({ kind: 'gemini_live_agent_plan', model: DEFAULT_MODEL, ok: false, error, startedAt, localGate: gate }));
  } finally {
    $('generate').disabled = testedKeyRevision !== keyRevision || !validateLocalRequestPayload(requestPayload).passed;
  }
}

function applyScenarioDefaults() {
  const d = defaultsForScenario();
  fillSelect('age', AGE_BANDS, d.age);
  fillSelect('level', READING_LEVELS, d.level);
  fillSelect('skill', SKILL_NEEDS, d.skill);
  fillSelect('form', TEXT_FORMS.filter(x => x.levels.includes(d.level) && x.ageBands.includes(d.age)), d.form);
}

function init() {
  $('scenario').value = 'letter-confusion';
  applyScenarioDefaults();
  refillCatalog();
  for (const id of ['scenario','age','level','skill','form','progress','goal','warmup','guided','reflection']) $(id).addEventListener('change', () => {
    if (id === 'scenario') applyScenarioDefaults();
    lastProposal = null; approved = false;
    $('proposal').textContent = 'تغير السياق؛ يلزم توليد مقترح جديد.'; $('preflight').textContent = 'لم يبدأ الفحص.';
    setStatus('proposalStatus', 'تغير السياق.'); showLocalGate();
  });
  $('apiKey').addEventListener('input', () => { keyRevision++; testedKeyRevision = null; $('generate').disabled = true; });
  $('probe').addEventListener('click', testConnection);
  $('generate').addEventListener('click', generateLiveProposal);
  $('clearKey').addEventListener('click', () => { $('apiKey').value = ''; keyRevision++; testedKeyRevision = null; $('generate').disabled = true; setStatus('providerStatus', 'تم مسح المفتاح من حقل الصفحة.'); });
  $('approve').addEventListener('click', async () => { if (lastProposal?.state !== 'awaiting_teacher_approval') return; approved = true; lastProposal.state = 'approved_for_teacher_preview'; lastProposal.approval = { required: true, decision: 'approve' }; $('approve').disabled = true; $('reject').disabled = true; $('proposal').textContent = JSON.stringify({ state: lastProposal.state, plan: lastProposal.parsed, approval: lastProposal.approval }, null, 2); setStatus('proposalStatus', 'اعتمد المعلم المقترح للمعاينة فقط؛ لم يتم نشره أو إرساله لطفل.', 'ok'); await logEvent({ event: 'teacher_approved_for_preview', at: new Date().toISOString(), synthetic: true, state: lastProposal.state, keyLogged: false, promptLogged: false }); });
  $('reject').addEventListener('click', async () => { if (lastProposal?.state !== 'awaiting_teacher_approval') return; lastProposal.state = 'rejected_by_teacher'; lastProposal.approval = { required: true, decision: 'reject' }; $('approve').disabled = true; $('reject').disabled = true; $('proposal').textContent = JSON.stringify({ state: lastProposal.state, plan: lastProposal.parsed, approval: lastProposal.approval }, null, 2); setStatus('proposalStatus', 'رفض المعلم المقترح. لم يتم نشره أو إرساله لطفل.'); await logEvent({ event: 'teacher_rejected', at: new Date().toISOString(), synthetic: true, state: lastProposal.state, keyLogged: false, promptLogged: false }); });
  $('download').addEventListener('click', () => { const blob = new Blob([JSON.stringify({ tool: 'YUSR 10.9 Provider Diagnostics', synthetic: true, events: log }, null, 2)], { type: 'application/json' }); const u = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = u; a.download = 'yusr-rc3223-provider-diagnostics.json'; a.click(); setTimeout(() => URL.revokeObjectURL(u), 1000); });
  window.addEventListener('beforeunload', () => { $('apiKey').value = ''; });
  showLocalGate();
}
init();

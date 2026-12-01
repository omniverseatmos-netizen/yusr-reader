import { createTeacherAgentController } from './teacher-agent-controller.mjs';
import { validateTeacherDraft } from './teacher-draft-validator.mjs';
import {
  AGE_BANDS,
  READING_LEVELS,
  SKILL_NEEDS,
  TEXT_FORMS,
  OBJECTIVES,
  EVIDENCE_SOURCES,
  getGuidedOptions,
  getObjectiveOptions,
  getCatalogItem,
  getEvidenceFor,
  textFormOptions,
} from './guided-teaching-library.mjs';

const controller = createTeacherAgentController();
const $ = (id) => document.getElementById(id);
const runButton = $('run');
const approveButton = $('approve');
const rejectButton = $('reject');
const resetButton = $('reset');
const reviseButton = $('revise');
const verifyButton = $('verify-audit');
const editorPanel = $('editor-panel');
const editEmpty = $('edit-empty');
const output = $('out');
const auditOutput = $('audit-out');
const status = $('status');
const auditStatus = $('audit-status');
const proposalSummary = $('proposal-summary');
const textFitReview = $('text-fit-review');
const textFitMessage = $('text-fit-message');
const confirmTextFit = $('confirm-text-fit');
let textFitConfirmationLogged = false;
let textFitConfirmationPending = false;
let contextResetPending = false;

const STAGE_FIELDS = [
  { selectId: 'edit-warmup-choice', textareaId: 'edit-warmup', stage: 'warmup' },
  { selectId: 'edit-guided-choice', textareaId: 'edit-guided', stage: 'guided-reading' },
  { selectId: 'edit-reflection-choice', textareaId: 'edit-reflection', stage: 'reflection' },
];

const messages = {
  awaiting_teacher_approval: 'المقترح اجتاز فحص البنية وPreflight، وينتظر قرار المعلم.',
  blocked_for_review: 'تم حجب المقترح عن الاعتماد. راجع سبب الفحص أو اختر صياغة أخرى ثم أعد الفحص.',
  blocked_invalid_response: 'لم يجتز المقترح فحص البنية أو اكتمال الهدف. راجع الملاحظات ثم أعد الفحص.',
  approved_for_teacher_preview: 'اعتمد المعلم المقترح للمعاينة فقط؛ لم يتم نشره أو إرساله لطفل.',
  rejected_by_teacher: 'رفض المعلم المقترح. تم تسجيل قرار الرفض في سجل الجلسة.',
  error: 'تعذر إكمال الاختبار. راجع رمز الحالة أدناه.',
  idle: 'لم يبدأ التشغيل.',
};

function appendOption(select, value, label) {
  const option = document.createElement('option');
  option.value = value;
  option.textContent = label;
  select.append(option);
}

function setSimpleOptions(selectId, items, selectedId) {
  const select = $(selectId);
  select.replaceChildren();
  for (const item of items) appendOption(select, item.id, item.label);
  if (items.some(item => item.id === selectedId)) select.value = selectedId;
  else if (items.length) select.value = items[0].id;
}

function populateLibrarySelect(selectId, items, selectedId, otherLabel) {
  const select = $(selectId);
  select.replaceChildren();
  // The teacher-authored option intentionally appears first in every choice list.
  appendOption(select, '__other', otherLabel);
  for (const item of items) appendOption(select, item.id, item.label);
  if (selectedId === '__other') select.value = '__other';
  else if (items.some(item => item.id === selectedId)) select.value = selectedId;
  else if (items.length) select.value = items[0].id;
  else select.value = '__other';
  return select.value;
}

function revealCustomField(selectId, textareaId) {
  const custom = $(selectId).value === '__other';
  $(textareaId).hidden = !custom;
  return custom;
}

function selectedContext() {
  return {
    age: $('age-band').value,
    level: $('reading-level').value,
    need: $('skill-need').value,
    textForm: $('text-form').value,
  };
}

function updateEvidence(container, items, emptyText) {
  container.replaceChildren();
  const heading = document.createElement('strong');
  heading.textContent = 'أساس الاختيار ونطاق الدليل';
  container.append(heading);
  const usefulItems = items.filter(Boolean);
  if (!usefulItems.length) {
    const p = document.createElement('p');
    p.textContent = emptyText;
    container.append(p);
    return;
  }
  const seen = new Set();
  for (const item of usefulItems) {
    const info = item.evidence;
    if (!info) continue;
    const p = document.createElement('p');
    const label = document.createElement('b');
    label.textContent = `${item.label}: `;
    p.append(label, document.createTextNode(`${info.strength}. ${info.scope}`));
    container.append(p);
    for (const source of getEvidenceFor(item)) {
      if (seen.has(source.id)) continue;
      seen.add(source.id);
      const line = document.createElement('p');
      line.className = 'subtle';
      const link = document.createElement('a');
      link.href = source.url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = `${source.title} (${source.year})`;
      line.append(document.createTextNode('مرجع: '), link, document.createTextNode(` — ${source.scope}`));
      container.append(line);
    }
  }
  const disclaimer = document.createElement('p');
  disclaimer.className = 'subtle';
  disclaimer.textContent = 'تصنيفات الدليل تخص المصادر ونطاقها الأصلي، ولا تعني اعتماد الإجراء نفسه على قارئ عربي بعينه أو إثبات فاعلية يُسر.';
  container.append(disclaimer);
}

function updateStageChoices({ preserve = true } = {}) {
  const { age, level, need, textForm } = selectedContext();
  const stageSelects = [
    ['edit-warmup-choice', 'warmup'],
    ['edit-guided-choice', 'guided-reading'],
    ['edit-reflection-choice', 'reflection'],
  ];
  for (const [selectId, stage] of stageSelects) {
    const previous = preserve ? $(selectId).value : '';
    const items = getGuidedOptions({ stage, need, level, age, textForm });
    const selected = populateLibrarySelect(selectId, items, previous, 'أخرى — اكتب تعليماتك');
    const field = STAGE_FIELDS.find(item => item.selectId === selectId);
    if (selected !== '__other') $(field.textareaId).value = getCatalogItem(selected)?.instruction ?? '';
    else if (!preserve || items.length === 0) $(field.textareaId).value = '';
    revealCustomField(selectId, field.textareaId);
  }
}

function updateLibrary({ preserve = true, preferredTextForm = null } = {}) {
  const { age, level, need } = selectedContext();
  const previousTextForm = preserve ? $('text-form').value : '';
  const forms = textFormOptions(level, age);
  const textSelect = $('text-form');
  textSelect.replaceChildren();
  appendOption(textSelect, '__other', 'أخرى — حدّد شكل المادة بنفسك');
  for (const item of forms) appendOption(textSelect, item.id, item.label);
  const requestedForm = preferredTextForm ?? previousTextForm;
  if (requestedForm === '__other') textSelect.value = '__other';
  else if (forms.some(item => item.id === requestedForm)) textSelect.value = requestedForm;
  else if (forms.length) textSelect.value = forms[0].id;
  else textSelect.value = '__other';

  const previousGoal = preserve ? $('goal-preset').value : '';
  const objectives = getObjectiveOptions({ need, level, age, textForm: textSelect.value });
  const selectedGoal = populateLibrarySelect('goal-preset', objectives, previousGoal, 'أخرى — اكتب هدفك');
  if (selectedGoal !== '__other') $('goal').value = getCatalogItem(selectedGoal)?.objective ?? '';
  revealCustomField('goal-preset', 'goal');

  updateStageChoices({ preserve });
  updateEvidence($('evidence-note'), [getCatalogItem($('goal-preset').value)], 'اختر هدفًا أو «أخرى» لعرض سبب الاقتراح والمصادر.');
}

function getGoalValue() {
  const id = $('goal-preset').value;
  const item = getCatalogItem(id);
  return id === '__other' || !item ? $('goal').value : item.objective;
}

function getStageValue(field) {
  const id = $(field.selectId).value;
  const item = getCatalogItem(id);
  if (id === '__other' || !item) return $(field.textareaId).value;
  if (field.stage === 'guided-reading') {
    const form = TEXT_FORMS.find(option => option.id === $('text-form').value);
    return form ? `${item.instruction} — شكل المادة: ${form.label}` : item.instruction;
  }
  return item.instruction;
}

function showCurrentEditorEvidence() {
  const items = [
    getCatalogItem($('edit-objective-choice').value),
    ...STAGE_FIELDS.map(field => getCatalogItem($(field.selectId).value)),
  ];
  updateEvidence($('editor-evidence'), items, 'اختر اقتراحًا من المكتبة أو استخدم صياغتك الخاصة.');
}

function matchObjective(value) {
  return OBJECTIVES.find(item => item.objective === value)?.id ?? '__other';
}

function updateObjectiveOriginNote() {
  const note = $('edit-objective-note');
  if (note) note.hidden = $('edit-objective-choice').value !== '__other';
}

function matchStage(stage, value) {
  const baseInstruction = value.split(' — شكل المادة: ')[0];
  return getGuidedOptions({ stage, ...selectedContext() })
    .find(item => item.instruction === baseInstruction)?.id ?? '__other';
}

function fillEditor(plan) {
  $('edit-objective').value = plan.objective ?? '';
  const currentObjectives = getObjectiveOptions({ ...selectedContext(), textForm: $('text-form').value });
  populateLibrarySelect('edit-objective-choice', currentObjectives, matchObjective(plan.objective ?? ''), 'أخرى — اكتب هدفك');
  revealCustomField('edit-objective-choice', 'edit-objective');
  updateObjectiveOriginNote();

  for (let i = 0; i < STAGE_FIELDS.length; i += 1) {
    const field = STAGE_FIELDS[i];
    const stage = plan.stages?.[i];
    $(field.textareaId).value = stage?.instruction ?? '';
    const items = getGuidedOptions({ stage: field.stage, ...selectedContext() });
    const selectedId = matchStage(field.stage, stage?.instruction ?? '');
    populateLibrarySelect(field.selectId, items, selectedId, 'أخرى — اكتب تعليماتك');
    revealCustomField(field.selectId, field.textareaId);
  }
  showCurrentEditorEvidence();
}

function collectEditedProposal(current) {
  const objectiveId = $('edit-objective-choice').value;
  const objectiveItem = getCatalogItem(objectiveId);
  const objective = objectiveId === '__other' || !objectiveItem
    ? $('edit-objective').value
    : objectiveItem.objective;
  return {
    schemaVersion: current.plan.schemaVersion,
    objective,
    stages: current.plan.stages.map((stage, index) => ({
      id: stage.id,
      minutes: stage.minutes,
      instruction: getStageValue(STAGE_FIELDS[index]),
    })),
    constraints: [...current.plan.constraints],
  };
}


function currentStageDrafts() {
  return STAGE_FIELDS.map(field => ({
    stage: field.stage,
    choiceId: $(field.selectId).value,
    customInstruction: $(field.textareaId).value,
  }));
}

function validateCurrentDraft() {
  return validateTeacherDraft({
    context: selectedContext(),
    objectiveChoiceId: $('goal-preset').value,
    objectiveText: getGoalValue(),
    stages: currentStageDrafts(),
  });
}

function validateEditedDraft() {
  return validateTeacherDraft({
    context: selectedContext(),
    objectiveChoiceId: $('edit-objective-choice').value,
    objectiveText: $('edit-objective').value,
    stages: currentStageDrafts(),
  });
}

function showDraftReadinessErrors(readiness) {
  const first = readiness.errors[0];
  status.textContent = first.message;
  const target = $(first.elementId);
  target?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
  target?.focus?.();
  output.textContent = JSON.stringify({ state: 'blocked_invalid_input', errors: readiness.errors.map(({ code, path }) => ({ code, path })) }, null, 2);
}

async function resetForContextChange() {
  if (contextResetPending) return;
  const current = controller.getCurrent();
  if (!current) return;
  contextResetPending = true;
  try {
    await controller.reset();
    await render({ state: 'idle' });
updateTextFitReview({ reset: true, hasPlan: false });
  } finally {
    contextResetPending = false;
  }
}

function isMultisyllabicReviewRequired() {
  return $('text-form').value === 'multisyllabic';
}

function longWordCountForDisplay() {
  return String($('text').value ?? '').trim().split(/\s+/u).filter(Boolean)
    .filter(word => word.replace(/[^\p{L}\p{M}]/gu, '').length >= 7).length;
}

function updateTextFitReview({ reset = false, hasPlan = Boolean(controller.getCurrent()?.plan) } = {}) {
  const required = isMultisyllabicReviewRequired();
  textFitReview.hidden = !required;
  confirmTextFit.disabled = !required || !hasPlan;
  if (reset) {
    confirmTextFit.checked = false;
    textFitConfirmationLogged = false;
    textFitConfirmationPending = false;
  }
  if (required) {
    const count = longWordCountForDisplay();
    textFitMessage.textContent = count === 0
      ? 'المؤشر الوصفي الحالي لم يرصد كلمة بطول 7 أحرف أو أكثر. هذا المؤشر لا يحلل المقاطع العربية ولا يثبت غيابها؛ راجع يدويًا وجود كلمات مناسبة للهدف قبل الاعتماد.'
      : `رصد المؤشر الوصفي ${count} كلمة بطول 7 أحرف أو أكثر، لكنه لا يحلل المقاطع العربية. راجع يدويًا أن الكلمات مناسبة للهدف قبل الاعتماد.`;
  }
  const current = controller.getCurrent();
  const awaiting = current?.state === 'awaiting_teacher_approval';
  approveButton.disabled = !awaiting || (required && !confirmTextFit.checked);
}

async function refreshAuditPanel() {
  const events = await controller.getAudit();
  auditOutput.textContent = events.length ? JSON.stringify(events, null, 2) : 'لا توجد قرارات مسجلة في هذه الجلسة.';
  const integrity = await controller.verifyAudit();
  auditStatus.textContent = integrity.valid
    ? `سلسلة السجل سليمة: ${integrity.checked} حدثًا، مع ${integrity.contentCommitments ?? 0} التزام HMAC للمحتوى — سجل مؤقت داخل هذه الجلسة فقط.`
    : `فشل التحقق من سلسلة السجل: ${integrity.error}`;
  verifyButton.disabled = events.length === 0;
}

async function render(result) {
  output.textContent = JSON.stringify(result, null, 2);
  const state = result?.state || 'idle';
  const issues = result?.responseValidation?.errors ?? [];
  const objectiveIssue = issues.find((item) => ['objective_too_vague', 'objective_outer_whitespace'].includes(item.code));
  const stageIssue = issues.find(item => item.code === 'invalid_stage_instruction');
  const stageIndex = Number(stageIssue?.path?.match(/stages\[(\d+)\]/u)?.[1]);
  const stageLabels = ['التمهيد', 'القراءة الموجهة', 'المراجعة'];
  status.textContent = objectiveIssue?.code === 'objective_too_vague'
    ? 'هدف الجلسة غير مكتمل: اكتب هدفًا من كلمتين على الأقل، مثل «دعم الطلاقة» أو «تمييز الحروف». '
    : objectiveIssue?.code === 'objective_outer_whitespace'
      ? 'احذف المسافات الزائدة من بداية الهدف ونهايته ثم أعد الفحص.'
      : stageIssue
        ? `تعليمات ${stageLabels[Number.isFinite(stageIndex) ? stageIndex : 0]} فارغة أو أطول من 180 حرفًا. اختر نشاطًا من المكتبة أو راجع خانة «أخرى».`
        : (messages[state] || 'حالة غير معروفة.');
  const awaiting = state === 'awaiting_teacher_approval';
  updateTextFitReview({ reset: true, hasPlan: Boolean(result?.plan) });
  approveButton.disabled = !awaiting || (isMultisyllabicReviewRequired() && !confirmTextFit.checked);
  rejectButton.disabled = !awaiting;
  resetButton.disabled = !controller.getCurrent();

  const hasPlan = Boolean(result?.plan);
  proposalSummary.hidden = !hasPlan;
  if (hasPlan) {
    $('summary-objective').textContent = result.plan.objective || '';
    $('summary-warmup').textContent = result.plan.stages?.[0]?.instruction || '';
    $('summary-guided').textContent = result.plan.stages?.[1]?.instruction || '';
    $('summary-reflection').textContent = result.plan.stages?.[2]?.instruction || '';
    $('summary-state').textContent = messages[state] || state;
  }
  const editable = Boolean(result?.plan) && ['awaiting_teacher_approval', 'blocked_for_review', 'blocked_invalid_response'].includes(state);
  editorPanel.hidden = !editable;
  editEmpty.hidden = editable;
  reviseButton.disabled = !editable;
  if (editable) fillEditor(result.plan);

  await refreshAuditPanel();
}

function setBusy(busy) {
  runButton.disabled = busy;
  const current = controller.getCurrent();
  const awaiting = current?.state === 'awaiting_teacher_approval';
  const editable = Boolean(current?.plan) && ['awaiting_teacher_approval', 'blocked_for_review', 'blocked_invalid_response'].includes(current?.state);
  approveButton.disabled = busy || !awaiting || (isMultisyllabicReviewRequired() && !confirmTextFit.checked);
  rejectButton.disabled = busy || !awaiting;
  reviseButton.disabled = busy || !editable;
  resetButton.disabled = busy || !current;
  verifyButton.disabled = busy;
}

for (const [id, items, defaultId] of [
  ['age-band', AGE_BANDS, '9-10'],
  ['reading-level', READING_LEVELS, 'developing'],
  ['skill-need', SKILL_NEEDS, 'fluency'],
]) setSimpleOptions(id, items, defaultId);

updateLibrary({ preserve: false, preferredTextForm: 'connected-short' });

async function handleContextChange(update) {
  await resetForContextChange();
  update();
  updateTextFitReview({ reset: true, hasPlan: false });
}
$('age-band').addEventListener('change', () => handleContextChange(() => updateLibrary({ preserve: false })));
$('reading-level').addEventListener('change', () => handleContextChange(() => updateLibrary({ preserve: false })));
$('skill-need').addEventListener('change', () => handleContextChange(() => updateLibrary({ preserve: false })));
$('goal-preset').addEventListener('change', () => handleContextChange(() => {
  const item = getCatalogItem($('goal-preset').value);
  if (item) $('goal').value = item.objective;
  revealCustomField('goal-preset', 'goal');
  updateEvidence($('evidence-note'), [item], 'اختر هدفًا أو «أخرى» لعرض سبب الاقتراح والمصادر.');
}));
$('text-form').addEventListener('change', () => handleContextChange(() => {
  const custom = $('text-form').value === '__other';
  $('text').placeholder = custom ? 'اكتب هنا نصًا اصطناعيًا مناسبًا لاختيار المعلم' : 'اكتب هنا نصًا اصطناعيًا قصيرًا فقط';
  updateLibrary({ preserve: false });
}));
$('goal').addEventListener('input', () => { if (controller.getCurrent()) void resetForContextChange(); });
$('text').addEventListener('input', () => {
  if (controller.getCurrent()) void resetForContextChange();
  updateTextFitReview({ reset: true });
});

$('avatar').addEventListener('change', async () => {
  await resetForContextChange();
  const defaults = {
    'low-confidence-reader': { age: '9-10', level: 'developing', need: 'fluency', textForm: 'connected-short' },
    'letter-confusion': { age: '9-10', level: 'beginning', need: 'letters', textForm: 'syllable-word' },
    'older-struggling-reader': { age: '11-13', level: 'connected', need: 'decoding', textForm: 'multisyllabic' },
  };
  const selected = defaults[$('avatar').value] ?? defaults['low-confidence-reader'];
  $('age-band').value = selected.age;
  $('reading-level').value = selected.level;
  $('skill-need').value = selected.need;
  updateLibrary({ preserve: false, preferredTextForm: selected.textForm });
  updateTextFitReview({ reset: true, hasPlan: false });
});

$('edit-objective-choice').addEventListener('change', () => {
  const item = getCatalogItem($('edit-objective-choice').value);
  if (item) $('edit-objective').value = item.objective;
  revealCustomField('edit-objective-choice', 'edit-objective');
  updateObjectiveOriginNote();
  showCurrentEditorEvidence();
});
for (const field of STAGE_FIELDS) {
  $(field.selectId).addEventListener('change', () => {
    const item = getCatalogItem($(field.selectId).value);
    if (item) $(field.textareaId).value = item.instruction;
    else if ($(field.selectId).value === '__other') $(field.textareaId).value = '';
    revealCustomField(field.selectId, field.textareaId);
    showCurrentEditorEvidence();
  });
}

runButton.addEventListener('click', async () => {
  const readiness = validateCurrentDraft();
  if (!readiness.ok) {
    showDraftReadinessErrors(readiness);
    return;
  }
  setBusy(true);
  try {
    const result = await controller.run({
      avatarId: $('avatar').value,
      goal: getGoalValue(),
      readingText: $('text').value,
      teacherContext: {
        ageBand: $('age-band').value,
        readingLevel: $('reading-level').value,
        skillNeed: $('skill-need').value,
      },
    });
    // Apply the teacher-selected library options to the actual proposal and re-run every gate.
    if (result?.plan && ['awaiting_teacher_approval', 'blocked_for_review', 'blocked_invalid_response'].includes(result.state)) {
      const plan = structuredClone(result.plan);
      plan.objective = getGoalValue();
      plan.stages = plan.stages.map((stage, index) => ({ ...stage, instruction: getStageValue(STAGE_FIELDS[index]) }));
      await render(await controller.configureFromLibrary(plan));
    } else {
      await render(result);
    }
  } catch (error) {
    await render({ state: 'error', error: String(error?.message || 'staging_error') });
  } finally {
    setBusy(false);
  }
});

reviseButton.addEventListener('click', async () => {
  const current = controller.getCurrent();
  if (!current?.plan) return;
  const readiness = validateEditedDraft();
  if (!readiness.ok) {
    showDraftReadinessErrors(readiness);
    return;
  }
  setBusy(true);
  try { await render(await controller.revise(collectEditedProposal(current))); }
  catch (error) { await render({ state: 'error', error: String(error?.message || 'revision_error') }); }
  finally { setBusy(false); }
});

approveButton.addEventListener('click', async () => {
  setBusy(true);
  try { await render(await controller.decide('approve')); }
  catch (error) { await render({ state: 'error', error: String(error?.message || 'approval_error') }); }
  finally { setBusy(false); }
});

rejectButton.addEventListener('click', async () => {
  setBusy(true);
  try { await render(await controller.decide('reject')); }
  catch (error) { await render({ state: 'error', error: String(error?.message || 'rejection_error') }); }
  finally { setBusy(false); }
});

resetButton.addEventListener('click', async () => {
  setBusy(true);
  try {
    await controller.reset();
    await render({ state: 'idle' });
  } finally { setBusy(false); }
});

verifyButton.addEventListener('click', async () => {
  const integrity = await controller.verifyAudit();
  auditStatus.textContent = integrity.valid
    ? `نجح التحقق: ${integrity.checked} حدثًا، وسلسلة SHA-256 متصلة، و${integrity.contentCommitments ?? 0} التزام HMAC للمحتوى.`
    : `فشل التحقق: ${integrity.error}`;
});

confirmTextFit.addEventListener('change', async () => {
  const current = controller.getCurrent();
  const awaiting = current?.state === 'awaiting_teacher_approval';
  if (!confirmTextFit.checked || !awaiting || !isMultisyllabicReviewRequired()) {
    approveButton.disabled = true;
    return;
  }
  if (textFitConfirmationPending) {
    approveButton.disabled = true;
    return;
  }
  try {
    if (!textFitConfirmationLogged) {
      textFitConfirmationPending = true;
      await controller.confirmTextSuitability();
      textFitConfirmationLogged = true;
      await refreshAuditPanel();
    }
    approveButton.disabled = !confirmTextFit.checked || controller.getCurrent()?.state !== 'awaiting_teacher_approval';
  } catch (error) {
    confirmTextFit.checked = false;
    approveButton.disabled = true;
    status.textContent = 'تعذر تسجيل تأكيد مراجعة ملاءمة النص. أعد المحاولة قبل الاعتماد.';
    output.textContent = JSON.stringify({ state: 'text_suitability_confirmation_error', code: String(error?.message || 'confirmation_error') }, null, 2);
  } finally {
    textFitConfirmationPending = false;
  }
});

await render({ state: 'idle' });

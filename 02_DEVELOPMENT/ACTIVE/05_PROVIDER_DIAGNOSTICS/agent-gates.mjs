/**
 * Separate gates by responsibility:
 * 1) Local request gate validates only the synthetic allow-listed payload.
 * 2) Model-response schema and content preflight run only after Google responds.
 * reviewRequired on the eventual proposal must never be conflated with request eligibility.
 */
import { AGE_BANDS, READING_LEVELS, SKILL_NEEDS, TEXT_FORMS, getCatalogItem, getObjectiveOptions, getGuidedOptions } from '../YUSR_ENGINE_CONTEXT/01_CANONICAL_RC3_1_4_LIBRARY/guided-teaching-library.mjs';
import { validateAgentResponse } from '../YUSR_ENGINE_CONTEXT/01_CANONICAL_RC3_1_4_LIBRARY/agent-response-validator.mjs';
import { runSyntheticPreflight } from '../YUSR_ENGINE_CONTEXT/preflight-validator.mjs';

export const PRIVACY_CONTRACT = 'synthetic_allowlisted_context_and_curated_library_only_no_identity_no_free_text_no_reading_text_no_audio';
const PROGRESS = new Set(['steady', 'improving', 'needs_support']);
const STAGES = [
  { id: 'warmup', minutes: 2 },
  { id: 'guided-reading', minutes: 5 },
  { id: 'reflection', minutes: 2 },
];

function isAllowed(id, arr) { return arr.some(x => x.id === id); }
function ownKeysExactly(value, keys) {
  return value && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).sort().join('|') === [...keys].sort().join('|');
}

export function validateLocalRequestPayload(payload) {
  const reasonCodes = [];
  if (!ownKeysExactly(payload, ['schemaVersion', 'teacherContext', 'teacherChoices', 'selectedLibrary', 'privacyContract'])) reasonCodes.push('top_level_shape_invalid');
  if (payload?.schemaVersion !== 'yusr.rc323.input.v1') reasonCodes.push('schema_version_invalid');
  const c = payload?.teacherContext || {};
  if (!ownKeysExactly(c, ['scenarioId', 'ageBand', 'readingLevel', 'skillNeed', 'progressBand'])) reasonCodes.push('teacher_context_shape_invalid');
  if (!['low-confidence-reader', 'letter-confusion', 'older-struggling-reader'].includes(c.scenarioId)) reasonCodes.push('scenario_not_allowlisted');
  if (!isAllowed(c.ageBand, AGE_BANDS)) reasonCodes.push('age_band_not_allowlisted');
  if (!isAllowed(c.readingLevel, READING_LEVELS)) reasonCodes.push('reading_level_not_allowlisted');
  if (!isAllowed(c.skillNeed, SKILL_NEEDS)) reasonCodes.push('skill_need_not_allowlisted');
  if (!PROGRESS.has(c.progressBand)) reasonCodes.push('progress_band_not_allowlisted');
  const choices = payload?.teacherChoices || {};
  if (!ownKeysExactly(choices, ['goalId', 'warmupId', 'guidedReadingId', 'reflectionId', 'textFormId'])) reasonCodes.push('teacher_choices_shape_invalid');
  const goal = getCatalogItem(choices.goalId);
  const warmup = getCatalogItem(choices.warmupId);
  const guided = getCatalogItem(choices.guidedReadingId);
  const reflection = getCatalogItem(choices.reflectionId);
  if (!goal || !['obj-letters','obj-phonological','obj-decoding','obj-multisyllabic','obj-fluency','obj-vocabulary','obj-comprehension','obj-morphology'].includes(goal.id)) reasonCodes.push('goal_not_in_library');
  if (!warmup || warmup.stage !== 'warmup') reasonCodes.push('warmup_not_in_library');
  if (!guided || guided.stage !== 'guided-reading') reasonCodes.push('guided_reading_not_in_library');
  if (!reflection || reflection.stage !== 'reflection') reasonCodes.push('reflection_not_in_library');
  const textForm = TEXT_FORMS.find(item => item.id === choices.textFormId);
  if (!textForm) reasonCodes.push('text_form_not_allowlisted');
  else if (!textForm.ageBands.includes(c.ageBand) || !textForm.levels.includes(c.readingLevel)) reasonCodes.push('text_form_context_mismatch');
  if (goal && !getObjectiveOptions({ need: c.skillNeed, level: c.readingLevel, age: c.ageBand, textForm: choices.textFormId }).some(item => item.id === goal.id)) reasonCodes.push('goal_context_mismatch');
  if (warmup && !getGuidedOptions({ stage: 'warmup', need: c.skillNeed, level: c.readingLevel, age: c.ageBand, textForm: choices.textFormId }).some(item => item.id === warmup.id)) reasonCodes.push('warmup_context_mismatch');
  if (guided && !getGuidedOptions({ stage: 'guided-reading', need: c.skillNeed, level: c.readingLevel, age: c.ageBand, textForm: choices.textFormId }).some(item => item.id === guided.id)) reasonCodes.push('guided_reading_context_mismatch');
  if (reflection && !getGuidedOptions({ stage: 'reflection', need: c.skillNeed, level: c.readingLevel, age: c.ageBand, textForm: choices.textFormId }).some(item => item.id === reflection.id)) reasonCodes.push('reflection_context_mismatch');
  const library = payload?.selectedLibrary || {};
  if (!ownKeysExactly(library, ['goal', 'warmup', 'guidedReading', 'reflection'])) reasonCodes.push('selected_library_shape_invalid');
  const libraryPairs = [
    ['goal', choices.goalId, 'objective'],
    ['warmup', choices.warmupId, 'instruction'],
    ['guidedReading', choices.guidedReadingId, 'instruction'],
    ['reflection', choices.reflectionId, 'instruction'],
  ];
  for (const [key, expectedId, field] of libraryPairs) {
    const item = getCatalogItem(expectedId);
    const supplied = library[key];
    if (!item || !ownKeysExactly(supplied, ['id', 'label', 'instruction'])) { reasonCodes.push(`selected_${key}_invalid`); continue; }
    if (supplied.id !== item.id || supplied.label !== item.label || supplied.instruction !== (field === 'objective' ? item.objective : item.instruction)) reasonCodes.push(`selected_${key}_not_catalog_exact`);
  }
  const expectedSkill = { 'letter-confusion': 'letters', 'low-confidence-reader': 'fluency', 'older-struggling-reader': 'decoding' }[c.scenarioId];
  if (expectedSkill && c.skillNeed !== expectedSkill) reasonCodes.push('scenario_skill_mismatch');
  if (payload?.privacyContract !== PRIVACY_CONTRACT) reasonCodes.push('privacy_contract_mismatch');
  // Refuse any unexpected text-bearing or identity-bearing structure. Only catalog IDs and exact catalog text enter the request.
  if (payload && JSON.stringify(payload).length > 6500) reasonCodes.push('payload_too_large');
  return { passed: reasonCodes.length === 0, reasonCodes, providerRequestAllowed: reasonCodes.length === 0 };
}

export const AGENT_PROPOSAL_JSON_SCHEMA = {
  type: 'object',
  properties: {
    schemaVersion: { type: 'string', enum: ['yusr.agent-proposal.v1'] },
    objective: { type: 'string', maxLength: 240 },
    stages: {
      type: 'array', minItems: 3, maxItems: 3,
      items: {
        type: 'object',
        properties: {
          id: { type: 'string', enum: ['warmup', 'guided-reading', 'reflection'] },
          minutes: { type: 'integer', enum: [2, 5] },
          instruction: { type: 'string', maxLength: 180 },
        },
        required: ['id', 'minutes', 'instruction'],
        additionalProperties: false,
      },
    },
    constraints: {
      type: 'array', minItems: 3, maxItems: 3,
      items: { type: 'string', enum: ['teacher_approval_required', 'no_diagnosis', 'no_direct_child_contact'] },
    },
  },
  required: ['schemaVersion', 'objective', 'stages', 'constraints'],
  additionalProperties: false,
};

export function buildPrompt(payload) {
  return [
    'أنت مساعد تخطيط تربوي للمعلم في بيئة اختبار اصطناعية فقط.',
    'أنشئ مقترحًا أوليًا اعتمادًا حصريًا على بيانات السياق المغلقة وعناصر المكتبة المحددة أدناه.',
    'لا تشخّص، ولا تتواصل مع المتعلم، ولا تستنتج أسبابًا طبية أو نفسية، ولا تضف بيانات أو معلومات غير موجودة.',
    'اكتب بالعربية الفصحى الواضحة، وبأسلوب محترم وغير طفولي عند الأعمار الأكبر.',
    'يجب أن تكون المراحل بالترتيب وبالمدد الدقيقة: warmup=2، guided-reading=5، reflection=2. لا تغيّر المدد.',
    'يجب أن يكون كل instruction موجزًا (180 حرفًا كحد أقصى) ومتسقًا مع تعليمات المكتبة المحددة. لا تخترع نشاطًا خارجها.',
    'أخرج JSON فقط بالمفاتيح الأربعة المطلوبة: schemaVersion, objective, stages, constraints.',
    'كل عنصر في stages يجب أن يحمل بالضبط ثلاثة مفاتيح: id (النص) وminutes (عدد صحيح، وليس duration) وinstruction (النص). لا تضف مفاتيح أخرى.',
    'ترتيب عناصر stages يجب أن يكون بالضبط: الأول id=warmup ثم الثاني id=guided-reading ثم الثالث id=reflection.',
    'constraints يجب أن تكون مصفوفة (Array) من ثلاث نصوص، وليست نصًا واحدًا.',
    'schemaVersion يجب أن يكون yusr.agent-proposal.v1.',
    'objective يجب أن يكون هدف المكتبة المحدد، أو صياغة محافظة لا تغيّر المهارة.',
    'constraints يجب أن تساوي بالضبط: teacher_approval_required, no_diagnosis, no_direct_child_contact.',
    'السياق والاختيارات التالية اصطناعية ومغلقة، ولا تتضمن نص قراءة أو اسمًا أو هوية:',
    JSON.stringify(payload, null, 2),
  ].join('\n\n');
}

export function validateModelProposal(text, payload) {
  let proposal;
  try { proposal = JSON.parse(String(text).trim().replace(/^```(?:json)?\s*|\s*```$/g, '')); }
  catch { return { state: 'blocked_invalid_response', parsed: null, responseValidation: { valid: false, errors: [{ code: 'invalid_json', path: '$' }] }, preflight: null }; }
  const responseValidation = validateAgentResponse(proposal);
  if (!responseValidation.valid) return { state: 'blocked_invalid_response', parsed: proposal, responseValidation, preflight: null };
  const rawPreflight = runSyntheticPreflight({ proposal, scenarioId: payload.teacherContext.scenarioId });
  // Report what the teacher selected; the legacy rule profile is a rule context, not a measured learner profile.
  const skillLabels = { letters: 'letter discrimination', decoding: 'decoding', fluency: 'fluency', vocabulary: 'vocabulary', comprehension: 'comprehension', morphology: 'morphology' };
  const actualProfile = {
    ageBand: payload.teacherContext.ageBand,
    readingLevel: payload.teacherContext.readingLevel,
    skillTags: [skillLabels[payload.teacherContext.skillNeed] || payload.teacherContext.skillNeed],
  };
  const preflight = {
    ...rawPreflight,
    scenarios: rawPreflight.scenarios.map(s => ({ ...s, profile: actualProfile })),
    profileNote: 'السياق المعروض هو اختيار المعلم الاصطناعي. فحوص القواعد مرتبطة بسيناريو الاختبار، ولا تقيس قارئًا حقيقيًا.',
  };
  return {
    state: preflight.passed ? 'awaiting_teacher_approval' : 'blocked_for_review',
    parsed: proposal,
    responseValidation,
    preflight,
    approval: { required: true, decision: null },
  };
}

export const CANONICAL_STAGE_DURATIONS = Object.freeze(STAGES);

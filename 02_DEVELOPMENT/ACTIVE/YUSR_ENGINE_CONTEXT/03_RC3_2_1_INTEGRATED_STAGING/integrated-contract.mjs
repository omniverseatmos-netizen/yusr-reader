import {
  AGE_BANDS, READING_LEVELS, SKILL_NEEDS, getObjectiveOptions, getGuidedOptions,
} from '../01_CANONICAL_RC3_1_4_LIBRARY/guided-teaching-library.mjs';
import {
  SYNTHETIC_SCENARIOS, PROGRESS_BANDS, LIVE_STAGE_SPECS,
  getCompatibleSkills, getCompatibleTextForms, getCompatibleGoals, getAllowedStageOptions,
} from './integrated-catalog-adapter.mjs';

const own = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
const exactKeys = (obj, keys) => obj && typeof obj === 'object' && !Array.isArray(obj)
  && Object.keys(obj).length === keys.length && keys.every(key => own(obj, key));
const isId = (list, id) => list.some(item => item.id === id);
const noIdentifierPatterns = value => !/(?:@|https?:\/\/|\b(?:010|011|012|015)\d{8}\b|\b\d{14}\b)/i.test(value);

export const RC321_SCHEMA_VERSION = 'yusr.rc321.input.v1';
export const RC321_PLAN_SCHEMA_VERSION = 'yusr.rc321.plan.v1';
export const RATIONALE_CODES = Object.freeze([
  'skill_alignment', 'level_scaffold', 'text_form_alignment', 'teacher_goal_preserved', 'progress_context_respected',
]);
export const REVIEW_FLAG_CODES = Object.freeze([
  'confirm_text_suitability', 'check_letter_name_vs_sound', 'context_may_be_insufficient',
]);
export const RATIONALE_LABELS = Object.freeze({
  skill_alignment: 'الأنشطة متصلة بالمهارة التي اختارها المعلم.',
  level_scaffold: 'الاختيارات تراعي مستوى القراءة الذي حدده المعلم.',
  text_form_alignment: 'الأنشطة متوافقة مع شكل مادة القراءة المختار.',
  teacher_goal_preserved: 'تم الحفاظ على هدف المعلم كما اختاره.',
  progress_context_respected: 'استُخدم وصف التقدم بوصفه ملاحظة من المعلم، لا استنتاجًا آليًا.',
});
export const REVIEW_FLAG_LABELS = Object.freeze({
  confirm_text_suitability: 'يجب على المعلم مراجعة ملاءمة مادة القراءة الفعلية قبل الاستخدام.',
  check_letter_name_vs_sound: 'تحقق من التفريق بين اسم الحرف وصوته أو مقطعه المشكول.',
  context_may_be_insufficient: 'قد لا تكفي الاختيارات وحدها؛ يلزم تقدير المعلم قبل الاستخدام.',
});
export const FIXED_STAGES = LIVE_STAGE_SPECS;
export const FIXED_DURATION_MINUTES = FIXED_STAGES.reduce((sum, stage) => sum + stage.minutes, 0);

export function validateSelection(selection) {
  const errors = [];
  const keys = ['scenarioId', 'ageBand', 'readingLevel', 'skillNeed', 'progressBand', 'textFormId', 'goalId'];
  if (!exactKeys(selection, keys)) return { ok: false, errors: ['selection_shape_or_extra_field'] };
  if (!isId(SYNTHETIC_SCENARIOS, selection.scenarioId)) errors.push('scenario_not_allowlisted');
  if (!isId(AGE_BANDS, selection.ageBand)) errors.push('age_band_not_allowlisted');
  if (!isId(READING_LEVELS, selection.readingLevel)) errors.push('reading_level_not_allowlisted');
  if (!isId(SKILL_NEEDS, selection.skillNeed)) errors.push('skill_not_allowlisted');
  if (!isId(PROGRESS_BANDS, selection.progressBand)) errors.push('progress_band_not_allowlisted');
  if (!getCompatibleSkills({ level: selection.readingLevel, age: selection.ageBand }).some(x => x.id === selection.skillNeed)) errors.push('skill_not_compatible_with_age_and_level');
  if (!getCompatibleTextForms({ need: selection.skillNeed, level: selection.readingLevel, age: selection.ageBand }).some(x => x.id === selection.textFormId)) errors.push('text_form_not_compatible_with_complete_stage_path');
  if (!getCompatibleGoals({ need: selection.skillNeed, level: selection.readingLevel, age: selection.ageBand, textForm: selection.textFormId }).some(x => x.id === selection.goalId)) errors.push('goal_not_allowlisted_for_context');
  if (!errors.length && ![...SYNTHETIC_SCENARIOS].some(s => s.id === selection.scenarioId)) errors.push('synthetic_scenario_invalid');
  return { ok: errors.length === 0, errors };
}

function summarise(items, field) {
  return items.map(item => ({ id: item.id, label: item.label, instruction: field === 'goal' ? item.objective : item.instruction }));
}

export function buildLocalPayload(selection) {
  const check = validateSelection(selection);
  if (!check.ok) throw new Error('local_preproxy_blocked:' + check.errors.join(','));
  const goals = getCompatibleGoals({ need: selection.skillNeed, level: selection.readingLevel, age: selection.ageBand, textForm: selection.textFormId });
  const stages = getAllowedStageOptions({ need: selection.skillNeed, level: selection.readingLevel, age: selection.ageBand, textForm: selection.textFormId });
  const payload = {
    schemaVersion: RC321_SCHEMA_VERSION,
    teacherContext: {
      scenarioId: selection.scenarioId,
      ageBand: selection.ageBand,
      readingLevel: selection.readingLevel,
      skillNeed: selection.skillNeed,
      progressBand: selection.progressBand,
    },
    teacherChoices: { goalId: selection.goalId, textFormId: selection.textFormId },
    allowedOptions: {
      goals: summarise(goals, 'goal'),
      warmup: summarise(stages.warmup, 'stage'),
      guidedReading: summarise(stages.guided, 'stage'),
      reflection: summarise(stages.reflection, 'stage'),
    },
    privacyContract: 'synthetic_allowlisted_context_and_curated_library_only_no_identity_no_free_text_no_reading_text_no_audio',
  };
  const validation = validateLocalPayload(payload);
  if (!validation.ok) throw new Error('local_preproxy_payload_invalid:' + validation.errors.join(','));
  return payload;
}

export function validateLocalPayload(payload) {
  const errors = [];
  const topKeys = ['schemaVersion', 'teacherContext', 'teacherChoices', 'allowedOptions', 'privacyContract'];
  if (!exactKeys(payload, topKeys)) return { ok: false, errors: ['payload_shape_or_extra_top_level_field'] };
  if (payload.schemaVersion !== RC321_SCHEMA_VERSION) errors.push('wrong_payload_schema_version');
  if (!exactKeys(payload.teacherContext, ['scenarioId', 'ageBand', 'readingLevel', 'skillNeed', 'progressBand'])) errors.push('teacher_context_shape');
  if (!exactKeys(payload.teacherChoices, ['goalId', 'textFormId'])) errors.push('teacher_choices_shape');
  if (!exactKeys(payload.allowedOptions, ['goals', 'warmup', 'guidedReading', 'reflection'])) errors.push('allowed_options_shape');
  if (payload.privacyContract !== 'synthetic_allowlisted_context_and_curated_library_only_no_identity_no_free_text_no_reading_text_no_audio') errors.push('privacy_contract_mismatch');
  const selection = payload.teacherContext && payload.teacherChoices ? {
    scenarioId: payload.teacherContext.scenarioId,
    ageBand: payload.teacherContext.ageBand,
    readingLevel: payload.teacherContext.readingLevel,
    skillNeed: payload.teacherContext.skillNeed,
    progressBand: payload.teacherContext.progressBand,
    textFormId: payload.teacherChoices.textFormId,
    goalId: payload.teacherChoices.goalId,
  } : null;
  const selectionCheck = validateSelection(selection);
  errors.push(...selectionCheck.errors);
  if (selectionCheck.ok) {
    const expected = buildLocalPayloadUnchecked(selection);
    if (JSON.stringify(payload.allowedOptions) !== JSON.stringify(expected.allowedOptions)) errors.push('curated_options_do_not_match_canonical_catalog');
  }
  let serialized = '';
  try { serialized = JSON.stringify(payload); } catch { errors.push('payload_not_serializable'); }
  if (serialized && !noIdentifierPatterns(serialized)) errors.push('identifier_pattern_in_payload');
  // Freeform fields are blocked structurally: all outgoing values must match the locally built catalogue object.
  return { ok: errors.length === 0, errors };
}

function buildLocalPayloadUnchecked(selection) {
  const goals = getCompatibleGoals({ need: selection.skillNeed, level: selection.readingLevel, age: selection.ageBand, textForm: selection.textFormId });
  const stages = getAllowedStageOptions({ need: selection.skillNeed, level: selection.readingLevel, age: selection.ageBand, textForm: selection.textFormId });
  return { allowedOptions: {
    goals: summarise(goals, 'goal'),
    warmup: summarise(stages.warmup, 'stage'),
    guidedReading: summarise(stages.guided, 'stage'),
    reflection: summarise(stages.reflection, 'stage'),
  } };
}

export function buildResponseSchema(payload) {
  const preflight = validateLocalPayload(payload);
  if (!preflight.ok) throw new Error('payload_preflight_failed');
  const values = items => ({ type: 'string', enum: items.map(item => item.id) });
  const properties = {
    schemaVersion: { type: 'string', enum: [RC321_PLAN_SCHEMA_VERSION] },
    status: { type: 'string', enum: ['ready_for_teacher_review', 'needs_teacher_attention'] },
    goalId: { type: 'string', enum: [payload.teacherChoices.goalId] },
    warmupOptionId: values(payload.allowedOptions.warmup),
    guidedOptionId: values(payload.allowedOptions.guidedReading),
    reflectionOptionId: values(payload.allowedOptions.reflection),
    rationaleCodes: { type: 'array', items: { type: 'string', enum: [...RATIONALE_CODES] } },
    reviewFlagCodes: { type: 'array', items: { type: 'string', enum: [...REVIEW_FLAG_CODES] } },
  };
  return { type: 'object', properties, required: Object.keys(properties), additionalProperties: false };
}

export function validateModelPlan(plan, payload) {
  const errors = [];
  const keys = ['schemaVersion', 'status', 'goalId', 'warmupOptionId', 'guidedOptionId', 'reflectionOptionId', 'rationaleCodes', 'reviewFlagCodes'];
  if (!exactKeys(plan, keys)) return { ok: false, errors: ['model_response_shape_or_extra_field'] };
  if (plan.schemaVersion !== RC321_PLAN_SCHEMA_VERSION) errors.push('wrong_plan_schema_version');
  if (!['ready_for_teacher_review', 'needs_teacher_attention'].includes(plan.status)) errors.push('invalid_plan_status');
  if (plan.goalId !== payload?.teacherChoices?.goalId) errors.push('model_changed_teacher_goal');
  const c = payload.teacherContext || {};
  const form = payload.teacherChoices?.textFormId;
  const resolve = (stage, id) => getGuidedOptions({ stage, need: c.skillNeed, level: c.readingLevel, age: c.ageBand, textForm: form }).find(x => x.id === id) || null;
  if (!resolve('warmup', plan.warmupOptionId)) errors.push('warmup_option_not_allowed');
  if (!resolve('guided-reading', plan.guidedOptionId)) errors.push('guided_option_not_allowed');
  if (!resolve('reflection', plan.reflectionOptionId)) errors.push('reflection_option_not_allowed');
  const goal = getObjectiveOptions({ need: c.skillNeed, level: c.readingLevel, age: c.ageBand, textForm: form }).find(x => x.id === plan.goalId);
  if (!goal) errors.push('goal_no_longer_compatible');
  const validateCodeList = (value, allowed, min, max, label) => {
    if (!Array.isArray(value) || value.length < min || value.length > max || value.some(x => !allowed.includes(x)) || new Set(value).size !== value.length) errors.push(`invalid_${label}`);
  };
  validateCodeList(plan.rationaleCodes, RATIONALE_CODES, 1, 5, 'rationale_codes');
  validateCodeList(plan.reviewFlagCodes, REVIEW_FLAG_CODES, 0, 3, 'review_flags');
  if (plan.status === 'needs_teacher_attention' && (!Array.isArray(plan.reviewFlagCodes) || plan.reviewFlagCodes.length === 0)) errors.push('attention_without_review_flag');
  if (plan.status === 'ready_for_teacher_review' && Array.isArray(plan.reviewFlagCodes) && plan.reviewFlagCodes.length > 0) errors.push('ready_status_conflicts_with_review_flags');
  const input = validateLocalPayload(payload);
  if (!input.ok) errors.push('local_preproxy_revalidation_failed');
  return { ok: errors.length === 0, errors };
}

export function buildDisplayPlan(plan, payload) {
  const ctx = payload.teacherContext;
  const form = payload.teacherChoices.textFormId;
  const goal = getObjectiveOptions({ need: ctx.skillNeed, level: ctx.readingLevel, age: ctx.ageBand, textForm: form }).find(x => x.id === plan.goalId);
  const stages = [
    ['warmup', 'warmup', plan.warmupOptionId],
    ['guided', 'guided-reading', plan.guidedOptionId],
    ['reflection', 'reflection', plan.reflectionOptionId],
  ].map(([id, stage, optionId]) => ({ ...LIVE_STAGE_SPECS.find(x => x.id === id), option: getGuidedOptions({ stage, need: ctx.skillNeed, level: ctx.readingLevel, age: ctx.ageBand, textForm: form }).find(x => x.id === optionId) }));
  return { status: plan.status, goal, durationMinutes: FIXED_DURATION_MINUTES, stages, rationaleCodes: plan.rationaleCodes, reviewFlagCodes: plan.reviewFlagCodes };
}

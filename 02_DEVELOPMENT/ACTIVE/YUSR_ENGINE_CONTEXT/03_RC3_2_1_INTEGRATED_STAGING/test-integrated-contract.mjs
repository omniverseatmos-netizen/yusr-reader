import assert from 'node:assert/strict';
import {
  AGE_BANDS, READING_LEVELS, SKILL_NEEDS, getGuidedOptions,
} from '../01_CANONICAL_RC3_1_4_LIBRARY/guided-teaching-library.mjs';
import {
  SYNTHETIC_SCENARIOS, PROGRESS_BANDS, LIVE_STAGE_SPECS, getCompatibleSkills,
  getCompatibleTextForms, getCompatibleGoals, getAllowedStageOptions, listAllowedCombinations,
} from './integrated-catalog-adapter.mjs';
import {
  buildLocalPayload, validateLocalPayload, buildResponseSchema, validateModelPlan, buildDisplayPlan,
  FIXED_DURATION_MINUTES,
} from './integrated-contract.mjs';

let checks = 0;
function test(name, fn) { fn(); checks += 1; console.log('PASS', name); }

const scenarios = {
  S1: { scenarioId: 'S1', ageBand: '9-10', readingLevel: 'emergent', skillNeed: 'letters', progressBand: 'stable', textFormId: 'letter', goalId: 'obj-letters' },
  S2: { scenarioId: 'S2', ageBand: '9-10', readingLevel: 'developing', skillNeed: 'fluency', progressBand: 'emerging', textFormId: 'connected-short', goalId: 'obj-fluency' },
  S3: { scenarioId: 'S3', ageBand: '11-13', readingLevel: 'connected', skillNeed: 'decoding', progressBand: 'improving', textFormId: 'multisyllabic', goalId: 'obj-multisyllabic' },
};

for (const [id, selection] of Object.entries(scenarios)) {
  test(`${id} synthetic scenario is valid against the complete RC3.1.4 library`, () => {
    const payload = buildLocalPayload(selection);
    assert.equal(validateLocalPayload(payload).ok, true);
    for (const stage of ['warmup', 'guidedReading', 'reflection']) assert.ok(payload.allowedOptions[stage].length > 0);
  });
}

test('complete canonical library is available (6 needs, 5 levels, 4 age bands)', () => {
  assert.equal(SKILL_NEEDS.length, 6);
  assert.equal(READING_LEVELS.length, 5);
  assert.equal(AGE_BANDS.length, 4);
  assert.ok(SYNTHETIC_SCENARIOS.length >= 3);
});

test('all offered combinations have at least one goal and one option per stage', () => {
  const combos = listAllowedCombinations();
  assert.equal(combos.length, 112, `catalog compatibility count changed; review and update deliberately (got ${combos.length})`);
  for (const row of combos) {
    assert.ok(row.goalCount > 0);
    assert.ok(row.warmupCount > 0 && row.guidedCount > 0 && row.reflectionCount > 0);
  }
});

test('the 10-minute schedule is fixed locally, not part of model output', () => {
  assert.equal(FIXED_DURATION_MINUTES, 10);
  assert.deepEqual(LIVE_STAGE_SPECS.map(x => x.minutes), [2, 5, 3]);
});

test('extra field / free-text injection is blocked before network', () => {
  const payload = buildLocalPayload(scenarios.S1);
  const injected = { ...payload, studentName: 'synthetic-only' };
  assert.equal(validateLocalPayload(injected).ok, false);
});

test('model schema restricts each stage to canonical allowed IDs', () => {
  const payload = buildLocalPayload(scenarios.S2);
  const schema = buildResponseSchema(payload);
  assert.deepEqual(schema.properties.warmupOptionId.enum, payload.allowedOptions.warmup.map(x => x.id));
  assert.deepEqual(schema.properties.guidedOptionId.enum, payload.allowedOptions.guidedReading.map(x => x.id));
  assert.deepEqual(schema.properties.reflectionOptionId.enum, payload.allowedOptions.reflection.map(x => x.id));
  assert.equal(schema.additionalProperties, false);
});

test('valid model selection resolves only to canonical local Arabic text', () => {
  const payload = buildLocalPayload(scenarios.S3);
  const options = payload.allowedOptions;
  const plan = {
    schemaVersion: 'yusr.rc321.plan.v1', status: 'ready_for_teacher_review', goalId: payload.teacherChoices.goalId,
    warmupOptionId: options.warmup[0].id, guidedOptionId: options.guidedReading[0].id,
    reflectionOptionId: options.reflection[0].id,
    rationaleCodes: ['skill_alignment', 'level_scaffold', 'text_form_alignment', 'teacher_goal_preserved'],
    reviewFlagCodes: [],
  };
  const result = validateModelPlan(plan, payload);
  assert.equal(result.ok, true, JSON.stringify(result.errors));
  const display = buildDisplayPlan(plan, payload);
  assert.equal(display.durationMinutes, 10);
  assert.equal(display.stages[0].option.instruction.includes('<'), false);
  assert.equal(display.stages.length, 3);
});

test('model cannot invent a stage ID or change the teacher goal', () => {
  const payload = buildLocalPayload(scenarios.S1);
  const plan = {
    schemaVersion: 'yusr.rc321.plan.v1', status: 'ready_for_teacher_review', goalId: 'obj-phonological',
    warmupOptionId: 'made-up-option', guidedOptionId: payload.allowedOptions.guidedReading[0].id,
    reflectionOptionId: payload.allowedOptions.reflection[0].id,
    rationaleCodes: ['skill_alignment'], reviewFlagCodes: [],
  };
  assert.equal(validateModelPlan(plan, payload).ok, false);
});

test('attention status requires a review flag', () => {
  const payload = buildLocalPayload(scenarios.S2);
  const plan = {
    schemaVersion: 'yusr.rc321.plan.v1', status: 'needs_teacher_attention', goalId: payload.teacherChoices.goalId,
    warmupOptionId: payload.allowedOptions.warmup[0].id, guidedOptionId: payload.allowedOptions.guidedReading[0].id,
    reflectionOptionId: payload.allowedOptions.reflection[0].id,
    rationaleCodes: ['skill_alignment'], reviewFlagCodes: [],
  };
  assert.ok(validateModelPlan(plan, payload).errors.includes('attention_without_review_flag'));
});

test('a ready plan cannot carry unresolved review flags', () => {
  const payload = buildLocalPayload(scenarios.S2);
  const plan = {
    schemaVersion: 'yusr.rc321.plan.v1', status: 'ready_for_teacher_review', goalId: payload.teacherChoices.goalId,
    warmupOptionId: payload.allowedOptions.warmup[0].id, guidedOptionId: payload.allowedOptions.guidedReading[0].id,
    reflectionOptionId: payload.allowedOptions.reflection[0].id,
    rationaleCodes: ['skill_alignment'], reviewFlagCodes: ['confirm_text_suitability'],
  };
  assert.ok(validateModelPlan(plan, payload).errors.includes('ready_status_conflicts_with_review_flags'));
});

console.log(`Integrated contract tests: ${checks} passed`);

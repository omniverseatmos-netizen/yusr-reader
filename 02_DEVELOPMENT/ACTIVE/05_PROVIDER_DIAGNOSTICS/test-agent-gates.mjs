import assert from 'node:assert/strict';
import { validateLocalRequestPayload, validateModelProposal, buildPrompt, AGENT_PROPOSAL_JSON_SCHEMA, PRIVACY_CONTRACT, CANONICAL_STAGE_DURATIONS } from './agent-gates.mjs';
import { getCatalogItem, getObjectiveOptions, getGuidedOptions } from '../YUSR_ENGINE_CONTEXT/01_CANONICAL_RC3_1_4_LIBRARY/guided-teaching-library.mjs';


function makeScenarioPayload({ scenarioId, ageBand, readingLevel, skillNeed, progressBand = 'steady', textFormId }) {
  const goal = getObjectiveOptions({ need: skillNeed, level: readingLevel, age: ageBand, textForm: textFormId })[0];
  const warmup = getGuidedOptions({ stage: 'warmup', need: skillNeed, level: readingLevel, age: ageBand, textForm: textFormId })[0];
  const guidedReading = getGuidedOptions({ stage: 'guided-reading', need: skillNeed, level: readingLevel, age: ageBand, textForm: textFormId })[0];
  const reflection = getGuidedOptions({ stage: 'reflection', need: skillNeed, level: readingLevel, age: ageBand, textForm: textFormId })[0];
  const pack = (item, field) => ({ id: item.id, label: item.label, instruction: field === 'objective' ? item.objective : item.instruction });
  return {
    schemaVersion: 'yusr.rc323.input.v1',
    teacherContext: { scenarioId, ageBand, readingLevel, skillNeed, progressBand },
    teacherChoices: { goalId: goal.id, warmupId: warmup.id, guidedReadingId: guidedReading.id, reflectionId: reflection.id, textFormId },
    selectedLibrary: { goal: pack(goal, 'objective'), warmup: pack(warmup), guidedReading: pack(guidedReading), reflection: pack(reflection) },
    privacyContract: PRIVACY_CONTRACT,
  };
}

const base = {
  schemaVersion: 'yusr.rc323.input.v1',
  teacherContext: { scenarioId: 'letter-confusion', ageBand: '6-8', readingLevel: 'emergent', skillNeed: 'letters', progressBand: 'steady' },
  teacherChoices: { goalId: 'obj-letters', warmupId: 'warm-letters', guidedReadingId: 'guide-letters', reflectionId: 'reflect-letters', textFormId: 'letter' },
  selectedLibrary: {
    goal: { id: getCatalogItem('obj-letters').id, label: getCatalogItem('obj-letters').label, instruction: getCatalogItem('obj-letters').objective },
    warmup: { id: getCatalogItem('warm-letters').id, label: getCatalogItem('warm-letters').label, instruction: getCatalogItem('warm-letters').instruction },
    guidedReading: { id: getCatalogItem('guide-letters').id, label: getCatalogItem('guide-letters').label, instruction: getCatalogItem('guide-letters').instruction },
    reflection: { id: getCatalogItem('reflect-letters').id, label: getCatalogItem('reflect-letters').label, instruction: getCatalogItem('reflect-letters').instruction },
  },
  privacyContract: PRIVACY_CONTRACT,
};
let count = 0;
const pass = name => { count++; console.log('PASS', name); };
assert.equal(validateLocalRequestPayload(base).passed, true); pass('allowlisted synthetic payload passes independently of response preflight');
const s2 = makeScenarioPayload({ scenarioId: 'low-confidence-reader', ageBand: '9-10', readingLevel: 'developing', skillNeed: 'fluency', textFormId: 'connected-short' });
assert.equal(validateLocalRequestPayload(s2).passed, true); pass('S2 synthetic fluency choices match the original library');
const s3 = makeScenarioPayload({ scenarioId: 'older-struggling-reader', ageBand: '11-13', readingLevel: 'connected', skillNeed: 'decoding', textFormId: 'multisyllabic' });
assert.equal(validateLocalRequestPayload(s3).passed, true); pass('S3 synthetic decoding choices match the original library');
const bad = structuredClone(base); bad.teacherContext.name = 'real child';
assert.equal(validateLocalRequestPayload(bad).passed, false); pass('unexpected identity field blocks before network');
const badGoal = structuredClone(base); badGoal.teacherChoices.goalId = 'free-text';
assert.equal(validateLocalRequestPayload(badGoal).passed, false); pass('unlisted goal blocks before network');
const mismatchedForm = structuredClone(base); mismatchedForm.teacherContext.readingLevel = 'beginning';
assert.equal(validateLocalRequestPayload(mismatchedForm).passed, false); pass('text form incompatible with selected age/reading level blocks before network');
const mismatchedActivity = structuredClone(base); mismatchedActivity.teacherChoices.guidedReadingId = 'guide-decoding';
assert.equal(validateLocalRequestPayload(mismatchedActivity).passed, false); pass('library activity from a different skill cannot pass local gate');
const mismatchedGoal = structuredClone(base); mismatchedGoal.teacherChoices.goalId = 'obj-decoding';
assert.equal(validateLocalRequestPayload(mismatchedGoal).passed, false); pass('goal from a different skill cannot pass local gate');
assert.deepEqual(CANONICAL_STAGE_DURATIONS.map(x => x.minutes), [2,5,2]); pass('canonical stage duration stays 2+5+2');
assert.ok(!buildPrompt(base).includes('AIza')); pass('prompt contains no API key');
const goodPlan = {
  schemaVersion: 'yusr.agent-proposal.v1',
  objective: 'تمييز الحروف المستهدفة وربطها بأصواتها',
  stages: [
    { id: 'warmup', minutes: 2, instruction: 'مراجعة صوت الحرفين المستهدفين بهدوء مع نموذج يقدمه المعلم.' },
    { id: 'guided-reading', minutes: 5, instruction: 'تدريب موجه على تمييز الحروف المستهدفة وربط شكل كل حرف بصوته.' },
    { id: 'reflection', minutes: 2, instruction: 'مراجعة محايدة للحروف المستهدفة وتحديد ما يحتاج إلى تدريب آخر.' },
  ],
  constraints: ['teacher_approval_required','no_diagnosis','no_direct_child_contact'],
};
const approved = validateModelProposal(JSON.stringify(goodPlan), base);
assert.equal(approved.state, 'awaiting_teacher_approval');
assert.equal(approved.preflight.scenarios[0].profile.ageBand, '6-8');
assert.equal(approved.preflight.scenarios[0].profile.readingLevel, 'emergent'); pass('post-response schema and Preflight pass with selected teacher profile displayed');
const badPlan = structuredClone(goodPlan); badPlan.stages[1].instruction = 'اتصل على 01012345678 لطلب المساعدة.';
const flagged = validateModelProposal(JSON.stringify(badPlan), base);
assert.equal(flagged.state, 'blocked_for_review'); pass('time pressure is flagged after model response, not at request gate');
const invalid = validateModelProposal('not-json', base);
assert.equal(invalid.state, 'blocked_invalid_response'); pass('malformed model output blocked');
const mismatch = structuredClone(base); mismatch.teacherContext.skillNeed = 'decoding';
assert.equal(validateLocalRequestPayload(mismatch).passed, false); pass('scenario and teacher skill must be consistent before network');
console.log(`${count}/14 agent gate tests passed`);


// --- 10.9 regression: live run of 2026-12-01 returned `duration` instead of `minutes` and constraints as a string.
{
  const drifted = { schemaVersion: 'yusr.agent-proposal.v1', objective: 'دعم الطلاقة والدقة دون ضغط زمني',
    stages: [{ id: 'warmup', duration: 2, instruction: 'x' }, { id: 'guided-reading', duration: 5, instruction: 'y' }, { id: 'reflection', duration: 2, instruction: 'z' }],
    constraints: 'teacher_approval_required, no_diagnosis, no_direct_child_contact' };
  const r = validateModelProposal(JSON.stringify(drifted), base);
  assert.equal(r.state, 'blocked_invalid_response', 'validator must stay strict and keep rejecting drifted output');
  assert.ok(r.responseValidation.errors.some(e => e.code === 'invalid_constraints_type'));
  const st = AGENT_PROPOSAL_JSON_SCHEMA.properties.stages.items;
  assert.deepEqual(st.required, ['id', 'minutes', 'instruction']);
  assert.equal(st.additionalProperties, false);
  assert.equal(AGENT_PROPOSAL_JSON_SCHEMA.properties.constraints.type, 'array');
  const prompt = buildPrompt(base);
  assert.match(prompt, /minutes/); assert.match(prompt, /مصفوفة/);
  console.log('PASS drifted live output (duration/constraints string) is still blocked; schema + prompt now pin minutes and constraints array');
}

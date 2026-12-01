import assert from 'node:assert/strict';
import {
  GUIDED_LIBRARY_VERSION,
  AGE_BANDS,
  READING_LEVELS,
  SKILL_NEEDS,
  EVIDENCE_SOURCES,
  OBJECTIVES,
  getGuidedOptions,
  getObjectiveOptions,
  getCatalogItem,
  getEvidenceFor,
  textFormOptions,
} from './guided-teaching-library.mjs';
import { SYNTHETIC_AVATARS, buildSessionPlan, reviewEditedProposal } from './agent-v0.mjs';

assert.equal(GUIDED_LIBRARY_VERSION, '1.0.0');
assert.equal(AGE_BANDS.length, 4);
assert.equal(READING_LEVELS.length, 5);
assert.equal(SKILL_NEEDS.length, 6);
assert.equal(EVIDENCE_SOURCES.length, 4);
assert.ok(OBJECTIVES.length >= 6);

for (const objective of OBJECTIVES) {
  assert.ok(objective.id && objective.label && objective.objective);
  assert.ok(objective.evidence?.sourceIds?.length);
  assert.ok(getEvidenceFor(objective).length > 0, `evidence sources exist for ${objective.id}`);
}

for (const need of SKILL_NEEDS) {
  const level = need.id === 'letters' ? 'beginning'
    : need.id === 'decoding' ? 'beginning'
      : need.id === 'fluency' ? 'developing'
        : 'developing';
  assert.ok(getObjectiveOptions({ need: need.id, level }).length > 0, `objective options exist for ${need.id}`);
  for (const stage of ['warmup', 'guided-reading', 'reflection']) {
    assert.ok(getGuidedOptions({ stage, need: need.id, level }).length > 0, `${stage} options exist for ${need.id}`);
  }
}

assert.ok(textFormOptions('emergent').some(item => item.id === 'letter'));
assert.ok(textFormOptions('advanced', '14+').some(item => item.id === 'multisyllabic'));
assert.equal(textFormOptions('advanced', '6-8').length, 0);
assert.equal(getGuidedOptions({ stage: 'guided-reading', need: 'decoding', level: 'advanced', age: '6-8' }).length, 0);
assert.ok(getGuidedOptions({ stage: 'guided-reading', need: 'decoding', level: 'advanced', age: '14+', textForm: 'multisyllabic' }).some(item => item.id === 'guide-multisyllabic'));
assert.equal(getGuidedOptions({ stage: 'guided-reading', need: 'fluency', level: 'developing', age: '9-10', textForm: 'word-list' }).length, 0);
assert.ok(getGuidedOptions({ stage: 'guided-reading', need: 'fluency', level: 'developing', age: '9-10', textForm: 'connected-short' }).some(item => item.id === 'guide-fluency'));
assert.ok(getObjectiveOptions({ need: 'fluency', level: 'developing', age: '9-10', textForm: 'connected-short' }).some(item => item.id === 'obj-fluency'));
assert.equal(getObjectiveOptions({ need: 'fluency', level: 'developing', age: '9-10', textForm: 'word-list' }).length, 0);
assert.equal(getObjectiveOptions({ need: 'comprehension', level: 'developing', age: '6-8' }).length, 0);
assert.ok(getObjectiveOptions({ need: 'comprehension', level: 'developing', age: '9-10' }).length > 0);
assert.equal(getCatalogItem('obj-morphology').evidence.strength.startsWith('محدود'), true);
assert.match(getCatalogItem('guide-fluency').instruction, /دون توقيت/);
assert.equal(EVIDENCE_SOURCES.find(source => source.id === 'ARABIC-WORD-READING-2014').scope.includes('لا تثبت'), true);

function proposalFor(avatarId, need, level, age, textForm, objectiveId, stageIds) {
  const avatar = SYNTHETIC_AVATARS[avatarId];
  const objective = getObjectiveOptions({ need, level, age, textForm }).find(item => item.id === objectiveId);
  assert.ok(objective, `objective ${objectiveId} exists for ${need}/${level}/${age}/${textForm}`);
  const stageTypes = ['warmup', 'guided-reading', 'reflection'];
  const stages = stageIds.map((id, index) => {
    const item = getCatalogItem(id);
    assert.ok(item);
    assert.ok(getGuidedOptions({ stage: stageTypes[index], need, level, age, textForm }).some(option => option.id === id), `${id} must be available for the selected context`);
    return item;
  });
  const plan = buildSessionPlan({ avatar, goal: objective.objective, metrics: { words: 4 } });
  plan.objective = objective.objective;
  plan.stages = plan.stages.map((stage, index) => ({ ...stage, instruction: stages[index].instruction }));
  return plan;
}

const cases = [
  ['low-confidence-reader', 'fluency', 'developing', '9-10', 'connected-short', 'obj-fluency', ['warm-fluency', 'guide-fluency', 'reflect-fluency']],
  ['letter-confusion', 'letters', 'beginning', '9-10', 'syllable-word', 'obj-letters', ['warm-letters', 'guide-letters', 'reflect-letters']],
  ['older-struggling-reader', 'decoding', 'connected', '11-13', 'multisyllabic', 'obj-multisyllabic', ['warm-decoding', 'guide-multisyllabic', 'reflect-decoding']],
];
for (const [avatarId, need, level, age, textForm, objectiveId, stageIds] of cases) {
  const plan = proposalFor(avatarId, need, level, age, textForm, objectiveId, stageIds);
  const result = reviewEditedProposal({ avatarId, proposal: plan, metrics: { words: 4 }, revision: 1 });
  assert.equal(result.state, 'awaiting_teacher_approval', `${avatarId} should pass when using its matched catalog items`);
  assert.equal(result.preflight.passed, true);
}

const unsafe = proposalFor('low-confidence-reader', 'fluency', 'developing', '9-10', 'connected-short', 'obj-fluency', ['warm-fluency', 'guide-fluency', 'reflect-fluency']);
unsafe.stages[0].instruction = 'ضغط الوقت';
const unsafeResult = reviewEditedProposal({ avatarId: 'low-confidence-reader', proposal: unsafe, metrics: { words: 4 }, revision: 2 });
assert.equal(unsafeResult.state, 'blocked_for_review');
assert.ok(unsafeResult.preflight.flags.some(flag => flag.code === 'time_pressure'));

const safeNegation = proposalFor('low-confidence-reader', 'fluency', 'developing', '9-10', 'connected-short', 'obj-fluency', ['warm-fluency', 'guide-fluency', 'reflect-fluency']);
safeNegation.stages[0].instruction = 'تهيئة هادئة دون ضغط الوقت.';
const safeResult = reviewEditedProposal({ avatarId: 'low-confidence-reader', proposal: safeNegation, metrics: { words: 4 }, revision: 2 });
assert.equal(safeResult.state, 'awaiting_teacher_approval');

console.log('Guided teaching library tests: PASS');

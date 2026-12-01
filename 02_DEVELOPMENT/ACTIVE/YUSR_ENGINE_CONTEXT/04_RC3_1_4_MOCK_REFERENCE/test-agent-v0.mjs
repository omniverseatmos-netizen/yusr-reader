import assert from 'node:assert/strict';
import { SYNTHETIC_AVATARS, analyzeReadingText, runAgentV0, approveProposal } from './agent-v0.mjs';

assert.equal(Object.keys(SYNTHETIC_AVATARS).length, 3);
assert.deepEqual(analyzeReadingText('صباح صافٍ. صديق صغير.').words, 4);
const result = runAgentV0({ avatarId: 'low-confidence-reader', goal: 'أريد قراءة قصيرة بلا ضغط', readingText: 'صباح صافٍ. صديق صغير.' });
assert.equal(result.state, 'awaiting_teacher_approval');
assert.deepEqual(result.plan.stages.map(x => x.id), ['warmup','guided-reading','reflection']);
assert.equal(result.preflight.passed, true);
assert.equal(result.responseValidation.valid, true);
assert.equal(result.evidence.tokenMapSent, false);
assert.equal(result.evidence.childDataAllowed, false);
const selectedContextRun = runAgentV0({
  avatarId: 'letter-confusion', goal: 'تمييز الحروف المستهدفة وربطها بأصواتها',
  readingText: 'ب ت ث', teacherContext: { ageBand: '6-8', readingLevel: 'emergent', skillNeed: 'letters' },
});
assert.equal(selectedContextRun.preflight.scenarios[0].profile.ageBand, '6-8');
assert.equal(selectedContextRun.preflight.scenarios[0].profile.readingLevel, 'emergent');
assert.deepEqual(selectedContextRun.preflight.scenarios[0].profile.skillTags, ['letter discrimination']);
assert.throws(() => runAgentV0({ avatarId: 'letter-confusion', goal: 'هدف واضح', readingText: 'ب ت',
  teacherContext: { ageBand: '6-8', readingLevel: 'invalid', skillNeed: 'letters' } }), /teacher_reading_level_not_allowlisted/);
assert.equal(approveProposal(result, 'approve').state, 'approved_for_teacher_preview');
assert.equal(approveProposal(result, 'reject').state, 'rejected_by_teacher');
assert.throws(() => approveProposal(result, 'publish'), /decision/);
assert.throws(() => runAgentV0({ avatarId: 'unknown', goal: 'x', readingText: 'x' }), /unknown synthetic avatar/);

// Each Agent run is checked against its selected synthetic profile, not a copied three-profile result.
const selectedProfiles = Object.keys(SYNTHETIC_AVATARS).map(avatarId => {
  const run = runAgentV0({ avatarId, goal: 'تدريب هادئ مناسب للمهارة', readingText: 'صباح صافٍ. صديق صغير.' });
  return { state: run.state, scenarioIds: run.preflight.scenarios.map(s => s.scenarioId) };
});
assert.deepEqual(selectedProfiles, [
  { state: 'awaiting_teacher_approval', scenarioIds: ['low-confidence-reader'] },
  { state: 'awaiting_teacher_approval', scenarioIds: ['letter-confusion'] },
  { state: 'awaiting_teacher_approval', scenarioIds: ['older-struggling-reader'] },
]);
const pluralCount = runAgentV0({ avatarId: 'low-confidence-reader', goal: 'دعم الطلاقة', readingText: 'صباح صافٍ صديق صغير' });
assert.match(pluralCount.plan.stages[1].instruction, /4 كلمات/);
const localizedSkill = runAgentV0({ avatarId: 'low-confidence-reader', goal: 'دعم الطلاقة', readingText: 'صباح صافٍ' });
assert.match(localizedSkill.plan.stages[2].instruction, /الطلاقة القرائية/);
assert.doesNotMatch(localizedSkill.plan.stages[2].instruction, /fluency|decoding|letter discrimination/i);

console.log('Agent v0 staging tests: PASS (13 baseline checks + teacher-context/Preflight alignment regressions)');

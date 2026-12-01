import assert from 'node:assert/strict';
import { AGE_BANDS, READING_LEVELS, SKILL_NEEDS, textFormOptions, getObjectiveOptions, getGuidedOptions } from './guided-teaching-library.mjs';
import { validateTeacherDraft } from './teacher-draft-validator.mjs';
let compatible = 0;
for (const age of AGE_BANDS) for (const level of READING_LEVELS) for (const need of SKILL_NEEDS) for (const textForm of textFormOptions(level.id, age.id)) {
  const context = { age: age.id, level: level.id, need: need.id, textForm: textForm.id };
  const goals = getObjectiveOptions(context); const stages = ['warmup','guided-reading','reflection'].map(stage => getGuidedOptions({ stage, ...context }));
  if (!goals.length || stages.some(list => !list.length)) continue;
  compatible++;
  const result = validateTeacherDraft({ context, objectiveChoiceId: goals[0].id, objectiveText: goals[0].objective,
    stages: ['warmup','guided-reading','reflection'].map((stage,i)=>({stage,choiceId:stages[i][0].id,customInstruction:''})) });
  assert.equal(result.ok,true,`compatible context rejected: ${JSON.stringify(context)}`);
}
assert.equal(compatible,112, 'all and only UI-selectable compatible contexts must remain covered');
const ctx={age:'11-13',level:'connected',need:'decoding',textForm:'multisyllabic'};
const empty=validateTeacherDraft({context:ctx,objectiveChoiceId:'obj-multisyllabic',objectiveText:'',stages:[{stage:'warmup',choiceId:'__other',customInstruction:''},{stage:'guided-reading',choiceId:'guide-multisyllabic',customInstruction:''},{stage:'reflection',choiceId:'reflect-decoding',customInstruction:''}]});
assert.equal(empty.ok,false); assert.equal(empty.errors[0].code,'custom_stage_instruction_required'); assert.equal(empty.errors[0].elementId,'edit-warmup');
const long=validateTeacherDraft({context:ctx,objectiveChoiceId:'obj-multisyllabic',objectiveText:'',stages:[{stage:'warmup',choiceId:'__other',customInstruction:'س'.repeat(181)},{stage:'guided-reading',choiceId:'guide-multisyllabic',customInstruction:''},{stage:'reflection',choiceId:'reflect-decoding',customInstruction:''}]});
assert.equal(long.ok,false); assert.ok(long.errors.some(x=>x.code==='stage_instruction_too_long'));
console.log(`Teacher draft readiness tests: PASS (${compatible} compatible contexts plus Other guards)`);

import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import {
  AGENT_RESPONSE_SCHEMA_VERSION,
  validateAgentResponse,
  parseAndValidateAgentResponse,
} from './agent-response-validator.mjs';
import { buildSessionPlan, runAgentV0, reviewEditedProposal } from './agent-v0.mjs';
import { createTeacherAgentController } from './teacher-agent-controller.mjs';
import { verifyTeacherAgentAuditChain } from './teacher-agent-audit.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const externalSchema = JSON.parse(fs.readFileSync(path.join(here, '..', '01_CANONICAL_RC3_1_4_LIBRARY', 'agent-proposal.schema.json'), 'utf8'));

const validResponse = {
  schemaVersion: AGENT_RESPONSE_SCHEMA_VERSION,
  objective: 'قراءة هادئة قصيرة',
  stages: [
    { id: 'warmup', minutes: 2, instruction: 'تعريف هادئ دون ضغط زمني' },
    { id: 'guided-reading', minutes: 5, instruction: 'قراءة موجهة لنص قصير' },
    { id: 'reflection', minutes: 2, instruction: 'مراجعة محايدة للمهارة' },
  ],
  constraints: ['teacher_approval_required', 'no_diagnosis', 'no_direct_child_contact'],
};
let passed = 0;
function T(name, fn) { fn(); passed += 1; console.log('PASS', name); }
async function AT(name, fn) { await fn(); passed += 1; console.log('PASS', name); }

T('strict schema accepts the canonical proposal', () => assert.equal(validateAgentResponse(validResponse).valid, true));
T('strict schema rejects a one-word or incomplete objective', () => {
  assert.ok(validateAgentResponse({ ...validResponse, objective: 'هادئ' }).errors.some(e => e.code === 'objective_too_vague'));
  assert.ok(validateAgentResponse({ ...validResponse, objective: 'هدف فقط ' }).errors.some(e => e.code === 'objective_outer_whitespace'));
});
T('strict schema accepts a concise two-word reading objective', () => assert.equal(validateAgentResponse({ ...validResponse, objective: 'دعم الطلاقة' }).valid, true));
T('strict schema rejects a non-object root', () => assert.equal(validateAgentResponse([]).errors[0].code, 'invalid_root_type'));
T('strict schema rejects unexpected top-level fields', () => assert.ok(validateAgentResponse({ ...validResponse, extra: 'unexpected' }).errors.some(e => e.code === 'unexpected_key')));
T('strict schema rejects a changed stage duration', () => assert.ok(validateAgentResponse({ ...validResponse, stages: validResponse.stages.map((s, i) => i === 1 ? { ...s, minutes: 99 } : s) }).errors.some(e => e.code === 'invalid_stage_duration')));
T('strict schema rejects incorrect stage order', () => assert.ok(validateAgentResponse({ ...validResponse, stages: [validResponse.stages[1], validResponse.stages[0], validResponse.stages[2]] }).errors.some(e => e.code === 'invalid_stage_order')));
T('strict schema requires teacher approval and no-diagnosis constraints', () => assert.ok(validateAgentResponse({ ...validResponse, constraints: ['no_direct_child_contact'] }).errors.some(e => e.code === 'missing_constraint')));
T('strict schema rejects duplicate and unknown constraints', () => {
  const v = validateAgentResponse({ ...validResponse, constraints: [...validResponse.constraints, 'teacher_approval_required', 'publish_automatically'] });
  assert.ok(v.errors.some(e => e.code === 'duplicate_constraint'));
  assert.ok(v.errors.some(e => e.code === 'unknown_constraint'));
});
T('JSON parser returns a validated object only on success', () => {
  const valid = parseAndValidateAgentResponse(JSON.stringify(validResponse));
  const invalid = parseAndValidateAgentResponse('{not json');
  assert.equal(valid.valid, true);
  assert.equal(invalid.errors[0].code, 'invalid_json');
  assert.equal(invalid.value, null);
});
T('oversized response JSON is rejected before parsing', () => assert.equal(parseAndValidateAgentResponse(' '.repeat(20001)).errors[0].code, 'invalid_json_input_size'));
T('external JSON Schema enforces a minimally complete objective', () => {
  assert.equal(externalSchema.properties.objective.minLength, 8);
  assert.match(externalSchema.properties.objective.pattern, /\\s/);
});
T('external JSON Schema objective pattern accepts two-word goals and rejects one-word or padded goals', () => {
  const pattern = new RegExp(externalSchema.properties.objective.pattern);
  assert.equal(pattern.test('دعم الطلاقة'), true);
  assert.equal(pattern.test('هادئ'), false);
  assert.equal(pattern.test(' دعم الطلاقة '), false);
});
T('external JSON Schema is closed and carries the same schema identity', () => {
  assert.equal(externalSchema.$id, 'urn:yusr:agent-proposal:v1');
  assert.equal(externalSchema.additionalProperties, false);
  assert.deepEqual(externalSchema.required, ['schemaVersion', 'objective', 'stages', 'constraints']);
});
T('external JSON Schema locks three ordered stages and a three-item constraint list', () => {
  assert.equal(externalSchema.properties.stages.minItems, 3);
  assert.equal(externalSchema.properties.stages.maxItems, 3);
  assert.equal(externalSchema.properties.stages.prefixItems[1].properties.id.const, 'guided-reading');
  assert.equal(externalSchema.properties.constraints.uniqueItems, true);
});
T('edited proposals are validated again and receive a revision number', () => {
  const edited = structuredClone(validResponse);
  edited.objective = 'تمييز الحروف المستهدفة بوضوح';
  const result = reviewEditedProposal({ avatarId: 'low-confidence-reader', proposal: edited, metrics: { words: 2 }, revision: 1 });
  assert.equal(result.state, 'awaiting_teacher_approval');
  assert.equal(result.revision, 1);
  assert.equal(result.responseValidation.valid, true);
});
T('unsafe teacher edits are blocked by selected-profile Preflight', () => {
  const edited = structuredClone(validResponse);
  edited.stages[1].instruction = 'اقرأ بسرعة خلال 10 ثوان';
  const result = reviewEditedProposal({ avatarId: 'low-confidence-reader', proposal: edited, metrics: { words: 2 }, revision: 1 });
  assert.equal(result.state, 'blocked_for_review');
  assert.ok(result.preflight.flags.some((flag) => flag.code === 'time_pressure'));
});
T('schema-invalid teacher edits remain blocked and cannot become approvable', () => {
  const edited = structuredClone(validResponse);
  edited.stages[1].minutes = 99;
  const result = reviewEditedProposal({ avatarId: 'low-confidence-reader', proposal: edited, metrics: { words: 2 }, revision: 1 });
  assert.equal(result.state, 'blocked_invalid_response');
  assert.equal(result.responseValidation.valid, false);
});
T('Agent v0 attaches a passing strict schema result', () => {
  const result = runAgentV0({ avatarId: 'low-confidence-reader', goal: 'قراءة قصيرة بلا ضغط', readingText: 'صباح صافٍ. صديق صغير.' });
  assert.equal(result.responseValidation.valid, true);
  assert.equal(result.plan.schemaVersion, AGENT_RESPONSE_SCHEMA_VERSION);
});

await AT('controller records generation and approval as separate audit events', async () => {
  const controller = createTeacherAgentController();
  const result = await controller.run({ avatarId: 'low-confidence-reader', goal: 'قراءة هادئة', readingText: 'صباح صافٍ.' });
  assert.equal(result.state, 'awaiting_teacher_approval');
  await controller.decide('approve');
  const audit = await controller.getAudit();
  assert.deepEqual(audit.map(e => e.action), ['proposal_generated', 'teacher_approved_for_preview']);
});
await AT('controller records a rejection and blocks a second decision', async () => {
  const controller = createTeacherAgentController();
  await controller.run({ avatarId: 'letter-confusion', goal: 'تمييز الحروف', readingText: 'بيت جميل.' });
  const rejected = await controller.decide('reject');
  assert.equal(rejected.state, 'rejected_by_teacher');
  await assert.rejects(() => controller.decide('approve'), /not awaiting approval/);
});
await AT('controller rechecks edits before allowing teacher approval', async () => {
  const controller = createTeacherAgentController();
  const initial = await controller.run({ avatarId: 'low-confidence-reader', goal: 'قراءة هادئة', readingText: 'صباح صافٍ.' });
  const edited = structuredClone(initial.plan);
  edited.stages[1].instruction = 'قراءة هادئة مع التوقف عند الحاجة';
  const revised = await controller.revise(edited);
  assert.equal(revised.revision, 1);
  assert.equal(revised.state, 'awaiting_teacher_approval');
  assert.equal((await controller.getAudit()).at(-1).action, 'proposal_revised');
});
await AT('controller blocks unsafe edit and allows correction before approval', async () => {
  const controller = createTeacherAgentController();
  const initial = await controller.run({ avatarId: 'low-confidence-reader', goal: 'قراءة هادئة', readingText: 'صباح صافٍ.' });
  const unsafe = structuredClone(initial.plan);
  unsafe.stages[1].instruction = 'اقرأ بسرعة خلال 10 ثوان';
  const blocked = await controller.revise(unsafe);
  assert.equal(blocked.state, 'blocked_for_review');
  await assert.rejects(() => controller.decide('approve'), /not awaiting approval/);
  const corrected = structuredClone(blocked.plan);
  corrected.stages[1].instruction = 'قراءة هادئة مع التوقف عند الحاجة';
  assert.equal((await controller.revise(corrected)).state, 'awaiting_teacher_approval');
});
await AT('audit events do not include free text, email, or reading content', async () => {
  const controller = createTeacherAgentController();
  await controller.run({ avatarId: 'low-confidence-reader', goal: 'practice person@example.com', readingText: 'هاتف 01012345678 صباح جميل' });
  const serialized = JSON.stringify(await controller.getAudit());
  assert.doesNotMatch(serialized, /person@example\.com|01012345678|هاتف|صباح جميل/);
  assert.match(serialized, /proposalStructureHash/);
});
await AT('audit chain verifies and reports the event count', async () => {
  const controller = createTeacherAgentController();
  await controller.run({ avatarId: 'older-struggling-reader', goal: 'تدريب محترم', readingText: 'بيت جميل.' });
  await controller.decide('approve');
  const result = await controller.verifyAudit();
  assert.equal(result.valid, true);
  assert.equal(result.checked, 2);
});
await AT('audit chain detects tampering', async () => {
  const controller = createTeacherAgentController();
  await controller.run({ avatarId: 'low-confidence-reader', goal: 'قراءة هادئة', readingText: 'بيت.' });
  const audit = await controller.getAudit();
  audit[0].resultState = 'approved_for_teacher_preview';
  const result = await verifyTeacherAgentAuditChain(audit);
  assert.equal(result.valid, false);
  assert.ok(['hash_mismatch', 'broken_chain'].includes(result.error));
});
await AT('reset creates a final session event while retaining the in-memory chain', async () => {
  const controller = createTeacherAgentController();
  await controller.run({ avatarId: 'low-confidence-reader', goal: 'قراءة هادئة', readingText: 'بيت.' });
  await controller.reset();
  const audit = await controller.getAudit();
  assert.equal(controller.getCurrent(), null);
  assert.equal(audit.at(-1).action, 'proposal_reset');
  assert.equal((await controller.verifyAudit()).valid, true);
});


await AT('audit records revision numbers and opaque HMAC commitments that change with proposal text', async () => {
  const controller = createTeacherAgentController();
  const first = await controller.run({ avatarId: 'low-confidence-reader', goal: 'دعم الطلاقة', readingText: 'صباح صافٍ.' });
  const firstEvent = (await controller.getAudit())[0];
  assert.equal(firstEvent.proposalRevision, 0);
  assert.match(firstEvent.proposalContentHmac, /^[a-f0-9]{64}$/);
  const changed = structuredClone(first.plan);
  changed.objective = 'دعم الطلاقة القرائية';
  await controller.revise(changed);
  const secondEvent = (await controller.getAudit())[1];
  assert.equal(secondEvent.proposalRevision, 1);
  assert.equal(secondEvent.proposalStructureHash, firstEvent.proposalStructureHash, 'structural hash is intentionally stable when only text changes');
  assert.notEqual(secondEvent.proposalContentHmac, firstEvent.proposalContentHmac, 'content HMAC must change when objective text changes');
  assert.doesNotMatch(JSON.stringify(await controller.getAudit()), /دعم الطلاقة القرائية/);
  assert.equal((await controller.verifyAudit()).valid, true);
});
await AT('audit HMAC also changes when a stage instruction changes', async () => {
  const controller = createTeacherAgentController();
  const first = await controller.run({ avatarId: 'letter-confusion', goal: 'تمييز الحروف', readingText: 'بيت جميل.' });
  const before = (await controller.getAudit())[0].proposalContentHmac;
  const changed = structuredClone(first.plan);
  changed.stages[1].instruction = 'قراءة موجهة للحروف المستهدفة مع التوقف عند الحاجة';
  await controller.revise(changed);
  const after = (await controller.getAudit())[1].proposalContentHmac;
  assert.notEqual(after, before);
  assert.equal((await controller.verifyAudit()).valid, true);
});

console.log(`Agent response + audit tests: ${passed} passed`);

await AT('controller audit records teacher text suitability confirmation without storing text', async () => {
 const c=createTeacherAgentController(); const first=await c.run({avatarId:'older-struggling-reader',goal:'تدريب محترم على فك الترميز',readingText:'صباح صافٍ. صديق صغير.'});
 assert.equal(first.state,'awaiting_teacher_approval'); await c.confirmTextSuitability(); const events=await c.getAudit();
 assert.equal(events.at(-1).action,'teacher_confirmed_text_suitability'); assert.ok(events.at(-1).reasonCodes.includes('text_suitability_confirmed_by_teacher'));
 assert.doesNotMatch(JSON.stringify(events),/صباح صافٍ|صديق صغير/); assert.equal((await c.verifyAudit()).valid,true);
});
await AT('controller audit records safe schema error locations without proposal text', async () => {
 const c=createTeacherAgentController(); const first=await c.run({avatarId:'older-struggling-reader',goal:'تدريب محترم على فك الترميز',readingText:'صباح صافٍ.'});
 const edited=structuredClone(first.plan); edited.stages[1].instruction=''; const blocked=await c.revise(edited); assert.equal(blocked.state,'blocked_invalid_response');
 const latest=(await c.getAudit()).at(-1); assert.ok(latest.reasonCodes.some(x=>x.includes('invalid_stage_instruction')&&x.includes('stages_1_instruction')));
 assert.doesNotMatch(JSON.stringify(await c.getAudit()),/تدريب محترم/); assert.equal((await c.verifyAudit()).valid,true);
});

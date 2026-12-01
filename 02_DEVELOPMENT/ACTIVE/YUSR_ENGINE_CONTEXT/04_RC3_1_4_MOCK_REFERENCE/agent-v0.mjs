import { createProxyRequest } from '../PrivacyAvatarProxy.mjs';
import { runSyntheticPreflight } from '../preflight-validator.mjs';
import { AGENT_RESPONSE_SCHEMA_VERSION, validateAgentResponse } from './agent-response-validator.mjs';
import { AGE_BANDS, READING_LEVELS, SKILL_NEEDS, getObjectiveOptions } from './guided-teaching-library.mjs';

export const SYNTHETIC_AVATARS = Object.freeze({
  'low-confidence-reader': { ageBand: '8-10', readingLevel: 'A1', skillTags: ['fluency'], goal: 'قراءة قصيرة بلا ضغط' },
  'letter-confusion': { ageBand: '8-10', readingLevel: 'A1', skillTags: ['letter discrimination'], goal: 'تمييز الحروف المستهدفة' },
  'older-struggling-reader': { ageBand: '11-13', readingLevel: 'A2', skillTags: ['decoding'], goal: 'تدريب محترم على فك الترميز' },
});

function requireSyntheticAvatar(id) {
  const avatar = SYNTHETIC_AVATARS[id];
  if (!avatar) throw new Error('unknown synthetic avatar');
  return structuredClone(avatar);
}

const SKILL_TAGS_BY_NEED = Object.freeze({
  letters: ['letter discrimination'], decoding: ['decoding'], fluency: ['fluency'],
  vocabulary: ['vocabulary'], comprehension: ['comprehension'], morphology: ['morphology'],
});

function resolveTeacherProfile(avatarId, teacherContext = null) {
  const avatar = requireSyntheticAvatar(avatarId);
  if (teacherContext == null) return avatar;
  const allowedKeys = ['ageBand', 'readingLevel', 'skillNeed'];
  if (!teacherContext || typeof teacherContext !== 'object' || Array.isArray(teacherContext)
      || Object.keys(teacherContext).length !== allowedKeys.length
      || !allowedKeys.every(key => Object.hasOwn(teacherContext, key))) throw new Error('invalid_teacher_context_shape');
  if (!AGE_BANDS.some(item => item.id === teacherContext.ageBand)) throw new Error('teacher_age_band_not_allowlisted');
  if (!READING_LEVELS.some(item => item.id === teacherContext.readingLevel)) throw new Error('teacher_reading_level_not_allowlisted');
  if (!SKILL_NEEDS.some(item => item.id === teacherContext.skillNeed)) throw new Error('teacher_skill_need_not_allowlisted');
  if (!getObjectiveOptions({ need: teacherContext.skillNeed, level: teacherContext.readingLevel, age: teacherContext.ageBand }).length) {
    throw new Error('teacher_skill_need_not_compatible_with_age_and_level');
  }
  return {
    ...avatar,
    ageBand: teacherContext.ageBand,
    readingLevel: teacherContext.readingLevel,
    skillTags: [...SKILL_TAGS_BY_NEED[teacherContext.skillNeed]],
  };
}

export function analyzeReadingText(text) {
  const value = String(text ?? '').trim();
  if (!value) throw new Error('reading text is required');
  const words = value.split(/\s+/).filter(Boolean);
  return { tool: 'analyzeReadingText', chars: value.length, words: words.length, longWords: words.filter(w => w.length >= 7).length };
}

const SKILL_LABELS_AR = Object.freeze({
  fluency: 'الطلاقة القرائية',
  'letter discrimination': 'تمييز الحروف',
  decoding: 'فك الترميز',
});

function formatArabicWordCount(count) {
  if (count === 0) return '0 كلمة';
  if (count === 1) return 'كلمة واحدة';
  if (count === 2) return 'كلمتين';
  if (count >= 3 && count <= 10) return `${count} كلمات`;
  return `${count} كلمة`;
}

export function buildSessionPlan({ avatar, goal, metrics }) {
  const skill = avatar.skillTags[0];
  const skillLabel = SKILL_LABELS_AR[skill] ?? 'المهارة القرائية المحددة';
  return {
    schemaVersion: AGENT_RESPONSE_SCHEMA_VERSION,
    objective: String(goal).slice(0, 240),
    stages: [
      { id: 'warmup', minutes: 2, instruction: 'تعريف هادئ دون ضغط زمني' },
      { id: 'guided-reading', minutes: 5, instruction: `قراءة موجهة لنص من ${formatArabicWordCount(metrics.words)}` },
      { id: 'reflection', minutes: 2, instruction: `مراجعة محايدة لمهارة ${skillLabel}` },
    ],
    constraints: ['teacher_approval_required', 'no_diagnosis', 'no_direct_child_contact'],
  };
}

function evaluateProposal({ avatarId, proposal, metrics, revision = 0, teacherContext = null }) {
  const avatar = resolveTeacherProfile(avatarId, teacherContext);
  const responseValidation = validateAgentResponse(proposal);
  if (!responseValidation.valid) {
    return {
      state: 'blocked_invalid_response', avatarId, teacherContext: teacherContext ? structuredClone(teacherContext) : null, metrics, revision, plan: structuredClone(proposal),
      responseValidation, preflight: null, approval: null,
      evidence: { model: 'deterministic-staging-mock', tokenMapSent: false, childDataAllowed: false },
    };
  }
  const safe = createProxyRequest({ text: JSON.stringify(proposal), profile: avatar, identifiers: [] });
  const preflight = runSyntheticPreflight({ proposal, scenarioId: avatarId, profileOverride: avatar });
  if (!preflight.passed) {
    return {
      state: 'blocked_for_review', avatarId, teacherContext: teacherContext ? structuredClone(teacherContext) : null, metrics, revision, plan: structuredClone(proposal),
      responseValidation, preflight, approval: null,
      evidence: { model: 'deterministic-staging-mock', tokenMapSent: false, childDataAllowed: false },
    };
  }
  return {
    state: 'awaiting_teacher_approval',
    avatarId,
    teacherContext: teacherContext ? structuredClone(teacherContext) : null,
    metrics,
    revision,
    plan: structuredClone(proposal),
    responseValidation,
    preflight,
    approval: { required: true, decision: null },
    evidence: { model: 'deterministic-staging-mock', tokenMapSent: false, childDataAllowed: false },
  };
}

export function runAgentV0({ avatarId, goal, readingText, teacherContext = null }) {
  const avatar = resolveTeacherProfile(avatarId, teacherContext);
  const safe = createProxyRequest({ text: `${goal}\n${readingText}`, profile: avatar, identifiers: [] });
  const metrics = analyzeReadingText(readingText);
  const plan = buildSessionPlan({ avatar, goal: safe.payload.text.split('\n')[0], metrics });
  return evaluateProposal({ avatarId, proposal: plan, metrics, revision: 0, teacherContext });
}

export function reviewEditedProposal({ avatarId, proposal, metrics, revision = 1, teacherContext = null }) {
  // Re-run both the closed response schema and the selected synthetic Preflight profile.
  // An edited response never inherits a prior PASS.
  return evaluateProposal({ avatarId, proposal, metrics, revision, teacherContext });
}

export function approveProposal(result, decision) {
  if (!result || result.state !== 'awaiting_teacher_approval') throw new Error('proposal is not awaiting approval');
  if (!['approve', 'reject'].includes(decision)) throw new Error('decision must be approve or reject');
  return { ...result, state: decision === 'approve' ? 'approved_for_teacher_preview' : 'rejected_by_teacher', approval: { required: true, decision } };
}

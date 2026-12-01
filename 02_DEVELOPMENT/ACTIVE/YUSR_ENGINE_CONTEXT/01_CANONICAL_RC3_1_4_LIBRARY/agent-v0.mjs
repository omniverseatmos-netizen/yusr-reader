import { createProxyRequest } from '../PrivacyAvatarProxy.mjs';
import { runSyntheticPreflight } from '../preflight-validator.mjs';
import { AGENT_RESPONSE_SCHEMA_VERSION, validateAgentResponse } from './agent-response-validator.mjs';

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

function evaluateProposal({ avatarId, proposal, metrics, revision = 0 }) {
  const avatar = requireSyntheticAvatar(avatarId);
  const responseValidation = validateAgentResponse(proposal);
  if (!responseValidation.valid) {
    return {
      state: 'blocked_invalid_response', avatarId, metrics, revision, plan: structuredClone(proposal),
      responseValidation, preflight: null, approval: null,
      evidence: { model: 'deterministic-staging-mock', tokenMapSent: false, childDataAllowed: false },
    };
  }
  const safe = createProxyRequest({ text: JSON.stringify(proposal), profile: avatar, identifiers: [] });
  const preflight = runSyntheticPreflight({ proposal, avatar: safe.payload.avatar, scenarioId: avatarId });
  if (!preflight.passed) {
    return {
      state: 'blocked_for_review', avatarId, metrics, revision, plan: structuredClone(proposal),
      responseValidation, preflight, approval: null,
      evidence: { model: 'deterministic-staging-mock', tokenMapSent: false, childDataAllowed: false },
    };
  }
  return {
    state: 'awaiting_teacher_approval',
    avatarId,
    metrics,
    revision,
    plan: structuredClone(proposal),
    responseValidation,
    preflight,
    approval: { required: true, decision: null },
    evidence: { model: 'deterministic-staging-mock', tokenMapSent: false, childDataAllowed: false },
  };
}

export function runAgentV0({ avatarId, goal, readingText }) {
  const avatar = requireSyntheticAvatar(avatarId);
  const safe = createProxyRequest({ text: `${goal}\n${readingText}`, profile: avatar, identifiers: [] });
  const metrics = analyzeReadingText(readingText);
  const plan = buildSessionPlan({ avatar, goal: safe.payload.text.split('\n')[0], metrics });
  return evaluateProposal({ avatarId, proposal: plan, metrics, revision: 0 });
}

export function reviewEditedProposal({ avatarId, proposal, metrics, revision = 1 }) {
  // Re-run both the closed response schema and the selected synthetic Preflight profile.
  // An edited response never inherits a prior PASS.
  return evaluateProposal({ avatarId, proposal, metrics, revision });
}

export function approveProposal(result, decision) {
  if (!result || result.state !== 'awaiting_teacher_approval') throw new Error('proposal is not awaiting approval');
  if (!['approve', 'reject'].includes(decision)) throw new Error('decision must be approve or reject');
  return { ...result, state: decision === 'approve' ? 'approved_for_teacher_preview' : 'rejected_by_teacher', approval: { required: true, decision } };
}

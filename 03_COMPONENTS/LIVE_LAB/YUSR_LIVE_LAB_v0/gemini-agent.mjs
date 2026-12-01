/** Yusr Maestro — Gemini provider (Google AI Studio / Gemini API). Server side: receives ONLY the minimized payload. */
import { pseudonymize } from './PrivacyAvatarProxy.mjs';
import { runSyntheticPreflight } from './preflight-validator.mjs';
import { fetchWithPolicy, policyFromEnv } from './net-policy.mjs';
import { sha256Hex } from './lab-core.mjs';
import { MAESTRO_TOOLS, executeMaestroTool, MAX_TOOL_STEPS } from './maestro-agent-core.mjs';

export const DEFAULT_MODEL = 'gemini-3.1-flash-lite'; // verified live in Termux 2026-11-20; gemini-3.8-flash returned 503/timeouts the same day
const AVATAR_KEYS = new Set(['avatarId', 'studentRef', 'ageYears', 'readingLevel', 'skillTags', 'difficulties', 'progress', 'goal', 'language', 'sessionSummary']);
const REPLY_KEYS = new Set(['proposal', 'rationale', 'sessionPlan', 'reviewFlags']);

export function validatePayload(p) {
  if (!p || typeof p !== 'object' || Array.isArray(p)) return { ok: false, reason: 'shape' };
  if (Object.keys(p).some(k => !['avatar', 'text'].includes(k))) return { ok: false, reason: 'extra_top_level_field' };
  if (!p.avatar || typeof p.avatar !== 'object') return { ok: false, reason: 'avatar_missing' };
  if (Object.keys(p.avatar).some(k => !AVATAR_KEYS.has(k))) return { ok: false, reason: 'extra_avatar_field' };
  if (typeof p.text !== 'string' || p.text.length > 1500) return { ok: false, reason: 'text' };
  if (Object.keys(pseudonymize(JSON.stringify(p), []).tokenMap).length) return { ok: false, reason: 'identifier_pattern_detected' };
  return { ok: true };
}
const toGeminiSchema = s => Array.isArray(s) ? s.map(toGeminiSchema) : (s && typeof s === 'object')
  ? Object.fromEntries(Object.entries(s).filter(([k]) => k !== 'additionalProperties').map(([k, v]) => [k, toGeminiSchema(v)])) : s;
const FUNCTIONS = MAESTRO_TOOLS.map(t => ({ name: t.name, description: t.description, parameters: toGeminiSchema(t.parameters) }));
const INSTRUCTIONS = [
  'You are Yusr Maestro, an educational reading-planning agent assisting a teacher or parent.',
  'The input is an avatar mirror: tokens like [PERSON_1] are placeholders; never guess who they are.',
  'Use the tools when metrics or a session plan help. Never diagnose learning disorders. Never address the child directly.',
  'Produce a proposal for teacher review, grounded in the avatar data and tool outputs; label uncertainty.',
  'Do not state causes (visual, phonological, attentional or otherwise) as facts; phrase them as hypotheses for the teacher to verify. Do not describe articulation (makhraj) or any detail that is not in the input.',
  'Keep the session short (5 to 15 minutes) unless the input says otherwise.',
  'Reply with JSON only: {"proposal","rationale","sessionPlan","reviewFlags"}. No other keys. Write in Arabic.'
].join('\n');

function parseReply(text) {
  const clean = String(text).trim().replace(/^```(?:json)?\s*|\s*```$/g, '');
  let obj; try { obj = JSON.parse(clean); } catch { throw new Error('bad_model_schema: not JSON'); }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj) || Object.keys(obj).some(k => !REPLY_KEYS.has(k)) || typeof obj.proposal !== 'string') throw new Error('bad_model_schema: keys');
  if (obj.sessionPlan && typeof obj.sessionPlan === 'object') {
    const m = Number(obj.sessionPlan.minutes);
    if (Number.isFinite(m) && (m < 3 || m > 15)) {
      obj.sessionPlan.minutes = Math.max(3, Math.min(15, Math.round(m)));
      obj.reviewFlags = [...(Array.isArray(obj.reviewFlags) ? obj.reviewFlags : []), `مدة الجلسة عُدّلت آليًا من ${Math.round(m)} إلى ${obj.sessionPlan.minutes} دقيقة (سقف النظام 3–15).`];
    }
  }
  return obj;
}

export async function runGeminiAgent({ payload, fetchImpl = fetch, env = process.env }) {
  if (!env.GEMINI_API_KEY) throw new Error('AI backend is not configured (GEMINI_API_KEY missing).');
  const check = validatePayload(payload);
  if (!check.ok) throw new Error('payload rejected: ' + check.reason);
  const model = env.YUSR_AI_MODEL || DEFAULT_MODEL;
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const contents = [{ role: 'user', parts: [{ text: JSON.stringify(payload) }] }];
  let toolSteps = 0, infraRetries = 0, outbound = null;
  const instructionsSha256 = await sha256Hex(INSTRUCTIONS);
  const policy = { ...policyFromEnv(env), onRetry: () => { infraRetries++; } };
  for (let round = 0; round <= MAX_TOOL_STEPS; round++) {
    const body = JSON.stringify({ systemInstruction: { parts: [{ text: INSTRUCTIONS }] }, contents, tools: [{ functionDeclarations: FUNCTIONS }], toolConfig: { functionCallingConfig: { mode: 'AUTO' } }, generationConfig: { temperature: 0.4, maxOutputTokens: 1500 } });
    if (!outbound) outbound = { endpoint: url, bodyBytes: new TextEncoder().encode(body).length, bodySha256: await sha256Hex(body), userPartSent: JSON.stringify(payload) };
    const resp = await fetchWithPolicy(fetchImpl, url, { method: 'POST', headers: { 'x-goog-api-key': env.GEMINI_API_KEY, 'Content-Type': 'application/json' }, body }, policy);
    if (!resp.ok) throw new Error(`AI provider error (${resp.status}).`);
    let bodyTimer;
    const data = await Promise.race([
      resp.json(),
      new Promise((_, reject) => { bodyTimer = setTimeout(() => reject(new Error('provider_body_timeout')), 20000); }),
    ]).finally(() => clearTimeout(bodyTimer));
    const content = data.candidates?.[0]?.content;
    const parts = content?.parts || [];
    const calls = parts.filter(p => p.functionCall);
    if (!calls.length) {
      const textOut = parts.map(p => p.text || '').join('').trim();
      if (!textOut) throw new Error('AI returned an empty response.');
      const reply = parseReply(textOut);
      const preflight = runSyntheticPreflight(JSON.stringify(reply));
      return { reply, toolSteps, infraRetries, instructionsSha256, outbound, model, preflight, usage: data.usageMetadata || null, privacy: 'payload-only contract; identity vault stays on device; pseudonymization, not anonymity' };
    }
    if (round === MAX_TOOL_STEPS) throw new Error('Agent exceeded tool-call limit.');
    contents.push(content); // echo model turn unchanged (keeps any thought signatures)
    const responses = [];
    for (const { functionCall } of calls) {
      if (++toolSteps > MAX_TOOL_STEPS) throw new Error('Agent exceeded tool-call limit.');
      let result;
      try { result = executeMaestroTool(functionCall.name, functionCall.args || {}); } catch (e) { result = { error: 'tool rejected', reason: String(e.message).slice(0, 100) }; }
      responses.push({ functionResponse: { name: functionCall.name, response: result } });
    }
    contents.push({ role: 'user', parts: responses });
  }
  throw new Error('Agent did not complete.');
}

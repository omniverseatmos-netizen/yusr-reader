import { createProxyRequest } from './PrivacyAvatarProxy.mjs';
import { runSyntheticPreflight } from './preflight-validator.mjs';

export const MAX_TEXT_CHARS = 6000;
export const MAX_TOOL_STEPS = 4;

export function analyzeReadingText(text, readingLevel = 'unknown') {
  const clean = String(text ?? '').trim();
  const words = clean.match(/[\p{L}\p{M}]+/gu) || [];
  const unique = new Set(words.map(w => w.toLowerCase()));
  const sentences = clean.split(/[.!؟?]+/u).map(s => s.trim()).filter(Boolean);
  const averageWordsPerSentence = sentences.length ? Math.round((words.length / sentences.length) * 10) / 10 : 0;
  return {
    wordCount: words.length,
    uniqueWordCount: unique.size,
    sentenceCount: sentences.length,
    averageWordsPerSentence,
    readingLevelProvided: String(readingLevel).slice(0, 40),
    note: 'Metrics are descriptive only; they are not a diagnosis or validated reading assessment.'
  };
}


export function createSessionPlan({ goal = 'reading fluency', skillTags = [], minutes = 8 }) {
  const boundedMinutes = Math.max(3, Math.min(15, Number(minutes) || 8));
  const tags = Array.isArray(skillTags) ? skillTags.map(String).slice(0, 8) : [];
  return {
    goal: String(goal).slice(0, 120),
    skillTags: tags,
    durationMinutes: boundedMinutes,
    sequence: [
      { phase: 'warmup', minutes: 1, activity: 'Read a short familiar phrase aloud or silently.' },
      { phase: 'guided', minutes: Math.max(1, boundedMinutes - 3), activity: 'Practice a short passage matched to the goal; pause at difficult words.' },
      { phase: 'review', minutes: 2, activity: 'Review two strengths and one next-step target with the teacher.' }
    ]
  };
}


export const MAESTRO_TOOLS = [
  {
    type: 'function', name: 'analyze_reading_text', description: 'Compute descriptive text metrics locally. Never diagnose.',
    parameters: { type: 'object', properties: { text: { type: 'string' }, readingLevel: { type: 'string' } }, required: ['text','readingLevel'], additionalProperties: false },
    strict: true
  },
  {
    type: 'function', name: 'create_session_plan', description: 'Build a bounded, deterministic session structure for teacher review.',
    parameters: { type: 'object', properties: { goal: { type: 'string' }, skillTags: { type: 'array', items: { type: 'string' } }, minutes: { type: 'integer' } }, required: ['goal','skillTags','minutes'], additionalProperties: false },
    strict: true
  }
];


export function executeMaestroTool(name, args) {
  if (name === 'analyze_reading_text') return analyzeReadingText(args.text, args.readingLevel);
  if (name === 'create_session_plan') return createSessionPlan(args);
  throw new Error(`Tool not allowed: ${name}`);
}


function outputText(response) {
  return (response?.output || []).filter(item => item.type === 'message')
    .flatMap(item => item.content || []).filter(c => c.type === 'output_text')
    .map(c => c.text).join('\n').trim();
}


export async function runMaestroAgent({ text, profile, identifiers = [], fetchImpl = fetch, env = process.env }) {
  const raw = String(text ?? '').trim();
  if (!raw) throw new Error('النص أو الطلب مطلوب.');
  if (raw.length > MAX_TEXT_CHARS) throw new Error(`النص يتجاوز الحد ${MAX_TEXT_CHARS} حرفًا.`);
  if (!env.OPENAI_API_KEY) throw new Error('AI backend is not configured (OPENAI_API_KEY missing).');
  if (!env.YUSR_AI_MODEL) throw new Error('AI backend is not configured (YUSR_AI_MODEL missing).');
  // IMPORTANT: this currently runs inside the server-side function.
  // It protects the provider boundary, but the raw request has already reached this backend.
  // Do not enable live use until local pre-proxy + minimized payload contract are implemented.
  const proxied = createProxyRequest({ text: raw, profile, identifiers });
  const model = env.YUSR_AI_MODEL;
  const instructions = [
    'You are Yusr Maestro, an educational reading-planning agent assisting a teacher/adult.',
    'Use local tools when text metrics or a session plan are useful. Never diagnose learning disorders.',
    'Do not request personal identifiers, disclose or infer identity, or directly address a child.',
    'Produce a teacher-reviewed proposal, not final child-facing content.',
    'Keep recommendations grounded in the supplied avatar and tool outputs; label uncertainty.',
    'Return concise JSON with keys: proposal, rationale, sessionPlan, reviewFlags. No other keys.'
  ].join('\n');
  let input = [{ role: 'user', content: JSON.stringify(proxied.payload) }];
  let toolSteps = 0;
  for (let round = 0; round <= MAX_TOOL_STEPS; round++) {
    const resp = await fetchImpl('https://api.openai.com/v1/responses', {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${env.OPENAI_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, instructions, input, tools: MAESTRO_TOOLS, tool_choice: 'auto', parallel_tool_calls: false, store: false })
    });
    if (!resp.ok) throw new Error(`AI provider error (${resp.status}).`);
    const data = await resp.json();
    const calls = (data.output || []).filter(item => item.type === 'function_call');
    if (!calls.length) {
      const textOut = outputText(data);
      if (!textOut) throw new Error('AI returned an empty response.');
      const preflight = runSyntheticPreflight(textOut);
      return { proposal: textOut, toolSteps, model, preflight, privacy: 'server-side pseudonymization before provider call; no token map sent to model; this is not local pre-proxy and does not guarantee anonymity' };
    }
    if (round === MAX_TOOL_STEPS) throw new Error('Agent exceeded tool-call limit.');
    input = [...input, ...data.output];
    for (const call of calls) {
      if (++toolSteps > MAX_TOOL_STEPS) throw new Error('Agent exceeded tool-call limit.');
      let result;
      try { result = executeMaestroTool(call.name, JSON.parse(call.arguments || '{}')); }
      catch (e) { result = { error: 'tool rejected', reason: String(e.message).slice(0, 100) }; }
      input.push({ type: 'function_call_output', call_id: call.call_id, output: JSON.stringify(result) });
    }
  }
  throw new Error('Agent did not complete.');
}


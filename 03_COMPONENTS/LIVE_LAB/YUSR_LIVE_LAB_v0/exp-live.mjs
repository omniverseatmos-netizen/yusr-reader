// CLI experiments. E1: agent plans on 3 synthetic avatars. E2 (--tts): one voiced sentence with a preset voice.
// Usage: GEMINI_API_KEY=... node exp-live.mjs [--tts] [--selftest]   (--selftest uses a MOCK provider: plumbing check only, NOT a model result)
import fs from 'node:fs'; import path from 'node:path'; import { MirrorVault } from './mirror-vault.mjs';
import { runGeminiAgent } from './gemini-agent.mjs'; import { callTts, sha256Hex, SYNTHETIC_SCENARIOS, DEFAULT_TEXT_MODEL, DEFAULT_TTS_MODEL, VOICE_STATUS } from './lab-core.mjs';
const args = new Set(process.argv.slice(2)); const mock = args.has('--selftest');
const key = mock ? 'MOCK' : process.env.GEMINI_API_KEY;
if (!key) { console.error('NOT RUN: set GEMINI_API_KEY (or use --selftest for a mock plumbing check).'); process.exit(2); }
const model = process.env.YUSR_AI_MODEL || DEFAULT_TEXT_MODEL, ttsModel = process.env.YUSR_TTS_MODEL || DEFAULT_TTS_MODEL;
const mockTts = { candidates: [{ content: { parts: [{ inlineData: { mimeType: 'audio/L16;rate=24000', data: Buffer.alloc(48000).toString('base64') } }] } }] };
const mockText = { candidates: [{ content: { parts: [{ text: '{"proposal":"MOCK: نشاط قراءة قصير","rationale":"MOCK","sessionPlan":null,"reviewFlags":[]}' }] } }] };
const mockFetch = async (url) => ({ ok: true, json: async () => (url.includes('tts') ? mockTts : mockText) });
const fetchImpl = mock ? mockFetch : fetch;
const dir = path.join('logs', (mock ? 'MOCK-' : '') + new Date().toISOString().replace(/[:.]/g, '-')); fs.mkdirSync(dir, { recursive: true });
const meta = { tool: 'YUSR exp-live v0', mode: mock ? 'MOCK (not a model result)' : 'LIVE', date: new Date().toISOString(), node: process.version, textModel: model, ttsModel, synthetic: true, voiceStatus: VOICE_STATUS };
const out = [];
const envPolicy = { YUSR_AI_TIMEOUT_MS: process.env.YUSR_AI_TIMEOUT_MS, YUSR_AI_RETRY_DELAY_MS: process.env.YUSR_AI_RETRY_DELAY_MS };
for (const s of SYNTHETIC_SCENARIOS) {
  const v = new MirrorVault('teacher'); for (const [k, x] of Object.entries(s.identity)) v.setIdentity(k, x);
  const prep = v.prepareForModel({ profile: s.profile, text: s.text }); if (prep.blocked) throw new Error('blocked ' + s.id);
  const t0 = Date.now();
  try {
    const r = await runGeminiAgent({ payload: prep.payload, fetchImpl, env: { GEMINI_API_KEY: key, YUSR_AI_MODEL: model, ...envPolicy } });
    out.push({ id: 'E1-' + s.id, ok: true, ms: Date.now() - t0, usage: r.usage, payloadSha256: await sha256Hex(JSON.stringify(prep.payload)), replySha256: await sha256Hex(JSON.stringify(r.reply)), preflightPassed: r.preflight.passed, reply: r.reply, teacherView: JSON.parse(v.rehydrate(JSON.stringify(r.reply))), infraRetries: r.infraRetries, instructionsSha256: r.instructionsSha256, outbound: r.outbound });
    if (args.has('--tts') && s.id === 'S1') {
      const a = await callTts({ key, model: ttsModel, text: r.reply.proposal, style: 'اقرأ بالعربية الفصحى ببطء ووضوح وبنبرة هادئة:', voice: 'Kore', fetchImpl });
      fs.writeFileSync(path.join(dir, 'E2_S1.wav'), a.bytes); out.push({ id: 'E2-S1', ok: true, ms: a.ms, usage: a.usage, audioSha256: await sha256Hex(a.bytes), voice: a.voice });
    }
  } catch (e) { out.push({ id: 'E1-' + s.id, ok: false, error: String(e.message).slice(0, 160) }); }
}
fs.writeFileSync(path.join(dir, 'run.json'), JSON.stringify({ meta, results: out }, null, 2));
const sums = []; for (const f of fs.readdirSync(dir)) sums.push(`${await sha256Hex(fs.readFileSync(path.join(dir, f)))}  ${f}`);
fs.writeFileSync(path.join(dir, 'SHA256SUMS.txt'), sums.join('\n') + '\n');
console.log(out.map(o => `${o.id}: ${o.ok ? 'ok' : 'FAIL ' + o.error}`).join('\n') + `\nlogs -> ${dir}  (mode: ${meta.mode})`);
process.exit(out.every(o => o.ok) ? 0 : 1);

import { MirrorVault } from './mirror-vault.mjs';
import { runGeminiAgent } from './gemini-agent.mjs';
import { callTts, makeLogEntry, SYNTHETIC_SCENARIOS, VOICE_STATUS } from './lab-core.mjs';

const $ = id => document.getElementById(id);
const log = [];
let vault = null, prepared = null, reply = null, urls = [];
const show = (id, v) => { $(id).textContent = typeof v === 'string' ? v : JSON.stringify(v, null, 2); };   // textContent only: model output is never parsed as HTML
async function addLog(e) { log.push(await makeLogEntry(e)); show('log', log); $('btnLog').disabled = false; }

$('notice').textContent = 'بيئة تجريبية: نصوص وأسماء اصطناعية فقط. لا تُدخل بيانات حقيقية لأي طفل. لا ضمان خصوصية مطلق: التقنية هنا تخفية هوية بأسماء مستعارة وليست إخفاءً كاملًا.';
$('voiceStatus').textContent = VOICE_STATUS;
for (const s of SYNTHETIC_SCENARIOS) { const o = document.createElement('option'); o.value = s.id; o.textContent = `${s.id} — ${s.label}`; $('scenario').append(o); }

$('btnMirror').onclick = () => {
  const s = SYNTHETIC_SCENARIOS.find(x => x.id === $('scenario').value);
  vault = new MirrorVault('teacher');
  for (const [k, v] of Object.entries(s.identity)) vault.setIdentity(k, v);
  const r = vault.prepareForModel({ profile: s.profile, text: s.text });
  show('real', { identity: s.identity, text: s.text, profile: s.profile });
  if (r.blocked) { prepared = null; show('sent', 'محجوب: ' + r.reason); $('btnAgent').disabled = true; return; }
  prepared = r.payload; show('sent', prepared); $('btnAgent').disabled = false;
};

$('btnAgent').onclick = async () => {
  const key = $('key').value.trim(); if (!key) return show('replyAvatar', 'أدخل المفتاح أولًا.');
  $('btnAgent').disabled = true; show('replyAvatar', '… جارٍ التشغيل'); const t0 = Date.now();
  try {
    const res = await runGeminiAgent({ payload: prepared, env: { GEMINI_API_KEY: key, YUSR_AI_MODEL: $('textModel').value.trim() || undefined } });
    reply = res.reply;
    show('replyAvatar', reply); show('replyTeacher', vault.rehydrate(JSON.stringify(reply, null, 2))); show('preflight', res.preflight); show('outbound', { ...res.outbound, note: 'هذا ما أُرسل من المتصفح فعليًا: أفاتار فقط، بيانات اصطناعية' });
    $('btnTts').disabled = false;
    await addLog({ step: 'agent', model: res.model, ok: true, ms: Date.now() - t0, usage: res.usage, output: JSON.stringify(reply), note: `toolSteps=${res.toolSteps}; infraRetries=${res.infraRetries}; instructionsSha256=${res.instructionsSha256}; requestSha256=${res.outbound.bodySha256}; preflight.passed=${res.preflight.passed}` });
  } catch (e) { show('replyAvatar', 'فشل: ' + String(e.message).slice(0, 160)); await addLog({ step: 'agent', ok: false, ms: Date.now() - t0, note: String(e.message).slice(0, 120) }); }
  $('btnAgent').disabled = false;
};

$('btnTts').onclick = async () => {
  const key = $('key').value.trim(); if (!key || !reply) return;
  $('btnTts').disabled = true;
  try {
    const r = await callTts({ key, model: $('ttsModel').value.trim() || undefined, text: reply.proposal, style: $('style').value, voice: $('voice').value.trim() || 'Kore' });
    urls.forEach(URL.revokeObjectURL); urls = [];
    const url = URL.createObjectURL(new Blob([r.bytes], { type: r.mimeType })); urls.push(url);
    $('player').src = url; $('dl').href = url; $('dl').download = 'yusr-lab.wav'; $('dl').hidden = false;
    await addLog({ step: 'tts', model: r.model, ok: true, ms: r.ms, usage: r.usage, output: r.bytes, note: `voice=${r.voice}; ${VOICE_STATUS}` });
  } catch (e) { await addLog({ step: 'tts', ok: false, note: String(e.message).slice(0, 120) }); }
  $('btnTts').disabled = false;
};

$('btnLog').onclick = () => {
  const blob = new Blob([JSON.stringify({ tool: 'YUSR Judge Lab v0', synthetic: true, entries: log }, null, 2)], { type: 'application/json' });
  const a = $('logLink'); a.href = URL.createObjectURL(blob); a.download = `yusr-lab-run-${Date.now()}.json`; a.hidden = false; a.textContent = 'نزّل السجل'; a.click();
};

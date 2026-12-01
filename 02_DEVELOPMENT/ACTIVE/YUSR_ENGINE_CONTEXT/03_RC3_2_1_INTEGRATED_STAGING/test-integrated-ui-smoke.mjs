import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

class FakeElement {
  constructor(id = '', tagName = 'div') {
    this.id = id; this.tagName = tagName.toUpperCase(); this.children = []; this.listeners = new Map();
    this._value = ''; this.textContent = ''; this.hidden = false; this.disabled = false;
    this.href = ''; this.download = ''; this.checked = false; this.attributes = new Map();
  }
  get value() { return this._value; }
  set value(v) { this._value = String(v ?? ''); }
  replaceChildren(...items) { this.children = [...items]; this._value = ''; }
  append(...items) { for (const item of items) { this.children.push(item); if (this.tagName === 'SELECT' && !this._value && item?.value != null) this._value = String(item.value); } }
  addEventListener(type, fn) { if (!this.listeners.has(type)) this.listeners.set(type, []); this.listeners.get(type).push(fn); }
  async fire(type) { for (const fn of this.listeners.get(type) || []) await fn({ preventDefault() {} }); }
  pause() {}
  removeAttribute(name) { this.attributes.delete(name); if (name === 'src') this.src = ''; if (name === 'href') this.href = ''; }
  setAttribute(name, value) { this.attributes.set(name, String(value)); }
  click() { this.clicked = true; }
}

const root = new URL('.', import.meta.url);
const html = await readFile(new URL('./teacher-agent-live-staging.html', root), 'utf8');
const ids = [...html.matchAll(/\bid="([a-z0-9-]+)"/g)].map(m => m[1]);
const selectIds = new Set(['scenario','age-band','reading-level','skill-need','text-form','goal','progress-band','voice']);
const elements = new Map(ids.map(id => [id, new FakeElement(id, selectIds.has(id) ? 'select' : 'div')]));
const doc = {
  getElementById(id) { if (!elements.has(id)) elements.set(id, new FakeElement(id)); return elements.get(id); },
  createElement(tag) { return new FakeElement('', tag); },
  createTextNode(text) { return { textContent: String(text) }; },
};
globalThis.document = doc;
globalThis.window = { addEventListener() {} };
URL.createObjectURL = () => 'blob:mock-audio';
URL.revokeObjectURL = () => {};
let requests = [];
globalThis.fetch = async (url, init) => {
  const body = JSON.parse(init.body); requests.push({ url: String(url), init, body });
  if (body.generationConfig?.responseModalities?.includes('AUDIO')) {
    return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ inlineData: { data: 'AAAAAAAAAAA=', mimeType: 'audio/L16;codec=pcm;rate=24000' } }] } }] }) };
  }
  const sent = JSON.parse(body.contents[0].parts[0].text);
  const plan = {
    schemaVersion: 'yusr.rc321.plan.v1', status: 'ready_for_teacher_review', goalId: sent.teacherChoices.goalId,
    warmupOptionId: sent.allowedOptions.warmup[0].id,
    guidedOptionId: sent.allowedOptions.guidedReading[0].id,
    reflectionOptionId: sent.allowedOptions.reflection[0].id,
    rationaleCodes: ['skill_alignment', 'level_scaffold', 'text_form_alignment', 'teacher_goal_preserved'], reviewFlagCodes: [],
  };
  return { ok: true, status: 200, json: async () => ({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(plan) }] } }], usageMetadata: { totalTokenCount: 55 } }) };
};

await import(pathToFileURL(new URL('./integrated-ui.mjs', root).pathname).href + `?smoke=${Date.now()}`);
const el = id => elements.get(id);
assert.equal(el('scenario').value, 'S1');
assert.equal(el('age-band').value, '9-10');
assert.equal(el('reading-level').value, 'emergent');
assert.equal(el('skill-need').value, 'letters');
assert.equal(el('text-form').value, 'letter');
assert.equal(el('goal').value, 'obj-letters');

await el('prepare').fire('click');
assert.match(el('preproxy-status').textContent, /PASS — Local Pre-Proxy/);
assert.equal(el('generate').disabled, true, 'live action stays closed until key and consent');
el('api-key').value = 'synthetic-test-key-never-real';
await el('api-key').fire('input');
el('live-consent').checked = true;
await el('live-consent').fire('change');
assert.equal(el('generate').disabled, false);
await el('generate').fire('click');
assert.equal(requests.length, 1);
assert.equal(el('plan').hidden, false);
assert.equal(el('approve').disabled, false);
assert.equal(el('make-audio').disabled, true);
assert.equal(JSON.stringify(requests[0].body).includes('synthetic-test-key-never-real'), false);
await el('approve').fire('click');
assert.equal(el('make-audio').disabled, false);
await el('make-audio').fire('click');
assert.equal(requests.length, 2);
assert.equal(el('player').hidden, false);
assert.equal(el('make-audio').disabled, true, 'one TTS attempt per plan');
assert.equal(el('log').textContent.includes('synthetic-test-key-never-real'), false);

// Switch to S3 and verify the full canonical library filters to a valid connected/decoding path.
el('scenario').value = 'S3';
await el('scenario').fire('change');
assert.equal(el('reading-level').value, 'connected');
assert.equal(el('skill-need').value, 'decoding');
assert.equal(el('text-form').value, 'multisyllabic');
assert.equal(el('generate').disabled, true, 'scenario/context change invalidates previous payload and approval');
console.log('Integrated UI smoke: PASS — full canonical cascading controls, explicit live consent, mock model, teacher approval, one audio preview, and invalidation on scenario change');

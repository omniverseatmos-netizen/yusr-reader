import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

class FakeElement {
  constructor(id = '', tagName = 'div') {
    this.id = id; this.tagName = tagName.toUpperCase(); this.children = []; this.listeners = new Map();
    this._value = ''; this.textContent = ''; this.hidden = false; this.disabled = false; this.checked = false;
    this.attributes = new Map(); this.src = ''; this.href = ''; this.download = '';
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
const selects = new Set(['scenario','age-band','reading-level','skill-need','text-form','goal','progress-band','voice']);
const elements = new Map(ids.map(id => [id, new FakeElement(id, selects.has(id) ? 'select' : 'div')]));
const doc = {
  getElementById(id) { if (!elements.has(id)) elements.set(id, new FakeElement(id)); return elements.get(id); },
  createElement(tag) { return new FakeElement('', tag); },
  createTextNode(text) { return { textContent: String(text) }; },
};
globalThis.document = doc;
globalThis.window = { addEventListener() {} };
URL.createObjectURL = () => 'blob:synthetic-audio';
URL.revokeObjectURL = () => {};
let calls = 0;
const fakeApiKey = 'synthetic-test-key-never-real';
globalThis.fetch = async () => {
  calls++;
  return new Response(JSON.stringify({ error: { code: 503, status: 'UNAVAILABLE', message: 'synthetic temporary overload; never a real provider response' } }), {
    status: 503,
    headers: { 'content-type': 'application/json', 'retry-after': '0', 'x-goog-request-id': 'synthetic-request-503' },
  });
};

await import(pathToFileURL(new URL('./integrated-ui.mjs', root).pathname).href + '?provider-error-test=rc322');
const el = id => elements.get(id);
el('api-key').value = fakeApiKey;
el('live-consent').checked = true;
await el('prepare').fire('click');
assert.match(el('preproxy-status').textContent, /PASS — Local Pre-Proxy/u);
await el('generate').fire('click');
assert.equal(calls, 3, 'live staging performs at most two retries (three total attempts)');
assert.match(el('agent-status').textContent, /HTTP 503/u);
assert.match(el('agent-status').textContent, /عدد المحاولات: 3/u);
assert.equal(el('approve').disabled, true);
assert.equal(el('make-audio').disabled, true);
const log = el('log').textContent;
assert.match(log, /"httpStatus": 503/u);
assert.match(log, /"providerStatus": "UNAVAILABLE"/u);
assert.match(log, /"requestId": "synthetic-request-503"/u);
assert.match(log, /"attempts": 3/u);
assert.match(log, /gemini_http_503/u);
assert.doesNotMatch(log, new RegExp(fakeApiKey));
assert.doesNotMatch(log, /synthetic temporary overload/u, 'provider free text is not copied to the diagnostic log');
console.log('Integrated UI provider-error test: PASS — 503 retry exhaustion, clear UI status, structured redacted diagnostics, no approval or TTS.');


// A 200 response rejected by the local output gate is not a provider-connection failure.
let invalidResponseCalls = 0;
globalThis.fetch = async (_url, init) => {
  invalidResponseCalls++;
  const sent = JSON.parse(JSON.parse(init.body).contents[0].parts[0].text);
  const invalidReadyPlan = {
    schemaVersion: 'yusr.rc321.plan.v1', status: 'ready_for_teacher_review', goalId: sent.teacherChoices.goalId,
    warmupOptionId: sent.allowedOptions.warmup[0].id,
    guidedOptionId: sent.allowedOptions.guidedReading[0].id,
    reflectionOptionId: sent.allowedOptions.reflection[0].id,
    rationaleCodes: ['skill_alignment', 'teacher_goal_preserved'],
    reviewFlagCodes: ['context_may_be_insufficient'],
  };
  return new Response(JSON.stringify({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(invalidReadyPlan) }] } }] }), {
    status: 200, headers: { 'content-type': 'application/json', 'x-goog-request-id': 'synthetic-validation-ui-200' },
  });
};
await el('generate').fire('click');
assert.equal(invalidResponseCalls, 1);
assert.match(el('agent-status').textContent, /استلمنا رد Google \(HTTP 200\)/u);
assert.doesNotMatch(el('agent-status').textContent, /تعذر اتصال Gemini/u);
assert.equal(el('approve').disabled, true, 'a rejected output cannot be approved');
assert.equal(el('make-audio').disabled, true, 'a rejected output cannot unlock TTS');
assert.equal(el('plan').hidden, true, 'rejected plan must not be rendered');
const validationLog = el('log').textContent;
assert.match(validationLog, /"phase": "response_validation"/u);
assert.match(validationLog, /"httpStatus": 200/u);
assert.match(validationLog, /"code": "local_output_gate_blocked"/u);
assert.match(validationLog, /ready_status_conflicts_with_review_flags/u);
assert.match(validationLog, /synthetic-validation-ui-200/u);
assert.doesNotMatch(validationLog, new RegExp(fakeApiKey));
console.log('Integrated UI response-validation test: PASS — HTTP 200 and local rejection are reported separately from provider/network failures.');

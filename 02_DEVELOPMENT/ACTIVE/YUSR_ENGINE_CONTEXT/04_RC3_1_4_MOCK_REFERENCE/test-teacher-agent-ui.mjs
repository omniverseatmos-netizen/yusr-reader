import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

class FakeElement {
  constructor(id = '', tagName = 'div') {
    this.id = id; this.tagName = tagName.toUpperCase(); this.children = []; this.listeners = new Map();
    this._value = ''; this.textContent = ''; this.hidden = false; this.disabled = false; this.checked = false;
    this.className = ''; this.href = ''; this.target = ''; this.rel = ''; this.placeholder = ''; this.focused = false;
  }
  get value() { return this._value; }
  set value(v) { this._value = String(v ?? ''); }
  replaceChildren(...items) {
    this.children = [...items];
    if (this.tagName === 'SELECT') this._value = this.children.find(x => x?.value != null)?.value ?? '';
  }
  append(...items) {
    for (const item of items) {
      this.children.push(item);
      if (this.tagName === 'SELECT' && !this._value && item?.value != null) this._value = String(item.value);
    }
  }
  addEventListener(type, fn) { if (!this.listeners.has(type)) this.listeners.set(type, []); this.listeners.get(type).push(fn); }
  async fire(type) { for (const fn of this.listeners.get(type) || []) await fn({ preventDefault() {} }); }
  scrollIntoView() { this.scrolled = true; }
  focus() { this.focused = true; }
}

const root = new URL('.', import.meta.url);
const html = await readFile(new URL('./teacher-agent-staging.html', root), 'utf8');
const ids = [...html.matchAll(/\bid="([a-z0-9-]+)"/g)].map(m => m[1]);
const selectIds = new Set(['avatar','age-band','reading-level','skill-need','text-form','goal-preset','edit-objective-choice','edit-warmup-choice','edit-guided-choice','edit-reflection-choice']);
const elements = new Map(ids.map(id => [id, new FakeElement(id, selectIds.has(id) ? 'select' : 'div')]));
const doc = {
  getElementById(id) { if (!elements.has(id)) elements.set(id, new FakeElement(id)); return elements.get(id); },
  createElement(tag) { return new FakeElement('', tag); },
  createTextNode(text) { return { textContent: String(text) }; },
};
globalThis.document = doc;
const el = id => elements.get(id);
el('avatar').value = 'low-confidence-reader'; // HTML's first native option
el('text').value = 'صباح صافٍ. صديق صغير.'; // synthetic default from the page

await import(pathToFileURL(new URL('./teacher-agent-ui.mjs', root).pathname).href + '?ui-test=rc322');
assert.equal(el('avatar').value, 'low-confidence-reader');
assert.equal(el('run').disabled, false);

// An unfilled "Other" stage must stop before creating an audit record.
el('edit-warmup-choice').value = '__other';
await el('edit-warmup-choice').fire('change');
assert.equal(el('edit-warmup').value, '', 'switching to Other must not silently carry a canned instruction');
await el('run').fire('click');
assert.equal(el('status').textContent.includes('تعليمات التمهيد فارغة'), true);
assert.equal(el('edit-warmup').focused, true);
assert.equal(el('audit-out').textContent.includes('proposal_generated'), false);

// Select the older-reader profile and produce a deterministic synthetic proposal.
el('avatar').value = 'older-struggling-reader';
await el('avatar').fire('change');
assert.equal(el('text-form').value, 'multisyllabic');
await el('run').fire('click');
assert.equal(el('proposal-summary').hidden, false);
assert.match(el('audit-out').textContent, /proposal_configured_from_library/u, 'automatic library binding has its own audit event');
assert.equal(el('summary-objective').textContent, el('goal').value, 'the approved plan must preserve the teacher-selected goal');
assert.equal(el('edit-objective-note').hidden, true, 'a catalog-matched objective must not be marked as custom');
el('edit-objective-choice').value = '__other';
await el('edit-objective-choice').fire('change');
assert.equal(el('edit-objective-note').hidden, false, 'a free-form objective must be clearly distinguished from the original library selection');
assert.equal(el('text-fit-review').hidden, false);
assert.equal(el('confirm-text-fit').disabled, false);
assert.equal(el('approve').disabled, true, 'manual text-fit confirmation is required for a multisyllabic form');
assert.match(el('text-fit-message').textContent, /لا يحلل المقاطع العربية/u);

// Editing to Other clears the inherited canned instruction and blocks revision before audit.
const auditCountBeforeEdit = JSON.parse(el('audit-out').textContent).length;
el('edit-guided-choice').value = '__other';
await el('edit-guided-choice').fire('change');
assert.equal(el('edit-guided').value, '');
await el('revise').fire('click');
assert.match(el('status').textContent, /تعليمات القراءة الموجهة فارغة/u);
assert.equal(JSON.parse(el('audit-out').textContent).length, auditCountBeforeEdit, 'invalid draft must not create a revision event');
el('edit-guided').value = 'قراءة الكلمات المستهدفة بهدوء مع نموذج المعلم.';
await el('revise').fire('click');
assert.equal(el('summary-guided').textContent, 'قراءة الكلمات المستهدفة بهدوء مع نموذج المعلم.');
assert.equal(el('approve').disabled, true, 'edited plan must require fresh suitability confirmation');

// Confirmation is recorded without text, enables approval, and is reversible in UI state.
el('confirm-text-fit').checked = true;
await el('confirm-text-fit').fire('change');
assert.equal(el('approve').disabled, false);
assert.match(el('audit-out').textContent, /teacher_confirmed_text_suitability/u);
assert.doesNotMatch(el('audit-out').textContent, /صباح صافٍ|صديق صغير/u);
el('confirm-text-fit').checked = false;
await el('confirm-text-fit').fire('change');
assert.equal(el('approve').disabled, true);
el('confirm-text-fit').checked = true;
await el('confirm-text-fit').fire('change');
assert.equal((el('audit-out').textContent.match(/teacher_confirmed_text_suitability/g) || []).length, 1, 'confirmation event is written once per plan');

await el('approve').fire('click');
assert.match(el('status').textContent, /اعتمد المعلم المقترح للمعاينة فقط/u);
assert.equal(el('approve').disabled, true);
assert.equal(el('audit-status').textContent.includes('سلسلة السجل سليمة'), true);

// Changing context ends the prior plan and invalidates the old confirmation.
el('avatar').value = 'letter-confusion';
await el('avatar').fire('change');
assert.equal(el('proposal-summary').hidden, true);
assert.equal(el('confirm-text-fit').checked, false);
assert.equal(el('confirm-text-fit').disabled, true);

// UI selections are authoritative for the displayed Preflight profile; the old
// static avatar defaults must not silently override the teacher's age/level.
el('age-band').value = '6-8'; await el('age-band').fire('change');
el('reading-level').value = 'emergent'; await el('reading-level').fire('change');
el('skill-need').value = 'letters'; await el('skill-need').fire('change');
el('text-form').value = 'letter'; await el('text-form').fire('change');
await el('run').fire('click');
const currentOutput = JSON.parse(el('out').textContent);
assert.equal(currentOutput.preflight.scenarios[0].profile.ageBand, '6-8');
assert.equal(currentOutput.preflight.scenarios[0].profile.readingLevel, 'emergent');
assert.deepEqual(currentOutput.preflight.scenarios[0].profile.skillTags, ['letter discrimination']);
console.log('RC3.1.4 Mock UI test: PASS — pre-run guard, audited review/approval, context invalidation and teacher-context/Preflight alignment.');

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

class FakeElement {
  constructor(id = '', tagName = 'div') { this.id=id; this.tagName=tagName.toUpperCase(); this.children=[]; this.listeners=new Map(); this._value=''; this.textContent=''; this.hidden=false; this.disabled=false; this.checked=false; }
  get value(){return this._value;} set value(v){this._value=String(v??'');}
  replaceChildren(...items){this.children=[...items]; this._value='';}
  append(...items){for(const item of items){this.children.push(item); if(this.tagName==='SELECT'&&!this._value&&item?.value!=null)this._value=String(item.value);}}
  addEventListener(type,fn){if(!this.listeners.has(type))this.listeners.set(type,[]);this.listeners.get(type).push(fn);}
  async fire(type){for(const fn of this.listeners.get(type)||[])await fn({preventDefault(){}});}
  pause(){} removeAttribute(){} setAttribute(){} click(){this.clicked=true;}
}
const root=new URL('.',import.meta.url);
const html=await readFile(new URL('./teacher-agent-live-staging.html',root),'utf8');
const ids=[...html.matchAll(/\bid="([a-z0-9-]+)"/g)].map(m=>m[1]);
const selects=new Set(['scenario','age-band','reading-level','skill-need','text-form','goal','progress-band','voice']);
const elements=new Map(ids.map(id=>[id,new FakeElement(id,selects.has(id)?'select':'div')]));
globalThis.document={getElementById(id){if(!elements.has(id))elements.set(id,new FakeElement(id));return elements.get(id);},createElement(tag){return new FakeElement('',tag);},createTextNode(text){return {textContent:String(text)};}};
globalThis.window={addEventListener(){}};
const el=id=>elements.get(id); let calls=0;
globalThis.fetch=async()=>{calls++; if(calls<=2) return new Response(JSON.stringify({error:{code:503,status:'UNAVAILABLE',message:'synthetic temporary overload'}}),{status:503,headers:{'content-type':'application/json','retry-after':'0','x-goog-request-id':`timeout-test-${calls}`}}); const error=new Error('synthetic timeout'); error.name='AbortError'; throw error;};
await import(pathToFileURL(new URL('./integrated-ui.mjs',root).pathname).href+'?timeout-after-503-test=rc3222');
el('api-key').value='synthetic-test-key-never-real'; el('live-consent').checked=true;
await el('prepare').fire('click');
await el('generate').fire('click');
assert.equal(calls,3);
assert.match(el('agent-status').textContent,/انتهت مهلة المحاولة الأخيرة/u);
assert.match(el('agent-status').textContent,/آخر استجابة HTTP من Google كانت 503/u);
assert.equal(el('approve').disabled,true); assert.equal(el('make-audio').disabled,true);
const log=el('log').textContent;
assert.match(log,/"lastHttpStatus": 503/u);
assert.match(log,/"terminalFailure": "timeout"/u);
assert.match(log,/provider_timeout_after_http_503/u);
assert.match(log,/"attempts": 3/u);
assert.doesNotMatch(log,/synthetic-test-key-never-real/u);
console.log('Integrated UI timeout-after-503 test: PASS — clear composite diagnosis, last HTTP status preserved, bounded attempts, no approval/TTS, API key absent from logs.');

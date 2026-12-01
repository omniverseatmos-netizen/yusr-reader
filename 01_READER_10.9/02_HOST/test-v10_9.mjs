import fs from 'node:fs'; import vm from 'node:vm'; import assert from 'node:assert/strict'; import crypto from 'node:crypto';
const h=fs.readFileSync(process.argv[2]||'index.html','utf8');
const sc=[...h.matchAll(/<script(?![^>]*json)[^>]*>([\s\S]*?)<\/script>/g)].map(m=>m[1]);
let pass=0; const T=(n,f)=>{try{f();pass++;}catch(e){console.log('✗',n,'\n  ',e.message.split('\n')[0]);process.exitCode=1}};
sc.forEach((s,i)=>new vm.Script(s));
const ctx={window:{}};vm.runInNewContext(sc[0],ctx);const YA=ctx.window.YusrAssess;
const C=(a,b,o)=>YA.classifyWordError(a,b,o);
// regression: the demo + previously-correct classes
T('visual',()=>{assert.equal(C('بنات','تنات').type,'VISUAL_SUB');assert.equal(C('ثمرة','تمرة').type,'VISUAL_SUB')});
T('phonetic',()=>{assert.equal(C('ضفدع','ظفدع').type,'PHONETIC_SUB');assert.equal(C('غراب','قراب').type,'PHONETIC_SUB');assert.equal(C('كتاب','قتاب').type,'PHONETIC_SUB')});
T('taa-haa no pause',()=>assert.equal(C('مدرسة','مدرسه').type,'TAA_HAA'));
T('pausal taa',()=>assert.equal(C('مَدْرَسَةٌ.','مدرسه',{atPause:true}).pausal,true));
T('pausal tanween',()=>assert.equal(C('مُبَكِّراً','مبكر').pausal,true));
T('article',()=>assert.equal(C('الكتاب','كتاب').type,'ARTICLE'));
T('hamza/alef-maqsura',()=>{assert.equal(C('أخ','اخ').type,'HAMZA');assert.equal(C('على','علي').type,'ALEF_MAQSURA')});
T('omission',()=>assert.equal(C('كتاب','').type,'OMISSION'));
// affix positives
for(const [a,b] of [['مدرستي','مدرسة'],['يلعبون','يلعب'],['بالكرة','الكرة'],['والبيت','البيت'],['معلمين','معلم']]) T('affix '+a,()=>assert.equal(C(a,b).type,'MORPH_AFFIX'));
// false-positive traps (root-letter loss must NOT be affix)
for(const [a,b] of [['بستان','ستان'],['فراشة','راشة'],['لطيفة','طيفة'],['كريمة','ريمة'],['وسادة','سادة'],['ولد','لد'],['فلاحين','لاحين']]) T('trap '+a,()=>assert.notEqual(C(a,b).type,'MORPH_AFFIX'));
T('trap alsu',()=>assert.notEqual(C('الله','لله').type,'MORPH_AFFIX'));
// transpose
T('transpose',()=>{assert.equal(C('ملعب','معلب').type,'TRANSPOSE');assert.equal(C('ملعقة','معلقه').type,'TRANSPOSE')});
// session w/ rawTokens: mid-text pause with punctuation, no false error
const s=YA.analyzeSession({text:'هذه حديقة جميلة اشتريت خبزا',rawTokens:['هَذِهِ','حَدِيقَةٌ','جَمِيلَةٌ.','اشْتَرَيْتُ','خُبْزاً'],marks:[{i:2,said:'جميله'},{i:4,said:'خبز'}],seconds:30});
T('session pausal',()=>{assert.equal(s.wordErrors,0);assert.equal(s.pausalCount,2)});
const s2=YA.analyzeSession({text:'هذه حديقة جميلة اشتريت خبزا',marks:[{i:2,said:'جميله'}],seconds:30});
T('without raw tokens mid-text → error (documents old failure mode)',()=>assert.equal(s2.wordErrors,1));
// teacher flag
const s3=YA.analyzeSession({text:'ذهبت إلى المدرسة صباحا',marks:[{i:2,said:'المدرسه',atPause:true}],seconds:30});
T('atPause flag',()=>assert.equal(s3.pausalCount,1));
// chips
T('chips',()=>{const c=YA.suggestMiscues('ضِفْدَعٌ');assert(c.some(x=>x.said==='ظفدع'),JSON.stringify(c));
  const d=YA.suggestMiscues('شَجَرَةٌ');assert(d.some(x=>x.pausal&&x.said==='شجره'));
  for(const w of ['ضفدع','مدرسة','الكتاب','قمر','بنات']) for(const ch of YA.suggestMiscues(w)){const r=C(w,ch.said,{atPause:ch.pausal});assert(r&&r.type!=='UNSPECIFIED',w+'→'+ch.said)}});
// report shows pausal
T('report',()=>assert(YA.renderReportBody([s]).includes('وقف قرائي')));
// library
const lib=JSON.parse(h.match(/id="yusr-lib"[^>]*>([\s\S]*?)<\/script>/)[1]);
T('lib 54',()=>assert.equal(lib.length,54));
for(const it of lib.filter(x=>x.draft)){T('draft cov '+it.id,()=>{const f=YA.coverageFailures(it.text,{letters:it.pattern.split(' '),minDistinct:3,minPositions:2});assert.equal(f.length,0,JSON.stringify(f))});}
T('no min-before-al',()=>assert(!lib.some(x=>/مِنْ ا?ل/.test(x.text)||/مِنْ الْ/.test(x.text))));
// CSP
const hs=sc.map(e=>"'sha256-"+crypto.createHash('sha256').update(e,'utf8').digest('base64')+"'");
T('csp',()=>{const m=h.match(/script-src ([^;"]+)/)[1];assert.equal(m,hs.join(' '));assert(!/unsafe-inline/.test(m))});
T('fonts12',()=>assert.equal((h.match(/@font-face/g)||[]).length,12));
// v10.6 additions
const c2=(a,b,o)=>YA.classifyWordError(a,b,o);
T('v10.9 title',()=>assert(/10\.9/.test(h)&&!/v10\.8/.test(h)));
T('cal key bumped',()=>assert(h.includes('cmc_v6_cal3')));
T('no -260 hack',()=>assert(!h.includes('- 260)')));
T('letterCount present',()=>assert(h.includes('const letterCount')));
T('footer present',()=>assert(h.includes('المنهجية والخصوصية')));
T('stem protects الله',()=>assert.notEqual(c2('الله','لله').type,'MORPH_AFFIX'));
console.log('v10.6 extra checks done');
T('lib-level filter',()=>assert(h.includes('id="lib-level"')&&h.includes('const fill')));
const SY=(()=>{const c={window:{}};vm.runInNewContext(sc[2],c);return c.window.YusrSyl.syl})();
const sh=w=>{const r=SY(w);return r&&r.map(s=>s.shape).join(' ')};
T('syl كتاب',()=>assert.equal(sh('كِتَاب'),'CV CVVC'));
T('syl معلم (شدّة)',()=>assert.equal(sh('مُعَلِّمٌ'),'CV CVC CV CVC'));
T('syl الشمس',()=>assert.equal(sh('الشَّمْسُ'),'VC CVC CV'));
T('syl تنوين',()=>assert.equal(sh('كِتَابًا'),'CV CVV CVC'));
T('syl بلا تشكيل → null',()=>assert.equal(SY('كتاب'),null));
T('tabs script present',()=>assert(h.includes('id="syl-sec"')&&h.includes('warm-sec')&&h.includes('chk-sec')));
T('bfcache reset keeps selected-sample rollback aligned',()=>{const m=h.match(/function resetTransientText\(\)\{([\s\S]*?)\n \}/);assert(m);assert.match(m[1],/prevSample\s*=\s*"0"/);assert.match(m[1],/sample\.value\s*=\s*"0"/)});
T('custom reading text is excluded from saved preferences',()=>{assert.match(h,/const \{\s*text,\s*mark,\s*\.\.\.prefs\s*\}\s*=\s*S/);assert.match(h,/k === "text" \|\| k === "mark"/)});
T('p=0.75 معنون بصدق',()=>assert(h.includes('غير دال إحصائيًا، p = 0.75')));
console.log(pass + ' passed across all v10.9 regression checks');

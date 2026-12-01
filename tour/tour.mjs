import { STEPS, AUDIO_DIR, DISCLOSURE } from './tour-data.mjs';

const $ = id => document.getElementById(id);
const players = new Map();
const rateNow = () => Number($('rate').value);
function playerFor(i) {
  if (i < 0 || i >= STEPS.length) return null;
  if (!players.has(i)) { const a = new Audio(); a.preload = 'auto'; a.src = `${AUDIO_DIR}${STEPS[i].id}.wav`; a.addEventListener('ended', () => onEnded(i)); a.addEventListener('error', () => onError(i)); players.set(i, a); }
  return players.get(i);
}
let audio = null;
let index = 0;
let started = false;

const link = step => (step.link ? `./${step.link.replace(/^\.\//, '')}` : null);
const fromHash = () => { const i = STEPS.findIndex(s => '#' + s.id === location.hash); return i >= 0 ? i : 0; };

function setStatus(msg, warn = false) { $('status').textContent = msg; $('status').className = warn ? 'warn' : ''; }

function renderSteps() {
  const nav = $('steps'); nav.textContent = '';
  STEPS.forEach((s, i) => {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = `${i + 1}. ${s.title}`;
    b.addEventListener('click', () => go(i, started));
    nav.append(b);
  });
}

function show(i) {
  index = Math.max(0, Math.min(STEPS.length - 1, i));
  const s = STEPS[index];
  $('stepTitle').textContent = s.title;
  $('pos').textContent = `الخطوة ${index + 1} من ${STEPS.length}`;
  $('text').textContent = s.text;
  const ul = $('tryList'); ul.textContent = '';
  (s.tryIt || []).forEach(t => { const li = document.createElement('li'); li.textContent = t; ul.append(li); });
  togglePanel('tx', false);
  const frame = $('frame'), reading = $('reading'), open = $('openFull');
  const href = link(s);
  if (href) {
    reading.style.display = 'none'; frame.hidden = false;
    if (frame.getAttribute('src') !== href) frame.setAttribute('src', href);
    open.hidden = false; open.href = href; open.textContent = `افتح «${s.linkLabel || 'الصفحة'}» في تبويب كامل`;
  } else {
    frame.hidden = true; frame.removeAttribute('src'); open.hidden = true;
    reading.style.display = 'block'; reading.textContent = s.text;
  }
  [...$('steps').children].forEach((b, k) => { if (k === index) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current'); });
  $('prev').disabled = index === 0; $('next').disabled = index === STEPS.length - 1;
  history.replaceState(null, '', '#' + s.id);
  audio = playerFor(index); audio.currentTime = 0; audio.defaultPlaybackRate = audio.playbackRate = rateNow();
  playerFor(index + 1); // تحميل الخطوة التالية مسبقًا حتى لا تظهر فواصل
  $('play').textContent = started ? 'تشغيل' : 'ابدأ الجولة';
}

async function play() {
  started = true;
  try { await audio.play(); setStatus('جارٍ التشغيل…'); $('play').textContent = 'إيقاف مؤقت'; }
  catch { setStatus('تعذّر التشغيل التلقائي. اضغط «تشغيل».', true); $('play').textContent = 'تشغيل'; }
}

function go(i, thenPlay) { if (audio) audio.pause(); show(i); if (thenPlay) play(); else setStatus(''); }

$('play').addEventListener('click', () => { if (!started || audio.paused) play(); else { audio.pause(); $('play').textContent = 'تشغيل'; setStatus('متوقف مؤقتًا'); } });
$('prev').addEventListener('click', () => go(index - 1, started));
$('next').addEventListener('click', () => go(index + 1, started));
$('rate').addEventListener('change', () => { players.forEach(a => { a.defaultPlaybackRate = a.playbackRate = rateNow(); }); });
function onEnded(i) {
  if (i !== index) return;
  if ($('auto').checked && index < STEPS.length - 1) go(index + 1, true);
  else { $('play').textContent = 'تشغيل'; setStatus(index === STEPS.length - 1 ? 'انتهت الجولة. يمكنك العودة لأي خطوة.' : 'انتهت هذه الخطوة. اضغط «التالي».'); }
}
function onError(i) { if (i !== index) return; $('play').textContent = 'تشغيل'; setStatus('الملف الصوتي لهذه الخطوة غير متوفر. اقرأ النص المكتوب (زر «النص»).', true); togglePanel('tx', true); }

function togglePanel(which, force) {
  const panel = $('panel'), tx = $('pTx'), tr = $('pTry');
  const cur = !panel.hidden && !tx.hidden ? 'tx' : (!panel.hidden && !tr.hidden ? 'try' : null);
  const target = which === 'try' ? 'try' : 'tx';
  const open = force === undefined ? cur !== target : force;
  panel.hidden = !open; tx.hidden = !(open && target === 'tx'); tr.hidden = !(open && target === 'try');
  $('btnTx').setAttribute('aria-expanded', String(open && target === 'tx')); $('btnTry').setAttribute('aria-expanded', String(open && target === 'try'));
}
$('btnTx').addEventListener('click', () => togglePanel('tx'));
$('btnTry').addEventListener('click', () => togglePanel('try'));
window.addEventListener('hashchange', () => go(fromHash(), false));

$('disclosure').textContent = DISCLOSURE;
renderSteps();
show(fromHash());

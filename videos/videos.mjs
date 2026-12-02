// إبقاء هذا الكشف التدريجي للتوافق مع نسخ أقدم؛ النسخة الحالية تعرض الرابطين مباشرة.
const link = document.getElementById('full-link');
const href = link ? link.getAttribute('href') || '' : '';
if (/^https:\/\//.test(href)) {
  const full = document.getElementById('full');
  const item = document.getElementById('level-full');
  if (full) full.hidden = false;
  if (item) item.hidden = false;
}

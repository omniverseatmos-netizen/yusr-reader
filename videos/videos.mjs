// لا يظهر الفيديو الكامل أو بندُه إلا بعد استبدال FULL_VIDEO_URL برابط HTTPS عام.
const link = document.getElementById('full-link');
const href = link ? link.getAttribute('href') || '' : '';
if (/^https:\/\//.test(href)) {
  const full = document.getElementById('full');
  const item = document.getElementById('level-full');
  if (full) full.hidden = false;
  if (item) item.hidden = false;
}

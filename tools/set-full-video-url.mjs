import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
const root = process.env.YUSR_SITE_ROOT ? path.resolve(process.env.YUSR_SITE_ROOT) : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const url = (process.argv[2] || '').trim();
if (!/^https:\/\/[^\s"'<>]{8,480}$/.test(url)) { console.error('رابط غير صالح: يجب أن يبدأ بـ https:// بلا مسافات.'); process.exit(2); }
const file = path.join(root, 'videos.html');
const html = fs.readFileSync(file, 'utf8');
const re = /(<a id="full-link"[^>]*\bhref=")[^"]*(")/;
if (!re.test(html)) { console.error('لم أجد عنصر full-link في videos.html'); process.exit(3); }
fs.writeFileSync(file, html.replace(re, (_, a, b) => a + url.replace(/&/g, '&amp;') + b));
const walk = (d, out=[]) => { for (const e of fs.readdirSync(d,{withFileTypes:true})) { if (e.name === '.git' || e.name === 'node_modules') continue; const p=path.join(d,e.name); e.isDirectory()?walk(p,out):out.push(p); } return out; };
const rel = p => path.relative(root,p).split(path.sep).join('/');
const sum = walk(root).filter(p => rel(p) !== 'SHA256SUMS.txt').map(rel).sort().map(r => `${crypto.createHash('sha256').update(fs.readFileSync(path.join(root,r))).digest('hex')}  ${r}`);
fs.writeFileSync(path.join(root,'SHA256SUMS.txt'), sum.join('\n')+'\n');
console.log(`تم تحديث الرابط وتجديد SHA256SUMS.txt (${sum.length} ملفًا).`);

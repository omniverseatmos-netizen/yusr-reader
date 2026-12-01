// Local static server for the Judge Lab (127.0.0.1 only). Usage: node serve.mjs  ->  http://127.0.0.1:8787/judge-lab.html
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const root = path.dirname(fileURLToPath(import.meta.url));
const types = { '.html': 'text/html; charset=utf-8', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
http.createServer((req, res) => {
  const p = path.normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^([/\\])+/, '') || 'judge-lab.html';
  const f = path.join(root, p);
  if (!f.startsWith(root + path.sep) || !types[path.extname(f)] || /(^|[/\\])(test-|exp-|netlify)/.test(p) || !fs.existsSync(f)) { res.writeHead(404); return res.end('not found'); }
  res.writeHead(200, { 'Content-Type': types[path.extname(f)], 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }); fs.createReadStream(f).pipe(res);
}).listen(8787, '127.0.0.1', () => console.log('Judge Lab: http://127.0.0.1:8787/judge-lab.html'));

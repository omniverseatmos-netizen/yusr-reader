import { runGeminiAgent } from '../../gemini-agent.mjs';
const MAX_BODY_BYTES = 6000;
const json = (statusCode, body, origin = '') => ({ statusCode, body: statusCode === 204 ? '' : JSON.stringify(body), headers: {
  'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
  ...(origin ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type' } : {}) } });
// Fail closed. Origin/CORS is NOT authentication: add real teacher auth + rate limit before any real use.
export async function handler(event) {
  const allowed = (process.env.YUSR_ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
  const origin = event.headers?.origin || event.headers?.Origin || '';
  if (process.env.YUSR_MAESTRO_ENABLED !== '1' || !allowed.length) return json(503, { error: 'maestro_disabled' });
  if (!allowed.includes(origin)) return json(403, { error: 'origin_not_allowed' });
  if (event.httpMethod === 'OPTIONS') return json(204, {}, origin);
  if (event.httpMethod !== 'POST') return json(405, { error: 'method_not_allowed' }, origin);
  const body = event.body || '';
  if (Buffer.byteLength(body, 'utf8') > MAX_BODY_BYTES) return json(413, { error: 'payload_too_large' }, origin);
  let payload; try { payload = JSON.parse(body); } catch { return json(400, { error: 'invalid_json' }, origin); }
  try { return json(200, { ok: true, result: await runGeminiAgent({ payload }) }, origin); }
  catch (e) { const m = String(e.message); return json(m.startsWith('payload rejected') ? 422 : m.includes('not configured') ? 503 : 502, { ok: false, error: m.slice(0, 120) }, origin); }
}

/**
 * Yusr Mirror Vault (runs ON-DEVICE only). One vault per role (teacher / parent), each sealed with its own PIN.
 * Real identities live only here. The model only ever sees the avatar "mirror": stable tokens + functional data.
 * This is pseudonymization, not anonymization.
 */
import { toAsciiDigits, pseudonymize } from './PrivacyAvatarProxy.mjs';

const KIND_TO_CATEGORY = { name: 'PERSON', guardianName: 'PERSON', phone: 'PHONE', email: 'EMAIL', school: 'LOCATION', address: 'LOCATION', nationalId: 'ID_NUMBER' };
// Functional fields are mirrored as-is (age in years, difficulties, progress...) but still scrubbed for stray identifiers.
const MIRROR_FIELDS = ['ageYears', 'readingLevel', 'skillTags', 'difficulties', 'progress', 'goal', 'language', 'sessionSummary'];
const hex = n => [...crypto.getRandomValues(new Uint8Array(n))].map(b => b.toString(16).padStart(2, '0')).join('');
const D = '[\\u064B-\\u0652\\u0640]*';
function looseRegex(v) {
  const body = [...String(v).replace(/[\u064B-\u0652\u0640]/g, '')].map(c => /[أإآا]/.test(c) ? '[أإآا]' : c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join(D);
  return new RegExp(body, 'giu');
}

export class MirrorVault {
  constructor(role, data) {
    if (!['teacher', 'parent'].includes(role)) throw new Error('role must be teacher or parent');
    this.role = role;
    this.data = data || { avatarId: 'AV-' + hex(4), identities: {}, tokens: {}, counters: {} };
  }
  /** Each typed field is created on the real side and gets its mirror token on the avatar side. */
  setIdentity(kind, value) {
    const category = KIND_TO_CATEGORY[kind];
    const v = String(value ?? '').trim();
    if (!category) throw new Error('unknown identity field: ' + kind);
    if (v.length < 2) throw new Error('value too short');
    const old = this.data.identities[kind];
    if (old) { old.value = v; this.data.tokens[old.token] = v; return old.token; } // same token => avatar continuity
    const n = (this.data.counters[category] = (this.data.counters[category] || 0) + 1);
    const token = `[${category}_${n}]`;
    this.data.identities[kind] = { value: v, token };
    this.data.tokens[token] = v;
    return token;
  }
  scrub(text) {
    let out = toAsciiDigits(String(text ?? ''));
    const entries = Object.values(this.data.identities).sort((a, b) => b.value.length - a.value.length);
    for (const { value, token } of entries) {
      out = out.replace(looseRegex(toAsciiDigits(value)), token);
      // also catch individual name parts (first name only etc.)
      for (const part of toAsciiDigits(value).split(/\s+/).filter(p => p.length >= 3 && /[\p{L}]/u.test(p))) out = out.replace(looseRegex(part), token);
    }
    return out;
  }
  /** Build the minimized payload. Blocked if anything identifier-like survives the scrub. */
  prepareForModel({ profile = {}, text = '' }) {
    const avatar = { avatarId: this.data.avatarId };
    const nameTok = this.data.identities.name?.token;
    if (nameTok) avatar.studentRef = nameTok;
    for (const k of MIRROR_FIELDS) {
      const v = profile[k];
      if (v == null) continue;
      if (Array.isArray(v)) avatar[k] = v.slice(0, 12).map(x => this.scrub(String(x)).slice(0, 160));
      else if (k === 'ageYears') avatar[k] = Math.max(3, Math.min(18, Number(v) || 0));
      else avatar[k] = this.scrub(String(v)).slice(0, k === 'sessionSummary' ? 500 : 160);
    }
    const payload = { avatar, text: this.scrub(text).slice(0, 1500) };
    const residual = Object.keys(pseudonymize(JSON.stringify(payload), []).tokenMap);
    return residual.length ? { blocked: true, reason: 'residual_identifier_pattern', payload: null } : { blocked: false, payload };
  }
  rehydrate(reply) {
    let out = String(reply ?? '');
    for (const [token, real] of Object.entries(this.data.tokens)) out = out.split(token).join(real);
    return out;
  }
}

const enc = new TextEncoder(), dec = new TextDecoder();
const b64 = u8 => btoa(String.fromCharCode(...u8));
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
async function deriveKey(pin, salt) {
  const base = await crypto.subtle.importKey('raw', enc.encode(pin), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 310000, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
export async function sealVault(vault, pin) {
  if (String(pin).length < 6) throw new Error('PIN must be at least 6 characters');
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode('yusr-vault:' + vault.role) }, await deriveKey(pin, salt), enc.encode(JSON.stringify(vault.data)));
  return { v: 1, role: vault.role, salt: b64(salt), iv: b64(iv), ct: b64(new Uint8Array(ct)) };
}
export async function openVault(blob, pin, role) {
  try {
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(blob.iv), additionalData: enc.encode('yusr-vault:' + role) }, await deriveKey(pin, unb64(blob.salt)), unb64(blob.ct));
    return new MirrorVault(role, JSON.parse(dec.decode(pt)));
  } catch { throw new Error('wrong_pin_or_role_or_corrupt'); } // no recovery path by design: document a reset flow
}

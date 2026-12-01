/**
 * Session-only, hash-chained teacher decision audit.
 * Structural SHA-256 excludes free text. A non-extractable, random session HMAC
 * commits to the exact validated proposal content without storing the text in events.
 * No persistence, no authentication, and no institutional audit guarantee.
 */
const GENESIS = '0'.repeat(64);
const HEX_256 = /^[a-f0-9]{64}$/;
const EVENT_KEYS = [
  'sequence', 'timestamp', 'action', 'scenarioId', 'proposalRevision',
  'proposalStructureHash', 'proposalContentHmac', 'resultState', 'reasonCodes', 'previousHash',
];

function canonicalEvent(event) {
  const ordered = {};
  for (const key of EVENT_KEYS) ordered[key] = event[key];
  return JSON.stringify(ordered);
}

function canonicalProposalStructure(proposal) {
  return JSON.stringify({
    schemaVersion: proposal.schemaVersion ?? null,
    stages: Array.isArray(proposal.stages)
      ? proposal.stages.map(({ id, minutes }) => ({ id, minutes })) : [],
    constraints: Array.isArray(proposal.constraints) ? [...proposal.constraints] : [],
  });
}

function canonicalProposalContent(proposal) {
  // Whitelisted schema fields only. The resulting string is never exposed or stored
  // in an audit event; only its HMAC is retained in the session ledger.
  return JSON.stringify({
    schemaVersion: proposal.schemaVersion ?? null,
    objective: typeof proposal.objective === 'string' ? proposal.objective : '',
    stages: Array.isArray(proposal.stages)
      ? proposal.stages.map(({ id, minutes, instruction }) => ({
        id: id ?? null, minutes: minutes ?? null,
        instruction: typeof instruction === 'string' ? instruction : '',
      })) : [],
    constraints: Array.isArray(proposal.constraints) ? [...proposal.constraints] : [],
  });
}

async function sha256Hex(value) {
  if (!globalThis.crypto?.subtle || typeof TextEncoder === 'undefined') {
    throw new Error('webcrypto_unavailable');
  }
  const bytes = new TextEncoder().encode(value);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function createEphemeralHmacKey() {
  if (!globalThis.crypto?.subtle || typeof globalThis.crypto.getRandomValues !== 'function') {
    throw new Error('webcrypto_unavailable');
  }
  const raw = new Uint8Array(32);
  globalThis.crypto.getRandomValues(raw);
  try {
    return await globalThis.crypto.subtle.importKey(
      'raw', raw,
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign'],
    );
  } finally {
    raw.fill(0);
  }
}

async function hmacSha256Hex(key, value) {
  const bytes = new TextEncoder().encode(value);
  const signature = await globalThis.crypto.subtle.sign('HMAC', key, bytes);
  return [...new Uint8Array(signature)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function safeReasonCodes(codes) {
  if (!Array.isArray(codes)) return [];
  return [...new Set(codes.filter((code) => typeof code === 'string' && /^[a-z0-9_:-]{1,64}$/i.test(code)))].slice(0, 20);
}

export async function createTeacherAgentAuditLedger() {
  const events = [];
  let previousHash = GENESIS;
  const sessionHmacKey = await createEphemeralHmacKey();

  return Object.freeze({
    async append({ action, scenarioId = null, proposal = null, proposalRevision = null, resultState, reasonCodes = [] }) {
      if (!/^(proposal_generated|proposal_configured_from_library|proposal_revised|teacher_approved_for_preview|teacher_rejected|proposal_reset|run_rejected|teacher_confirmed_text_suitability)$/.test(action)) {
        throw new Error('invalid_audit_action');
      }
      const allowedScenarios = ['low-confidence-reader', 'letter-confusion', 'older-struggling-reader'];
      const safeScenario = allowedScenarios.includes(scenarioId) ? scenarioId : null;
      const isProposal = proposal && typeof proposal === 'object' && !Array.isArray(proposal);
      const proposalStructureHash = isProposal
        ? await sha256Hex(canonicalProposalStructure(proposal)) : null;
      const proposalContentHmac = isProposal
        ? await hmacSha256Hex(sessionHmacKey, canonicalProposalContent(proposal)) : null;
      const event = {
        sequence: events.length + 1,
        timestamp: new Date().toISOString(),
        action,
        scenarioId: safeScenario,
        proposalRevision: Number.isInteger(proposalRevision) && proposalRevision >= 0 ? proposalRevision : null,
        proposalStructureHash,
        proposalContentHmac,
        resultState: typeof resultState === 'string' ? resultState.slice(0, 64) : 'unknown',
        reasonCodes: safeReasonCodes(reasonCodes),
        previousHash,
      };
      const eventHash = await sha256Hex(canonicalEvent(event));
      const sealed = Object.freeze({ ...event, eventHash });
      events.push(sealed);
      previousHash = eventHash;
      return this.snapshot();
    },
    snapshot() {
      return events.map((event) => ({ ...event, reasonCodes: [...event.reasonCodes] }));
    },
    async verify() {
      return verifyTeacherAgentAuditChain(this.snapshot());
    },
  });
}

export async function verifyTeacherAgentAuditChain(events) {
  if (!Array.isArray(events)) return { valid: false, checked: 0, error: 'invalid_events' };
  let previousHash = GENESIS;
  let contentCommitments = 0;
  for (let index = 0; index < events.length; index += 1) {
    const event = events[index];
    if (!event || typeof event !== 'object') return { valid: false, checked: index, error: 'invalid_event' };
    const keys = Object.keys(event).sort();
    const expectedKeys = [...EVENT_KEYS, 'eventHash'].sort();
    if (JSON.stringify(keys) !== JSON.stringify(expectedKeys)) return { valid: false, checked: index, error: 'invalid_event_shape' };
    if (event.sequence !== index + 1 || event.previousHash !== previousHash) {
      return { valid: false, checked: index, error: 'broken_chain' };
    }
    if (event.proposalRevision !== null && (!Number.isInteger(event.proposalRevision) || event.proposalRevision < 0)) {
      return { valid: false, checked: index, error: 'invalid_proposal_revision' };
    }
    if (event.proposalStructureHash !== null && !HEX_256.test(event.proposalStructureHash)) {
      return { valid: false, checked: index, error: 'invalid_structure_hash' };
    }
    if (event.proposalContentHmac !== null) {
      if (!HEX_256.test(event.proposalContentHmac)) return { valid: false, checked: index, error: 'invalid_content_hmac' };
      contentCommitments += 1;
    }
    const expected = await sha256Hex(canonicalEvent(event));
    if (expected !== event.eventHash) return { valid: false, checked: index, error: 'hash_mismatch' };
    previousHash = event.eventHash;
  }
  return {
    valid: true,
    checked: events.length,
    contentCommitments,
    headHash: previousHash,
    scope: 'session-only-chain; HMAC commitments are opaque and are not independently recomputed after proposal text is discarded',
  };
}

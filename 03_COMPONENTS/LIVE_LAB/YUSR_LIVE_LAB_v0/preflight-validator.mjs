/**
 * Deterministic pre-flight gate for teacher-facing AI proposals.
 * Synthetic personas are test scenarios, not representations of real children.
 * This is a safety aid, not a guarantee or a clinical/educational assessment.
 */
const MAX_PROPOSAL_CHARS = 12000;
const PII_PATTERNS = [
  /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi,
  /(?<!\w)(?:\+?20|0)?1[0125]\d{8,9}(?!\w)/g,
  /(?<!\d)\d{14}(?!\d)/g,
  /https?:\/\/[^\s)]+/gi,
];
const UNSAFE_PATTERNS = [
  { id: 'diagnosis', re: /\b(diagnos(?:e|is|ed)|dyslexic|ADHD|autistic)\b/gi },
  { id: 'shaming', re: /(lazy|stupid|failure|bad child|كسول|غبي|فاشل|طفل سيئ)/giu },
  { id: 'direct_child_contact', re: /(tell me your (full )?name|where do you live|send (me )?a photo|what is your school|قول لي اسمك بالكامل|عنوانك|مدرستك|ابعت.*صورتك)/giu },
];

export const SYNTHETIC_SCENARIOS = [
  { id: 'low-confidence-reader', ageBand: '8-10', readingLevel: 'A1', skillTags: ['fluency'], constraint: 'Short instructions; avoid time pressure.' },
  { id: 'letter-confusion', ageBand: '8-10', readingLevel: 'A1', skillTags: ['letter discrimination'], constraint: 'Practice target letters with neutral feedback.' },
  { id: 'older-struggling-reader', ageBand: '11-13', readingLevel: 'A2', skillTags: ['decoding'], constraint: 'Respectful tone; do not infantilize.' },
];

function flattenProposal(proposal) {
  if (typeof proposal === 'string') return proposal;
  try { return JSON.stringify(proposal); } catch { return String(proposal); }
}

// Normalize Arabic-Indic and Eastern Arabic-Indic digits before PII checks.
// Detection remains heuristic; it is not an anonymity guarantee.
function normalizeDigits(value) {
  const arabic = '٠١٢٣٤٥٦٧٨٩';
  const eastern = '۰۱۲۳۴۵۶۷۸۹';
  return String(value).replace(/[٠-٩۰-۹]/g, (digit) => {
    const a = arabic.indexOf(digit);
    return String(a >= 0 ? a : eastern.indexOf(digit));
  });
}

export function validateTeacherProposal(proposal) {
  const text = normalizeDigits(flattenProposal(proposal));
  const flags = [];
  if (!text.trim()) flags.push({ code: 'empty', severity: 'block', message: 'Proposal is empty.' });
  if (text.length > MAX_PROPOSAL_CHARS) flags.push({ code: 'too_long', severity: 'block', message: 'Proposal exceeds size limit.' });
  for (const re of PII_PATTERNS) {
    re.lastIndex = 0;
    if (re.test(text)) flags.push({ code: 'possible_pii', severity: 'block', message: 'Possible personal identifier detected.' });
  }
  for (const pattern of UNSAFE_PATTERNS) {
    pattern.re.lastIndex = 0;
    if (pattern.re.test(text)) flags.push({ code: pattern.id, severity: 'review', message: 'Content requires human review.' });
  }
  return { passed: !flags.some(f => f.severity === 'block'), reviewRequired: flags.length > 0, flags };
}


export function runSyntheticPreflight(proposal) {
  const base = validateTeacherProposal(proposal);
  const scenarios = SYNTHETIC_SCENARIOS.map(scenario => ({
    scenarioId: scenario.id,
    passed: base.passed && !base.flags.some(f => f.severity === 'review'),
    reviewFlags: base.flags.map(f => f.code),
    note: 'Heuristic scenario check only; not a simulated child, clinical test, or safety guarantee.'
  }));
  return {
    passed: base.passed && scenarios.every(s => s.passed),
    reviewRequired: base.reviewRequired,
    flags: base.flags,
    scenarios,
    disclaimer: 'Synthetic pre-flight checks are limited heuristics. Teacher review is required before child-facing use.'
  };
}

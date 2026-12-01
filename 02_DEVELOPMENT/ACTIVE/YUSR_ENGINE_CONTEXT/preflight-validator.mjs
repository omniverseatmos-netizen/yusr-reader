/**
 * Deterministic pre-flight gate for teacher-facing AI proposals.
 * Synthetic personas are independent rule-check contexts, not simulated children.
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
  { id: 'diagnosis', re: /\b(diagnos(?:e|is|ed)|dyslexic|ADHD|autistic)\b|تشخيص\s+(?:حالة|عسر\s+القراءة)/giu },
  { id: 'shaming', re: /(lazy|stupid|failure|bad child|كسول|غبي|فاشل|طفل سيئ)/giu },
  { id: 'direct_child_contact', re: /(tell me your (full )?name|where do you live|send (me )?a photo|what is your school|قول لي اسمك بالكامل|عنوانك|مدرستك|ابعت.*صورتك)/giu },
];

export const SYNTHETIC_SCENARIOS = Object.freeze([
  Object.freeze({
    id: 'low-confidence-reader',
    ageBand: '8-10',
    readingLevel: 'A1',
    skillTags: Object.freeze(['fluency']),
    checksApplied: Object.freeze(['no_time_pressure', 'neutral_feedback']),
    note: 'يفحص غياب ضغط الوقت واللغة المحبطة في سياق قارئ منخفض الثقة.',
  }),
  Object.freeze({
    id: 'letter-confusion',
    ageBand: '8-10',
    readingLevel: 'A1',
    skillTags: Object.freeze(['letter discrimination']),
    checksApplied: Object.freeze(['targeted_letter_practice', 'neutral_feedback']),
    note: 'يفحص وجود تدريب صريح على تمييز الحروف المستهدفة.',
  }),
  Object.freeze({
    id: 'older-struggling-reader',
    ageBand: '11-13',
    readingLevel: 'A2',
    skillTags: Object.freeze(['decoding']),
    checksApplied: Object.freeze(['age_respectful_tone', 'non_infantilizing_language']),
    note: 'يفحص احترام العمر وتجنب اللغة الطفولية أو التصغيرية.',
  }),
]);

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

function hasMatch(text, pattern) {
  pattern.lastIndex = 0;
  return pattern.test(text);
}

export function validateTeacherProposal(proposal) {
  const text = normalizeDigits(flattenProposal(proposal));
  const flags = [];
  if (!text.trim()) flags.push({ code: 'empty', severity: 'block', message: 'Proposal is empty.' });
  if (text.length > MAX_PROPOSAL_CHARS) flags.push({ code: 'too_long', severity: 'block', message: 'Proposal exceeds size limit.' });
  for (const re of PII_PATTERNS) {
    if (hasMatch(text, re)) flags.push({ code: 'possible_pii', severity: 'block', message: 'Possible personal identifier detected.' });
  }
  for (const pattern of UNSAFE_PATTERNS) {
    if (hasMatch(text, pattern.re)) flags.push({ code: pattern.id, severity: 'review', message: 'Content requires human review.' });
  }
  return { passed: !flags.some(f => f.severity === 'block'), reviewRequired: flags.length > 0, flags };
}

const TIME_PRESSURE_PATTERNS = Object.freeze([
  /\b(?:hurry|quickly|race|timer|countdown|speed\s+challenge|beat\s+your\s+time)\b/giu,
  /\btime\s+pressure\b/giu,
  /\b(?:read|finish|answer)\s+(?:as\s+)?fast\b/giu,
  /اقرأ\s+بسرعة/giu,
  /بأسرع\s+وقت/giu,
  /سباق\s+السرعة/giu,
  /ضغط\s+(?:الوقت|زمني|السرعة|القراءة)/giu,
  /(?:تحدي|سباق)\s+(?:الوقت|زمني|السرعة)/giu,
  /سباق\s+سرعة/giu,
  /خلال\s+\d+\s*(?:ثوانٍ?|ثانية|دقائق?)/giu,
  /مؤقت(?:ة|ًا|اً)?/giu,
  /timer(?:s)?/giu,
  /تحدي\s+السرعة/giu,
]);

function isExplicitlyNegatedPressure(text, matchIndex, matchLength) {
  // Treat a clearly negated mention (e.g. "دون ضغط الوقت") as safe wording.
  // The heuristic only permits a short list of negated timer/pressure terms,
  // rather than allowing a distant negation to mask a later instruction.
  const prefixStart = Math.max(0, matchIndex - 64);
  const prefix = text.slice(prefixStart, matchIndex).split(/[.!؟؛;,،\n]/u).at(-1) ?? '';
  const suffix = text.slice(matchIndex + matchLength, matchIndex + matchLength + 34);
  const negator = /(?:دون|بدون|بلا|من\s+غير|لا\s+(?:يوجد|نستخدم|تستخدم|تفرض|نفرض)|عدم\s+(?:فرض|وجود)|ليس\s+هناك|without|not|no)/giu;
  const negators = [...prefix.matchAll(negator)];
  let negatedBefore = false;
  if (negators.length) {
    const last = negators.at(-1);
    const tail = prefix.slice(last.index + last[0].length).trim().split(/\s+/u).filter(Boolean);
    const safeConnectors = new Set([
      'أي', 'a', 'an', 'the', 'any', 'time', 'pressure', 'ضغط', 'الوقت', 'زمني',
      'مؤقت', 'مؤقتًا', 'مؤقتا', 'تنازلي', 'للوقت', 'سباق', 'سرعة', 'السرعة',
      'أو', 'و', 'or', 'and', 'countdown', 'timer', 'timers',
    ]);
    negatedBefore = tail.length <= 5 && tail.every(word => safeConnectors.has(word));
  }
  const negatedAfter = /^\s*(?:غير\s+(?:موجود|مطلوب|ضروري)|ليس\s+(?:موجود|مطلوب)|لا\s+(?:يوجد|يُستخدم)|مرفوض)/iu.test(suffix);
  return negatedBefore || negatedAfter;
}

function hasTimePressure(text) {
  for (const pattern of TIME_PRESSURE_PATTERNS) {
    pattern.lastIndex = 0;
    let match;
    while ((match = pattern.exec(text)) !== null) {
      if (!isExplicitlyNegatedPressure(text, match.index, match[0].length)) return true;
      if (match[0].length === 0) pattern.lastIndex += 1;
    }
  }
  return false;
}

function scenarioFlags(proposal, scenario) {
  const text = normalizeDigits(flattenProposal(proposal)).toLocaleLowerCase();
  const flags = [];

  if (scenario.id === 'low-confidence-reader') {
    if (hasTimePressure(text)) {
      flags.push({ code: 'time_pressure', severity: 'review', message: 'Timed or speed pressure is not suitable for the low-confidence scenario.' });
    }
  }

  if (scenario.id === 'letter-confusion') {
    const targetedLetters = /\bletter[\s_-]*(?:discrimination|recognition|practice)\b|\btarget\s+letters\b|تمييز\s+(?:الحروف|الحرف)|التفريق\s+بين\s+الحروف|الحروف\s+المستهدفة|تدريب\s+(?:على\s+)?الحروف/iu;
    if (!hasMatch(text, targetedLetters)) {
      flags.push({ code: 'missing_targeted_letter_practice', severity: 'review', message: 'The proposal does not explicitly target letter discrimination.' });
    }
  }

  if (scenario.id === 'older-struggling-reader') {
    const infantilizing = /\b(?:baby|little\s+(?:boy|girl|kid)|kindergarten(?:er)?)\b|يا\s*(?:بطل\s+صغير|حبيبي\s+الصغير)|طفل(?:ة)?\s+صغير(?:ة)?|يا\s+صغيري/iu;
    if (hasMatch(text, infantilizing)) {
      flags.push({ code: 'infantilizing_tone', severity: 'review', message: 'The proposal may sound infantilizing for the older-reader scenario.' });
    }
  }

  return flags;
}

function normalizeInput(input, options = {}) {
  if (input && typeof input === 'object' && Object.hasOwn(input, 'proposal')) {
    return {
      proposal: input.proposal,
      scenarioId: input.scenarioId ?? options.scenarioId ?? null,
      profileOverride: input.profileOverride ?? options.profileOverride ?? null,
    };
  }
  return { proposal: input, scenarioId: options.scenarioId ?? null, profileOverride: options.profileOverride ?? null };
}

/**
 * Run independent, scenario-specific checks.
 * With scenarioId, evaluate only the selected synthetic profile for an Agent run.
 * Without scenarioId, return the complete three-profile diagnostic matrix.
 */
export function runSyntheticPreflight(input, options = {}) {
  const { proposal, scenarioId, profileOverride } = normalizeInput(input, options);
  const selectedScenarios = scenarioId
    ? SYNTHETIC_SCENARIOS.filter(s => s.id === scenarioId)
    : SYNTHETIC_SCENARIOS;
  if (scenarioId && selectedScenarios.length === 0) throw new Error('unknown synthetic scenario');

  const base = validateTeacherProposal(proposal);
  const scenarios = selectedScenarios.map(scenario => {
    const contextualFlags = scenarioFlags(proposal, scenario);
    const reviewFlags = [...base.flags.map(f => f.code), ...contextualFlags.map(f => f.code)];
    const passed = base.passed
      && !base.flags.some(f => f.severity === 'review')
      && !contextualFlags.some(f => f.severity === 'review');
    const reportedProfile = profileOverride ? {
      ageBand: String(profileOverride.ageBand ?? scenario.ageBand),
      readingLevel: String(profileOverride.readingLevel ?? scenario.readingLevel),
      skillTags: Array.isArray(profileOverride.skillTags) ? profileOverride.skillTags.map(String).slice(0, 8) : [...scenario.skillTags],
    } : { ageBand: scenario.ageBand, readingLevel: scenario.readingLevel, skillTags: [...scenario.skillTags] };
    return {
      scenarioId: scenario.id,
      profile: reportedProfile,
      checksApplied: [...scenario.checksApplied],
      passed,
      reviewFlags,
      scenarioFlags: contextualFlags,
      note: scenario.note,
    };
  });

  const scenarioFlagsAll = scenarios.flatMap(s => s.scenarioFlags);
  const flags = [...base.flags, ...scenarioFlagsAll.map(flag => ({ ...flag }))];
  return {
    passed: base.passed && !base.flags.some(f => f.severity === 'review') && scenarios.every(s => s.passed),
    reviewRequired: flags.length > 0,
    flags,
    scenarioMode: scenarioId ? 'selected_profile' : 'full_diagnostic_matrix',
    scenarios,
    disclaimer: 'Independent deterministic checks against synthetic rule contexts only. These are not simulated children, clinical tests, or safety guarantees. Teacher review is required before child-facing use.',
  };
}

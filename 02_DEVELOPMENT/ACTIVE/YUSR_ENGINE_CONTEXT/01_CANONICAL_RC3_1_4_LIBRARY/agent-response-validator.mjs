/**
 * Strict schema gate for deterministic/mock or future model-produced proposals.
 * This validates structure only; content safety and human review remain separate gates.
 */
export const AGENT_RESPONSE_SCHEMA_VERSION = 'yusr.agent-proposal.v1';

const TOP_KEYS = ['schemaVersion', 'objective', 'stages', 'constraints'];
const STAGE_KEYS = ['id', 'minutes', 'instruction'];
const EXPECTED_STAGES = [
  { id: 'warmup', minutes: 2 },
  { id: 'guided-reading', minutes: 5 },
  { id: 'reflection', minutes: 2 },
];
const REQUIRED_CONSTRAINTS = [
  'teacher_approval_required',
  'no_diagnosis',
  'no_direct_child_contact',
];
const MAX_JSON_CHARS = 20000;

function isPlainObject(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function exactKeys(value, expected, path, errors) {
  const got = Object.keys(value).sort();
  const want = [...expected].sort();
  for (const key of want) {
    if (!Object.hasOwn(value, key)) errors.push({ code: 'missing_key', path: `${path}.${key}` });
  }
  for (const key of got) {
    if (!want.includes(key)) errors.push({ code: 'unexpected_key', path: `${path}.${key}` });
  }
}

export function validateAgentResponse(value) {
  const errors = [];
  if (!isPlainObject(value)) {
    return { valid: false, schemaVersion: AGENT_RESPONSE_SCHEMA_VERSION, errors: [{ code: 'invalid_root_type', path: '$' }] };
  }

  exactKeys(value, TOP_KEYS, '$', errors);
  if (value.schemaVersion !== AGENT_RESPONSE_SCHEMA_VERSION) {
    errors.push({ code: 'unsupported_schema_version', path: '$.schemaVersion' });
  }
  if (typeof value.objective !== 'string' || !value.objective.trim() || value.objective.length > 240 || /[\r\n]/.test(value.objective)) {
    errors.push({ code: 'invalid_objective', path: '$.objective' });
  } else {
    const trimmedObjective = value.objective.trim();
    const objectiveWords = trimmedObjective.split(/\s+/u).filter(Boolean);
    if (trimmedObjective.length < 8 || objectiveWords.length < 2) {
      errors.push({ code: 'objective_too_vague', path: '$.objective' });
    }
    if (value.objective !== trimmedObjective) {
      errors.push({ code: 'objective_outer_whitespace', path: '$.objective' });
    }
  }

  if (!Array.isArray(value.stages) || value.stages.length !== EXPECTED_STAGES.length) {
    errors.push({ code: 'invalid_stages', path: '$.stages' });
  } else {
    value.stages.forEach((stage, index) => {
      const expected = EXPECTED_STAGES[index];
      const path = `$.stages[${index}]`;
      if (!isPlainObject(stage)) {
        errors.push({ code: 'invalid_stage_type', path });
        return;
      }
      exactKeys(stage, STAGE_KEYS, path, errors);
      if (stage.id !== expected.id) errors.push({ code: 'invalid_stage_order', path: `${path}.id` });
      if (!Number.isInteger(stage.minutes) || stage.minutes !== expected.minutes) {
        errors.push({ code: 'invalid_stage_duration', path: `${path}.minutes` });
      }
      if (typeof stage.instruction !== 'string' || !stage.instruction.trim() || stage.instruction.length > 180) {
        errors.push({ code: 'invalid_stage_instruction', path: `${path}.instruction` });
      }
    });
  }

  if (!Array.isArray(value.constraints)) {
    errors.push({ code: 'invalid_constraints_type', path: '$.constraints' });
  } else {
    const seen = new Set(value.constraints);
    if (seen.size !== value.constraints.length) errors.push({ code: 'duplicate_constraint', path: '$.constraints' });
    for (const required of REQUIRED_CONSTRAINTS) {
      if (!seen.has(required)) errors.push({ code: 'missing_constraint', path: `$.constraints.${required}` });
    }
    for (const supplied of value.constraints) {
      if (!REQUIRED_CONSTRAINTS.includes(supplied)) errors.push({ code: 'unknown_constraint', path: `$.constraints.${String(supplied).slice(0, 80)}` });
    }
    if (value.constraints.length !== REQUIRED_CONSTRAINTS.length) {
      errors.push({ code: 'invalid_constraint_count', path: '$.constraints' });
    }
  }

  return {
    valid: errors.length === 0,
    schemaVersion: AGENT_RESPONSE_SCHEMA_VERSION,
    errors,
  };
}

export function parseAndValidateAgentResponse(jsonText) {
  if (typeof jsonText !== 'string' || jsonText.length > MAX_JSON_CHARS) {
    return { valid: false, schemaVersion: AGENT_RESPONSE_SCHEMA_VERSION, value: null, errors: [{ code: 'invalid_json_input_size', path: '$' }] };
  }
  let value;
  try {
    value = JSON.parse(jsonText);
  } catch {
    return { valid: false, schemaVersion: AGENT_RESPONSE_SCHEMA_VERSION, value: null, errors: [{ code: 'invalid_json', path: '$' }] };
  }
  const validation = validateAgentResponse(value);
  return { ...validation, value: validation.valid ? value : null };
}

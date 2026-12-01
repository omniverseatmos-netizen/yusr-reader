/**
 * RC3.2.1 adapter over the canonical RC3.1.4 Guided Teaching Library.
 * No catalog data is duplicated here: every goal and stage option comes from
 * ../01_CANONICAL_RC3_1_4_LIBRARY/guided-teaching-library.mjs.
 */
import {
  AGE_BANDS, READING_LEVELS, SKILL_NEEDS, textFormOptions,
  getObjectiveOptions, getGuidedOptions,
} from '../01_CANONICAL_RC3_1_4_LIBRARY/guided-teaching-library.mjs';

export const SYNTHETIC_SCENARIOS = Object.freeze([
  { id: 'S1', label: 'S1 — قارئ ناشئ / الحروف', ageBand: '9-10', level: 'emergent', need: 'letters', textForm: 'letter', progressBand: 'stable' },
  { id: 'S2', label: 'S2 — قراءة نامية / الطلاقة', ageBand: '9-10', level: 'developing', need: 'fluency', textForm: 'connected-short', progressBand: 'emerging' },
  { id: 'S3', label: 'S3 — نص متصل / فك الكلمات', ageBand: '11-13', level: 'connected', need: 'decoding', textForm: 'multisyllabic', progressBand: 'improving' },
]);

export const PROGRESS_BANDS = Object.freeze([
  { id: 'stable', label: 'لا يوجد تغير واضح في الملاحظة الأخيرة' },
  { id: 'emerging', label: 'تحسن أولي محدود في الملاحظة الأخيرة' },
  { id: 'improving', label: 'تحسن ملحوظ في الملاحظة الأخيرة' },
]);

export const LIVE_STAGE_SPECS = Object.freeze([
  { id: 'warmup', catalogStage: 'warmup', label: 'التمهيد', minutes: 2 },
  { id: 'guided', catalogStage: 'guided-reading', label: 'القراءة الموجهة', minutes: 5 },
  { id: 'reflection', catalogStage: 'reflection', label: 'المراجعة', minutes: 3 },
]);

const stageOptions = ({ stage, need, level, age, textForm }) =>
  getGuidedOptions({ stage, need, level, age, textForm });

export function getCompatibleTextForms({ need, level, age }) {
  return textFormOptions(level, age).filter(form => {
    const goals = getObjectiveOptions({ need, level, age, textForm: form.id });
    if (!goals.length) return false;
    return LIVE_STAGE_SPECS.every(spec =>
      stageOptions({ stage: spec.catalogStage, need, level, age, textForm: form.id }).length > 0
    );
  });
}

export function getCompatibleSkills({ level, age }) {
  return SKILL_NEEDS.filter(need => getCompatibleTextForms({ need: need.id, level, age }).length > 0);
}

export function getCompatibleGoals({ need, level, age, textForm }) {
  return getObjectiveOptions({ need, level, age, textForm });
}

export function getAllowedStageOptions({ need, level, age, textForm }) {
  return Object.fromEntries(LIVE_STAGE_SPECS.map(spec => [
    spec.id,
    stageOptions({ stage: spec.catalogStage, need, level, age, textForm }),
  ]));
}

export function getScenario(id) {
  return SYNTHETIC_SCENARIOS.find(item => item.id === id) ?? null;
}

export function getFormById(id) {
  return textFormOptions('emergent', '6-8').concat(
    ...READING_LEVELS.flatMap(level => AGE_BANDS.flatMap(age => textFormOptions(level.id, age.id)))
  ).find(item => item.id === id) ?? null;
}

export function getProgressBand(id) {
  return PROGRESS_BANDS.find(item => item.id === id) ?? null;
}

export function getStageSpec(id) {
  return LIVE_STAGE_SPECS.find(item => item.id === id) ?? null;
}

export function listAllowedCombinations() {
  const combinations = [];
  for (const age of AGE_BANDS) for (const level of READING_LEVELS) for (const need of SKILL_NEEDS) {
    for (const form of getCompatibleTextForms({ need: need.id, level: level.id, age: age.id })) {
      const goals = getCompatibleGoals({ need: need.id, level: level.id, age: age.id, textForm: form.id });
      const stages = getAllowedStageOptions({ need: need.id, level: level.id, age: age.id, textForm: form.id });
      combinations.push({ ageBand: age.id, level: level.id, need: need.id, textForm: form.id, goalCount: goals.length,
        warmupCount: stages.warmup.length, guidedCount: stages.guided.length, reflectionCount: stages.reflection.length });
    }
  }
  return combinations;
}

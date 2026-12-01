import { getCatalogItem, getObjectiveOptions, getGuidedOptions, TEXT_FORMS } from './guided-teaching-library.mjs';

const EXPECTED_STAGES = ['warmup', 'guided-reading', 'reflection'];
const STAGE_LABELS = Object.freeze({ warmup: 'التمهيد', 'guided-reading': 'القراءة الموجهة', reflection: 'المراجعة' });

function normaliseText(value) {
  return typeof value === 'string' ? value.trim() : '';
}

/**
 * Validate the teacher's current closed-library draft before the Mock agent is run.
 * Custom "Other" entries remain available, but must be present and within schema limits.
 * No free text is copied into diagnostics; only safe codes and field locations are returned.
 */
export function validateTeacherDraft({ context, objectiveChoiceId, objectiveText, stages }) {
  const errors = [];
  const safeContext = context && typeof context === 'object' ? context : {};
  const objectiveChoices = getObjectiveOptions({
    age: safeContext.age,
    level: safeContext.level,
    need: safeContext.need,
    textForm: safeContext.textForm,
  });

  if (objectiveChoiceId === '__other') {
    const value = normaliseText(objectiveText);
    if (value.length < 8 || value.length > 240 || value.split(/\s+/u).filter(Boolean).length < 2) {
      errors.push({ code: 'custom_objective_incomplete', path: 'objective', elementId: 'goal',
        message: 'اكتب هدفًا واضحًا من كلمتين على الأقل، وبحد أقصى 240 حرفًا.' });
    }
  } else if (!objectiveChoices.some(item => item.id === objectiveChoiceId)) {
    errors.push({ code: 'objective_not_available_for_context', path: 'objective', elementId: 'goal-preset',
      message: 'هدف الجلسة لا يتوافق مع العمر والمستوى والمهارة وشكل المادة المختار. اختر هدفًا من القائمة المحدّثة.' });
  }

  const rows = Array.isArray(stages) ? stages : [];
  for (const stageId of EXPECTED_STAGES) {
    const row = rows.find(item => item?.stage === stageId);
    const elementId = ({ warmup: 'edit-warmup-choice', 'guided-reading': 'edit-guided-choice', reflection: 'edit-reflection-choice' })[stageId];
    const textId = ({ warmup: 'edit-warmup', 'guided-reading': 'edit-guided', reflection: 'edit-reflection' })[stageId];
    if (!row) {
      errors.push({ code: 'stage_choice_missing', path: `stages.${stageId}`, elementId,
        message: `اختيار مرحلة ${STAGE_LABELS[stageId]} غير موجود. أعد اختيار نشاط من القائمة.` });
      continue;
    }
    let instruction = '';
    if (row.choiceId === '__other') {
      instruction = normaliseText(row.customInstruction);
      if (!instruction) {
        errors.push({ code: 'custom_stage_instruction_required', path: `stages.${stageId}.instruction`, elementId: textId,
          message: `تعليمات ${STAGE_LABELS[stageId]} فارغة. اختر نشاطًا من المكتبة أو اكتب تعليماتك في خانة «أخرى».` });
        continue;
      }
    } else {
      const allowed = getGuidedOptions({ stage: stageId, ...safeContext });
      const item = allowed.find(option => option.id === row.choiceId);
      const catalogItem = getCatalogItem(row.choiceId);
      if (!item || !catalogItem || catalogItem.stage !== stageId) {
        errors.push({ code: 'stage_option_not_available_for_context', path: `stages.${stageId}`, elementId,
          message: `نشاط ${STAGE_LABELS[stageId]} لا يتوافق مع الاختيارات الحالية. اختر نشاطًا من القائمة المحدّثة.` });
        continue;
      }
      instruction = item.instruction;
      if (stageId === 'guided-reading' && safeContext.textForm && safeContext.textForm !== '__other') {
        // Match the presentation text assembled by the existing RC3.1.4 UI.
        const form = TEXT_FORMS.find(option => option.id === safeContext.textForm);
        if (form) instruction = `${instruction} — شكل المادة: ${form.label}`;
      }
    }
    if (instruction.length > 180) {
      errors.push({ code: 'stage_instruction_too_long', path: `stages.${stageId}.instruction`, elementId: row.choiceId === '__other' ? textId : elementId,
        message: `تعليمات ${STAGE_LABELS[stageId]} تتجاوز 180 حرفًا. اختصرها ثم أعد الفحص.` });
    }
  }

  return { ok: errors.length === 0, errors };
}

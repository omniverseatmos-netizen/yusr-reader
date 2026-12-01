/**
 * Yusr Guided Teaching Library v1.0 — evidence-aware teacher choices.
 * This is a navigational planning aid, not a prescribed intervention sequence,
 * diagnostic tool, or evidence of Yusr efficacy.
 */
export const GUIDED_LIBRARY_VERSION = '1.0.0';

export const AGE_BANDS = Object.freeze([
  { id: '6-8', label: '6–8 سنوات' },
  { id: '9-10', label: '9–10 سنوات' },
  { id: '11-13', label: '11–13 سنة' },
  { id: '14+', label: '14 سنة فأكثر' },
]);

export const READING_LEVELS = Object.freeze([
  { id: 'emergent', label: 'بداية القراءة: أصوات وحروف' },
  { id: 'beginning', label: 'مبتدئ: مقاطع وكلمات مألوفة' },
  { id: 'developing', label: 'نامٍ: كلمات وجمل قصيرة' },
  { id: 'connected', label: 'نص متصل قصير' },
  { id: 'advanced', label: 'نصوص أطول أو كلمات متعددة المقاطع' },
]);

export const SKILL_NEEDS = Object.freeze([
  { id: 'letters', label: 'ملاحظة في تمييز الحروف أو ربطها بالصوت' },
  { id: 'decoding', label: 'ملاحظة في قراءة الكلمات وفكها' },
  { id: 'fluency', label: 'ملاحظة في الطلاقة والدقة أثناء القراءة' },
  { id: 'vocabulary', label: 'حاجة إلى دعم المفردات والمعنى' },
  { id: 'comprehension', label: 'حاجة إلى دعم فهم النص' },
  { id: 'morphology', label: 'استكشاف بنية الكلمة وصيغها' },
]);

export const TEXT_FORMS = Object.freeze([
  { id: 'letter', ageBands: ['6-8','9-10','11-13','14+'], label: 'حروف وأصوات مستهدفة', levels: ['emergent'] },
  { id: 'syllable-word', ageBands: ['6-8','9-10','11-13','14+'], label: 'مقاطع وكلمات قصيرة', levels: ['emergent', 'beginning'] },
  { id: 'word-list', ageBands: ['6-8','9-10','11-13','14+'], label: 'قائمة كلمات', levels: ['beginning', 'developing'] },
  { id: 'sentence', ageBands: ['6-8','9-10','11-13','14+'], label: 'جمل قصيرة', levels: ['beginning', 'developing'] },
  { id: 'connected-short', ageBands: ['6-8','9-10','11-13','14+'], label: 'نص متصل قصير', levels: ['developing', 'connected'] },
  { id: 'multisyllabic', ageBands: ['9-10','11-13','14+'], label: 'كلمات متعددة المقاطع داخل سياق', levels: ['connected', 'advanced'] },
  { id: 'extended', ageBands: ['9-10','11-13','14+'], label: 'نص أطول ومناقشة معناه', levels: ['connected', 'advanced'] },
]);

export const EVIDENCE_SOURCES = Object.freeze([
  {
    id: 'IES-K3-2016',
    title: 'Foundational Skills to Support Reading for Understanding in Kindergarten Through 3rd Grade',
    organization: 'What Works Clearinghouse / Institute of Education Sciences',
    year: 2016,
    url: 'https://ies.ed.gov/ncee/wwc/PracticeGuide/21',
    scope: 'دليل إرشادي للصفوف K–3؛ ليس دراسة على يُسر أو على اللغة العربية.',
    note: 'صنّف الوعي بمقاطع الأصوات وربطها بالحروف، وفك الكلمات وتحليل أجزائها ضمن الدليل القوي؛ وقراءة النص المتصل يوميًا ضمن الدليل المتوسط؛ بينما كان دليل اللغة الأكاديمية محدودًا.',
  },
  {
    id: 'IES-4-9-2022',
    title: 'Providing Reading Interventions for Students in Grades 4–9',
    organization: 'What Works Clearinghouse / Institute of Education Sciences',
    year: 2022,
    url: 'https://ies.ed.gov/ncee/wwc/PracticeGuide/29',
    scope: 'دليل تدخلات للصفوف 4–9؛ سياقه الأصلي ليس برنامجًا عربيًا.',
    note: 'دليل قوي لفك الكلمات متعددة المقاطع، وبناء الطلاقة المقصودة، وروتينات بناء الفهم؛ ودليل متوسط للتدرب على نصوص التحدي.',
  },
  {
    id: 'ARABIC-WORD-READING-2014',
    title: 'Orthographic, Phonological, and Morphological Skills and Children’s Word Reading in Arabic: A Literature Review',
    organization: 'Al Ghanem & Kearns · Reading Research Quarterly',
    year: 2014,
    url: 'https://doi.org/10.1002/rrq.84',
    scope: 'مراجعة 12 دراسة ارتباطية عن قراءة الكلمات العربية؛ لا تثبت أن خيارًا تدريبيًا بعينه يسبب تحسنًا.',
    note: 'وجدت ارتباطًا قويًا نسبيًا للمهارات الصوتية بقراءة الكلمات العربية، وارتباطًا للمهارات الإملائية/البصرية خاصة في النص المشكول؛ وكان الدليل على المهارات الصرفية محدودًا.',
  },
  {
    id: 'ARABIC-SCREENING-2025',
    title: 'Reading disabilities in Arabic-speaking learners: A comprehensive systematic review of screening tests and challenges ahead',
    organization: 'Systematic review · 2025',
    year: 2025,
    url: 'https://www.sciencedirect.com/science/article/pii/S2666374025001050',
    scope: 'مراجعة لأدوات الفحص والتحديات في القراءة العربية؛ لا تُستخدم لإسناد فعالية تدريب علاجي.',
    note: 'تذكر الوعي الصوتي والتسمية السريعة والذاكرة اللفظية وتحديات اتجاه الكتابة والصرف واختلاف اللهجات؛ تُستخدم هنا لتذكير المصمم بالسياق اللغوي فقط.',
  },
]);

const E = Object.freeze({
  PA: { sourceIds: ['IES-K3-2016', 'ARABIC-WORD-READING-2014'], strength: 'قوي في الدليل العام المبكر؛ والارتباط العربي داعم للسياق', scope: 'قوة الدليل العام لا تعني اختبار نفس الإجراء على قارئ عربي بعينه.' },
  DEC: { sourceIds: ['IES-K3-2016', 'IES-4-9-2022', 'ARABIC-WORD-READING-2014'], strength: 'قوي في أدلة القراءة العامة؛ مع تكييف عربي يحتاج مراجعة', scope: 'الدليل العام يدعم فك الكلمات وتحليل الأجزاء؛ المراجعة العربية تصف علاقات مهارية ولا تثبت فاعلية جلسة يُسر.' },
  FLU: { sourceIds: ['IES-K3-2016', 'IES-4-9-2022'], strength: 'متوسط في K–3 للنص المتصل اليومي؛ قوي في 4–9 للطلاقة المقصودة', scope: 'تختلف قوة الدليل باختلاف العمر ونوع الإجراء؛ تجنب سباق السرعة والضغط الزمني.' },
  VOC: { sourceIds: ['IES-K3-2016', 'IES-4-9-2022'], strength: 'متباين: محدود للغة الأكاديمية في K–3؛ ومدعوم ضمن روتينات الفهم في 4–9', scope: 'اختيار مفردات مناسبة لا يساوي ادعاء أثر علاجي مستقل.' },
  COMP: { sourceIds: ['IES-4-9-2022'], strength: 'قوي في دليل 4–9 لروتينات بناء الفهم', scope: 'يُختار حسب قدرة القراءة والنص؛ لا يُفرض على المبتدئ بنص أعلى من مستواه.' },
  MOR: { sourceIds: ['ARABIC-WORD-READING-2014'], strength: 'محدود / استكشافي في الأدلة العربية المتاحة بالمراجعة', scope: 'المراجعة وجدت عددًا قليلًا من الدراسات الصرفية؛ لذلك يُعرض كخيار استكشافي لا توصية مثبتة.' },
});

export const OBJECTIVES = Object.freeze([
  { id: 'obj-letters', need: 'letters', levels: ['emergent', 'beginning'], ageBands: ['6-8','9-10','11-13','14+'], textForms: ['letter','syllable-word'], label: 'تمييز الحروف المستهدفة وربطها بأصواتها', objective: 'تمييز الحروف المستهدفة وربطها بأصواتها', evidence: E.PA },
  { id: 'obj-phonological', need: 'letters', levels: ['emergent', 'beginning'], ageBands: ['6-8','9-10','11-13','14+'], textForms: ['letter','syllable-word'], label: 'ملاحظة الأصوات ومقاطعها وربطها بالحروف', objective: 'ملاحظة الأصوات ومقاطعها وربطها بالحروف', evidence: E.PA },
  { id: 'obj-decoding', need: 'decoding', levels: ['beginning', 'developing', 'connected'], ageBands: ['6-8','9-10','11-13','14+'], textForms: ['syllable-word','word-list','sentence','connected-short','multisyllabic'], label: 'قراءة الكلمات وتحليل أجزائها', objective: 'قراءة الكلمات وتحليل أجزائها بصورة واضحة', evidence: E.DEC },
  { id: 'obj-multisyllabic', need: 'decoding', levels: ['connected', 'advanced'], ageBands: ['9-10','11-13','14+'], textForms: ['multisyllabic','extended'], label: 'فك الكلمات متعددة المقاطع', objective: 'فك الكلمات متعددة المقاطع داخل سياق مناسب', evidence: E.DEC },
  { id: 'obj-fluency', need: 'fluency', levels: ['developing', 'connected', 'advanced'], ageBands: ['6-8','9-10','11-13','14+'], textForms: ['sentence','connected-short','extended'], label: 'دعم الطلاقة والدقة دون ضغط زمني', objective: 'دعم الطلاقة والدقة دون ضغط زمني', evidence: E.FLU },
  { id: 'obj-vocabulary', need: 'vocabulary', levels: ['beginning', 'developing', 'connected', 'advanced'], ageBands: ['6-8','9-10','11-13','14+'], textForms: ['word-list','sentence','connected-short','extended'], label: 'فهم مفردات مختارة من النص', objective: 'فهم مفردات مختارة من النص واستخدامها في سياقها', evidence: E.VOC },
  { id: 'obj-comprehension', need: 'comprehension', levels: ['developing', 'connected', 'advanced'], ageBands: ['9-10','11-13','14+'], textForms: ['sentence','connected-short','extended'], label: 'تحديد الفكرة والإجابة عن أسئلة النص', objective: 'تحديد الفكرة والإجابة عن أسئلة النص بدليل منه', evidence: E.COMP },
  { id: 'obj-morphology', need: 'morphology', levels: ['developing', 'connected', 'advanced'], ageBands: ['9-10','11-13','14+'], textForms: ['word-list','sentence','connected-short','multisyllabic'], label: 'ملاحظة بنية الكلمة وصيغتها', objective: 'ملاحظة بنية الكلمة وصيغتها في أمثلة واضحة', evidence: E.MOR },
]);

const OPTIONS = [
  { id: 'warm-letters', stage: 'warmup', needs: ['letters'], levels: ['emergent','beginning'], ageBands: ['6-8','9-10','11-13','14+'], textForms: ['letter','syllable-word'], label: 'تهيئة صوتية هادئة للحروف', instruction: 'مراجعة صوت الحرفين المستهدفين بهدوء مع نموذج يقدمه المعلم.', evidence: E.PA },
  { id: 'warm-decoding', stage: 'warmup', needs: ['decoding'], levels: ['beginning','developing','connected'], ageBands: ['6-8','9-10','11-13','14+'], textForms: ['syllable-word','word-list','sentence','multisyllabic'], label: 'تهيئة بتحليل كلمة قصيرة', instruction: 'تقسيم كلمة قصيرة إلى أجزائها وقراءة كل جزء بنموذج من المعلم.', evidence: E.DEC },
  { id: 'warm-fluency', stage: 'warmup', needs: ['fluency'], levels: ['developing','connected','advanced'], ageBands: ['6-8','9-10','11-13','14+'], textForms: ['sentence','connected-short','extended'], label: 'تهيئة بإعادة قراءة اختيارية', instruction: 'قراءة نموذجية قصيرة ثم إعادة القراءة بهدوء مع التركيز على الدقة والمعنى.', evidence: E.FLU },
  { id: 'warm-vocabulary', stage: 'warmup', needs: ['vocabulary','comprehension'], levels: ['beginning','developing','connected','advanced'], ageBands: ['6-8','9-10','11-13','14+'], textForms: ['word-list','sentence','connected-short','extended'], label: 'تهيئة بمفردة من النص', instruction: 'تقديم مفردة واحدة من النص وشرح معناها بسياق أو مثال واضح.', evidence: E.VOC },
  { id: 'warm-morphology', stage: 'warmup', needs: ['morphology'], levels: ['developing','connected','advanced'], ageBands: ['9-10','11-13','14+'], textForms: ['word-list','sentence','connected-short','multisyllabic'], label: 'تهيئة بملاحظة شكل الكلمة', instruction: 'مقارنة مثالين واضحين لملاحظة جزء مشترك في بنية الكلمة.', evidence: E.MOR },
  { id: 'guide-letters', stage: 'guided-reading', needs: ['letters'], levels: ['emergent','beginning'], ageBands: ['6-8','9-10','11-13','14+'], textForms: ['letter','syllable-word'], label: 'تدريب موجه على تمييز الحروف', instruction: 'تدريب موجه على تمييز الحروف المستهدفة وربط شكل كل حرف بصوته.', evidence: E.PA },
  { id: 'guide-decoding', stage: 'guided-reading', needs: ['decoding'], levels: ['beginning','developing','connected'], ageBands: ['6-8','9-10','11-13','14+'], textForms: ['syllable-word','word-list','sentence','connected-short'], label: 'فك كلمات بمساندة متدرجة', instruction: 'قراءة كلمات مناسبة للمستوى مع نمذجة تقسيمها ثم دمج أجزائها.', evidence: E.DEC },
  { id: 'guide-multisyllabic', stage: 'guided-reading', needs: ['decoding'], levels: ['connected','advanced'], ageBands: ['9-10','11-13','14+'], textForms: ['multisyllabic','extended'], label: 'قراءة كلمات متعددة المقاطع', instruction: 'تحديد مقاطع الكلمات المستهدفة وقراءتها ثم استخدامها في جملة ذات معنى.', evidence: E.DEC },
  { id: 'guide-fluency', stage: 'guided-reading', needs: ['fluency'], levels: ['developing','connected','advanced'], ageBands: ['6-8','9-10','11-13','14+'], textForms: ['connected-short','extended'], label: 'قراءة موجهة للنص المتصل', instruction: 'قراءة نص قصير مناسب للمستوى مع دعم الدقة والتعبير وفهم المعنى دون توقيت.', evidence: E.FLU },
  { id: 'guide-vocabulary', stage: 'guided-reading', needs: ['vocabulary'], levels: ['beginning','developing','connected','advanced'], ageBands: ['6-8','9-10','11-13','14+'], textForms: ['word-list','sentence','connected-short','extended'], label: 'استكشاف مفردات النص', instruction: 'توضيح مفردتين من النص وربط كل مفردة بجملة أو مثال مفهوم.', evidence: E.VOC },
  { id: 'guide-comprehension', stage: 'guided-reading', needs: ['comprehension'], levels: ['developing','connected','advanced'], ageBands: ['9-10','11-13','14+'], textForms: ['sentence','connected-short','extended'], label: 'أسئلة فهم قصيرة', instruction: 'قراءة فقرة مناسبة ثم الإجابة عن سؤال مباشر وسؤال يطلب الاستدلال من النص.', evidence: E.COMP },
  { id: 'guide-morphology', stage: 'guided-reading', needs: ['morphology'], levels: ['developing','connected','advanced'], ageBands: ['9-10','11-13','14+'], textForms: ['word-list','sentence','connected-short','multisyllabic'], label: 'مقارنة بنية كلمات', instruction: 'مقارنة كلمات مختارة وملاحظة الجزء المشترك أو التغير في الصيغة بمساعدة المعلم.', evidence: E.MOR },
  { id: 'reflect-letters', stage: 'reflection', needs: ['letters'], levels: ['emergent','beginning'], ageBands: ['6-8','9-10','11-13','14+'], textForms: ['letter','syllable-word'], label: 'مراجعة تمييز الحروف', instruction: 'مراجعة محايدة للحروف المستهدفة وتحديد ما يحتاج إلى تدريب آخر.', evidence: E.PA },
  { id: 'reflect-decoding', stage: 'reflection', needs: ['decoding'], levels: ['beginning','developing','connected','advanced'], ageBands: ['6-8','9-10','11-13','14+'], textForms: ['syllable-word','word-list','sentence','connected-short','multisyllabic'], label: 'مراجعة استراتيجية فك الكلمات', instruction: 'ذكر خطوة واحدة ساعدت في قراءة كلمة ومراجعة مثال مع المعلم.', evidence: E.DEC },
  { id: 'reflect-fluency', stage: 'reflection', needs: ['fluency'], levels: ['developing','connected','advanced'], ageBands: ['6-8','9-10','11-13','14+'], textForms: ['sentence','connected-short','extended'], label: 'مراجعة الدقة والمعنى', instruction: 'مراجعة كلمة أو جملة وبيان ما أصبح أوضح في القراءة أو المعنى.', evidence: E.FLU },
  { id: 'reflect-vocabulary', stage: 'reflection', needs: ['vocabulary','comprehension'], levels: ['beginning','developing','connected','advanced'], ageBands: ['6-8','9-10','11-13','14+'], textForms: ['word-list','sentence','connected-short','extended'], label: 'مراجعة معنى المفردة', instruction: 'اختيار مفردة من النص وشرح معناها بكلمات أو مثال من اختيار المعلم.', evidence: E.VOC },
  { id: 'reflect-morphology', stage: 'reflection', needs: ['morphology'], levels: ['developing','connected','advanced'], ageBands: ['9-10','11-13','14+'], textForms: ['word-list','sentence','connected-short','multisyllabic'], label: 'مراجعة بنية الكلمة', instruction: 'الإشارة إلى الجزء المشترك بين كلمتين وذكر ما تمت ملاحظته بمساعدة المعلم.', evidence: E.MOR },
];

export function getGuidedOptions({ stage, need, level, age, textForm }) {
  return OPTIONS.filter(item => item.stage === stage && item.needs.includes(need) && item.levels.includes(level) && (!age || item.ageBands.includes(age)) && (!textForm || textForm === '__other' || item.textForms.includes(textForm)));
}

export function getObjectiveOptions({ need, level, age, textForm }) {
  return OBJECTIVES.filter(item => item.need === need && item.levels.includes(level) && (!age || item.ageBands.includes(age)) && (!textForm || textForm === '__other' || item.textForms.includes(textForm)));
}

export function getCatalogItem(id) {
  return [...OBJECTIVES, ...OPTIONS].find(item => item.id === id) ?? null;
}

export function getEvidenceFor(item) {
  if (!item?.evidence) return [];
  return item.evidence.sourceIds.map(id => EVIDENCE_SOURCES.find(source => source.id === id)).filter(Boolean);
}

export function textFormOptions(level, age) {
  return TEXT_FORMS.filter(item => item.levels.includes(level) && (!age || item.ageBands.includes(age)));
}

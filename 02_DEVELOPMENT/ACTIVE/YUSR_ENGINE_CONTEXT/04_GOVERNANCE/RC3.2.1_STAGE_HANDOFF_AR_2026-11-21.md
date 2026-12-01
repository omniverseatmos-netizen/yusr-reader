# محضر تسليم المرحلة — YUSR RC3.2.1 Integrated Staging

**التاريخ:** 21 نوفمبر 2026  
**نوع التسليم:** فرع تطوير مستقل، وليس إصدار إنتاج.

## القرار

توحيد وكيل RC3.2 الحي مع مكتبة RC3.1.4 الأصلية هو المسار المعتمد. لا تعديل على v10.8 أو ملفات RC3.1.4 الأصلية. تم إنشاء صفحة Live منفصلة ومسار Mock منفصل.

## أهم الملفات

- `03_RC3_2_1_INTEGRATED_STAGING/teacher-agent-live-staging.html` — واجهة الوكيل الحي.
- `03_RC3_2_1_INTEGRATED_STAGING/integrated-ui.mjs` — ربط الواجهة، حالة الموافقة والصوت والسجل.
- `03_RC3_2_1_INTEGRATED_STAGING/integrated-contract.mjs` — Pre-Proxy ومخطط/تحقق المخرجات.
- `03_RC3_2_1_INTEGRATED_STAGING/integrated-agent.mjs` — اتصال Gemini وTTS gated.
- `03_RC3_2_1_INTEGRATED_STAGING/integrated-catalog-adapter.mjs` — Adapter فوق المكتبة المرجعية، لا يكررها.
- `01_CANONICAL_RC3_1_4_LIBRARY/guided-teaching-library.mjs` — المصدر الوحيد للمكتبة.
- `02_LIVE_LAB_V0_2_RUNTIME/lab-core.mjs` و`net-policy.mjs` — صوت وسياسة شبكة موروثة من Live Lab v0.2.
- `04_RC3_1_4_MOCK_REFERENCE/` — مسار Mock المرجعي، مع إصلاح استدعاءات الدليل في هذه النسخة المنفصلة فقط.

## نتائج QA

- Live Lab v0.2 core: 6/6.
- RC3.1.4 Guided Library: PASS.
- RC3.1.4 Agent v0: 13/13.
- RC3.1.4 Schema/Audit: 29/29.
- RC3.2.1 Contract: 12/12 (بما فيها حارس تعارض حالة الجاهزية مع علامات المراجعة، وتثبيت عدد التركيبات عند 112).
- Integrated agent with mocked provider: PASS.
- Integrated UI with mocked DOM/provider: PASS.
- JS syntax, CSP host allowlist, and no browser-persistence APIs in live UI: PASS.

لا يمكن اعتماد خطة تحمل Review Flags؛ تتطلب حالة `needs_teacher_attention`. لا يوجد في هذه الجولة طلب Gemini حي أو TTS حي. لا يعتبر الاختبار الوهمي UAT حقيقيًا.

## قيود معروفة

- مفتاح API يدخل في ذاكرة الصفحة ويُرسل مباشرة إلى Google؛ هذا المسار لا يصلح للنشر العام.
- لا توجد مصادقة أو حصص أو سقف تكلفة أو إدارة مؤسسية.
- لا يوجد اعتماد M1 Vault دائم؛ مكونات MirrorVault/PrivacyAvatarProxy محفوظة كمرجع تاريخي وليست مستوردة في المسار الجديد.
- مراجعة الصوت العربية المستقلة غير منجزة.
- مراجعة تربوية مستقلة لأول ثلاث خطط لم تنفذ.
- اختبار Android Chrome لهذه الواجهة الجديدة لم ينفذ بعد.

## المطلوب في المرحلة التالية

1. Android UAT دون مفتاح API.
2. تجربة S1/S2/S3 على القوائم والحمولة المحلية فقط.
3. عند اجتياز ذلك: محاولة Gemini واحدة لكل سيناريو اصطناعي بمفتاح مؤقت محدود.
4. حفظ السجلات بدون المفتاح ومراجعة الاستجابات.
5. إنشاء صوت واحد بعد موافقة المعلم، ومراجعته من متحدث عربي.
6. مراجعة تربوية مستقلة لأول ثلاث خطط.

**لا يتم الدمج إلى إنتاج أو استخدام بيانات حقيقية قبل إغلاق بوابات الأمان والخصوصية والمراجعة.**

import {
  AnalysisResult,
  DraftedMemorandumResult,
  LegalMemoAlternativePath,
  LegalMemoAmbiguityItem,
  LegalMemoCategoryId,
  LegalMemoContext,
  ProcedureSuitabilityAlert,
  UserPartyRole,
} from '../types/legal';
import {
  evaluateSaudiAppealDeadline,
  MISSING_DATA_PLACEHOLDER,
} from './saudiDeadlineChecker';

export const MEMO_MISSING_PLACEHOLDER = '[غير مذكور في المستند - يُستكمل من ملف القضية]';

export const MEMO_MANDATORY_DISCLAIMER =
  'إخلاء مسؤولية: هذه المذكرة مسودة أولية مساعدة مُعدّة بالذكاء الاصطناعي استناداً إلى النص المرفق فقط دون إضافة وقائع من خارجه، وتحتاج إلى مراجعة وتدقيق محامٍ أو مختص نظامي قبل اعتمادها وتقديمها رسمياً للجهة القضائية المختصة.';

export interface LegalMemoOptionMeta {
  id: LegalMemoCategoryId;
  group: 'primary' | 'supplementary';
  title: string;
  shortTitle: string;
  subtitle: string;
  description: string;
  statutoryContext: string;
  defaultRole: string;
}

export interface DetectedDeedNature {
  isCriminal: boolean;
  isCommercial: boolean;
  isContracting: boolean;
  isRealEstate: boolean;
  isLabor: boolean;
  isPersonalStatus: boolean;
  isAdministrative: boolean;
  isAppellate: boolean;
  isSupreme: boolean;
  isFinal: boolean;
  hasEnforceableFormula: boolean;
  hasExpertReport: boolean;
  natureLabel: string;
}

/**
 * يتحقق مما إذا كان المستخدم قد رفع صكاً أو أدخل نصاً/بيانات قضائية حقيقية قبل التوليد،
 * لمنع إنتاج قوالب افتراضية جوفاء لا علاقة لها بالقضية.
 */
export function hasMeaningfulMemoSource(ctx: LegalMemoContext | null | undefined): boolean {
  if (!ctx) return false;
  const textCandidates = [
    ctx.verbatimVerdict,
    ctx.verbatimFacts,
    ctx.rawTextExcerpt,
    ctx.claimsOrCharges,
    ctx.reasoningSummary,
    ctx.firstInstanceJudgment,
  ]
    .map((v) => cleanOrUndefined(v))
    .filter(Boolean) as string[];

  if (textCandidates.some((t) => t.length >= 20)) return true;

  const metaCount = [
    cleanOrUndefined(ctx.caseNumber),
    cleanOrUndefined(ctx.deedNumber),
    cleanOrUndefined(ctx.courtName),
    cleanOrUndefined(ctx.plaintiff),
    cleanOrUndefined(ctx.defendant),
  ].filter(Boolean).length;

  return metaCount >= 2;
}

export function getUserPartyRoleLabel(role?: UserPartyRole): string {
  if (role === 'plaintiff') return 'المدّعي';
  if (role === 'defendant') return 'المدّعى عليه';
  return 'غير محدد';
}

export function getDefaultClientRoleForParty(
  memoTypeId: LegalMemoCategoryId,
  partyRole?: UserPartyRole
): string {
  if (partyRole === 'plaintiff') {
    if (memoTypeId === 'appeal_brief') return 'المستأنِف (المدّعي) / وكيله الشرعي';
    if (memoTypeId === 'reconsideration_petition') return 'الملتمس (المدّعي) / وكيله الشرعي';
    return 'المدّعي / وكيله الشرعي';
  }
  if (partyRole === 'defendant') {
    if (memoTypeId === 'appeal_brief') return 'المستأنِف (المدّعى عليه) / وكيله الشرعي';
    if (memoTypeId === 'reconsideration_petition') return 'الملتمس (المدّعى عليه) / وكيله الشرعي';
    return 'المدّعى عليه / وكيله الشرعي';
  }
  const opt = LEGAL_MEMO_OPTIONS.find((o) => o.id === memoTypeId);
  return opt?.defaultRole || 'أحد أطراف الدعوى / وكيله الشرعي';
}

export const LEGAL_MEMO_OPTIONS: LegalMemoOptionMeta[] = [
  {
    id: 'defense_reply',
    group: 'primary',
    title: 'مذكرة رد / مذكرة دفاع',
    shortTitle: 'مذكرة رد / دفاع',
    subtitle: 'بعد التحليل والتصنيف — دفوع شكلية وموضوعية',
    description:
      'تعرض ملخص الوقائع كما وردت في المستند حرفياً دون تحريف، وتفرّق بين الدفوع الشكلية والموضوعية، وتعرض الأسانيد والحجج المرتبطة بوقائع الدعوى وتقرير الخبرة أو الأدلة وتختم بطلبات محددة.',
    statutoryContext: 'نظام المرافعات الشرعية / نظام الإجراءات الجزائية / نظام الإثبات',
    defaultRole: 'المدعى عليه / وكيله الشرعي',
  },
  {
    id: 'appeal_brief',
    group: 'primary',
    title: 'مذكرة / لائحة استئناف',
    shortTitle: 'لائحة استئناف',
    subtitle: 'الاعتراض على الحكم ضمن المدة النظامية (30 يوماً / 10 أيام مستعجل)',
    description:
      'تُصاغ للاعتراض على الحكم الابتدائي ضمن المدة النظامية، وتعرض منطوق الحكم ومواضع الاعتراض في الأسباب والتسبيب وأسباب الاستئناف وطلبات المستأنِف مع تنبيه صريح بالتحقق من المدة النظامية المتبقية.',
    statutoryContext: 'المادة (187) مرافعات شرعية / المادة (194) إجراءات جزائية / المادة (79) محاكم تجارية',
    defaultRole: 'المستأنِف (المحكوم ضده) / وكيله الشرعي',
  },
  {
    id: 'reconsideration_petition',
    group: 'primary',
    title: 'مذكرة التماس إعادة نظر',
    shortTitle: 'التماس إعادة نظر',
    subtitle: 'بعد اكتساب القطعية أو انتهاء مدة الاعتراض',
    description:
      'تُبرز عند تجاوز مدة الاستئناف أو اكتساب الحكم القطعية، وتوضح سبب الالتماس المعتبر نظاماً وبدء احتساب مدته (30 يوماً) من تاريخ العلم بالسبب، أو تعرض البدائل النظامية المستقلة عند عدم ظهور سبب واضح.',
    statutoryContext: 'المادة (200-201) مرافعات شرعية / المادة (204) إجراءات جزائية',
    defaultRole: 'الملتمس / وكيله الشرعي',
  },
  {
    id: 'expert_report_comment',
    group: 'supplementary',
    title: 'مذكرة تعقيب على تقرير الخبرة',
    shortTitle: 'تعقيب على تقرير الخبرة',
    subtitle: 'نموذج مساند — مناقشة التقرير الفني أو المحاسبي أو الهندسي',
    description:
      'تُفند أو تُعقب على ما ورد في تقرير الخبرة المذكور في المستند، مع بيان أوجه القصور الفني أو إغفال المستندات وطلب إعادة المأمورية للخبير أو ندب خبير آخر.',
    statutoryContext: 'نظام الإثبات (أحكام الخبرة المواد 110 - 122)',
    defaultRole: 'أحد أطراف الدعوى / وكيله الشرعي',
  },
  {
    id: 'incidental_requests_defense',
    group: 'supplementary',
    title: 'مذكرة بدفاع أو طلبات عارضة',
    shortTitle: 'دفاع / طلبات عارضة',
    subtitle: 'نموذج مساند — إبداء طلبات عارضة أو متقابلة مرتبطة بالدعوى',
    description:
      'تقدم طلبات عارضة أو دفاعاً تكميلياً مرتبطاً بالدعوى الأصلية وفق الضوابط النظامية لقبول الطلبات العارضة قبل إقفال باب المرافعة.',
    statutoryContext: 'المواد (82 - 85) من نظام المرافعات الشرعية',
    defaultRole: 'مقدم الطلب العارض / وكيله الشرعي',
  },
  {
    id: 'correction_interpretation_request',
    group: 'supplementary',
    title: 'طلب تصحيح أو تفسير حكم',
    shortTitle: 'تصحيح / تفسير حكم',
    subtitle: 'نموذج مساند — تصحيح خطأ مادي كتابي/حسابي أو تفسير غموض المنطوق',
    description:
      'يُقدم للدائرة مصدرة الحكم لتصحيح ما وقع في الصك من أخطاء مادية بحتة كتابية أو حسابية، أو لتفسير غموض أو لبس ورد في منطوق الحكم، مع مراعاة طبيعة الصك (حقوقي/جزائي/استئناف).',
    statutoryContext: 'المواد (171 - 173) مرافعات شرعية (والمادة 218 إجراءات جزائية للقضايا الجزائية)',
    defaultRole: 'طالب التصحيح أو التفسير / وكيله الشرعي',
  },
];

function cleanOrUndefined(val?: string | null): string | undefined {
  if (!val) return undefined;
  const trimmed = String(val).trim();
  if (
    !trimmed ||
    trimmed === MISSING_DATA_PLACEHOLDER ||
    trimmed === MEMO_MISSING_PLACEHOLDER ||
    trimmed === 'غير مذكور' ||
    trimmed === 'غير محدد' ||
    trimmed === 'غير مذكورة' ||
    trimmed === '(غير مذكور)' ||
    trimmed === 'غير مذكور في نص الصك المرفق' ||
    trimmed === '(غير مذكور في نص الصك المرفق)' ||
    trimmed === 'لا يوجد'
  ) {
    return undefined;
  }
  return trimmed;
}

export function valueOrPlaceholder(val?: string | null): string {
  return cleanOrUndefined(val) || MEMO_MISSING_PLACEHOLDER;
}

function buildPenaltiesSummaryFromObject(penalties?: Record<string, any> | null): string | undefined {
  if (!penalties || typeof penalties !== 'object') return undefined;
  const entries: Array<[string, any]> = [
    ['السجن', penalties.السجن],
    ['الغرامة', penalties.الغرامة],
    ['المنع من السفر', penalties.المنع_من_السفر],
    ['المصادرة', penalties.المصادرة],
    ['عقوبات أو التزامات أخرى', penalties.اشياء_اخرى],
  ];
  const parts = entries
    .map(([label, raw]) => {
      const cleaned = cleanOrUndefined(raw);
      return cleaned ? `${label}: ${cleaned}` : null;
    })
    .filter(Boolean) as string[];
  return parts.length > 0 ? parts.join(' | ') : undefined;
}

/**
 * تصنيف عام لطبيعة الصك أو المستند (جزائي / تجاري / عمالي / أحوال شخصية / إداري / استئناف / نهائي / واجب النفاذ)
 * ينطبق على أي صك يرفعه المستخدم دون ربطه بقضية محددة.
 */
export function detectDeedNature(ctx: LegalMemoContext | null): DetectedDeedNature {
  const combined = [
    ctx?.courtName,
    ctx?.circuitName,
    ctx?.caseClassification,
    ctx?.plaintiff,
    ctx?.claimsOrCharges,
    ctx?.verbatimFacts,
    ctx?.verbatimVerdict,
    ctx?.firstInstanceJudgment,
    ctx?.appealReasonsAndEffect,
    ctx?.finalityAndEnforcementStatus,
    ctx?.penaltiesSummary,
    ctx?.deadlineStatusLabel,
    ctx?.deadlineStatusDetail,
    ctx?.rawTextExcerpt,
    ...(ctx?.explicitStatutesInDocument || []),
  ]
    .filter(Boolean)
    .join(' \n ');

  // استبعاد عبارة "شرط جزائي / الشرط الجزائي" من التصنيف الجنائي لأنها مصطلح عقدي مدني/تجاري
  const sanitizedForCriminalCheck = combined.replace(/(?:ال)?شرط\s+(?:ال)?جزائي/gu, '');

  const isCriminal =
    /المحكمة\s+الجزائية|دائرة\s+جزائية|الدائرة\s+الجزائية|قضية\s+جزائية|دعوى\s+جزائية|النيابة\s+العامة|المدعي\s+العام|نظام\s+الإجراءات\s+الجزائية|مكافحة\s+المخدرات|الجرائم\s+المعلوماتية|تعزير|إدانة\s+المدعى\s+عليه|عقوبة\s+السجن|بالسجن|منعه\s+من\s+السفر|المنع\s+من\s+السفر|حق\s+عام|تلبس|محضر\s+القبض|القبض\s+على\s+المتهم/u.test(
      sanitizedForCriminalCheck
    );
  const isContracting =
    !isCriminal &&
    /عقد\s+مقاولة|مقاولات|مقاول|أعمال\s+بناء|إنشاء\s+(?:فيلا|مبنى|مشروع)|عيوب\s+تنفيذ|نسبة\s+الإنجاز|مستخلصات|أعمال\s+إنشائية|عظم|تشطيب/u.test(
      combined
    );
  const isRealEstate =
    !isCriminal &&
    !isContracting &&
    /عقد\s+إيجار|إخلاء\s+عقار|أجرة\s+المثل|صك\s+ملكية|إفراغ\s+عقار|دعوى\s+عقارية|عقار/u.test(
      combined
    );
  const isCommercial =
    !isCriminal &&
    /المحكمة\s+التجارية|الدائرة\s+التجارية|قضية\s+تجارية|نظام\s+المحاكم\s+التجارية|عقد\s+تجاري|سجل\s+تجاري|أوراق\s+تجارية/u.test(
      combined
    );
  const isLabor =
    !isCriminal &&
    /المحكمة\s+العمالية|الدائرة\s+العمالية|دعوى\s+عمالية|نظام\s+العمل|مكافأة\s+نهاية\s+الخدمة|فصل\s+تعسفي/u.test(
      combined
    );
  const isPersonalStatus =
    !isCriminal &&
    /محكمة\s+الأحوال\s+الشخصية|الأحوال\s+الشخصية|نظام\s+الأحوال\s+الشخصية|نفقة|حضانة|فسخ\s+نكاح|خلع|طلاق/u.test(
      combined
    );
  const isAdministrative =
    /ديوان\s+المظالم|المحكمة\s+الإدارية|المرافعات\s+أمام\s+ديوان\s+المظالم/u.test(combined);

  const courtIdentity = `${ctx?.courtName || ''} ${ctx?.circuitName || ''}`;
  const isSupreme =
    Boolean(ctx?.isSupremeCourtDeed) || /المحكمة\s+العليا/u.test(courtIdentity);
  const isAppellate =
    Boolean(ctx?.isAppellateDeed) ||
    /محكمة\s+الاستئناف|الدائرة\s+الاستئنافية|دائرة\s+الاستئناف/u.test(courtIdentity) ||
    /حكم\s+الاستئناف|أيدت\s+الدائرة|تأييد\s+الحكم|تعديل\s+الحكم\s+الابتدائي|نقض\s+الحكم\s+الابتدائي|إلغاء\s+الحكم\s+الابتدائي|مؤيد\s+من\s+الاستئناف/u.test(
      combined
    );
  const strippedNegatedFinality = combined.replace(
    /(?:غير\s+نهائي|ليس\s+نهائي(?:اً)?|غير\s+قطعي|لم\s+يكتسب\s+(?:الصفة\s+)?(?:القطعية|النهائية)|لم\s+تكتسب\s+(?:الصفة\s+)?(?:القطعية|النهائية)|لا\s+يزال\s+ابتدائياً|قابل\s+للاستئناف\s+ولم\s+يصبح\s+نهائياً)/gu,
    ' '
  );
  const hasEnforceableFormula =
    Boolean(ctx?.hasEnforceableFormula) ||
    /الصيغة\s+التنفيذية|مذيل\s+بالصيغة\s+التنفيذية|يُطلب\s+من\s+كافة\s+الوزارات|يطلب\s+من\s+كافة\s+الوزارات|الأجهزة\s+الحكومية\s+الأخرى\s+العمل\s+على\s+تنفيذ|استعمال\s+القوة\s+الجبرية|النسخة\s+التنفيذية|ختم\s+التنفيذ|واجب\s+النفاذ|واجب\s+التنفيذ|النفاذ\s+المعجل|سند\s+تنفيذي|صالح\s+للتنفيذ/u.test(
      strippedNegatedFinality
    );
  const isFinal =
    Boolean(ctx?.isFinalOrDeadlineExceeded) ||
    isSupreme ||
    hasEnforceableFormula ||
    /اكتسب\s+(?:الحكم\s+)?(?:الصفة\s+)?(?:النهائية|القطعية)|اكتسبت\s+(?:الصفة\s+)?(?:النهائية|القطعية)|مكتسب(?:ة)?\s+(?:لل)?قطعية|أصبح\s+(?:الحكم\s+)?نهائياً|حاز\s+قوة\s+الأمر\s+المقضي|بمضي\s+المدة|بمضي\s+مدة\s+الاعتراض|بفوات\s+مدة\s+الاعتراض|فوات\s+مدة\s+الاعتراض|تأييد\s+الحكم\s+الابتدائي|مؤيد\s+من\s+الاستئناف|حكم\s+نهائي|حكماً\s+نهائياً|نهائي\s+واجب\s+النفاذ|نهائي\s+واجب\s+التنفيذ|قطعي(?:ة)?|غير\s+قابل\s+للاعتراض|نهائي\s+بات/u.test(
      strippedNegatedFinality
    );
  const hasJudgmentMarkers =
    Boolean(ctx?.isJudgmentDeed) ||
    isSupreme ||
    isAppellate ||
    isFinal ||
    hasEnforceableFormula ||
    /صك\s+حكم|حكمت\s+الدائرة|حكمت\s+المحكمة|قضت\s+الدائرة|قررت\s+الدائرة|منطوق\s+الحكم|نص\s+الحكم|فلهذه\s+الأسباب\s+(?:حكمت|قضت|قررت)/u.test(
      combined
    );
  const hasExpertReport =
    Boolean(cleanOrUndefined(ctx?.expertReportDetails)) ||
    /تقرير\s+الخبير|تقرير\s+الخبرة|الخبير\s+المحاسبي|الخبير\s+الهندسي|جهة\s+الخبرة|منصة\s+خبرة|ندب\s+خبير/u.test(
      combined
    );

  const domainPart = isCriminal
    ? 'جزائي'
    : isCommercial && isContracting
    ? 'تجاري / مقاولات'
    : isCommercial
    ? 'تجاري'
    : isContracting
    ? 'حقوقي / عقد مقاولة'
    : isRealEstate
    ? 'حقوقي / عقاري'
    : isLabor
    ? 'عمالي'
    : isPersonalStatus
    ? 'أحوال شخصية'
    : isAdministrative
    ? 'إداري (ديوان المظالم)'
    : 'حقوقي / مدني';

  const stagePart = isSupreme
    ? 'صادر عن المحكمة العليا'
    : isAppellate
    ? 'استئناف'
    : hasJudgmentMarkers
    ? isFinal
      ? 'حكم قضائي'
      : 'ابتدائي'
    : 'مستند / أوراق دعوى';

  const finalityPart = hasEnforceableFormula
    ? 'نهائي ومذيل بالصيغة التنفيذية / واجب النفاذ'
    : isFinal
    ? 'نهائي / مكتسب القطعية'
    : hasJudgmentMarkers
    ? 'ابتدائي ضمن نطاق الفحص'
    : '';

  return {
    isCriminal,
    isCommercial,
    isContracting,
    isRealEstate,
    isLabor,
    isPersonalStatus,
    isAdministrative,
    isAppellate,
    isSupreme,
    isFinal,
    hasEnforceableFormula,
    hasExpertReport,
    natureLabel: [stagePart, domainPart, finalityPart].filter(Boolean).join(' — '),
  };
}

/**
 * استخراج مواضع الغموض أو التباين أو الحساب من نص الصك نفسه بشكل عام لأي صك قضائي،
 * مع تحديد ما يلزم التحقق منه من ملف القضية أو ملاحظات المستخدم بدقة.
 */
export function extractStructuredAmbiguitiesForMemo(
  ctx: LegalMemoContext | null,
  userNotes?: string
): LegalMemoAmbiguityItem[] {
  const items: LegalMemoAmbiguityItem[] = [];
  const seenKeys = new Set<string>();

  const pushUnique = (key: string, item: LegalMemoAmbiguityItem) => {
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    items.push(item);
  };

  const verdict = cleanOrUndefined(ctx?.verbatimVerdict) || '';
  const penalties = cleanOrUndefined(ctx?.penaltiesSummary) || '';
  const firstInstance = cleanOrUndefined(ctx?.firstInstanceJudgment) || '';
  const appealEffect = cleanOrUndefined(ctx?.appealReasonsAndEffect) || '';
  const finalityText = cleanOrUndefined(ctx?.finalityAndEnforcementStatus) || '';
  const facts = cleanOrUndefined(ctx?.verbatimFacts || ctx?.rawTextExcerpt) || '';
  const fullText = [verdict, penalties, firstInstance, appealEffect, finalityText, facts].join('\n');

  // 1) تضمين نقاط الغموض المستخرجة مسبقاً من محرك التحليل
  if (Array.isArray(ctx?.ambiguityPoints)) {
    ctx.ambiguityPoints.forEach((rawPoint, idx) => {
      const cleaned = cleanOrUndefined(rawPoint);
      if (!cleaned) return;
      const key = cleaned.slice(0, 48);
      let verificationNeeded =
        'مراجعة ملف القضية ومحاضر الجلسات أو قرارات التنفيذ للتحقق من التفصيل المفقود وتثبيته قبل تقديم الطلب.';
      if (/سجن|إيقاف|توقيف/u.test(cleaned)) {
        verificationNeeded =
          'التحقق من تاريخ بدء الإيقاف الفعلي وبيان مدد التوقيف السابقة لدى إدارة السجون / دائرة التنفيذ الجزائي ومطابقتها مع تاريخ انتهاء المحكومية.';
      } else if (/سفر|تبعية/u.test(cleaned)) {
        verificationNeeded =
          'التثبت من النص النظامي والملف حول تاريخ بدء سريان المنع من السفر (من انتهاء تنفيذ السجن أم من تاريخ اكتساب الحكم القطعية) وجهة تنفيذه.';
      } else if (/استئناف|ابتدائي|تعديل/u.test(cleaned)) {
        verificationNeeded =
          'مقارنة نسخة صك الحكم الابتدائي بصك حكم الاستئناف لحصر البنود المعدّلة والبنود المؤيّدة بدقة قبل صياغة الطلب النهائي.';
      } else if (/مبلغ|ريال|غرامة|حساب/u.test(cleaned)) {
        verificationNeeded =
          'مراجعة كشف الحساب والفواتير أو منطوق الصك للتأكد من تطابق المجموع الحسابي وعدم وجود ازدواج أو خطأ رقمي.';
      }
      pushUnique(`ctx_${idx}_${key}`, {
        topic: cleaned.length > 90 ? `${cleaned.slice(0, 88)}...` : cleaned,
        detailsFromDeed: cleaned,
        verificationNeeded,
      });
    });
  }

  // 2) فحص آلي عام لنص الصك لاكتشاف نقاط الحساب أو التباين إذا لم تكن مضافة مسبقاً
  const hasPrison = /(?:السجن|سجن|حبس|إيقاف|توقيف)\s*(?:لمدة|مدة|تبلغ)?\s*[^\n،.؛]{0,45}/u.test(fullText);
  const hasTravelBan = /(?:المنع\s+من\s+السفر|منعه?\s+من\s+السفر)[^\n،.؛]{0,60}/u.test(fullText);
  const hasFine = /(?:غرامة\s+مالية|غرامة\s+قدرها|بغرامة)[^\n،.؛]{0,50}/u.test(fullText);
  const hasConfiscation = /(?:مصادرة|إتلاف)[^\n،.؛]{0,50}/u.test(fullText);
  const hasPriorDetentionWord = /(?:إيقاف|توقيف|موقوف|منذ\s+تاريخ|يُحتسب|تُحتسب|احتساب)/u.test(fullText);

  if (hasPrison && !items.some((i) => /سجن|إيقاف|توقيف/u.test(i.detailsFromDeed))) {
    const prisonMatch = fullText.match(/(?:السجن|سجن|حبس)[^\n.؛]{0,90}/u);
    pushUnique('prison_duration_calc', {
      topic: 'آلية احتساب مدة السجن وبدء سريانها ومدد التوقيف السابقة',
      detailsFromDeed: prisonMatch
        ? `ورد في نص الصك ما يتعلق بعقوبة السجن: «${prisonMatch[0].trim()}»${
            hasPriorDetentionWord ? ' مع إشارة إلى الإيقاف أو الاحتساب.' : ' دون تفصيل حسابي كامل لتاريخ بدء التنفيذ أو مدد الإيقاف السابقة في النص المتاح.'
          }`
        : 'يتضمن الصك عقوبة سالبة للحرية تستوجب التحقق من آلية احتساب بدايتها ومدد الإيقاف السابقة.',
      verificationNeeded:
        'يُستكمل من ملف القضية وبيان إدارة السجون/التنفيذ الجزائي: تاريخ القبض أو الإيقاف الفعلي، مدد الإفراج المؤقت إن وجدت، وهل تضمن الحكم احتساب مدة الإيقاف ضمن المدة المحكوم بها.',
    });
  }

  if (hasTravelBan && !items.some((i) => /سفر/u.test(i.detailsFromDeed))) {
    const travelMatch = fullText.match(/(?:المنع\s+من\s+السفر|منعه?\s+من\s+السفر)[^\n.؛]{0,90}/u);
    pushUnique('travel_ban_start', {
      topic: 'العقوبة التبعية (المنع من السفر) وتاريخ بدء سريانها',
      detailsFromDeed: travelMatch
        ? `ورد في الصك: «${travelMatch[0].trim()}»${
            hasPrison
              ? ' بالتزامن مع عقوبة السجن، مما يستدعي إيضاح تاريخ بدء احتساب المنع من السفر (هل يبدأ بعد انتهاء تنفيذ السجن فعلياً أم من تاريخ اكتساب القطعية).'
              : ' ويستدعي التحقق من تاريخ بدء سريان المنع من السفر وآلية رفعه بانتهاء مدته.'
          }`
        : 'يتضمن الصك عقوبة المنع من السفر وتحتاج إلى إيضاح بداية سريانها مقارنة بباقي العقوبات.',
      verificationNeeded:
        'يُتحقق من نص منطوق الصك الأصلي ومنصة أبشر/دائرة التنفيذ الجزائي لتحديد تاريخ بدء سريان المنع من السفر ومطابقته مع انتهاء العقوبة الأصلية.',
    });
  }

  const penaltyCount = [hasPrison, hasTravelBan, hasFine, hasConfiscation].filter(Boolean).length;
  if (
    penaltyCount >= 2 &&
    !items.some((i) => /تداخل|تبعية|أصلية/u.test(i.topic))
  ) {
    pushUnique('primary_vs_accessory_penalties', {
      topic: 'العلاقة بين العقوبات الأصلية والتبعية وترتيب تنفيذها',
      detailsFromDeed: penalties
        ? `اجتمعت في الصك عدة عقوبات/التزامات: (${penalties})، ما يستلزم التحقق من استقلال كل عقوبة أو تبعيتها وترتيب تنفيذها.`
        : 'يتضمن الصك أكثر من عقوبة أصلية وتبعية تستلزم التحقق من نطاق وآلية تنفيذ كل منها دون لبس.',
      verificationNeeded:
        'يُتحقق من ملف التنفيذ ونسخة الصك الكاملة بشأن ما إذا كانت العقوبات التبعية تتأثر بتعديل العقوبة الأصلية أو الإعفاء/العفو.',
    });
  }

  const hasAppealModification =
    Boolean(appealEffect || firstInstance) &&
    /(?:تعديل|تخفيف|تشديد|إلغاء|نقض|عدلت|أيدت\s+مع|تأييد\s+جزئي|خلاف\s+ما\s+قضت)/u.test(
      `${appealEffect} ${verdict} ${firstInstance}`
    );
  if (hasAppealModification && !items.some((i) => /الاستئناف.*الابتدائي|الابتدائي.*الاستئناف/u.test(i.topic))) {
    pushUnique('appeal_vs_first_instance', {
      topic: 'أثر حكم الاستئناف على بنود الحكم الابتدائي',
      detailsFromDeed: `يشير الصك إلى علاقة تعديل أو تأييد جزئي بين الحكم الابتدائي وحكم الاستئناف (${
        appealEffect || firstInstance
      })، مما يقتضي حصر البنود التي شملها التعديل والبنود التي بقيت سارية من الحكم الابتدائي.`,
      verificationNeeded:
        'تُرفق نسخة الحكم الابتدائي مع صك الاستئناف لمقارنة كل فقرة من المنطوق والتأكد من عدم بقاء أي تعارض أو غموض عند التنفيذ.',
    });
  }

  const amountMatches = fullText.match(/\d[\d,٬.]{1,}\s*(?:ريال|ر\.س|ألف\s+ريال|مليون\s+ريال)/gu) || [];
  const uniqueAmounts = Array.from(new Set(amountMatches.map((m) => m.trim())));
  if (uniqueAmounts.length >= 2 && !items.some((i) => /حسابي|مبالغ|ريال/u.test(i.topic))) {
    pushUnique('financial_amounts_audit', {
      topic: 'التدقيق الحسابي للمبالغ المالية المتعددة في الصك',
      detailsFromDeed: `وردت عدة مبالغ مالية في نص الصك (${uniqueAmounts.slice(0, 4).join(' ، ')})، مما يستدعي التأكد من سلامة الجمع أو الخصم وعدم وجود خطأ حسابي أو تداخل بين المبالغ.`,
      verificationNeeded:
        'يُراجع كشف الحساب أو تقرير الخبرة المحاسبي في ملف القضية لمطابقة الأرقام الإجمالية والجزئية في الحيثيات مع المنطوق.',
    });
  }

  if (
    ctx?.isJudgmentDeed &&
    !cleanOrUndefined(ctx?.receiptDate) &&
    !items.some((i) => /تاريخ\s+استلام/u.test(`${i.topic} ${i.detailsFromDeed}`))
  ) {
    pushUnique('missing_receipt_date', {
      topic: 'تاريخ استلام نسخة الصك أو تاريخ اكتساب القطعية',
      detailsFromDeed:
        'لم يرد تاريخ استلام نسخة الحكم عبر منصة ناجز صراحةً في نص الصك المرفق، وهو عنصر جوهري لضبط المواعيد الإجرائية وحساب بدايات المدد.',
      verificationNeeded:
        'يُتحقق من سجل التبليغات وتسليم نسخة الحكم في بوابة ناجز لتحديد التاريخ الدقيق للاستلام أو لاكتساب الصفة النهائية.',
    });
  }

  const cleanedNotes = cleanOrUndefined(userNotes);
  if (cleanedNotes) {
    pushUnique('user_notes_point', {
      topic: 'موضع إشكال أو ملاحظة مضافة من مقدم الطلب',
      detailsFromDeed: cleanedNotes,
      verificationNeeded:
        'مطابقة هذه الملاحظة مع أصل الصك وأوراق ملف القضية والمستندات المؤيدة قبل التقديم الرسمي.',
    });
  }

  return items;
}

/**
 * تقييم ملاءمة نوع المذكرة والنظام السعودي المستند إليه لطبيعة الصك (جزائي / حقوقي / تجاري / استئناف / نهائي).
 */
export function evaluateProcedureAndStatuteSuitability(
  memoTypeId: LegalMemoCategoryId,
  ctx: LegalMemoContext | null
): ProcedureSuitabilityAlert {
  const nature = detectDeedNature(ctx);

  const baseStatutes = nature.isCriminal
    ? [
        'نظام الإجراءات الجزائية',
        'المادة (218) من نظام الإجراءات الجزائية (الإحالة التكميلية لنظام المرافعات الشرعية فيما لم يرد فيه نص وبما لا يتعارض مع طبيعة الدعوى الجزائية)',
      ]
    : nature.isCommercial && nature.isContracting
    ? ['نظام المحاكم التجارية', 'نظام المعاملات المدنية (أحكام عقد المقاولة)', 'نظام الإثبات']
    : nature.isCommercial
    ? ['نظام المحاكم التجارية', 'نظام المرافعات الشرعية', 'نظام الإثبات']
    : nature.isContracting
    ? ['نظام المعاملات المدنية (أحكام عقد المقاولة والالتزامات التعاقدية)', 'نظام المرافعات الشرعية', 'نظام الإثبات']
    : nature.isRealEstate
    ? ['نظام المعاملات المدنية (أحكام الإيجار والملكية)', 'نظام المرافعات الشرعية', 'نظام الإثبات']
    : nature.isLabor
    ? ['نظام العمل', 'نظام المرافعات الشرعية', 'نظام الإثبات']
    : nature.isPersonalStatus
    ? ['نظام الأحوال الشخصية', 'نظام المرافعات الشرعية', 'نظام الإثبات']
    : nature.isAdministrative
    ? ['نظام المرافعات أمام ديوان المظالم']
    : ['نظام المعاملات المدنية', 'نظام المرافعات الشرعية', 'نظام الإثبات'];

  if (memoTypeId === 'appeal_brief') {
    if (nature.isSupreme) {
      return {
        level: 'mismatch',
        title: 'تنبيه إجرائي حرج: الصك صادر عن المحكمة العليا ولا يقبل الاستئناف',
        summary: `طبيعة الصك المرصودة (${nature.natureLabel}) تشير إلى صدور الحكم عن المحكمة العليا؛ وبناءً عليه لا يصح نظاماً تقديم لائحة استئناف عليه.`,
        recommendedStatutes: nature.isCriminal
          ? ['المادة (204) من نظام الإجراءات الجزائية', 'المادة (218) إجراءات جزائية مع المواد (171 - 173) مرافعات شرعية']
          : ['المادة (200) من نظام المرافعات الشرعية', 'المواد (171 - 173) من نظام المرافعات الشرعية'],
        suggestedAlternativeMemo: 'reconsideration_petition',
        suggestedActionText:
          'تحقق من توافر أحد الأسباب الحصرية لالتماس إعادة النظر، أو قدّم طلباً لتصحيح/تفسير المنطوق فقط إذا وُجد خطأ مادي أو لبس ظاهر.',
      };
    }

    if (nature.isAppellate) {
      return {
        level: 'mismatch',
        title: 'تنبيه إجرائي: الصك حكم استئناف ولا يُطعن فيه بلائحة استئناف جديدة',
        summary: `الصك المرفق ذو طبيعة (${nature.natureLabel}) وصادر عن محكمة الاستئناف؛ لذا فإن قالب «لائحة الاستئناف» غير ملائم لإعادة الطعن أمام الاستئناف، بل يكون المسار النظامي هو دراسة «طلب النقض أمام المحكمة العليا» خلال المدة النظامية، أو «التماس إعادة النظر» عند توافر سببه الحصري، أو «طلب تصحيح/تفسير» عند وجود خطأ مادي أو غموض.`,
        recommendedStatutes: nature.isCriminal
          ? [
              'المادة (198) من نظام الإجراءات الجزائية (النقض أمام المحكمة العليا)',
              'المادة (204) من نظام الإجراءات الجزائية (التماس إعادة النظر)',
            ]
          : nature.isCommercial
          ? [
              'نظام المحاكم التجارية وأحكام النقض أمام المحكمة العليا (م 193 مرافعات)',
              'المادة (86) من نظام المحاكم التجارية والمادة (200) مرافعات شرعية',
            ]
          : [
              'المادة (193) من نظام المرافعات الشرعية (النقض أمام المحكمة العليا)',
              'المادة (200) من نظام المرافعات الشرعية (التماس إعادة النظر)',
            ],
        suggestedAlternativeMemo: 'reconsideration_petition',
        suggestedActionText:
          'راجع تاريخ استلام صك الاستئناف للتحقق من إمكانية «طلب النقض أمام المحكمة العليا»، أو استخدم «التماس إعادة النظر» أو «طلب تصحيح/تفسير حكم» بحسب الغرض الفعلي.',
      };
    }

    if (nature.isFinal) {
      return {
        level: 'mismatch',
        title: 'تنبيه إجرائي: الحكم مكتسب القطعية أو متجاوز لمدة الاستئناف',
        summary: `تُظهر بيانات الصك (${nature.natureLabel}) اكتسابه الصفة النهائية أو انقضاء مهلة الاستئناف، ما قد يعرض لائحة الاستئناف لعدم القبول شكلاً ما لم يثبت في ناجز أن المدة لا تزال سارية.`,
        recommendedStatutes: nature.isCriminal
          ? ['المادة (194) والمادة (204) من نظام الإجراءات الجزائية']
          : ['المادة (187) والمادة (200) من نظام المرافعات الشرعية'],
        suggestedAlternativeMemo: 'reconsideration_petition',
        suggestedActionText:
          'تحقق من تاريخ التبليغ الفعلي في ناجز، وإذا تأكد فوات المدة فانتقل إلى «التماس إعادة النظر» أو «طلب تصحيح/تفسير حكم» عند وجود خطأ مادي أو غموض.',
      };
    }

    return {
      level: 'compatible',
      title: 'ملاءمة الإجراء والنظام: لائحة الاستئناف متوافقة مع طبيعة الحكم الابتدائي',
      summary: `تمت مواءمة السند النظامي للائحة الاستئناف مع طبيعة الصك (${nature.natureLabel}) مع مراعاة التحقق من تاريخ الاستلام الفعلي في ناجز.`,
      recommendedStatutes: nature.isCriminal
        ? ['المادة (194) من نظام الإجراءات الجزائية', 'نظام الإجراءات الجزائية ولائحته التنفيذية']
        : nature.isCommercial
        ? ['المادة (79) من نظام المحاكم التجارية', 'المادة (187) من نظام المرافعات الشرعية']
        : ['المادة (187) من نظام المرافعات الشرعية', 'نظام الإثبات'],
      suggestedActionText:
        'تأكد من تقديم اللائحة خلال المدة النظامية (30 يوماً للحكم العادي أو 10 أيام للمستعجل) من اليوم التالي لتسليم نسخة الحكم.',
    };
  }

  if (memoTypeId === 'correction_interpretation_request') {
    if (nature.isCriminal) {
      return {
        level: 'review_needed',
        title: 'مراجعة نظامية وإجرائية مطلوبة: الصك ذو طبيعة جزائية',
        summary: `طبيعة الصك المرصودة هي (${nature.natureLabel}). يُنبّه نظاماً إلى أن المواد (171 - 173) من نظام المرافعات الشرعية لا تُطبّق تلقائياً بمعزل عن النظام الجزائي، بل تُستحضر بصفتها نصوصاً تكميلية عبر المادة (218) من نظام الإجراءات الجزائية وبما لا يتعارض مع طبيعة الدعوى الجزائية. كما يقتصر طلب التصحيح أو التفسير على الأخطاء المادية البحتة أو تفسير غموض المنطوق دون المساس بموضوع الحكم، في حين أن حساب مدد التوقيف وتنفيذ السجن والمنع من السفر قد يتطلب أيضاً مراجعة دائرة التنفيذ الجزائي أو إدارة السجون.`,
        recommendedStatutes: [
          'المادة (218) من نظام الإجراءات الجزائية (الإحالة التكميلية لأحكام نظام المرافعات الشرعية)',
          'المواد (171 و172 و173) من نظام المرافعات الشرعية (تكميلياً للتصحيح والتفسير)',
          'أحكام التنفيذ الجزائي واحتساب مدد الإيقاف في نظام الإجراءات الجزائية ولائحته التنفيذية',
        ],
        suggestedActionText:
          'تحقق مع محامٍ مختص من كون المطلب يتعلق بغموض حقيقي في المنطوق أو خطأ مادي كتابي/حسابي يُرفع للدائرة مصدرة الحكم (الاستئناف أو الابتدائية حسب موضع اللبس)، وليس اعتراضاً موضوعياً يستوجب النقض أو الالتماس أو مراجعة جهة التنفيذ الجزائي.',
      };
    }

    if (nature.isAppellate) {
      return {
        level: 'review_needed',
        title: 'ملاحظة إجرائية: تحديد الدائرة المختصة بطلب التصحيح أو التفسير في الصك الاستئنافي',
        summary: `الصك صادر عن محكمة الاستئناف (${nature.natureLabel}). يجب التحقق مما إذا كان الخطأ المادي أو الغموض وارداً في منطوق حكم الاستئناف (فيُرفع الطلب لدائرة الاستئناف) أم في بند لم يمسه الاستئناف من الحكم الابتدائي، مع تقيّد الطلب بعدم المساس بجوهر الحكم.`,
        recommendedStatutes: [
          ...baseStatutes,
          'المواد (171 - 173) من نظام المرافعات الشرعية',
        ],
        suggestedActionText:
          'وجّه الطلب للدائرة التي صدر عنها الموضع محل اللبس أو الخطأ الحسابي، وأرفق مقارنة واضحة بين الحكم الابتدائي وحكم الاستئناف عند الحاجة.',
      };
    }

    return {
      level: 'compatible',
      title: 'ملاءمة الإجراء والنظام: طلب التصحيح أو التفسير ملائم لطبيعة الصك',
      summary: `يتوافق الإجراء مع طبيعة الصك (${nature.natureLabel}) متى انحصر الطلب في تصحيح خطأ مادي كتابي/حسابي بحت أو تفسير غموض وقع في منطوق الحكم دون إعادة نظر الموضوع.`,
      recommendedStatutes: [
        ...baseStatutes,
        'المواد (171 - 173) من نظام المرافعات الشرعية',
      ],
      suggestedActionText:
        'حدد موضع الخطأ أو الغموض بدقة من واقع المنطوق وتجنّب إدراج مطاعن موضوعية محلها الاستئناف أو الالتماس.',
    };
  }

  if (memoTypeId === 'reconsideration_petition') {
    if (ctx?.isJudgmentDeed && !nature.isFinal && !nature.isAppellate) {
      return {
        level: 'review_needed',
        title: 'تنبيه إجرائي: الحكم ابتدائي ولم يثبت اكتسابه القطعية بعد',
        summary: `التماس إعادة النظر يرد على الأحكام النهائية فقط، بينما تُظهر المعطيات الحالية (${nature.natureLabel}) أن الحكم قد يكون لا يزال قابلاً للاستئناف خلال المدة النظامية.`,
        recommendedStatutes: nature.isCriminal
          ? ['المادة (194) من نظام الإجراءات الجزائية (الاستئناف)', 'المادة (204) من نظام الإجراءات الجزائية (الالتماس بعد النهائية)']
          : ['المادة (187) من نظام المرافعات الشرعية (الاستئناف)', 'المادة (200) من نظام المرافعات الشرعية (الالتماس بعد النهائية)'],
        suggestedAlternativeMemo: 'appeal_brief',
        suggestedActionText:
          'تحقق أولاً من مهلة الاستئناف في ناجز؛ فإن كانت لا تزال سارية فاستخدم «لائحة استئناف» لأنها أوسع نطاقاً من التماس إعادة النظر.',
      };
    }

    if (nature.isCriminal) {
      return {
        level: 'review_needed',
        title: 'ملاءمة نظامية: يجب استناد التماس إعادة النظر الجزائي إلى المادة (204) إجراءات جزائية',
        summary: `نظراً للطبيعة الجزائية للصك (${nature.natureLabel})، يخضع التماس إعادة النظر للحالات الحصرية في المادة (204) من نظام الإجراءات الجزائية (وليست المادة 200 من نظام المرافعات الشرعية وحدها)، ويلزم إرفاق البينة الموثقة على السبب وتاريخ العلم به.`,
        recommendedStatutes: [
          'المادة (204) والمادة (205) من نظام الإجراءات الجزائية',
          'المادة (218) من نظام الإجراءات الجزائية (فيما لا يتعارض مع طبيعة الدعوى الجزائية)',
        ],
        suggestedActionText:
          'أثبت قيام إحدى الحالات الحصرية في المادة (204) إجراءات جزائية بمستندات قاطعة، أو راجع بديل «طلب تصحيح/تفسير حكم» إذا كان الإشكال محصوراً في لبس المنطوق أو الحساب.',
      };
    }

    return {
      level: 'compatible',
      title: 'ملاءمة الإجراء والنظام: التماس إعادة النظر متوافق مع كون الحكم نهائياً',
      summary: `يتوافق المسار مع الصك النهائي (${nature.natureLabel}) شريطة توافر أحد الأسباب الحصرية وتقديم الطلب خلال (30) يوماً من تاريخ العلم الفعلي بالسبب.`,
      recommendedStatutes: nature.isCommercial
        ? ['المادة (86) من نظام المحاكم التجارية', 'المادتان (200 - 201) من نظام المرافعات الشرعية']
        : ['المادتان (200 - 201) من نظام المرافعات الشرعية'],
      suggestedActionText:
        'أرفق ما يثبت تاريخ العلم بالسبب الحصري والمستندات المؤيدة له لضمان القبول الشكلي.',
    };
  }

  if (memoTypeId === 'defense_reply' || memoTypeId === 'incidental_requests_defense') {
    if (nature.isFinal || nature.isAppellate || nature.isSupreme) {
      return {
        level: 'mismatch',
        title: 'تنبيه إجرائي: هذا القالب للخصومة الجارية ولا يناسب صكاً نهائياً أو استئنافياً',
        summary: `الصك المرفق ذو طبيعة (${nature.natureLabel}). تُقدّم مذكرات الرد والدفاع والطلبات العارضة قبل إقفال باب المرافعة أمام الدائرة ناظرة الدعوى، ولا تصلح للطعن على حكم نهائي أو استئنافي.`,
        recommendedStatutes: nature.isCriminal
          ? ['المادة (198) والمادة (204) من نظام الإجراءات الجزائية']
          : ['المادة (193) والمادة (200) والمواد (171 - 173) من نظام المرافعات الشرعية'],
        suggestedAlternativeMemo: 'reconsideration_petition',
        suggestedActionText:
          'اختر «التماس إعادة نظر» عند توافر سببه النظامي، أو «طلب تصحيح أو تفسير حكم» إذا كان المقصود إزالة غموض أو خطأ حسابي في المنطوق.',
      };
    }

    if (memoTypeId === 'incidental_requests_defense' && nature.isCriminal) {
      return {
        level: 'review_needed',
        title: 'تنبيه نظامي: المواد (82 - 85 مرافعات) للطلبات العارضة لا تنطبق تلقائياً على القضايا الجزائية',
        summary: `الصك ذو طبيعة (${nature.natureLabel}). تُنظّم الطلبات والدفوع في الدعاوى الجزائية وفق نظام الإجراءات الجزائية (الدعوى العامة والحق الخاص)، ولذا يلزم تكييف الطلبات وفق النظام الجزائي بدلاً من الاقتصار على مواد الطلبات العارضة الحقوقية.`,
        recommendedStatutes: baseStatutes,
        suggestedAlternativeMemo: 'defense_reply',
        suggestedActionText:
          'إذا كان القصد تقديم دفاع أو طلبات في الدعوى الجزائية المنظورة، فاستخدم «مذكرة رد / دفاع» مع ضبط السند وفق نظام الإجراءات الجزائية.',
      };
    }

    if (ctx?.isJudgmentDeed && !nature.isFinal) {
      return {
        level: 'review_needed',
        title: 'تنبيه إجرائي: المستند صك حكم صادر بالفعل — راجع ملاءمة «لائحة الاستئناف»',
        summary: `بعد صدور الحكم الابتدائي (${nature.natureLabel}) يكون الطريق الأصلي لإبداء الدفوع والمطاعن هو «لائحة استئناف» ما لم تكن الدائرة قد أعادت فتح باب المرافعة.`,
        recommendedStatutes: baseStatutes,
        suggestedAlternativeMemo: 'appeal_brief',
        suggestedActionText:
          'إذا لم يُعد فتح باب المرافعة أمام الدائرة الابتدائية، فانتقل إلى قالب «لائحة استئناف».',
      };
    }

    return {
      level: 'compatible',
      title: 'ملاءمة الإجراء والنظام: القالب متوافق مع المرحلة الإجرائية للدعوى',
      summary: `يتوافق القالب مع طبيعة الملف (${nature.natureLabel}) على أن يُقدّم قبل إقفال باب المرافعة.`,
      recommendedStatutes: baseStatutes,
      suggestedActionText:
        'دعّم الدفوع الشكلية والموضوعية بالمستندات المرفقة في ملف القضية دون الخروج عن وقائعها.',
    };
  }

  // expert_report_comment
  if (nature.isFinal || nature.isAppellate || nature.isSupreme) {
    return {
      level: 'mismatch',
      title: 'تنبيه إجرائي: التعقيب على تقرير الخبرة يُقدّم أثناء المرافعة لا بعد الحكم النهائي',
      summary: `الصك المرفق (${nature.natureLabel}) اكتسب الصفة النهائية أو صدر من الاستئناف، بينما يُقدّم التعقيب على تقرير الخبرة قبل قفل باب المرافعة.`,
      recommendedStatutes: nature.isCriminal
        ? ['المادة (204) من نظام الإجراءات الجزائية', 'المادة (218) إجراءات جزائية مع المواد (171 - 173) مرافعات']
        : ['المادة (200) من نظام المرافعات الشرعية', 'المواد (171 - 173) من نظام المرافعات الشرعية'],
      suggestedAlternativeMemo: 'reconsideration_petition',
      suggestedActionText:
        'إذا وُجد خطأ حسابي ظاهر في المنطوق فاتجه إلى «طلب تصحيح/تفسير حكم»، وإذا ظهر مستند قاطع أو تزوير فادرس «التماس إعادة النظر».',
    };
  }

  if (!nature.hasExpertReport) {
    return {
      level: 'review_needed',
      title: 'تنبيه: لم يرد ذكر صريح لتقرير خبرة في نص المستند المرفق',
      summary:
        'لم يرصد المحلل إشارة صريحة لتقرير خبير فني أو محاسبي في النص الحالي؛ يُرجى التأكد من وجود تقرير خبرة في ملف القضية وإدخال تفاصيله في خانة الملاحظات قبل الاعتماد.',
      recommendedStatutes: ['نظام الإثبات (المواد 110 - 122 بشأن الخبرة)', ...baseStatutes],
      suggestedAlternativeMemo: ctx?.isJudgmentDeed ? 'appeal_brief' : 'defense_reply',
      suggestedActionText:
        'أضف بيانات تقرير الخبرة من ملف القضية أو اختر «مذكرة رد / دفاع» أو «لائحة استئناف» إذا لم يكن في الدعوى تقرير خبرة.',
    };
  }

  return {
    level: 'compatible',
    title: 'ملاءمة الإجراء والنظام: التعقيب على تقرير الخبرة متوافق مع معطيات الملف',
    summary: `يوجد تقرير خبرة مذكور في المستند (${nature.natureLabel}) ويتوافق القالب مع أحكام الخبرة في نظام الإثبات.`,
    recommendedStatutes: ['نظام الإثبات (المواد 110 - 122)', ...baseStatutes],
    suggestedActionText:
      'حدّد النقاط الفنية أو الحسابية التي أغفلها التقرير بدقة مع إرفاق المستندات المؤيدة.',
  };
}

/**
 * Normalizes AnalysisResult (from main dashboard / PDF deed / police report analyzer) into LegalMemoContext.
 */
export function buildMemoContextFromAnalysis(analysis: AnalysisResult): LegalMemoContext {
  const deed = analysis.detailedDeed;
  const deedVerdict = analysis.deedVerdict;
  const isJudgmentDeed = Boolean(deed || deedVerdict);

  const safeParties = Array.isArray(analysis?.parties) ? analysis.parties : [];
  const plaintiffParty =
    deed?.parties?.plaintiffs?.[0] ||
    deed?.parties?.publicProsecutor ||
    safeParties.find(
      (p) => String(p?.role || '').includes('مدعي') && !String(p?.role || '').includes('عليه')
    );

  const defendantParty =
    deed?.parties?.defendants?.[0] ||
    safeParties.find(
      (p) => String(p?.role || '').includes('مدعى عليه') || String(p?.role || '').includes('متهم')
    );

  const deadlineEval = isJudgmentDeed
    ? evaluateSaudiAppealDeadline({
        hijriDate: deed?.deedDate || analysis.caseDate,
        gregorianDate: deed?.deedDateGregorian || analysis.caseDateGregorian,
        receiptDate: deed?.receiptDate,
        finalityText: `${deed?.verdict?.executability || deedVerdict?.legalStatus || ''} ${
          deed?.appealDeadline?.deadlineNotes || ''
        }`,
        verdictText: `${deed?.verdict?.pronouncedText || deedVerdict?.verdictText || ''} ${
          analysis.caseSummary || ''
        }`,
        courtName: deed?.courtName || deedVerdict?.courtName || analysis.jurisdiction,
        isUrgent: deed?.appealDeadline?.isUrgent,
        circuitType: deed?.circuitType,
        hasProceduralGaps:
          (deed?.reasoningAndGrounds?.reasoningDefects?.length || 0) > 0 ||
          (analysis.proceduralLegality?.proceduralViolations?.length || 0) > 0,
      })
    : null;

  const reasoningText = deed?.reasoningAndGrounds?.judicialGrounds
    ?.map((g) => g.groundText)
    .filter(Boolean)
    .join('\n- ');

  const evidenceEval = analysis.evidenceEvaluationUnderSaudiEvidenceLaw;
  const evidenceList = [
    ...(analysis.physicalEvidence?.map((e) =>
      [e.description, e.forensicReport, e.validityNotes].filter(Boolean).join(' — ')
    ) || []),
    evidenceEval?.confessionAssessment ? `تقييم الإقرار: ${evidenceEval.confessionAssessment}` : '',
    evidenceEval?.digitalEvidenceAssessment
      ? `تقييم الدليل الرقمي: ${evidenceEval.digitalEvidenceAssessment}`
      : '',
    evidenceEval?.witnessAssessment ? `تقييم الشهادة: ${evidenceEval.witnessAssessment}` : '',
    evidenceEval?.officialDocumentsAssessment
      ? `تقييم المحررات والمستندات: ${evidenceEval.officialDocumentsAssessment}`
      : '',
  ].filter((v) => Boolean(cleanOrUndefined(v)));

  const explicitStatutes = Array.from(
    new Set(
      [
        ...(deed?.reasoningAndGrounds?.statutoryArticlesApplied || []),
        ...(deed?.legalQualification?.explicitArticlesInDeed || []),
        ...(evidenceEval?.statuteArticlesReferenced || []),
        ...(analysis.chargesAndStatutes?.map((c) => `${c.statute} (${c.article})`) || []),
      ].filter((s) => Boolean(cleanOrUndefined(s)))
    )
  );

  const claimsOrCharges = cleanOrUndefined(
    deed?.caseFacts?.claimSummary ||
      analysis.chargesAndStatutes?.map((c) => `${c.charge} (${c.statute} - ${c.article})`).join('؛ ')
  );

  const courtStr = `${deed?.courtName || deedVerdict?.courtName || ''} ${deed?.circuitName || ''}`;
  const finalityStr = `${deed?.verdict?.executability || deedVerdict?.legalStatus || ''} ${
    deadlineEval?.statusDetail || ''
  }`;

  return {
    sourceLabel: isJudgmentDeed
      ? 'نتيجة تحليل صك الحكم القضائي'
      : 'نتيجة تحليل محضر الضبط / أوراق القضية',
    caseNumber: cleanOrUndefined(deed?.originalCaseNumber || analysis.caseNumber),
    deedNumber: cleanOrUndefined(deed?.deedNumber),
    courtName: cleanOrUndefined(deed?.courtName || deedVerdict?.courtName || analysis.jurisdiction),
    circuitName: cleanOrUndefined(deed?.circuitName || deed?.circuitType),
    caseClassification: cleanOrUndefined(
      deed?.circuitType || deed?.legalQualification?.disputeNature || analysis.jurisdiction
    ),
    hijriDate: cleanOrUndefined(deed?.deedDate || analysis.caseDate),
    gregorianDate: cleanOrUndefined(deed?.deedDateGregorian || analysis.caseDateGregorian),
    receiptDate: cleanOrUndefined(deed?.receiptDate),
    plaintiff: cleanOrUndefined(plaintiffParty?.name),
    defendant: cleanOrUndefined(defendantParty?.name),
    defendantId: cleanOrUndefined(defendantParty?.idNumber),
    claimsOrCharges,
    verbatimFacts: cleanOrUndefined(
      [deed?.caseFacts?.claimSummary, deed?.caseFacts?.responseSummary]
        .filter((v) => Boolean(cleanOrUndefined(v)))
        .join('\n') || analysis.caseSummary
    ),
    verbatimVerdict: cleanOrUndefined(deed?.verdict?.pronouncedText || deedVerdict?.verdictText),
    finalityAndEnforcementStatus: cleanOrUndefined(finalityStr),
    reasoningSummary: cleanOrUndefined(
      reasoningText ? `- ${reasoningText}` : deedVerdict?.judicialGrounds?.join('\n- ')
    ),
    reasoningDefects: (deed?.reasoningAndGrounds?.reasoningDefects || []).filter((d) =>
      Boolean(cleanOrUndefined(d))
    ),
    expertReportDetails: cleanOrUndefined(deed?.reasoningAudit?.expertReportAssessment),
    evidenceList,
    explicitStatutesInDocument: explicitStatutes,
    formalDefensesFromAnalysis: (analysis.defenseStrategy?.formalDefenses || []).map((d) => ({
      defense: d.defense,
      legalGround: d.legalGround,
      practicalApplication: d.practicalApplication,
    })),
    substantiveDefensesFromAnalysis: (analysis.defenseStrategy?.substantiveDefenses || []).map(
      (d) => ({
        defense: d.defense,
        legalGround: d.legalGround,
        practicalApplication: d.practicalApplication,
      })
    ),
    proceduralViolations: (analysis.proceduralLegality?.proceduralViolations || []).map(
      (v) => `${v.violation} (${v.articleReference})`
    ),
    isJudgmentDeed,
    isAppellateDeed: /محكمة\s+الاستئناف|استئنافية|دائرة\s+الاستئناف/u.test(courtStr),
    isSupremeCourtDeed: /المحكمة\s+العليا/u.test(courtStr),
    hasEnforceableFormula: /الصيغة\s+التنفيذية|واجب\s+النفاذ|سند\s+تنفيذي/u.test(finalityStr),
    isFinalOrDeadlineExceeded: Boolean(
      deadlineEval?.isDeadlineExceeded ||
        deadlineEval?.isFinalByText ||
        deadlineEval?.isSupremeCourtFinal ||
        deed?.postDeadlineAdvisory?.isTriggered
    ),
    isUrgent: Boolean(deadlineEval?.isUrgent || deed?.appealDeadline?.isUrgent),
    appealDaysAllowed: deadlineEval?.daysAllowed || deed?.appealDeadline?.daysAllowed || 30,
    daysElapsed: deadlineEval?.daysElapsed ?? null,
    daysRemaining: deadlineEval?.daysRemaining ?? null,
    deadlineStatusLabel: deadlineEval?.statusLabel,
    deadlineStatusDetail: deadlineEval?.statusDetail,
  };
}

/**
 * Normalizes HighAccuracyDeedAnalysis (from JudgmentDeedAnalyzerPage) into LegalMemoContext.
 */
export function buildMemoContextFromDeedJson(
  deedJson: any,
  userPartyRole?: UserPartyRole
): LegalMemoContext {
  const c = deedJson?.بيانات_القضية || {};
  const p = deedJson?.الاطراف || {};
  const dl = deedJson?.فحص_مدد_الاعتراض || null;
  const standing = deedJson?.الموقف_النظامي_الراهن || null;
  const reasoning = deedJson?.تحليل_التسبيب_القضائي || null;
  const char = deedJson?.التكييف_الشرعي_والنظامي || null;
  const resolvedRole: UserPartyRole =
    userPartyRole ||
    (deedJson?.صفة_المستخدم === 'plaintiff' || deedJson?.صفة_المستخدم === 'defendant'
      ? deedJson.صفة_المستخدم
      : 'unspecified');

  const explicitFinalFlag =
    typeof deedJson?.هل_الحكم_نهائي === 'string' &&
    /^\s*نعم\b/u.test(deedJson.هل_الحكم_نهائي) &&
    !/غير\s+نهائي|لم\s+يكتسب/u.test(deedJson.هل_الحكم_نهائي);

  const isFinalOrExceeded = Boolean(
    dl?.isDeadlineExceeded ||
      dl?.isFinalByText ||
      dl?.isSupremeCourtFinal ||
      standing?.هل_تجاوز_المدة ||
      deedJson?.ملاحظات_بعد_فوات_المدة?.isTriggered ||
      explicitFinalFlag
  );

  const courtIdentityOnly = `${c.المحكمة || ''} ${c.الدائرة || ''}`;
  const courtCombined = `${courtIdentityOnly} ${deedJson?.اسباب_الاستئناف_واثره || ''}`;
  const enforcementCombined = [
    deedJson?.حالة_الصيغة_التنفيذية,
    deedJson?.الصفة_النهائية,
    standing?.ملخص_الموقف,
  ]
    .map((v) => cleanOrUndefined(v))
    .filter(Boolean)
    .join(' — ');

  return {
    sourceLabel: 'نتيجة تحليل صك الحكم',
    userPartyRole: resolvedRole,
    caseNumber: cleanOrUndefined(c.رقم_القضية),
    deedNumber: cleanOrUndefined(c.رقم_الصك),
    courtName: cleanOrUndefined(c.المحكمة),
    circuitName: cleanOrUndefined(c.الدائرة),
    caseClassification: cleanOrUndefined(c.نوع_القضية || char?.طبيعة_النزاع),
    hijriDate: cleanOrUndefined(c.تاريخ_الصك_هجري),
    gregorianDate: cleanOrUndefined(c.تاريخ_الصك_ميلادي),
    receiptDate: cleanOrUndefined(c.تاريخ_استلام_النسخة),
    plaintiff: cleanOrUndefined(p.المدعي),
    defendant: cleanOrUndefined(p.المدعى_عليه),
    defendantId: cleanOrUndefined(p.رقم_هوية_المدعى_عليه),
    claimsOrCharges: cleanOrUndefined(
      deedJson?.التهمة_والمادة_النظامية || char?.الاساس_الشرعي_والنظامي
    ),
    verbatimFacts: cleanOrUndefined(deedJson?.الوقائع),
    firstInstanceJudgment: cleanOrUndefined(deedJson?.ملخص_الحكم_الابتدائي),
    appealReasonsAndEffect: cleanOrUndefined(
      deedJson?.اسباب_الاستئناف_واثره || deedJson?.الاستئناف_والنقض
    ),
    finalityAndEnforcementStatus: cleanOrUndefined(enforcementCombined),
    penaltiesSummary: buildPenaltiesSummaryFromObject(deedJson?.العقوبات),
    ambiguityPoints: Array.isArray(deedJson?.نقاط_الغموض_والتباين)
      ? deedJson.نقاط_الغموض_والتباين.filter((v: string) => Boolean(cleanOrUndefined(v)))
      : [],
    verbatimVerdict: cleanOrUndefined(deedJson?.منطوق_الحكم_حرفيا),
    reasoningSummary: cleanOrUndefined(
      [
        reasoning?.سلامة_الاستدلال_بالمواد,
        ...(Array.isArray(reasoning?.نقاط_القوة_في_الحيثيات) ? reasoning.نقاط_القوة_في_الحيثيات : []),
      ]
        .filter((v) => Boolean(cleanOrUndefined(v)))
        .join('\n')
    ),
    reasoningDefects: Array.isArray(reasoning?.نقاط_الضعف_والثغرات)
      ? reasoning.نقاط_الضعف_والثغرات.filter((v: string) => Boolean(cleanOrUndefined(v)))
      : [],
    expertReportDetails: cleanOrUndefined(reasoning?.تقييم_تقارير_الخبرة),
    evidenceList: Array.isArray(deedJson?.الادلة)
      ? deedJson.الادلة.filter((v: string) => Boolean(cleanOrUndefined(v)))
      : [],
    explicitStatutesInDocument: Array.isArray(char?.المواد_المذكورة_في_الصك)
      ? char.المواد_المذكورة_في_الصك.filter((v: string) => Boolean(cleanOrUndefined(v)))
      : cleanOrUndefined(deedJson?.التهمة_والمادة_النظامية)
      ? [deedJson.التهمة_والمادة_النظامية]
      : [],
    isJudgmentDeed: true,
    isAppellateDeed:
      /محكمة\s+الاستئناف|الدائرة\s+الاستئنافية|دائرة\s+الاستئناف/u.test(courtCombined) ||
      Boolean(cleanOrUndefined(deedJson?.ملخص_الحكم_الابتدائي)),
    isSupremeCourtDeed:
      Boolean(dl?.isSupremeCourtFinal) || /المحكمة\s+العليا/u.test(courtIdentityOnly),
    hasEnforceableFormula:
      /الصيغة\s+التنفيذية|يُطلب\s+من\s+كافة\s+الوزارات|يطلب\s+من\s+كافة\s+الوزارات|استعمال\s+القوة\s+الجبرية|النسخة\s+التنفيذية|ختم\s+التنفيذ|واجب\s+النفاذ|واجب\s+التنفيذ|النفاذ\s+المعجل|سند\s+تنفيذي/u.test(
        enforcementCombined
      ),
    isFinalOrDeadlineExceeded: isFinalOrExceeded,
    isUrgent: Boolean(dl?.isUrgent),
    appealDaysAllowed:
      typeof dl?.daysAllowed === 'number'
        ? dl.daysAllowed
        : typeof dl?.allowedDays === 'number'
        ? dl.allowedDays
        : dl?.isUrgent
        ? 10
        : 30,
    daysElapsed: typeof dl?.daysElapsed === 'number' ? dl.daysElapsed : null,
    daysRemaining: typeof dl?.daysRemaining === 'number' ? dl.daysRemaining : null,
    deadlineStatusLabel: cleanOrUndefined(
      standing?.الحالة || dl?.statusLabel || deedJson?.هل_الحكم_نهائي
    ),
    deadlineStatusDetail: cleanOrUndefined(
      dl?.statusDetail || standing?.ملخص_الموقف || deedJson?.الصفة_النهائية
    ),
  };
}

/**
 * Recommends the most legally appropriate memorandum type based on analysis status & deadline check.
 */
export function getRecommendedMemoType(ctx: LegalMemoContext | null): LegalMemoCategoryId {
  if (!ctx) return 'defense_reply';
  const nature = detectDeedNature(ctx);
  if (ctx.isJudgmentDeed || nature.isFinal || nature.isAppellate || nature.isSupreme) {
    if (nature.isFinal || nature.isAppellate || nature.isSupreme) {
      return 'reconsideration_petition';
    }
    return 'appeal_brief';
  }
  return 'defense_reply';
}

export function buildStandardPostDeadlineAlternatives(isCriminal = false): LegalMemoAlternativePath[] {
  return [
    {
      title: 'طلب النقض أمام المحكمة العليا',
      statutoryBasis: isCriminal
        ? 'المادة (198) من نظام الإجراءات الجزائية'
        : 'المادة (193) من نظام المرافعات الشرعية / نظام المحاكم التجارية',
      guidance:
        'يُدرس في حال كان الحكم صادراً من محكمة الاستئناف ولم تنقضِ مهلة النقض (30 يوماً أو 10 أيام للمستعجل)، وكان محل الطعن مخالفة أحكام الشريعة أو النظام أو عدم الاختصاص أو الخطأ في تكييف الواقعة.',
    },
    {
      title: 'طلب تصحيح أو تفسير الحكم',
      statutoryBasis: isCriminal
        ? 'المادة (218) من نظام الإجراءات الجزائية المقروءة مع المواد (171 - 173) من نظام المرافعات الشرعية'
        : 'المواد (171 - 173) من نظام المرافعات الشرعية',
      guidance:
        'يُقدم للدائرة مصدرة الحكم إذا كان الإشكال يتعلق بخطأ مادي كتابي أو حسابي ظاهر في الصك (م 171) أو بغموض ولبس في منطوق الحكم يستلزم التفسير (م 172) دون المساس بأصل القضاء.',
    },
    {
      title: isCriminal
        ? 'مراجعة دائرة التنفيذ الجزائي وإجراءات التنفيذ / العفو'
        : 'المعالجة التنفيذية والصلح (محكمة التنفيذ / منصة تراضي)',
      statutoryBasis: isCriminal
        ? 'نظام الإجراءات الجزائية ولائحته التنفيذية وضوابط التنفيذ الجزائي'
        : 'نظام التنفيذ ولائحته التنفيذية (المادة 46) ومنصة تراضي',
      guidance: isCriminal
        ? 'عند اكتساب الحكم الجزائي الصفة النهائية، تُراجع دائرة التنفيذ الجزائي أو إدارة السجون للتحقق من احتساب مدد التوقيف السابقة، وتاريخ بدء العقوبات التبعية، أو دراسة شمول الحالة بضوابط العفو أو البدائل التنفيذية النظامية.'
        : 'عند اكتساب الحكم القطعية وصيرورته سنداً تنفيذياً، يُنصح بدراسة طلب مهلة أو تقسيط أو إبرام صلح تنفيذي موثق عبر منصة تراضي لتفادي إجراءات الإيقاف والحجز.',
    },
    {
      title: 'دعوى مستقلة عند نشوء حق أو ضرر جديد',
      statutoryBasis: 'القواعد العامة للاختصاص ورفع الدعاوى في نظام المرافعات الشرعية',
      guidance:
        'إذا نشأ حق جديد لاحق لصدور الحكم أو وجدت مطالبة لم يسبق الفصل فيها بحكم حائز للحجية، يمكن دراسة رفع دعوى مستقلة أمام المحكمة المختصة.',
    },
  ];
}

export function extractMissingFieldsChecklist(ctx: LegalMemoContext | null, draftText: string): string[] {
  const missing: string[] = [];
  if (!ctx?.caseNumber) missing.push('رقم القضية');
  if (!ctx?.deedNumber && ctx?.isJudgmentDeed) missing.push('رقم صك الحكم');
  if (!ctx?.courtName) missing.push('اسم المحكمة والدائرة القضائية');
  if (!ctx?.hijriDate && !ctx?.gregorianDate) missing.push('تاريخ الصك / الجلسة');
  if (!ctx?.receiptDate && ctx?.isJudgmentDeed) missing.push('تاريخ استلام نسخة الحكم عبر ناجز');
  if (!ctx?.plaintiff) missing.push('اسم المدعي وصفته');
  if (!ctx?.defendant) missing.push('اسم المدعى عليه وهويته');
  if (draftText.includes(MEMO_MISSING_PLACEHOLDER) && missing.length === 0) {
    missing.push('استكمال البيانات المشار إليها للتحقق من ملف القضية قبل التقديم الرسمي');
  }
  return missing;
}

function buildComprehensiveDeedSummaryBlock(ctx: LegalMemoContext | null): string {
  const lines: string[] = [];
  if (cleanOrUndefined(ctx?.claimsOrCharges)) {
    lines.push(`- التهمة أو المطالبة والأساس النظامي المذكور في الصك: ${ctx!.claimsOrCharges}`);
  }
  if (cleanOrUndefined(ctx?.firstInstanceJudgment)) {
    lines.push(`- ملخص الحكم الابتدائي المذكور في الصك: ${ctx!.firstInstanceJudgment}`);
  }
  if (cleanOrUndefined(ctx?.appealReasonsAndEffect)) {
    lines.push(`- أسباب الاستئناف وأثره على الحكم الابتدائي: ${ctx!.appealReasonsAndEffect}`);
  }
  if (cleanOrUndefined(ctx?.penaltiesSummary)) {
    lines.push(`- العقوبات أو المبالغ والالتزامات المحكوم بها: ${ctx!.penaltiesSummary}`);
  }
  if (cleanOrUndefined(ctx?.finalityAndEnforcementStatus)) {
    lines.push(`- حالة النهائية والصيغة التنفيذية: ${ctx!.finalityAndEnforcementStatus}`);
  }
  return lines.join('\n');
}

function buildSuitabilityHeaderNotice(suitability: ProcedureSuitabilityAlert): string {
  if (suitability.level === 'compatible') return '';
  return `[تنبيه ملاءمة الإجراء والنظام — يُراجع قبل التقديم]:\n- ${suitability.title}\n- التوضيح النظامي: ${suitability.summary}\n- الإجراء الموصى بمراجعته: ${suitability.suggestedActionText}\n\n`;
}

/**
 * Deterministic Zero-Hallucination fallback generator used when Gemini API is unreachable
 * or as structured legal baseline. Strictly avoids fabricating facts, dates, amounts, or names.
 */
export function generateZeroHallucinationFallbackMemo(params: {
  memoTypeId: LegalMemoCategoryId;
  context: LegalMemoContext | null;
  clientRole: string;
  userPartyRole?: UserPartyRole;
  userNotes?: string;
  reconsiderationReasonInput?: string;
  knowledgeDateInput?: string;
}): DraftedMemorandumResult {
  const {
    memoTypeId,
    context,
    clientRole,
    userPartyRole,
    userNotes,
    reconsiderationReasonInput,
    knowledgeDateInput,
  } = params;

  const resolvedPartyRole: UserPartyRole =
    userPartyRole || context?.userPartyRole || 'unspecified';
  const meta = LEGAL_MEMO_OPTIONS.find((m) => m.id === memoTypeId) || LEGAL_MEMO_OPTIONS[0];
  const nature = detectDeedNature(context);
  const suitability = evaluateProcedureAndStatuteSuitability(memoTypeId, context);
  const detectedAmbiguities = extractStructuredAmbiguitiesForMemo(context, userNotes);
  const suitabilityNoticeBlock = buildSuitabilityHeaderNotice(suitability);
  const comprehensiveSummaryBlock = buildComprehensiveDeedSummaryBlock(context);
  const statutoryBasisLine = suitability.recommendedStatutes.join('؛ ');

  const roleLabel =
    cleanOrUndefined(clientRole) || getDefaultClientRoleForParty(memoTypeId, resolvedPartyRole);
  const court = valueOrPlaceholder(context?.courtName);
  const circuit = valueOrPlaceholder(context?.circuitName);
  const caseNo = valueOrPlaceholder(context?.caseNumber);
  const deedNo = valueOrPlaceholder(context?.deedNumber);
  const hijriDate = valueOrPlaceholder(context?.hijriDate);
  const receiptDate = valueOrPlaceholder(context?.receiptDate);
  const plaintiff = valueOrPlaceholder(context?.plaintiff);
  const defendant = valueOrPlaceholder(context?.defendant);
  const petitionerName = resolvedPartyRole === 'plaintiff' ? plaintiff : defendant;
  const respondentName = resolvedPartyRole === 'plaintiff' ? defendant : plaintiff;
  const facts = valueOrPlaceholder(context?.verbatimFacts || context?.rawTextExcerpt);
  const verdict = valueOrPlaceholder(context?.verbatimVerdict);
  const reasoningFromDeed = cleanOrUndefined(context?.reasoningSummary);
  const expertClean = cleanOrUndefined(context?.expertReportDetails);
  const statutesLine =
    context?.explicitStatutesInDocument && context.explicitStatutesInDocument.length > 0
      ? context.explicitStatutesInDocument.join('، ')
      : '';

  const evidenceSection =
    context?.evidenceList && context.evidenceList.length > 0
      ? context.evidenceList.map((e, i) => `${i + 1}. ${e}`).join('\n')
      : '';

  const formalSection =
    context?.formalDefensesFromAnalysis && context.formalDefensesFromAnalysis.length > 0
      ? context.formalDefensesFromAnalysis
          .map((d, i) => `${i + 1}. ${d.defense} (السند: ${d.legalGround})`)
          .join('\n')
      : `1. التحقق من الجوانب الشكلية والاختصاص النوعي والمكاني والصفة والمواعيد الإجرائية وفق (${statutoryBasisLine}) وبحسب الثابت في أوراق القضية رقم (${caseNo}).`;

  const substantiveSection =
    context?.substantiveDefensesFromAnalysis && context.substantiveDefensesFromAnalysis.length > 0
      ? context.substantiveDefensesFromAnalysis
          .map((d, i) => `${i + 1}. ${d.defense} (السند: ${d.legalGround})`)
          .join('\n')
      : context?.reasoningDefects && context.reasoningDefects.length > 0
      ? context.reasoningDefects.map((d, i) => `${i + 1}. ${d}`).join('\n')
      : reasoningFromDeed
      ? `1. مناقشة أسباب الحكم والتكييف الوارد في الصك (${reasoningFromDeed}) ومطابقتها للأدلة والمستندات الثابتة في الملف.`
      : `1. مناقشة الوقائع الثابتة في المستند ومطابقتها للأسانيد والمستندات الرسمية في ملف القضية دون الخروج عن النص المرفق.`;

  const userExtra = cleanOrUndefined(userNotes)
    ? `\nملاحظات وطلبات إضافية من مقدم المذكرة:\n${userNotes?.trim()}\n`
    : '';

  let draftText = '';
  let deadlineAlert: string | undefined;
  let reconsiderationReasonFound: boolean | null = null;
  let reconsiderationGroundCited: string | undefined;
  let independentAdvisoryNotes: DraftedMemorandumResult['independentAdvisoryNotes'];

  const buildPostFinalityPreJudgmentMismatchBlock = (
    requestedMemoTitle: string,
    proceduralReason: string
  ) => {
    const finalityCause = nature.isSupreme
      ? 'صدور الحكم من المحكمة العليا بصفة نهائية باتة.'
      : nature.hasEnforceableFormula
      ? 'اكتساب الحكم الصفة النهائية القطعية وتذييله بالصيغة التنفيذية الواجبة النفاذ وفق ما ورد في الصك.'
      : nature.isAppellate
      ? 'صدور الحكم من محكمة الاستئناف وانتهاء مرحلة المرافعة الابتدائية.'
      : 'اكتساب الحكم الصفة النهائية / القطعية (بمضي مدة الاعتراض النظامية أو لتأكيد نهائيته في نص الصك).';

    deadlineAlert = `تنبيه نظامي ملزم: لا يمكن صياغة «${requestedMemoTitle}» بوصفها مرافعة جارية أو ضبط جلسة لأن الصك رقم (${deedNo}) حكم قضائي نهائي (${nature.natureLabel}) — ${finalityCause}`;
    const alternatives = buildStandardPostDeadlineAlternatives(nature.isCriminal);
    independentAdvisoryNotes = {
      show: true,
      title: `توضيح الموقف النظامي للحكم النهائي والبدائل الصحيحة بدلاً من (${requestedMemoTitle})`,
      summary: `تبين من قراءة الصك رقم (${deedNo}) في القضية رقم (${caseNo}) الصادر من ${court} أنه حكم قضائي (${nature.natureLabel}) وليس ضبط جلسة أو دعوى قيد المرافعة؛ ولذلك تم مواءمة التوصية مع وضعه النظامي الفعلي وعرض البدائل الإجرائية الصحيحة بعد القطعية:`,
      alternatives,
    };

    return `بسم الله الرحمن الرحيم

[بيان نظامي ومواءمة إجرائية — عدم ملاءمة «${requestedMemoTitle}» لحكم قضائي نهائي / واجب التنفيذ]

أولاً: خلاصة بيانات الصك كما وردت حرفياً في المستند المرفق:
- رقم الصك: (${deedNo}) | رقم القضية: (${caseNo}) | تاريخ الصك: (${hijriDate})
- المحكمة والدائرة المصدرة: ${court} — ${circuit}
- طبيعة الصك وحالة القطعية: ${nature.natureLabel}
- المدعي: ${plaintiff}
- المدعى عليه: ${defendant}
- منطوق الحكم حرفياً كما ورد في الصك:
"${verdict}"
${comprehensiveSummaryBlock ? `\nبيانات إضافية مستخلصة من الصك:\n${comprehensiveSummaryBlock}` : ''}
${expertClean ? `\nما ورد بشأن تقرير الخبرة في الصك:\n${expertClean}` : ''}
${reasoningFromDeed ? `\nخلاصة الأسباب الواردة في الصك:\n${reasoningFromDeed}` : ''}

ثانياً: سبب عدم صياغة «${requestedMemoTitle}» ومواءمة الموقف مع حالة الحكم النهائية:
- ${proceduralReason}
- الحالة النظامية الفعلية للصك: ${finalityCause}
- الأثر النظامي: بعد اكتساب الحكم القطعية أو تذييله بالصيغة التنفيذية يحوز حجية الأمر المقضي ويخرج من ولاية المرافعة الجارية، ويُنتقل إلى مسارات ما بعد القطعية أو التنفيذ القضائي وفق طبيعة القضية (${nature.natureLabel}).

ثالثاً: المسارات والبدائل النظامية المتوافقة فعلياً مع وضع هذا الصك:
${alternatives
  .map((alt, idx) => `${idx + 1}. ${alt.title} (${alt.statutoryBasis}):\n   ${alt.guidance}`)
  .join('\n\n')}
${
  detectedAmbiguities.length > 0
    ? `\nرابعاً: مواضع إيضاح أو تحقق حسابي/إجرائي مستخرجة من نص الصك نفسه:\n${detectedAmbiguities
        .map((a, idx) => `${idx + 1}. ${a.topic}: ${a.detailsFromDeed} — (يلزم التحقق من: ${a.verificationNeeded})`)
        .join('\n')}`
    : ''
}${userExtra}

---
${MEMO_MANDATORY_DISCLAIMER}`;
  };

  if (memoTypeId === 'defense_reply') {
    if (nature.isFinal || nature.hasEnforceableFormula || nature.isAppellate || nature.isSupreme) {
      draftText = buildPostFinalityPreJudgmentMismatchBlock(
        'مذكرة رد / دفاع',
        'تُقدّم مذكرة الرد والدفاع أثناء نظر الدعوى وقبل إقفال باب المرافعة، ولا يصح افتراض أن المستند مجرد ضبط جلسة أو خصومة مفتوحة بعد صدور الحكم واكتسابه القطعية.'
      );
    } else {
      const isPlaintiff = resolvedPartyRole === 'plaintiff';
      const primaryRequest = isPlaintiff
        ? '1. أصلياً: قبول ما ورد في هذه المذكرة من ردود وأسانيد والحكم بإجابة المدّعي إلى طلباته الثابتة في أوراق الدعوى وفق الوجه الشرعي والنظامي.'
        : '1. أصلياً: قبول الدفوع الشكلية والموضوعية المبيّنة أعلاه والحكم بما يقتضيه الوجه الشرعي والنظامي وفق الثابت في الأوراق.';
      draftText = `بسم الله الرحمن الرحيم

${suitabilityNoticeBlock}أصحاب الفضيلة رئيس وأعضاء ${circuit} في ${court} — سلمهم الله
السلام عليكم ورحمة الله وبركاته، وبعد:

الموضوع: ${isPlaintiff ? 'مذكرة رد وتعقيب من المدّعي' : 'مذكرة رد ودفاع'}
في القضية المقيدة برقم: (${caseNo}) وتاريخ: (${hijriDate})
طبيعة الملف: ${nature.natureLabel}
المقامة من المدعي: ${plaintiff}
ضد المدعى عليه: ${defendant}
مقدمة من: ${roleLabel}

أصحاب الفضيلة،
تقديراً لمقام القضاء وحرصاً على إيضاح الحقيقة وفق الثابت في أوراق الدعوى دون زيادة أو تحريف، نتقدم لفضيلتكم بهذه المذكرة على النحو الآتي:

أولاً: ملخص الوقائع والعناصر الجوهرية كما وردت في المستند:
${facts}
${comprehensiveSummaryBlock ? `\nعناصر إضافية مستخلصة من المستند:\n${comprehensiveSummaryBlock}` : ''}

ثانياً: الدفوع الشكلية (وفق ${statutoryBasisLine}):
${formalSection}

ثالثاً: الدفوع الموضوعية والأسانيد المرتبطة بوقائع الدعوى والأدلة:
${substantiveSection}
${
  evidenceSection || expertClean || statutesLine
    ? `\nرابعاً: الموقف من البينات والمستندات الواردة في النص:\n${
        evidenceSection ? `- الأدلة والمستندات المذكورة في المستند:\n${evidenceSection}\n` : ''
      }${expertClean ? `- ما ورد بشأن تقرير الخبرة: ${expertClean}\n` : ''}${
        statutesLine ? `- النصوص/المواد المذكورة في المستند: ${statutesLine}\n` : ''
      }`
    : ''
}${userExtra}
${evidenceSection || expertClean || statutesLine ? 'خامساً' : 'رابعاً'}: الطلبات الختامية:
بناءً على ما تقدم من وقائع ودفوع شكلية وموضوعية، نلتمس من فضيلتكم التكرم بالحكم بالآتي:
${primaryRequest}
2. احتياطياً: تمكين مقدم المذكرة من استكمال البينات والمستندات المؤيدة لموقفه وفق الثابت في ملف القضية.

والله يحفظكم ويرعاكم ويسدد على طريق الحق خطاكم،،،
مقدمه/ ${roleLabel}
التوقيع: .........................
التاريخ: ${MEMO_MISSING_PLACEHOLDER}

---
${MEMO_MANDATORY_DISCLAIMER}`;
    }
  } else if (memoTypeId === 'appeal_brief') {
    const allowedDays = context?.appealDaysAllowed || (context?.isUrgent ? 10 : 30);

    // إذا كان الحكم نهائياً / مكتسباً للقطعية / استئنافياً / من المحكمة العليا:
    // نمتنع عن صياغة لائحة استئناف تقليدية ونقدم بياناً نظامياً دقيقاً بحالة الحكم النهائية وبدائله الفعلية
    if (nature.isFinal || nature.isAppellate || nature.isSupreme) {
      const finalityCause = nature.isSupreme
        ? 'صدور الحكم من المحكمة العليا، وهو حكم نهائي بات لا يقبل الاستئناف ولا النقض.'
        : nature.isAppellate
        ? 'صدور الحكم من محكمة الاستئناف؛ ولا يجوز نظاماً تقديم لائحة استئناف جديدة أمام محكمة الاستئناف على حكم استئنافي.'
        : 'اكتساب الحكم الصفة النهائية / القطعية (بمضي مدة الاعتراض النظامية أو لتذييله بالقطعية/الصيغة التنفيذية وفق ما ورد في الصك).';

      deadlineAlert = `تنبيه نظامي ملزم: تعذّر صياغة لائحة استئناف تقليدية لأن الصك رقم (${deedNo}) ${finalityCause} راجع البدائل النظامية الملائمة لطبيعة القضية (${nature.natureLabel}) المفصلة أدناه.`;

      const alternatives = buildStandardPostDeadlineAlternatives(nature.isCriminal);
      independentAdvisoryNotes = {
        show: true,
        title: 'بيان الحالة النظامية للحكم النهائي والبدائل الإجرائية المتاحة بدلاً من الاستئناف',
        summary: `بناءً على قراءة الصك رقم (${deedNo}) في القضية رقم (${caseNo}) الصادر من ${court}، تبين أن حالته (${nature.natureLabel})؛ ولذلك أوقفت المنظومة صياغة اعتراض استئنافي تقليدي وعرضت لك الآثار النظامية والبدائل الملائمة لطبيعة قضيتك:`,
        alternatives,
      };

      draftText = `بسم الله الرحمن الرحيم

[بيان وتنبيه نظامي — عدم ملاءمة لائحة الاستئناف التقليدية لحالة الحكم النهائية]

أولاً: خلاصة بيانات الصك كما وردت في المستند المرفق:
- رقم الصك: (${deedNo}) | رقم القضية: (${caseNo}) | تاريخ الصك: (${hijriDate})
- المحكمة والدائرة المصدرة: ${court} — ${circuit}
- طبيعة القضية ودرجة الحكم: ${nature.natureLabel}
- المدعي: ${plaintiff}
- المدعى عليه: ${defendant}
- منطوق الحكم حرفياً:
"${verdict}"
${comprehensiveSummaryBlock ? `\nبيانات إجرائية إضافية من الصك:\n${comprehensiveSummaryBlock}` : ''}
${expertClean ? `\nما ورد بشأن تقرير الخبرة في الصك:\n${expertClean}` : ''}
${reasoningFromDeed ? `\nخلاصة الأسباب الواردة في الصك:\n${reasoningFromDeed}` : ''}

ثانياً: سبب عدم صياغة لائحة استئناف تقليدية والآثار النظامية المترتبة على نهائية الحكم:
- ${finalityCause}
- الأثر النظامي: يحوز الحكم النهائي حجية الأمر المقضي ويصبح قابلاً للتنفيذ الجبري (ولا تقبل المحكمة لائحة استئناف عادية بعد اكتساب القطعية أو بعد صدور حكم الاستئناف).
- ملاحظة تحقق لازمة: في حال كان ثبوت القطعية مبنياً على تاريخ الصك فقط دون وجود تاريخ استلام في النص، يُتحقق أولاً من تاريخ التبليغ/استلام النسخة في بوابة ناجز (${receiptDate}).

ثالثاً: المسارات والبدائل النظامية المتاحة وفق طبيعة الصك (${nature.natureLabel}):
${alternatives
  .map(
    (alt, idx) =>
      `${idx + 1}. ${alt.title} (${alt.statutoryBasis}):\n   ${alt.guidance}`
  )
  .join('\n\n')}
${
  detectedAmbiguities.length > 0
    ? `\nرابعاً: مواضع إيضاح أو تحقق مستخرجة من نص الصك نفسه:\n${detectedAmbiguities
        .map((a, idx) => `${idx + 1}. ${a.topic}: ${a.detailsFromDeed} — (يلزم التحقق من: ${a.verificationNeeded})`)
        .join('\n')}`
    : ''
}${userExtra}

---
${MEMO_MANDATORY_DISCLAIMER}`;
    } else {
      deadlineAlert = `تنبيه بالتحقق من المدة النظامية: مدة الاعتراض بطلب الاستئناف هي (${allowedDays}) يوماً تبدأ من اليوم التالي لتسليم نسخة صك الحكم عبر منصة ناجز (${statutoryBasisLine}). يجب التحقق بدقة من تاريخ الاستلام الفعلي والأيام المتبقية قبل الرفع الرسمي.`;

      const defectsList =
        context?.reasoningDefects && context.reasoningDefects.length > 0
          ? context.reasoningDefects.map((d, i) => `${i + 1}. ${d}`).join('\n')
          : reasoningFromDeed
          ? `1. مراجعة الأسباب التي بنى عليها الحكم قضاءه (${reasoningFromDeed}) وبيان أوجه القصور في التسبيب أو عدم الرد على الدفوع الجوهرية الثابتة في أوراق القضية.`
          : `1. مراجعة مواضع القصور في التسبيب أو إغفال الدفوع الجوهرية في حيثيات الصك بمراجعة أصل ملف القضية.`;

      const appealOutcomeRequest = nature.isCriminal
        ? `2. وفي الموضوع: نقض وإلغاء الحكم المعترض عليه رقم (${deedNo})، والقضاء مجدداً بما يحقق العدالة وفق الثابت في الأوراق وأحكام نظام الإجراءات الجزائية.`
        : `2. وفي الموضوع: نقض وإلغاء الحكم المعترض عليه رقم (${deedNo})، والقضاء مجدداً بما يوافق الثابت في العقد والمستندات وأحكام (${statutoryBasisLine}).`;

      draftText = `بسم الله الرحمن الرحيم

${suitabilityNoticeBlock}أصحاب الفضيلة رئيس وأعضاء محكمة الاستئناف الموقرة — الدائرة الاستئنافية المختصة — سلمهم الله
السلام عليكم ورحمة الله وبركاته، وبعد:

الموضوع: لائحة اعتراضية بطلب الاستئناف على صك الحكم رقم (${deedNo})
الصادر من: ${court} — ${circuit} (${nature.natureLabel})
في القضية رقم: (${caseNo}) وتاريخ الصك: (${hijriDate})
تاريخ استلام نسخة الحكم: (${receiptDate})
المستأنِف: ${roleLabel} (${petitionerName})
المستأنَف ضده: ${respondentName}

[تنبيه نظامي بشأن المدة]: ${deadlineAlert}

أولاً: من حيث الشكل (القبول الشكلي):
صدر صك الحكم الابتدائي محل الاعتراض برقم (${deedNo}) وتاريخ (${hijriDate}) من ${court} (${circuit})، وجرى استلام نسخته بتاريخ (${receiptDate}). ولما كان السند النظامي للاعتراض هو (${statutoryBasisLine}) بمدة نظامية قدرها (${allowedDays} يوماً)، فإننا نلتمس قبول الاعتراض شكلاً بعد التحقق من تاريخ التبليغ في بوابة ناجز.

ثانياً: منطوق الحكم المعترض عليه (حرفياً كما ورد في الصك):
"${verdict}"
${comprehensiveSummaryBlock ? `\nبيانات مكملة مستخرجة من الصك:\n${comprehensiveSummaryBlock}` : ''}

ثالثاً: ملخص الوقائع والأسباب كما وردت في الصك:
${facts}
${reasoningFromDeed ? `\nأسباب الحكم الواردة في الصك:\n${reasoningFromDeed}` : ''}
${expertClean ? `\nما ورد في الصك بشأن تقرير الخبرة:\n${expertClean}` : ''}

رابعاً: أسباب الاعتراض ومواضع القصور في التسبيب والحيثيات:
${defectsList}
${statutesLine ? `- المواد النظامية المذكورة في الصك محل المراجعة: ${statutesLine}` : ''}
${evidenceSection ? `- الأدلة والمستندات المشار إليها في الصك:\n${evidenceSection}` : ''}
${userExtra}
خامساً: طلبات المستأنِف:
بناءً على ما تقدم من وقائع وأسباب ومطاعن، نلتمس من أصحاب الفضيلة الحكم بالآتي:
1. قبول الاعتراض بطلب الاستئناف شكلاً لتقديمه ضمن الميعاد النظامي.
${appealOutcomeRequest}
3. احتياطياً: إعادة القضية إلى الدائرة الابتدائية لاستيفاء التحقيق والرد على الدفوع الجوهرية${expertClean ? ' ومناقشة الملاحظات على تقرير الخبرة' : ''}.

والله يحفظكم ويرعاكم ويسدد خطاكم،،،
مقدمه/ ${roleLabel}
التوقيع: .........................
التاريخ: ${MEMO_MISSING_PLACEHOLDER}

---
${MEMO_MANDATORY_DISCLAIMER}`;
    }
  } else if (memoTypeId === 'reconsideration_petition') {
    const userProvidedReason = cleanOrUndefined(reconsiderationReasonInput);
    const hasReason = Boolean(userProvidedReason);
    reconsiderationReasonFound = hasReason;
    reconsiderationGroundCited =
      userProvidedReason ||
      'لم يظهر في نص المستند المرفق سبب صريح ومتحقق من الحالات الحصرية لالتماس إعادة النظر.';

    const knowledgeDate = cleanOrUndefined(knowledgeDateInput) || MEMO_MISSING_PLACEHOLDER;
    const petitionStatute = nature.isCriminal
      ? 'المادتين (204 و205) من نظام الإجراءات الجزائية'
      : nature.isCommercial
      ? 'المادة (86) من نظام المحاكم التجارية والمادتين (200 و201) من نظام المرافعات الشرعية'
      : 'المادتين (200 و201) من نظام المرافعات الشرعية';

    deadlineAlert = nature.isCriminal
      ? 'في القضايا الجزائية، يخضع التماس إعادة النظر للحالات الحصرية الواردة في المادة (204) من نظام الإجراءات الجزائية مع إرفاق البينة الموثقة على السبب وتاريخ العلم به.'
      : 'المدة النظامية لالتماس إعادة النظر هي (30) ثلاثون يوماً تبدأ من اليوم الذي يثبت فيه علم الملتمس بتوافر أحد الأسباب الحصرية المنصوص عليها في المادة (200) من نظام المرافعات الشرعية.';

    independentAdvisoryNotes = {
      show: true,
      title: !hasReason
        ? 'ملاحظات استشارية مستقلة: عدم ظهور سبب صريح لالتماس إعادة النظر في المستند والبدائل النظامية المتاحة'
        : 'ملاحظات استشارية مستقلة بعد اكتساب القطعية (إرشادات التحقق والمسارات الموازية)',
      summary: !hasReason
        ? `لم يظهر في نص الصك المرفق (${nature.natureLabel}) سبب حاسم ومتحقق بمفرده من الحالات الحصرية لالتماس إعادة النظر وفق (${petitionStatute}). وعليه تم إعداد المسودة مع تحديد البيانات المطلوب التحقق منها من ملف القضية، وتُعرض أدناه المسارات النظامية الموازية:`
        : `يجب إرفاق البينة الموثقة التي تثبت تاريخ العلم الفعلي بسبب الالتماس وفق (${petitionStatute})، مع مراعاة المسارات النظامية الموازية التالية عند الاقتضاء:`,
      alternatives: buildStandardPostDeadlineAlternatives(nature.isCriminal),
    };

    draftText = `بسم الله الرحمن الرحيم

${suitabilityNoticeBlock}أصحاب الفضيلة رئيس وأعضاء ${court} (${circuit}) — سلمهم الله
السلام عليكم ورحمة الله وبركاته، وبعد:

الموضوع: صحيفة التماس إعادة نظر في الحكم النهائي رقم (${deedNo})
الصادر في القضية رقم: (${caseNo}) وتاريخ: (${hijriDate})
طبيعة الصك: ${nature.natureLabel}
الملتمس: ${roleLabel} (${petitionerName})
الملتمس ضده: ${respondentName}

أولاً: بيان الحكم الملتمس إعادة النظر فيه ومنطوقه حرفياً:
صدر الصك رقم (${deedNo}) وتاريخ (${hijriDate}) وقضى منطوقه حرفياً بـ:
"${verdict}"
${comprehensiveSummaryBlock ? `\nعناصر إضافية مستخرجة من الصك:\n${comprehensiveSummaryBlock}` : ''}

ثانياً: سبب الالتماس المعتبر نظاماً وبدء احتساب المدة من تاريخ العلم:
- السند النظامي الملائم لطبيعة الصك: ${petitionStatute}.
- سبب الالتماس: ${
      hasReason
        ? userProvidedReason
        : `لم يظهر في نص الصك المرفق سبب محدد ومتحقق من الحالات الحصرية للالتماس؛ يلزم من مقدم الطلب تحديد السبب النظامي بدقة وإرفاق مستنداته القاطعة من ملف القضية قبل التقديم الرسمي.`
    }
- تاريخ العلم الفعلي بالسبب: ${knowledgeDate} (مع إرفاق البينة الدالة على تاريخ العلم).

ثالثاً: الوقائع الواردة في الصك والملابسات المؤيدة للالتماس:
${facts}
${
  detectedAmbiguities.length > 0
    ? `\nملاحظات ونقاط تستدعي التحقق من ملف القضية:\n${detectedAmbiguities
        .map((a, idx) => `${idx + 1}. ${a.topic}: ${a.detailsFromDeed} — (المطلوب التحقق منه: ${a.verificationNeeded})`)
        .join('\n')}`
    : ''
}
${userExtra}
رابعاً: طلبات الملتمس:
بناءً على ما تقدم، نلتمس من أصحاب الفضيلة التكرم بالحكم بالآتي:
1. قبول التماس إعادة النظر شكلاً لتقديمه وفق الضوابط والميعاد النظامي من تاريخ العلم بالسبب المبيّن أعلاه.
2. وقف تنفيذ الحكم الملتمس إعادة النظر فيه مؤقتاً لحين الفصل في الالتماس متى ما توافرت مبرراته النظامية.
3. وفي الموضوع: إعادة النظر في الحكم رقم (${deedNo}) والعدول عنه والقضاء مجدداً بما يقتضيه الوجه الشرعي والنظامي وفق البينات المقدمة.

والله يحفظكم ويرعاكم،،،
مقدمه/ ${roleLabel}
التوقيع: .........................
التاريخ: ${MEMO_MISSING_PLACEHOLDER}

---
${MEMO_MANDATORY_DISCLAIMER}`;
  } else if (memoTypeId === 'expert_report_comment') {
    if (nature.isFinal || nature.hasEnforceableFormula || nature.isAppellate || nature.isSupreme) {
      draftText = buildPostFinalityPreJudgmentMismatchBlock(
        'مذكرة تعقيب على تقرير الخبرة',
        'يُقدّم التعقيب على تقرير الخبرة قبل إقفال باب المرافعة وأثناء تداول الدعوى، بينما الصك المرفق حكم قضائي نهائي / استئنافي لا يصح التعامل معه بوصفه جلسة مرافعة جارية.'
      );
    } else {
      draftText = `بسم الله الرحمن الرحيم

${suitabilityNoticeBlock}أصحاب الفضيلة رئيس وأعضاء ${circuit} في ${court} — سلمهم الله
السلام عليكم ورحمة الله وبركاته، وبعد:

الموضوع: مذكرة تعقيب على تقرير الخبرة
في القضية رقم: (${caseNo}) وتاريخ: (${hijriDate})
طبيعة الملف: ${nature.natureLabel}
المدعي: ${plaintiff} | المدعى عليه: ${defendant}
مقدمة من: ${roleLabel}

أولاً: خلاصة ما ورد في المستند بشأن الوقائع وتقرير الخبرة:
- الوقائع الواردة في المستند: ${facts}
- ما ورد بشأن تقرير الخبرة: ${expertClean || MEMO_MISSING_PLACEHOLDER}
${comprehensiveSummaryBlock ? `\nبيانات مكملة من المستند:\n${comprehensiveSummaryBlock}` : ''}

ثانياً: الملاحظات الفنية والنظامية على تقرير الخبرة (وفق نظام الإثبات المواد 110 - 122):
1. مدى التزام التقرير بنطاق المأمورية المحددة في قرار الندب: يُستكمل بمراجعة قرار الندب وتقرير الخبير في ملف القضية.
2. مدى مناقشة الخبير لكافة المستندات والبينات المقدمة من الأطراف: ${
        context?.reasoningDefects?.length
          ? context.reasoningDefects.join('؛ ')
          : 'تُراجع المستندات التي أغفل التقرير مناقشتها وتُرفق جدولياً.'
      }
3. مدى كفاية التسبيب الفني والمنهجية المحاسبية/الهندسية المتبعة في النتيجة النهائية للتقرير: يُستكمل بتفصيل الفروقات الرقمية أو الفنية من واقع التقرير.
${userExtra}
ثالثاً: الطلبات الختامية:
نلتمس من فضيلتكم التكرم بما يلي:
1. الأخذ بالملاحظات الجوهرية الواردة أعلاه على تقرير الخبرة.
2. إعادة المأمورية إلى الخبير لاستيفاء أوجه النقص والرد على الملاحظات المذكورة، أو ندب خبير آخر محايد وفق أحكام نظام الإثبات.

والله يحفظكم ويرعاكم،،،
مقدمه/ ${roleLabel}
التوقيع: .........................
التاريخ: ${MEMO_MISSING_PLACEHOLDER}

---
${MEMO_MANDATORY_DISCLAIMER}`;
    }
  } else if (memoTypeId === 'incidental_requests_defense') {
    if (nature.isFinal || nature.hasEnforceableFormula || nature.isAppellate || nature.isSupreme) {
      draftText = buildPostFinalityPreJudgmentMismatchBlock(
        'مذكرة بدفاع وطلبات عارضة',
        'تُقدّم الطلبات العارضة قبل إقفال باب المرافعة في دعوى قائمة، ولا تنطبق على صك حكم نهائي أو مذيل بالصيغة التنفيذية؛ بل يتعين توجيه الإجراء إلى المسارات النظامية لما بعد القطعية.'
      );
    } else {
      draftText = `بسم الله الرحمن الرحيم

${suitabilityNoticeBlock}أصحاب الفضيلة رئيس وأعضاء ${circuit} في ${court} — سلمهم الله
السلام عليكم ورحمة الله وبركاته، وبعد:

الموضوع: مذكرة بدفاع وطلبات عارضة
في القضية رقم: (${caseNo}) وتاريخ: (${hijriDate})
طبيعة الملف: ${nature.natureLabel}
المدعي: ${plaintiff} | المدعى عليه: ${defendant}
مقدمة من: ${roleLabel}

أولاً: موجز الوقائع كما وردت في المستند:
${facts}
${comprehensiveSummaryBlock ? `\nعناصر إضافية مستخلصة من المستند:\n${comprehensiveSummaryBlock}` : ''}

ثانياً: بيان ارتباط الطلب العارض بالدعوى الأصلية وأسانيده (${statutoryBasisLine}):
1. وجه الارتباط الموضوعي بالدعوى الأصلية المنظورة: يُبيّن مقدم الطلب العلاقة المباشرة بين الطلب العارض والطلبات الأصلية في ملف الدعوى قبل إقفال باب المرافعة.
2. أوجه الدفاع التكميلية المستندة إلى أوراق الملف:
${substantiveSection}
${userExtra}
ثالثاً: الطلبات العارضة والختامية:
نلتمس من فضيلتكم التكرم بالحكم بالآتي:
1. قبول الطلب العارض شكلاً لارتباطه المباشر بالدعوى الأصلية وتقديمه قبل إقفال باب المرافعة.
2. إجابة مقدم المذكرة إلى طلباته العارضة والموضوعية المبيّنة أعلاه وفق الثابت في الأوراق.

والله يحفظكم ويرعاكم،،،
مقدمه/ ${roleLabel}
التوقيع: .........................
التاريخ: ${MEMO_MISSING_PLACEHOLDER}

---
${MEMO_MANDATORY_DISCLAIMER}`;
    }
  } else {
    // correction_interpretation_request — معالجة ذكية شاملة لمواضع الغموض والحساب وطبيعة الصك
    const correctionStatute = nature.isCriminal
      ? 'المادة (218) من نظام الإجراءات الجزائية (الإحالة التكميلية فيما لم يرد فيه نص وبما لا يتعارض مع طبيعة الدعوى الجزائية) مقروءة مع المواد (171 و172 و173) من نظام المرافعات الشرعية'
      : 'المواد (171 و172 و173) من نظام المرافعات الشرعية';

    const targetCourtHeader = nature.isAppellate
      ? `أصحاب الفضيلة رئيس وأعضاء ${circuit} في ${court} (أو الدائرة مصدرة الموضع محل الإيضاح) — سلمهم الله`
      : `أصحاب الفضيلة رئيس وأعضاء ${circuit} في ${court} — سلمهم الله`;

    const ambiguitiesDraftBlock =
      detectedAmbiguities.length > 0
        ? detectedAmbiguities
            .map(
              (item, idx) =>
                `${idx + 1}. ${item.topic}:\n   - الثابت في نص الصك: ${item.detailsFromDeed}\n   - البيانات التي تتطلب التحقق والاستكمال من ملف القضية أو ملاحظات مقدم الطلب: ${item.verificationNeeded}`
            )
            .join('\n\n')
        : `1. لم يرصد النص المتاح بمفرده خطأً كتابياً أو حسابياً ظاهراً بصورة آلية؛ لذا يلزم على مقدم الطلب تحديد العبارة الدقيقة أو الرقم محل التصحيح أو التفسير في منطوق الصك وإرفاق ما يؤيده من ملف القضية.`;

    const specificVerificationItems =
      detectedAmbiguities.length > 0
        ? detectedAmbiguities.map((item, idx) => `${idx + 1}. ${item.verificationNeeded}`).join('\n')
        : '1. تحديد موضع الخطأ المادي أو الغموض بدقة من نسخة الصك الرسمية ومطابقته مع محاضر الضبط والجلسات.';

    draftText = `بسم الله الرحمن الرحيم

${suitabilityNoticeBlock}${targetCourtHeader}
السلام عليكم ورحمة الله وبركاته، وبعد:

الموضوع: طلب تصحيح / تفسير ما وقع من لبس أو حاجة إلى إيضاح في صك الحكم رقم (${deedNo})
في القضية رقم: (${caseNo}) وتاريخ الصك: (${hijriDate})
طبيعة الصك: ${nature.natureLabel}
المدعي: ${plaintiff} | المدعى عليه: ${defendant}
مقدم الطلب: ${roleLabel}

أولاً: خلاصة الحكم والمنطوق محل الطلب (حرفياً كما ورد في الصك):
"${verdict}"
${comprehensiveSummaryBlock ? `\nالعناصر الإجرائية والموضوعية المرافقة في الصك:\n${comprehensiveSummaryBlock}` : ''}
${cleanOrUndefined(context?.verbatimFacts) ? `\nموجز الوقائع الثابتة في الصك:\n${context!.verbatimFacts}` : ''}

ثانياً: السند النظامي ومواضع الغموض أو الإيضاح والحساب المستخرجة من نص الصك:
- السند النظامي الملائم لطبيعة الصك: ${correctionStatute}.
- النقاط التي تستدعي الإيضاح أو التفسير أو التحقق الحسابي وفق ما ورد في الصك نفسه:

${ambiguitiesDraftBlock}
${userExtra}
ثالثاً: بيانات يلزم التحقق منها واستكمالها من ملف القضية قبل التقديم الرسمي:
${specificVerificationItems}

رابعاً: الطلبات الختامية:
بناءً على ما تقدم — واستناداً إلى (${correctionStatute}) ودون المساس بأصل القضاء أو موضوع الحكم — نلتمس من أصحاب الفضيلة التكرم بالآتي:
1. النظر في مواضع الإيضاح والتفسير أو التصحيح المادي/الحسابي المبيّنة في البند (ثانياً) أعلاه وفق الثابت في ملف القضية.
2. إصدار قرار بالتفسير أو التصحيح اللازم وإلحاقه بنسخة صك الحكم رقم (${deedNo}) وإبلاغ الجهات المعنية بالتنفيذ بموجبه عند الاقتضاء.

والله يحفظكم ويرعاكم ويسدد على طريق الحق خطاكم،،،
مقدمه/ ${roleLabel}
التوقيع: .........................
التاريخ: ${MEMO_MISSING_PLACEHOLDER}

---
${MEMO_MANDATORY_DISCLAIMER}`;
  }

  return {
    memoTypeId,
    memoTitle: meta.title,
    draftText,
    deadlineAlert,
    procedureSuitabilityAlert: suitability,
    detectedAmbiguities,
    reconsiderationReasonFound,
    reconsiderationGroundCited,
    independentAdvisoryNotes,
    missingFieldsDetected: extractMissingFieldsChecklist(context, draftText),
    disclaimer: MEMO_MANDATORY_DISCLAIMER,
    provider: 'zero-hallucination-template',
  };
}

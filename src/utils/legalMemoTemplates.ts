import {
  AnalysisResult,
  DraftedMemorandumResult,
  LegalMemoAlternativePath,
  LegalMemoCategoryId,
  LegalMemoContext,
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
    statutoryContext: 'المادة (187) مرافعات شرعية / المادة (194) إجراءات جزائية',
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
      'يُقدم للدائرة مصدرة الحكم لتصحيح ما وقع في الصك من أخطاء مادية بحتة كتابية أو حسابية، أو لتفسير غموض أو لبس ورد في منطوق الحكم.',
    statutoryContext: 'المواد (171 - 173) من نظام المرافعات الشرعية',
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
    trimmed === 'غير مذكور في نص الصك المرفق'
  ) {
    return undefined;
  }
  return trimmed;
}

export function valueOrPlaceholder(val?: string | null): string {
  return cleanOrUndefined(val) || MEMO_MISSING_PLACEHOLDER;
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
    safeParties.find((p) => String(p?.role || '').includes('مدعي') && !String(p?.role || '').includes('عليه'));

  const defendantParty =
    deed?.parties?.defendants?.[0] ||
    safeParties.find((p) => String(p?.role || '').includes('مدعى عليه') || String(p?.role || '').includes('متهم'));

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
    evidenceEval?.digitalEvidenceAssessment ? `تقييم الدليل الرقمي: ${evidenceEval.digitalEvidenceAssessment}` : '',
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

  return {
    sourceLabel: isJudgmentDeed ? 'نتيجة تحليل صك الحكم القضائي' : 'نتيجة تحليل محضر الضبط / أوراق القضية',
    caseNumber: cleanOrUndefined(deed?.originalCaseNumber || analysis.caseNumber),
    deedNumber: cleanOrUndefined(deed?.deedNumber),
    courtName: cleanOrUndefined(deed?.courtName || deedVerdict?.courtName || analysis.jurisdiction),
    circuitName: cleanOrUndefined(deed?.circuitName || deed?.circuitType),
    caseClassification: cleanOrUndefined(
      deed?.circuitType ||
        deed?.legalQualification?.disputeNature ||
        analysis.jurisdiction
    ),
    hijriDate: cleanOrUndefined(deed?.deedDate || analysis.caseDate),
    gregorianDate: cleanOrUndefined(deed?.deedDateGregorian || analysis.caseDateGregorian),
    receiptDate: cleanOrUndefined(deed?.receiptDate),
    plaintiff: cleanOrUndefined(plaintiffParty?.name),
    defendant: cleanOrUndefined(defendantParty?.name),
    defendantId: cleanOrUndefined(defendantParty?.idNumber),
    verbatimFacts: cleanOrUndefined(
      [deed?.caseFacts?.claimSummary, deed?.caseFacts?.responseSummary]
        .filter((v) => Boolean(cleanOrUndefined(v)))
        .join('\n') || analysis.caseSummary
    ),
    verbatimVerdict: cleanOrUndefined(deed?.verdict?.pronouncedText || deedVerdict?.verdictText),
    reasoningSummary: cleanOrUndefined(
      reasoningText
        ? `- ${reasoningText}`
        : deedVerdict?.judicialGrounds?.join('\n- ')
    ),
    reasoningDefects: (deed?.reasoningAndGrounds?.reasoningDefects || []).filter((d) =>
      Boolean(cleanOrUndefined(d))
    ),
    expertReportDetails: cleanOrUndefined(
      deed?.reasoningAudit?.expertReportAssessment
    ),
    evidenceList,
    explicitStatutesInDocument: explicitStatutes,
    formalDefensesFromAnalysis: (analysis.defenseStrategy?.formalDefenses || []).map((d) => ({
      defense: d.defense,
      legalGround: d.legalGround,
      practicalApplication: d.practicalApplication,
    })),
    substantiveDefensesFromAnalysis: (analysis.defenseStrategy?.substantiveDefenses || []).map((d) => ({
      defense: d.defense,
      legalGround: d.legalGround,
      practicalApplication: d.practicalApplication,
    })),
    proceduralViolations: (analysis.proceduralLegality?.proceduralViolations || []).map(
      (v) => `${v.violation} (${v.articleReference})`
    ),
    isJudgmentDeed,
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

  const isFinalOrExceeded = Boolean(
    dl?.isDeadlineExceeded ||
      dl?.isFinalByText ||
      dl?.isSupremeCourtFinal ||
      standing?.هل_تجاوز_المدة ||
      deedJson?.ملاحظات_بعد_فوات_المدة?.isTriggered
  );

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
    verbatimFacts: cleanOrUndefined(deedJson?.الوقائع),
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
    deadlineStatusLabel: cleanOrUndefined(standing?.الحالة || dl?.statusLabel || deedJson?.هل_الحكم_نهائي),
    deadlineStatusDetail: cleanOrUndefined(dl?.statusDetail || standing?.ملخص_الموقف || deedJson?.الصفة_النهائية),
  };
}

/**
 * Recommends the most legally appropriate memorandum type based on analysis status & deadline check.
 */
export function getRecommendedMemoType(ctx: LegalMemoContext | null): LegalMemoCategoryId {
  if (!ctx) return 'defense_reply';
  if (ctx.isJudgmentDeed) {
    if (ctx.isFinalOrDeadlineExceeded) {
      return 'reconsideration_petition';
    }
    return 'appeal_brief';
  }
  return 'defense_reply';
}

export function buildStandardPostDeadlineAlternatives(): LegalMemoAlternativePath[] {
  return [
    {
      title: 'طلب النقض أمام المحكمة العليا',
      statutoryBasis: 'المادة (193) من نظام المرافعات الشرعية / المادة (198) من نظام الإجراءات الجزائية',
      guidance:
        'يُدرس في حال كان الحكم صادراً من محكمة الاستئناف ولم تنقضِ مهلة النقض (30 يوماً أو 10 أيام للمستعجل)، وكان محل الطعن مخالفة أحكام الشريعة أو النظام أو عدم الاختصاص أو الخطأ في تكييف الواقعة.',
    },
    {
      title: 'طلب تصحيح أو تفسير الحكم',
      statutoryBasis: 'المواد (171 - 173) من نظام المرافعات الشرعية',
      guidance:
        'يُقدم للدائرة مصدرة الحكم إذا كان الإشكال يتعلق بخطأ مادي كتابي أو حسابي ظاهر في الصك (م 171) أو بغموض ولبس في منطوق الحكم يستلزم التفسير (م 172).',
    },
    {
      title: 'المعالجة التنفيذية والصلح (محكمة التنفيذ / منصة تراضي)',
      statutoryBasis: 'نظام التنفيذ ولائحته التنفيذية (المادة 46) ومنصة تراضي',
      guidance:
        'عند اكتساب الحكم القطعية وصيرورته سنداً تنفيذياً، يُنصح بدراسة طلب مهلة أو تقسيط أو إبرام صلح تنفيذي موثق عبر منصة تراضي لتفادي إجراءات الإيقاف والحجز.',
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
    missing.push('استكمال الحقول المشار إليها بعبارة [غير مذكور في المستند - يُستكمل من ملف القضية]');
  }
  return missing;
}

/**
 * Deterministic Zero-Hallucination fallback generator used only if the Gemini API is unreachable.
 * Strictly avoids fabricating facts, dates, amounts, names, or unverified statute articles.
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
  const expert = valueOrPlaceholder(context?.expertReportDetails);
  const statutesLine =
    context?.explicitStatutesInDocument && context.explicitStatutesInDocument.length > 0
      ? context.explicitStatutesInDocument.join('، ')
      : MEMO_MISSING_PLACEHOLDER;

  const evidenceSection =
    context?.evidenceList && context.evidenceList.length > 0
      ? context.evidenceList.map((e, i) => `${i + 1}. ${e}`).join('\n')
      : `- ${MEMO_MISSING_PLACEHOLDER}`;

  const formalSection =
    context?.formalDefensesFromAnalysis && context.formalDefensesFromAnalysis.length > 0
      ? context.formalDefensesFromAnalysis
          .map((d, i) => `${i + 1}. ${d.defense} (السند: ${d.legalGround})`)
          .join('\n')
      : `1. مراجعة الجوانب الشكلية والاختصاص والصفة والمواعيد الإجرائية وفق الثابت في ملف القضية (${MEMO_MISSING_PLACEHOLDER}).`;

  const substantiveSection =
    context?.substantiveDefensesFromAnalysis && context.substantiveDefensesFromAnalysis.length > 0
      ? context.substantiveDefensesFromAnalysis
          .map((d, i) => `${i + 1}. ${d.defense} (السند: ${d.legalGround})`)
          .join('\n')
      : context?.reasoningDefects && context.reasoningDefects.length > 0
      ? context.reasoningDefects.map((d, i) => `${i + 1}. ${d}`).join('\n')
      : `1. تفنيد وقائع الدعوى وأدلتها وفق الثابت حرفياً في المستند المرفق (${MEMO_MISSING_PLACEHOLDER}).`;

  const userExtra = cleanOrUndefined(userNotes)
    ? `\nملاحظات وطلبات إضافية من مقدم المذكرة:\n${userNotes?.trim()}\n`
    : '';

  let draftText = '';
  let deadlineAlert: string | undefined;
  let reconsiderationReasonFound: boolean | null = null;
  let reconsiderationGroundCited: string | undefined;
  let independentAdvisoryNotes: DraftedMemorandumResult['independentAdvisoryNotes'];

  if (memoTypeId === 'defense_reply') {
    const isPlaintiff = resolvedPartyRole === 'plaintiff';
    const primaryRequest = isPlaintiff
      ? '1. أصلياً: قبول ما ورد في هذه المذكرة من ردود وأسانيد والحكم بإجابة المدّعي إلى طلباته الثابتة في أوراق الدعوى وفق الوجه الشرعي والنظامي.'
      : '1. أصلياً: قبول الدفوع الشكلية والموضوعية المبيّنة أعلاه والحكم بما يقتضيه الوجه الشرعي والنظامي برد الدعوى أو صرف النظر عنها وفق الثابت في الأوراق.';
    draftText = `بسم الله الرحمن الرحيم

أصحاب الفضيلة رئيس وأعضاء ${circuit} في ${court} — سلمهم الله
السلام عليكم ورحمة الله وبركاته، وبعد:

الموضوع: ${isPlaintiff ? 'مذكرة رد وتعقيب من المدّعي' : 'مذكرة رد ودفاع'}
في القضية المقيدة برقم: (${caseNo}) وتاريخ: (${hijriDate})
المقامة من المدعي: ${plaintiff}
ضد المدعى عليه: ${defendant}
مقدمة من: ${roleLabel}

أصحاب الفضيلة،
تقديراً لمقام القضاء وحرصاً على إيضاح الحقيقة وفق الثابت في أوراق الدعوى دون زيادة أو تحريف، نتقدم لفضيلتكم بهذه المذكرة على النحو الآتي:

أولاً: ملخص الوقائع كما وردت في المستند حرفياً:
${facts}

ثانياً: الدفوع الشكلية:
${formalSection}

ثالثاً: الدفوع الموضوعية والأسانيد المرتبطة بوقائع الدعوى والأدلة:
${substantiveSection}

الموقف من الأدلة وتقرير الخبرة المذكورة في المستند:
- الأدلة والمستندات الواردة في النص:
${evidenceSection}
- ما ورد بشأن تقرير الخبرة: ${expert}
- المواد النظامية المذكورة صراحة في المستند: ${statutesLine}
${userExtra}
رابعاً: الطلبات الختامية:
بناءً على ما تقدم من وقائع ودفوع شكلية وموضوعية، نلتمس من فضيلتكم التكرم بالحكم بالآتي:
${primaryRequest}
2. احتياطياً: تمكين مقدم المذكرة من استكمال البينات والمستندات المؤيدة لموقفه أو إحالة ما يستدعي الفحص الفني إلى جهة خبرة محايدة عند الاقتضاء.

والله يحفظكم ويرعاكم ويسدد على طريق الحق خطاكم،،،
مقدمه/ ${roleLabel}
التوقيع: .........................
التاريخ: ${MEMO_MISSING_PLACEHOLDER}

---
${MEMO_MANDATORY_DISCLAIMER}`;
  } else if (memoTypeId === 'appeal_brief') {
    const allowedDays = context?.appealDaysAllowed || (context?.isUrgent ? 10 : 30);
    deadlineAlert = context?.isFinalOrDeadlineExceeded
      ? `تنبيه نظامي هام: تشير بيانات الصك إلى تجاوز مدة الاعتراض النظامية (${allowedDays} يوماً) أو اكتساب الحكم القطعية. يُرجى التحقق الفوري من تاريخ استلام الصك عبر منصة ناجز، وفي حال انقضاء المدة يُدرس مسار «التماس إعادة النظر» أو البدائل النظامية الأخرى.`
      : `تنبيه بالتحقق من المدة النظامية: مدة الاعتراض بطلب الاستئناف هي (${allowedDays}) يوماً تبدأ من اليوم التالي لتسليم نسخة صك الحكم عبر منصة ناجز. يجب التحقق بدقة من تاريخ الاستلام الفعلي والأيام المتبقية قبل الرفع الرسمي.`;

    const defectsList =
      context?.reasoningDefects && context.reasoningDefects.length > 0
        ? context.reasoningDefects.map((d, i) => `${i + 1}. ${d}`).join('\n')
        : `1. مراجعة مواضع القصور في التسبيب أو إغفال الدفوع الجوهرية في حيثيات الصك (${MEMO_MISSING_PLACEHOLDER}).`;

    draftText = `بسم الله الرحمن الرحيم

أصحاب الفضيلة رئيس وأعضاء محكمة الاستئناف الموقرة — الدائرة الاستئنافية المختصة — سلمهم الله
السلام عليكم ورحمة الله وبركاته، وبعد:

الموضوع: لائحة اعتراضية بطلب الاستئناف على صك الحكم رقم (${deedNo})
الصادر من: ${court} — ${circuit}
في القضية رقم: (${caseNo}) وتاريخ الصك: (${hijriDate})
تاريخ استلام نسخة الحكم: (${receiptDate})
المستأنِف: ${roleLabel} (${petitionerName})
المستأنَف ضده: ${respondentName}

[تنبيه نظامي بشأن المدة]: ${deadlineAlert}

أولاً: من حيث الشكل (القبول الشكلي):
صدر صك الحكم محل الاعتراض برقم (${deedNo}) وتاريخ (${hijriDate})، وجرى استلام نسخته بتاريخ (${receiptDate}). ولما كان الاعتراض مقدماً خلال الميعاد النظامي المقرر (${allowedDays} يوماً وفق نظام المرافعات الشرعية / الإجراءات الجزائية)، فإننا نلتمس قبول الاستئناف شكلاً بعد التحقق من تاريخ التبليغ في بوابة ناجز.

ثانياً: منطوق الحكم المعترض عليه (حرفياً كما ورد في الصك):
"${verdict}"

ثالثاً: ملخص الوقائع كما وردت في الصك:
${facts}

رابعاً: أسباب الاستئناف ومواضع الاعتراض في التسبيب والحيثيات:
${defectsList}
- المواد النظامية المذكورة في الصك محل المراجعة: ${statutesLine}
- ما ورد بشأن تقرير الخبرة والأدلة: ${expert}
${userExtra}
خامساً: طلبات المستأنِف:
بناءً على ما تقدم من أسباب ومطاعن، نلتمس من أصحاب الفضيلة الحكم بالآتي:
1. قبول الاعتراض بطلب الاستئناف شكلاً لتقديمه ضمن الميعاد النظامي.
2. وفي الموضوع: نقض وإلغاء الحكم المعترض عليه رقم (${deedNo})، والقضاء مجدداً بما يحقق العدالة وفق الثابت في الأوراق.
3. احتياطياً: إعادة القضية إلى الدائرة الابتدائية لاستيفاء التحقيق والرد على الدفوع الجوهرية.

والله يحفظكم ويرعاكم ويسدد خطاكم،،،
مقدمه/ ${roleLabel}
التوقيع: .........................
التاريخ: ${MEMO_MISSING_PLACEHOLDER}

---
${MEMO_MANDATORY_DISCLAIMER}`;
  } else if (memoTypeId === 'reconsideration_petition') {
    const userProvidedReason = cleanOrUndefined(reconsiderationReasonInput);
    const hasReason = Boolean(userProvidedReason);
    reconsiderationReasonFound = hasReason;
    reconsiderationGroundCited = userProvidedReason || 'لم يظهر في نص المستند المرفق سبب صريح ومتحقق من الحالات الحصرية لالتماس إعادة النظر.';

    const knowledgeDate = cleanOrUndefined(knowledgeDateInput) || MEMO_MISSING_PLACEHOLDER;
    deadlineAlert =
      'المدة النظامية لالتماس إعادة النظر هي (30) ثلاثون يوماً تبدأ من اليوم الذي يثبت فيه علم الملتمس بتوافر أحد الأسباب الحصرية المنصوص عليها في المادة (200) من نظام المرافعات الشرعية (أو المادة 204 من نظام الإجراءات الجزائية).';

    if (!hasReason) {
      independentAdvisoryNotes = {
        show: true,
        title: 'ملاحظات استشارية مستقلة: عدم ظهور سبب صريح لالتماس إعادة النظر في المستند والبدائل النظامية المتاحة',
        summary:
          'لم يظهر في نص الصك أو المستند المرفق سبب واضح ومتحقق من الأسباب الحصرية لالتماس إعادة النظر (مثل غش الخصم، أو تزوير ورقة بُني عليها الحكم، أو العثور بعد الحكم على أوراق قاطعة تعذر إبرازها قبل الحكم، أو تناقض المنطوق، أو القضاء بما لم يطلبه الخصوم). وعليه تم إعداد هيكل الالتماس مع خانات واضحة للاستكمال، وتُعرض أدناه البدائل النظامية الأخرى لدراستها حسب واقع الملف:',
        alternatives: buildStandardPostDeadlineAlternatives(),
      };
    } else {
      independentAdvisoryNotes = {
        show: true,
        title: 'ملاحظات استشارية مستقلة بعد اكتساب القطعية (إرشادات التحقق والمسارات الموازية)',
        summary:
          'يجب إرفاق البينة الموثقة التي تثبت تاريخ العلم الفعلي بسبب الالتماس للتأكد من تقديمه خلال (30) يوماً من تاريخ العلم وفق المادة (201) من نظام المرافعات الشرعية، مع مراعاة المسارات النظامية الموازية التالية عند الاقتضاء:',
        alternatives: buildStandardPostDeadlineAlternatives(),
      };
    }

    draftText = `بسم الله الرحمن الرحيم

أصحاب الفضيلة رئيس وأعضاء ${court} (${circuit}) — سلمهم الله
السلام عليكم ورحمة الله وبركاته، وبعد:

الموضوع: صحيفة التماس إعادة نظر في الحكم النهائي رقم (${deedNo})
الصادر في القضية رقم: (${caseNo}) وتاريخ: (${hijriDate})
الملتمس: ${roleLabel} (${petitionerName})
الملتمس ضده: ${respondentName}

أولاً: بيان الحكم الملتمس إعادة النظر فيه ومنطوقه حرفياً:
صدر الصك رقم (${deedNo}) وتاريخ (${hijriDate}) وقضى منطوقه حرفياً بـ:
"${verdict}"
وقد اكتسب الحكم الصفة النهائية / القطعية وفق الثابت في الأوراق.

ثانياً: سبب الالتماس المعتبر نظاماً وبدء احتساب المدة من تاريخ العلم:
- السند النظامي: المادة (200) والمادة (201) من نظام المرافعات الشرعية (وتقابلها المادة 204 من نظام الإجراءات الجزائية في القضايا الجزائية).
- سبب الالتماس: ${
      hasReason
        ? userProvidedReason
        : `${MEMO_MISSING_PLACEHOLDER} (تنبيه صريح: لم يظهر في المستند المرفق سبب محدد ومتحقق من حالات الالتماس الحصرية؛ يجب تحديد السبب وإرفاق مستنداته المؤيدة قبل التقديم، ومراجعة خانة البدائل النظامية المستقلة)`
    }
- تاريخ العلم الفعلي بالسبب: ${knowledgeDate} (تُحسب مدة الـ 30 يوماً النظامية لتقديم الالتماس من تاريخ العلم الثابت بالسبب لا من تاريخ صدور الحكم).

ثالثاً: الوقائع الواردة في الصك والملابسات المؤيدة للالتماس:
${facts}
${userExtra}
رابعاً: طلبات الملتمس:
بناءً على ما تقدم، نلتمس من أصحاب الفضيلة التكرم بالحكم بالآتي:
1. قبول التماس إعادة النظر شكلاً لتقديمه خلال ثلاثين يوماً من تاريخ العلم بالسبب المبيّن أعلاه.
2. وقف تنفيذ الحكم الملتمس إعادة النظر فيه مؤقتاً لحين الفصل في الالتماس متى ما خُشي وقوع ضرر جسيم يتعذر تداركه.
3. وفي الموضوع: إعادة النظر في الحكم رقم (${deedNo}) والعدول عنه والقضاء مجدداً بما يقتضيه الوجه الشرعي والنظامي وفق البينات المقدمة.

والله يحفظكم ويرعاكم،،،
مقدمه/ ${roleLabel}
التوقيع: .........................
التاريخ: ${MEMO_MISSING_PLACEHOLDER}

---
${MEMO_MANDATORY_DISCLAIMER}`;
  } else if (memoTypeId === 'expert_report_comment') {
    draftText = `بسم الله الرحمن الرحيم

أصحاب الفضيلة رئيس وأعضاء ${circuit} في ${court} — سلمهم الله
السلام عليكم ورحمة الله وبركاته، وبعد:

الموضوع: مذكرة تعقيب على تقرير الخبرة
في القضية رقم: (${caseNo}) وتاريخ: (${hijriDate})
المدعي: ${plaintiff} | المدعى عليه: ${defendant}
مقدمة من: ${roleLabel}

أولاً: خلاصة ما ورد في المستند بشأن الوقائع وتقرير الخبرة:
- الوقائع الواردة في المستند: ${facts}
- ما ورد بشأن تقرير الخبرة: ${expert}

ثانياً: الملاحظات الفنية والنظامية على تقرير الخبرة (وفق نظام الإثبات):
1. مدى التزام التقرير بنطاق المأمورية المحددة في قرار الندب: ${MEMO_MISSING_PLACEHOLDER}.
2. مدى مناقشة الخبير لكافة المستندات والبينات المقدمة من الأطراف: ${
      context?.reasoningDefects?.length ? context.reasoningDefects.join('؛ ') : MEMO_MISSING_PLACEHOLDER
    }.
3. مدى كفاية التسبيب الفني والمنهجية المحاسبية/الهندسية المتبعة في النتيجة النهائية للتقرير: ${MEMO_MISSING_PLACEHOLDER}.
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
  } else if (memoTypeId === 'incidental_requests_defense') {
    draftText = `بسم الله الرحمن الرحيم

أصحاب الفضيلة رئيس وأعضاء ${circuit} في ${court} — سلمهم الله
السلام عليكم ورحمة الله وبركاته، وبعد:

الموضوع: مذكرة بدفاع وطلبات عارضة
في القضية رقم: (${caseNo}) وتاريخ: (${hijriDate})
المدعي: ${plaintiff} | المدعى عليه: ${defendant}
مقدمة من: ${roleLabel}

أولاً: موجز الوقائع كما وردت في المستند:
${facts}

ثانياً: بيان ارتباط الطلب العارض بالدعوى الأصلية وأسانيده (المواد 82 - 85 مرافعات شرعية):
1. وجه الارتباط الموضوعي بالدعوى الأصلية المنظورة: ${MEMO_MISSING_PLACEHOLDER}.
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
  } else {
    // correction_interpretation_request
    draftText = `بسم الله الرحمن الرحيم

أصحاب الفضيلة رئيس وأعضاء ${circuit} في ${court} — سلمهم الله
السلام عليكم ورحمة الله وبركاته، وبعد:

الموضوع: طلب تصحيح / تفسير صك الحكم رقم (${deedNo})
في القضية رقم: (${caseNo}) وتاريخ الصك: (${hijriDate})
المدعي: ${plaintiff} | المدعى عليه: ${defendant}
مقدم الطلب: ${roleLabel}

أولاً: منطوق الحكم المطلوب تصحيحه أو تفسيره (حرفياً كما ورد في الصك):
"${verdict}"

ثانياً: موضع الخطأ المادي أو الغموض في المنطوق والسند النظامي:
- السند النظامي: المواد (171 و172 و173) من نظام المرافعات الشرعية.
- بيان الخطأ المادي الكتابي/الحسابي أو موضع الغموض في المنطوق: ${
      cleanOrUndefined(userNotes) || MEMO_MISSING_PLACEHOLDER
    }.
- الصياغة الصحيحة المطلوب إثباتها أو التفسير المطلوب إيضاحه: ${MEMO_MISSING_PLACEHOLDER}.

ثالثاً: الطلبات الختامية:
نلتمس من أصحاب الفضيلة — عملاً بالمواد (171 - 173) من نظام المرافعات الشرعية — الأمر بتصحيح الخطأ المادي / تفسير الغموض الوارد في منطوق صك الحكم رقم (${deedNo}) وتدوين ذلك على نسخة الصك الأصلية وإصدار قرار التصحيح أو التفسير الملحق بالحكم.

والله يحفظكم ويرعاكم،،،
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
    reconsiderationReasonFound,
    reconsiderationGroundCited,
    independentAdvisoryNotes,
    missingFieldsDetected: extractMissingFieldsChecklist(context, draftText),
    disclaimer: MEMO_MANDATORY_DISCLAIMER,
    provider: 'zero-hallucination-template',
  };
}

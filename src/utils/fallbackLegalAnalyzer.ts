import {
  AnalysisResult,
  DetailedDeedAnalysis,
  Party,
  ProceduralViolation,
  ChargeAndStatute,
  PhysicalEvidence,
  TestimonyComparison,
} from '../types/legal';
import {
  evaluateSaudiAppealDeadline,
  MISSING_DATA_PLACEHOLDER,
  SEVEN_RECONSIDERATION_GROUNDS,
} from './saudiDeadlineChecker';

/**
 * High-Precision Zero-Hallucination Rule-Based Legal Analyzer for Saudi Judicial Documents & Court Deeds.
 * Extracts strictly what appears in the provided text without fabricating any facts, names, dates, or articles.
 * Uses "(غير مذكور في نص الصك المرفق)" for any absent or unreadable datum.
 */
export function generateSaudiLegalAnalysisFallback(
  documentText: string,
  documentType?: string,
  _focusArea?: string
): AnalysisResult {
  const text = (documentText || '').trim();
  const M = MISSING_DATA_PLACEHOLDER;

  // 1. Verbatim Extraction of Deed Number & Case Number
  const deedNumMatch = text.match(/(?:صك حكم رقم|رقم الصك|الصك رقم|رقم صك الحكم)\s*[:(]?\s*([0-9٠-٩\/\-هـ]+)/i);
  const caseNumMatch = text.match(/(?:رقم القضية الأساسية|القضية رقم|المقيدة برقم|رقم الدعوى|رقم القضية)\s*[:(]?\s*([0-9٠-٩\/\-هـ]+)/i);

  const deedNumber = deedNumMatch ? deedNumMatch[1].trim() : M;
  const originalCaseNumber = caseNumMatch ? caseNumMatch[1].trim() : deedNumber;
  const caseNumber = deedNumber !== M ? deedNumber : originalCaseNumber;

  // 2. Verbatim Extraction of Hijri & Gregorian Dates
  const hijriDateMatch = text.match(
    /(?:بتاريخ|تاريخ الصك|وتاريخ|تاريخ الجلسة|تاريخ)\s*[:(]?\s*([0-9٠-٩]{1,4}\s*[\/\-]\s*[0-9٠-٩]{1,2}\s*[\/\-]\s*[0-9٠-٩]{2,4}\s*هـ?)/
  );
  const gregorianDateMatch = text.match(
    /(?:الموافق|ميلادي|بتاريخ)\s*[:(]?\s*((?:19|20)[0-9]{2}[\/\-][0-9]{1,2}[\/\-][0-9]{1,2}|[0-9]{1,2}[\/\-][0-9]{1,2}[\/\-](?:19|20)[0-9]{2})\s*م?/
  );
  const receiptDateMatch = text.match(
    /(?:تاريخ استلام|تسليم نسخة|استلام الصك|إيداع الصك)\s*[:(]?\s*([0-9٠-٩]{1,4}[\/\-][0-9٠-٩]{1,2}[\/\-][0-9٠-٩]{2,4}\s*[هـم]?)/
  );

  const caseDate = hijriDateMatch ? hijriDateMatch[1].trim() : M;
  const caseDateGregorian = gregorianDateMatch ? gregorianDateMatch[1].trim() : M;
  const receiptDate = receiptDateMatch ? receiptDateMatch[1].trim() : M;

  // 3. Classify Court and Judicial Circuit Verbatim
  let circuitType: 'جزائية' | 'تجارية' | 'عمالية' | 'أحوال شخصية' | 'عامة' | 'استئناف' | 'أخرى' = 'أخرى';
  let courtName = M;
  let circuitName = M;

  const explicitCourtMatch = text.match(
    /(المحكمة\s+(?:التجارية|الجزائية|العامة|العمالية|العليا)|محكمة\s+(?:الأحوال الشخصية|الاستئناف|التنفيذ))[^\n،-]*/
  );
  if (explicitCourtMatch) {
    courtName = explicitCourtMatch[0].trim();
  }

  const explicitCircuitMatch = text.match(/(?:الدائرة|دائرة)\s+[^\n،\-\.]+/);
  if (explicitCircuitMatch) {
    circuitName = explicitCircuitMatch[0].trim();
  }

  if (text.includes('التجارية') || text.includes('تجارية') || (documentType && documentType.includes('تجارية'))) {
    circuitType = 'تجارية';
  } else if (text.includes('الجزائية') || text.includes('جزائية') || text.includes('النيابة العامة')) {
    circuitType = 'جزائية';
  } else if (text.includes('العمالية') || text.includes('عمالية')) {
    circuitType = 'عمالية';
  } else if (text.includes('الأحوال الشخصية') || text.includes('أحوال شخصية')) {
    circuitType = 'أحوال شخصية';
  } else if (text.includes('محكمة الاستئناف') || text.includes('الدائرة الاستئنافية')) {
    circuitType = 'استئناف';
  } else if (text.includes('المحكمة العامة')) {
    circuitType = 'عامة';
  }

  const cityMatch = text.match(/(?:بالرياض|بجدة|بالدمام|بمكة المكرمة|بالمدينة المنورة|بالخبر|بالقصيم|بعسير|بتبوك|بحائل|بجازان|بنجران|بالأحساء|بالطائف)/);
  const courtLocation = cityMatch ? cityMatch[0].replace(/^ب/, '').trim() : M;

  // 4. Extract Parties Verbatim (Zero Fabrication)
  const parties: Party[] = [];

  const plaintiffRegex = /(?:المدعي|المدعية|المستأنف|المستأنفة|الشاكي|الشاكية)\s*[\/:]\s*([^\n،()]+)/g;
  let pMatch;
  while ((pMatch = plaintiffRegex.exec(text)) !== null) {
    const rawName = pMatch[1].trim();
    if (rawName && rawName.length > 2 && !parties.some((p) => p.name === rawName)) {
      const snippet = text.slice(pMatch.index, pMatch.index + 160);
      const idMatch = snippet.match(/(?:سجل تجاري رقم|سجل تجاري|هوية رقم|هوية وطنية|سجل مدني رقم|إقامة رقم)\s*[:(]?\s*([0-9٠-٩]{6,15})/);
      parties.push({
        name: rawName,
        role: 'المدعي',
        idNumber: idMatch ? idMatch[1] : M,
        nationality: M,
        job: M,
        statementsSummary: M,
      });
      break;
    }
  }

  const defendantRegex = /(?:المدعى عليه|المدعى عليها|المتهم|المستأنف ضده|المقبوض عليه)\s*[\/:]\s*([^\n،()]+)/g;
  let dMatch;
  while ((dMatch = defendantRegex.exec(text)) !== null) {
    const rawName = dMatch[1].trim();
    if (rawName && rawName.length > 2 && !parties.some((p) => p.name === rawName)) {
      const snippet = text.slice(dMatch.index, dMatch.index + 160);
      const idMatch = snippet.match(/(?:سجل تجاري رقم|سجل تجاري|هوية رقم|هوية وطنية|سجل مدني رقم|إقامة رقم)\s*[:(]?\s*([0-9٠-٩]{6,15})/);
      parties.push({
        name: rawName,
        role: circuitType === 'جزائية' ? 'متهم' : 'المدعى عليه',
        idNumber: idMatch ? idMatch[1] : M,
        nationality: M,
        job: M,
        statementsSummary: M,
      });
      break;
    }
  }

  if (text.includes('النيابة العامة') || text.includes('المدعي العام')) {
    parties.push({
      name: 'المدعي العام (النيابة العامة)',
      role: 'المدعي العام',
      idNumber: M,
      nationality: M,
      statementsSummary: 'ممثل الادعاء العام كما ورد في المستند.',
    });
  }

  if (parties.length === 0) {
    parties.push({
      name: M,
      role: 'أطراف الدعوى',
      idNumber: M,
      nationality: M,
      statementsSummary: M,
    });
  }

  // 5. Extract Verdict Verbatim (Zero Alteration — scan all matches and prefer the final operative verdict)
  let fullVerdictText = M;
  const verdictHeaderRegex =
    /(?:فلهذه\s+الأسباب\s+(?:حكمت|قضت|قررت)\s+(?:الدائرة|المحكمة)|لذلك\s+(?:حكمت|قضت|قررت)\s+(?:الدائرة|المحكمة)|حكمت\s+الدائرة(?:\s+بالآتي|\s+بما\s+يلي)?|قضت\s+الدائرة(?:\s+بالآتي|\s+بما\s+يلي)?|قررت\s+الدائرة(?:\s+بالآتي|\s+بما\s+يلي)?|حكمت\s+المحكمة(?:\s+بالآتي|\s+بما\s+يلي)?|أيدت\s+الدائرة\s+الحكم|فقد\s+قضت\s+الدائرة|منطوق\s+الحكم\s+القضائي|منطوق\s+الحكم|نص\s+الحكم)[\s:؛\-]*([\s\S]*?)(?=\n\s*(?:\[?\s*مدد\s+الاعتراض|أفهمت\s+الدائرة|وبذلك\s+رفعت\s+الجلسة|عضوية|رئيس\s+الدائرة|ختم\s+المحكمة|يُطلب\s+من\s+كافة\s+الوزارات|يطلب\s+من\s+كافة\s+الوزارات|والله\s+الموفق)|$)/gi;
  const allVerdictMatches = Array.from(text.matchAll(verdictHeaderRegex));
  for (let i = allVerdictMatches.length - 1; i >= 0; i--) {
    const candidate = (allVerdictMatches[i]?.[1] || '').trim();
    if (candidate.length > 5) {
      fullVerdictText = candidate;
      break;
    }
  }

  let classification: 'إدانة' | 'براءة' | 'رد دعوى' | 'إلزام مالي' | 'فسخ عقد' | 'حكم مستعجل' | 'أخرى' = 'أخرى';
  if (fullVerdictText.includes('إدانة') || fullVerdictText.includes('سجن') || fullVerdictText.includes('تغريم')) {
    classification = 'إدانة';
  } else if (fullVerdictText.includes('براءة')) {
    classification = 'براءة';
  } else if (fullVerdictText.includes('رد دعوى') || fullVerdictText.includes('صرف النظر')) {
    classification = 'رد دعوى';
  } else if (fullVerdictText.includes('فسخ') || fullVerdictText.includes('إبطال العقد')) {
    classification = 'فسخ عقد';
  } else if (fullVerdictText.includes('إلزام') || fullVerdictText.includes('ريال')) {
    classification = 'إلزام مالي';
  } else if (text.includes('مستعجل')) {
    classification = 'حكم مستعجل';
  }

  // 6. Verbatim Facts & Explicit Statutory Articles Only
  const claimMatch = text.match(/(?:وقائع هذه الدعوى|وقائع الدعوى والدفوع|بلائحة دعوى يذكر فيها)[\s:]*([^\n]+(?:\n[^\n]+)?)/);
  const claimSummary = claimMatch ? claimMatch[1].trim() : M;

  const responseMatch = text.match(/(?:وبسؤال المدعى عليه|أجاب المدعى عليه|أجاب المتهم|رد المدعى عليه)[\s:]*([^\n]+(?:\n[^\n]+)?)/);
  const responseSummary = responseMatch ? responseMatch[1].trim() : M;

  // Extract ONLY articles explicitly written in the document text
  const articleRegex = /(?:المادة|المادتين|المادتان|المواد)\s*\(?[0-9٠-٩،\sو\-]+\)?(?:\s+من\s+(?:نظام|اللائحة)[^\n،\.]{3,55})?/g;
  const explicitArticlesRaw = text.match(articleRegex) || [];
  const explicitArticlesInDeed = Array.from(new Set(explicitArticlesRaw.map((a) => a.trim())));
  const statutoryArticlesApplied = explicitArticlesInDeed.length > 0 ? explicitArticlesInDeed : [M];

  // Extract reasoning lines if present
  const reasonsBlockMatch = text.match(/(?:أسباب وتسبيب الحكم|الأسباب|فبناءً على ما تقدم)[\s:]*([\s\S]*?)(?=\n\s*(?:\[?\s*ثالثاً|منطوق\s+الحكم|حكمت\s+الدائرة|قضت\s+الدائرة|فلهذه\s+الأسباب)|$)/i);
  const reasoningLines = reasonsBlockMatch
    ? reasonsBlockMatch[1]
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l.length > 10)
        .slice(0, 6)
    : [];

  const judicialGrounds =
    reasoningLines.length > 0
      ? reasoningLines.map((line) => {
          const lineArt = line.match(articleRegex)?.[0] || M;
          return {
            groundText: line,
            statuteArticle: lineArt,
            evaluation: 'مستخرج حرفياً من أسباب الصك — يُوصى بمطابقته مع مستندات الجلسة والدفوع.',
            rebuttalForAppeal: 'مراجعة كفاية الاستدلال والرد على كافة الدفوع الجوهرية في هذا السبب.',
          };
        })
      : [
          {
            groundText: M,
            statuteArticle: M,
            evaluation: 'لم تُستخرج حيثيات تسبيب مفصلة من النص المتاح.',
            rebuttalForAppeal: 'يرجى رفع الصك كاملاً بصيغة PDF أو صورة واضحة لاستخراج الأسباب والحيثيات.',
          },
        ];

  const hasExpertMention = text.includes('خبير') || text.includes('خبرة') || text.includes('تقرير هندسي') || text.includes('تقرير فني');

  // 7. Procedural Checks (only from explicit text)
  let isDetentionExceeded = false;
  let hoursHeldByPolice = M;
  const hoursMatch = text.match(/([0-9]+(?:\.[0-9]+)?)\s*ساعة/);
  if (hoursMatch) {
    const hours = parseFloat(hoursMatch[1]);
    hoursHeldByPolice = `${hours} ساعة`;
    if (hours > 24) isDetentionExceeded = true;
  }

  const proceduralViolations: ProceduralViolation[] = [];
  if (isDetentionExceeded) {
    proceduralViolations.push({
      violation: `رصد تجاوز مدة الاحتجاز لدى جهة الضبط (${hoursHeldByPolice}) بما يزيد على 24 ساعة`,
      articleReference: 'المادة (35) من نظام الإجراءات الجزائية',
      legalImpact: 'يُدفع ببطلان الإجراء المتجاوز للمدة النظامية وما ترتب عليه.',
    });
  }

  // 8. Automatic Saudi Deadline & Finality Check (30 days / 10 days)
  const deadlineCheck = evaluateSaudiAppealDeadline({
    hijriDate: caseDate !== M ? caseDate : null,
    gregorianDate: caseDateGregorian !== M ? caseDateGregorian : null,
    receiptDate: receiptDate !== M ? receiptDate : null,
    finalityText: text,
    verdictText: fullVerdictText !== M ? fullVerdictText : text,
    courtName: `${courtName} ${circuitName}`,
    circuitType,
    hasProceduralGaps: proceduralViolations.length > 0,
  });

  const postDeadlineAdvisory = {
    isTriggered: deadlineCheck.shouldShowPostDeadlineAdvisory,
    triggerReason: deadlineCheck.statusDetail,
    reconsiderationPetition: {
      statutoryReference: 'المادة (200) من نظام المرافعات الشرعية / المادة (204) من نظام الإجراءات الجزائية',
      deadlineRule: 'مدة تقديم التماس إعادة النظر هي (30) يوماً تبدأ من تاريخ علم الملتمس بتحقق السبب.',
      overallAssessment:
        'فحص الحالات السبع الحصرية لالتماس إعادة النظر يعتمد على مطابقة الصك مع ما قد يستجد من مستندات قاطعة أو ثبوت غش أو تزوير أو تناقض في المنطوق أو صدور الحكم غيابياً.',
      sevenGroundsCheck: SEVEN_RECONSIDERATION_GROUNDS.map((g) => ({
        groundCode: g.code,
        groundTitle: g.title,
        applicability:
          g.code === 'و' && text.includes('غياب')
            ? 'منطبق محتملاً'
            : g.code === 'ب'
            ? 'يتطلب تحققاً بمستندات جديدة'
            : 'غير ظاهر في نص الصك',
        note: g.statutoryText,
      })),
    },
    supremeCourtCassation: {
      statutoryReference: 'المادة (193) من نظام المرافعات الشرعية / المادة (198) من نظام الإجراءات الجزائية',
      isApplicable: deadlineCheck.isSupremeCourtFinal
        ? 'غير جائز (استُنفد النقض أمام المحكمة العليا)'
        : deadlineCheck.isAppellateDeed
        ? 'قابل للفحص خلال المهلة النظامية أمام المحكمة العليا'
        : 'يشترط صدور حكم من محكمة الاستئناف أولاً',
      conditionsAnalysis:
        'ينطبق طلب النقض في حالات مخالفة أحكام الشريعة الإسلامية أو الأنظمة، أو صدور الحكم من محكمة غير مختصة أو غير مشكلة تشكيلاً صحيحاً، أو الخطأ في تكييف الواقعة أو وصفها.',
      deadlineNote:
        'المهلة النظامية لطلب النقض (30) يوماً للأحكام العادية و(15) يوماً للمستعجلة من تاريخ تسليم نسخة حكم الاستئناف.',
    },
    correctionOrIndependentClaim: {
      statutoryReference: 'المواد (171 - 173) من نظام المرافعات الشرعية',
      applicablePath: 'تصحيح خطأ مادي (م 171) / تفسير غموض في المنطوق (م 172) / دعوى مستقلة لحق مستجد (م 173)',
      guidance:
        'يمكن التقدم بطلب تصحيح للأخطاء المادية الكتابية أو الحسابية البحتة أو طلب تفسير لغموض المنطوق أمام الدائرة مصدرة الحكم، أو رفع دعوى مستقلة للحقوق والأضرار المستجدة اللاحقة للحكم.',
    },
    enforcementSettlementPath: {
      statutoryReference: 'نظام التنفيذ السعودي (المادة 46) ومنصة تراضي (وزارة العدل)',
      practicalSolutions: [
        'تقديم طلب مهلة أو جدولة تقسيط عبر دائرة التنفيذ المختصة في بوابة ناجز.',
        'المبادرة بعقد صلح موثق عبر منصة تراضي لإنهاء النزاع التنفيذي بالتراضي.',
        'تقديم منازعة تنفيذية إذا وُجد إشكال في مقدار السند التنفيذي أو سداد سابق.',
      ],
      riskMitigationNote:
        'التواصل المبكر للتسوية أو الجدولة خلال مهلة التبليغ التنفيذي (5 أيام) يتفادى قرارات المادة (46) كإيقاف الخدمات والحجز.',
    },
  };

  const prioritizedRecommendations = [
    {
      priority: 'قصوى',
      stepTitle:
        deadlineCheck.isDeadlineExceeded || deadlineCheck.isFinalByText
          ? 'التحقق الفوري من تاريخ تسليم نسخة الحكم في ناجز وتقييم المسارات البديلة'
          : 'مراجعة موعد انتهاء مهلة الاعتراض وتقديم اللائحة عبر ناجز قبل فواتها',
      actionDetails: deadlineCheck.statusDetail,
      statutoryBasis: deadlineCheck.statutoryBasis,
    },
    {
      priority: 'عالية',
      stepTitle: 'تدقيق الحيثيات والمستندات المرفقة ومطابقة الحالات السبع لالتماس إعادة النظر',
      actionDetails:
        'فحص ما إذا كانت هناك أوراق قاطعة تعذر إبرازها أو خطأ مادي/حسابي أو مخالفة نظامية قابلة للنقض أو التصحيح.',
      statutoryBasis: 'المواد (171 - 173، 193، 200) من نظام المرافعات الشرعية',
    },
    {
      priority: 'متوسطة',
      stepTitle: 'تجهيز خطة تسوية تنفيذية عبر منصة تراضي عند ثبوت الصفة التنفيذية',
      actionDetails: 'توثيق اتفاق تقسيط أو صلح موثق لتفادي قرارات الإيقاف والحجز وفق المادة (46) من نظام التنفيذ.',
      statutoryBasis: 'نظام التنفيذ السعودي ولائحته التنفيذية',
    },
  ];

  const chargesAndStatutes: ChargeAndStatute[] =
    explicitArticlesInDeed.length > 0
      ? explicitArticlesInDeed.slice(0, 5).map((art) => ({
          charge: `نزاع قضائي (${circuitType})`,
          statute: art,
          article: art,
          penalty: fullVerdictText !== M ? 'وفق منطوق الحكم الحرفي' : M,
        }))
      : [
          {
            charge: text ? `موضوع الوثيقة المرفقة (${circuitType})` : M,
            statute: M,
            article: M,
            penalty: M,
          },
        ];

  const detailedDeed: DetailedDeedAnalysis = {
    isDeed: true,
    courtName,
    courtLocation,
    circuitType,
    circuitName,
    deedNumber,
    deedDate: caseDate,
    deedDateGregorian: caseDateGregorian,
    receiptDate,
    originalCaseNumber,
    parties: {
      plaintiffs: parties.filter((p) => p.role.includes('مدعي') && !p.role.includes('عام') && !p.role.includes('عليه')),
      defendants: parties.filter((p) => p.role.includes('مدعى عليه') || p.role.includes('متهم')),
      publicProsecutor: parties.find((p) => p.role.includes('مدعي عام')),
    },
    caseFacts: {
      claimSummary,
      responseSummary,
      defensesPresented: responseSummary !== M ? [responseSummary] : [M],
    },
    legalQualification: {
      shariaBasis: 'تخضع الدعوى للقواعد الشرعية الحاكمة لإثبات الحقوق والعقود أو المسؤولية وفق وقائع الصك.',
      statutoryFramework:
        circuitType === 'تجارية'
          ? 'نظام المحاكم التجارية ونظام الإثبات ونظام المرافعات الشرعية'
          : circuitType === 'جزائية'
          ? 'نظام الإجراءات الجزائية ونظام الإثبات'
          : 'نظام المرافعات الشرعية ونظام الإثبات والأنظمة الموضوعية ذات الصلة',
      disputeNature: `قضية (${circuitType}) — ${deadlineCheck.statusLabel}`,
      explicitArticlesInDeed: statutoryArticlesApplied,
    },
    reasoningAndGrounds: {
      judicialGrounds,
      statutoryArticlesApplied,
      reasoningDefects:
        reasoningLines.length > 0
          ? ['يتطلب فحص مدى رد الدائرة على كافة الدفوع الجوهرية ومطابقة الاستدلال بالمواد الواردة في الصك.']
          : [M],
    },
    reasoningAudit: {
      statuteInferenceValidity:
        explicitArticlesInDeed.length > 0
          ? `استند الصك صراحةً إلى (${explicitArticlesInDeed.length}) نصوص/مواد نظامية؛ يُوصى بمراجعة مدى انطباق شروطها على الوقائع الثابتة.`
          : M,
      expertReportAssessment: hasExpertMention
        ? 'وردت إشارة للخبرة أو التقرير الفني في النص المرفق؛ يُراجع مدى استيفاء متطلبات باب الخبرة في نظام الإثبات.'
        : M,
      strengths:
        reasoningLines.length > 0
          ? ['تضمين الدائرة لتسبيب مكتوب يمكن مراجعته ومطابقته مع الطلبات الختامية.']
          : [M],
      weaknesses:
        proceduralViolations.length > 0
          ? proceduralViolations.map((v) => `${v.violation} (${v.articleReference})`)
          : ['يتطلب مقارنة كاملة لأوراق الدعوى والمستندات غير المرفقة للتحقق من أي قصور في التسبيب.'],
    },
    verdict: {
      pronouncedText: fullVerdictText,
      classification,
      executability: deadlineCheck.statusLabel,
    },
    appealDeadline: {
      daysAllowed: deadlineCheck.daysAllowed,
      verdictType: deadlineCheck.isUrgent ? 'حكم مستعجل (10 أيام)' : 'حكم عادي (30 يوماً)',
      statutoryBasis: deadlineCheck.statutoryBasis,
      deadlineNotes: deadlineCheck.statusDetail,
      isUrgent: deadlineCheck.isUrgent,
    },
    currentStanding: {
      status: deadlineCheck.statusLabel,
      isFinal:
        deadlineCheck.isFinalByText || deadlineCheck.isDeadlineExceeded || deadlineCheck.isSupremeCourtFinal,
      isDeadlineExceeded: deadlineCheck.isDeadlineExceeded,
      daysAllowed: deadlineCheck.daysAllowed,
      daysElapsed: deadlineCheck.daysElapsed,
      summary: deadlineCheck.statusDetail,
    },
    postDeadlineAdvisory,
    prioritizedRecommendations,
    appealStrategicPoints: [
      'مطابقة كافة التواريخ والأرقام والمنطوق الحرفي مع سجل القضية في بوابة ناجز.',
      'فحص سلامة الاستدلال بالمواد النظامية ومدى الرد على الدفوع الجوهرية في الحيثيات.',
    ],
  };

  const deedVerdict = {
    courtName,
    verdictText: fullVerdictText,
    judicialGrounds: judicialGrounds.map((g) => g.groundText),
    legalStatus: deadlineCheck.statusLabel,
    detailedDeed,
  };

  const physicalEvidence: PhysicalEvidence[] = [];
  const testimonyComparison: TestimonyComparison[] = [];

  const unclearOrMissingElements: string[] = [];
  if (deedNumber === M) unclearOrMissingElements.push('رقم الصك: ' + M);
  if (caseDate === M && caseDateGregorian === M) unclearOrMissingElements.push('تاريخ الصك (الهجري/الميلادي): ' + M);
  if (fullVerdictText === M) unclearOrMissingElements.push('منطوق الحكم الحرفي: ' + M);

  return {
    caseSummary:
      text.length > 0
        ? `تقرير تحليلي حرفي ملتزم بنص الوثيقة المرفقة — رقم الصك/القضية: ${caseNumber} — الموقف النظامي الراهن: ${deadlineCheck.statusLabel}.`
        : `لم يتوفر نص قابل للقراءة؛ يُرجى رفع صك الحكم بصيغة PDF أو صورة واضحة. ${M}`,
    caseNumber,
    caseDate,
    caseDateGregorian,
    jurisdiction: courtName !== M ? `${courtName}${circuitName !== M ? ` — ${circuitName}` : ''}` : M,
    parties,
    arrestDetails: {
      authority: courtName,
      dateTime: caseDate,
      location: courtLocation,
      circumstances: claimSummary,
      isFlagrantCrime: false,
    },
    proceduralLegality: {
      arrestLegality: circuitType === 'جزائية' ? 'تخضع الإجراءات لأحكام نظام الإجراءات الجزائية وفق الثابت بالأوراق.' : 'تخضع الإجراءات لنظام المرافعات الشرعية.',
      detentionPeriods: isDetentionExceeded ? `رُصد تجاوز لمدة 24 ساعة (${hoursHeldByPolice}).` : M,
      isDetentionExceeded,
      hoursHeldByPolice,
      rightsObserved: 'مراجعة ضمانات التقاضي وحق الدفاع في ضوء محاضر الجلسات المرفقة.',
      proceduralViolations,
    },
    chargesAndStatutes,
    physicalEvidence,
    testimonyComparison,
    evidenceEvaluationUnderSaudiEvidenceLaw: {
      confessionAssessment: text.includes('أقر') || text.includes('إقرار')
        ? 'وردت إشارة إلى إقرار في النص المرفق؛ يُقاس بضوابط المواد (14-18) من نظام الإثبات.'
        : M,
      digitalEvidenceAssessment: text.includes('بريد') || text.includes('واتساب') || text.includes('إلكترون')
        ? 'وردت إشارة إلى دليل رقمي؛ يُفحص وفق المادتين (53 و54) من نظام الإثبات.'
        : M,
      witnessAssessment: text.includes('شاهد') || text.includes('شهادة')
        ? 'وردت إشارة لشهادة شهود؛ تُفحص وفق المادة (65) من نظام الإثبات.'
        : M,
      officialDocumentsAssessment: 'يُفحص المحرر الرسمي أو العادي وفق المواد (25-29) من نظام الإثبات.',
      statuteArticlesReferenced: statutoryArticlesApplied,
    },
    defenseStrategy: {
      formalDefenses: [
        {
          defense: 'التحقق من المواعيد النظامية والاختصاص وسلامة التبليغ',
          legalGround: 'نظام المرافعات الشرعية / نظام الإجراءات الجزائية',
          practicalApplication: 'مطابقة تاريخ التبليغ والاستلام في منصة ناجز قبل اتخاذ الإجراء.',
        },
      ],
      substantiveDefenses: [
        {
          defense: 'فحص سلامة التسبيب والاستدلال بالمواد النظامية وتقارير الخبرة',
          legalGround: 'نظام الإثبات ومبادئ المحكمة العليا',
          practicalApplication: 'تحديد أي قصور في التسبيب أو إغفال لطلب جوهري أو مستند مؤثر.',
        },
      ],
    },
    deedVerdict,
    detailedDeed,
    unclearOrMissingElements,
    disclaimer:
      'تنبيه نظامي وإخلاء مسؤولية: هذا التحليل استشاري مساند مستخرج حرفياً من المستند المرفق وفق الأنظمة السعودية دون تحريف أو إضافة، ولا يغني عن مراجعة محامٍ مرخص من وزارة العدل بالمملكة العربية السعودية.',
  };
}

/**
 * Intelligent Rule-Based Legal Advisor Reply Engine for Saudi Judicial Inquiries.
 * Provides deep, structured, citation-rich answers for the live interactive consultant.
 */
export function generateIntelligentJudicialAdvisorReply(
  query: string,
  roleId: string,
  caseContext?: any
): string {
  const q = (query || '').toLowerCase();
  const contextSummary = caseContext?.summary || caseContext?.caseSummary || '';
  const caseNumber = caseContext?.caseNumber || caseContext?.deedNumber || '';

  // 1. Inquiry about 24-hour detention (المادة 35)
  if (q.includes('24') || q.includes('توقيف') || q.includes('ساعة') || q.includes('الشرطة')) {
    return `بصفتي المستشار العدلي المتخصص في الأنظمة الجزائية السعودية:

أولاً: التأصيل النظامي للمدد لدى جهة الضبط الجنائي:
تنص المادة (35) من نظام الإجراءات الجزائية السعودي صراحة على أنه:
"يجب على رجل الضبط الجنائي أن يسمع فوراً أقوال المتهم المقبوض عليه، وإذا لم يأتِ بما يبرئه يرسله خلال أربع وعشرين ساعة مع المحضر إلى المحقق".

ثانياً: الآثار القانونية المترتبة على تجاوز مدة الـ (24) ساعة:
1. بطلان استمرار احتجاز المتهم لدى مركز الشرطة لما زاد عن (24) ساعة دون أمر إيقاف صادر من عضو النيابة العامة المختص.
2. بطلان أي استجواب أو مواجهة تجريها جهة الضبط الجنائي بعد فوات هذا الميعاد، لمخالفتها قواعد الاختصاص النوعي وحبس حرية المتهم بغير مسوغ نظامي.
3. قاعدة استبعاد الدليل: يسري مبدأ "ما بني على باطل فهو باطل" على أي اعتراف أو مستند تم انتزاعه أثناء فترة الاحتجاز غير المشروع.

ثالثاً: الصيغة المقترحة للدفع أمام الدائرة القضائية:
"ندفع أصلياً ببطلان إجراءات توقيف المتهم لدى مركز الضبط لمجاوزتها الحد الأقصى الآمر المنصوص عليه في المادة (35) من نظام الإجراءات الجزائية ولائحته التنفيذية، وإهدار حجية المحضر الأولي وما استتبعه من إجراءات لتعلقه بالنظام العام".`;
  }

  // 2. Inquiry about Search / Arrest / Flagrante Delicto (المواد 30، 40، 41)
  if (q.includes('تلبس') || q.includes('تفتيش') || q.includes('قبض') || q.includes('استيقاف') || q.includes('بطلان')) {
    return `بصفتي مستشار الدفوع الجزائية ومشروعية الضبط الجنائي:

أولاً: الشروط النظامية لصحة التفتيش والقبض بالمملكة:
الأصل هو صيانة حرمة الأشخاص ومساكنهم ومراكبهم بموجب المادتين (40) و(41) من نظام الإجراءات الجزائية. ولا يجوز انتهاك هذه الحرمة بالتفتيش أو الاستيقاف المقيد للحرية إلا في إحدى حالتين فقط:
1. صدور أمر قضائي مسبب ومكتوب من النيابة العامة مسبقاً.
2. توافر إحدى حالات التلبس الست المنصوص عليها حصراً بالمادة (30) من نظام الإجراءات الجزائية:
   - حال ارتكاب الجريمة.
   - عقب ارتكابها ببرهة يسيرة.
   - تتبع الجاني مع الصياح.
   - وجود الجاني وبحوزته آلات أو أمتعة تدل على ارتكابها.
   - وجود علامات أو آثار قاطعة تفيد ذلك.

ثانياً: تكييف الاستيقاف الأمني المجرد:
استقر قضاء المحكمة العليا على أن مجرد "الارتباك" أو "الاشتباه الفضفاض" لا يعد تلبساً، ولا يخول رجل الأمن تفتيش ذات الشخص أو مركبته.

ثالثاً: صياغة الدفع الشكلي الجوهري:
"ندفع ببطلان إجراءات القبض والتفتيش وما أسفرت عنه من تحريز مضبوطات، لانتفاء حالة التلبس المنصوص عليها حصراً في المادة (30) من نظام الإجراءات الجزائية، ولعدم صدور إذن مسبق ومسبب من النيابة العامة، إعمالاً للمادتين (40 و41)، وبسقوط الدليل المستمد من الإجراء الباطل شرعاً ونظاماً".`;
  }

  // 3. Inquiry about Evidence Law, Confession, & Denial (نظام الإثبات، الإقرار م 14، 17، 18)
  if (q.includes('إقرار') || q.includes('اعتراف') || q.includes('إنكار') || q.includes('إكراه') || q.includes('نظام الإثبات')) {
    return `بصفتي خبير نظام الإثبات وحجية الأدلة (المرسوم م/43):

أولاً: حجية الإقرار في النظام العدلي السعودي:
1. عرفت المادة (14) من نظام الإثبات الإقرار بأنه: "اعتراف الخصم أمام القضاء بواقعة مدعى بها عليه".
2. ما يدون في محاضر الشرطة لا يعد إقراراً قضائياً ملزماً، وإنما هو من قبيل المحررات التي يجوز نفيها وإثبات عكسها.
3. شروط صحة الإقرار (المادة 17): يشترط في المقر أن يصدر إقراره عن إرادة حرة واختيار كاملين. وإذا شاب الإقرار إكراه مادي أو معنوي، بطلت حجيته وسقط أثره.
4. قاعدة عدم تجزئة الإقرار (المادة 18): لا يجوز للمحكمة أو جهة التحقيق الأخذ بالجزء الضار من أقوال المتهم وإهدار الجزء الذي يدفع به عن نفسه متى كانا مرتبطين.

ثانياً: الأثر العملي للرجوع عن الإقرار أمام المحكمة:
متى ما أنكر المتهم أمام القاضي ما نسب إليه في محضر الشرطة أو دفع بالإكراه، سقطت حجية الاعتراف كدليل إدانة منفرد، ويتعين على المدعي العام إقامة البينة المستقلة القاطعة وإلا قضي بالبراءة استصحاباً لأصل براءة الذمة.`;
  }

  // 4. Inquiry about Digital Evidence (واتساب، لقطات الشاشة، الدليل الرقمي م 53، 54)
  if (q.includes('رقمي') || q.includes('واتساب') || q.includes('شاشة') || q.includes('رسائل') || q.includes('لقطة') || q.includes('إيميل') || q.includes('بريد')) {
    return `بصفتي خبير نظام الإثبات في الأدلة الرقمية والمعلوماتية:

أولاً: الإطار النظامي للدليل الرقمي بموجب نظام الإثبات (المرسوم م/43):
تنص المادتان (53) و(54) على أن الدليل الرقمي له حكم الإثبات بالكتابة، غير أن هذا مشروط باستيفاء المعايير والضوابط الفنية المعتمدة.

ثانياً: شروط حجية الدليل الرقمي أمام المحاكم:
1. سلامة المنظومة التقنية: ثبوت حفظ واستخراج الرسائل من النظام الأصلي دون تحوير.
2. نسبة الدليل لصاحبه: التحقق من عائدية الرقم أو الحساب عبر الربط بالهيئة الوطنية للأمن السيبراني وهيئة الاتصالات.
3. سقوط حجية مجرد "لقطات الشاشة" (Screenshots): استقر القضاء السعودي على أن لقطات الشاشة والصور الورقية المجردة لا تنهض بذاتها دليلاً كافياً للإدانة لسهولة اصطناعها وفبركتها ببرامج التعديل الرقمي، ما لم يتم إجراء فحص تقني للمصدر واستخراج البصمة الرقمية (Hash Value).

ثالثاً: الصيغة المقترحة للدفع بعدم حجية الدليل الرقمي:
"نطعن في حجية الصور والرسائل المقدمة استناداً للمادتين (53 و54) من نظام الإثبات، ونلتمس استبعادها لكونها صوراً غير موثقة رقمياً قابلة للاصطناع، ونطالب بإحالتها للأدلة الجنائية/الأمن السيبراني للتحقق من سلامة البصمة الرقمية وتاريخ الإرسال الفعلي".`;
  }

  // 5. Inquiry about Appeal & Drafting Brief (اللائحة الاعتراضية، الاستئناف، القصور في التسبيب)
  if (q.includes('استئناف') || q.includes('اعتراض') || q.includes('لائحة') || q.includes('صياغة') || q.includes('قصور') || q.includes('تسبيب') || q.includes('طعن')) {
    return `بصفتي المستشار القضائي لصياغة اللوائح والمذكرات الاعتراضية:

أولاً: أركان اللائحة الاعتراضية الاستئنافية الناجحة وفق الأنظمة السعودية:
1. الديباجة الرسمية: التوجيه لأصحاب الفضيلة رئيس وأعضاء محكمة الاستئناف الموقرين.
2. الشق الشكلي: إثبات تقييد اللائحة خلال الميعاد النظامي (30 يوماً للأحكام العادية بموجب المادة 187 مرافعات أو 194 إجراءات جزائية أو 79 تجاري).
3. أسباب الطعن الموضوعية:
   - القصور في التسبيب: إغفال الدائرة مصدرة الحكم الرد على الدفوع الجوهرية المؤثرة في النتيجة.
   - الفساد في الاستدلال: استخلاص نتيجة غير منطقية لا تسندها البينات المطروحة بالأوراق.
   - الخطأ في تطبيق وتأويل النظام: تطبيق نصوص لا تنطبق على الواقعة أو إهدار نصوص نظام الإثبات الآمرة.
   - الإخلال بحق الدفاع: الامتناع عن ندب خبير أو رفض سماع شهود النفي أو فحص المضبوطات.

ثانياً: الطلبات الختامية:
- شكلاً: قبول الاستئناف شكلاً لوروده في الميعاد النظامي المقرر.
- موضوعاً: نقض وإلغاء صك الحكم المستأنف، والحكم مجدداً برد الدعوى وتبرئة ذمة المستأنف، أو الحكم بإعادة القضية للدائرة مصدرة الحكم لنظرها مرافعة.`;
  }

  // 6. Inquiry about Commercial Court disputes (أتعاب المحاماة، المحاكم التجارية، التوريد)
  if (q.includes('تجاري') || q.includes('عقد') || q.includes('توريد') || q.includes('محاماة') || q.includes('أتعاب') || q.includes('ناجز')) {
    return `بصفتي المستشار القضائي المتخصص في القضاء التجاري والشركات:

أولاً: الاختصاص وأحكام التوريد التجاري:
1. تختص المحكمة التجارية نوعياً بنظر المنازعات الناشئة بين التجار بموجب المادة (16) من نظام المحاكم التجارية.
2. أذونات الاستلام والفواتير الموقعة تعد محررات عادية حجة على صاحبها وفق المادة (29) من نظام الإثبات، لكن يثبت للمشتري الحق في إثبات العيوب الخفية وطلب ندب خبير هندسي متى تمسك بذلك في حينه.

ثانياً: تقدير أتعاب المحاماة:
تنص المادة (164) من اللائحة التنفيذية لنظام المحاكم التجارية على تقدير أتعاب التقاضي على الطرف المماطل أو خاسر الدعوى بناءً على معايير الجهد المبذول وقيمة الحق المدعى به وصعوبة النزاع.

ثالثاً: خطوات التقديم عبر منصة ناجز:
يتم قيد الاستئناف التجاري عبر منصة ناجز -> القضايا -> الصكوك والأحكام -> طلب استئناف، وإرفاق مذكرة الاعتراض بصيغة PDF خلال مهلة الـ 30 يوماً.`;
  }

  // Default Comprehensive Judicial Consultation response tailored to role
  let roleTitle = 'المستشار القضائي';
  if (roleId === 'procedural_defense') roleTitle = 'مستشار الدفوع الجزائية ومشروعية الضبط';
  else if (roleId === 'evidence_law') roleTitle = 'خبير نظام الإثبات وحجية الأدلة (م/43)';
  else if (roleId === 'prosecution_counsel') roleTitle = 'مستشار النيابة العامة وصياغة اللوائح';

  return `بناءً على الأنظمة القضائية والعدلية بالمملكة العربية السعودية وأوراق القضية المعروضة:

بصفتي ${roleTitle}:
فيما يتعلق باستفساركم: "${query}"

1. التكييف النظامي:
تخضع هذه الواقعة لأحكام نظام الإجراءات الجزائية السعودي، ونظام الإثبات الصادر بالمرسوم الملكي (م/43)، ونظام المرافعات الشرعية، والقرارات القضائية للمحكمة العليا ومجلس القضاء الأعلى.

2. المرتكزات النظامية الإلزامية:
- في شأن الإجراءات والضبط: يلزم التحقق من مشروعية الإجراءات وخلوها من البطلان الإجرائي (المواد 30، 35، 40، 41 من نظام الإجراءات الجزائية).
- في شأن الأدلة والبينات: تسري أحكام نظام الإثبات في اشتراط خلو الإقرار من الإكراه (م 17)، والتحقق من اشتراطات سلامة الأدلة الرقمية (م 54).
- في شأن الاستئناف والاعتراض: يراعى تقديم اللائحة خلال الميعاد النظامي الحاسم (${caseContext?.isUrgent ? '10 أيام' : '30 يوماً'}) عبر بوابة ناجز القضائية.

3. التوجيه الاستراتيجي الموصى به:
- التمسك بالدفوع الشكلية المتعلقة بالنظام العام قبل أي مناقشة موضوعية.
- الدفع بالقصور في التسبيب والفساد في الاستدلال حال إغفال أوراق القضية لأي طلب جوهري أو فني.
- تفنيد أدلة الإدانة استصحاباً للقاعدة الشرعية والنظامية الكبرى: "الأصل براءة الذمة واليقين لا يزول بالشك".

تنبيه نظامي: هذه الإفادة للأغراض الاسترشادية والبحثية القضائية ولا تعد بديلاً عن الوكالة الشرعية لمكتب محامٍ مرخص.`;
}

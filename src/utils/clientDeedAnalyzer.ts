import { definePDFJSModule, extractText } from 'unpdf';
import * as unpdfPdfjs from 'unpdf/pdfjs';
import {
  ActiveDeedChatContext,
  AnalysisResult,
  PostDeadlineAdvisory,
  PrioritizedRecommendation,
  UserPartyRole,
} from '../types/legal';
import {
  evaluateSaudiAppealDeadline,
  getTodaySaudiDates,
  MISSING_DATA_PLACEHOLDER,
  SEVEN_RECONSIDERATION_GROUNDS,
} from './saudiDeadlineChecker';
import { getUserPartyRoleLabel } from './legalMemoTemplates';
import {
  normalizeHighAccuracyDeedResult,
  normalizePostDeadlineAdvisory,
} from './deedNormalization';
import { generateIntelligentJudicialAdvisorReply } from './fallbackLegalAnalyzer';

const M = MISSING_DATA_PLACEHOLDER;

let isPdfJsConfigured = false;
function ensureStaticPdfJsModule() {
  if (!isPdfJsConfigured) {
    definePDFJSModule(() => Promise.resolve(unpdfPdfjs));
    isPdfJsConfigured = true;
  }
}

/**
 * حل مسار ملفات public المتوافق مع GitHub Pages (--base=./) والنطاقات المخصصة
 */
export function getPublicAssetUrl(fileName: string): string {
  const cleanName = fileName.replace(/^\/+/, '');
  const base = import.meta.env.BASE_URL || './';
  if (base === './' || base === '.') {
    return `./${cleanName}`;
  }
  return `${base.replace(/\/+$/, '')}/${cleanName}`;
}

/**
 * استخراج النص العربي من ملف PDF مباشرة داخل المتصفح باستخدام unpdf (استيراد ثابت بدون chunks ديناميكية)
 */
export async function extractTextFromPdfFileInBrowser(
  file: File
): Promise<{ text: string; totalPages: number }> {
  ensureStaticPdfJsModule();
  const buffer = await file.arrayBuffer();
  const data = new Uint8Array(buffer);
  const extracted = await extractText(data, { mergePages: true });
  const rawText = typeof extracted.text === 'string' ? extracted.text : '';
  return {
    text: rawText.replace(/\u0000/g, '').trim(),
    totalPages: extracted.totalPages || 1,
  };
}

function cleanSnippet(val?: string | null): string {
  if (!val) return M;
  const cleaned = val
    .replace(/\s+/g, ' ')
    .replace(/^[:：\-–—/\s]+|[:：\-–—/\s]+$/g, '')
    .trim();
  return cleaned.length >= 2 ? cleaned : M;
}

function extractMatch(text: string, patterns: RegExp[]): string {
  for (const regex of patterns) {
    const match = text.match(regex);
    if (match && match[1]) {
      const cleaned = cleanSnippet(match[1]);
      if (cleaned !== M) return cleaned;
    }
  }
  return M;
}

function extractAllMatches(text: string, regex: RegExp, maxItems = 12): string[] {
  const found: string[] = [];
  const seen = new Set<string>();
  let m: RegExpExecArray | null;
  const clone = new RegExp(
    regex.source,
    regex.flags.includes('g') ? regex.flags : `${regex.flags}g`
  );
  while ((m = clone.exec(text)) !== null && found.length < maxItems) {
    const val = cleanSnippet(m[0]);
    if (val !== M && !seen.has(val)) {
      seen.add(val);
      found.push(val);
    }
  }
  return found;
}

function extractVerbatimVerdict(text: string): string {
  const patterns = [
    /(?:حكمت\s+الدائرة\s*(?:بما\s+يلي|بالآتي|بـ)?|لذلك\s+حكمت\s+(?:الدائرة|المحكمة)|قررت\s+الدائرة|فقد\s+قضت\s+الدائرة|منطوق\s+الحكم(?:\s+القضائي)?)[:：\s]*([\s\S]{15,2400}?)(?=\n\s*(?:أفهمت\s+الدائرة|وبذلك\s+رفعت|والله\s+الموفق|رئيس\s+الدائرة|عضو\s+الدائرة|القاضي|مدد\s+الاعتراض|$))/i,
    /(?:فلهذه\s+الأسباب[\s\S]{0,80}(?:حكمت|قضت|قررت))[:：\s]*([\s\S]{15,2400}?)(?=\n\s*(?:وبذلك\s+رفعت|والله\s+الموفق|رئيس\s+الدائرة|$))/i,
  ];
  for (const rx of patterns) {
    const m = text.match(rx);
    if (m) {
      const full = (m[0] || '').trim();
      if (full.length >= 20) return full;
    }
  }
  return M;
}

function extractFactsSection(text: string): string {
  const m = text.match(
    /(?:الوقائع|ملخص\s+الدعوى|تتحصل\s+وقائع\s+هذه\s+الدعوى|تتلخص\s+وقائع)[:：\s]*([\s\S]{25,2200}?)(?=\n\s*(?:الأسباب|التسبيب|وحيث\s+إن|فلهذه\s+الأسباب|حكمت\s+الدائرة|$))/i
  );
  if (m && m[1]?.trim().length >= 20) {
    return m[1].trim();
  }
  if (text.length > 40) {
    return text.slice(0, 1200).trim() + (text.length > 1200 ? '...' : '');
  }
  return M;
}

function extractEvidenceItems(text: string): string[] {
  const items: string[] = [];
  const patterns: Array<{ keyword: RegExp; label: string }> = [
    { keyword: /إقرار|أقر\s+المدعى|اعترف/i, label: 'إقرار وارد في نص الصك المرفق.' },
    { keyword: /شهادة|الشاهد|الشهود|شهد/i, label: 'شهادة شهود مذكورة في وقائع الصك.' },
    {
      keyword: /فاتورة|فواتير|سند\s+لأمر|عقد|محرر|خطاب|اتفاقية/i,
      label: 'مستندات ومحررات تعاقدية أو مالية مشار إليها في الصك.',
    },
    {
      keyword: /حوالة|تحويل\s+بنكي|كشف\s+حساب|شيك/i,
      label: 'مستندات وتحويلات بنكية مشار إليها في الصك.',
    },
    {
      keyword: /تقرير\s+الخبير|تقرير\s+خبرة|خبرة\s+هندسية|خبرة\s+محاسبية|تقرير\s+طبي|تقرير\s+مرور/i,
      label: 'تقرير خبرة فنية أو طبية مشار إليه في الصك.',
    },
    {
      keyword: /واتساب|رسائل\s+نصية|بريد\s+إلكتروني|دليل\s+رقمي|تصوير|كاميرا/i,
      label: 'أدلة ومراسلات رقمية مشار إليها في نص الصك.',
    },
    {
      keyword: /محضر\s+الضبط|محضر\s+القبض|محضر\s+التفتيش|النيابة\s+العامة|لائحة\s+الدعوى\s+العامة/i,
      label: 'محاضر الضبط الجنائي أو تحقيقات النيابة العامة الواردة بالصك.',
    },
    {
      keyword: /يمين|اليمين\s+المتممة|النكول\s+عن\s+اليمين/i,
      label: 'اليمين القضائية أو النكول عنها وفق ما ورد في الصك.',
    },
  ];

  for (const p of patterns) {
    if (p.keyword.test(text)) {
      items.push(p.label);
    }
  }
  return items.length > 0 ? items : [M];
}

function detectCaseType(text: string): string {
  if (/المحكمة\s+الجزائية|النيابة\s+العامة|المدعي\s+العام|الحق\s+العام|جريمة|تلبس|سجن|جلد/i.test(text)) {
    return 'جزائية';
  }
  if (/المحكمة\s+التجارية|سجل\s+تجاري|شركة|توريد|مقاولات|مضاربة|أتعاب\s+محاماة|تجارية/i.test(text)) {
    return 'تجارية';
  }
  if (/المحكمة\s+العمالية|عقد\s+عمل|أجور|فصل\s+تعسفي|مكافأة\s+نهاية\s+الخدمة|عمالية/i.test(text)) {
    return 'عمالية';
  }
  if (/الأحوال\s+الشخصية|نفقة|حضانة|زيارة|فسخ\s+نكاح|طلاق|خلع|تركة|قسمة\s+إرث/i.test(text)) {
    return 'أحوال شخصية';
  }
  if (/محكمة\s+التنفيذ|سند\s+تنفيذي|منازعة\s+تنفيذ/i.test(text)) {
    return 'تنفيذ';
  }
  if (/المحكمة\s+العامة|عقار|إخلاء|إيجار|عقد\s+إيجار|مطالبة\s+مالية|تعويض/i.test(text)) {
    return 'عامة / حقوقية';
  }
  return M;
}

function detectPenalties(text: string) {
  const prison = extractMatch(text, [
    /(?:بالسجن\s+لمدة|السجن\s+مدة|سجنه\s+مدة)\s*([^\n،\.]{2,60})/i,
  ]);
  const fine = extractMatch(text, [
    /(?:غرامة\s+مالية\s+قدرها|بتغريمه\s+مبلغ|غرامة\s+قدرها|غرامة)\s*([^\n،\.]{2,60})/i,
  ]);
  const travelBan = extractMatch(text, [
    /(?:منعه\s+من\s+السفر\s+لمدة|المنع\s+من\s+السفر\s+مدة|منع\s+من\s+السفر)\s*([^\n،\.]{2,60})/i,
  ]);
  const confiscation = extractMatch(text, [
    /(?:مصادرة)\s*([^\n،\.]{3,80})/i,
  ]);
  const financialObligation = extractMatch(text, [
    /(?:إلزام\s+المدعى\s+عليه[^.\n]{0,60}بدفع\s+مبلغ|إلزامه\s+بدفع\s+مبلغ|مبلغاً\s+قدره)\s*([^\n،\.]{2,80})/i,
  ]);

  return {
    السجن: prison,
    الغرامة: fine,
    المنع_من_السفر: travelBan,
    المصادرة: confiscation,
    اشياء_اخرى: financialObligation !== M ? `إلزام مالي وارد بالصك: ${financialObligation}` : M,
  };
}

function buildRoleTailoredRecommendations(
  userPartyRole: UserPartyRole,
  deadlineEval: ReturnType<typeof evaluateSaudiAppealDeadline>,
  caseType: string
): PrioritizedRecommendation[] {
  const isFinal =
    deadlineEval.isDeadlineExceeded ||
    deadlineEval.isFinalByText ||
    deadlineEval.isSupremeCourtFinal;

  if (userPartyRole === 'plaintiff') {
    if (isFinal) {
      return [
        {
          priority: 'قصوى',
          stepTitle: 'التحقق من قابلية الصك للتنفيذ الجبري عبر منصة ناجز',
          actionDetails:
            'بما أن الحكم مكتسب للصفة النهائية أو تجاوز مدة الاعتراض، يُنصح للمدّعي بمراجعة منطوق الحكم والتأكد من تذييله بالصيغة التنفيذية ورفع طلب تنفيذ عبر محكمة التنفيذ إن كان الحكم لصالحه.',
          statutoryBasis: 'نظام التنفيذ السعودي',
        },
        {
          priority: 'عالية',
          stepTitle: 'تقييم خيار التماس إعادة النظر إن كان الحكم ضد مصلحة المدّعي',
          actionDetails:
            'في حال تضمّن الحكم رد الدعوى أو عدم إجابة كامل طلبات المدّعي، يُفحص مدى توافر إحدى الحالات السبع المنصوص عليها في المادة (200) من نظام المرافعات الشرعية لتقديم التماس إعادة نظر خلال 30 يوماً من تاريخ العلم.',
          statutoryBasis: 'المادة (200 - 201) من نظام المرافعات الشرعية',
        },
        {
          priority: 'متوسطة',
          stepTitle: 'توثيق المصاريف وأتعاب التقاضي أو الطلبات المستقلة',
          actionDetails:
            'مراجعة ما إذا كانت هناك مطالبات لم يفصل فيها الحكم أو أتعاب تقاضي يجوز المطالبة بها بدعوى مستقلة وفق الأنظمة المرعية.',
          statutoryBasis: 'المواد (171 - 173) من نظام المرافعات الشرعية',
        },
      ];
    }

    return [
      {
        priority: 'قصوى',
        stepTitle: `متابعة الميعاد النظامي للاعتراض (${deadlineEval.daysAllowed} يوماً)`,
        actionDetails:
          'إذا لم يُجب الحكم كامل طلبات المدّعي، يجب قيد اللائحة الاعتراضية عبر منصة ناجز قبل انقضاء المدة النظامية؛ أما إذا كان الحكم موافقاً لطلبات المدّعي فيُستعد للرد على أي اعتراض محتمل من الخصم.',
        statutoryBasis: deadlineEval.statutoryBasis,
      },
      {
        priority: 'عالية',
        stepTitle: 'تدقيق البينات والمستندات المؤيدة لطلبات المدّعي',
        actionDetails:
          'حصر جميع المستندات المذكورة في الصك والتحقق من أن الدائرة ناقشتها جميعاً دون إغفال أي طلب جوهري.',
        statutoryBasis: 'نظام الإثبات السعودي',
      },
      {
        priority: 'متوسطة',
        stepTitle: 'التهيؤ لمرحلة التنفيذ فور اكتساب الحكم القطعية',
        actionDetails:
          'مراجعة بيانات الصك والهويات والمبالغ المحكوم بها للتأكد من خلوها من أي خطأ مادي قد يعيق التنفيذ لاحقاً (وطلب تصحيح الحكم عند وجود خطأ مادي).',
        statutoryBasis: 'المادة (171) من نظام المرافعات الشرعية',
      },
    ];
  }

  if (userPartyRole === 'defendant') {
    if (isFinal) {
      return [
        {
          priority: 'قصوى',
          stepTitle: 'فحص شروط التماس إعادة النظر وطلب وقف التنفيذ',
          actionDetails:
            'نظراً لنهائية الحكم أو فوات مدة الاعتراض العادية، يُركّز المدّعى عليه على فحص الحالات السبع النظامية لالتماس إعادة النظر (مثل ظهور أوراق قاطعة أو وقوع غش أو خطأ في التبليغ) مع طلب عاجل بوقف التنفيذ عند توافر الشروط.',
          statutoryBasis: 'المادة (200) مرافعات شرعية / المادة (204) إجراءات جزائية',
        },
        {
          priority: 'عالية',
          stepTitle: 'التحقق من صحة التبليغ وبطلان الإجراءات أو الخطأ المادي',
          actionDetails:
            'إذا لم يُبلّغ المدّعى عليه تبليغاً نظامياً صحيحاً (الحكم الغيابي) أو شاب الصك خطأ مادي أو حسابي، تُتخذ إجراءات طلب التصحيح أو الاعتراض على إجراءات التبليغ وفق النظام.',
          statutoryBasis: 'المواد (171 - 173) و(200/و) من نظام المرافعات الشرعية',
        },
        {
          priority: 'متوسطة',
          stepTitle:
            caseType === 'جزائية'
              ? 'بحث المسارات التنفيذية والتخفيفية النظامية'
              : 'بحث التسوية أو إمهال التنفيذ أو منازعة التنفيذ عند وجود مسوغ',
          actionDetails:
            caseType === 'جزائية'
              ? 'مراجعة مدى انطباق ضوابط وقف التنفيذ أو العفو أو البدائل المقررة نظاماً بعد مراجعة محامٍ مرخص.'
              : 'في حال وجود سداد سابق أو إبراء أو خطأ في السند، تُبحث منازعة التنفيذ أمام قاضي التنفيذ أو توثيق التسوية عبر منصة تراضي وفق نظام التنفيذ.',
          statutoryBasis: 'نظام التنفيذ السعودي (المادة 46) ومنصة تراضي',
        },
      ];
    }

    return [
      {
        priority: 'قصوى',
        stepTitle: `تقييد اللائحة الاعتراضية خلال المدة النظامية (${deadlineEval.daysAllowed} يوماً)`,
        actionDetails:
          'لا تنتظر حتى آخر يوم؛ يجب إعداد لائحة اعتراضية مسبّبة تركز على القصور في التسبيب، والفساد في الاستدلال، وإغفال الدفوع الجوهرية، ورفعها عبر منصة ناجز.',
        statutoryBasis: deadlineEval.statutoryBasis,
      },
      {
        priority: 'عالية',
        stepTitle: 'مراجعة سلامة البينات والدفوع الشكلية والموضوعية',
        actionDetails:
          'فحص مدى التزام الحكم بشروط نظام الإثبات (مثل حجية المحررات أو الدليل الرقمي أو الإقرار) والتحقق من رد الدائرة على جميع دفوع المدّعى عليه.',
        statutoryBasis: 'نظام الإثبات السعودي',
      },
      {
        priority: 'متوسطة',
        stepTitle: 'صياغة طلبات ختامية جازمة (أصلية واحتياطية)',
        actionDetails:
          'تضمين اللائحة طلباً أصلياً بنقض الحكم ورد الدعوى، وطلباً احتياطياً بإعادة النظر أو التخفيف بحسب وقائع الصك فقط.',
        statutoryBasis: 'نظام المرافعات الشرعية / الإجراءات الجزائية',
      },
    ];
  }

  return [
    {
      priority: 'قصوى',
      stepTitle: isFinal
        ? 'مراجعة المسارات الاستثنائية بعد اكتساب الحكم القطعية'
        : `التحقق من الميعاد النظامي للاعتراض (${deadlineEval.daysAllowed} يوماً)`,
      actionDetails: isFinal
        ? 'نظراً لاكتساب الحكم الصفة النهائية أو تجاوز المهلة، يُراجع مدى انطباق شروط التماس إعادة النظر أو طلب النقض (إن كان الحكم استئنافياً ضمن المهلة) أو إجراءات التنفيذ.'
        : 'التأكد من تاريخ استلام نسخة الحكم الفعلي عبر منصة ناجز وقيد الاعتراض قبل فوات المهلة المقررة نظاماً.',
      statutoryBasis: deadlineEval.statutoryBasis,
    },
    {
      priority: 'عالية',
      stepTitle: 'تحديد الصفة النظامية (مدّعي / مدّعى عليه) لتخصيص التوصيات',
      actionDetails:
        'اختر صفتك في القضية لتوجيه الصياغة والخطوات العملية بما يخدم مصلحتك النظامية بدقة أكبر وفق وقائع الصك.',
      statutoryBasis: 'إرشاد إجرائي عام',
    },
    {
      priority: 'متوسطة',
      stepTitle: 'مراجعة محامٍ مرخص قبل اتخاذ إجراء قضائي نهائي',
      actionDetails:
        'هذا التحليل استرشادي ومستخرج من نص الصك المرفق لمساعدتك في الفهم وترتيب الأوراق، ولا يغني عن الاستشارة القانونية الرسمية.',
      statutoryBasis: 'نظام المحاماة السعودي',
    },
  ];
}

/**
 * تحليل نص صك حكم (مستخرج من PDF أو ملصوق) وإرجاع الكائن المهيكل HighAccuracyDeedAnalysis
 * بدقة حرفية ومنع كامل للتحريف، متوافق تماماً مع واجهة JudgmentDeedAnalyzerPage
 */
export function analyzeDeedTextToStructuredResult(
  rawText: string,
  options?: { userPartyRole?: UserPartyRole; fileName?: string }
) {
  const text = (rawText || '').trim();
  const userPartyRole: UserPartyRole = options?.userPartyRole || 'unspecified';

  const deedNumber = extractMatch(text, [
    /(?:رقم\s+الصك|صك\s+حكم\s+رقم|الصك\s+رقم|رقم\s+صك\s+الحكم)\s*[:：(]?\s*([0-9٠-٩\/\-]{3,30})/i,
  ]);
  const caseNumber = extractMatch(text, [
    /(?:رقم\s+القضية(?:\s+الأساسية)?|القضية\s+رقم|المقيدة\s+برقم|رقم\s+الدعوى)\s*[:：(]?\s*([0-9٠-٩\/\-]{3,30})/i,
  ]);
  const courtName = extractMatch(text, [
    /((?:المحكمة\s+(?:التجارية|الجزائية|العامة|العمالية|العليا)|محكمة\s+(?:الأحوال\s+الشخصية|الاستئناف|التنفيذ))[^\n،\-\.]{0,55})/i,
  ]);
  const circuitName = extractMatch(text, [
    /((?:الدائرة|دائرة)\s+(?:القضائية|التجارية|الجزائية|الحقوقية|العمالية|الاستئنافية|الأولى|الثانية|الثالثة|الرابعة|الخامسة|السادسة|السابعة|الثامنة|التاسعة|العاشرة|المشتركة|الفردية)[^\n،\-\.]{0,45})/i,
    /((?:الدائرة|دائرة)\s+[^\n،\-\.]{3,45})/i,
  ]);
  const hijriDate = extractMatch(text, [
    /(?:تاريخ\s+الصك|تاريخ\s+الحكم|بتاريخ|وتاريخ|التاريخ)\s*[:：(]?\s*([0-9٠-٩]{1,4}\s*[\/\-]\s*[0-9٠-٩]{1,2}\s*[\/\-]\s*[0-9٠-٩]{2,4}\s*هـ?)/i,
    /([0-9٠-٩]{4}\s*[\/\-]\s*[0-9٠-٩]{1,2}\s*[\/\-]\s*[0-9٠-٩]{1,2}\s*هـ)/,
    /([0-9٠-٩]{1,2}\s*[\/\-]\s*[0-9٠-٩]{1,2}\s*[\/\-]\s*14[0-9]{2}\s*هـ?)/,
  ]);
  const gregorianDate = extractMatch(text, [
    /(?:الموافق|ميلادي|بتاريخ)\s*[:：(]?\s*((?:19|20)[0-9]{2}[\/\-][0-9]{1,2}[\/\-][0-9]{1,2}|[0-9]{1,2}[\/\-][0-9]{1,2}[\/\-](?:19|20)[0-9]{2})\s*م?/i,
  ]);
  const receiptDate = extractMatch(text, [
    /(?:تاريخ\s+استلام(?:\s+نسخة\s+الحكم)?|تسليم\s+نسخة\s+الحكم|استلام\s+الصك|إيداع\s+الصك)\s*[:：(]?\s*([0-9٠-٩]{1,4}[\/\-][0-9٠-٩]{1,2}[\/\-][0-9٠-٩]{2,4}\s*[هـم]?)/i,
  ]);

  const plaintiff = extractMatch(text, [
    /(?:المدعي|المدعية|المستأنف|الشاكي)\s*[:：\/]\s*([^\n،()]{2,80})/i,
  ]);
  const defendant = extractMatch(text, [
    /(?:المدعى\s+عليه|المدعى\s+عليها|المتهم|المستأنف\s+ضده)\s*[:：\/]\s*([^\n،()]{2,80})/i,
  ]);
  const defendantId = extractMatch(text, [
    /(?:هوية\s+وطنية|رقم\s+الهوية|هوية\s+رقم|سجل\s+مدني|إقامة\s+رقم|سجل\s+تجاري(?:\s+رقم)?)\s*[:：(]?\s*([0-9٠-٩]{6,15})/i,
  ]);
  const nationality = extractMatch(text, [
    /(?:الجنسية)\s*[:：\/]\s*([^\n،()]{2,35})/i,
    /(سعودي\s+الجنسية|سعودية\s+الجنسية|مصري\s+الجنسية|يمني\s+الجنسية|باكستاني\s+الجنسية|هندي\s+الجنسية|سوري\s+الجنسية|أردني\s+الجنسية)/i,
  ]);

  const caseType = detectCaseType(text);
  const verbatimVerdict = extractVerbatimVerdict(text);
  const facts = extractFactsSection(text);
  const evidenceItems = extractEvidenceItems(text);
  const penalties = detectPenalties(text);

  const citedArticles = extractAllMatches(
    text,
    /(?:المادة|المواد)\s*\(?[0-9٠-٩]+(?:\s*[و،,\/\-]\s*[0-9٠-٩]+)*\)?(?:\s+من\s+نظام\s+[^\n،\.]{3,45})?/g,
    10
  );

  const deadlineEval = evaluateSaudiAppealDeadline({
    hijriDate: hijriDate !== M ? hijriDate : undefined,
    gregorianDate: gregorianDate !== M ? gregorianDate : undefined,
    receiptDate: receiptDate !== M ? receiptDate : undefined,
    circuitType: caseType !== M ? caseType : undefined,
    courtName: courtName !== M ? courtName : undefined,
    verdictText: verbatimVerdict !== M ? verbatimVerdict : undefined,
    finalityText: text.slice(0, 4000),
  });

  const isFinal =
    deadlineEval.isDeadlineExceeded ||
    deadlineEval.isFinalByText ||
    deadlineEval.isSupremeCourtFinal;

  const isAppellate = deadlineEval.isAppellateDeed;
  const isSupreme = deadlineEval.isSupremeCourtFinal;
  const isCriminal = caseType === 'جزائية' || courtName.includes('الجزائية');

  const finalityLabel = isSupreme
    ? 'حكم نهائي بات صادر من المحكمة العليا'
    : isFinal
      ? 'نعم — حكم نهائي / تجاوز مدة الاعتراض'
      : deadlineEval.statusCode === 'unknown_date'
        ? 'يلزم التحقق من تاريخ استلام نسخة الصك في منصة ناجز'
        : 'حكم ابتدائي قابل للاعتراض ضمن المدة النظامية';

  const appealGuidance = isSupreme
    ? 'الحكم صادر من المحكمة العليا وهو نهائي بات لا يقبل الاستئناف ولا النقض.'
    : isAppellate
      ? 'الحكم صادر من محكمة الاستئناف؛ لا يجوز استئنافه مجدداً، والطريق النظامي الوحيد للطعن عليه (إن استوفى شروطه ومدته) هو طلب النقض أمام المحكمة العليا.'
      : isFinal
        ? `انقضت مدة الاعتراض النظامية (${deadlineEval.daysAllowed} يوماً) أو اكتسب الحكم الصفة النهائية؛ ينتقل النظر للمسارات الاستثنائية كالتماس إعادة النظر عند توافر إحدى الحالات السبع.`
        : `الحكم يقبل الاعتراض بالاستئناف أمام محكمة الاستئناف خلال (${deadlineEval.daysAllowed} يوماً) من تاريخ استلام نسخة الصك وفق ${deadlineEval.statutoryBasis}.`;

  const recommendations = buildRoleTailoredRecommendations(userPartyRole, deadlineEval, caseType);
  const postDeadline: PostDeadlineAdvisory = normalizePostDeadlineAdvisory(null, deadlineEval, {
    isCriminal,
    standingExceeded: isFinal,
    userPartyRole,
  });

  const roleLabel = getUserPartyRoleLabel(userPartyRole);
  const simpleSummary = [
    `تم فحص الصك المرفق (${options?.fileName ? `ملف: ${options.fileName}` : 'نص مباشر'}) وفق صفة: ${roleLabel}.`,
    courtName !== M ? `الجهة المصدرة: ${courtName}${circuitName !== M ? ` — ${circuitName}` : ''}.` : '',
    deedNumber !== M || caseNumber !== M
      ? `رقم الصك: ${deedNumber} | رقم القضية: ${caseNumber}.`
      : '',
    `حالة المدة والاعتراض: ${deadlineEval.statusLabel} (${deadlineEval.statusDetail}).`,
    'ملاحظة الدقة: جرى استخراج البيانات من النص المقروء حرفياً دون اختلاق، وأي خانة لم ترد بالنص أُشير إليها بـ (غير مذكور في نص الصك المرفق).',
  ]
    .filter(Boolean)
    .join(' ');

  const rawPayload = {
    صفة_المستخدم: userPartyRole,
    بيانات_القضية: {
      رقم_الصك: deedNumber,
      رقم_القضية: caseNumber,
      المحكمة: courtName,
      الدائرة: circuitName,
      تاريخ_الصك_هجري: hijriDate,
      تاريخ_الصك_ميلادي: gregorianDate,
      تاريخ_استلام_النسخة: receiptDate,
      نوع_القضية: caseType,
    },
    الاطراف: {
      المدعي: plaintiff,
      المدعى_عليه: defendant,
      رقم_هوية_المدعى_عليه: defendantId,
      الجنسية: nationality,
    },
    الوقائع: facts,
    التهمة_والمادة_النظامية: citedArticles.length > 0 ? citedArticles.join(' • ') : M,
    الادلة: evidenceItems,
    منطوق_الحكم_حرفيا: verbatimVerdict,
    العقوبات: penalties,
    التكييف_الشرعي_والنظامي: {
      طبيعة_النزاع: caseType !== M ? `دعوى ${caseType} وفق بيانات الصك المرفق` : M,
      الاساس_الشرعي_والنظامي:
        citedArticles.length > 0
          ? `استند النص المرفق إلى: ${citedArticles.join('، ')}.`
          : 'لم تُذكر أرقام مواد نظامية صريحة في الجزء المقروء من الصك المرفق.',
      المواد_المذكورة_في_الصك: citedArticles.length > 0 ? citedArticles : [M],
    },
    تحليل_التسبيب_القضائي: {
      سلامة_الاستدلال_بالمواد:
        citedArticles.length > 0
          ? `أشار الصك إلى (${citedArticles.length}) استناد/مادة نظامية؛ يُنصح بمطابقة انطباقها على وقائع الدعوى وأقوال الخصوم.`
          : 'لم يرد في النص المقروء استشهاد صريح بأرقام مواد نظامية محددة؛ يُفحص ما إذا كان في التسبيب قصور في بيان السند النظامي.',
      تقييم_تقارير_الخبرة: /تقرير\s+الخبير|تقرير\s+خبرة|خبرة\s+/i.test(text)
        ? 'وردت إشارة إلى تقرير خبرة في الصك؛ يلزم التحقق من مناقشة الدائرة لملاحظات الأطراف على التقرير.'
        : M,
      نقاط_القوة_في_الحيثيات: [
        verbatimVerdict !== M
          ? 'ورود منطوق حكم محدد يتيح قياس مدى اتساق النتيجة مع الأسباب.'
          : 'وجود نص مكتوب يتيح فحص التسلسل الإجرائي للجلسات.',
        evidenceItems[0] !== M
          ? 'تضمّن النص إشارات لوسائل إثبات يمكن تدقيق حجيتها وفق نظام الإثبات.'
          : 'يلزم التحقق من اكتمال ملف الدعوى ومحاضر الضبط الأصلية في ناجز.',
      ],
      نقاط_الضعف_والثغرات: [
        citedArticles.length === 0
          ? 'عدم إبراز أرقام المواد النظامية المستند إليها بشكل صريح في النص المقروء (يُفحص كاحتمال قصور في التسبيب).'
          : 'يلزم التحقق من أن الدائرة ردت على كل دفع جوهري مؤثر أبداه الخصوم ولم تغفل طلباً منتجاً.',
        deadlineEval.statusCode === 'unknown_date'
          ? 'عدم وضوح تاريخ استلام نسخة الحكم في النص؛ يجب التحقق منه فوراً عبر منصة ناجز لحساب الميعاد بدقة.'
          : 'مطابقة تاريخ استلام نسخة الصك الفعلي مع التاريخ المدون لضبط حساب المدة النظامية.',
      ],
    },
    الموقف_النظامي_الراهن: {
      الحالة: deadlineEval.statusLabel,
      نوع_المدة: deadlineEval.isUrgent ? 'مدة مستعجلة (10 أيام)' : 'مدة عادية (30 يوماً)',
      هل_تجاوز_المدة: isFinal,
      ملخص_الموقف: deadlineEval.statusDetail,
    },
    فحص_مدد_الاعتراض: deadlineEval,
    ملاحظات_بعد_فوات_المدة: postDeadline,
    التوصيات_العملية_بالاولوية: recommendations,
    هل_الحكم_نهائي: finalityLabel,
    الصفة_النهائية: deadlineEval.statusDetail,
    الاستئناف_والنقض: appealGuidance,
    التماس_اعادة_النظر: {
      هل_يقبل_التماس: isFinal
        ? 'يجوز بحث تقديم التماس إعادة النظر فقط عند تحقق إحدى الحالات السبع المنصوص عليها حصراً في المادة (200) مرافعات شرعية / المادة (204) إجراءات جزائية.'
        : 'لا يُلجأ للالتماس ما دامت مدة الاعتراض بالاستئناف أو النقض قائمة؛ يُقدّم الاعتراض العادي أولاً.',
      السبب:
        'الالتماس طريق طعن غير عادي مقيد بحالات حصرية (مثل ظهور أوراق قاطعة بعد الحكم، أو غش الخصم، أو تزوير مستند بُني عليه الحكم، أو الحكم بما لم يطلبه الخصوم).',
      الشروط_المطلوبة:
        'تقديم الالتماس خلال 30 يوماً من تاريخ العلم بالسبب المبيح، وإرفاق ما يثبت توافر الحالة النظامية بدقة.',
    },
    تنبيهات_الدقة: [
      'تم إجراء الفحص المباشر على النص المستخرج من الصك حرفياً دون أي إضافة أو اختلاق.',
      'تأكد دائماً من مطابقة تاريخ استلام نسخة الحكم في منصة ناجز قبل احتساب آخر يوم للاعتراض.',
    ],
    ملخص_بسيط_للمواطن: simpleSummary,
  };

  return normalizeHighAccuracyDeedResult(rawPayload, { userPartyRole });
}

/**
 * تحليل نص الصك وإرجاع تقرير نصي منسّق لخدمة «لصق نص الصك» (tahlilSok) داخل المتصفح
 */
export function analyzeDeedTextToFormattedReport(
  nasSok: string,
  userPartyRole: UserPartyRole = 'unspecified'
): string {
  const structured = analyzeDeedTextToStructuredResult(nasSok, { userPartyRole });
  const today = getTodaySaudiDates();
  const c = structured.بيانات_القضية;
  const p = structured.الاطراف;
  const dl = structured.فحص_مدد_الاعتراض;
  const roleLabel = getUserPartyRoleLabel(userPartyRole);

  const lines: string[] = [
    `التحليل القضائي والنظامي لنص الصك (الصفة المختارة: ${roleLabel})`,
    `تاريخ الفحص: ${today.hijriFormatted} الموافق ${today.gregorianISO}`,
    '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━',
    'أولاً: البيانات الأساسية المستخرجة حرفياً من النص:',
    `• رقم الصك: ${c.رقم_الصك}`,
    `• رقم القضية: ${c.رقم_القضية}`,
    `• المحكمة: ${c.المحكمة}`,
    `• الدائرة: ${c.الدائرة}`,
    `• نوع القضية: ${c.نوع_القضية}`,
    `• تاريخ الصك الهجري: ${c.تاريخ_الصك_هجري}`,
    `• تاريخ الصك الميلادي: ${c.تاريخ_الصك_ميلادي || M}`,
    `• تاريخ استلام النسخة: ${c.تاريخ_استلام_النسخة || M}`,
    `• المدّعي: ${p.المدعي}`,
    `• المدّعى عليه: ${p.المدعى_عليه}`,
    '',
    'ثانياً: منطوق الحكم المستخرج من النص:',
    structured.منطوق_الحكم_حرفيا,
    '',
    'ثالثاً: فحص مدد الاعتراض والموقف النظامي الراهن:',
    `• الحالة: ${dl?.statusLabel || structured.هل_الحكم_نهائي}`,
    `• التفاصيل: ${dl?.statusDetail || structured.الصفة_النهائية}`,
    `• المسار النظامي (الاستئناف / النقض): ${structured.الاستئناف_والنقض}`,
    '',
    'رابعاً: الأدلة والمواد النظامية المذكورة في النص:',
    `• المواد/الاستنادات الواردة: ${structured.التهمة_والمادة_النظامية}`,
    ...(structured.الادلة || []).map((ev: string) => `• ${ev}`),
    '',
    `خامساً: التوصيات العملية المرتبة بالأولوية (بما يخدم موقف: ${roleLabel}):`,
    ...(structured.التوصيات_العملية_بالاولوية || []).map(
      (rec: PrioritizedRecommendation, idx: number) =>
        `${idx + 1}. [${rec.priority}] ${rec.stepTitle}: ${rec.actionDetails}`
    ),
    '',
    'سادساً: حلول ومخارج ما بعد فوات المدة (الحالات السبع لالتماس إعادة النظر):',
    ...SEVEN_RECONSIDERATION_GROUNDS.map(
      (g, i) => `${i + 1}) ${g.title} — ${g.article}: ${g.statutoryText}`
    ),
    '',
    'تنبيه نظامي: جميع المعلومات مستخرجة حرفياً مما ورد في النص المرفق فقط دون اختلاق، ولا يُعد هذا التقرير استشارة قانونية رسمية تغني عن المحامي المرخص.',
  ];

  return lines.join('\n');
}

/**
 * توسيع تفاصيل الصك عند الطلب داخل المتصفح
 */
export function expandDeedDetailsInBrowser(
  deedResult: any,
  mode: 'post_deadline_deep' | 'reasoning_deep',
  userPartyRole: UserPartyRole = 'unspecified'
): {
  ملاحظات_بعد_فوات_المدة?: PostDeadlineAdvisory;
  تحليل_التسبيب_القضائي?: any;
  التوصيات_العملية_بالاولوية?: PrioritizedRecommendation[];
} {
  const c = deedResult?.بيانات_القضية || {};
  const verdict = deedResult?.منطوق_الحكم_حرفيا || M;
  const facts = deedResult?.الوقائع || M;
  const dl =
    deedResult?.فحص_مدد_الاعتراض ||
    evaluateSaudiAppealDeadline({
      hijriDate: c.تاريخ_الصك_هجري,
      gregorianDate: c.تاريخ_الصك_ميلادي,
      circuitType: c.نوع_القضية,
      courtName: c.المحكمة,
      verdictText: verdict,
    });

  const isFinal = Boolean(
    dl?.isDeadlineExceeded ||
      dl?.isFinalByText ||
      dl?.isSupremeCourtFinal ||
      deedResult?.الموقف_النظامي_الراهن?.هل_تجاوز_المدة
  );
  const isCriminal =
    String(c.نوع_القضية || '').includes('جزائي') || String(c.المحكمة || '').includes('الجزائية');

  if (mode === 'post_deadline_deep') {
    const baseAdvisory = normalizePostDeadlineAdvisory(
      deedResult?.ملاحظات_بعد_فوات_المدة || null,
      dl,
      {
        isCriminal,
        standingExceeded: isFinal,
        userPartyRole,
      }
    );

    const roleNote =
      userPartyRole === 'plaintiff'
        ? 'للمدّعي: راجع مدى توافر مستند قاطع حيل دون تقديمه أو وقوع غش أثّر في رفض طلباتك، وإلا فركّز على تنفيذ ما حُكم لك به عبر ناجز.'
        : userPartyRole === 'defendant'
          ? 'للمدّعى عليه: ركّز على فحص سلامة التبليغ (الحكم الغيابي)، أو ظهور أوراق قاطعة، أو تناقض المنطوق، مع إمكانية طلب وقف التنفيذ.'
          : 'يُفحص توافر كل حالة من الحالات السبع بدليل مادي ثابت وتقديم الالتماس خلال 30 يوماً من تاريخ العلم.';

    return {
      ملاحظات_بعد_فوات_المدة: {
        ...baseAdvisory,
        reconsiderationPetition: {
          ...baseAdvisory.reconsiderationPetition,
          overallAssessment: `${baseAdvisory.reconsiderationPetition.overallAssessment} — ${roleNote}`,
        },
      },
    };
  }

  const currentReasoning = deedResult?.تحليل_التسبيب_القضائي || {};

  const extraStrengths = [
    ...(Array.isArray(currentReasoning.نقاط_القوة_في_الحيثيات)
      ? currentReasoning.نقاط_القوة_في_الحيثيات
      : []),
    verdict !== M
      ? 'تحديد المنطوق بشكل صريح يتيح مقارنة الالتزامات أو العقوبات بما طُلب في لائحة الدعوى.'
      : 'ضرورة الرجوع لنسخة الصك الكاملة في منصة ناجز لمراجعة كامل الحيثيات.',
  ];

  const extraWeaknesses = [
    ...(Array.isArray(currentReasoning.نقاط_الضعف_والثغرات)
      ? currentReasoning.نقاط_الضعف_والثغرات
      : []),
    'التأكد من عدم وجود قصور في الرد على الدفوع الجوهرية المؤثرة التي أبداها الأطراف في محاضر الجلسات.',
    facts !== M
      ? 'التثبت من أن الوقائع المستخلصة في التسبيب مطابقة حرفياً لمستندات الدعوى دون بتر أو تجزئة للإقرار (المادة 18 من نظام الإثبات).'
      : 'غياب تفصيل الوقائع الكاملة يتطلب مراجعة محضر الضبط واللائحة الأساسية قبل صياغة الاعتراض.',
  ];

  const unique = (arr: string[]) => Array.from(new Set(arr.filter(Boolean)));

  return {
    تحليل_التسبيب_القضائي: {
      سلامة_الاستدلال_بالمواد:
        currentReasoning.سلامة_الاستدلال_بالمواد ||
        'يُفحص مدى تطابق النصوص النظامية المستند إليها مع التكييف الصحيح للواقعة واختصاص المحكمة النوعي.',
      تقييم_تقارير_الخبرة: currentReasoning.تقييم_تقارير_الخبرة || M,
      نقاط_القوة_في_الحيثيات: unique(extraStrengths),
      نقاط_الضعف_والثغرات: unique(extraWeaknesses),
    },
    التوصيات_العملية_بالاولوية: buildRoleTailoredRecommendations(
      userPartyRole,
      dl,
      c.نوع_القضية || ''
    ),
  };
}

/**
 * شرح مادة نظامية داخل المتصفح
 */
export function explainSaudiStatuteArticleInBrowser(
  statuteName: string,
  articleNumber: number,
  title: string,
  text: string
): string {
  return [
    `الشرح النظامي للمادة (${articleNumber}) — [${title}] من ${statuteName}:`,
    '',
    '1) المقصود النظامي من النص:',
    `تُقرّر هذه المادة قاعدة آمرة ضمن أحكام ${statuteName}، ومفاد نصها الحرفي: "${text}". وهي تضع ضابطاً ملزماً يتعين على جهات الضبط والتحقيق والمحاكم التقيد به في الإجراءات والإثبات.`,
    '',
    '2) أبرز التطبيقات العملية أمام المحاكم السعودية:',
    '• يُستند إلى هذه المادة للتحقق من سلامة الإجراء النظامي أو حجية الدليل المعروض أمام الدائرة القضائية.',
    '• مخالفة الضوابط الجوهرية الواردة في النص قد تُرتّب بطلان الإجراء أو إهدار حجية الدليل المترتب عليه بحسب وقائع كل قضية.',
    '',
    '3) كيفية التمسك بها في المذكرات واللوائح الاعتراضية:',
    `يُذكر رقم المادة (${articleNumber}) من ${statuteName} مقترناً بالواقعة الثابتة في محضر الضبط أو صك الحكم، مع بيان وجه المخالفة وأثرها المباشر في نتيجة الحكم، ثم صياغة طلب ختامي جازم (شكلي أو موضوعي).`,
    '',
    'تنبيه: هذا الشرح استرشادي مبني على نص المادة المعروض فقط، ولا يغني عن استشارة محامٍ مرخص.',
  ].join('\n');
}

/**
 * توليد رد استشاري تفاعلي مرتبط حرفياً بسياق الصك النشط وصفة المستخدم داخل المتصفح
 */
export function buildDeedAwareChatReply(params: {
  query: string;
  roleId: string;
  userPartyRole: UserPartyRole;
  deedContext?: ActiveDeedChatContext | null;
  analysis?: AnalysisResult | null;
}): string {
  const { query, roleId, userPartyRole, deedContext, analysis } = params;
  const roleLabel = getUserPartyRoleLabel(userPartyRole);

  if (deedContext) {
    const deedNum =
      deedContext.deedNumber && deedContext.deedNumber !== M ? deedContext.deedNumber : M;
    const court = deedContext.courtName && deedContext.courtName !== M ? deedContext.courtName : M;
    const verdict =
      deedContext.verbatimVerdict && deedContext.verbatimVerdict !== M
        ? deedContext.verbatimVerdict
        : M;
    const deadlineStatus = deedContext.deadlineStatusLabel || M;

    const baseAdvisorAnswer = generateIntelligentJudicialAdvisorReply(query, roleId, {
      summary: deedContext.deedFullText?.slice(0, 800),
      caseNumber: deedContext.caseNumber || deedContext.deedNumber,
      isUrgent: deedContext.structuredAnalysis?.فحص_مدد_الاعتراض?.isUrgent,
    });

    const roleDirective =
      userPartyRole === 'plaintiff'
        ? 'التوجيه المخصص لصالحك بصفتك (المدّعي): التركيز على تثبيت الحق المحكوم به وتنفيذه، أو الاعتراض/الالتماس النظامي على ما رُفض من طلباتك وفق وقائع الصك فقط.'
        : userPartyRole === 'defendant'
          ? 'التوجيه المخصص لصالحك بصفتك (المدّعى عليه): التركيز على أوجه القصور في التسبيب، والدفوع الشكلية والموضوعية، ومواعيد الاعتراض أو التماس إعادة النظر وطلب وقف التنفيذ وفق وقائع الصك فقط.'
          : 'التحليل العام المتوازن للطرفين وفق وقائع الصك المرفق دون اختلاق.';

    const headerLines = [
      `بناءً على سياق الصك النشط حالياً (${deedNum !== M ? `صك رقم: ${deedNum}` : 'الصك المرفق'}${court !== M ? ` — ${court}` : ''}) وبصفتك المختارة: «${roleLabel}»:`,
      roleDirective,
      deadlineStatus !== M ? `• حالة المدة النظامية: ${deadlineStatus}` : '',
      verdict !== M
        ? `• المنطوق المرجعي في الصك: "${verdict.slice(0, 320)}${verdict.length > 320 ? '...' : ''}"`
        : '',
      '',
      '────────────────────────',
      '',
      baseAdvisorAnswer,
    ].filter((line) => line !== '');

    return headerLines.join('\n');
  }

  return generateIntelligentJudicialAdvisorReply(
    query,
    roleId,
    analysis
      ? {
          summary: analysis.caseSummary,
          caseNumber: analysis.caseNumber,
          parties: analysis.parties,
          proceduralLegality: analysis.proceduralLegality,
          charges: analysis.chargesAndStatutes,
          evidence: analysis.evidenceEvaluationUnderSaudiEvidenceLaw,
          discrepancies: analysis.testimonyComparison,
          isUrgent: analysis.detailedDeed?.appealDeadline?.isUrgent,
        }
      : undefined
  );
}

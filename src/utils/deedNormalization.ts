import {
  AnalysisResult,
  DetailedDeedAnalysis,
  PostDeadlineAdvisory,
  PrioritizedRecommendation,
} from '../types/legal';
import {
  DeadlineEvaluationResult,
  evaluateSaudiAppealDeadline,
  MISSING_DATA_PLACEHOLDER,
  SEVEN_RECONSIDERATION_GROUNDS,
} from './saudiDeadlineChecker';

function isPlainObject(value: unknown): value is Record<string, any> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/**
 * ينظف السلسلة النصية ويعيد النص البديل النظامي إذا كانت فارغة أو غير مذكورة
 */
export function normalizeTextField(value: unknown, fallback = MISSING_DATA_PLACEHOLDER): string {
  if (value === null || value === undefined) return fallback;
  if (typeof value === 'object') {
    try {
      const serialized = JSON.stringify(value);
      return serialized && serialized !== '{}' && serialized !== '[]' ? serialized : fallback;
    } catch {
      return fallback;
    }
  }
  const s = String(value).trim();
  if (!s || s === 'غير مذكورة في الصك' || s === 'غير مذكور' || s === 'null' || s === 'undefined') {
    return fallback;
  }
  return s;
}

/**
 * يحوّل أي قيمة (مصفوفة، نص متعدد الأسطر، نص مفرد، أو فارغة) إلى مصفوفة نصوص آمنة
 */
export function normalizeStringArray(
  value: unknown,
  options?: { fallbackItems?: string[]; allowEmpty?: boolean }
): string[] {
  const allowEmpty = options?.allowEmpty ?? false;
  const fallbackItems = options?.fallbackItems ?? [MISSING_DATA_PLACEHOLDER];

  let items: string[] = [];

  if (Array.isArray(value)) {
    items = value
      .map((item) => {
        if (item === null || item === undefined) return '';
        if (typeof item === 'string') return item.trim();
        if (typeof item === 'number' || typeof item === 'boolean') return String(item);
        if (isPlainObject(item)) {
          const joined = Object.values(item)
            .filter((v) => v !== null && v !== undefined && String(v).trim() !== '')
            .map((v) => String(v).trim())
            .join(' — ');
          return joined;
        }
        return String(item).trim();
      })
      .filter(Boolean);
  } else if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed) {
      const lines = trimmed
        .split(/\r?\n|•|؛/)
        .map((s) => s.replace(/^[-*\d.)\s]+/, '').trim())
        .filter(Boolean);
      items = lines.length > 0 ? lines : [trimmed];
    }
  }

  if (items.length === 0) {
    return allowEmpty ? [] : fallbackItems;
  }
  return items;
}

/**
 * يستخرج أول كائن JSON متوازن الأقواس مع احترام السلاسل النصية وعلامات الهروب
 */
function extractBalancedJsonSlice(source: string): string | null {
  const startObj = source.indexOf('{');
  const startArr = source.indexOf('[');

  let startIdx = -1;
  let openChar = '{';
  let closeChar = '}';

  if (startObj !== -1 && (startArr === -1 || startObj < startArr)) {
    startIdx = startObj;
    openChar = '{';
    closeChar = '}';
  } else if (startArr !== -1) {
    startIdx = startArr;
    openChar = '[';
    closeChar = ']';
  }

  if (startIdx === -1) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = startIdx; i < source.length; i++) {
    const ch = source[i];

    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
    } else if (ch === openChar) {
      depth++;
    } else if (ch === closeChar) {
      depth--;
      if (depth === 0) {
        return source.slice(startIdx, i + 1);
      }
    }
  }

  // في حال انقطاع الاستجابة قبل إغلاق الأقواس، نعيد المقطع من البداية لمحاولة إصلاحه لاحقاً
  return source.slice(startIdx);
}

/**
 * يحاول تنظيف وإصلاح أخطاء JSON الشائعة في ردود النماذج (فواصل زائدة، أسطر غير مهربة، أو أقواس ناقصة)
 */
function repairCommonJsonIssues(input: string): string {
  // إزالة الفواصل الزائدة قبل } أو ]
  let fixed = input.replace(/,\s*([}\]])/g, '$1');

  // تهريب أحرف التحكم (السطر الجديد أو Tab) داخل السلاسل النصية فقط
  let out = '';
  let inString = false;
  let escaped = false;
  const stack: string[] = [];

  for (let i = 0; i < fixed.length; i++) {
    const ch = fixed[i];
    if (inString) {
      if (escaped) {
        out += ch;
        escaped = false;
      } else if (ch === '\\') {
        out += ch;
        escaped = true;
      } else if (ch === '"') {
        out += ch;
        inString = false;
      } else if (ch === '\n') {
        out += '\\n';
      } else if (ch === '\r') {
        out += '\\r';
      } else if (ch === '\t') {
        out += '\\t';
      } else {
        out += ch;
      }
    } else {
      if (ch === '"') {
        inString = true;
        out += ch;
      } else if (ch === '{') {
        stack.push('}');
        out += ch;
      } else if (ch === '[') {
        stack.push(']');
        out += ch;
      } else if (ch === '}' || ch === ']') {
        if (stack.length > 0 && stack[stack.length - 1] === ch) {
          stack.pop();
        }
        out += ch;
      } else {
        out += ch;
      }
    }
  }

  // إغلاق أي سلسلة نصية مقطوعة أو أقواس مفتوحة نتيجة بلوغ حد المخرجات
  if (inString) {
    out += '"';
  }
  out = out.replace(/,\s*$/, '');
  while (stack.length > 0) {
    out += stack.pop();
  }

  return out.replace(/,\s*([}\]])/g, '$1');
}

function unwrapJsonCandidate(parsed: unknown): Record<string, any> | null {
  if (Array.isArray(parsed)) {
    const firstObj = parsed.find((item) => isPlainObject(item));
    return firstObj ? unwrapJsonCandidate(firstObj) : null;
  }
  if (!isPlainObject(parsed)) {
    return null;
  }

  // فك الأغلفة الشائعة إذا أعاد النموذج الكائن ملفوفاً داخل مفتاح واحد
  const wrapperKeys = ['result', 'data', 'analysis', 'deed', 'تحليل_الصك', 'صك_الحكم'];
  const keys = Object.keys(parsed);
  if (keys.length === 1 && wrapperKeys.includes(keys[0]) && isPlainObject(parsed[keys[0]])) {
    return parsed[keys[0]];
  }

  return parsed;
}

/**
 * تحليل واستخراج كائن JSON بأمان من أي نص (حتى لو كان محاطاً بـ ```json أو نص إضافي أو مقطوعاً جزئياً)
 */
export function safeExtractJsonObject(rawInput: unknown): Record<string, any> | null {
  if (isPlainObject(rawInput) || Array.isArray(rawInput)) {
    return unwrapJsonCandidate(rawInput);
  }
  if (typeof rawInput !== 'string') return null;

  const trimmed = rawInput.replace(/^\uFEFF/, '').trim();
  if (!trimmed) return null;

  const candidates: string[] = [trimmed];

  // 1. استخراج جميع المقاطع المحصورة داخل كتل ```json ... ``` أو ``` ... ```
  const fenceRegex = /```(?:json|JSON)?\s*([\s\S]*?)```/g;
  let fenceMatch: RegExpExecArray | null;
  while ((fenceMatch = fenceRegex.exec(trimmed)) !== null) {
    if (fenceMatch[1] && fenceMatch[1].trim()) {
      candidates.push(fenceMatch[1].trim());
    }
  }

  // 2. إزالة أسطر ``` في البداية أو النهاية في حال لم يُغلق الوسم
  const strippedFences = trimmed
    .replace(/^```(?:json|JSON)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  if (strippedFences && strippedFences !== trimmed) {
    candidates.push(strippedFences);
  }

  // 3. استخراج أول كائن متوازن الأقواس من النص الكامل أو بعد إزالة الأوسمة
  const balancedFromFull = extractBalancedJsonSlice(trimmed);
  if (balancedFromFull) candidates.push(balancedFromFull);

  const balancedFromStripped = extractBalancedJsonSlice(strippedFences);
  if (balancedFromStripped && balancedFromStripped !== balancedFromFull) {
    candidates.push(balancedFromStripped);
  }

  // محاولة القراءة المباشرة أولاً ثم القراءة بعد الإصلاح الآمن
  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate);
      const unwrapped = unwrapJsonCandidate(parsed);
      if (unwrapped) return unwrapped;
    } catch {
      // المتابعة لمحاولة الإصلاح
    }
  }

  for (const candidate of candidates) {
    try {
      const repaired = repairCommonJsonIssues(candidate);
      const parsed = JSON.parse(repaired);
      const unwrapped = unwrapJsonCandidate(parsed);
      if (unwrapped) return unwrapped;
    } catch {
      // المتابعة للمرشح التالي
    }
  }

  return null;
}

/**
 * يبني كائن PostDeadlineAdvisory مكتمل وآمن من أي بنية (سواءً عربية خام من النموذج أو موحدة)
 */
export function normalizePostDeadlineAdvisory(
  rawAdvisory: any,
  deadlineCheck: DeadlineEvaluationResult,
  options?: {
    petitionFallbackReason?: string;
    isCriminal?: boolean;
    standingExceeded?: boolean;
    userPartyRole?: 'plaintiff' | 'defendant' | 'unspecified';
  }
): PostDeadlineAdvisory {
  const src = isPlainObject(rawAdvisory) ? rawAdvisory : {};
  const isCriminal = Boolean(options?.isCriminal);

  // دعم الصيغتين: الصيغة الموحدة (reconsiderationPetition) والصيغة العربية الخام (التماس_اعادة_النظر_تفصيلي)
  const rawRecons = isPlainObject(src.reconsiderationPetition)
    ? src.reconsiderationPetition
    : isPlainObject(src['التماس_اعادة_النظر_تفصيلي'])
    ? src['التماس_اعادة_النظر_تفصيلي']
    : {};

  const rawGrounds = Array.isArray(rawRecons.sevenGroundsCheck)
    ? rawRecons.sevenGroundsCheck
    : Array.isArray(rawRecons['فحص_الحالات_السبع'])
    ? rawRecons['فحص_الحالات_السبع']
    : [];

  const normalizedSevenGrounds =
    rawGrounds.length >= 7
      ? rawGrounds.slice(0, 7).map((item: any, idx: number) => {
          const g = isPlainObject(item) ? item : {};
          const fallbackGround = SEVEN_RECONSIDERATION_GROUNDS[idx];
          return {
            groundCode: String(g.groundCode || fallbackGround?.code || idx + 1),
            groundTitle: String(g.groundTitle || g['الحالة'] || fallbackGround?.title || ''),
            applicability: String(
              g.applicability || g['الانطباق'] || 'غير ظاهر في نص الصك'
            ),
            note: String(
              g.note || g['التفصيل'] || fallbackGround?.statutoryText || ''
            ),
          };
        })
      : SEVEN_RECONSIDERATION_GROUNDS.map((fallbackGround, idx) => {
          const g = isPlainObject(rawGrounds[idx]) ? rawGrounds[idx] : {};
          return {
            groundCode: fallbackGround.code,
            groundTitle: String(g.groundTitle || g['الحالة'] || fallbackGround.title),
            applicability: String(
              g.applicability || g['الانطباق'] || 'يتطلب تحققاً من مستندات الدعوى'
            ),
            note: String(g.note || g['التفصيل'] || fallbackGround.statutoryText),
          };
        });

  const rawCassation = isPlainObject(src.supremeCourtCassation)
    ? src.supremeCourtCassation
    : isPlainObject(src['طلب_النقض_المحكمة_العليا'])
    ? src['طلب_النقض_المحكمة_العليا']
    : {};

  const rawCorrection = isPlainObject(src.correctionOrIndependentClaim)
    ? src.correctionOrIndependentClaim
    : isPlainObject(src['التصحيح_والتفسير_والدعوى_المستقلة'])
    ? src['التصحيح_والتفسير_والدعوى_المستقلة']
    : {};

  const rawEnforcement = isPlainObject(src.enforcementSettlementPath)
    ? src.enforcementSettlementPath
    : isPlainObject(src['التسوية_والصلح_التنفيذي'])
    ? src['التسوية_والصلح_التنفيذي']
    : {};

  const defaultEnforcementSolutions =
    options?.userPartyRole === 'plaintiff'
      ? [
          'تقديم طلب تنفيذ السند التنفيذي عبر بوابة ناجز (محكمة التنفيذ) إذا كان الحكم قطعياً وصادراً لصالحك.',
          'توثيق أي اتفاق سداد أو تسوية ودية عبر منصة تراضي (وزارة العدل) لاكتساب صفة السند التنفيذي.',
          'متابعة قرارات المادة (46) من نظام التنفيذ أو طلب التصحيح/التفسير إن وُجد لبس يعيق التنفيذ.',
        ]
      : [
          'التقدم عبر بوابة ناجز (التنفيذ) بطلب مهلة سداد أو جدولة وتقسيط المبلغ المحكوم به.',
          'طلب جلسة صلح إلكترونية وتوثيق اتفاق تسوية عبر منصة تراضي لإنهاء النزاع التنفيذي بالتراضي.',
          'رفع منازعة تنفيذية إذا وُجد إشكال في السند التنفيذي أو الوفاء الجزئي قبل التنفيذ.',
        ];

  const practicalSolutions = normalizeStringArray(
    rawEnforcement.practicalSolutions ?? rawEnforcement['الحلول_العملية'],
    {
      fallbackItems: defaultEnforcementSolutions,
    }
  );

  return {
    isTriggered: Boolean(
      src.isTriggered ||
        deadlineCheck.shouldShowPostDeadlineAdvisory ||
        options?.standingExceeded
    ),
    triggerReason: String(src.triggerReason || deadlineCheck.statusDetail || ''),
    reconsiderationPetition: {
      statutoryReference: String(
        rawRecons.statutoryReference ||
          (isCriminal
            ? 'المادة (204) من نظام الإجراءات الجزائية والمادة (200) من نظام المرافعات الشرعية'
            : 'المادة (200) من نظام المرافعات الشرعية / المادة (204) من نظام الإجراءات الجزائية')
      ),
      deadlineRule: String(
        rawRecons.deadlineRule ||
          'المهلة النظامية لالتماس إعادة النظر هي (30) يوماً تبدأ من تاريخ علم الملتمس بتحقق السبب.'
      ),
      overallAssessment: String(
        rawRecons.overallAssessment ||
          rawRecons['التقييم_العام'] ||
          options?.petitionFallbackReason ||
          'يُبحث توافر إحدى الحالات السبع الحصرية المنصوص عليها في المادة (200) من نظام المرافعات الشرعية أو المادة (204) من نظام الإجراءات الجزائية.'
      ),
      sevenGroundsCheck: normalizedSevenGrounds,
    },
    supremeCourtCassation: {
      statutoryReference: String(
        rawCassation.statutoryReference ||
          (isCriminal
            ? 'المادة (198) من نظام الإجراءات الجزائية والمادة (193) من نظام المرافعات الشرعية'
            : 'المادة (193) من نظام المرافعات الشرعية / المادة (198) من نظام الإجراءات الجزائية')
      ),
      isApplicable: String(
        rawCassation.isApplicable ||
          rawCassation['مدى_الانطباق'] ||
          (deadlineCheck.isSupremeCourtFinal
            ? 'غير جائز (استُنفد النقض أمام المحكمة العليا)'
            : deadlineCheck.isAppellateDeed
            ? 'قابل للفحص خلال المهلة النظامية أمام المحكمة العليا'
            : 'يشترط صدور حكم من محكمة الاستئناف أولاً')
      ),
      conditionsAnalysis: String(
        rawCassation.conditionsAnalysis ||
          rawCassation['تحليل_الشروط'] ||
          'يشترط لقبول النقض توافر إحدى حالات المادة (193): مخالفة أحكام الشريعة الإسلامية أو الأنظمة، أو صدور الحكم من محكمة غير مختصة أو غير مشكلة تشكيلاً صحيحاً، أو الخطأ في تكييف الواقعة أو وصفها.'
      ),
      deadlineNote: String(
        rawCassation.deadlineNote ||
          'المهلة النظامية لطلب النقض (30) يوماً للأحكام العادية و(15) يوماً للأحكام المستعجلة من تاريخ تسليم نسخة حكم الاستئناف (المادة 194 مرافعات شرعية).'
      ),
    },
    correctionOrIndependentClaim: {
      statutoryReference: String(
        rawCorrection.statutoryReference || 'المواد (171 - 173) من نظام المرافعات الشرعية'
      ),
      applicablePath: String(
        rawCorrection.applicablePath ||
          rawCorrection['المسار_المناسب'] ||
          'طلب تصحيح خطأ مادي (م 171) / تفسير غموض في المنطوق (م 172) / دعوى مستقلة لحق مستجد (م 173)'
      ),
      guidance: String(
        rawCorrection.guidance ||
          rawCorrection['التوضيح'] ||
          'يُتاح التقدم للدائرة مصدرة الحكم لتصحيح الأخطاء الكتابية أو الحسابية البحتة أو تفسير أي غموض في المنطوق، كما يحق رفع دعوى مستقلة للمطالبة بحقوق أو تعويضات مستجدة لاحقة للحكم لم يشملها المنطوق.'
      ),
    },
    enforcementSettlementPath: {
      statutoryReference: String(
        rawEnforcement.statutoryReference ||
          'نظام التنفيذ السعودي (المادة 46) ومنصة تراضي (وزارة العدل)'
      ),
      practicalSolutions,
      riskMitigationNote: String(
        rawEnforcement.riskMitigationNote ||
          rawEnforcement['تنبيه_التنفيذ'] ||
          (options?.userPartyRole === 'plaintiff'
            ? 'يُنصح بالتحقق من تذييل الصك بالصيغة التنفيذية عبر بوابة ناجز قبل رفع طلب التنفيذ، أو توثيق أي تسوية ودية عبر منصة تراضي لضمان حفظ الحق.'
            : 'التحرك النظامي المبكر بطلب الصلح أو الجدولة خلال مهلة التبليغ بأمر التنفيذ (5 أيام) يجنّب المحكوم ضده تطبيق قرارات المادة (46) كإيقاف الخدمات الحكومية أو الحجز على الحسابات البنكية.')
      ),
    },
  };
}

function normalizePriority(val: unknown): PrioritizedRecommendation['priority'] {
  const s = String(val || '').trim();
  if (s.includes('قصوى') || s.includes('عاجل')) return 'قصوى';
  if (s.includes('متوسط') || s.includes('عاد')) return 'متوسطة';
  return 'عالية';
}

export function normalizePrioritizedRecommendations(
  rawRecs: unknown,
  deadlineCheck: DeadlineEvaluationResult,
  fallbackText = MISSING_DATA_PLACEHOLDER
): PrioritizedRecommendation[] {
  const isFinal =
    deadlineCheck.isDeadlineExceeded ||
    deadlineCheck.isFinalByText ||
    deadlineCheck.isSupremeCourtFinal;

  if (Array.isArray(rawRecs) && rawRecs.length > 0) {
    const mapped = rawRecs
      .map((item: any): PrioritizedRecommendation | null => {
        if (typeof item === 'string' && item.trim()) {
          return {
            priority: 'عالية',
            stepTitle: item.trim(),
            actionDetails: item.trim(),
            statutoryBasis: 'الأنظمة العدلية السعودية',
          };
        }
        if (!isPlainObject(item)) return null;
        const stepTitle = String(item.stepTitle || item['الخطوة'] || '').trim();
        const actionDetails = String(item.actionDetails || item['التفاصيل'] || '').trim();
        if (!stepTitle && !actionDetails) return null;
        return {
          priority: normalizePriority(item.priority || item['الاولوية']),
          stepTitle: stepTitle || 'إجراء نظامي مقترح',
          actionDetails: actionDetails || fallbackText,
          statutoryBasis: String(
            item.statutoryBasis || item['السند_النظامي'] || 'الأنظمة العدلية السعودية'
          ),
        };
      })
      .filter((x): x is PrioritizedRecommendation => Boolean(x));

    // إذا كان الحكم مكتسباً للقطعية أو نهائياً، استبعد أي توصية متناقضة تفترض أنه ضبط جلسة أو توصي بالاستئناف العادي
    const aligned = isFinal
      ? mapped.filter((rec) => {
          const txt = `${rec.stepTitle} ${rec.actionDetails}`;
          const contradictsFinality =
            /(?:تقديم|رفع|قيد|تقييد|إعداد)\s+(?:لائحة\s+)?(?:استئناف|اعتراض\s+بالاستئناف)|قبل\s+إقفال\s+باب\s+المرافعة|انتظار\s+صدور\s+الحكم|مجرد\s+ضبط\s+جلسة|لم\s+يكتسب\s+القطعية/u.test(
              txt
            ) &&
            !/التماس|النقض|غير\s+جائز|لا\s+يقبل\s+الاستئناف|بعد\s+القطعية/u.test(txt);
          return !contradictsFinality;
        })
      : mapped;

    if (aligned.length > 0) return aligned;
  }

  return [
    {
      priority: 'قصوى',
      stepTitle: isFinal
        ? 'الحكم مكتسب للقطعية / نهائي — اعتماد المسارات التنفيذية أو الاستثنائية النظامية فقط'
        : 'التحقق من المهلة النظامية للاعتراض عبر ناجز وإعداد الإجراء المناسب',
      actionDetails: deadlineCheck.statusDetail,
      statutoryBasis: deadlineCheck.statutoryBasis,
    },
  ];
}

function normalizeDeedPartyRole(val: unknown): 'plaintiff' | 'defendant' | 'unspecified' {
  const s = String(val || '').trim().toLowerCase();
  if (s === 'plaintiff' || s === 'المدعي' || s === 'المدّعي') return 'plaintiff';
  if (s === 'defendant' || s === 'المدعى عليه' || s === 'المدّعى عليه') return 'defendant';
  return 'unspecified';
}

/**
 * يوحّد ويضمن سلامة مخرجات «تحليل صك الحكم» (/api/analyze-judgment-deed)
 * بحيث لا يتعطل أي قسم من أقسام التقرير أو المدد أو الملاحظات المستقلة أو صياغة المذكرات حتى لو كانت بعض الحقول ناقصة.
 */
export function normalizeHighAccuracyDeedResult(
  raw: unknown,
  options?: { fallbackText?: string; userPartyRole?: 'plaintiff' | 'defendant' | 'unspecified' }
): any {
  const fallbackText = options?.fallbackText || MISSING_DATA_PLACEHOLDER;
  const parsed = isPlainObject(raw) ? raw : {};
  const resolvedRole = normalizeDeedPartyRole(
    options?.userPartyRole ?? parsed['صفة_المستخدم'] ?? parsed['userPartyRole']
  );

  const caseInfo = isPlainObject(parsed['بيانات_القضية']) ? parsed['بيانات_القضية'] : {};
  const partiesInfo = isPlainObject(parsed['الاطراف']) ? parsed['الاطراف'] : {};
  const penaltiesInfo = isPlainObject(parsed['العقوبات']) ? parsed['العقوبات'] : {};
  const petitionInfo = isPlainObject(parsed['التماس_اعادة_النظر'])
    ? parsed['التماس_اعادة_النظر']
    : {};
  const qualificationInfo = isPlainObject(parsed['التكييف_الشرعي_والنظامي'])
    ? parsed['التكييف_الشرعي_والنظامي']
    : {};
  const reasoningInfo = isPlainObject(parsed['تحليل_التسبيب_القضائي'])
    ? parsed['تحليل_التسبيب_القضائي']
    : {};
  const standingInfo = isPlainObject(parsed['الموقف_النظامي_الراهن'])
    ? parsed['الموقف_النظامي_الراهن']
    : {};
  const postDeadlineInfo = isPlainObject(parsed['ملاحظات_بعد_فوات_المدة'])
    ? parsed['ملاحظات_بعد_فوات_المدة']
    : {};

  const cleanVal = (val: unknown): string => normalizeTextField(val, fallbackText);

  const weaknessList = normalizeStringArray(reasoningInfo['نقاط_الضعف_والثغرات'], {
    allowEmpty: true,
  });

  const accuracyNotes = normalizeStringArray(parsed['تنبيهات_الدقة'], {
    allowEmpty: true,
  });

  const existingDeadline = isPlainObject(parsed['فحص_مدد_الاعتراض'])
    ? (parsed['فحص_مدد_الاعتراض'] as Partial<DeadlineEvaluationResult>)
    : null;

  const deadlineCheck: DeadlineEvaluationResult =
    existingDeadline &&
    typeof existingDeadline.daysAllowed === 'number' &&
    typeof existingDeadline.statusLabel === 'string' &&
    typeof existingDeadline.todayGregorian === 'string'
      ? ({
          todayGregorian: existingDeadline.todayGregorian,
          todayHijri: existingDeadline.todayHijri || '',
          parsedDeedDateGregorian: existingDeadline.parsedDeedDateGregorian ?? null,
          sourceDateLabel: existingDeadline.sourceDateLabel || fallbackText,
          daysAllowed: existingDeadline.daysAllowed,
          isUrgent: Boolean(existingDeadline.isUrgent),
          daysElapsed:
            typeof existingDeadline.daysElapsed === 'number'
              ? existingDeadline.daysElapsed
              : null,
          daysRemaining:
            typeof existingDeadline.daysRemaining === 'number'
              ? existingDeadline.daysRemaining
              : null,
          isDeadlineExceeded: Boolean(existingDeadline.isDeadlineExceeded),
          isFinalByText: Boolean(existingDeadline.isFinalByText),
          isSupremeCourtFinal: Boolean(existingDeadline.isSupremeCourtFinal),
          isAppellateDeed: Boolean(existingDeadline.isAppellateDeed),
          hasProceduralGaps: Boolean(existingDeadline.hasProceduralGaps),
          shouldShowPostDeadlineAdvisory: Boolean(
            existingDeadline.shouldShowPostDeadlineAdvisory
          ),
          statusCode: existingDeadline.statusCode || 'unknown_date',
          statusLabel: existingDeadline.statusLabel,
          statusDetail: existingDeadline.statusDetail || '',
          statutoryBasis:
            existingDeadline.statutoryBasis ||
            'المادة (187) من نظام المرافعات الشرعية (30 يوماً للأحكام العادية و10 أيام للمستعجلة)',
        } as DeadlineEvaluationResult)
      : evaluateSaudiAppealDeadline({
          hijriDate: caseInfo['تاريخ_الصك_هجري'],
          gregorianDate: caseInfo['تاريخ_الصك_ميلادي'],
          receiptDate: caseInfo['تاريخ_استلام_النسخة'],
          explicitFinalFlag: typeof parsed['هل_الحكم_نهائي'] === 'string' ? parsed['هل_الحكم_نهائي'] : '',
          finalityText: [
            parsed['هل_الحكم_نهائي'],
            parsed['الصفة_النهائية'],
            parsed['حالة_الصيغة_التنفيذية'],
            parsed['الاستئناف_والنقض'],
            parsed['اسباب_الاستئناف_واثره'],
            standingInfo['الحالة'],
            standingInfo['ملخص_الموقف'],
          ]
            .filter((v) => typeof v === 'string' && v.trim())
            .join(' '),
          verdictText: typeof parsed['منطوق_الحكم_حرفيا'] === 'string' ? parsed['منطوق_الحكم_حرفيا'] : '',
          courtName: `${caseInfo['المحكمة'] || ''} ${caseInfo['الدائرة'] || ''} ${
            caseInfo['نوع_القضية'] || ''
          }`,
          isUrgent:
            String(caseInfo['نوع_القضية'] || '').includes('مستعجل') ||
            String(standingInfo['نوع_المدة'] || '').includes('10'),
          circuitType: caseInfo['نوع_القضية'],
          hasProceduralGaps: weaknessList.length > 0 || accuracyNotes.length > 0,
        });

  const isCriminal =
    String(caseInfo['نوع_القضية'] || '').includes('جزائي') ||
    String(caseInfo['المحكمة'] || '').includes('الجزائية');

  const postDeadlineAdvisory = normalizePostDeadlineAdvisory(postDeadlineInfo, deadlineCheck, {
    petitionFallbackReason: typeof petitionInfo['السبب'] === 'string' ? petitionInfo['السبب'] : undefined,
    isCriminal,
    standingExceeded: Boolean(standingInfo['هل_تجاوز_المدة']),
    userPartyRole: resolvedRole,
  });

  const prioritizedRecommendations = normalizePrioritizedRecommendations(
    parsed['التوصيات_العملية_بالاولوية'],
    deadlineCheck,
    fallbackText
  );

  return {
    صفة_المستخدم: resolvedRole,
    بيانات_القضية: {
      رقم_الصك: cleanVal(caseInfo['رقم_الصك']),
      رقم_القضية: cleanVal(caseInfo['رقم_القضية']),
      المحكمة: cleanVal(caseInfo['المحكمة']),
      الدائرة: cleanVal(caseInfo['الدائرة']),
      تاريخ_الصك_هجري: cleanVal(caseInfo['تاريخ_الصك_هجري']),
      تاريخ_الصك_ميلادي: cleanVal(caseInfo['تاريخ_الصك_ميلادي']),
      تاريخ_استلام_النسخة: cleanVal(caseInfo['تاريخ_استلام_النسخة']),
      نوع_القضية: cleanVal(caseInfo['نوع_القضية']),
    },
    الاطراف: {
      المدعي: cleanVal(partiesInfo['المدعي']),
      المدعى_عليه: cleanVal(partiesInfo['المدعى_عليه']),
      رقم_هوية_المدعى_عليه: cleanVal(partiesInfo['رقم_هوية_المدعى_عليه']),
      الجنسية: cleanVal(partiesInfo['الجنسية']),
    },
    الوقائع: cleanVal(parsed['الوقائع']),
    التهمة_والمادة_النظامية: cleanVal(parsed['التهمة_والمادة_النظامية']),
    ملخص_الحكم_الابتدائي: cleanVal(parsed['ملخص_الحكم_الابتدائي']),
    اسباب_الاستئناف_واثره: cleanVal(parsed['اسباب_الاستئناف_واثره']),
    حالة_الصيغة_التنفيذية: cleanVal(parsed['حالة_الصيغة_التنفيذية']),
    نقاط_الغموض_والتباين: normalizeStringArray(parsed['نقاط_الغموض_والتباين'], {
      allowEmpty: true,
    }),
    التكييف_الشرعي_والنظامي: {
      طبيعة_النزاع: cleanVal(qualificationInfo['طبيعة_النزاع'] || caseInfo['نوع_القضية']),
      الاساس_الشرعي_والنظامي: cleanVal(
        qualificationInfo['الاساس_الشرعي_والنظامي'] || parsed['التهمة_والمادة_النظامية']
      ),
      المواد_المذكورة_في_الصك: normalizeStringArray(
        qualificationInfo['المواد_المذكورة_في_الصك'],
        { fallbackItems: [fallbackText] }
      ),
    },
    الادلة: normalizeStringArray(parsed['الادلة'], { fallbackItems: [fallbackText] }),
    منطوق_الحكم_حرفيا: cleanVal(parsed['منطوق_الحكم_حرفيا']),
    تحليل_التسبيب_القضائي: {
      سلامة_الاستدلال_بالمواد: cleanVal(reasoningInfo['سلامة_الاستدلال_بالمواد']),
      تقييم_تقارير_الخبرة: cleanVal(reasoningInfo['تقييم_تقارير_الخبرة']),
      نقاط_القوة_في_الحيثيات: normalizeStringArray(reasoningInfo['نقاط_القوة_في_الحيثيات'], {
        fallbackItems: ['تحديد المحكمة والدائرة والوقائع الأساسية وفق تسبيب الدائرة.'],
      }),
      نقاط_الضعف_والثغرات: weaknessList,
    },
    العقوبات: {
      السجن: cleanVal(penaltiesInfo['السجن']),
      الغرامة: cleanVal(penaltiesInfo['الغرامة']),
      المنع_من_السفر: cleanVal(penaltiesInfo['المنع_من_السفر']),
      المصادرة: cleanVal(penaltiesInfo['المصادرة']),
      اشياء_اخرى: cleanVal(penaltiesInfo['اشياء_اخرى']),
    },
    الموقف_النظامي_الراهن: {
      الحالة: deadlineCheck.statusLabel,
      نوع_المدة: deadlineCheck.isUrgent ? 'حكم مستعجل (10 أيام)' : 'حكم عادي (30 يوماً)',
      هل_تجاوز_المدة: Boolean(
        deadlineCheck.isDeadlineExceeded ||
          deadlineCheck.isFinalByText ||
          deadlineCheck.isSupremeCourtFinal
      ),
      ملخص_الموقف: deadlineCheck.statusDetail,
    },
    فحص_مدد_الاعتراض: deadlineCheck,
    هل_الحكم_نهائي: (() => {
      const rawFinal = cleanVal(parsed['هل_الحكم_نهائي']);
      const isComputedFinal =
        deadlineCheck.isSupremeCourtFinal ||
        deadlineCheck.isFinalByText ||
        deadlineCheck.isDeadlineExceeded;
      if (
        isComputedFinal &&
        (rawFinal === fallbackText ||
          /^(?:لا|غير\s+نهائي|غير\s+قطعي|ابتدائي|حسب\s+تذييل)/u.test(rawFinal))
      ) {
        const enfRaw = String(parsed['حالة_الصيغة_التنفيذية'] || '');
        if (deadlineCheck.isSupremeCourtFinal) {
          return 'نعم — حكم نهائي بات صادر من المحكمة العليا';
        }
        if (/الصيغة\s+التنفيذية|واجب\s+(?:التنفيذ|النفاذ)/u.test(enfRaw)) {
          return 'نعم — حكم نهائي واجب التنفيذ (مذيّل بالصيغة التنفيذية)';
        }
        return `نعم — ${deadlineCheck.statusLabel}`;
      }
      return rawFinal;
    })(),
    الصفة_النهائية: (() => {
      const rawDesc = cleanVal(parsed['الصفة_النهائية']);
      const isComputedFinal =
        deadlineCheck.isSupremeCourtFinal ||
        deadlineCheck.isFinalByText ||
        deadlineCheck.isDeadlineExceeded;
      if (isComputedFinal && rawDesc === fallbackText) {
        return deadlineCheck.statusDetail;
      }
      return rawDesc;
    })(),
    الاستئناف_والنقض: cleanVal(parsed['الاستئناف_والنقض']),
    التماس_اعادة_النظر: {
      هل_يقبل_التماس: String(petitionInfo['هل_يقبل_التماس'] || 'ممكن بتوافر إحدى الحالات السبع'),
      السبب: cleanVal(petitionInfo['السبب']),
      الشروط_المطلوبة: cleanVal(petitionInfo['الشروط_المطلوبة']),
    },
    ملاحظات_بعد_فوات_المدة: postDeadlineAdvisory,
    التوصيات_العملية_بالاولوية: prioritizedRecommendations,
    تنبيهات_الدقة: accuracyNotes,
    ملخص_بسيط_للمواطن: cleanVal(parsed['ملخص_بسيط_للمواطن']),
  };
}

/**
 * يوحّد ويضمن سلامة كائن DetailedDeedAnalysis حتى لو أعاد النموذج حقولاً جزئية
 */
export function normalizeDetailedDeed(
  rawDeed: any,
  analysisFallback?: Partial<AnalysisResult>
): DetailedDeedAnalysis {
  const d = isPlainObject(rawDeed) ? rawDeed : {};
  const deedVerdict = isPlainObject(analysisFallback?.deedVerdict)
    ? analysisFallback!.deedVerdict
    : undefined;
  const rawParties = isPlainObject(d.parties) ? d.parties : {};
  const fallbackParties = Array.isArray(analysisFallback?.parties) ? analysisFallback!.parties : [];

  const rawCaseFacts = isPlainObject(d.caseFacts) ? d.caseFacts : {};
  const rawQualification = isPlainObject(d.legalQualification) ? d.legalQualification : {};
  const rawReasoning = isPlainObject(d.reasoningAndGrounds) ? d.reasoningAndGrounds : {};
  const rawAudit = isPlainObject(d.reasoningAudit) ? d.reasoningAudit : {};
  const rawVerdict = isPlainObject(d.verdict) ? d.verdict : {};
  const rawAppealDeadline = isPlainObject(d.appealDeadline) ? d.appealDeadline : {};
  const rawStanding = isPlainObject(d.currentStanding) ? d.currentStanding : {};

  const courtName = normalizeTextField(
    d.courtName || deedVerdict?.courtName || analysisFallback?.jurisdiction
  );
  const circuitName = normalizeTextField(d.circuitName || analysisFallback?.jurisdiction);
  const circuitType = String(
    d.circuitType ||
      (courtName.includes('تجارية')
        ? 'تجارية'
        : courtName.includes('جزائية')
        ? 'جزائية'
        : courtName.includes('عمالية')
        ? 'عمالية'
        : courtName.includes('أحوال')
        ? 'أحوال شخصية'
        : 'عامة')
  ) as DetailedDeedAnalysis['circuitType'];

  const pronouncedText = normalizeTextField(
    rawVerdict.pronouncedText || deedVerdict?.verdictText
  );
  const executability = normalizeTextField(
    rawVerdict.executability || deedVerdict?.legalStatus
  );

  const reasoningDefects = normalizeStringArray(rawReasoning.reasoningDefects, {
    allowEmpty: true,
  });

  const judicialGrounds = Array.isArray(rawReasoning.judicialGrounds)
    ? rawReasoning.judicialGrounds
        .map((g: any) => {
          if (typeof g === 'string' && g.trim()) {
            return {
              groundText: g.trim(),
              statuteArticle: MISSING_DATA_PLACEHOLDER,
              evaluation: 'يتطلب مراجعة نص التسبيب الأصلي',
              rebuttalForAppeal: 'مراجعة كفاية التسبيب والرد على الدفوع الجوهرية في الصك.',
            };
          }
          if (!isPlainObject(g)) return null;
          return {
            groundText: normalizeTextField(g.groundText),
            statuteArticle: normalizeTextField(g.statuteArticle),
            evaluation: String(g.evaluation || 'يتطلب مراجعة نص التسبيب الأصلي'),
            rebuttalForAppeal: String(g.rebuttalForAppeal || ''),
          };
        })
        .filter((x): x is NonNullable<typeof x> => Boolean(x))
    : (deedVerdict?.judicialGrounds || []).map((g) => ({
        groundText: String(g),
        statuteArticle: MISSING_DATA_PLACEHOLDER,
        evaluation: 'يتطلب مراجعة نص التسبيب الأصلي',
        rebuttalForAppeal: 'مراجعة كفاية التسبيب والرد على الدفوع الجوهرية في الصك.',
      }));

  const deadlineEval = evaluateSaudiAppealDeadline({
    hijriDate: d.deedDate || analysisFallback?.caseDate,
    gregorianDate: d.deedDateGregorian || analysisFallback?.caseDateGregorian,
    receiptDate: d.receiptDate,
    finalityText: `${executability} ${rawAppealDeadline.deadlineNotes || ''} ${
      rawStanding.status || ''
    }`,
    verdictText: `${pronouncedText} ${analysisFallback?.caseSummary || ''}`,
    courtName: `${courtName} ${circuitName}`,
    isUrgent: Boolean(rawAppealDeadline.isUrgent),
    circuitType,
    hasProceduralGaps:
      reasoningDefects.length > 0 ||
      (analysisFallback?.proceduralLegality?.proceduralViolations?.length || 0) > 0,
  });

  const postDeadlineAdvisory = normalizePostDeadlineAdvisory(
    d.postDeadlineAdvisory,
    deadlineEval,
    {
      isCriminal: circuitType === 'جزائية' || courtName.includes('جزائي'),
      standingExceeded: Boolean(rawStanding.isDeadlineExceeded || rawStanding.isFinal),
    }
  );

  const prioritizedRecommendations = normalizePrioritizedRecommendations(
    d.prioritizedRecommendations,
    deadlineEval
  );

  const mapPartyList = (arr: unknown, roleFilter: (role: string) => boolean) => {
    if (Array.isArray(arr) && arr.length > 0) {
      return arr
        .filter((p) => isPlainObject(p) || typeof p === 'string')
        .map((p: any) =>
          typeof p === 'string'
            ? { name: p, role: 'طرف في الدعوى' }
            : {
                name: normalizeTextField(p.name),
                role: String(p.role || 'طرف في الدعوى'),
                idNumber: p.idNumber ? String(p.idNumber) : undefined,
                nationality: p.nationality ? String(p.nationality) : undefined,
                job: p.job ? String(p.job) : undefined,
                statementsSummary: p.statementsSummary ? String(p.statementsSummary) : undefined,
              }
        );
    }
    return fallbackParties.filter((p) => roleFilter(String(p?.role || '')));
  };

  return {
    isDeed: d.isDeed !== false,
    courtName,
    courtLocation: normalizeTextField(d.courtLocation),
    circuitType,
    circuitName,
    deedNumber: normalizeTextField(d.deedNumber || analysisFallback?.caseNumber),
    deedDate: normalizeTextField(d.deedDate || analysisFallback?.caseDate),
    deedDateGregorian: normalizeTextField(
      d.deedDateGregorian || analysisFallback?.caseDateGregorian
    ),
    receiptDate: normalizeTextField(d.receiptDate),
    originalCaseNumber: normalizeTextField(d.originalCaseNumber || analysisFallback?.caseNumber),
    parties: {
      plaintiffs: mapPartyList(
        rawParties.plaintiffs,
        (r) => r.includes('مدعي') && !r.includes('عليه')
      ),
      defendants: mapPartyList(
        rawParties.defendants,
        (r) => r.includes('مدعى عليه') || r.includes('متهم')
      ),
      publicProsecutor: isPlainObject(rawParties.publicProsecutor)
        ? {
            name: normalizeTextField(rawParties.publicProsecutor.name),
            role: String(rawParties.publicProsecutor.role || 'مدعي عام'),
            idNumber: rawParties.publicProsecutor.idNumber,
          }
        : fallbackParties.find((p) => String(p?.role || '').includes('مدعي عام')),
    },
    caseFacts: {
      claimSummary: normalizeTextField(rawCaseFacts.claimSummary || analysisFallback?.caseSummary),
      responseSummary: normalizeTextField(rawCaseFacts.responseSummary),
      defensesPresented: normalizeStringArray(rawCaseFacts.defensesPresented, {
        allowEmpty: true,
      }),
    },
    legalQualification: {
      shariaBasis: normalizeTextField(rawQualification.shariaBasis),
      statutoryFramework: normalizeTextField(rawQualification.statutoryFramework),
      disputeNature: normalizeTextField(rawQualification.disputeNature || circuitType),
      explicitArticlesInDeed: normalizeStringArray(rawQualification.explicitArticlesInDeed, {
        fallbackItems: [MISSING_DATA_PLACEHOLDER],
      }),
    },
    reasoningAndGrounds: {
      judicialGrounds,
      statutoryArticlesApplied: normalizeStringArray(rawReasoning.statutoryArticlesApplied, {
        allowEmpty: true,
      }),
      reasoningDefects,
    },
    reasoningAudit: {
      statuteInferenceValidity: normalizeTextField(rawAudit.statuteInferenceValidity),
      expertReportAssessment: normalizeTextField(rawAudit.expertReportAssessment),
      strengths: normalizeStringArray(rawAudit.strengths, {
        fallbackItems: ['تحديد المحكمة والدائرة والوقائع الأساسية وفق تسبيب الدائرة.'],
      }),
      weaknesses: normalizeStringArray(rawAudit.weaknesses ?? reasoningDefects, {
        allowEmpty: true,
      }),
    },
    verdict: {
      pronouncedText,
      classification: (rawVerdict.classification ||
        (pronouncedText.includes('براءة')
          ? 'براءة'
          : pronouncedText.includes('رد')
          ? 'رد دعوى'
          : pronouncedText.includes('إدانة')
          ? 'إدانة'
          : 'إلزام مالي')) as DetailedDeedAnalysis['verdict']['classification'],
      executability,
    },
    appealDeadline: {
      daysAllowed:
        typeof rawAppealDeadline.daysAllowed === 'number'
          ? rawAppealDeadline.daysAllowed
          : deadlineEval.daysAllowed,
      verdictType: String(
        rawAppealDeadline.verdictType ||
          (deadlineEval.isUrgent ? 'حكم مستعجل' : 'حكم عادي')
      ),
      statutoryBasis: String(rawAppealDeadline.statutoryBasis || deadlineEval.statutoryBasis),
      deadlineNotes: String(rawAppealDeadline.deadlineNotes || deadlineEval.statusDetail),
      isUrgent: Boolean(rawAppealDeadline.isUrgent ?? deadlineEval.isUrgent),
    },
    currentStanding: {
      status: String(rawStanding.status || deadlineEval.statusLabel),
      isFinal: Boolean(
        rawStanding.isFinal ??
          (deadlineEval.isFinalByText ||
            deadlineEval.isDeadlineExceeded ||
            deadlineEval.isSupremeCourtFinal)
      ),
      isDeadlineExceeded: Boolean(
        rawStanding.isDeadlineExceeded ?? deadlineEval.isDeadlineExceeded
      ),
      daysAllowed:
        typeof rawStanding.daysAllowed === 'number'
          ? rawStanding.daysAllowed
          : deadlineEval.daysAllowed,
      daysElapsed:
        typeof rawStanding.daysElapsed === 'number'
          ? rawStanding.daysElapsed
          : deadlineEval.daysElapsed,
      summary: String(rawStanding.summary || deadlineEval.statusDetail),
    },
    postDeadlineAdvisory,
    prioritizedRecommendations,
    appealStrategicPoints: normalizeStringArray(d.appealStrategicPoints, {
      allowEmpty: true,
    }),
  };
}

/**
 * يوحّد ويضمن سلامة AnalysisResult بالكامل (لمسار /api/analyze)
 */
export function normalizeAnalysisResult(raw: unknown): AnalysisResult {
  const src = isPlainObject(raw) ? raw : {};
  const rawArrest = isPlainObject(src.arrestDetails) ? src.arrestDetails : {};
  const rawProc = isPlainObject(src.proceduralLegality) ? src.proceduralLegality : {};
  const rawEvid = isPlainObject(src.evidenceEvaluationUnderSaudiEvidenceLaw)
    ? src.evidenceEvaluationUnderSaudiEvidenceLaw
    : {};
  const rawDefense = isPlainObject(src.defenseStrategy) ? src.defenseStrategy : {};

  const parties = Array.isArray(src.parties)
    ? src.parties
        .filter((p) => isPlainObject(p))
        .map((p: any) => ({
          name: normalizeTextField(p.name),
          role: String(p.role || 'طرف في الدعوى'),
          idNumber: p.idNumber ? String(p.idNumber) : undefined,
          nationality: p.nationality ? String(p.nationality) : undefined,
          job: p.job ? String(p.job) : undefined,
          statementsSummary: p.statementsSummary ? String(p.statementsSummary) : undefined,
        }))
    : [];

  const proceduralViolations = Array.isArray(rawProc.proceduralViolations)
    ? rawProc.proceduralViolations
        .filter((v) => isPlainObject(v) || typeof v === 'string')
        .map((v: any) =>
          typeof v === 'string'
            ? {
                violation: v,
                articleReference: MISSING_DATA_PLACEHOLDER,
                legalImpact: 'يستوجب الفحص النظامي',
              }
            : {
                violation: String(v.violation || MISSING_DATA_PLACEHOLDER),
                articleReference: String(v.articleReference || MISSING_DATA_PLACEHOLDER),
                legalImpact: String(v.legalImpact || v.impact || 'يستوجب الفحص النظامي'),
              }
        )
    : [];

  const mapDefenses = (arr: unknown) =>
    Array.isArray(arr)
      ? arr
          .filter((item) => isPlainObject(item) || typeof item === 'string')
          .map((item: any) =>
            typeof item === 'string'
              ? {
                  defense: item,
                  legalGround: MISSING_DATA_PLACEHOLDER,
                  practicalApplication: '',
                }
              : {
                  defense: String(item.defense || ''),
                  legalGround: String(item.legalGround || MISSING_DATA_PLACEHOLDER),
                  practicalApplication: String(item.practicalApplication || ''),
                }
          )
          .filter((d) => Boolean(d.defense))
      : [];

  const baseResult: AnalysisResult = {
    caseSummary: normalizeTextField(src.caseSummary),
    caseNumber: normalizeTextField(src.caseNumber),
    caseDate: normalizeTextField(src.caseDate),
    caseDateGregorian: src.caseDateGregorian
      ? normalizeTextField(src.caseDateGregorian)
      : undefined,
    jurisdiction: normalizeTextField(src.jurisdiction),
    parties,
    arrestDetails: {
      authority: normalizeTextField(rawArrest.authority),
      dateTime: normalizeTextField(rawArrest.dateTime),
      location: normalizeTextField(rawArrest.location),
      circumstances: normalizeTextField(rawArrest.circumstances),
      isFlagrantCrime: Boolean(rawArrest.isFlagrantCrime),
    },
    proceduralLegality: {
      arrestLegality: normalizeTextField(rawProc.arrestLegality),
      detentionPeriods: normalizeTextField(rawProc.detentionPeriods),
      isDetentionExceeded: Boolean(rawProc.isDetentionExceeded),
      hoursHeldByPolice: normalizeTextField(rawProc.hoursHeldByPolice),
      rightsObserved: normalizeTextField(rawProc.rightsObserved),
      proceduralViolations,
    },
    chargesAndStatutes: Array.isArray(src.chargesAndStatutes)
      ? src.chargesAndStatutes
          .filter((c) => isPlainObject(c))
          .map((c: any) => ({
            charge: normalizeTextField(c.charge),
            statute: normalizeTextField(c.statute),
            article: normalizeTextField(c.article),
            penalty: normalizeTextField(c.penalty),
          }))
      : [],
    physicalEvidence: Array.isArray(src.physicalEvidence)
      ? src.physicalEvidence
          .filter((e) => isPlainObject(e) || typeof e === 'string')
          .map((e: any) =>
            typeof e === 'string'
              ? { description: e }
              : {
                  description: normalizeTextField(e.description),
                  seizureMethod: e.seizureMethod ? String(e.seizureMethod) : undefined,
                  forensicReport: e.forensicReport ? String(e.forensicReport) : undefined,
                  validityNotes: e.validityNotes ? String(e.validityNotes) : undefined,
                }
          )
      : [],
    testimonyComparison: Array.isArray(src.testimonyComparison)
      ? src.testimonyComparison
          .filter((t) => isPlainObject(t))
          .map((t: any) => ({
            partyName: normalizeTextField(t.partyName || t.topic),
            policeStatement: normalizeTextField(t.policeStatement || t.policeStage),
            prosecutionStatement: normalizeTextField(t.prosecutionStatement || t.prosecutionStage),
            courtStatement:
              t.courtStatement || t.courtStage
                ? String(t.courtStatement || t.courtStage)
                : undefined,
            discrepancies: normalizeTextField(t.discrepancies || t.contradictionNotes),
            claimsOfCoercion: t.claimsOfCoercion ? String(t.claimsOfCoercion) : undefined,
          }))
      : [],
    evidenceEvaluationUnderSaudiEvidenceLaw: {
      confessionAssessment: normalizeTextField(rawEvid.confessionAssessment),
      digitalEvidenceAssessment: normalizeTextField(rawEvid.digitalEvidenceAssessment),
      witnessAssessment: normalizeTextField(rawEvid.witnessAssessment),
      officialDocumentsAssessment: normalizeTextField(rawEvid.officialDocumentsAssessment),
      statuteArticlesReferenced: normalizeStringArray(rawEvid.statuteArticlesReferenced, {
        allowEmpty: true,
      }),
    },
    defenseStrategy: {
      formalDefenses: mapDefenses(rawDefense.formalDefenses),
      substantiveDefenses: mapDefenses(rawDefense.substantiveDefenses),
    },
    deedVerdict: isPlainObject(src.deedVerdict)
      ? {
          courtName: normalizeTextField(src.deedVerdict.courtName),
          verdictText: normalizeTextField(src.deedVerdict.verdictText),
          judicialGrounds: normalizeStringArray(src.deedVerdict.judicialGrounds, {
            allowEmpty: true,
          }),
          legalStatus: normalizeTextField(src.deedVerdict.legalStatus),
        }
      : undefined,
    unclearOrMissingElements: normalizeStringArray(src.unclearOrMissingElements, {
      allowEmpty: true,
    }),
    disclaimer:
      typeof src.disclaimer === 'string' && src.disclaimer.trim()
        ? src.disclaimer.trim()
        : 'تنبيه نظامي: هذا التحليل استشاري مساند مستخرج من المستند المرفق وفق الأنظمة السعودية، ولا يغني عن مراجعة محامٍ مرخص من وزارة العدل.',
  };

  if (isPlainObject(src.detailedDeed) || baseResult.deedVerdict) {
    baseResult.detailedDeed = normalizeDetailedDeed(src.detailedDeed, baseResult);
  }

  return baseResult;
}

/**
 * قراءة استجابة HTTP بأمان على المتصفح وتوليد رسالة خطأ واضحة ومفيدة بدلاً من رسائل غامضة مثل (رمز الاستجابة 200)
 */
export async function safeParseHttpJsonResponse(response: Response): Promise<{
  data: any;
  rawText: string;
  isHtml: boolean;
  isEmpty: boolean;
  parseError: boolean;
  friendlyError: string;
}> {
  let rawText = '';
  try {
    rawText = await response.text();
  } catch {
    return {
      data: null,
      rawText: '',
      isHtml: false,
      isEmpty: true,
      parseError: true,
      friendlyError:
        'انقطع الاتصال أثناء استلام نتيجة التحليل من الخادم. يرجى المحاولة مرة أخرى.',
    };
  }

  const trimmed = rawText.trim();
  const isEmpty = trimmed.length === 0;
  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  const isHtml =
    contentType.includes('text/html') ||
    trimmed.startsWith('<!doctype') ||
    trimmed.startsWith('<!DOCTYPE') ||
    trimmed.startsWith('<html');

  let data: any = null;
  let parseError = false;

  if (!isEmpty && !isHtml) {
    try {
      data = JSON.parse(trimmed);
    } catch {
      const recovered = safeExtractJsonObject(trimmed);
      if (recovered) {
        data = recovered;
      } else {
        parseError = true;
      }
    }
  } else {
    parseError = true;
  }

  let friendlyError = '';
  if (data && typeof data.error === 'string' && data.error.trim()) {
    friendlyError = data.error.trim();
  } else if (response.status === 413) {
    friendlyError =
      'حجم الملف المرفوع كبير جداً على الخادم. يرجى ضغط ملف PDF أو رفع صورة أوضح بحجم أصغر، أو لصق نص الصك مباشرة.';
  } else if (response.status === 429) {
    friendlyError =
      'الخدمة مشغولة حالياً بسبب كثرة الطلبات. يرجى الانتظار بضع ثوانٍ ثم الضغط على «إعادة المحاولة».';
  } else if (response.status === 503) {
    friendlyError =
      'خدمة التحليل تواجه ضغطاً مؤقتاً حالياً. يرجى المحاولة مرة أخرى بعد لحظات.';
  } else if (response.status === 504 || response.status === 502) {
    friendlyError =
      'استغرقت معالجة المستند وقتاً أطول من المعتاد. يرجى إعادة المحاولة، أو تقسيم الملف إذا كان عدد صفحاته كبيراً، أو استخدام خيار «لصق نص الصك».';
  } else if (isHtml) {
    friendlyError =
      'تعذر الوصول إلى خدمة التحليل بشكل صحيح (أعاد الخادم صفحة غير متوقعة بدلاً من بيانات التحليل). يرجى تحديث الصفحة ثم إعادة المحاولة، أو لصق نص الصك مباشرة.';
  } else if (isEmpty) {
    friendlyError =
      'انتهت مهلة معالجة المستند دون استلام نتيجة كاملة. يرجى إعادة المحاولة أو تجربة ملف أصغر حجماً أو لصق نص الصك مباشرة.';
  } else if (parseError) {
    friendlyError =
      'تعذر قراءة استجابة التحليل الواردة من الخادم بشكل مكتمل. يرجى الضغط على «إعادة المحاولة»، وفي حال تكرار المشكلة جرّب لصق نص الصك مباشرة.';
  } else if (!response.ok) {
    friendlyError =
      'تعذر إتمام تحليل الصك حالياً بسبب خطأ مؤقت في الخادم. يرجى المحاولة مرة أخرى.';
  } else {
    friendlyError =
      'لم تكتمل بيانات التحليل المستلمة من الخادم. يرجى إعادة المحاولة أو التأكد من وضوح الملف المرفوع.';
  }

  return {
    data,
    rawText,
    isHtml,
    isEmpty,
    parseError,
    friendlyError,
  };
}

/**
 * محرك الفحص التلقائي لمدد الاعتراض القضائي في المملكة العربية السعودية
 * يحوّل التواريخ الهجرية (تقويم أم القرى) والميلادية بدقة ويقارنها بتاريخ اليوم الحالي
 * وفق المادة (187) من نظام المرافعات الشرعية والمادة (194) من نظام الإجراءات الجزائية والمادة (79) من نظام المحاكم التجارية.
 */

export const MISSING_DATA_PLACEHOLDER = '(غير مذكور في نص الصك المرفق)';

export interface DeadlineEvaluationResult {
  todayGregorian: string;
  todayHijri: string;
  parsedDeedDateGregorian: string | null;
  sourceDateLabel: string;
  daysAllowed: number; // 30 regular, 10 urgent
  isUrgent: boolean;
  daysElapsed: number | null;
  daysRemaining: number | null;
  isDeadlineExceeded: boolean;
  isFinalByText: boolean;
  isSupremeCourtFinal: boolean;
  isAppellateDeed: boolean;
  hasProceduralGaps: boolean;
  shouldShowPostDeadlineAdvisory: boolean;
  statusCode: 'appealable' | 'final_by_expiry' | 'final_by_text' | 'supreme_final' | 'unknown_date';
  statusLabel: string;
  statusDetail: string;
  statutoryBasis: string;
}

const ARABIC_DIGIT_MAP: Record<string, string> = {
  '٠': '0',
  '١': '1',
  '٢': '2',
  '٣': '3',
  '٤': '4',
  '٥': '5',
  '٦': '6',
  '٧': '7',
  '٨': '8',
  '٩': '9',
  '۰': '0',
  '۱': '1',
  '۲': '2',
  '۳': '3',
  '۴': '4',
  '۵': '5',
  '۶': '6',
  '۷': '7',
  '۸': '8',
  '۹': '9',
};

const HIJRI_MONTHS: Record<string, number> = {
  'محرم': 1,
  'المحرم': 1,
  'صفر': 2,
  'ربيع الأول': 3,
  'ربيع الاول': 3,
  'ربيع أول': 3,
  'ربيع اول': 3,
  'ربيع الثاني': 4,
  'ربيع الآخر': 4,
  'ربيع الاخر': 4,
  'جمادى الأولى': 5,
  'جمادى الاولى': 5,
  'جماد الأول': 5,
  'جماد اول': 5,
  'جمادى الآخرة': 6,
  'جمادى الاخرة': 6,
  'جمادى الثانية': 6,
  'جمادى الثانيه': 6,
  'رجب': 7,
  'شعبان': 8,
  'رمضان': 9,
  'شوال': 10,
  'ذو القعدة': 11,
  'ذي القعدة': 11,
  'ذو القعده': 11,
  'ذو الحجة': 12,
  'ذي الحجة': 12,
  'ذو الحجه': 12,
};

export function normalizeArabicDigits(input: string): string {
  return (input || '').replace(/[٠-٩۰-۹]/g, (ch) => ARABIC_DIGIT_MAP[ch] ?? ch);
}

/**
 * تنسيق تاريخ اليوم الحالي (ميلادي وهجري أم القرى)
 */
export function getTodaySaudiDates(referenceDate: Date = new Date()): {
  gregorianISO: string;
  gregorianArabic: string;
  hijriFormatted: string;
  hijriParts: { year: number; month: number; day: number };
} {
  const gregorianISO = referenceDate.toISOString().split('T')[0];

  let gregorianArabic = gregorianISO;
  try {
    gregorianArabic = new Intl.DateTimeFormat('ar-SA-u-nu-latn', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    }).format(referenceDate);
  } catch {
    // keep ISO fallback
  }

  let hijriParts = { year: 1448, month: 6, day: 24 };
  let hijriFormatted = '';
  try {
    const parts = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura', {
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
    }).formatToParts(referenceDate);

    const y = Number(parts.find((p) => p.type === 'year')?.value);
    const m = Number(parts.find((p) => p.type === 'month')?.value);
    const d = Number(parts.find((p) => p.type === 'day')?.value);
    if (y > 1300 && m >= 1 && m <= 12 && d >= 1 && d <= 30) {
      hijriParts = { year: y, month: m, day: d };
      hijriFormatted = `${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}/${y}هـ`;
    }
  } catch {
    hijriFormatted = 'غير متاح';
  }

  if (!hijriFormatted) {
    hijriFormatted = `${String(hijriParts.day).padStart(2, '0')}/${String(hijriParts.month).padStart(2, '0')}/${hijriParts.year}هـ`;
  }

  return {
    gregorianISO,
    gregorianArabic,
    hijriFormatted,
    hijriParts,
  };
}

/**
 * تحويل تاريخ هجري (سنة، شهر، يوم) إلى تاريخ ميلادي دقيق عبر تقويم أم القرى
 */
export function hijriToGregorianDate(hYear: number, hMonth: number, hDay: number): Date | null {
  if (hYear < 1350 || hYear > 1550 || hMonth < 1 || hMonth > 12 || hDay < 1 || hDay > 30) {
    return null;
  }

  // Approximate Gregorian date using standard Islamic epoch formula
  const jd =
    Math.floor((11 * hYear + 3) / 30) +
    354 * hYear +
    30 * hMonth -
    Math.floor((hMonth - 1) / 2) +
    hDay +
    1948440 -
    385;

  // Julian Day to Gregorian Date
  const l = jd + 68569;
  const n = Math.floor((4 * l) / 146097);
  const l2 = l - Math.floor((146097 * n + 3) / 4);
  const i = Math.floor((4000 * (l2 + 1)) / 1461001);
  const l3 = l2 - Math.floor((1461 * i) / 4) + 31;
  const j = Math.floor((80 * l3) / 2447);
  const gDay = l3 - Math.floor((2447 * j) / 80);
  const l4 = Math.floor(j / 11);
  const gMonth = j + 2 - 12 * l4;
  const gYear = 100 * (n - 49) + i + l4;

  const approxDate = new Date(Date.UTC(gYear, gMonth - 1, gDay));
  if (isNaN(approxDate.getTime())) return null;

  // Fine-tune within ±4 days against Intl islamic-umalqura for exact Saudi Umm al-Qura alignment
  try {
    const fmt = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura', {
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      timeZone: 'UTC',
    });

    for (let offset = -4; offset <= 4; offset++) {
      const candidate = new Date(approxDate.getTime() + offset * 86400000);
      const parts = fmt.formatToParts(candidate);
      const y = Number(parts.find((p) => p.type === 'year')?.value);
      const m = Number(parts.find((p) => p.type === 'month')?.value);
      const d = Number(parts.find((p) => p.type === 'day')?.value);
      if (y === hYear && m === hMonth && d === hDay) {
        return candidate;
      }
    }
  } catch {
    // Return astronomical estimate if Intl islamic-umalqura isn't supported in runtime
  }

  return approxDate;
}

/**
 * استخراج وتحويل تاريخ (هجري أو ميلادي) من نص عربي أو رقمي إلى كائن Date ميلادي
 */
export function parseSaudiDateString(rawDate?: string | null): Date | null {
  if (!rawDate) return null;
  const cleaned = normalizeArabicDigits(String(rawDate)).trim();
  if (!cleaned || cleaned.includes('غير مذكور') || cleaned.includes('لم يرد')) {
    return null;
  }

  // 1. Named Hijri month pattern: e.g. "14 رمضان 1445" or "5 ذو الحجة 1446هـ"
  for (const [monthName, monthNum] of Object.entries(HIJRI_MONTHS)) {
    const regex = new RegExp(`(\\d{1,2})\\s+${monthName}\\s+(\\d{4})`);
    const match = cleaned.match(regex);
    if (match) {
      const day = Number(match[1]);
      const year = Number(match[2]);
      if (year >= 1350 && year <= 1550) {
        return hijriToGregorianDate(year, monthNum, day);
      }
    }
  }

  // 2. Numeric YYYY/MM/DD or YYYY-MM-DD
  const ymdMatch = cleaned.match(/(\d{4})\s*[\/\-\.]\s*(\d{1,2})\s*[\/\-\.]\s*(\d{1,2})/);
  if (ymdMatch) {
    const year = Number(ymdMatch[1]);
    const month = Number(ymdMatch[2]);
    const day = Number(ymdMatch[3]);
    if (year >= 1350 && year <= 1550) {
      return hijriToGregorianDate(year, month, day);
    }
    if (year >= 1950 && year <= 2100 && month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return new Date(Date.UTC(year, month - 1, day));
    }
  }

  // 3. Numeric DD/MM/YYYY or DD-MM-YYYY
  const dmyMatch = cleaned.match(/(\d{1,2})\s*[\/\-\.]\s*(\d{1,2})\s*[\/\-\.]\s*(\d{4})/);
  if (dmyMatch) {
    const day = Number(dmyMatch[1]);
    const month = Number(dmyMatch[2]);
    const year = Number(dmyMatch[3]);
    if (year >= 1350 && year <= 1550) {
      return hijriToGregorianDate(year, month, day);
    }
    if (year >= 1950 && year <= 2100 && month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return new Date(Date.UTC(year, month - 1, day));
    }
  }

  return null;
}

/**
 * التقييم التلقائي الكامل لمدد الاعتراض واكتساب القطعية
 */
export function evaluateSaudiAppealDeadline(params: {
  hijriDate?: string | null;
  gregorianDate?: string | null;
  receiptDate?: string | null;
  finalityText?: string | null;
  explicitFinalFlag?: string | null;
  verdictText?: string | null;
  courtName?: string | null;
  isUrgent?: boolean;
  circuitType?: string | null;
  hasProceduralGaps?: boolean;
  referenceDate?: Date;
}): DeadlineEvaluationResult {
  const now = params.referenceDate || new Date();
  const todayInfo = getTodaySaudiDates(now);

  const combinedText = [
    params.finalityText || '',
    params.verdictText || '',
    params.courtName || '',
  ].join(' ');

  // إزالة عبارات النفي الصريحة حتى لا يُحتسب "غير نهائي / لم يكتسب القطعية" كحكم نهائي
  const textWithoutNegatedFinality = combinedText
    .replace(/غير\s+(?:نهائي|قطعي|واجب\s+النفاذ|واجب\s+التنفيذ|مكتسب\s+(?:لل)?قطعية)/gu, '')
    .replace(/لم\s+يكتسب\s+(?:الحكم\s+)?(?:الصفة\s+)?(?:النهائية|القطعية)/gu, '');

  const isUrgent =
    Boolean(params.isUrgent) ||
    combinedText.includes('مستعجل') ||
    combinedText.includes('أمر وقتي') ||
    combinedText.includes('قضاء مستعجل') ||
    combinedText.includes('عشرة أيام') ||
    combinedText.includes('10 أيام');

  const daysAllowed = isUrgent ? 10 : 30;

  const isSupremeCourtFinal =
    combinedText.includes('المحكمة العليا') &&
    (combinedText.includes('رفض طلب النقض') ||
      combinedText.includes('عدم قبول النقض') ||
      combinedText.includes('حكم نهائي بات') ||
      combinedText.includes('قرار المحكمة العليا') ||
      combinedText.includes('تأييد حكم الاستئناف') ||
      combinedText.includes('بتأييد النقض'));

  const isAppellateDeed =
    /محكمة\s+الاستئناف|الدائرة\s+الاستئنافية|دائرة\s+الاستئناف|تأييد\s+الحكم|تأييد\s+ما\s+انتهت\s+إليه|مؤيد\s+من\s+(?:محكمة\s+)?الاستئناف|بتأييد\s+(?:محكمة\s+)?الاستئناف|إلغاء\s+الحكم\s+المستأنف|حكم\s+استئنافي|قرار\s+الاستئناف/u.test(
      combinedText
    );

  const explicitFinalRaw = String(params.explicitFinalFlag || '').trim();
  const hasExplicitFinalYes =
    /^(?:نعم|قطعي|نهائي|مكتسب\s+(?:ال)?قطعية|واجب\s+(?:النفاذ|التنفيذ))/u.test(explicitFinalRaw) &&
    !/^(?:لا|غير\s+نهائي|غير\s+قطعي)/u.test(explicitFinalRaw);

  const hasEnforceableFormula =
    /الصيغة\s+التنفيذية|ذ[ُ]?ي[ّ]?ل\s+بالصيغة\s+التنفيذية|مذيل\s+بالصيغة\s+التنفيذية|تذييل\s+الصك\s+بالصيغة\s+التنفيذية|ي[ُ]?طلب\s+من\s+كافة\s+الوزارات\s+والأجهزة\s+الحكومية|استعمال\s+القوة\s+الجبرية\s+عن\s+طريق\s+الشرطة|واجب\s+النفاذ|واجب\s+التنفيذ|صالح\s+للتنفيذ|سند\s+تنفيذي/u.test(
      textWithoutNegatedFinality
    );

  const isFinalByText =
    isSupremeCourtFinal ||
    hasExplicitFinalYes ||
    hasEnforceableFormula ||
    /اكتسب(?:ت)?\s+(?:الحكم\s+)?(?:الصفة\s+)?(?:القطعية|النهائية)|مكتسب(?:ة)?\s+(?:لل)?قطعية|اكتساب(?:ه)?\s+(?:الصفة\s+)?(?:القطعية|النهائية)|أصبح\s+(?:الحكم\s+)?(?:نهائياً|نهائيا|قطعياً|قطعيا|واجب\s+(?:النفاذ|التنفيذ))|صار\s+(?:الحكم\s+)?(?:نهائياً|قطعياً)|بات\s+(?:الحكم\s+)?(?:نهائياً|قطعياً)|حاز\s+(?:قوة\s+الأمر\s+المقضي|الحجية)|بمضي\s+(?:المدة|مدة\s+الاعتراض)|بفوات\s+(?:مدة|ميعاد)\s+الاعتراض|لفوات\s+(?:مدة|ميعاد)\s+الاعتراض|انقضاء\s+مدة\s+الاعتراض|عدم\s+تقديم\s+اعتراض\s+خلال\s+المدة|حكم\s+قطعي|حكماً\s+قطعياً|حكم\s+نهائي|حكماً\s+نهائياً|تأييد\s+الحكم\s+الابتدائي|مؤيد\s+من\s+(?:محكمة\s+)?الاستئناف|بتأييد\s+(?:محكمة\s+)?الاستئناف/u.test(
      textWithoutNegatedFinality
    );

  // Prefer explicit receipt date > Gregorian deed date > Hijri deed date
  let parsedDate: Date | null = null;
  let sourceDateLabel = MISSING_DATA_PLACEHOLDER;

  if (params.receiptDate) {
    parsedDate = parseSaudiDateString(params.receiptDate);
    if (parsedDate) sourceDateLabel = `تاريخ استلام نسخة الحكم: ${params.receiptDate}`;
  }
  if (!parsedDate && params.gregorianDate) {
    parsedDate = parseSaudiDateString(params.gregorianDate);
    if (parsedDate) sourceDateLabel = `تاريخ الصك الميلادي: ${params.gregorianDate}`;
  }
  if (!parsedDate && params.hijriDate) {
    parsedDate = parseSaudiDateString(params.hijriDate);
    if (parsedDate) sourceDateLabel = `تاريخ الصك الهجري: ${params.hijriDate}`;
  }

  let daysElapsed: number | null = null;
  let daysRemaining: number | null = null;
  let isDeadlineExceeded = false;

  if (parsedDate) {
    const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    const deedUtc = Date.UTC(
      parsedDate.getUTCFullYear(),
      parsedDate.getUTCMonth(),
      parsedDate.getUTCDate()
    );
    daysElapsed = Math.floor((todayUtc - deedUtc) / 86400000);
    daysRemaining = daysAllowed - daysElapsed;
    isDeadlineExceeded = daysElapsed > daysAllowed;
  }

  const circuit = params.circuitType || '';
  const statutoryBasis =
    circuit.includes('جزائية') || combinedText.includes('الجزائية')
      ? 'المادة (194) من نظام الإجراءات الجزائية (30 يوماً للاعتراض بالاستئناف)'
      : circuit.includes('تجارية') || combinedText.includes('التجارية')
      ? 'المادة (79) من نظام المحاكم التجارية والمادة (187) من نظام المرافعات الشرعية'
      : 'المادة (187) من نظام المرافعات الشرعية (30 يوماً للأحكام العادية و10 أيام للمستعجلة)';

  const hasProceduralGaps = Boolean(params.hasProceduralGaps);

  let statusCode: DeadlineEvaluationResult['statusCode'] = 'unknown_date';
  let statusLabel = 'غير محدد التاريخ بدقة';
  let statusDetail =
    'لم يُرصد تاريخ إصدار أو استلام صريح قابل للحساب الآلي في نص الصك؛ يُرجى التحقق من تاريخ إيداع نسخة الحكم في منصة ناجز.';

  if (isSupremeCourtFinal) {
    statusCode = 'supreme_final';
    statusLabel = 'حكم نهائي بات (مكتسب القطعية)';
    statusDetail =
      'صدر فيه قرار نهائي أو استنفد طريق الطعن أمام المحكمة العليا؛ ولا يقبل الاستئناف أو النقض مجدداً، وتنحصر المسارات في التماس إعادة النظر إن توافرت إحدى حالاته السبع الحصرية أو المسارات التنفيذية.';
  } else if (isFinalByText) {
    statusCode = 'final_by_text';
    statusLabel = 'قطعي (مكتسب الصفة النهائية بموجب الصك)';
    statusDetail =
      daysElapsed !== null
        ? `نص الصك أو تذييله يفيد اكتساب الحكم الصفة القطعية/النهائية (وقد مضى ${Math.max(0, daysElapsed)} يوماً على تاريخ الصك). تم تفعيل خانة الحلول النظامية البديلة تلقائياً.`
        : 'نص الصك أو تذييله يفيد اكتساب الحكم الصفة القطعية/النهائية. تم تفعيل خانة الحلول النظامية البديلة تلقائياً.';
  } else if (isDeadlineExceeded && daysElapsed !== null) {
    statusCode = 'final_by_expiry';
    statusLabel = `قطعي بفوات مهلة الاعتراض (مضى ${daysElapsed} يوماً)`;
    statusDetail = `بمقارنة تاريخ الصك (${sourceDateLabel}) بتاريخ اليوم (${todayInfo.gregorianISO} الموافق ${todayInfo.hijriFormatted})، يتبين تجاوز المهلة النظامية المقررة بـ (${daysAllowed}) يوماً بمقدار (${Math.abs(daysRemaining || 0)}) يوماً، مما يعني اكتساب الحكم للقطعية ما لم يكن تاريخ استلام نسخة الصك في ناجز أحدث من تاريخ صدوره.`;
  } else if (daysRemaining !== null && daysElapsed !== null) {
    statusCode = 'appealable';
    statusLabel = `قابل للاعتراض (متبقٍ ${Math.max(0, daysRemaining)} يوماً)`;
    statusDetail = `بمقارنة تاريخ الصك بتاريخ اليوم (${todayInfo.gregorianISO})، مضى (${Math.max(0, daysElapsed)}) يوماً من أصل (${daysAllowed}) يوماً، ولا يزال باب الاعتراض مفتوحاً نظاماً خلال المدة المتبقية.`;
  }

  const shouldShowPostDeadlineAdvisory =
    isDeadlineExceeded || isFinalByText || isSupremeCourtFinal || isAppellateDeed || hasProceduralGaps;

  return {
    todayGregorian: todayInfo.gregorianISO,
    todayHijri: todayInfo.hijriFormatted,
    parsedDeedDateGregorian: parsedDate ? parsedDate.toISOString().split('T')[0] : null,
    sourceDateLabel,
    daysAllowed,
    isUrgent,
    daysElapsed,
    daysRemaining,
    isDeadlineExceeded,
    isFinalByText,
    isSupremeCourtFinal,
    isAppellateDeed,
    hasProceduralGaps,
    shouldShowPostDeadlineAdvisory,
    statusCode,
    statusLabel,
    statusDetail,
    statutoryBasis,
  };
}

/**
 * الحالات السبع الحصرية لالتماس إعادة النظر وفق المادة (200) مرافعات شرعية / المادة (204) إجراءات جزائية
 */
export const SEVEN_RECONSIDERATION_GROUNDS = [
  {
    code: 'أ',
    title: 'بناء الحكم على ورقة مزورة أو شهادة زور',
    statutoryText:
      'إذا كان الحكم قد بُني على أوراق ظهر بعد الحكم تزويرها، أو بُني على شهادة قُضي من الجهة المختصة بعد الحكم بأنها شهادة زور.',
    article: 'المادة 200/أ مرافعات — المادة 204/2 إجراءات جزائية',
  },
  {
    code: 'ب',
    title: 'الحصول على أوراق قاطعة تعذر إبرازها قبل الحكم',
    statutoryText:
      'إذا حصل الملتمس بعد الحكم على أوراق قاطعة في الدعوى كان قد تعذر عليه إبرازها قبل الحكم.',
    article: 'المادة 200/ب مرافعات — المادة 204/4 إجراءات جزائية',
  },
  {
    code: 'ج',
    title: 'وقوع غش من الخصم مؤثر في الحكم',
    statutoryText:
      'إذا وقع من الخصم غش من شأنه التأثير في الحكم.',
    article: 'المادة 200/ج مرافعات',
  },
  {
    code: 'د',
    title: 'القضاء بشيء لم يطلبه الخصوم أو بأكثر مما طلبوه',
    statutoryText:
      'إذا قضى الحكم بشيء لم يطلبه الخصوم أو قضى بأكثر مما طلبوه.',
    article: 'المادة 200/د مرافعات',
  },
  {
    code: 'هـ',
    title: 'تناقض منطوق الحكم بعضه مع بعض',
    statutoryText:
      'إذا كان منطوق الحكم يناقض بعضه بعضاً.',
    article: 'المادة 200/هـ مرافعات',
  },
  {
    code: 'و',
    title: 'صدور الحكم غيابياً',
    statutoryText:
      'إذا كان الحكم غيابياً (ولم يتيسر للمحكوم عليه الحضور أو الاعتراض في الميعاد لعذر مقبول).',
    article: 'المادة 200/و مرافعات',
  },
  {
    code: 'ز',
    title: 'صدور الحكم على من لم يكن ممثلاً تمثيلاً صحيحاً',
    statutoryText:
      'إذا صدر الحكم على من لم يكن ممثلاً تمثيلاً صحيحاً في الدعوى.',
    article: 'المادة 200/ز مرافعات',
  },
];

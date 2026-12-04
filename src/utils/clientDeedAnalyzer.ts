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
  normalizeArabicDigits,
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

export interface PdfExtractionOutcome {
  text: string;
  totalPages: number;
  isGarbled: boolean;
  arabicWordCount: number;
  judicialAnchorCount: number;
  qualityReason?: string;
}

export interface RenderedPdfPageImage {
  base64: string;
  mimeType: 'image/jpeg';
  pageNumber: number;
}

const SAUDI_JUDICIAL_ANCHORS = [
  'المحكمة',
  'الدائرة',
  'الصك',
  'القضية',
  'تاريخ',
  'المدعي',
  'المدعى',
  'حكمت',
  'الوقائع',
  'الأسباب',
  'العدل',
  'المملكة',
  'ناجز',
  'الحكم',
  'المنطوق',
  'الهوية',
  'الاستئناف',
  'الجزائية',
  'التجارية',
  'العمالية',
  'العامة',
  'الأحوال',
  'التنفيذ',
  'هجري',
  'الموافق',
  'الدعوى',
  'القاضي',
  'الشيخ',
  'جلسة',
  'أفهمت',
];

function countJudicialAnchors(text: string): number {
  let count = 0;
  for (const anchor of SAUDI_JUDICIAL_ANCHORS) {
    if (text.includes(anchor)) count++;
  }
  return count;
}

/**
 * تنظيف وتطبيع النص العربي المستخرج من PDF:
 * - تحويل أشكال العرض العربية (Presentation Forms U+FB50..U+FEFF) عبر NFKC
 * - إزالة علامات الاتجاه المخفية (BiDi) والتطويل (Kashida) والحروف الفارغة
 * - إصلاح الأسطر العربية المعكوسة حرفياً في بعض ملفات PDF
 */
export function normalizeExtractedArabicPdfText(raw: string): string {
  if (!raw) return '';
  let text = raw
    // تحويل رمز الريال السعودي (\uFDFC أو \u20C1) إلى « ريال » قبل NFKC لمنع التصاقه بالأرقام أو تشوّهه
    .replace(/[\uFDFC\u20C1]/g, ' ريال ')
    .normalize('NFKC')
    .replace(/\u0000/g, '')
    .replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF\u061C\u00AD]/g, '')
    .replace(/\u0640+/g, '')
    .replace(/\r\n?/g, '\n');

  // إصلاح الأسطر العربية التي يخرجها PDF.js معكوسة الحروف (مثل: "كصلا مقر" -> "رقم الصك")
  const fixedLines = text.split('\n').map((line) => {
    const trimmed = line.trim();
    if (!trimmed) return '';
    const arabicChars = (trimmed.match(/[\u0600-\u06FF]/g) || []).length;
    if (arabicChars < 4) return trimmed;

    const origScore = countJudicialAnchors(trimmed);
    const reversedAll = Array.from(trimmed).reverse().join('');
    // عند العكس، أعد أرقام التواريخ والمبالغ المالية (بما فيها الفواصل العشرية وفواصل الآلاف) لترتيبها الصحيح
    const reversedFixedNums = reversedAll.replace(/\d+(?:[\/\-.:,]\d+)*/g, (numToken) =>
      Array.from(numToken).reverse().join('')
    );
    const revScore = countJudicialAnchors(reversedFixedNums);
    if (revScore > origScore) {
      return reversedFixedNums;
    }

    // إصلاح عكس كلمات السطر فقط إن كان يعطي تطابقاً أفضل مع عبارات الصكوك
    const words = trimmed.split(/\s+/);
    if (words.length >= 2 && words.length <= 24) {
      const reversedWords = [...words].reverse().join(' ');
      if (countJudicialAnchors(reversedWords) > origScore) {
        return reversedWords;
      }
    }

    return trimmed;
  });

  text = fixedLines.join('\n');

  // إصلاح سنوات هجرية معكوسة الأرقام فقط عندما يُثبت التطابق صحة السنة الهجرية (1400-1460) والشهر واليوم
  text = text.replace(/\b([0-9]{2})41([\/\-])([0-9]{1,2})\2([0-9]{1,2})\b/g, (full, revY, sep, p2, p3) => {
    const y = Number(`14${revY[1]}${revY[0]}`);
    const m = Number(p2);
    const d = Number(p3);
    if (y >= 1400 && y <= 1460 && m >= 1 && m <= 12 && d >= 1 && d <= 30) {
      return `${y}${sep}${p2}${sep}${p3}`;
    }
    const revM = Number(Array.from(p2).reverse().join(''));
    const revD = Number(Array.from(p3).reverse().join(''));
    if (y >= 1400 && y <= 1460 && revM >= 1 && revM <= 12 && revD >= 1 && revD <= 30) {
      return `${y}${sep}${String(revM).padStart(2, '0')}${sep}${String(revD).padStart(2, '0')}`;
    }
    return full;
  });
  text = text.replace(/\b([0-9]{1,2})([\/\-])([0-9]{1,2})\2([0-9]{2})41\b/g, (full, p1, sep, p2, revY) => {
    const y = Number(`14${revY[1]}${revY[0]}`);
    const d = Number(p1);
    const m = Number(p2);
    if (y >= 1400 && y <= 1460 && m >= 1 && m <= 12 && d >= 1 && d <= 30) {
      return `${p1}${sep}${p2}${sep}${y}`;
    }
    const revD = Number(Array.from(p1).reverse().join(''));
    const revM = Number(Array.from(p2).reverse().join(''));
    if (y >= 1400 && y <= 1460 && revM >= 1 && revM <= 12 && revD >= 1 && revD <= 30) {
      return `${String(revD).padStart(2, '0')}${sep}${String(revM).padStart(2, '0')}${sep}${y}`;
    }
    return full;
  });

  return text.replace(/[ \t]{2,}/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
}

/**
 * تقييم جودة النص العربي المستخرج من PDF لكشف تشوّه الترميز أو غياب الطبقة النصية
 */
export function assessPdfArabicTextQuality(text: string): {
  isGarbled: boolean;
  arabicWordCount: number;
  judicialAnchorCount: number;
  qualityReason?: string;
} {
  const cleaned = (text || '').trim();
  if (cleaned.length < 25) {
    return {
      isGarbled: true,
      arabicWordCount: 0,
      judicialAnchorCount: 0,
      qualityReason: 'empty_or_scanned',
    };
  }

  const nonWhitespace = cleaned.replace(/\s+/g, '');
  const totalChars = Math.max(1, nonWhitespace.length);
  const replacementChars = (nonWhitespace.match(/\uFFFD/g) || []).length;
  const privateUseChars = (nonWhitespace.match(/[\uE000-\uF8FF]/g) || []).length;
  const controlOrBoxChars = (nonWhitespace.match(/[\u0001-\u001F\u007F-\u009F\u2500-\u25FF]/g) || []).length;
  const garbledRatio = (replacementChars + privateUseChars + controlOrBoxChars) / totalChars;

  const arabicWords = cleaned.match(/[\u0621-\u064A]{2,}/g) || [];
  const arabicWordCount = arabicWords.length;
  const judicialAnchorCount = countJudicialAnchors(cleaned);

  // فحص تشوّه خرائط الخطوط العربية (CMap) حيث تظهر حروف لاتينية عشوائية أو رموز غريبة بدل العربية
  const latinNoiseChars = (nonWhitespace.match(/[A-Za-zÀ-ÿ]/g) || []).length;
  const arabicChars = (nonWhitespace.match(/[\u0621-\u064A]/g) || []).length;

  if (garbledRatio > 0.08) {
    return {
      isGarbled: true,
      arabicWordCount,
      judicialAnchorCount,
      qualityReason: 'corrupted_glyphs',
    };
  }

  if (arabicWordCount < 6 && (latinNoiseChars > 40 || totalChars > 60)) {
    return {
      isGarbled: true,
      arabicWordCount,
      judicialAnchorCount,
      qualityReason: 'missing_arabic_encoding',
    };
  }

  // نص يحتوي على حروف عربية مبعثرة (حرف واحد مفصول بمسافات) بدون كلمات عربية حقيقية
  if (arabicChars >= 30 && arabicWordCount < 5) {
    return {
      isGarbled: true,
      arabicWordCount,
      judicialAnchorCount,
      qualityReason: 'fragmented_arabic_glyphs',
    };
  }

  return {
    isGarbled: false,
    arabicWordCount,
    judicialAnchorCount,
  };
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
 * استخراج النص العربي من ملف PDF مباشرة داخل المتصفح مع ترتيب الأسطر RTL وإصلاح الترميز وكشف التشوّه
 */
export async function extractTextFromPdfFileInBrowser(
  file: File
): Promise<PdfExtractionOutcome> {
  ensureStaticPdfJsModule();
  const buffer = await file.arrayBuffer();
  const data = new Uint8Array(buffer);

  let structuredText = '';
  let totalPages = 1;

  // 1) استخراج واعي بالإحداثيات (X/Y) لترتيب الجداول والأسطر العربية من اليمين لليسار بدقة
  try {
    const loadingTask = (unpdfPdfjs as any).getDocument({
      data: data.slice(),
      useSystemFonts: true,
      isEvalSupported: false,
    });
    const pdfDoc = await loadingTask.promise;
    totalPages = pdfDoc.numPages || 1;
    const pageTexts: string[] = [];

    for (let p = 1; p <= totalPages; p++) {
      const page = await pdfDoc.getPage(p);
      const textContent = await page.getTextContent();
      const items = Array.isArray(textContent?.items) ? textContent.items : [];

      const lineMap = new Map<number, Array<{ x: number; str: string; width: number }>>();
      for (const item of items) {
        const str = typeof item?.str === 'string' ? item.str : '';
        if (!str || !str.trim()) continue;
        const transform = Array.isArray(item?.transform) ? item.transform : [1, 0, 0, 1, 0, 0];
        const x = Number(transform[4]) || 0;
        const y = Number(transform[5]) || 0;
        const width = Number(item?.width) || 0;
        // تجميع العناصر الواقعة على نفس السطر البصري (هامش 4 نقاط)
        const bucketY = Math.round(y / 4) * 4;
        const existing = lineMap.get(bucketY);
        if (existing) {
          existing.push({ x, str, width });
        } else {
          lineMap.set(bucketY, [{ x, str, width }]);
        }
      }

      const sortedY = Array.from(lineMap.keys()).sort((a, b) => b - a);
      const lines = sortedY.map((yKey) => {
        const rowItems = lineMap.get(yKey) || [];
        const hasArabic = rowItems.some((it) => /[\u0600-\u06FF\uFB50-\uFEFF]/.test(it.str));
        // الأسطر العربية تُرتب من اليمين لليسار (X تنازلياً) لقراءة حقول وجداول ناجز بترتيبها الصحيح
        rowItems.sort((a, b) => (hasArabic ? b.x - a.x : a.x - b.x));
        return rowItems.map((it) => it.str.trim()).join(' ').trim();
      });

      pageTexts.push(lines.filter(Boolean).join('\n'));
    }

    structuredText = normalizeExtractedArabicPdfText(pageTexts.join('\n\n'));
    await pdfDoc.destroy?.();
  } catch {
    // ننتقل لمحرك unpdf الافتراضي أدناه
  }

  // 2) استخراج احتياطي عبر unpdf extractText والمقارنة لاختيار النص الأوضح عربياً
  let fallbackText = '';
  try {
    const extracted = await extractText(data.slice(), { mergePages: true });
    totalPages = extracted.totalPages || totalPages;
    fallbackText = normalizeExtractedArabicPdfText(
      typeof extracted.text === 'string' ? extracted.text : ''
    );
  } catch {
    // تجاهل إذا نجح الاستخراج الأول
  }

  const structuredQuality = assessPdfArabicTextQuality(structuredText);
  const fallbackQuality = assessPdfArabicTextQuality(fallbackText);

  const pickStructured =
    structuredText.length > 0 &&
    (structuredQuality.judicialAnchorCount > fallbackQuality.judicialAnchorCount ||
      (structuredQuality.judicialAnchorCount === fallbackQuality.judicialAnchorCount &&
        structuredQuality.arabicWordCount >= fallbackQuality.arabicWordCount));

  const chosenText = pickStructured ? structuredText : fallbackText || structuredText;
  const chosenQuality = pickStructured ? structuredQuality : fallbackQuality;

  return {
    text: chosenText,
    totalPages,
    isGarbled: chosenQuality.isGarbled,
    arabicWordCount: chosenQuality.arabicWordCount,
    judicialAnchorCount: chosenQuality.judicialAnchorCount,
    qualityReason: chosenQuality.qualityReason,
  };
}

/**
 * تحويل صفحات ملف PDF إلى صور عالية الدقة عبر Canvas داخل المتصفح للتحليل البصري عند تشوّه الترميز أو غياب النص
 */
export async function renderPdfPagesToImagesInBrowser(
  file: File,
  maxPages = 12
): Promise<{ images: RenderedPdfPageImage[]; totalPages: number }> {
  if (typeof document === 'undefined') {
    return { images: [], totalPages: 1 };
  }

  ensureStaticPdfJsModule();
  const buffer = await file.arrayBuffer();
  const data = new Uint8Array(buffer);

  try {
    const loadingTask = (unpdfPdfjs as any).getDocument({
      data,
      useSystemFonts: true,
      isEvalSupported: false,
    });
    const pdfDoc = await loadingTask.promise;
    const totalPages = pdfDoc.numPages || 1;

    // اختيار كامل الصفحات حتى maxPages، وإذا زاد العدد نلتقط الصفحات الأولى (الترويسة والأطراف والوقائع)
    // مع كامل الصفحات الأخيرة (الأسباب، منطوق الحكم، الاستئناف، تأكيد القطعية، والصيغة التنفيذية)
    const pageNumbers: number[] = [];
    if (totalPages <= maxPages) {
      for (let i = 1; i <= totalPages; i++) pageNumbers.push(i);
    } else {
      const headCount = Math.min(4, Math.floor(maxPages / 3));
      const tailCount = maxPages - headCount;
      const tailStart = Math.max(headCount + 1, totalPages - tailCount + 1);
      for (let i = 1; i <= headCount; i++) pageNumbers.push(i);
      for (let i = tailStart; i <= totalPages; i++) pageNumbers.push(i);
    }

    const images: RenderedPdfPageImage[] = [];

    for (const pageNum of pageNumbers) {
      const page = await pdfDoc.getPage(pageNum);
      const baseViewport = page.getViewport({ scale: 1 });
      const targetScale = Math.min(2.0, Math.max(1.3, 1450 / Math.max(baseViewport.width, 600)));
      const viewport = page.getViewport({ scale: targetScale });

      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.floor(viewport.width));
      canvas.height = Math.max(1, Math.floor(viewport.height));
      const ctx = canvas.getContext('2d');
      if (!ctx) continue;

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      await page.render({ canvasContext: ctx, viewport }).promise;

      const dataUrl = canvas.toDataURL('image/jpeg', 0.86);
      const base64 = dataUrl.includes(';base64,') ? dataUrl.split(';base64,')[1] : dataUrl;
      if (base64 && base64.length > 200) {
        images.push({
          base64,
          mimeType: 'image/jpeg',
          pageNumber: pageNum,
        });
      }

      canvas.width = 0;
      canvas.height = 0;
    }

    await pdfDoc.destroy?.();
    return { images, totalPages };
  } catch (err) {
    console.warn('[PDF Canvas Render Warning]', err);
    return { images: [], totalPages: 1 };
  }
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
    /(?:(?:فلهذه\s+الأسباب|وبناء[ً]?\s+عليه|لذلك)\s*(?:فقد\s+)?(?:حكمت|قضت|قررت)\s+(?:الدائرة|المحكمة)|(?:ف)?حكمت\s+(?:الدائرة|المحكمة)\s*(?:بما\s+يلي|بالآتي|حضورياً|غيابياً|بـ)?|(?:فقد\s+|لذلك\s+)?قضت\s+(?:الدائرة|المحكمة)|قررت\s+(?:الدائرة|المحكمة)|أيدت\s+(?:الدائرة|المحكمة)\s+الحكم|منطوق\s+الحكم(?:\s+القضائي)?|نص\s+الحكم|الحكم\s*:\s*(?:حكمت|قضت|قررت|إلزام|رد|رفض|إدانة|براءة))[:：\s]*([\s\S]{15,2600}?)(?=\n\s*(?:وبذلك\s+رفعت|والله\s+الموفق|رئيس\s+الدائرة|عضو\s+الدائرة|القاضي\s*:|ختم\s+المحكمة|مدد\s+الاعتراض)|$)/gi,
    /(?:فلهذه\s+الأسباب[\s\S]{0,100}(?:حكمت|قضت|قررت))[:：\s]*([\s\S]{15,2600}?)(?=\n\s*(?:وبذلك\s+رفعت|والله\s+الموفق|رئيس\s+الدائرة|عضو\s+الدائرة)|$)/gi,
  ];
  const candidates: string[] = [];
  for (const rx of patterns) {
    let m: RegExpExecArray | null;
    while ((m = rx.exec(text)) !== null) {
      const full = (m[0] || '').trim();
      if (full.length >= 20) {
        candidates.push(full);
      }
    }
  }
  if (candidates.length > 0) {
    // في الصكوك متعددة الصفحات أو الاستئنافية، يرد المنطوق النهائي الفعلي في آخر موضع بالصك
    return candidates[candidates.length - 1];
  }
  return M;
}

function extractFactsSection(text: string): string {
  const m = text.match(
    /(?:الوقائع|ملخص\s+الدعوى|تتحصل\s+وقائع\s+هذه\s+الدعوى|تتلخص\s+وقائع)[:：\s]*([\s\S]{25,2200}?)(?=\n\s*(?:الأسباب|التسبيب|وحيث\s+إن|فلهذه\s+الأسباب|حكمت\s+الدائرة|تقرير\s+الخبير)|$)/i
  );
  if (m && m[1]?.trim().length >= 20) {
    return m[1].trim();
  }
  if (text.length > 40) {
    return text.slice(0, 1200).trim() + (text.length > 1200 ? '...' : '');
  }
  return M;
}

function extractExpertReportSection(text: string): string {
  const sentences = text
    .split(/(?<=[\.。\n؛])/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 15);
  const expertLines = sentences.filter((s) =>
    /تقرير\s+الخبير|تقرير\s+خبرة|الخبير\s+(?:الهندسي|المحاسبي|الفني|المالي)|منصة\s+خبرة|ندب\s+خبير|المكتب\s+الهندسي|تقرير\s+هندسي|تقرير\s+محاسبي|نسبة\s+الإنجاز/u.test(
      s
    )
  );
  if (expertLines.length > 0) {
    return expertLines.slice(0, 4).join(' ').slice(0, 900);
  }
  return M;
}

function extractJudicialReasonsSection(text: string): string {
  const m = text.match(
    /(?:الأسباب|أسباب\s+الحكم|التسبيب|فبناءً\s+على\s+ما\s+تقدم|ولما\s+كان\s+الثابت)[\s:：]*([\s\S]{25,1800}?)(?=\n\s*(?:منطوق\s+الحكم|الحكم\s*:|حكمت\s+الدائرة|لذلك\s+حكمت|فلهذه\s+الأسباب|أفهمت\s+الدائرة|وبذلك\s+رفعت)|$)/i
  );
  if (m && m[1]?.trim().length >= 20) {
    return m[1].trim();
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
  if (/المحكمة\s+الجزائية|النيابة\s+العامة|المدعي\s+العام|الحق\s+العام|جريمة|تلبس|عقوبة\s+السجن|بالسجن|جلد/i.test(text)) {
    return 'جزائية';
  }
  if (/المحكمة\s+العامة/i.test(text) && /عقد\s+مقاولة|مقاولات|أعمال\s+بناء|إنشاء\s+فيلا|مبنى|عيوب\s+تنفيذ|نسبة\s+الإنجاز/i.test(text)) {
    return 'حقوقية / عقد مقاولة';
  }
  if (/المحكمة\s+التجارية|سجل\s+تجاري|شركة|توريد|مضاربة|أتعاب\s+محاماة|تجارية/i.test(text)) {
    return /عقد\s+مقاولة|مقاولات/i.test(text) ? 'تجارية / مقاولات' : 'تجارية';
  }
  if (/عقد\s+مقاولة|مقاولات|أعمال\s+بناء|عيوب\s+تنفيذ|نسبة\s+الإنجاز/i.test(text)) {
    return 'حقوقية / عقد مقاولة';
  }
  if (/المحكمة\s+العمالية|عقد\s+عمل|أجور|فصل\s+تعسفي|مكافأة\s+نهاية\s+الخدمة|عمالية/i.test(text)) {
    return 'عمالية';
  }
  if (/الأحوال\s+الشخصية|نفقة|حضانة|زيارة|فسخ\s+نكاح|طلاق|خلع|تركة|قسمة\s+إرث/i.test(text)) {
    return 'أحوال شخصية';
  }
  if (/ديوان\s+المظالم|المحكمة\s+الإدارية|قرار\s+إداري/i.test(text)) {
    return 'إدارية';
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

const HIJRI_MONTHS_PATTERN =
  '(?:محرم|صفر|ربيع\\s+(?:الأول|الاول|الثاني|الآخر|الاخر)|جمادى\\s+(?:الأولى|الاولى|الآخرة|الاخرة|الثانية)|رجب|شعبان|رمضان|شوال|ذ[وي]\\s+القعدة|ذ[وي]\\s+الحجة)';

const HIJRI_DAY_CORE = '(?:30|[12]\\d|0?[1-9])';
const HIJRI_MONTH_CORE = '(?:1[0-2]|0?[1-9])';
const GREGORIAN_DAY_CORE = '(?:3[01]|[12]\\d|0?[1-9])';

const HIJRI_NUMERIC_DATE_CORE = `(?:1[34]\\d{2}\\s*[\\/\\-\\.]\\s*${HIJRI_MONTH_CORE}\\s*[\\/\\-\\.]\\s*${HIJRI_DAY_CORE}|${HIJRI_DAY_CORE}\\s*[\\/\\-\\.]\\s*${HIJRI_MONTH_CORE}\\s*[\\/\\-\\.]\\s*1[34]\\d{2})`;

const HIJRI_NAMED_DATE_CORE = `(?:${HIJRI_DAY_CORE}\\s*(?:من\\s+)?${HIJRI_MONTHS_PATTERN}\\s*(?:لعام\\s+|عام\\s+|سنة\\s+)?1[34]\\d{2})`;

const HIJRI_ANY_DATE_CORE = `(?:(?:هـ\\s*)?${HIJRI_NUMERIC_DATE_CORE}(?:\\s*هـ?)?|${HIJRI_NAMED_DATE_CORE}(?:\\s*هـ?)?)`;

const GREGORIAN_NUMERIC_DATE_CORE = `(?:(?:19|20)\\d{2}\\s*[\\/\\-\\.]\\s*${HIJRI_MONTH_CORE}\\s*[\\/\\-\\.]\\s*${GREGORIAN_DAY_CORE}|${GREGORIAN_DAY_CORE}\\s*[\\/\\-\\.]\\s*${HIJRI_MONTH_CORE}\\s*[\\/\\-\\.]\\s*(?:19|20)\\d{2})`;

function formatExtractedHijriDate(raw: string): string {
  const cleaned = normalizeArabicDigits(raw)
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/\s*([\/\-\.])\s*/g, '/')
    .replace(/\s+/g, ' ')
    .replace(/^هـ?\s+/, '')
    .trim();
  if (!cleaned || cleaned.length < 6) return M;
  if (/هـ?$/.test(cleaned)) {
    return cleaned.replace(/ه$/, 'هـ').replace(/(\d)هـ$/, '$1 هـ');
  }
  return `${cleaned} هـ`;
}

function formatExtractedGregorianDate(raw: string): string {
  const cleaned = normalizeArabicDigits(raw)
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/\s*([\/\-\.])\s*/g, '/')
    .replace(/\s+/g, ' ')
    .replace(/(\d)م$/, '$1 م')
    .trim();
  return cleaned.length >= 8 ? cleaned : M;
}

const UNRELATED_DATE_PREFIX_RX =
  /(?:عقد|اتفاقية|ميلاد|الميلاد|حوالة|تحويل|فاتورة|فواتير|شيك|سند\s+لأمر|وكالة|تأسيس|سجل\s+تجاري|بداية\s+العمل|الالتحاق|تعاقد|توقيف|إيقاف|قبض|القبض|الزواج|النكاح)\s*(?:في|بتاريخ|رقم\s*\S+\s+بتاريخ)?\s*$/i;

function extractDateExcludingNarrative(
  scope: string,
  rx: RegExp,
  formatter: (raw: string) => string
): string {
  const globalRx = new RegExp(rx.source, rx.flags.includes('g') ? rx.flags : `${rx.flags}g`);
  let m: RegExpExecArray | null;
  while ((m = globalRx.exec(scope)) !== null) {
    if (!m[1]) continue;
    const before = scope.slice(Math.max(0, m.index - 45), m.index);
    if (UNRELATED_DATE_PREFIX_RX.test(before)) continue;
    const formatted = formatter(m[1]);
    if (formatted !== M) return formatted;
  }
  return M;
}

function extractHijriDeedDate(normText: string): string {
  const headText = normText.slice(0, 1800);
  const tailText = normText.length > 2200 ? normText.slice(-2200) : '';
  const explicitPatterns: RegExp[] = [
    // 1. صيغ صريحة لتاريخ الصك أو الحكم على نفس السطر
    new RegExp(
      `(?:تاريخ\\s+(?:الصك|صك\\s+الحكم|إصدار\\s+الصك|اصدار\\s+الصك|تحرير\\s+الصك|الحكم|الوثيقة|السند)|تاريخ\\s+الصك\\s+الهجري|تاريخه)[ \\t]*[:：\\-(]?[ \\t]*(${HIJRI_ANY_DATE_CORE})`,
      'i'
    ),
    // 2. ترتيب جدول معكوس على نفس السطر (التاريخ يسبق عنوان الحقل)
    new RegExp(
      `(${HIJRI_ANY_DATE_CORE})[ \\t]*[:：\\-]?[ \\t]*(?:تاريخ\\s+(?:الصك|صك\\s+الحكم|إصدار\\s+الصك|اصدار\\s+الصك|الحكم|الوثيقة))`,
      'i'
    ),
    // 3. صيغ صريحة عبر سطرين في جداول ناجز
    new RegExp(
      `(?:تاريخ\\s+(?:الصك|صك\\s+الحكم|إصدار\\s+الصك|اصدار\\s+الصك|تحرير\\s+الصك|الحكم|الوثيقة|السند)|تاريخ\\s+الصك\\s+الهجري|تاريخه)[ \\t]*[:：\\-(]?\\s*\\n\\s*(${HIJRI_ANY_DATE_CORE})`,
      'i'
    ),
    new RegExp(
      `(${HIJRI_ANY_DATE_CORE})[ \\t]*[:：\\-]?\\s*\\n\\s*(?:تاريخ\\s+(?:الصك|صك\\s+الحكم|إصدار\\s+الصك|اصدار\\s+الصك|الحكم|الوثيقة))`,
      'i'
    ),
    // 4. ترويسة "التاريخ" في أعلى الصك أو صيغ إصدار وتحرير الحكم
    new RegExp(`(?:^|\\n|\\s)التاريخ[ \\t]*[:：\\-(]?\\s*(?:\\n\\s*)?(${HIJRI_ANY_DATE_CORE})`, 'i'),
    new RegExp(`(${HIJRI_ANY_DATE_CORE})[ \\t]*[:：\\-]?[ \\t]*التاريخ(?:\\s|$|\\n)`, 'i'),
    new RegExp(
      `(?:صدر\\s+(?:هذا\\s+)?الحكم\\s+(?:في|بتاريخ)|حرر\\s+(?:في|بتاريخ)|صادر\\s+بتاريخ|بتاريخ\\s+إصدار(?:ه)?)[ \\t]*[:：\\-(]?[ \\t]*(${HIJRI_ANY_DATE_CORE})`,
      'i'
    ),
  ];

  for (const rx of explicitPatterns) {
    const m = normText.match(rx);
    if (m && m[1]) {
      const formatted = formatExtractedHijriDate(m[1]);
      if (formatted !== M) return formatted;
    }
  }

  // 5. الترويسة الأولى أو التذييل الأخير (مع استبعاد تواريخ العقود والميلاد والحوالات)
  const genericPatterns: RegExp[] = [
    new RegExp(`(?:بتاريخ|وتاريخ)[ \\t]*[:：\\-(]?[ \\t]*(${HIJRI_ANY_DATE_CORE})`, 'i'),
    new RegExp(`(${HIJRI_NUMERIC_DATE_CORE}\\s*هـ?)`, 'i'),
    new RegExp(`(${HIJRI_NAMED_DATE_CORE}\\s*هـ?)`, 'i'),
  ];

  for (const scope of [headText, tailText]) {
    if (!scope) continue;
    for (const rx of genericPatterns) {
      const found = extractDateExcludingNarrative(scope, rx, formatExtractedHijriDate);
      if (found !== M) return found;
    }
  }

  return M;
}

function extractGregorianDeedDate(normText: string): string {
  const headText = normText.slice(0, 1800);
  const tailText = normText.length > 2200 ? normText.slice(-2200) : '';
  const explicitPatterns: RegExp[] = [
    new RegExp(
      `(?:تاريخ\\s+(?:الصك\\s+)?الميلادي|التاريخ\\s+الميلادي|الموافق|ميلادي)[ \\t]*[:：\\-(]?[ \\t]*(${GREGORIAN_NUMERIC_DATE_CORE}(?:\\s*م)?)`,
      'i'
    ),
    new RegExp(
      `(${GREGORIAN_NUMERIC_DATE_CORE}(?:\\s*م)?)[ \\t]*[:：\\-]?[ \\t]*(?:الموافق|التاريخ\\s+الميلادي|ميلادي)`,
      'i'
    ),
    new RegExp(
      `(?:تاريخ\\s+(?:الصك\\s+)?الميلادي|التاريخ\\s+الميلادي|الموافق|ميلادي)[ \\t]*[:：\\-(]?\\s*\\n\\s*(${GREGORIAN_NUMERIC_DATE_CORE}(?:\\s*م)?)`,
      'i'
    ),
    new RegExp(
      `(?:تاريخ\\s+(?:الصك|الحكم)|صدر\\s+(?:هذا\\s+)?الحكم\\s+بتاريخ)[ \\t]*[:：\\-(]?[ \\t]*(${GREGORIAN_NUMERIC_DATE_CORE}(?:\\s*م)?)`,
      'i'
    ),
  ];

  for (const rx of explicitPatterns) {
    const found = extractDateExcludingNarrative(normText, rx, formatExtractedGregorianDate);
    if (found !== M) return found;
  }

  const tailHeadRx = new RegExp(`(${GREGORIAN_NUMERIC_DATE_CORE}\\s*م)`, 'i');
  for (const scope of [headText, tailText]) {
    if (!scope) continue;
    const found = extractDateExcludingNarrative(scope, tailHeadRx, formatExtractedGregorianDate);
    if (found !== M) return found;
  }
  return M;
}

function looksLikeCalendarDate(val: string): boolean {
  return (
    /^(?:1[34]|19|20)\d{2}[\/\-\.](?:1[0-2]|0?[1-9])[\/\-\.](?:3[01]|[12]\d|0?[1-9])$/.test(val) ||
    /^(?:3[01]|[12]\d|0?[1-9])[\/\-\.](?:1[0-2]|0?[1-9])[\/\-\.](?:1[34]|19|20)\d{2}$/.test(val)
  );
}

function extractIdNumberValue(text: string, patterns: RegExp[]): string {
  for (const regex of patterns) {
    const match = text.match(regex);
    if (match && match[1]) {
      const cleaned = cleanSnippet(match[1]);
      if (cleaned !== M && !looksLikeCalendarDate(cleaned)) {
        return cleaned;
      }
    }
  }
  return M;
}

function extractLabeledValue(
  text: string,
  forwardPatterns: RegExp[],
  reversePatterns: RegExp[] = []
): string {
  const direct = extractMatch(text, forwardPatterns);
  if (direct !== M) return direct;
  return extractMatch(text, reversePatterns);
}

export function extractCoreDeedFieldsFromText(rawText: string) {
  const normalizedArabic = normalizeExtractedArabicPdfText(rawText || '');
  const normText = normalizeArabicDigits(normalizedArabic).replace(/[\u064B-\u065F\u0670]/g, '');

  const deedNumber = extractIdNumberValue(normText, [
    /(?:رقم\s+الصك|صك\s+حكم\s+رقم|الصك\s+رقم|رقم\s+صك\s+الحكم|رقم\s+الوثيقة)[ \t]*[:：(]?[ \t]*([0-9][0-9\/\-]{2,29})/i,
    /([0-9][0-9\/\-]{3,29})[ \t]*[:：\-]?[ \t]*(?:رقم\s+الصك|رقم\s+صك\s+الحكم|صك\s+رقم)/i,
    /(?:رقم\s+الصك|صك\s+حكم\s+رقم|الصك\s+رقم|رقم\s+صك\s+الحكم|رقم\s+الوثيقة)[ \t]*[:：(]?\s*\n\s*([0-9][0-9\/\-]{2,29})/i,
    /([0-9][0-9\/\-]{3,29})[ \t]*[:：\-]?\s*\n\s*(?:رقم\s+الصك|رقم\s+صك\s+الحكم|صك\s+رقم)/i,
  ]);

  const caseNumber = extractIdNumberValue(normText, [
    /(?:رقم\s+القضية(?:\s+الأساسية|\s+الاساسية)?|القضية\s+رقم|المقيدة\s+برقم|رقم\s+الدعوى)[ \t]*[:：(]?[ \t]*([0-9][0-9\/\-]{2,29})/i,
    /([0-9][0-9\/\-]{3,29})[ \t]*[:：\-]?[ \t]*(?:رقم\s+القضية|القضية\s+رقم|رقم\s+الدعوى)/i,
    /(?:رقم\s+القضية(?:\s+الأساسية|\s+الاساسية)?|القضية\s+رقم|المقيدة\s+برقم|رقم\s+الدعوى)[ \t]*[:：(]?\s*\n\s*([0-9][0-9\/\-]{2,29})/i,
    /([0-9][0-9\/\-]{3,29})[ \t]*[:：\-]?\s*\n\s*(?:رقم\s+القضية|القضية\s+رقم|رقم\s+الدعوى)/i,
  ]);

  const courtName = extractMatch(normText, [
    /((?:المحكمة\s+(?:التجارية|الجزائية|العامة|العمالية|العليا|الإدارية|الادارية)|محكمة\s+(?:الأحوال\s+الشخصية|الاحوال\s+الشخصية|الاستئناف|التنفيذ))[^\n،\-\.]{0,55})/i,
    /(?:المحكمة|الجهة\s+القضائية)\s*[:：]\s*([^\n،]{3,70})/i,
  ]);

  const circuitName = extractMatch(normText, [
    /((?:الدائرة|دائرة)\s+(?:القضائية|التجارية|الجزائية|الحقوقية|العمالية|الاستئنافية|الأولى|الاولى|الثانية|الثالثة|الرابعة|الخامسة|السادسة|السابعة|الثامنة|التاسعة|العاشرة|المشتركة|الفردية|الأحوال)[^\n،\-\.]{0,50})/i,
    /(?:الدائرة(?:\s+القضائية)?)\s*[:：]\s*([^\n،]{3,60})/i,
    /((?:الدائرة|دائرة)\s+[^\n،\-\.]{3,45})/i,
  ]);

  const hijriDate = extractHijriDeedDate(normText);
  const gregorianDate = extractGregorianDeedDate(normText);
  const receiptDate = extractLabeledValue(
    normText,
    [
      new RegExp(
        `(?:تاريخ\\s+استلام(?:\\s+نسخة\\s+الحكم)?|تسليم\\s+نسخة\\s+الحكم|تاريخ\\s+التسليم|استلام\\s+الصك|إيداع\\s+الصك|ايداع\\s+الصك)\\s*[:：(]?\\s*(?:\\n\\s*)?(${HIJRI_ANY_DATE_CORE}|${GREGORIAN_NUMERIC_DATE_CORE}(?:\\s*م)?)`,
        'i'
      ),
    ],
    [
      new RegExp(
        `(${HIJRI_ANY_DATE_CORE}|${GREGORIAN_NUMERIC_DATE_CORE}(?:\\s*م)?)\\s*[:：\\-]?\\s*(?:\\n\\s*)?(?:تاريخ\\s+استلام|تسليم\\s+نسخة\\s+الحكم|استلام\\s+الصك)`,
        'i'
      ),
    ]
  );

  const cleanPartyName = (rawParty: string): string => {
    if (!rawParty || rawParty === M) return M;
    const stripped = rawParty
      .replace(
        /\s*(?:،|,|\||-)?\s*(?:هوية\s+وطنية|رقم\s+الهوية|سجل\s+مدني|سجل\s+تجاري|إقامة\s+رقم|الجنسية|سعودي\s+الجنسية|المقيم)[\s\S]*$/i,
        ''
      )
      .replace(/\s+/g, ' ')
      .replace(/^[:：\/\-–—\s]+|[:：\/\-–—\s]+$/g, '')
      .trim();
    return stripped.length >= 2 ? stripped : M;
  };

  const partyHeaderScope = normText.slice(0, 3500);
  const extractPartyWithFallback = (patterns: RegExp[]): string => {
    const fromHeader = cleanPartyName(extractMatch(partyHeaderScope, patterns));
    if (fromHeader !== M) return fromHeader;
    return cleanPartyName(extractMatch(normText, patterns));
  };

  const plaintiff = extractPartyWithFallback([
    /(?:اسم\s+المدّ?عي|المدّ?عي\s+العام|المدّ?عي|المدّ?عية|المستأنف|الشاكي)\s*[:：\/]\s*([^\n]{2,120})/i,
    /(?:المقامة\s+من(?:\s+قبل)?)\s*[:：\/]?\s*([^\n،]{3,110}?)(?=\s+(?:ضد|هوية|سجل|الجنسية|\n|$))/i,
    /(?:اسم\s+المدّ?عي|المدّ?عي|المدّ?عية)\s*\n\s*([^\n]{3,110})/i,
  ]);

  const defendant = extractPartyWithFallback([
    /(?:اسم\s+المدّ?عى\s+عليه|المدّ?عى\s+عليه|المدّ?عى\s+عليها|المتهم|المستأنف\s+ضده)\s*[:：\/]\s*([^\n]{2,120})/i,
    /(?:\sضد)\s*[:：\/]\s*([^\n،]{3,110}?)(?=\s+(?:هوية|سجل|الجنسية|\n|$))/i,
    /(?:اسم\s+المدّ?عى\s+عليه|المدّ?عى\s+عليه|المدّ?عى\s+عليها)\s*\n\s*([^\n]{3,110})/i,
  ]);

  const defendantId = extractMatch(normText, [
    /(?:هوية\s+وطنية|رقم\s+الهوية(?:\s+الوطنية)?|هوية\s+رقم|سجل\s+مدني|إقامة\s+رقم|اقامة\s+رقم|سجل\s+تجاري(?:\s+رقم)?)\s*[:：(]?\s*(?:\n\s*)?([0-9]{6,15})/i,
  ]);

  const nationality = extractMatch(normText, [
    /(?:الجنسية)\s*[:：\/]\s*([^\n،()]{2,35})/i,
    /(سعودي(?:\s+الجنسية)?|سعودية(?:\s+الجنسية)?|مصري\s+الجنسية|يمني\s+الجنسية|باكستاني\s+الجنسية|هندي\s+الجنسية|سوري\s+الجنسية|أردني\s+الجنسية)/i,
  ]);

  return {
    normalizedText: normalizedArabic,
    normText,
    deedNumber,
    caseNumber,
    courtName,
    circuitName,
    hijriDate,
    gregorianDate,
    receiptDate:
      receiptDate !== M && /1[34]\d{2}/.test(receiptDate)
        ? formatExtractedHijriDate(receiptDate)
        : receiptDate,
    plaintiff,
    defendant,
    defendantId,
    nationality,
  };
}

function extractClaimsOrChargesSummary(text: string): string {
  const patterns = [
    /(?:دعوى\s+المدعي\s+العام|لائحة\s+الدعوى\s+العامة|تتلخص\s+لائحة\s+الاتهام|التهمة\s+الموجهة|اتهمت\s+النيابة|ادعى\s+المدعي|تقدم\s+المدعي\s+بدعوى|يطلب\s+المدعي|طلبات\s+المدعي)[:：\s]*([\s\S]{20,700}?)(?=\n\s*(?:وبسؤال|وبعرض|فأجاب|الأسباب|حكمت\s+الدائرة|منطوق|$))/i,
    /(?:المطالبة\s+بـ?|يطالب\s+بـ?|اتهم\s+بـ?|أسندت\s+إليه\s+تهمة)([^\n]{15,350})/i,
  ];
  for (const rx of patterns) {
    const m = text.match(rx);
    if (m && (m[1] || m[0])) {
      const cleaned = cleanSnippet(m[1] || m[0]);
      if (cleaned !== M && cleaned.length >= 15) return cleaned;
    }
  }
  return M;
}

function extractFirstInstanceSummary(text: string): string {
  const patterns = [
    /(?:الحكم\s+الابتدائي|صك\s+الحكم\s+الابتدائي|حكم\s+الدائرة\s+الابتدائية|أصدرت\s+الدائرة[\s\S]{0,60}حكمها\s+الابتدائي|انتهت\s+الدائرة\s+في\s+حكمها\s+المعترض\s+عليه|قضى\s+الحكم\s+المعترض\s+عليه|بموجب\s+الصك\s+الابتدائي)[:：\s]*([\s\S]{15,600}?)(?=\n\s*(?:فلم\s+يرتض|فتقدم|واعترض|أسباب\s+الاستئناف|ولما\s+أحيلت|حكمت\s+دائرة\s+الاستئناف|$))/i,
    /(?:الصك\s+رقم\s+[0-9٠-٩\/\-]{4,25}[\s\S]{0,60}(?:القاضي\s+بـ?|المتضمن)[^\n]{15,350})/i,
  ];
  for (const rx of patterns) {
    const m = text.match(rx);
    if (m && (m[1] || m[0])) {
      const cleaned = cleanSnippet(m[0]);
      if (cleaned !== M && cleaned.length >= 15) return cleaned;
    }
  }
  return M;
}

function extractAppealReasonsAndEffect(text: string): string {
  const parts: string[] = [];
  const reasonsMatch = text.match(
    /(?:أسباب\s+(?:الاستئناف|الاعتراض)|وجاءت\s+لائحة\s+الاعتراض|تلخصت\s+لائحة\s+الاعتراض|اعترض\s+(?:المدعي|المدعى\s+عليه|المدعي\s+العام|المتهم|المستأنف)\s+(?:على\s+الحكم)?\s*(?:بما\s+ملخصه|على\s+أساس|لأسباب\s+حاصلها)?)[:：\s]*([\s\S]{15,500}?)(?=\n\s*(?:وبدراسة|وحيث\s+إن\s+دائرة\s+الاستئناف|لذلك\s+حكمت|حكمت\s+الدائرة|$))/i
  );
  if (reasonsMatch && reasonsMatch[1]) {
    const c = cleanSnippet(reasonsMatch[1]);
    if (c !== M) parts.push(`أسباب الاعتراض الواردة: ${c}`);
  }

  const effectIndicators: Array<{ rx: RegExp; label: string }> = [
    {
      rx: /تأييد\s+الحكم|تأييد\s+ما\s+انتهت\s+إليه|قبول\s+الاستئناف\s+شكلاً\s+ورفضه\s+موضوعاً|رفض\s+الاعتراض\s+وتأييد/i,
      label: 'أثر الاستئناف: تأييد الحكم الابتدائي كما ورد في منطوق دائرة الاستئناف.',
    },
    {
      rx: /تعديل\s+(?:الحكم|العقوبة|المنطوق)|تخفيف\s+(?:العقوبة|الحكم|السجن)|تشديد\s+(?:العقوبة|الحكم|السجن)|الاكتفاء\s+بمدة\s+التوقيف|الاكتفاء\s+بالسجن/i,
      label: 'أثر الاستئناف: تعديل في الحكم الابتدائي (تخفيف/تشديد/تعديل جزئي في البنود أو العقوبات).',
    },
    {
      rx: /إلغاء\s+الحكم|نقض\s+الحكم|فسخ\s+الحكم|إعادة\s+القضية\s+للدائرة\s+الابتدائية/i,
      label: 'أثر الاستئناف: إلغاء/نقض الحكم الابتدائي أو إعادة النظر فيه.',
    },
  ];
  for (const ind of effectIndicators) {
    if (ind.rx.test(text)) {
      parts.push(ind.label);
      break;
    }
  }

  return parts.length > 0 ? parts.join(' — ') : M;
}

function extractFinalityAndEnforcementStatus(text: string): string {
  const safeText = text
    .replace(/غير\s+(?:نهائي|قطعي|واجب\s+النفاذ|واجب\s+التنفيذ|مكتسب\s+(?:لل)?قطعية)/gu, '')
    .replace(/لم\s+يكتسب\s+(?:الحكم\s+)?(?:الصفة\s+)?(?:النهائية|القطعية)/gu, '');

  const markers: string[] = [];
  if (
    /الصيغة\s+التنفيذية|تذييل\s+الصك\s+بالصيغة\s+التنفيذية|مذيل\s+بالصيغة\s+التنفيذية|ذ[ُ]?ي[ّ]?ل\s+بالصيغة\s+التنفيذية|ي[ُ]?طلب\s+من\s+كافة\s+الوزارات\s+والأجهزة\s+الحكومية|استعمال\s+القوة\s+الجبرية|سند\s+تنفيذي|واجب\s+(?:التنفيذ|النفاذ)|صالح\s+للتنفيذ/u.test(
      safeText
    )
  ) {
    markers.push('الصك مذيّل بالصيغة التنفيذية أو واجب التنفيذ/النفاذ وفق ما ورد في النص');
  }
  if (
    /اكتسب(?:ت)?\s+(?:الحكم\s+)?(?:الصفة\s+)?(?:النهائية|القطعية)|مكتسب(?:ة)?\s+(?:لل)?قطعية|اكتساب(?:ه)?\s+(?:الصفة\s+)?(?:النهائية|القطعية)|أصبح\s+(?:الحكم\s+)?(?:نهائياً|نهائيا|قطعياً|قطعيا)|صار\s+(?:الحكم\s+)?(?:نهائياً|قطعياً)|بات\s+(?:الحكم\s+)?(?:نهائياً|قطعياً)|حاز\s+(?:قوة\s+الأمر\s+المقضي|الحجية)|حكم\s+(?:نهائي|قطعي)|قطعي\s+بمضي\s+المدة|بمضي\s+(?:المدة|مدة\s+الاعتراض)|بفوات\s+(?:مدة|ميعاد)\s+الاعتراض/u.test(
      safeText
    )
  ) {
    markers.push('الحكم مكتسب للصفة النهائية / القطعية وفق ما ورد صراحة في الصك');
  }
  if (/محكمة\s+الاستئناف|الدائرة\s+الاستئنافية|دائرة\s+الاستئناف|تأييد\s+الحكم|مؤيد\s+من\s+(?:محكمة\s+)?الاستئناف|بتأييد\s+(?:محكمة\s+)?الاستئناف/u.test(safeText)) {
    markers.push('صادر من أو مؤيَّد من محكمة الاستئناف');
  }
  if (/المحكمة\s+العليا/u.test(safeText)) {
    markers.push('وردت إشارة للمحكمة العليا / النقض');
  }
  if (/نفاذ\s+معجل|النفاذ\s+المعجل/u.test(safeText)) {
    markers.push('مشمول بالنفاذ المعجل');
  }
  if (
    markers.length === 0 &&
    /يقبل\s+الاعتراض|حق\s+الاعتراض|خلال\s+(?:ثلاثين|30|عشرة|10)\s+يوماً/u.test(safeText)
  ) {
    markers.push('أُشير في النص إلى مهلة الاعتراض النظامية (يُلزم التحقق من انقضائها من تاريخ الاستلام)');
  }
  return markers.length > 0 ? markers.join(' • ') : M;
}

function detectGenericDeedAmbiguityPoints(params: {
  normText: string;
  verdict: string;
  penalties: { السجن: string; الغرامة: string; المنع_من_السفر: string; المصادرة: string; اشياء_اخرى: string };
  firstInstanceSummary: string;
  appealEffect: string;
  receiptDate: string;
  hijriDate: string;
  isCriminal: boolean;
}): string[] {
  const { normText, verdict, penalties, firstInstanceSummary, appealEffect, receiptDate, hijriDate, isCriminal } = params;
  const points: string[] = [];

  const hasPrison = penalties.السجن !== M || /السجن|الحبس|مدة\s+سجن/i.test(verdict);
  const hasTravelBan = penalties.المنع_من_السفر !== M || /منع(?:ه|ها)?\s+من\s+السفر/i.test(verdict);
  const hasFine = penalties.الغرامة !== M || /غرامة/i.test(verdict);
  const hasConfiscation = penalties.المصادرة !== M || /مصادرة|إتلاف/i.test(verdict);
  const hasPriorDetentionMention = /التوقيف|الموقوف|مدة\s+إيقافه|مدة\s+توقيفه|تحتسب\s+مدة/i.test(normText);

  if (hasPrison) {
    if (!hasPriorDetentionMention) {
      points.push(
        'احتساب مدة السجن والتوقيف السابق: لم يرد في الجزء المقروء بيان صريح لتاريخ بدء احتساب مدة السجن أو خصم مدة التوقيف السابقة على ذمة القضية، مما يستدعي التحقق من ملف التوقيف وتوضيح بداية الاحتساب.'
      );
    } else {
      points.push(
        'تدقيق احتساب مدة السجن والتوقيف: ورد ذكر للسجن والتوقيف في الصك؛ يلزم التحقق الحسابي من تاريخ بدء التوقيف الفعلي وتطابق المدة المحسوبة مع منطوق الحكم.'
      );
    }
  }

  if (hasTravelBan) {
    const specifiesStart = /بعد\s+(?:انتهاء|انقضاء|خروجه\s+من)\s+(?:السجن|المحكومية)|من\s+تاريخ\s+انتهاء/i.test(verdict);
    if (!specifiesStart && hasPrison) {
      points.push(
        'بداية سريان العقوبة التبعية (المنع من السفر): تضمّن الحكم عقوبة سجن ومنعاً من السفر دون توضيح قاطع في المنطوق لتاريخ بدء سريان المنع من السفر (هل يبدأ بعد انقضاء السجن أم من تاريخ اكتساب القطعية)، وهو موضع يستدعي الإيضاح.'
      );
    } else if (hasTravelBan) {
      points.push(
        'نطاق وسريان المنع من السفر: التحقق من تاريخ بدء وانتهاء مدة المنع من السفر وارتباطه بانتهاء العقوبة الأصلية.'
      );
    }
  }

  const penaltyCount = [hasPrison, hasTravelBan, hasFine, hasConfiscation, penalties.اشياء_اخرى !== M].filter(Boolean).length;
  if (isCriminal && penaltyCount >= 2) {
    points.push(
      'تعدد العقوبات الأصلية والتبعية: تضمّن الصك أكثر من عقوبة (مثل السجن مع الغرامة أو المنع من السفر أو المصادرة)، مما يستدعي التحقق من حدود كل عقوبة وآلية تنفيذها وعدم التداخل بين الحق العام والخاص.'
    );
  }

  if (firstInstanceSummary !== M && appealEffect !== M) {
    if (/تعديل|تخفيف|تشديد|إلغاء|نقض/i.test(appealEffect)) {
      points.push(
        'أثر الاستئناف على الحكم الابتدائي: تضمّن الصك تعديلاً أو إلغاءً للحكم الابتدائي؛ يلزم مطابقة جميع بنود الحكم الابتدائي مع منطوق الاستئناف للتحقق من مصير كل بند وعقوبة أصلية وتبعية لم يُنص عليها صراحةً في التعديل.'
      );
    }
  }

  const amountMatches = Array.from(
    new Set((normText.match(/[0-9,]{3,}\s*(?:ريال|ر\.س)/g) || []).map((m) => m.replace(/\s+/g, ' ').trim()))
  );
  if (amountMatches.length >= 2) {
    points.push(
      `تعدد المبالغ المالية في الصك (${amountMatches.slice(0, 3).join('، ')}): يُنصح بالمراجعة الحسابية الدقيقة للمبلغ المحكوم به مقارنة بالمطالبات والدفعات السابقة أو أتعاب المحاماة.`
    );
  }

  if (receiptDate === M) {
    points.push(
      `تاريخ استلام نسخة الحكم غير ظاهر في نص الصك (تاريخ الصك المستخرج: ${hijriDate})؛ يلزم التحقق من تاريخ تسليم الصك الفعلي في منصة ناجز لضبط المواعيد النظامية بدقة.`
    );
  }

  return points;
}

/**
 * استكمال الحقول المفقودة في نتيجة التحليل (مثل تاريخ الصك أو رقمه) من النص المقروء السليم
 * وإعادة احتساب مدد الاعتراض بدقة إذا اكتمل التاريخ.
 */
export function supplementDeedResultWithLocalText(
  deedResult: any,
  cleanText: string,
  userPartyRole: UserPartyRole = 'unspecified'
): any {
  if (!deedResult || typeof deedResult !== 'object' || !cleanText || cleanText.trim().length < 20) {
    return deedResult;
  }

  const isMissingVal = (v: any): boolean => {
    if (typeof v !== 'string') return true;
    const t = v.trim();
    return (
      !t ||
      t === M ||
      t.includes('غير مذكور') ||
      t.includes('غير محدد') ||
      t.includes('غير واضح') ||
      t === '-' ||
      t === 'N/A'
    );
  };

  const extracted = extractCoreDeedFieldsFromText(cleanText);
  const caseData = { ...(deedResult.بيانات_القضية || {}) };
  const parties = { ...(deedResult.الاطراف || {}) };
  let dateWasPatched = false;
  let anyPatched = false;

  const patchCase = (key: string, candidate: string, isDate = false) => {
    if (isMissingVal(caseData[key]) && !isMissingVal(candidate)) {
      caseData[key] = candidate;
      anyPatched = true;
      if (isDate) dateWasPatched = true;
    }
  };

  patchCase('رقم_الصك', extracted.deedNumber);
  patchCase('رقم_القضية', extracted.caseNumber);
  patchCase('المحكمة', extracted.courtName);
  patchCase('الدائرة', extracted.circuitName);
  patchCase('تاريخ_الصك_هجري', extracted.hijriDate, true);
  patchCase('تاريخ_الصك_ميلادي', extracted.gregorianDate, true);
  patchCase('تاريخ_استلام_النسخة', extracted.receiptDate, true);

  if (isMissingVal(parties.المدعي) && !isMissingVal(extracted.plaintiff)) {
    parties.المدعي = extracted.plaintiff;
    anyPatched = true;
  }
  if (isMissingVal(parties.المدعى_عليه) && !isMissingVal(extracted.defendant)) {
    parties.المدعى_عليه = extracted.defendant;
    anyPatched = true;
  }
  if (isMissingVal(parties.رقم_هوية_المدعى_عليه) && !isMissingVal(extracted.defendantId)) {
    parties.رقم_هوية_المدعى_عليه = extracted.defendantId;
    anyPatched = true;
  }
  if (isMissingVal(parties.الجنسية) && !isMissingVal(extracted.nationality)) {
    parties.الجنسية = extracted.nationality;
    anyPatched = true;
  }

  let verdictWasPatched = false;
  let finalityWasPatched = false;

  let verdict = deedResult.منطوق_الحكم_حرفيا;
  if (isMissingVal(verdict)) {
    const localVerdict = extractVerbatimVerdict(extracted.normalizedText);
    if (!isMissingVal(localVerdict)) {
      verdict = localVerdict;
      anyPatched = true;
      verdictWasPatched = true;
    }
  }

  let firstInstance = deedResult.ملخص_الحكم_الابتدائي;
  if (isMissingVal(firstInstance)) {
    const localFirst = extractFirstInstanceSummary(extracted.normalizedText);
    if (!isMissingVal(localFirst)) {
      firstInstance = localFirst;
      anyPatched = true;
    }
  }

  let appealEffect = deedResult.اسباب_الاستئناف_واثره;
  if (isMissingVal(appealEffect)) {
    const localAppeal = extractAppealReasonsAndEffect(extracted.normalizedText);
    if (!isMissingVal(localAppeal)) {
      appealEffect = localAppeal;
      anyPatched = true;
    }
  }

  let enforcementStatus = deedResult.حالة_الصيغة_التنفيذية;
  let isFinalField = deedResult.هل_الحكم_نهائي;
  let finalityDescField = deedResult.الصفة_النهائية;
  const localEnf = extractFinalityAndEnforcementStatus(extracted.normText);
  const localProvesFinality =
    !isMissingVal(localEnf) &&
    /القطعية|النهائية|الصيغة\s+التنفيذية|واجب\s+(?:التنفيذ|النفاذ)|مؤيَّد\s+من\s+محكمة\s+الاستئناف/u.test(
      localEnf
    );

  if (isMissingVal(enforcementStatus) && !isMissingVal(localEnf)) {
    enforcementStatus = localEnf;
    anyPatched = true;
    finalityWasPatched = true;
  } else if (
    localProvesFinality &&
    !/القطعية|النهائية|الصيغة\s+التنفيذية|واجب\s+(?:التنفيذ|النفاذ)/u.test(String(enforcementStatus || ''))
  ) {
    enforcementStatus = localEnf;
    anyPatched = true;
    finalityWasPatched = true;
  }

  if (localProvesFinality) {
    if (isMissingVal(isFinalField) || /^(?:لا|غير\s+نهائي|غير\s+قطعي|ابتدائي)/u.test(String(isFinalField || '').trim())) {
      isFinalField = localEnf.includes('الصيغة التنفيذية')
        ? 'نعم — حكم نهائي واجب التنفيذ (مذيّل بالصيغة التنفيذية)'
        : 'نعم — حكم نهائي مكتسب القطعية بموجب الصك';
      anyPatched = true;
      finalityWasPatched = true;
    }
    if (
      isMissingVal(finalityDescField) ||
      !/القطعية|النهائية|التنفيذية/u.test(String(finalityDescField || ''))
    ) {
      finalityDescField = localEnf;
      anyPatched = true;
      finalityWasPatched = true;
    }
  }

  const existingAmbiguities = Array.isArray(deedResult.نقاط_الغموض_والتباين)
    ? deedResult.نقاط_الغموض_والتباين.filter((x: any) => !isMissingVal(x))
    : [];
  let ambiguityPoints = existingAmbiguities;
  if (ambiguityPoints.length === 0) {
    const localPenalties = detectPenalties(extracted.normText);
    const localCaseType = detectCaseType(extracted.normText);
    const localAmbig = detectGenericDeedAmbiguityPoints({
      normText: extracted.normText,
      verdict: String(verdict || ''),
      penalties: localPenalties,
      firstInstanceSummary: String(firstInstance || M),
      appealEffect: String(appealEffect || M),
      receiptDate: String(caseData.تاريخ_استلام_النسخة || M),
      hijriDate: String(caseData.تاريخ_الصك_هجري || M),
      isCriminal:
        localCaseType === 'جزائية' ||
        String(caseData.نوع_القضية || '').includes('جزائي') ||
        String(caseData.المحكمة || '').includes('الجزائية'),
    });
    if (localAmbig.length > 0) {
      ambiguityPoints = localAmbig;
      anyPatched = true;
    }
  }

  if (!anyPatched) return deedResult;

  const mergedPayload = {
    ...deedResult,
    بيانات_القضية: caseData,
    الاطراف: parties,
    منطوق_الحكم_حرفيا: verdict,
    ملخص_الحكم_الابتدائي: firstInstance || M,
    اسباب_الاستئناف_واثره: appealEffect || M,
    حالة_الصيغة_التنفيذية: enforcementStatus || M,
    هل_الحكم_نهائي: isFinalField || deedResult.هل_الحكم_نهائي,
    الصفة_النهائية: finalityDescField || deedResult.الصفة_النهائية,
    نقاط_الغموض_والتباين: ambiguityPoints,
    // إزالة فحص المدد القديم عند تصحيح التاريخ أو المنطوق أو القطعية ليُعاد حسابه بدقة
    فحص_مدد_الاعتراض:
      dateWasPatched || verdictWasPatched || finalityWasPatched
        ? undefined
        : deedResult.فحص_مدد_الاعتراض,
  };

  if (dateWasPatched || verdictWasPatched || finalityWasPatched) {
    return normalizeHighAccuracyDeedResult(mergedPayload, { userPartyRole });
  }
  return mergedPayload;
}

/**
 * تحليل نص صك حكم (مستخرج من PDF أو ملصوق) وإرجاع الكائن المهيكل HighAccuracyDeedAnalysis
 * بدقة حرفية ومنع كامل للتحريف، متوافق تماماً مع واجهة JudgmentDeedAnalyzerPage
 */
export function analyzeDeedTextToStructuredResult(
  rawText: string,
  options?: { userPartyRole?: UserPartyRole; fileName?: string }
) {
  const core = extractCoreDeedFieldsFromText(rawText);
  const text = core.normalizedText;
  const userPartyRole: UserPartyRole = options?.userPartyRole || 'unspecified';

  const {
    deedNumber,
    caseNumber,
    courtName,
    circuitName,
    hijriDate,
    gregorianDate,
    receiptDate,
    plaintiff,
    defendant,
    defendantId,
    nationality,
  } = core;

  const caseType = detectCaseType(core.normText);
  const verbatimVerdict = extractVerbatimVerdict(text);
  const facts = extractFactsSection(text);
  const expertReportExtracted = extractExpertReportSection(text);
  const judicialReasonsExtracted = extractJudicialReasonsSection(text);
  const claimsOrCharges = extractClaimsOrChargesSummary(text);
  const firstInstanceSummary = extractFirstInstanceSummary(text);
  const appealReasonsAndEffect = extractAppealReasonsAndEffect(text);
  const finalityAndEnforcementStatus = extractFinalityAndEnforcementStatus(core.normText);
  const evidenceItems = extractEvidenceItems(core.normText);
  const penalties = detectPenalties(core.normText);

  const citedArticles = extractAllMatches(
    core.normText,
    /(?:المادة|المواد)\s*\(?[0-9]+(?:\s*[و،,\/\-]\s*[0-9]+)*\)?(?:\s+من\s+نظام\s+[^\n،\.]{3,45})?/g,
    10
  );

  // تمرير الترويسة الأولى + التذييل الأخير بالكامل لفحص القطعية والصيغة التنفيذية على الصفحات الأخيرة
  const headTailForFinality =
    core.normText.length > 8500
      ? `${core.normText.slice(0, 2500)}\n${core.normText.slice(-6000)}`
      : core.normText;

  const deadlineEval = evaluateSaudiAppealDeadline({
    hijriDate: hijriDate !== M ? hijriDate : undefined,
    gregorianDate: gregorianDate !== M ? gregorianDate : undefined,
    receiptDate: receiptDate !== M ? receiptDate : undefined,
    circuitType: caseType !== M ? caseType : undefined,
    courtName: courtName !== M ? courtName : undefined,
    verdictText: verbatimVerdict !== M ? verbatimVerdict : undefined,
    finalityText: `${finalityAndEnforcementStatus !== M ? finalityAndEnforcementStatus : ''} ${headTailForFinality}`,
  });

  const isFinal =
    deadlineEval.isDeadlineExceeded ||
    deadlineEval.isFinalByText ||
    deadlineEval.isSupremeCourtFinal;

  const isAppellate = deadlineEval.isAppellateDeed;
  const isSupreme = deadlineEval.isSupremeCourtFinal;
  const isCriminal = caseType === 'جزائية' || courtName.includes('الجزائية');

  const ambiguityPoints = detectGenericDeedAmbiguityPoints({
    normText: core.normText,
    verdict: verbatimVerdict,
    penalties,
    firstInstanceSummary,
    appealEffect: appealReasonsAndEffect,
    receiptDate,
    hijriDate,
    isCriminal,
  });

  const finalityLabel = isSupreme
    ? 'حكم نهائي بات صادر من المحكمة العليا'
    : isFinal
      ? finalityAndEnforcementStatus.includes('الصيغة التنفيذية')
        ? 'نعم — حكم نهائي واجب التنفيذ (مذيّل بالصيغة التنفيذية)'
        : 'نعم — حكم نهائي / تجاوز مدة الاعتراض'
      : deadlineEval.statusCode === 'unknown_date'
        ? 'يلزم التحقق من تاريخ استلام نسخة الصك في منصة ناجز'
        : 'حكم ابتدائي قابل للاعتراض ضمن المدة النظامية';

  const appealGuidance = isSupreme
    ? 'الحكم صادر من المحكمة العليا وهو نهائي بات لا يقبل الاستئناف ولا النقض.'
    : isAppellate
      ? isCriminal
        ? 'الحكم صادر من محكمة الاستئناف في قضية جزائية؛ لا يجوز استئنافه مجدداً، والطريق النظامي الوحيد للطعن عليه (إن استوفى شروطه ومدته) هو طلب النقض أمام المحكمة العليا وفق المادة (198) من نظام الإجراءات الجزائية، أو التماس إعادة النظر وفق المادة (204) عند توافر حالاته الحصرية.'
        : 'الحكم صادر من محكمة الاستئناف؛ لا يجوز استئنافه مجدداً، والطريق النظامي الوحيد للطعن عليه (إن استوفى شروطه ومدته) هو طلب النقض أمام المحكمة العليا وفق المادة (193) من نظام المرافعات الشرعية.'
      : isFinal
        ? isCriminal
          ? `انقضت مدة الاعتراض النظامية (${deadlineEval.daysAllowed} يوماً) أو اكتسب الحكم الصفة النهائية؛ ينتقل النظر للمسارات الاستثنائية كالتماس إعادة النظر وفق المادة (204) من نظام الإجراءات الجزائية أو طلب التفسير/التصحيح عند وجود غموض في المدد أو العقوبات.`
          : `انقضت مدة الاعتراض النظامية (${deadlineEval.daysAllowed} يوماً) أو اكتسب الحكم الصفة النهائية؛ ينتقل النظر للمسارات الاستثنائية كالتماس إعادة النظر وفق المادة (200) من نظام المرافعات الشرعية عند توافر إحدى الحالات السبع.`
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
    finalityAndEnforcementStatus !== M ? `حالة النهائية والتنفيذ: ${finalityAndEnforcementStatus}.` : '',
    `حالة المدة والاعتراض: ${deadlineEval.statusLabel} (${deadlineEval.statusDetail}).`,
    'ملاحظة الدقة: جرى استخراج البيانات من النص المقروء حرفياً دون اختلاق، وأي خانة لم ترد بالنص أُشير إليها بـ (غير مذكور في نص الصك المرفق).',
  ]
    .filter(Boolean)
    .join(' ');

  const chargesCombined = [
    claimsOrCharges !== M ? claimsOrCharges : '',
    citedArticles.length > 0 ? `المواد المذكورة: ${citedArticles.join(' • ')}` : '',
  ]
    .filter(Boolean)
    .join(' — ');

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
      المدعي:
        plaintiff !== M
          ? plaintiff
          : isCriminal && /النيابة\s+العامة|المدعي\s+العام/i.test(core.normText)
            ? 'النيابة العامة / المدعي العام'
            : M,
      المدعى_عليه: defendant,
      رقم_هوية_المدعى_عليه: defendantId,
      الجنسية: nationality,
    },
    الوقائع: facts,
    التهمة_والمادة_النظامية: chargesCombined || M,
    ملخص_الحكم_الابتدائي: firstInstanceSummary,
    اسباب_الاستئناف_واثره: appealReasonsAndEffect,
    حالة_الصيغة_التنفيذية: finalityAndEnforcementStatus,
    نقاط_الغموض_والتباين: ambiguityPoints,
    الادلة: evidenceItems,
    منطوق_الحكم_حرفيا: verbatimVerdict,
    العقوبات: penalties,
    التكييف_الشرعي_والنظامي: {
      طبيعة_النزاع:
        caseType !== M
          ? `دعوى ${caseType}${isSupreme ? ' (محكمة عليا)' : isAppellate ? ' (استئناف)' : ' (ابتدائي)'} وفق بيانات الصك المرفق`
          : M,
      الاساس_الشرعي_والنظامي:
        citedArticles.length > 0
          ? `استند النص المرفق إلى: ${citedArticles.join('، ')} (النظام الإجرائي الحاكم: ${isCriminal ? 'نظام الإجراءات الجزائية' : caseType === 'تجارية' ? 'نظام المحاكم التجارية ونظام المرافعات الشرعية' : 'نظام المرافعات الشرعية ونظام الإثبات'}).`
          : `لم تُذكر أرقام مواد نظامية صريحة في الجزء المقروء من الصك المرفق (النظام الإجرائي المرجعي لطبيعة الصك: ${isCriminal ? 'نظام الإجراءات الجزائية' : 'نظام المرافعات الشرعية'}).`,
      المواد_المذكورة_في_الصك: citedArticles.length > 0 ? citedArticles : [M],
    },
    تحليل_التسبيب_القضائي: {
      سلامة_الاستدلال_بالمواد:
        judicialReasonsExtracted !== M
          ? `أسباب الحكم الواردة في الصك: ${judicialReasonsExtracted}${
              citedArticles.length > 0 ? ` — (المواد المستند إليها: ${citedArticles.join('، ')})` : ''
            }`
          : citedArticles.length > 0
            ? `أشار الصك إلى (${citedArticles.length}) استناد/مادة نظامية؛ يُنصح بمطابقة انطباقها على وقائع الدعوى وأقوال الخصوم.`
            : 'لم يرد في النص المقروء استشهاد صريح بأرقام مواد نظامية محددة؛ يُفحص ما إذا كان في التسبيب قصور في بيان السند النظامي.',
      تقييم_تقارير_الخبرة:
        expertReportExtracted !== M
          ? expertReportExtracted
          : /تقرير\s+الخبير|تقرير\s+خبرة|خبرة\s+/i.test(text)
            ? 'وردت إشارة إلى تقرير خبرة في الصك؛ يلزم التحقق من تفاصيله ومناقشة الدائرة لملاحظات الأطراف عليه.'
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
        ...ambiguityPoints.slice(0, 2),
        citedArticles.length === 0
          ? 'عدم إبراز أرقام المواد النظامية المستند إليها بشكل صريح في النص المقروء (يُفحص كاحتمال قصور في التسبيب).'
          : 'يلزم التحقق من أن الدائرة ردت على كل دفع جوهري مؤثر أبداه الخصوم ولم تغفل طلباً منتجاً.',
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
    الصفة_النهائية:
      finalityAndEnforcementStatus !== M
        ? `${finalityAndEnforcementStatus} — ${deadlineEval.statusDetail}`
        : deadlineEval.statusDetail,
    الاستئناف_والنقض:
      appealReasonsAndEffect !== M ? `${appealReasonsAndEffect} — ${appealGuidance}` : appealGuidance,
    التماس_اعادة_النظر: {
      هل_يقبل_التماس: isFinal
        ? isCriminal
          ? 'يجوز بحث تقديم التماس إعادة النظر في الأحكام الجزائية النهائية عند تحقق إحدى الحالات الحصرية المنصوص عليها في المادة (204) من نظام الإجراءات الجزائية.'
          : 'يجوز بحث تقديم التماس إعادة النظر فقط عند تحقق إحدى الحالات السبع المنصوص عليها حصراً في المادة (200) من نظام المرافعات الشرعية.'
        : 'لا يُلجأ للالتماس ما دامت مدة الاعتراض بالاستئناف أو النقض قائمة؛ يُقدّم الاعتراض العادي أولاً.',
      السبب:
        'الالتماس طريق طعن غير عادي مقيد بحالات حصرية (مثل ظهور أوراق أو وقائع جديدة قاطعة بعد الحكم، أو غش، أو تزوير مستند بُني عليه الحكم، أو تناقض المنطوق).',
      الشروط_المطلوبة:
        'تقديم الالتماس خلال 30 يوماً من تاريخ العلم الثابت بالسبب المبيح، وإرفاق ما يثبت توافر الحالة النظامية بدقة.',
    },
    تنبيهات_الدقة: [
      ...ambiguityPoints,
      'تم إجراء الفحص المباشر على النص المستخرج من الصك حرفياً دون أي إضافة أو اختلاق، ويلزم مراجعة المختص وملف القضية الأصلي في منصة ناجز.',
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

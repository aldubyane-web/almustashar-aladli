/**
 * عميل المستشار العدلي المتصل بنقاط النهاية الخلفية (/api/gemini/*)
 * مع الإبقاء على محرك التحليل الاحتياطي الحرفي داخل المتصفح لضمان استمرارية العمل.
 */

import { MISSING_FIELD_TEXT, normalizeUserPartyRole } from '../../prompt.js';
import {
  ActiveDeedChatContext,
  AnalysisResult,
  DraftedMemorandumResult,
  LegalMemoCategoryId,
  LegalMemoContext,
  PostDeadlineAdvisory,
  PrioritizedRecommendation,
  UserPartyRole,
} from '../types/legal';
import {
  evaluateSaudiAppealDeadline,
  getTodaySaudiDates,
  MISSING_DATA_PLACEHOLDER,
} from './saudiDeadlineChecker';
import {
  buildStandardPostDeadlineAlternatives,
  detectDeedNature,
  evaluateProcedureAndStatuteSuitability,
  extractMissingFieldsChecklist,
  extractStructuredAmbiguitiesForMemo,
  generateZeroHallucinationFallbackMemo,
  hasMeaningfulMemoSource,
  LEGAL_MEMO_OPTIONS,
  MEMO_MANDATORY_DISCLAIMER,
  MEMO_MISSING_PLACEHOLDER,
} from './legalMemoTemplates';
import {
  normalizeAnalysisResult,
  normalizeHighAccuracyDeedResult,
  normalizePostDeadlineAdvisory,
  normalizePrioritizedRecommendations,
} from './deedNormalization';
import { generateSaudiLegalAnalysisFallback } from './fallbackLegalAnalyzer';
import {
  analyzeDeedTextToFormattedReport,
  analyzeDeedTextToStructuredResult,
  expandDeedDetailsInBrowser,
  explainSaudiStatuteArticleInBrowser,
  extractTextFromPdfFileInBrowser,
  PdfExtractionOutcome,
  RenderedPdfPageImage,
  renderPdfPagesToImagesInBrowser,
  supplementDeedResultWithLocalText,
} from './clientDeedAnalyzer';
import {
  analyzeDeedDirectInBrowser,
  analyzeGeneralDocumentDirectInBrowser,
  chatWithJudicialConsultantDirectInBrowser,
  draftLegalMemoDirectInBrowser,
  expandDeedDetailsDirectInBrowser,
  generatePlainLegalTextDirectInBrowser,
  getBrowserGeminiApiKey,
  isStaticHostOrigin,
} from './browserDirectGemini';

function resolveApiBaseUrl(): string {
  const raw = String(import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');
  if (!raw) return '';
  try {
    const parsed = new URL(raw);
    if (
      parsed.protocol === 'https:' ||
      (parsed.protocol === 'http:' &&
        (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1'))
    ) {
      return parsed.origin + parsed.pathname.replace(/\/+$/, '');
    }
  } catch {
    return '';
  }
  return '';
}

const API_BASE_URL = resolveApiBaseUrl();
const BROWSER_GEMINI_KEY = getBrowserGeminiApiKey();

function isLocalDevOrCloudBackendOrigin(): boolean {
  if (typeof window === 'undefined') return true;
  const host = window.location.hostname.toLowerCase();
  return (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host.endsWith('.run.app')
  );
}

let detectedNoBackendServer = false;

function shouldUseDirectBrowserGemini(): boolean {
  if (API_BASE_URL) return false;
  if (detectedNoBackendServer) return true;
  if (isStaticHostOrigin()) return true;
  if (BROWSER_GEMINI_KEY && !isLocalDevOrCloudBackendOrigin()) return true;
  return false;
}

interface GeminiApiCallResult<T> {
  data: T | null;
  ok: boolean;
  status: number | null;
  url: string;
  errorCode?: string;
  errorMessage?: string;
}

async function postGeminiApiDetailed<T>(
  endpoint: string,
  body: Record<string, any>
): Promise<GeminiApiCallResult<T>> {
  const url = API_BASE_URL ? `${API_BASE_URL}${endpoint}` : endpoint;
  if (shouldUseDirectBrowserGemini()) {
    return {
      data: null,
      ok: false,
      status: null,
      url,
      errorCode: 'STATIC_HOST_DIRECT_MODE',
      errorMessage: 'Static host detected with no VITE_API_BASE_URL; skipping /api/gemini/* POST.',
    };
  }
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

    const contentType = response.headers.get('content-type') || '';
    const rawBody = await response.text();
    let parsedJson: any = null;
    if (rawBody) {
      try {
        parsedJson = JSON.parse(rawBody);
      } catch {
        parsedJson = null;
      }
    }

    if (!response.ok || !parsedJson) {
      const isLikelyStaticHost =
        !API_BASE_URL &&
        (response.status === 404 ||
          response.status === 405 ||
          contentType.includes('text/html') ||
          rawBody.trim().startsWith('<!doctype') ||
          rawBody.trim().startsWith('<html'));

      if (isLikelyStaticHost) {
        detectedNoBackendServer = true;
      }

      const errorCode =
        parsedJson?.errorCode ||
        (isLikelyStaticHost
          ? 'STATIC_HOST_NO_API_BACKEND'
          : !response.ok
            ? `HTTP_${response.status}`
            : 'INVALID_JSON_RESPONSE');

      const errorMessage =
        parsedJson?.errorMessage ||
        (isLikelyStaticHost
          ? `Backend endpoint "${endpoint}" is unavailable on this static host (HTTP ${response.status}). GitHub Pages serves static files only; set GitHub Secret VITE_API_BASE_URL to your deployed Express backend (server.ts) with GEMINI_API_KEY configured on the server.`
          : `Request to ${url} failed (HTTP ${response.status} ${response.statusText || ''}).`);

      console.error(`[Gemini API Client Error] ${endpoint}`, {
        url,
        apiBaseUrlConfigured: Boolean(API_BASE_URL),
        httpStatus: response.status,
        statusText: response.statusText,
        contentType,
        errorCode,
        errorMessage,
        modelAttempted: parsedJson?.modelAttempted,
        responsePreview: rawBody.slice(0, 400),
      });

      return {
        data: parsedJson as T | null,
        ok: false,
        status: response.status,
        url,
        errorCode,
        errorMessage,
      };
    }

    return {
      data: parsedJson as T,
      ok: true,
      status: response.status,
      url,
    };
  } catch (err: any) {
    const errorMessage = err?.message || String(err || 'Network/CORS request failed');
    console.error(`[Gemini API Network/CORS Error] ${endpoint}`, {
      url,
      apiBaseUrlConfigured: Boolean(API_BASE_URL),
      errorName: err?.name,
      errorMessage,
      error: err,
    });
    return {
      data: null,
      ok: false,
      status: null,
      url,
      errorCode: 'NETWORK_OR_CORS_ERROR',
      errorMessage,
    };
  }
}

async function postGeminiApi<T>(endpoint: string, body: Record<string, any>): Promise<T | null> {
  const res = await postGeminiApiDetailed<T>(endpoint, body);
  return res.data;
}

function isMissingDeedField(val: any): boolean {
  if (typeof val !== 'string') return true;
  const trimmed = val.trim();
  return (
    !trimmed ||
    trimmed === MISSING_DATA_PLACEHOLDER ||
    trimmed === MISSING_FIELD_TEXT ||
    trimmed.includes('غير مذكور') ||
    trimmed.includes('غير محدد') ||
    trimmed.includes('غير واضح') ||
    trimmed === '-' ||
    trimmed === 'N/A'
  );
}

function hasCriticalMissingDeedFields(result: any): boolean {
  if (!result || typeof result !== 'object') return true;
  const c = result.بيانات_القضية || {};
  const missingBothDates =
    isMissingDeedField(c.تاريخ_الصك_هجري) && isMissingDeedField(c.تاريخ_الصك_ميلادي);
  const missingBothIds =
    isMissingDeedField(c.رقم_الصك) && isMissingDeedField(c.رقم_القضية);
  const missingVerdict = isMissingDeedField(result.منطوق_الحكم_حرفيا);
  return missingBothDates || missingBothIds || missingVerdict;
}

function mergeVisualDeedResult(
  primary: any,
  visual: any,
  userPartyRole: UserPartyRole
): any {
  if (!visual || typeof visual !== 'object') return primary;
  if (!primary || typeof primary !== 'object') return visual;

  const mergedCase = { ...(primary.بيانات_القضية || {}) };
  const visualCase = visual.بيانات_القضية || {};
  for (const key of Object.keys(visualCase)) {
    if (isMissingDeedField(mergedCase[key]) && !isMissingDeedField(visualCase[key])) {
      mergedCase[key] = visualCase[key];
    }
  }

  const mergedParties = { ...(primary.الاطراف || {}) };
  const visualParties = visual.الاطراف || {};
  for (const key of Object.keys(visualParties)) {
    if (isMissingDeedField(mergedParties[key]) && !isMissingDeedField(visualParties[key])) {
      mergedParties[key] = visualParties[key];
    }
  }

  const mergedPenalties = { ...(primary.العقوبات || {}) };
  const visualPenalties = visual.العقوبات || {};
  for (const key of Object.keys(visualPenalties)) {
    if (isMissingDeedField(mergedPenalties[key]) && !isMissingDeedField(visualPenalties[key])) {
      mergedPenalties[key] = visualPenalties[key];
    }
  }

  const pickBestText = (a: any, b: any) =>
    !isMissingDeedField(a) ? a : !isMissingDeedField(b) ? b : a;

  const primaryFinal = String(primary.هل_الحكم_نهائي || '');
  const visualFinal = String(visual.هل_الحكم_نهائي || '');
  const visualProvesFinal =
    /^(?:نعم|قطعي|نهائي|مكتسب|واجب)/u.test(visualFinal.trim()) ||
    /القطعية|الصيغة\s+التنفيذية|واجب\s+(?:النفاذ|التنفيذ)/u.test(
      `${visual.حالة_الصيغة_التنفيذية || ''} ${visual.الصفة_النهائية || ''}`
    );

  const mergedPayload = {
    ...primary,
    بيانات_القضية: mergedCase,
    الاطراف: mergedParties,
    العقوبات: mergedPenalties,
    الوقائع: pickBestText(primary.الوقائع, visual.الوقائع),
    التهمة_والمادة_النظامية: pickBestText(
      primary.التهمة_والمادة_النظامية,
      visual.التهمة_والمادة_النظامية
    ),
    ملخص_الحكم_الابتدائي: pickBestText(
      primary.ملخص_الحكم_الابتدائي,
      visual.ملخص_الحكم_الابتدائي
    ),
    اسباب_الاستئناف_واثره: pickBestText(
      primary.اسباب_الاستئناف_واثره,
      visual.اسباب_الاستئناف_واثره
    ),
    منطوق_الحكم_حرفيا: pickBestText(primary.منطوق_الحكم_حرفيا, visual.منطوق_الحكم_حرفيا),
    حالة_الصيغة_التنفيذية:
      visualProvesFinal && !isMissingDeedField(visual.حالة_الصيغة_التنفيذية)
        ? visual.حالة_الصيغة_التنفيذية
        : pickBestText(primary.حالة_الصيغة_التنفيذية, visual.حالة_الصيغة_التنفيذية),
    هل_الحكم_نهائي:
      visualProvesFinal && (!primaryFinal || /^(?:لا|غير|ابتدائي|حسب)/u.test(primaryFinal.trim()))
        ? visual.هل_الحكم_نهائي
        : pickBestText(primary.هل_الحكم_نهائي, visual.هل_الحكم_نهائي),
    الصفة_النهائية:
      visualProvesFinal && !isMissingDeedField(visual.الصفة_النهائية)
        ? visual.الصفة_النهائية
        : pickBestText(primary.الصفة_النهائية, visual.الصفة_النهائية),
    الاستئناف_والنقض: pickBestText(primary.الاستئناف_والنقض, visual.الاستئناف_والنقض),
    // إعادة احتساب فحص المدد من البيانات المدمجة الكاملة
    فحص_مدد_الاعتراض: undefined,
  };

  return normalizeHighAccuracyDeedResult(mergedPayload, {
    fallbackText: MISSING_FIELD_TEXT || MISSING_DATA_PLACEHOLDER,
    userPartyRole,
  });
}

/**
 * 1) تحليل صك الحكم (ملف PDF أو صورة أو نص) عبر الخادم
 *    مع فحص سلامة الترميز العربي في PDF والتحويل التلقائي لصفحات PDF إلى صور للتحليل البصري عند الحاجة
 */
export async function analyzeJudgmentDeedClient(params: {
  file?: File;
  fileBase64?: string;
  mimeType?: string;
  fileName?: string;
  documentText?: string;
  userPartyRole?: UserPartyRole;
}): Promise<{ result: any; totalPages?: number; extractedText?: string }> {
  const resolvedPartyRole = normalizeUserPartyRole(params.userPartyRole) as UserPartyRole;
  const hasFile = Boolean(params.fileBase64 && params.fileBase64.trim());
  const hasText = Boolean(params.documentText && params.documentText.trim().length >= 20);

  if (!hasFile && !hasText) {
    throw new Error('يرجى إرفاق ملف صك الحكم أو لصق نص الصك للتحليل.');
  }

  let effectiveMime = (params.mimeType || '').toLowerCase().trim();
  if (effectiveMime === 'image/jpg') effectiveMime = 'image/jpeg';
  if (!effectiveMime && params.fileName) {
    const lower = params.fileName.toLowerCase();
    if (lower.endsWith('.pdf')) effectiveMime = 'application/pdf';
    else if (lower.endsWith('.png')) effectiveMime = 'image/png';
    else if (lower.endsWith('.webp')) effectiveMime = 'image/webp';
    else if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) effectiveMime = 'image/jpeg';
  }

  const isPdfUpload = Boolean(params.file && effectiveMime === 'application/pdf');
  let extractedPdf: PdfExtractionOutcome | null = null;
  let renderedPageImages: RenderedPdfPageImage[] = [];
  let totalPages: number | undefined;

  if (isPdfUpload && params.file) {
    try {
      extractedPdf = await extractTextFromPdfFileInBrowser(params.file);
      totalPages = extractedPdf.totalPages;
      if (extractedPdf.isGarbled) {
        const rendered = await renderPdfPagesToImagesInBrowser(params.file, 12);
        renderedPageImages = rendered.images;
        if (rendered.totalPages) totalPages = rendered.totalPages;
      }
    } catch (pdfInspectErr) {
      console.warn('[PDF Pre-Inspection Warning]', pdfInspectErr);
    }
  }

  const cleanLocalPdfText =
    extractedPdf && !extractedPdf.isGarbled && extractedPdf.text.length >= 25
      ? extractedPdf.text
      : '';

  // عند طول النص، نحتفظ بالترويسة الأولى + التذييل الأخير بالكامل لعدم بتر المنطوق وتأكيد القطعية في الصفحات الأخيرة
  const preserveHeadAndTailText = (txt: string, maxLen = 60000): string => {
    if (txt.length <= maxLen) return txt;
    const headLen = 35000;
    const tailLen = maxLen - headLen;
    return `${txt.slice(0, headLen)}\n\n[... تم اختصار منتصف النص الطويل مع الإبقاء الكامل على الصفحات الأولى والأخيرة ...]\n\n${txt.slice(-tailLen)}`;
  };

  const requestDocumentText =
    params.documentText && params.documentText.trim().length >= 20
      ? preserveHeadAndTailText(params.documentText, 60000)
      : cleanLocalPdfText
        ? preserveHeadAndTailText(cleanLocalPdfText, 60000)
        : undefined;

  const serverRes = shouldUseDirectBrowserGemini()
    ? await analyzeDeedDirectInBrowser({
        fileBase64: renderedPageImages.length > 0 ? undefined : params.fileBase64,
        mimeType: effectiveMime || params.mimeType,
        documentText: requestDocumentText,
        userPartyRole: resolvedPartyRole,
        pageImages: renderedPageImages.length > 0 ? renderedPageImages : undefined,
      })
    : await postGeminiApi<{
        parsed: Record<string, any> | null;
        errorCode?: string;
        errorMessage?: string;
      }>('/api/gemini/analyze-deed', {
        fileBase64: renderedPageImages.length > 0 ? undefined : params.fileBase64,
        mimeType: effectiveMime || params.mimeType,
        fileName: params.fileName,
        documentText: requestDocumentText,
        userPartyRole: resolvedPartyRole,
        pageImages: renderedPageImages.length > 0 ? renderedPageImages : undefined,
      });

  if (
    serverRes?.parsed &&
    typeof serverRes.parsed === 'object' &&
    Object.keys(serverRes.parsed).length > 0
  ) {
    let normalized = normalizeHighAccuracyDeedResult(serverRes.parsed, {
      fallbackText: MISSING_FIELD_TEXT || MISSING_DATA_PLACEHOLDER,
      userPartyRole: resolvedPartyRole,
    });

    if (cleanLocalPdfText) {
      normalized = supplementDeedResultWithLocalText(
        normalized,
        cleanLocalPdfText,
        resolvedPartyRole
      );
    }

    // إذا بقيت حقول حرجة مفقودة (مثل تاريخ الصك) في ملف PDF ولم نجرّب القراءة البصرية بعد، نُحوّل الصفحات إلى صور ونعيد القراءة بصرياً
    if (
      isPdfUpload &&
      params.file &&
      renderedPageImages.length === 0 &&
      hasCriticalMissingDeedFields(normalized)
    ) {
      try {
        const rendered = await renderPdfPagesToImagesInBrowser(params.file, 12);
        if (rendered.images.length > 0) {
          if (rendered.totalPages) totalPages = rendered.totalPages;
          const visualRes = shouldUseDirectBrowserGemini()
            ? await analyzeDeedDirectInBrowser({
                mimeType: 'application/pdf',
                userPartyRole: resolvedPartyRole,
                pageImages: rendered.images,
              })
            : await postGeminiApi<{
                parsed: Record<string, any> | null;
              }>('/api/gemini/analyze-deed', {
                mimeType: 'application/pdf',
                fileName: params.fileName,
                userPartyRole: resolvedPartyRole,
                pageImages: rendered.images,
              });
          if (
            visualRes?.parsed &&
            typeof visualRes.parsed === 'object' &&
            Object.keys(visualRes.parsed).length > 0
          ) {
            const visualNormalized = normalizeHighAccuracyDeedResult(visualRes.parsed, {
              fallbackText: MISSING_FIELD_TEXT || MISSING_DATA_PLACEHOLDER,
              userPartyRole: resolvedPartyRole,
            });
            normalized = mergeVisualDeedResult(normalized, visualNormalized, resolvedPartyRole);
          }
        }
      } catch (visualRetryErr) {
        console.warn('[PDF Visual Retry Warning]', visualRetryErr);
      }
    }

    return {
      result: normalized,
      totalPages,
      extractedText: cleanLocalPdfText || params.documentText || undefined,
    };
  }

  if (serverRes?.errorCode === 'UNREADABLE_FILE' && serverRes.errorMessage) {
    throw new Error(serverRes.errorMessage);
  }

  // مسار الاحتياطي للنص الملصوق مباشرة
  if (hasText) {
    return {
      result: analyzeDeedTextToStructuredResult(params.documentText!, {
        userPartyRole: resolvedPartyRole,
        fileName: params.fileName,
      }),
      extractedText: params.documentText,
    };
  }

  // مسار الاحتياطي لملف PDF الإلكتروني ذي الطبقة النصية العربية السليمة
  if (isPdfUpload && params.file) {
    if (!extractedPdf) {
      try {
        extractedPdf = await extractTextFromPdfFileInBrowser(params.file);
        totalPages = extractedPdf.totalPages;
      } catch (pdfErr: any) {
        console.warn('[Browser PDF Fallback Extraction Warning]', pdfErr);
      }
    }

    if (extractedPdf && !extractedPdf.isGarbled && extractedPdf.text.length >= 25) {
      return {
        result: analyzeDeedTextToStructuredResult(extractedPdf.text, {
          userPartyRole: resolvedPartyRole,
          fileName: params.file.name,
        }),
        totalPages: extractedPdf.totalPages,
        extractedText: extractedPdf.text,
      };
    }

    if (extractedPdf && extractedPdf.isGarbled) {
      throw new Error(
        'ملف الـ PDF المرفوع يحتوي على ترميز خط عربي مشوّه أو صفحات مصوّرة ضوئياً، ولا يمكن استخراج حقوله بدقة دون المحرك البصري على الخادم (لتفادي ظهور حقول ناقصة مثل تاريخ الصك). يُرجى تشغيل النسخة المتصلة بالخادم، أو نسخ نص الصك ولصقه عبر «لصق نص الصك»، أو رفع ملف PDF الإلكتروني الأصلي من ناجز (لم تُحتسب هذه المحاولة من تجربتك المجانية).'
      );
    }
  }

  if (serverRes?.errorCode === 'NO_BROWSER_GEMINI_KEY') {
    throw new Error(
      'مفتاح خدمة الذكاء الاصطناعي غير مضبوط في هذه النسخة المنشورة. يمكنك حالياً تحليل ملفات PDF الإلكترونية من ناجز أو استخدام خيار «لصق نص الصك» مباشرة (لم تُحتسب هذه المحاولة من تجربتك المجانية).'
    );
  }

  if (serverRes?.errorCode === 'HTTP_REFERRER_BLOCKED') {
    throw new Error(
      'قيود النطاق على مفتاح الخدمة تمنع الاتصال حالياً (403 / HTTP_REFERRER_BLOCKED). يُرجى السماح بالنطاق الحالي في إعدادات المفتاح أو استخدام خيار «لصق نص الصك» مؤقتاً (لم تُحتسب هذه المحاولة من تجربتك المجانية).'
    );
  }

  if (serverRes?.errorCode === 'API_KEY_LEAKED_REVOKED') {
    throw new Error(
      'مفتاح خدمة الذكاء الاصطناعي الحالي موقوف أو مرفوض. يُرجى تحديث المفتاح في إعدادات النشر أو استخدام خيار «لصق نص الصك» مؤقتاً (لم تُحتسب هذه المحاولة من تجربتك المجانية).'
    );
  }

  if (serverRes?.errorCode === 'SERVICE_DISABLED') {
    throw new Error(
      'خدمة الذكاء الاصطناعي غير مفعّلة على المشروع المرتبط بمفتاح الخدمة (403 / SERVICE_DISABLED). يمكنك حالياً تحليل ملفات PDF الإلكترونية من ناجز أو استخدام خيار «لصق نص الصك» مباشرة (لم تُحتسب هذه المحاولة من تجربتك المجانية).'
    );
  }

  if (serverRes?.errorCode === 'AUTH_ERROR') {
    throw new Error(
      'تعذر الاتصال بمحرك الذكاء الاصطناعي لقراءة الصك المصوّر بسبب خطأ في المصادقة (401/403). يمكنك رفع ملف PDF إلكتروني من ناجز أو استخدام خيار «لصق نص الصك» مباشرة (لم تُحتسب هذه المحاولة من تجربتك المجانية).'
    );
  }

  if (serverRes?.errorCode === 'QUOTA_EXCEEDED') {
    throw new Error(
      'تم تجاوز الحد المسموح مؤقتاً لمحرك الذكاء الاصطناعي (429 / RESOURCE_EXHAUSTED). يرجى المحاولة بعد قليل أو استخدام خيار «لصق نص الصك» مباشرة (لم تُحتسب هذه المحاولة من تجربتك المجانية).'
    );
  }

  if (isPdfUpload) {
    throw new Error(
      'الملف المرفوع يبدو صورة ممسوحة ضوئياً بدون طبقة نصية مقروءة، وتعذر الاتصال بمحرك الذكاء الاصطناعي حالياً. يُرجى رفع ملف PDF الإلكتروني الأصلي الصادر من منصة ناجز أو استخدام خيار «لصق نص الصك» مباشرة (لم تُحتسب هذه المحاولة من تجربتك المجانية).'
    );
  }

  throw new Error(
    'تعذر قراءة صورة الصك عبر محرك الذكاء الاصطناعي حالياً. يمكنك رفع ملف PDF الإلكتروني الصادر من منصة ناجز أو استخدام خيار «لصق نص الصك» مباشرة (لم تُحتسب هذه المحاولة من تجربتك المجانية).'
  );
}

/**
 * 2) تحليل نص الصك أو المحضر (tahlilSok) عبر الخادم
 */
export async function analyzeTextDeedClient(
  nasSok: string,
  userPartyRole: UserPartyRole = 'unspecified'
): Promise<string> {
  const cleaned = (nasSok || '').trim();
  if (!cleaned) {
    return '❌ خطأ: يرجى إدخال نص الصك أو المحضر للتحليل.';
  }

  const resolvedRole = normalizeUserPartyRole(userPartyRole) as UserPartyRole;
  if (shouldUseDirectBrowserGemini()) {
    const today = getTodaySaudiDates();
    const directText = await generatePlainLegalTextDirectInBrowser(
      `تاريخ اليوم المرجعي: ${today.gregorianISO} (${today.hijriFormatted}). حلّل نص الصك التالي تحليلاً نظامياً سعودياً دقيقاً وموثقاً مع نقل الأسماء والأرقام والمبالغ والمنطوق وحالة القطعية بدقة حرفية:\n\n${cleaned}`
    );
    if (directText && directText.trim()) {
      return directText.trim();
    }
    return analyzeDeedTextToFormattedReport(cleaned, resolvedRole);
  }

  const serverRes = await postGeminiApi<{ text: string | null }>('/api/gemini/analyze-text-deed', {
    nasSok: cleaned,
    userPartyRole: resolvedRole,
  });

  if (serverRes?.text && serverRes.text.trim()) {
    return serverRes.text.trim();
  }

  return analyzeDeedTextToFormattedReport(cleaned, resolvedRole);
}

/**
 * 3) التوسع التفصيلي لنتيجة صك الحكم عند الطلب عبر الخادم
 */
export async function expandDeedDetailsClient(params: {
  deedResult: any;
  mode: 'post_deadline_deep' | 'reasoning_deep';
  userPartyRole?: UserPartyRole;
}): Promise<{
  ملاحظات_بعد_فوات_المدة?: PostDeadlineAdvisory;
  تحليل_التسبيب_القضائي?: any;
  التوصيات_العملية_بالاولوية?: PrioritizedRecommendation[];
}> {
  const { deedResult, mode } = params;
  const resolvedRole = normalizeUserPartyRole(
    params.userPartyRole || deedResult?.صفة_المستخدم
  ) as UserPartyRole;

  const compactContext = {
    بيانات_القضية: deedResult?.بيانات_القضية,
    الاطراف: deedResult?.الاطراف,
    الوقائع: deedResult?.الوقائع,
    التهمة_والمادة_النظامية: deedResult?.التهمة_والمادة_النظامية,
    التكييف_الشرعي_والنظامي: deedResult?.التكييف_الشرعي_والنظامي,
    الادلة: deedResult?.الادلة,
    منطوق_الحكم_حرفيا: deedResult?.منطوق_الحكم_حرفيا,
    العقوبات: deedResult?.العقوبات,
    الموقف_النظامي_الراهن: deedResult?.الموقف_النظامي_الراهن,
    هل_الحكم_نهائي: deedResult?.هل_الحكم_نهائي,
    الصفة_النهائية: deedResult?.الصفة_النهائية,
    الاستئناف_والنقض: deedResult?.الاستئناف_والنقض,
  };

  const serverRes = shouldUseDirectBrowserGemini()
    ? {
        parsed: await expandDeedDetailsDirectInBrowser({
          compactContext,
          mode,
          userPartyRole: resolvedRole,
        }),
      }
    : await postGeminiApi<{ parsed: Record<string, any> | null }>('/api/gemini/expand-deed', {
        compactContext,
        mode,
        userPartyRole: resolvedRole,
      });

  const parsed = serverRes?.parsed;
  if (parsed && typeof parsed === 'object') {
    const deadlineCheck =
      deedResult?.فحص_مدد_الاعتراض ||
      evaluateSaudiAppealDeadline({
        hijriDate: deedResult?.بيانات_القضية?.تاريخ_الصك_هجري,
        gregorianDate: deedResult?.بيانات_القضية?.تاريخ_الصك_ميلادي,
      });

    if (mode === 'reasoning_deep') {
      const expandedReasoning = parsed['تحليل_التسبيب_القضائي'] || {};
      const expandedRecs = normalizePrioritizedRecommendations(
        parsed['التوصيات_العملية_بالاولوية'],
        deadlineCheck
      );

      return {
        تحليل_التسبيب_القضائي: {
          سلامة_الاستدلال_بالمواد:
            String(expandedReasoning['سلامة_الاستدلال_بالمواد'] || '').trim() ||
            deedResult?.تحليل_التسبيب_القضائي?.سلامة_الاستدلال_بالمواد ||
            MISSING_DATA_PLACEHOLDER,
          تقييم_تقارير_الخبرة:
            String(expandedReasoning['تقييم_تقارير_الخبرة'] || '').trim() ||
            deedResult?.تحليل_التسبيب_القضائي?.تقييم_تقارير_الخبرة ||
            MISSING_DATA_PLACEHOLDER,
          نقاط_القوة_في_الحيثيات:
            Array.isArray(expandedReasoning['نقاط_القوة_في_الحيثيات']) &&
            expandedReasoning['نقاط_القوة_في_الحيثيات'].length > 0
              ? expandedReasoning['نقاط_القوة_في_الحيثيات'].map((s: any) => String(s))
              : deedResult?.تحليل_التسبيب_القضائي?.نقاط_القوة_في_الحيثيات || [],
          نقاط_الضعف_والثغرات:
            Array.isArray(expandedReasoning['نقاط_الضعف_والثغرات']) &&
            expandedReasoning['نقاط_الضعف_والثغرات'].length > 0
              ? expandedReasoning['نقاط_الضعف_والثغرات'].map((s: any) => String(s))
              : deedResult?.تحليل_التسبيب_القضائي?.نقاط_الضعف_والثغرات || [],
        },
        التوصيات_العملية_بالاولوية: expandedRecs,
      };
    }

    const isCriminal =
      String(deedResult?.بيانات_القضية?.نوع_القضية || '').includes('جزائي') ||
      String(deedResult?.بيانات_القضية?.المحكمة || '').includes('الجزائية');

    const advisory = normalizePostDeadlineAdvisory(parsed, deadlineCheck, {
      isCriminal,
      standingExceeded: Boolean(deedResult?.الموقف_النظامي_الراهن?.هل_تجاوز_المدة),
      userPartyRole: resolvedRole,
    });
    return { ملاحظات_بعد_فوات_المدة: advisory };
  }

  return expandDeedDetailsInBrowser(deedResult, mode, resolvedRole);
}

/**
 * 4) التحليل الشامل للوثائق القضائية ومحاضر الضبط عبر الخادم
 */
export async function analyzeGeneralDocumentClient(payload: {
  documentText?: string;
  documentType?: string;
  imageBase64?: string;
  fileBase64?: string;
  mimeType?: string;
  fileName?: string;
  caseFocus?: string;
}): Promise<AnalysisResult> {
  const serverRes = shouldUseDirectBrowserGemini()
    ? { parsed: await analyzeGeneralDocumentDirectInBrowser(payload) }
    : await postGeminiApi<{ parsed: Record<string, any> | null }>(
        '/api/gemini/analyze-document',
        payload
      );

  if (serverRes?.parsed && typeof serverRes.parsed === 'object') {
    return normalizeAnalysisResult(serverRes.parsed);
  }

  const textToAnalyze =
    payload.documentText ||
    (payload.fileName ? `صك حكم قضائي: ${payload.fileName}` : 'صك حكم قضائي');
  return generateSaudiLegalAnalysisFallback(
    textToAnalyze,
    payload.documentType || 'صك حكم قضائي',
    payload.caseFocus
  );
}

export const POLITE_CHAT_UNAVAILABLE_REPLY =
  'نعتذر منك، تعذّر إتمام الرد على استفسارك في هذه اللحظة بسبب ضغط مؤقت في الخدمة. يُرجى إعادة المحاولة بعد قليل وسنكون سعداء بمتابعة الحوار معك.';

export interface ChatConsultationResponse {
  reply: string;
  isTemporaryError: boolean;
  errorCode?: string;
  technicalError?: string;
  diagnosticText?: string;
}

/**
 * 5) المحادثة الاستشارية التفاعلية متعددة الأدوار (عبر الخادم أو مباشرة عبر Gemini في الاستضافة الثابتة)
 */
export async function chatWithJudicialConsultantClient(params: {
  messages: Array<{ role: 'user' | 'model'; text: string }>;
  roleId: string;
  modelChoice?: string;
  userPartyRole?: UserPartyRole;
  deedContext?: ActiveDeedChatContext | null;
  analysis?: AnalysisResult | null;
}): Promise<ChatConsultationResponse> {
  const resolvedPartyRole = normalizeUserPartyRole(
    params.userPartyRole || params.deedContext?.userPartyRole
  ) as UserPartyRole;

  if (shouldUseDirectBrowserGemini()) {
    const directRes = await chatWithJudicialConsultantDirectInBrowser({
      messages: params.messages,
      roleId: params.roleId,
      modelChoice: params.modelChoice,
      userPartyRole: resolvedPartyRole,
      deedContext: params.deedContext ?? null,
      analysis: params.analysis ?? null,
    });

    if (directRes.reply && directRes.reply.trim()) {
      return {
        reply: directRes.reply.trim(),
        isTemporaryError: false,
      };
    }

    return {
      reply: POLITE_CHAT_UNAVAILABLE_REPLY,
      isTemporaryError: true,
      errorCode: directRes.errorCode || 'DIRECT_GEMINI_FAILED',
      technicalError:
        directRes.errorMessage || 'Direct Gemini API request failed in browser.',
      diagnosticText:
        directRes.diagnosticText ||
        directRes.errorMessage ||
        'Direct Gemini API request failed in browser.',
    };
  }

  const apiRes = await postGeminiApiDetailed<{
    reply: string | null;
    modelAttempted?: string;
    errorCode?: string;
    errorMessage?: string;
  }>('/api/gemini/chat', {
    messages: params.messages,
    roleId: params.roleId,
    modelChoice: params.modelChoice,
    userPartyRole: resolvedPartyRole,
    deedContext: params.deedContext ?? null,
    analysis: params.analysis ?? null,
  });

  if (apiRes.data?.reply && apiRes.data.reply.trim()) {
    return {
      reply: apiRes.data.reply.trim(),
      isTemporaryError: false,
    };
  }

  // Fallback to direct browser Gemini only if no backend exists on this host and a browser key is available
  if (
    !API_BASE_URL &&
    (apiRes.errorCode === 'STATIC_HOST_NO_API_BACKEND' || apiRes.status === 404 || apiRes.status === 405) &&
    BROWSER_GEMINI_KEY
  ) {
    detectedNoBackendServer = true;
    const directRes = await chatWithJudicialConsultantDirectInBrowser({
      messages: params.messages,
      roleId: params.roleId,
      modelChoice: params.modelChoice,
      userPartyRole: resolvedPartyRole,
      deedContext: params.deedContext ?? null,
      analysis: params.analysis ?? null,
    });

    if (directRes.reply && directRes.reply.trim()) {
      return {
        reply: directRes.reply.trim(),
        isTemporaryError: false,
      };
    }

    return {
      reply: POLITE_CHAT_UNAVAILABLE_REPLY,
      isTemporaryError: true,
      errorCode: directRes.errorCode || 'DIRECT_GEMINI_FAILED',
      technicalError: directRes.errorMessage || 'Direct Gemini API fallback failed.',
      diagnosticText:
        directRes.diagnosticText ||
        directRes.errorMessage ||
        'Direct Gemini API fallback failed.',
    };
  }

  const errorCode = apiRes.data?.errorCode || apiRes.errorCode || 'CHAT_EMPTY_OR_FAILED';
  const technicalError =
    apiRes.data?.errorMessage ||
    apiRes.errorMessage ||
    'Chat endpoint returned an empty reply.';

  if (apiRes.ok) {
    console.error('[DirectChat Empty Reply Error]', {
      url: apiRes.url,
      httpStatus: apiRes.status,
      errorCode,
      technicalError,
      modelAttempted: apiRes.data?.modelAttempted,
    });
  }

  const diagnosticText = [
    `مسار الاتصال: عبر نقطة النهاية الخلفية (${apiRes.url})`,
    `رمز الحالة: ${apiRes.status ?? 'غير متاح'} | رمز الخطأ: ${errorCode}`,
    apiRes.data?.modelAttempted ? `النموذج: ${apiRes.data.modelAttempted}` : '',
    `التفاصيل: ${technicalError}`,
  ]
    .filter(Boolean)
    .join('\n');

  return {
    reply: POLITE_CHAT_UNAVAILABLE_REPLY,
    isTemporaryError: true,
    errorCode,
    technicalError,
    diagnosticText,
  };
}

/**
 * 6) استوديو صياغة المذكرات واللوائح القانونية السعودية (6 أنواع) عبر الخادم
 */
export async function draftLegalMemorandumClient(params: {
  memoTypeId: LegalMemoCategoryId;
  context: LegalMemoContext | null;
  userPartyRole?: UserPartyRole;
  clientRole?: string;
  userNotes?: string;
  reconsiderationReasonInput?: string;
  knowledgeDateInput?: string;
}): Promise<DraftedMemorandumResult> {
  const validIds = new Set(LEGAL_MEMO_OPTIONS.map((o) => o.id));
  const resolvedType: LegalMemoCategoryId = validIds.has(params.memoTypeId)
    ? params.memoTypeId
    : 'defense_reply';
  const meta = LEGAL_MEMO_OPTIONS.find((o) => o.id === resolvedType) || LEGAL_MEMO_OPTIONS[0];
  const resolvedPartyRole = normalizeUserPartyRole(
    params.userPartyRole || params.context?.userPartyRole
  ) as UserPartyRole;
  const defaultRoleForParty =
    resolvedPartyRole === 'plaintiff'
      ? 'المدّعي / وكيله الشرعي'
      : resolvedPartyRole === 'defendant'
        ? 'المدّعى عليه / وكيله الشرعي'
        : meta.defaultRole;
  if (!hasMeaningfulMemoSource(params.context)) {
    throw new Error(
      'يرجى أولاً رفع صك الحكم أو لصق نص المستند ووقائع القضية قبل الصياغة، حتى تُبنى المذكرة على بيانات قضيتك الفعلية لا على قالب افتراضي.'
    );
  }

  const effectiveRole = (params.clientRole && params.clientRole.trim()) || defaultRoleForParty;
  const today = getTodaySaudiDates();
  const nature = detectDeedNature(params.context);
  const suitability = evaluateProcedureAndStatuteSuitability(resolvedType, params.context);
  const detectedAmbiguities = extractStructuredAmbiguitiesForMemo(params.context, params.userNotes);

  const nonCriminalStrictRule = !nature.isCriminal
    ? `\nتحذير صارم بشأن نوع القضية (${nature.natureLabel}): هذه القضية غير جزائية؛ يُحظر حظراً مطلقاً ذكر «نظام الإجراءات الجزائية» أو مصطلحات «القبض، التفتيش، التلبس، السجن، براءة، المادة 194، المادة 204» أو أي قوالب جنائية. التزم حصراً بالأنظمة الملائمة: ${suitability.recommendedStatutes.join('، ')}.`
    : '';

  const isPreJudgmentOrAppealMemo =
    resolvedType === 'appeal_brief' ||
    resolvedType === 'defense_reply' ||
    resolvedType === 'incidental_requests_defense' ||
    resolvedType === 'expert_report_comment';

  const finalJudgmentStopRule =
    isPreJudgmentOrAppealMemo && (nature.isFinal || nature.hasEnforceableFormula || nature.isAppellate || nature.isSupreme)
      ? `\nقاعدة مواءمة المذكرة مع حالة الحكم النهائية (ملزمة): هذا الصك حالته الفعلية (${nature.natureLabel}) وقد صدر فيه حكم واكتسب القطعية أو أصبح نهائياً/واجب التنفيذ أو صدر من الاستئناف/المحكمة العليا؛ لذلك يُمنع افتراض أنه مجرد «ضبط جلسة» أو حكم ابتدائي غير نهائي، ويُمنع صياغة لائحة استئناف عادية أو مذكرة دفاع قبل قفل المرافعة عليه. وضّح صراحة في مقدمة النص حالته النهائية/التنفيذية ومنطوقه الحرفي، ثم وجّه المسودة والبدائل النظامية إلى وضعه القانوني الفعلي (النقض أمام المحكمة العليا إن كان استئنافياً ضمن المدة، التماس إعادة النظر عند توافر أحد أسبابه الحصرية، طلب تصحيح/تفسير عند وجود خطأ مادي أو لبس، أو إجراءات التنفيذ/منازعة التنفيذ/التسوية عبر تراضي).`
      : '';

  const partyPerspectiveInstruction =
    resolvedPartyRole === 'plaintiff'
      ? `صُغ هذه المذكرة لخدمة مصلحة «المدّعي» نظاماً وباسمه (${effectiveRole}) استناداً إلى وقائع وأدلة الصك المرفق فقط دون أي اختلاق.`
      : resolvedPartyRole === 'defendant'
        ? `صُغ هذه المذكرة لخدمة مصلحة «المدّعى عليه» نظاماً وباسمه (${effectiveRole}) استناداً إلى وقائع وأدلة الصك المرفق فقط دون أي اختلاق.`
        : `صُغ المذكرة وفق الصفة الموضحة (${effectiveRole}) وبأسلوب نظامي متوازن يلتزم التزاماً تاماً بالوقائع المذكورة في المستند فقط.`;

  const prompt = `
أنت مستشار قضائي وصائغ مذكرات ولوائح عدلية سعودية محترف باللغة العربية الفصحى الرصينة.
تاريخ اليوم: ${today.gregorianISO} (الموافق هجرياً: ${today.hijriFormatted}).
نوع المذكرة المطلوب: «${meta.title}» (${meta.subtitle}).
طبيعة الصك أو المستند المرصودة: «${nature.natureLabel}».
السند النظامي الملائم لطبيعة هذا المستند: ${suitability.recommendedStatutes.join(' ؛ ')}.
${partyPerspectiveInstruction}${nonCriminalStrictRule}${finalJudgmentStopRule}

نتيجة فحص ملاءمة الإجراء والنظام لطبيعة الصك (ملزمة):
- مستوى الملاءمة: ${suitability.level}
- العنوان: ${suitability.title}
- التوضيح النظامي: ${suitability.summary}
- الإجراء الموصى به: ${suitability.suggestedActionText}

مواضع الغموض أو الإيضاح أو الحساب المستخرجة من نص الصك نفسه:
${
  detectedAmbiguities.length > 0
    ? JSON.stringify(detectedAmbiguities, null, 2)
    : 'لم تُرصد تلقائياً نقاط غموض محددة؛ استخرج أي نقاط تحتاج إلى إيضاح أو حساب من واقع نص الصك فقط إن وُجدت، وحدّد بدقة ما يلزم التحقق منه في ملف القضية.'
}

ضوابط إلزامية صارمة (تُطبق ديناميكياً على كل صك مختلف دون قوالب جاهزة):
1. القراءة الشاملة والتوليد الديناميكي من الصك: ابنِ كل فقرة في المذكرة مباشرةً على وقائع المستند المرفق وبياناته الحقيقية (أطراف الدعوى بأسمائهم الثلاثية والرباعية واللقب، أرقام الصك والقضية والتواريخ الدقيقة، المبالغ المالية حرفياً مع العملة دون تشويه رموزها، المحكمة والدائرة، الوقائع، تقرير الخبير أو الأدلة إن وُجدت، الأسباب، الحكم الابتدائي وأثر الاستئناف إن وُجد، المنطوق حرفياً، وحالة الحكم الفعلية: ابتدائي/مستأنف/مكتسب القطعية/واجب التنفيذ). يُمنع نسخ عبارات إنشائية محفوظة لا تمت بصلة لوقائع الصك.
2. معالجة مواضع الغموض والتباين بذكاء نظامي: عند صياغة «طلب تصحيح أو تفسير حكم» أو أي مذكرة أخرى، صُغ بوضوح داخل المسودة النقاط الفعلية التي تستدعي الإيضاح أو الحساب والمستخرجة من نص الصك نفسه، وأشر بدقة إلى البيانات الناقصة التي تتطلب التحقق من ملف القضية أو ملاحظات المستخدم بدلاً من ترك لب المذكرة مجرد عبارة جوفاء.
3. التكيف التام مع نوع القضية وحالة القطعية: التزم بالأنظمة السعودية الموافقة لطبيعة الصك حصراً (في العقود والمقاولات: نظام المعاملات المدنية والمرافعات الشرعية والإثبات؛ في التجارية: نظام المحاكم التجارية؛ في العمالية: نظام العمل؛ في الأحوال الشخصية: نظام الأحوال الشخصية؛ وفي الجزائية فقط: نظام الإجراءات الجزائية). وإذا ثبت اكتساب الحكم القطعية أو الصيغة التنفيذية، فصرّح بذلك بوضوح في المسودة واجعلها متوافقة مع وضعه النهائي الفعلي بدلاً من افتراض أنه مجرد ضبط جلسة أو حكم ابتدائي غير نهائي.
4. الدقة الحرفية والانضباط التام: التزم بنقل أسماء الأطراف (الثلاثية والرباعية واللقب)، وأرقام الصكوك والقضايا، والتواريخ، والمبالغ المالية حرفياً كما وردت في المستند دون تحريف أو استبدال رموز الأرقام والمبالغ بنصوص مشوّهة أو تواريخ غير مطابقة للسياق. يُمنع اختلاق أي وقائع من خارج النص، وأي بيان غير وارد في الصك يُوضع له وسم واضح: ${MEMO_MISSING_PLACEHOLDER}.
5. نظّم المذكرة بعناوين قضائية سعودية واضحة متسقة مع موضوع القضية الفعلي.
6. اختم نص المذكرة (draftText) بإخلاء المسؤولية الإلزامي: "${MEMO_MANDATORY_DISCLAIMER}"

بيانات القضية المستخلصة مباشرة من المستند:
${JSON.stringify(params.context, null, 2)}

مدخلات المستخدم الإضافية:
- الصفة: ${resolvedPartyRole} | صفة مقدم المذكرة: ${effectiveRole}
- سبب الالتماس (إن وُجد): ${params.reconsiderationReasonInput || 'غير مذكور'}
- تاريخ العلم بالسبب (إن وُجد): ${params.knowledgeDateInput || 'غير مذكور'}
- ملاحظات إضافية: ${params.userNotes || 'لا يوجد'}

أخرج النتيجة بصيغة JSON فقط مطابقة تماماً للمخطط:
{
  "memoTitle": "عنوان المذكرة الرسمي",
  "draftText": "نص المذكرة الكامل الجاهز للنسخ والتعديل والطباعة",
  "deadlineAlert": "تنبيه صريح بخصوص المدة النظامية أو سلسلة فارغة",
  "reconsiderationReasonFound": true أو false أو null,
  "reconsiderationGroundCited": "بيان سبب الالتماس أو النص على عدم ظهوره",
  "detectedAmbiguities": [
    {
      "topic": "عنوان موضع الإيضاح أو الحساب",
      "detailsFromDeed": "ما ورد في نص الصك نفسه بدقة",
      "verificationNeeded": "البيان المحدد المطلوب التحقق منه في ملف القضية أو ملاحظات المستخدم"
    }
  ],
  "independentAdvisoryNotes": {
    "show": true أو false,
    "title": "عنوان الملاحظات الاستشارية المستقلة",
    "summary": "ملخص الملاحظات الاستشارية والبدائل النظامية",
    "alternatives": [{ "title": "المسار البديل", "statutoryBasis": "السند النظامي", "guidance": "توجيه عملي" }]
  },
  "missingFieldsDetected": ["البيانات الناقصة المحددة التي يلزم التحقق منها من ملف القضية"]
}`;

  const serverRes = shouldUseDirectBrowserGemini()
    ? { parsed: await draftLegalMemoDirectInBrowser(prompt) }
    : await postGeminiApi<{ parsed: Record<string, any> | null }>(
        '/api/gemini/draft-memo',
        { prompt }
      );

  const parsed = serverRes?.parsed;
  let draftText =
    parsed && typeof parsed.draftText === 'string' && parsed.draftText.trim()
      ? parsed.draftText.trim()
      : '';

  if (draftText) {
    if (!draftText.includes('مسودة أولية') && !draftText.includes('إخلاء مسؤولية')) {
      draftText = `${draftText}\n\n---\n${MEMO_MANDATORY_DISCLAIMER}`;
    }

    let independentAdvisoryNotes = parsed?.independentAdvisoryNotes;
    const shouldForceAdvisory =
      resolvedType === 'reconsideration_petition' &&
      (parsed?.reconsiderationReasonFound === false ||
        !params.reconsiderationReasonInput?.trim() ||
        params.context?.isFinalOrDeadlineExceeded);

    if (
      shouldForceAdvisory &&
      (!independentAdvisoryNotes?.show ||
        !Array.isArray(independentAdvisoryNotes?.alternatives) ||
        independentAdvisoryNotes.alternatives.length === 0)
    ) {
      independentAdvisoryNotes = {
        show: true,
        title:
          parsed?.reconsiderationReasonFound === false
            ? 'ملاحظات استشارية مستقلة: عدم ظهور سبب صريح لالتماس إعادة النظر والبدائل النظامية المتاحة'
            : 'ملاحظات استشارية مستقلة للبدائل النظامية بعد اكتساب القطعية',
        summary:
          parsed?.independentAdvisoryNotes?.summary ||
          'لم يظهر في نص المستند سبب حاسم ومتحقق بمفرده لالتماس إعادة النظر، لذا يُوصى بالتحقق من توافر مستند مؤيد وتاريخ العلم بالسبب، مع دراسة البدائل النظامية المستقلة الآتية:',
        alternatives: buildStandardPostDeadlineAlternatives(nature.isCriminal),
      };
    }

    const aiAmbiguities = Array.isArray(parsed?.detectedAmbiguities)
      ? parsed.detectedAmbiguities
          .filter((a: any) => a && typeof a === 'object' && String(a.topic || '').trim())
          .map((a: any) => ({
            topic: String(a.topic).trim(),
            detailsFromDeed: String(a.detailsFromDeed || '').trim(),
            verificationNeeded: String(a.verificationNeeded || '').trim(),
          }))
      : [];

    const mergedAmbiguities =
      aiAmbiguities.length > 0 ? aiAmbiguities : detectedAmbiguities;

    const missingFieldsDetected =
      Array.isArray(parsed?.missingFieldsDetected) && parsed.missingFieldsDetected.length > 0
        ? parsed.missingFieldsDetected.map((x: any) => String(x))
        : extractMissingFieldsChecklist(params.context, draftText);

    return {
      memoTypeId: resolvedType,
      memoTitle: parsed?.memoTitle || meta.title,
      draftText,
      deadlineAlert: parsed?.deadlineAlert || undefined,
      procedureSuitabilityAlert: suitability,
      detectedAmbiguities: mergedAmbiguities,
      reconsiderationReasonFound:
        resolvedType === 'reconsideration_petition'
          ? typeof parsed?.reconsiderationReasonFound === 'boolean'
            ? parsed.reconsiderationReasonFound
            : Boolean(params.reconsiderationReasonInput?.trim())
          : null,
      reconsiderationGroundCited: parsed?.reconsiderationGroundCited || undefined,
      independentAdvisoryNotes,
      missingFieldsDetected,
      disclaimer: MEMO_MANDATORY_DISCLAIMER,
    };
  }

  return generateZeroHallucinationFallbackMemo({
    memoTypeId: resolvedType,
    context: params.context ? { ...params.context, userPartyRole: resolvedPartyRole } : null,
    clientRole: effectiveRole,
    userPartyRole: resolvedPartyRole,
    userNotes: params.userNotes || '',
    reconsiderationReasonInput: params.reconsiderationReasonInput || '',
    knowledgeDateInput: params.knowledgeDateInput || '',
  });
}

/**
 * 7) صياغة اللائحة الاعتراضية الاستئنافية عبر الخادم
 */
export async function generateAppealBriefClient(params: {
  detailedDeed: Record<string, any>;
  appellantRole?: string;
  focusDefects?: string;
}): Promise<string | null> {
  if (shouldUseDirectBrowserGemini()) {
    const directText = await generatePlainLegalTextDirectInBrowser(
      `صُغ لائحة اعتراضية أو مذكرة نظامية سعودية مبنية حصراً على بيانات هذا الصك الفعلية وحالته النظامية (مع الالتزام التام بطبيعة القضية وحالة القطعية وعدم استخدام قوالب جاهزة):\n- صفة مقدم الطلب: ${params.appellantRole || 'أحد أطراف الدعوى'}\n- تركيز إضافي: ${params.focusDefects || 'لا يوجد'}\n- بيانات الصك:\n${JSON.stringify(params.detailedDeed || {}, null, 2).slice(0, 28000)}`
    );
    return directText && directText.trim() ? directText.trim() : null;
  }

  const serverRes = await postGeminiApi<{ text: string | null }>('/api/gemini/appeal-brief', {
    detailedDeed: params.detailedDeed || {},
    appellantRole: params.appellantRole,
    focusDefects: params.focusDefects,
  });

  if (serverRes?.text && serverRes.text.trim()) {
    return serverRes.text.trim();
  }

  return null;
}

/**
 * 8) شرح مادة نظامية سعودية داخل مستعرض الأنظمة عبر الخادم
 */
export async function consultStatuteArticleClient(params: {
  statuteName: string;
  articleNumber: number;
  title: string;
  text: string;
}): Promise<string> {
  if (shouldUseDirectBrowserGemini()) {
    const directAnswer = await generatePlainLegalTextDirectInBrowser(
      `أنت المستشار القانوني العدلي السعودي. اشرح باختصار ودقة المادة (${params.articleNumber}) بعنوان "${params.title}" من ${params.statuteName}، ونصها الحرفي: "${params.text}". بيّن: 1) المقصود النظامي، 2) أبرز التطبيقات العملية أمام المحاكم السعودية، 3) كيفية الاستناد إليها في الدفوع أو اللوائح الاعتراضية، دون اختلاق مواد غير واردة.`
    );
    if (directAnswer && directAnswer.trim()) {
      return directAnswer.trim();
    }
    return explainSaudiStatuteArticleInBrowser(
      params.statuteName,
      params.articleNumber,
      params.title,
      params.text
    );
  }

  const serverRes = await postGeminiApi<{ answer: string | null }>('/api/gemini/consult-statute', {
    statuteName: params.statuteName,
    articleNumber: params.articleNumber,
    title: params.title,
    text: params.text,
  });

  if (serverRes?.answer && serverRes.answer.trim()) {
    return serverRes.answer.trim();
  }

  return explainSaudiStatuteArticleInBrowser(
    params.statuteName,
    params.articleNumber,
    params.title,
    params.text
  );
}

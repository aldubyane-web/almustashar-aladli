/**
 * عميل Gemini المباشر من المتصفح للاستضافة الثابتة المستقلة (مثل GitHub Pages على advisor.alzubyani.com)
 * يُفعّل فقط عندما لا يوجد خادم خلفي (VITE_API_BASE_URL غير معرّف).
 */

import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import {
  buildDeedAnalysisUserPrompt,
  buildPartyRoleGuidance,
  DEED_ANALYSIS_SYSTEM_PROMPT,
  HIGH_ACCURACY_FLASH_MODEL,
  HIGH_ACCURACY_MODEL,
  HIGH_ACCURACY_MODEL_CONFIG,
  normalizeUserPartyRole,
} from '../../prompt.js';
import { ActiveDeedChatContext, AnalysisResult, UserPartyRole } from '../types/legal';
import { getTodaySaudiDates, MISSING_DATA_PLACEHOLDER } from './saudiDeadlineChecker';

const EXTERNAL_FALLBACK_MODELS = ['gemini-2.5-flash', 'gemini-2.5-flash-lite'] as const;
let isBrowserPrimaryQuotaExhausted = false;
let isVertexGemini4Unsupported = false;
let isDeveloperGemini4Unsupported = false;

type BrowserEndpointMode = 'developer' | 'vertex';
let resolvedBrowserEndpointMode: BrowserEndpointMode | null = null;

export interface DirectGeminiDiagnostic {
  connectionMode: 'direct_browser';
  keyConfigured: boolean;
  keyType: string;
  httpStatus: number | null;
  errorCode: string;
  attemptedModels: string[];
  exactMessage: string;
  attemptLog: Array<{ model: string; mode: string; status: string; message: string }>;
}

function sanitizeBrowserGeminiKey(raw: string | undefined): string {
  if (!raw) return '';
  const exact = raw.match(/(?:AIza[0-9A-Za-z_-]{20,}|AQ\.[0-9A-Za-z_.-]{20,})/);
  if (exact) return exact[0];
  const firstLine =
    raw
      .replace(/\r/g, '\n')
      .split('\n')
      .map((line) =>
        line
          .replace(/^\s*(?:export\s+)?(?:VITE_)?GEMINI_API_KEY\s*[:=]\s*/i, '')
          .replace(/[`'"]/g, '')
          .trim()
      )
      .find((line) => line.length > 0 && !line.startsWith('```')) || '';
  if (
    firstLine.length >= 20 &&
    firstLine !== 'dummy-fallback-key' &&
    firstLine !== 'MY_GEMINI_API_KEY' &&
    !/[\s=:]/.test(firstLine)
  ) {
    return firstLine;
  }
  return '';
}

function redactSensitiveKey(text: string): string {
  return String(text || '').replace(
    /(?:AIza[0-9A-Za-z_-]{8,}|AQ\.[0-9A-Za-z_.-]{8,})/g,
    '[REDACTED_KEY]'
  );
}

/**
 * قراءة مفتاح Gemini عبر الوصول المباشر لخاصية import.meta.env.VITE_GEMINI_API_KEY
 * لضمان الاستبدال الساكن الموثوق أثناء بناء Vite للنسخة الثابتة على GitHub Pages.
 */
export function getBrowserGeminiApiKey(): string {
  const directViteKey =
    typeof import.meta !== 'undefined' && import.meta.env
      ? (import.meta.env.VITE_GEMINI_API_KEY as string | undefined)
      : undefined;
  const fallbackEnvKey =
    typeof import.meta !== 'undefined' && import.meta.env
      ? ((import.meta.env as Record<string, any>).GEMINI_API_KEY as string | undefined)
      : undefined;
  return sanitizeBrowserGeminiKey(directViteKey || fallbackEnvKey);
}

function describeKeyType(apiKey: string): string {
  if (!apiKey) return 'MISSING';
  if (apiKey.startsWith('AIza')) return 'AIza... (Developer API Key)';
  if (apiKey.startsWith('AQ.')) return 'AQ... (Vertex Express Key)';
  return `Custom (${apiKey.length} chars)`;
}

export function isStaticHostOrigin(): boolean {
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname.toLowerCase();
  return (
    host === 'advisor.alzubyani.com' ||
    host === 'www.advisor.alzubyani.com' ||
    host.endsWith('.github.io') ||
    host.endsWith('.pages.dev')
  );
}

function createBrowserGeminiClients(): Array<{ mode: BrowserEndpointMode; client: GoogleGenAI }> {
  const apiKey = getBrowserGeminiApiKey();
  if (!apiKey) return [];

  const isAqKey = apiKey.startsWith('AQ.');
  // مفاتيح AQ. تعمل على Vertex AI Express (aiplatform.googleapis.com) أولاً
  // بينما مفاتيح AIza... تعمل على Gemini Developer API (generativelanguage.googleapis.com)
  const modes: BrowserEndpointMode[] = isAqKey
    ? resolvedBrowserEndpointMode === 'developer'
      ? ['developer', 'vertex']
      : ['vertex', 'developer']
    : ['developer'];

  return modes.map((mode) => ({
    mode,
    client:
      mode === 'vertex'
        ? new GoogleGenAI({ apiKey, vertexai: true })
        : new GoogleGenAI({ apiKey }),
  }));
}

function buildBrowserModelConfig(
  model: string,
  options: {
    systemInstruction?: string;
    responseMimeType?: string;
    thinkingLevel?: ThinkingLevel;
    zeroTemperature?: boolean;
  }
): Record<string, any> {
  const config: Record<string, any> = {};
  if (options.systemInstruction) config.systemInstruction = options.systemInstruction;
  if (options.responseMimeType) config.responseMimeType = options.responseMimeType;

  const isGemini4Series = model.startsWith('gemini-4-');
  if (isGemini4Series) {
    config.seed = 42;
    if (options.thinkingLevel) {
      config.thinkingConfig = { thinkingLevel: options.thinkingLevel };
    }
  } else if (options.zeroTemperature) {
    config.temperature = HIGH_ACCURACY_MODEL_CONFIG.temperature;
    config.topP = HIGH_ACCURACY_MODEL_CONFIG.topP;
  }

  return config;
}

function extractResponseText(response: any): string {
  if (!response) return '';
  try {
    const direct = response.text;
    if (typeof direct === 'string' && direct.trim()) {
      return direct.trim();
    }
  } catch {
    // Fallback to candidate parts
  }
  const parts = response?.candidates?.[0]?.content?.parts;
  if (Array.isArray(parts)) {
    const collected = parts
      .filter((p: any) => typeof p?.text === 'string' && !p?.thought)
      .map((p: any) => p.text)
      .join('\n')
      .trim();
    if (collected) return collected;
  }
  return '';
}

function safeExtractJson(raw: string): Record<string, any> | null {
  if (!raw || typeof raw !== 'string') return null;
  const cleaned = raw
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

function extractHttpStatus(err: any, rawMessage: string): number | null {
  const direct = Number(err?.status || err?.statusCode);
  if (Number.isFinite(direct) && direct >= 400 && direct < 600) return direct;
  const m = rawMessage.match(/\b(400|401|403|404|405|429|500|502|503|504)\b/);
  return m ? Number(m[1]) : null;
}

function classifyBrowserGeminiError(err: any): {
  errorCode: string;
  errorMessage: string;
  httpStatus: number | null;
} {
  const rawMessage = redactSensitiveKey(String(err?.message || err || 'Unknown Gemini API error'));
  const lower = rawMessage.toLowerCase();
  const httpStatus = extractHttpStatus(err, rawMessage);

  if (lower.includes('no_browser_gemini_key')) {
    return {
      errorCode: 'NO_BROWSER_GEMINI_KEY',
      httpStatus: null,
      errorMessage:
        'مفتاح VITE_GEMINI_API_KEY غير موجود أو بصيغة غير صالحة داخل حزمة البناء الثابتة. تأكد من حفظ المفتاح الخام (يبدأ بـ AIza أو AQ.) في GitHub Secrets دون علامات اقتباس أو اسم المتغير ثم أعد النشر.',
    };
  }
  if (lower.includes('reported as leaked') || lower.includes('key was leaked')) {
    return {
      errorCode: 'API_KEY_LEAKED_REVOKED',
      httpStatus: httpStatus || 403,
      errorMessage: rawMessage,
    };
  }
  if (lower.includes('http_referrer_blocked') || lower.includes('requests from referer')) {
    return {
      errorCode: 'HTTP_REFERRER_BLOCKED',
      httpStatus: httpStatus || 403,
      errorMessage: rawMessage,
    };
  }
  if (lower.includes('service_disabled') || lower.includes('has not been used in project')) {
    return {
      errorCode: 'SERVICE_DISABLED',
      httpStatus: httpStatus || 403,
      errorMessage: rawMessage,
    };
  }
  if (
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('access_token_type_unsupported') ||
    lower.includes('unauthenticated') ||
    lower.includes('permission_denied') ||
    httpStatus === 403 ||
    httpStatus === 401
  ) {
    return {
      errorCode: 'AUTH_ERROR',
      httpStatus: httpStatus || 401,
      errorMessage: rawMessage,
    };
  }
  if (
    httpStatus === 429 ||
    lower.includes('resource_exhausted') ||
    lower.includes('quota') ||
    lower.includes('rate limit')
  ) {
    return {
      errorCode: 'QUOTA_EXHAUSTED',
      httpStatus: 429,
      errorMessage: rawMessage,
    };
  }
  if (httpStatus === 404 || lower.includes('not_found') || lower.includes('is not found')) {
    return {
      errorCode: 'MODEL_NOT_FOUND',
      httpStatus: 404,
      errorMessage: rawMessage,
    };
  }
  if (lower.includes('failed to fetch') || lower.includes('networkerror') || lower.includes('load failed')) {
    return {
      errorCode: 'NETWORK_ERROR',
      httpStatus: null,
      errorMessage: rawMessage,
    };
  }

  return {
    errorCode: String(err?.code || httpStatus || 'AI_ERROR'),
    httpStatus,
    errorMessage: rawMessage,
  };
}

function isGloballyFatalKeyError(errMsg: string): boolean {
  const lower = errMsg.toLowerCase();
  return (
    lower.includes('reported as leaked') ||
    lower.includes('key was leaked') ||
    lower.includes('http_referrer_blocked') ||
    lower.includes('requests from referer')
  );
}

function isEndpointAuthOrServiceError(errMsg: string, httpStatus: number | null): boolean {
  const lower = errMsg.toLowerCase();
  return (
    httpStatus === 401 ||
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('access_token_type_unsupported') ||
    lower.includes('unauthenticated') ||
    lower.includes('service_disabled') ||
    lower.includes('has not been used in project')
  );
}

function getArabicGuidanceForErrorCode(errorCode: string, keyType: string): string {
  switch (errorCode) {
    case 'NO_BROWSER_GEMINI_KEY':
      return 'تأكد من وجود Secret باسم GEMINI_API_KEY أو VITE_GEMINI_API_KEY في GitHub Secrets بقيمة المفتاح الخام فقط، ثم أعد تشغيل النشر.';
    case 'API_KEY_LEAKED_REVOKED':
      return 'تم إلغاء هذا المفتاح من Google لأنه مكشوف؛ أنشئ مفتاحاً جديداً من Google AI Studio وقيّده بنطاق https://advisor.alzubyani.com/* ثم حدّث GitHub Secret.';
    case 'HTTP_REFERRER_BLOCKED':
      return 'قيود النطاق (HTTP Referrer) على المفتاح تمنع https://advisor.alzubyani.com/* — أضف النطاق ضمن النطاقات المسموحة في Google Cloud Credentials.';
    case 'AUTH_ERROR':
      return keyType.startsWith('AQ.')
        ? 'المفتاح يبدأ بـ AQ. (Vertex Express) ورفضه الخادم؛ يُنصح باستخدام مفتاح Gemini Developer API يبدأ بـ AIza من aistudio.google.com/apikey وتقييده بـ https://advisor.alzubyani.com/*.'
        : 'مفتاح API غير صالح أو منتهي الصلاحية في GitHub Secrets؛ أنشئ مفتاح Gemini API صالح (AIza...) من Google AI Studio وحدّث GitHub Secret ثم أعد النشر.';
    case 'SERVICE_DISABLED':
      return 'خدمة Generative Language API أو Vertex AI غير مفعّلة على مشروع Google Cloud المرتبط بهذا المفتاح.';
    case 'QUOTA_EXHAUSTED':
      return 'تم بلوغ حد الحصة المجانية/الطلبات في الدقيقة لهذا المفتاح؛ انتظر قليلاً أو فعّل الفوترة للمشروع.';
    default:
      return 'راجع تفاصيل الرد أعلاه وسجل المتصفح (Console) للتحقق من إعدادات المفتاح في GitHub Secrets.';
  }
}

export function formatDirectGeminiDiagnosticForDisplay(diag: DirectGeminiDiagnostic): string {
  const lines: string[] = [
    `مسار الاتصال: اتصال مباشر من المتصفح (GitHub Pages)`,
    `حالة المفتاح: ${diag.keyConfigured ? `متوفر (${diag.keyType})` : 'غير موجود في البناء (MISSING)'}`,
    `رمز الخطأ: ${diag.errorCode}${diag.httpStatus ? ` (HTTP ${diag.httpStatus})` : ''}`,
    `التوجيه المقترح: ${getArabicGuidanceForErrorCode(diag.errorCode, diag.keyType)}`,
  ];
  if (diag.attemptedModels.length > 0) {
    lines.push(`النماذج المُجرّبة: ${diag.attemptedModels.join(' → ')}`);
  }
  lines.push(`التفاصيل من Gemini API: ${diag.exactMessage.slice(0, 420)}`);
  if (diag.attemptLog.length > 0) {
    lines.push(
      'سجل المحاولات:',
      ...diag.attemptLog.map(
        (item) => `- [${item.model} / ${item.mode}] (${item.status}): ${item.message.slice(0, 180)}`
      )
    );
  }
  return lines.join('\n');
}

export async function generateContentDirectInBrowser(options: {
  contents: any;
  systemInstruction?: string;
  responseMimeType?: string;
  preferredModel?: string;
  zeroTemperature?: boolean;
}): Promise<{
  text: string | null;
  modelUsed?: string;
  errorCode?: string;
  errorMessage?: string;
  diagnostic?: DirectGeminiDiagnostic;
}> {
  const apiKey = getBrowserGeminiApiKey();
  const keyType = describeKeyType(apiKey);
  const clients = createBrowserGeminiClients();

  if (clients.length === 0) {
    const err = classifyBrowserGeminiError(new Error('NO_BROWSER_GEMINI_KEY'));
    const diagnostic: DirectGeminiDiagnostic = {
      connectionMode: 'direct_browser',
      keyConfigured: false,
      keyType,
      httpStatus: err.httpStatus,
      errorCode: err.errorCode,
      attemptedModels: [],
      exactMessage: err.errorMessage,
      attemptLog: [],
    };
    console.error(
      `[DirectGemini Browser Error] code=${diagnostic.errorCode} keyType=${keyType} msg=${diagnostic.exactMessage}`,
      diagnostic
    );
    return {
      text: null,
      errorCode: err.errorCode,
      errorMessage: err.errorMessage,
      diagnostic,
    };
  }

  const primaryModel =
    options.preferredModel ||
    (isBrowserPrimaryQuotaExhausted ? HIGH_ACCURACY_FLASH_MODEL : HIGH_ACCURACY_MODEL);

  const baseModels: string[] = [];
  const pushUnique = (list: string[], m: string) => {
    if (m && !list.includes(m)) list.push(m);
  };
  pushUnique(baseModels, primaryModel);
  pushUnique(baseModels, HIGH_ACCURACY_MODEL);
  pushUnique(baseModels, HIGH_ACCURACY_FLASH_MODEL);
  for (const fallbackModel of EXTERNAL_FALLBACK_MODELS) {
    pushUnique(baseModels, fallbackModel);
  }

  let lastErr: any = null;
  let lastModel = primaryModel;
  const attemptLog: Array<{ model: string; mode: string; status: string; message: string }> = [];
  const executedModels: string[] = [];

  for (const { mode, client } of clients) {
    let stopAllModes = false;

    const modeModels = baseModels.filter((m) => {
      if (mode === 'vertex' && isVertexGemini4Unsupported && m.startsWith('gemini-4-')) {
        return false;
      }
      if (mode === 'developer' && isDeveloperGemini4Unsupported && m.startsWith('gemini-4-')) {
        return false;
      }
      return true;
    });
    const activeModels = modeModels.length > 0 ? modeModels : baseModels;

    for (const model of activeModels) {
      lastModel = model;
      pushUnique(executedModels, model);
      try {
        const config = buildBrowserModelConfig(model, {
          systemInstruction: options.systemInstruction,
          responseMimeType: options.responseMimeType,
          zeroTemperature: options.zeroTemperature ?? false,
          thinkingLevel: model === 'gemini-4-hydrogen' ? ThinkingLevel.LOW : undefined,
        });

        const res: any = await client.models.generateContent({
          model,
          contents: options.contents,
          config,
        });

        const txt = extractResponseText(res);
        if (txt) {
          resolvedBrowserEndpointMode = mode;
          return { text: txt, modelUsed: model };
        }
        throw new Error(`Empty response from model ${model}`);
      } catch (err: any) {
        lastErr = err;
        const errMsg = redactSensitiveKey(String(err?.message || err));
        const httpStatus = extractHttpStatus(err, errMsg);
        const entry = {
          model,
          mode,
          status: String(httpStatus || err?.code || 'ERROR'),
          message: errMsg.slice(0, 350),
        };
        attemptLog.push(entry);
        console.error(
          `[DirectGemini Attempt Failed] mode=${mode} model=${model} status=${entry.status} keyType=${keyType} msg=${entry.message}`,
          entry
        );

        if (
          (httpStatus === 429 ||
            errMsg.includes('quota') ||
            errMsg.includes('RESOURCE_EXHAUSTED')) &&
          model === HIGH_ACCURACY_MODEL
        ) {
          isBrowserPrimaryQuotaExhausted = true;
        }

        if (httpStatus === 404 && model.startsWith('gemini-4-')) {
          if (mode === 'vertex') isVertexGemini4Unsupported = true;
          if (mode === 'developer') isDeveloperGemini4Unsupported = true;
        }

        if (isGloballyFatalKeyError(errMsg)) {
          stopAllModes = true;
          break;
        }

        // خطأ مصادقة خاص بنقطة النهاية (مثل 401 لمفتاح AQ. على developer): ننتقل لنقطة النهاية التالية بدلاً من الإيقاف الكامل
        if (isEndpointAuthOrServiceError(errMsg, httpStatus)) {
          break;
        }
      }
    }
    if (stopAllModes) break;
  }

  const classified = classifyBrowserGeminiError(lastErr);
  const diagnostic: DirectGeminiDiagnostic = {
    connectionMode: 'direct_browser',
    keyConfigured: true,
    keyType,
    httpStatus: classified.httpStatus,
    errorCode: classified.errorCode,
    attemptedModels: executedModels.length > 0 ? executedModels : baseModels,
    exactMessage: classified.errorMessage,
    attemptLog,
  };

  console.error(
    `[DirectGemini All Models Failed] code=${diagnostic.errorCode} http=${diagnostic.httpStatus ?? 'N/A'} keyType=${keyType} attempts=${attemptLog.length} msg=${diagnostic.exactMessage.slice(0, 300)}`,
    diagnostic
  );

  return {
    text: null,
    modelUsed: lastModel,
    errorCode: classified.errorCode,
    errorMessage: classified.errorMessage,
    diagnostic,
  };
}

function slicePreservingHeadAndTail(text: string, maxChars: number): string {
  const cleaned = String(text || '').trim();
  if (cleaned.length <= maxChars) return cleaned;
  const headSize = Math.floor(maxChars * 0.6);
  const tailSize = maxChars - headSize;
  return `${cleaned.slice(0, headSize)}\n\n[... تم اختصار منتصف النص للحفاظ على البداية والنهاية الكاملتين ...]\n\n${cleaned.slice(-tailSize)}`;
}

function detectFinalityForBrowserChat(
  deedContext?: ActiveDeedChatContext | null,
  analysis?: AnalysisResult | null
): boolean {
  if (deedContext?.isFinalOrDeadlineExceeded) return true;
  const dl = deedContext?.structuredAnalysis?.فحص_مدد_الاعتراض;
  if (dl?.isFinalByText || dl?.isDeadlineExceeded || dl?.isSupremeCourtFinal) return true;
  const explicitFlag = String(deedContext?.structuredAnalysis?.هل_الحكم_نهائي || '');
  if (/^\s*نعم\b/u.test(explicitFlag) && !/غير\s+نهائي|لم\s+يكتسب/u.test(explicitFlag)) return true;

  const combined = [
    deedContext?.deadlineStatusLabel,
    deedContext?.structuredAnalysis?.حالة_الصيغة_التنفيذية,
    deedContext?.structuredAnalysis?.الصفة_النهائية,
    deedContext?.structuredAnalysis?.الموقف_النظامي_الراهن?.الحالة,
    deedContext?.deedFullText ? String(deedContext.deedFullText).slice(-4000) : '',
    analysis?.detailedDeed?.currentStanding?.status,
    analysis?.detailedDeed?.verdict?.executability,
  ]
    .filter(Boolean)
    .join(' ');

  const stripped = combined.replace(
    /(?:غير\s+نهائي|ليس\s+نهائي(?:اً)?|غير\s+قطعي|لم\s+يكتسب\s+(?:الصفة\s+)?(?:القطعية|النهائية)|لم\s+تكتسب\s+(?:الصفة\s+)?(?:القطعية|النهائية))/gu,
    ' '
  );

  return /اكتسب\s+(?:الحكم\s+)?(?:الصفة\s+)?(?:النهائية|القطعية)|اكتسبت\s+(?:الصفة\s+)?(?:النهائية|القطعية)|مكتسب(?:ة)?\s+(?:لل)?قطعية|أصبح\s+(?:الحكم\s+)?نهائياً|حاز\s+قوة\s+الأمر\s+المقضي|بمضي\s+المدة|بمضي\s+مدة\s+الاعتراض|فوات\s+مدة\s+الاعتراض|الصيغة\s+التنفيذية|يُطلب\s+من\s+كافة\s+الوزارات|يطلب\s+من\s+كافة\s+الوزارات|واجب\s+النفاذ|واجب\s+التنفيذ|حكم\s+نهائي|نهائي\s+بات|المحكمة\s+العليا/u.test(
    stripped
  );
}

const BROWSER_JUDICIAL_SYSTEM_INSTRUCTION = `
أنت مستشار ومحلل قانوني وقضائي سعودي رفيع المستوى، متخصص وخبير في الأنظمة العدلية والقضائية المعمول بها في المملكة العربية السعودية ومحاكم وزارة العدل والنيابة العامة (نظام المرافعات الشرعية، نظام الإجراءات الجزائية، نظام الإثبات م/43، نظام المعاملات المدنية، نظام المحاكم التجارية، نظام التنفيذ، نظام العمل، نظام الأحوال الشخصية).
- التزم بالدقة الحرفية عند الإشارة لبيانات الصك المرفق (الأسماء الكاملة، أرقام الصك والقضية، التواريخ، المبالغ المالية، المنطوق حرفياً، وحالة القطعية).
- لا تختلق وقائع أو مواد نظامية غير واردة في الصك، وفي حال عدم ورود معلومة اذكر ذلك بوضوح: "${MISSING_DATA_PLACEHOLDER}".
`.trim();

/**
 * المحادثة التفاعلية المباشرة مع Gemini من المتصفح (للاستضافة الثابتة على GitHub Pages)
 */
export async function chatWithJudicialConsultantDirectInBrowser(params: {
  messages: Array<{ role: 'user' | 'model'; text: string }>;
  roleId: string;
  modelChoice?: string;
  userPartyRole?: UserPartyRole;
  deedContext?: ActiveDeedChatContext | null;
  analysis?: AnalysisResult | null;
}): Promise<{
  reply: string | null;
  modelUsed?: string;
  errorCode?: string;
  errorMessage?: string;
  diagnosticText?: string;
}> {
  const { messages, roleId, modelChoice, deedContext, analysis } = params;
  const resolvedPartyRole = normalizeUserPartyRole(
    params.userPartyRole || deedContext?.userPartyRole
  );
  const partyRoleGuidance = buildPartyRoleGuidance(resolvedPartyRole);
  const today = getTodaySaudiDates();
  const isFinalJudgment = detectFinalityForBrowserChat(deedContext, analysis);

  let specialistFocus =
    'أنت مستشار قضائي وقانوني سعودي خبير في جميع الأنظمة العدلية (المرافعات الشرعية، الإجراءات الجزائية، الإثبات، المعاملات المدنية، المحاكم التجارية، العمل، الأحوال الشخصية، والتنفيذ).';
  if (roleId === 'procedural_defense') {
    specialistFocus =
      'أنت مستشار متخصص في الدفوع الجزائية ومشروعية إجراءات الضبط الجنائي والاستيقاف والقبض والتفتيش ومدد التوقيف وفق نظام الإجراءات الجزائية السعودي، مع قدرتك الكاملة على الإجابة عن أي سؤال في سائر الأنظمة السعودية إذا كان الصك غير جزائي.';
  } else if (roleId === 'evidence_law') {
    specialistFocus =
      'أنت خبير في نظام الإثبات السعودي (المرسوم الملكي م/43) وحجية الإقرار والدليل الرقمي والمحررات والشهود وتقارير الخبرة.';
  } else if (roleId === 'prosecution_counsel') {
    specialistFocus =
      'أنت مستشار متخصص في التكييف النظامي وتقييم الأدلة وصياغة اللوائح والمذكرات القضائية وفق الأنظمة السعودية.';
  }

  const hasActiveDeed = Boolean(
    deedContext &&
      (deedContext.deedFullText ||
        deedContext.structuredAnalysis ||
        deedContext.textAnalysisSummary ||
        deedContext.deedNumber ||
        deedContext.caseNumber ||
        deedContext.verbatimVerdict)
  );

  const finalityDirective = isFinalJudgment
    ? `
تنبيه قطعي ملزم بشأن حالة هذا الحكم:
- الحكم المرفق في هذه الجلسة «نهائي / مكتسب للقطعية أو واجب التنفيذ» (أو انقضت مهلة استئنافه النظامية).
- يُمنع منعاً باتاً اقتراح تقديم لائحة استئناف عادية أو ذكر مهلة (30 يوماً) أو (10 أيام) للاعتراض بالاستئناف وكأن الحكم ابتدائي لم يكتسب القطعية!
- وجّه إجاباتك بوضوح وفق وضعه الفعلي كحكم نهائي/واجب التنفيذ، وناقش عند الحاجة المسارات النظامية الملائمة لما بعد القطعية فقط (مثل: التماس إعادة النظر عند تحقق إحدى الحالات الحصرية في المادة 200 مرافعات أو 204 إجراءات جزائية، طلب النقض أمام المحكمة العليا إذا كان الصك استئنافياً وضمن المهلة، طلب التصحيح أو التفسير للمواد 171-173 عند وجود خطأ مادي أو لبس في المنطوق، أو إجراءات التنفيذ / منازعة التنفيذ / التسوية والصلح التنفيذي عبر منصة تراضي).`
    : `
التوافق مع حالة الحكم والمدة:
- راعِ دائماً درجة الحكم المذكورة في الصك (ابتدائي ضمن المدة / مستأنف / مكتسب القطعية / واجب التنفيذ) ولا تذكر مهلة الاستئناف (30 يوماً أو 10 أيام) إلا إذا كان الحكم ابتدائياً ولم يكتسب القطعية فعلاً.`;

  const roleInstruction = `${BROWSER_JUDICIAL_SYSTEM_INSTRUCTION}

${specialistFocus}
تاريخ اليوم المرجعي: ${today.gregorianISO} ميلادي (الموافق ${today.hijriFormatted}).
${partyRoleGuidance}
${finalityDirective}

أسلوب الحوار التفاعلي المباشر (قواعد صارمة ومُلزمة):
1. حوار طبيعي حقيقي ومباشر (أخذ وعطاء): أجب مباشرةً على سؤال المستخدم الحالي بأسلوب استشاري عربي فصيح وواضح وودود، واستفد من سجل الرسائل السابقة في المحادثة لمتابعة النقاش وتعميقه دون تكرار ما سبق ذكره.
2. يُحظر تماماً استخدام أي قالب نصي جامد أو متكرر: لا تكرر أبداً الهيكل الثابت («1. التكييف النظامي / 2. المرتكزات النظامية الإلزامية / 3. التوجيه الاستراتيجي الموصى به») كإجابة موحدة لكل سؤال؛ بل خصّص شكل الرد وطوله وتفصيله بحسب طبيعة سؤال المستخدم بالضبط (تحية أو سؤال قصير = رد لطيف ومباشر، سؤال تفصيلي = تحليل معمق، طلب صياغة مذكرة = مسودة قضائية متكاملة).
3. القراءة الشاملة والدقة الحرفية للصك: اعتمد على نص الصك الكامل المرفق في الجلسة (الأطراف بأسمائهم الكاملة، رقم الصك والقضية، المحكمة والدائرة، الوقائع، الضبط، الأسباب، المنطوق حرفياً، المبالغ المالية، الصفة المختارة، وحالة القطعية). لا تختلق وقائع أو مواد نظامية غير موجودة.
4. التكيف مع نوع القضية: إذا كانت القضية حقوقية أو تجارية أو مقاولات أو أحوال شخصية أو عمالية، فلا تخلطها بمواد «نظام الإجراءات الجزائية» أو «القبض والتفتيش» إلا إذا سأل المستخدم عنها صراحة.
5. نقطة متابعة ذكية عند الحاجة: في ختام ردك (متى كان ذلك مفيداً لاستكمال الصورة أو مساعدة المستخدم خطوة بخطوة)، اطرح سؤالاً واحداً محدداً ومفيداً أو اقترح خطوة تالية عملية مرتبطة بسؤاله ووقائع صكه، دون إطالة مفتعلة.
6. عند طلب صياغة أو تعديل مذكرة أو لائحة أو رد: صُغها مباشرة بصياغة قضائية سعودية رصينة وجاهزة للنسخ ومبنية حصراً على وقائع الصك وحالته النظامية الفعلية، مع تذييلها بتنبيه موجز بضرورة مراجعة محامٍ مرخص قبل التقديم الرسمي.`;

  const formattedContents: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }> = [];

  if (hasActiveDeed && deedContext) {
    const deedSections: string[] = [
      `[بيانات الصك والقضية النشطة في هذه المحادثة — مرجعك الأساسي الحرفي]:`,
      `- الصفة المختارة للمستخدم: ${
        resolvedPartyRole === 'plaintiff'
          ? 'المدّعي'
          : resolvedPartyRole === 'defendant'
            ? 'المدّعى عليه'
            : 'غير محدد (توجيه متوازن)'
      }`,
      `- هل الحكم نهائي/مكتسب القطعية أو متجاوز لمدة الاستئناف: ${
        isFinalJudgment
          ? 'نعم — حكم نهائي / مكتسب القطعية أو واجب التنفيذ'
          : 'لم يثبت اكتساب القطعية بعد (راجع التفاصيل أدناه)'
      }`,
    ];
    if (deedContext.deedNumber) deedSections.push(`- رقم الصك: ${deedContext.deedNumber}`);
    if (deedContext.caseNumber) deedSections.push(`- رقم القضية: ${deedContext.caseNumber}`);
    if (deedContext.courtName) deedSections.push(`- المحكمة: ${deedContext.courtName}`);
    if (deedContext.circuitName) deedSections.push(`- الدائرة القضائية: ${deedContext.circuitName}`);
    if (deedContext.caseType) deedSections.push(`- نوع القضية: ${deedContext.caseType}`);
    if (deedContext.hijriDate) deedSections.push(`- تاريخ الصك الهجري: ${deedContext.hijriDate}`);
    if (deedContext.plaintiff) deedSections.push(`- المدّعي: ${deedContext.plaintiff}`);
    if (deedContext.defendant) deedSections.push(`- المدّعى عليه: ${deedContext.defendant}`);
    if (deedContext.deadlineStatusLabel) {
      deedSections.push(`- حالة المدة والقطعية: ${deedContext.deadlineStatusLabel}`);
    }
    if (deedContext.verbatimVerdict) {
      deedSections.push(`\n[منطوق الحكم حرفياً]:\n${deedContext.verbatimVerdict}`);
    }
    if (deedContext.deedFullText) {
      deedSections.push(
        `\n[النص الكامل للصك / الوثيقة]:\n${slicePreservingHeadAndTail(String(deedContext.deedFullText), 42000)}`
      );
    }
    if (deedContext.textAnalysisSummary) {
      deedSections.push(
        `\n[ملخص التحليل النصي للصك]:\n${slicePreservingHeadAndTail(String(deedContext.textAnalysisSummary), 12000)}`
      );
    }
    if (deedContext.structuredAnalysis && typeof deedContext.structuredAnalysis === 'object') {
      deedSections.push(
        `\n[التحليل البنيوي المستخرج من الصك]:\n${JSON.stringify(deedContext.structuredAnalysis, null, 2).slice(0, 22000)}`
      );
    }

    formattedContents.push({
      role: 'user',
      parts: [
        {
          text: `${deedSections.join('\n')}\n\nاعتمد كامل معطيات هذا الصك وحالة الحكم والصفة المختارة للإجابة التفاعلية المباشرة على أسئلة المستخدم في هذه الجلسة دون قوالب مكررة.`,
        },
      ],
    });
    formattedContents.push({
      role: 'model',
      parts: [
        {
          text: 'اطلعت على كامل بيانات الصك ووقائعه وأسبابه ومنطوقه وحالة قطعيّته، وأنا جاهز للحوار المباشر والإجابة عن كل سؤال يطرحه المستفيد بدقة.',
        },
      ],
    });
  } else if (analysis) {
    const compactCase = {
      summary: analysis.caseSummary,
      caseNumber: analysis.caseNumber,
      jurisdiction: analysis.jurisdiction,
      parties: analysis.parties,
      proceduralLegality: analysis.proceduralLegality,
      charges: analysis.chargesAndStatutes,
      evidence: analysis.evidenceEvaluationUnderSaudiEvidenceLaw,
      discrepancies: analysis.testimonyComparison,
      deedVerdict: analysis.deedVerdict,
      detailedDeed: analysis.detailedDeed,
      isFinalJudgment,
      userPartyRole: resolvedPartyRole,
    };
    formattedContents.push({
      role: 'user',
      parts: [
        {
          text: `[معطيات الملف محل الاستشارة]:\n${JSON.stringify(compactCase, null, 2).slice(0, 32000)}`,
        },
      ],
    });
    formattedContents.push({
      role: 'model',
      parts: [
        {
          text: 'اطلعت على كامل وقائع الملف ومعطياته، وأنا جاهز للحوار المباشر والإجابة عن أسئلتك بدقة.',
        },
      ],
    });
  }

  const cleanHistory = (Array.isArray(messages) ? messages : [])
    .filter((m) => m && typeof m.text === 'string' && m.text.trim())
    .map((m) => ({
      role: (m.role === 'user' ? 'user' : 'model') as 'user' | 'model',
      text: m.text.trim(),
    }));

  let seenUserTurn = false;
  for (const msg of cleanHistory) {
    if (!seenUserTurn && msg.role === 'model') {
      continue;
    }
    if (msg.role === 'user') seenUserTurn = true;

    const prev = formattedContents[formattedContents.length - 1];
    if (prev && prev.role === msg.role) {
      prev.parts.push({ text: msg.text });
    } else {
      formattedContents.push({ role: msg.role, parts: [{ text: msg.text }] });
    }
  }

  if (formattedContents.length === 0 || formattedContents[formattedContents.length - 1].role !== 'user') {
    return {
      reply: null,
      errorCode: 'INVALID_CHAT_HISTORY',
      errorMessage: 'Chat history must end with a non-empty user message.',
      diagnosticText: 'رمز الخطأ: INVALID_CHAT_HISTORY — لم يتم العثور على رسالة مستخدم صالحة.',
    };
  }

  const selectedModel =
    modelChoice === 'flash' || modelChoice === 'fast'
      ? HIGH_ACCURACY_FLASH_MODEL
      : HIGH_ACCURACY_MODEL;

  const outcome = await generateContentDirectInBrowser({
    contents: formattedContents,
    systemInstruction: roleInstruction,
    preferredModel: selectedModel,
    zeroTemperature: false,
  });

  return {
    reply: outcome.text,
    modelUsed: outcome.modelUsed,
    errorCode: outcome.errorCode,
    errorMessage: outcome.errorMessage,
    diagnosticText: outcome.diagnostic
      ? formatDirectGeminiDiagnosticForDisplay(outcome.diagnostic)
      : outcome.errorMessage,
  };
}

/**
 * تحليل صك حكم (ملف/صور/نص) مباشرة عبر Gemini من المتصفح في حال الاستضافة الثابتة
 */
export async function analyzeDeedDirectInBrowser(params: {
  fileBase64?: string;
  mimeType?: string;
  documentText?: string;
  userPartyRole?: UserPartyRole;
  pageImages?: Array<{ base64: string; mimeType: string; pageNumber: number }>;
}): Promise<{ parsed: Record<string, any> | null; errorCode?: string; errorMessage?: string }> {
  const resolvedRole = normalizeUserPartyRole(params.userPartyRole);
  const today = getTodaySaudiDates();
  const baseUserPrompt = buildDeedAnalysisUserPrompt(
    today.gregorianISO,
    today.hijriFormatted,
    resolvedRole
  );

  const hasPageImages = Array.isArray(params.pageImages) && params.pageImages.length > 0;
  const hasFile = Boolean(params.fileBase64 && params.fileBase64.trim());
  const hasText = Boolean(params.documentText && params.documentText.trim().length >= 20);

  const parts: any[] = [];
  if (hasPageImages && params.pageImages) {
    for (const img of params.pageImages.slice(0, 12)) {
      parts.push({
        inlineData: {
          mimeType: img.mimeType || 'image/jpeg',
          data: img.base64,
        },
      });
    }
  } else if (hasFile && params.fileBase64) {
    const cleanBase64 = params.fileBase64.includes(';base64,')
      ? params.fileBase64.split(';base64,')[1]
      : params.fileBase64;
    parts.push({
      inlineData: {
        mimeType: params.mimeType || 'application/pdf',
        data: cleanBase64.trim(),
      },
    });
  }

  const textSection = hasText
    ? `\n\nنص صك الحكم المرفق:\n"""\n${params.documentText!.trim()}\n"""`
    : '';
  parts.push({ text: `${baseUserPrompt}${textSection}` });

  const res = await generateContentDirectInBrowser({
    contents: { parts },
    systemInstruction: DEED_ANALYSIS_SYSTEM_PROMPT,
    responseMimeType: 'application/json',
    preferredModel: HIGH_ACCURACY_MODEL,
    zeroTemperature: true,
  });

  if (!res.text) {
    return {
      parsed: null,
      errorCode: res.errorCode,
      errorMessage: res.errorMessage,
    };
  }

  const parsed = safeExtractJson(res.text);
  return {
    parsed,
    errorCode: parsed ? undefined : 'INVALID_JSON_FROM_MODEL',
    errorMessage: parsed ? undefined : 'Model returned non-JSON deed analysis output.',
  };
}

/**
 * صياغة مذكرة قانونية بصيغة JSON مباشرة عبر Gemini من المتصفح في حال الاستضافة الثابتة
 */
export async function draftLegalMemoDirectInBrowser(
  prompt: string
): Promise<Record<string, any> | null> {
  const res = await generateContentDirectInBrowser({
    contents: prompt,
    systemInstruction: BROWSER_JUDICIAL_SYSTEM_INSTRUCTION,
    responseMimeType: 'application/json',
    preferredModel: HIGH_ACCURACY_MODEL,
    zeroTemperature: true,
  });
  return res.text ? safeExtractJson(res.text) : null;
}

/**
 * تحليل نص صك أو شرح مادة نظامية أو صياغة لائحة مباشرة عبر Gemini من المتصفح في حال الاستضافة الثابتة
 */
export async function generatePlainLegalTextDirectInBrowser(
  prompt: string,
  preferredModel = HIGH_ACCURACY_MODEL
): Promise<string | null> {
  const res = await generateContentDirectInBrowser({
    contents: prompt,
    systemInstruction: BROWSER_JUDICIAL_SYSTEM_INSTRUCTION,
    preferredModel,
    zeroTemperature: true,
  });
  return res.text;
}

/**
 * توسيع تفاصيل التسبيب أو ملاحظات ما بعد المدة مباشرة عبر Gemini في الاستضافة الثابتة
 */
export async function expandDeedDetailsDirectInBrowser(params: {
  compactContext: Record<string, any>;
  mode: 'post_deadline_deep' | 'reasoning_deep';
  userPartyRole?: UserPartyRole;
}): Promise<Record<string, any> | null> {
  const resolvedRole = normalizeUserPartyRole(params.userPartyRole);
  const roleGuidance = buildPartyRoleGuidance(resolvedRole);
  const today = getTodaySaudiDates();

  const prompt =
    params.mode === 'reasoning_deep'
      ? `تاريخ اليوم: ${today.gregorianISO} (${today.hijriFormatted}).\n${roleGuidance}\n\nبناءً على بيانات الصك التالية فقط دون أي اختلاق، وسّع تحليل التسبيب القضائي والتوصيات العملية بالأولوية وأخرج JSON فقط بالبنية:\n{\n  "تحليل_التسبيب_القضائي": {\n    "سلامة_الاستدلال_بالمواد": "تقييم دقيق...",\n    "تقييم_تقارير_الخبرة": "تقييم دقيق...",\n    "نقاط_القوة_في_الحيثيات": ["..."],\n    "نقاط_الضعف_والثغرات": ["..."]\n  },\n  "التوصيات_العملية_بالاولوية": [\n    { "الترتيب": 1, "الاجراء": "...", "السبب_النظامي": "...", "التوقيت": "..." }\n  ]\n}\n\nبيانات الصك:\n${JSON.stringify(params.compactContext || {}, null, 2).slice(0, 26000)}`
      : `تاريخ اليوم: ${today.gregorianISO} (${today.hijriFormatted}).\n${roleGuidance}\n\nبناءً على بيانات الصك التالية فقط دون أي اختلاق، قدّم ملاحظات استشارية معمقة ومخصصة لوضعه بعد اكتساب القطعية أو فوات المدة النظامية (تشمل التماس إعادة النظر، النقض أمام المحكمة العليا إن انطبق، التصحيح أو التفسير، والتسوية أو التنفيذ النظامي) وأخرج JSON فقط بالبنية:\n{\n  "العنوان": "ملاحظات استشارية بعد اكتساب القطعية / فوات مدة الاعتراض",\n  "ملخص_الوضع": "...",\n  "المسارات_البديلة": [\n    { "المسار": "...", "السند_النظامي": "...", "مدى_الملاءمة": "...", "التوجيه_العملي": "..." }\n  ]\n}\n\nبيانات الصك:\n${JSON.stringify(params.compactContext || {}, null, 2).slice(0, 26000)}`;

  const res = await generateContentDirectInBrowser({
    contents: prompt,
    systemInstruction: BROWSER_JUDICIAL_SYSTEM_INSTRUCTION,
    responseMimeType: 'application/json',
    preferredModel: HIGH_ACCURACY_MODEL,
    zeroTemperature: true,
  });

  return res.text ? safeExtractJson(res.text) : null;
}

/**
 * التحليل الشامل لمحاضر الضبط والنيابة وتفنيد صكوك الأحكام مباشرة عبر Gemini في الاستضافة الثابتة
 */
export async function analyzeGeneralDocumentDirectInBrowser(payload: {
  documentText?: string;
  documentType?: string;
  imageBase64?: string;
  fileBase64?: string;
  mimeType?: string;
  fileName?: string;
  caseFocus?: string;
}): Promise<Record<string, any> | null> {
  const today = getTodaySaudiDates();
  const docType = payload.documentType || 'وثيقة قضائية أو محضر ضبط';
  const caseFocus = payload.caseFocus || 'تحليل شامل وتفنيد الإجراءات والأقوال والأدلة والمنطوق';

  const parts: any[] = [];
  const rawBase64 = payload.fileBase64 || payload.imageBase64;
  if (rawBase64 && typeof rawBase64 === 'string' && rawBase64.trim().length > 40) {
    const cleanBase64 = rawBase64.includes(';base64,') ? rawBase64.split(';base64,')[1] : rawBase64;
    let effectiveMime = String(payload.mimeType || '').toLowerCase().trim();
    if (effectiveMime === 'image/jpg') effectiveMime = 'image/jpeg';
    if (!effectiveMime && payload.fileName) {
      const lower = payload.fileName.toLowerCase();
      if (lower.endsWith('.pdf')) effectiveMime = 'application/pdf';
      else if (lower.endsWith('.png')) effectiveMime = 'image/png';
      else if (lower.endsWith('.webp')) effectiveMime = 'image/webp';
      else effectiveMime = 'image/jpeg';
    }
    if (!effectiveMime) effectiveMime = 'application/pdf';
    parts.push({
      inlineData: {
        mimeType: effectiveMime,
        data: cleanBase64.trim(),
      },
    });
  }

  const textBlock =
    payload.documentText && payload.documentText.trim().length > 0
      ? `\n\nنص المستند المرفق:\n"""\n${slicePreservingHeadAndTail(payload.documentText, 50000)}\n"""`
      : '';

  const prompt = `
تاريخ اليوم المرجعي: ${today.gregorianISO} (${today.hijriFormatted}).
نوع الوثيقة: ${docType}.
محور التركيز المطلوب: ${caseFocus}.

قم بفحص المستند المرفق بدقة حرفية تامة وفق الأنظمة السعودية السارية دون اختلاق أي وقائع أو أرقام أو مواد غير واردة، واستخرج تقريراً منظماً بصيغة JSON فقط يحتوي على الحقول الأساسية التالية:
{
  "caseSummary": "ملخص دقيق لوقائع المستند ومنطوقه وحالته النظامية",
  "caseNumber": "رقم القضية أو الصك حرفياً كما ورد",
  "caseDate": "تاريخ الصك أو المحضر حرفياً",
  "jurisdiction": "المحكمة أو الجهة المختصة",
  "parties": [{ "role": "الصفة", "name": "الاسم الكامل حرفياً", "idNumber": "الهوية/السجل إن وردت" }],
  "chargesAndStatutes": [{ "charge": "الموضوع/المطالبة/التهمة", "statute": "النظام", "article": "المادة", "analysis": "التحليل" }],
  "proceduralLegality": { "overallStatus": "سليم/ملاحظات إجرائية/بطلان محتمل", "summary": "ملخص", "proceduralViolations": [] },
  "evidenceEvaluationUnderSaudiEvidenceLaw": [{ "evidenceItem": "الدليل", "type": "نوعه", "statutoryBasis": "السند في نظام الإثبات", "strength": "قوي/متوسط/ضعيف", "critique": "التقييم" }],
  "testimonyComparison": [],
  "defenseStrategy": { "formalDefenses": [], "substantiveDefenses": [], "recommendations": [] },
  "unclearOrMissingElements": [],
  "disclaimer": "هذا التحليل استرشادي ومخصص للدراسة والمساندة الفنية ولا يغني عن مراجعة محامٍ مرخص."
}${textBlock}`.trim();

  parts.push({ text: prompt });

  const res = await generateContentDirectInBrowser({
    contents: { parts },
    systemInstruction: DEED_ANALYSIS_SYSTEM_PROMPT,
    responseMimeType: 'application/json',
    preferredModel: HIGH_ACCURACY_MODEL,
    zeroTemperature: true,
  });

  return res.text ? safeExtractJson(res.text) : null;
}

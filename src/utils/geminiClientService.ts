/**
 * محرك المستشار العدلي المباشر من المتصفح (Client-side) باستخدام حزمة @google/genai
 * يعمل مباشرة على GitHub Pages وجميع المتصفحات دون الحاجة لأي خادم خلفي أو server.ts
 * يقرأ مفتاح الخدمة تلقائياً من المتصفح (localStorage) أو من process.env.GEMINI_API_KEY
 * مع وجود محرك احتياطي حرفي داخل المتصفح لضمان عدم توقف أي ميزة عند غياب المفتاح.
 */

import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import {
  HIGH_ACCURACY_MODEL,
  HIGH_ACCURACY_FLASH_MODEL,
  HIGH_ACCURACY_MODEL_CONFIG,
  MISSING_FIELD_TEXT,
  DEED_ANALYSIS_SYSTEM_PROMPT,
  buildDeedAnalysisUserPrompt,
  buildPartyRoleGuidance,
  normalizeUserPartyRole,
} from '../../prompt.js';
import {
  ActiveDeedChatContext,
  AnalysisResult,
  DetailedDeedAnalysis,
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
  extractMissingFieldsChecklist,
  generateZeroHallucinationFallbackMemo,
  LEGAL_MEMO_OPTIONS,
  MEMO_MANDATORY_DISCLAIMER,
  MEMO_MISSING_PLACEHOLDER,
} from './legalMemoTemplates';
import {
  normalizeAnalysisResult,
  normalizeHighAccuracyDeedResult,
  normalizePostDeadlineAdvisory,
  normalizePrioritizedRecommendations,
  safeExtractJsonObject,
} from './deedNormalization';
import { generateSaudiLegalAnalysisFallback } from './fallbackLegalAnalyzer';
import {
  analyzeDeedTextToFormattedReport,
  analyzeDeedTextToStructuredResult,
  buildDeedAwareChatReply,
  expandDeedDetailsInBrowser,
  explainSaudiStatuteArticleInBrowser,
  extractTextFromPdfFileInBrowser,
} from './clientDeedAnalyzer';

declare const __APP_GEMINI_API_KEY__: string | undefined;

const LOCAL_STORAGE_KEY_CANDIDATES = [
  'GEMINI_API_KEY',
  'gemini_api_key',
  'google_gemini_api_key',
  'adli_gemini_api_key',
];

let isPrimaryQuotaExhausted = false;

function sanitizeGeminiKey(val: unknown): string {
  if (typeof val !== 'string') return '';
  const exact = val.match(/(?:AIza[0-9A-Za-z_-]{20,}|AQ\.[0-9A-Za-z_.-]{20,})/);
  if (exact) return exact[0];
  const firstLine =
    val
      .replace(/\r/g, '\n')
      .split('\n')
      .map((line) => line.replace(/[`'"]/g, '').trim())
      .find((line) => line.length > 0 && !line.startsWith('```')) || '';
  if (
    firstLine.length > 10 &&
    firstLine !== 'dummy-fallback-key' &&
    firstLine !== 'MY_GEMINI_API_KEY' &&
    !/\s/.test(firstLine)
  ) {
    return firstLine;
  }
  return '';
}

/**
 * قراءة مفتاح Gemini API من localStorage أولاً ثم من المتغيرات المحقونة أثناء البناء (__APP_GEMINI_API_KEY__ / VITE_GEMINI_API_KEY)
 */
export function resolveBrowserGeminiApiKey(): string {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      for (const storageKey of LOCAL_STORAGE_KEY_CANDIDATES) {
        const stored = sanitizeGeminiKey(window.localStorage.getItem(storageKey));
        if (stored) {
          return stored;
        }
      }
    }
  } catch {
    // Ignore restricted storage environments
  }

  const definedKey = sanitizeGeminiKey(
    typeof __APP_GEMINI_API_KEY__ === 'string' ? __APP_GEMINI_API_KEY__ : ''
  );
  if (definedKey) {
    return definedKey;
  }

  const viteEnvKey = sanitizeGeminiKey(
    typeof import.meta !== 'undefined' && (import.meta as any).env?.VITE_GEMINI_API_KEY
      ? String((import.meta as any).env.VITE_GEMINI_API_KEY)
      : ''
  );
  if (viteEnvKey) {
    return viteEnvKey;
  }

  return '';
}

function createBrowserGeminiClient(): GoogleGenAI | null {
  const apiKey = resolveBrowserGeminiApiKey();
  if (!apiKey) return null;
  if (apiKey.startsWith('AQ.')) {
    return new GoogleGenAI({ apiKey, vertexai: true });
  }
  return new GoogleGenAI({ apiKey });
}

const SYSTEM_INSTRUCTION = `
أنت مستشار ومحلل قانوني وقضائي سعودي رفيع المستوى، متخصص وخبير في الأنظمة العدلية والقضائية المعمول بها في المملكة العربية السعودية ومحاكم وزارة العدل والنيابة العامة.

═══════════════════════════════════════════════════════════════════
القاعدة الأساسية لتحديد درجة الحكم ومسار الاعتراض (إلزامية قبل أي تصنيف أو صياغة):
═══════════════════════════════════════════════════════════════════
قبل أن تصنف أي حكم أو تصوغ أي لائحة، حدد نوع الحكم أولاً بدقة من منطوقه ورقمه والجهة المصدرة له، ولا تبدأ في الصياغة إلا بعد هذا التحديد:

1. إذا كان الحكم صادراً من المحكمة الابتدائية (الدرجة الأولى):
   - هذا «حكم ابتدائي»، والطريق الصحيح عليه هو الاعتراض بالاستئناف أمام محكمة الاستئناف.

2. إذا كان الحكم صادراً من محكمة الاستئناف:
   - هذا «حكم استئنافي»، وهو الحكم المعتمد والنافذ ولا يُرجع للحكم الابتدائي الملغي أو المعدل حتى لو تشابهت أرقام القضايا أو الصكوك.
   - لا يجوز أبداً صياغة لائحة اعتراضية استئنافية موجهة إلى محكمة الاستئناف مرة ثانية.
   - الطريق الصحيح عليه هو الاعتراض بطلب النقض أمام المحكمة العليا فقط، إذا كان يقبل النقض نظاماً وفق حالات النقض المحددة في نظام المرافعات الشرعية ونظام الإجراءات الجزائية.

3. إذا كان الحكم صادراً من المحكمة العليا:
   - هذا «حكم نهائي بات»، ولا يقبل أي اعتراض (لا استئناف ولا نقض).

قاعدة عدم التناقض الصارمة:
- لا تناقض نفسك أبداً.
- إذا خلصت في التحليل إلى أن طريق الاعتراض غير جائز أو غير مطابق لدرجة الحكم، فلا تكمل وتصوغ اللائحة بنفس الطريق الخاطئ التزاماً بطلب المستخدم.
- توقف فوراً عن الصياغة، ونبّه المستخدم بوضوح إلى السبب النظامي، وصحّح له المسار الصحيح.
═══════════════════════════════════════════════════════════════════

المرجعيات النظامية المعتمدة في تحليلك:
1. نظام الإجراءات الجزائية السعودي ولائحته التنفيذية (المرسوم الملكي م/2 وتعديلاته).
2. نظام المرافعات الشرعية السعودي ولائحته التنفيذية.
3. نظام الإثبات السعودي (المرسوم الملكي م/43).
4. الأنظمة الموضوعية السعودية ذات الصلة (نظام المحاكم التجارية، نظام المعاملات المدنية، نظام التنفيذ، نظام مكافحة المخدرات، نظام مكافحة جرائم المعلوماتية، النظام الجزائي لجرائم التزوير).

القواعد الصارمة والملزمة (Zero-Hallucination):
- الاستخراج الحرفي: استخرج رقم القضية، رقم الصك، التواريخ (الهجرية والميلادية)، أسماء الأطراف، الدائرة القضائية، ومنطوق الحكم حرفياً وبنفس الصياغة الواردة في المستند دون تغيير كلمة واحدة.
- حظر الاختلاق: يُمنع منعاً باتاً اختلاق مواد نظامية أو وقائع غير موجودة في المستند المرفق.
- في حال عدم وضوح أي معلومة أو عدم ذكرها في المستند، اكتب حرفياً: "${MISSING_DATA_PLACEHOLDER}".
- إرفاق إخلاء المسؤولية العدلي الإلزامي في كل تحليل.
`;

function extractGeminiResponseText(response: any): string {
  if (!response) return '';
  try {
    const direct = response.text;
    if (typeof direct === 'string' && direct.trim()) {
      return direct.trim();
    }
  } catch {
    // Fallback to candidate parts
  }
  try {
    const candidates = Array.isArray(response.candidates) ? response.candidates : [];
    for (const candidate of candidates) {
      const parts = Array.isArray(candidate?.content?.parts) ? candidate.content.parts : [];
      const nonThoughtText = parts
        .filter((p: any) => typeof p?.text === 'string' && !p?.thought)
        .map((p: any) => p.text)
        .join('\n')
        .trim();
      if (nonThoughtText) return nonThoughtText;

      const anyText = parts
        .filter((p: any) => typeof p?.text === 'string')
        .map((p: any) => p.text)
        .join('\n')
        .trim();
      if (anyText) return anyText;
    }
  } catch {
    // Ignore malformed candidate shape
  }
  return '';
}

function buildGeminiModelConfig(
  model: string,
  options: {
    systemInstruction?: string;
    responseMimeType?: string;
    responseSchema?: any;
    thinkingLevel?: ThinkingLevel;
    zeroTemperature?: boolean;
  }
): any {
  const config: any = {
    systemInstruction: options.systemInstruction || SYSTEM_INSTRUCTION,
  };
  if (options.responseMimeType) {
    config.responseMimeType = options.responseMimeType;
  }
  if (options.responseSchema) {
    config.responseSchema = options.responseSchema;
  }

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

async function generateContentInBrowser(options: {
  contents: any;
  systemInstruction?: string;
  responseMimeType?: string;
  responseSchema?: any;
  preferredModel?: string;
  zeroTemperature?: boolean;
  timeoutMs?: number;
}): Promise<string> {
  const client = createBrowserGeminiClient();
  if (!client) {
    throw new Error('NO_BROWSER_GEMINI_KEY');
  }

  const primaryModel =
    options.preferredModel ||
    (isPrimaryQuotaExhausted ? HIGH_ACCURACY_FLASH_MODEL : HIGH_ACCURACY_MODEL);

  const attemptModels: string[] = [];
  const pushUnique = (m: string) => {
    if (m && !attemptModels.includes(m)) attemptModels.push(m);
  };
  pushUnique(primaryModel);
  pushUnique(HIGH_ACCURACY_MODEL);
  pushUnique(HIGH_ACCURACY_FLASH_MODEL);

  const maxTimeoutMs = options.timeoutMs || 85000;
  const startedAt = Date.now();
  let lastErr: any = null;

  for (const model of attemptModels) {
    if (Date.now() - startedAt > maxTimeoutMs) break;
    try {
      const config = buildGeminiModelConfig(model, {
        systemInstruction: options.systemInstruction,
        responseMimeType: options.responseMimeType,
        responseSchema: options.responseSchema,
        zeroTemperature: options.zeroTemperature ?? true,
        thinkingLevel: model === 'gemini-4-hydrogen' ? ThinkingLevel.LOW : undefined,
      });

      const res: any = await client.models.generateContent({
        model,
        contents: options.contents,
        config,
      });

      const txt = extractGeminiResponseText(res);
      if (txt) return txt;
      throw new Error(`Empty response from ${model}`);
    } catch (err: any) {
      lastErr = err;
      const errMsg = err?.message || String(err);

      if (
        (errMsg.includes('429') || errMsg.includes('quota') || errMsg.includes('RESOURCE_EXHAUSTED')) &&
        model === HIGH_ACCURACY_MODEL
      ) {
        isPrimaryQuotaExhausted = true;
      }

      if (
        errMsg.includes('PERMISSION_DENIED') ||
        errMsg.includes('API_KEY_INVALID') ||
        errMsg.includes('API key not valid') ||
        errMsg.includes('403')
      ) {
        throw err;
      }
    }
  }

  throw lastErr || new Error('AI generation failed');
}

const DEED_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    بيانات_القضية: {
      type: Type.OBJECT,
      properties: {
        رقم_الصك: { type: Type.STRING },
        رقم_القضية: { type: Type.STRING },
        المحكمة: { type: Type.STRING },
        الدائرة: { type: Type.STRING },
        تاريخ_الصك_هجري: { type: Type.STRING },
        تاريخ_الصك_ميلادي: { type: Type.STRING },
        تاريخ_استلام_النسخة: { type: Type.STRING },
        نوع_القضية: { type: Type.STRING },
      },
      required: [
        'رقم_الصك',
        'رقم_القضية',
        'المحكمة',
        'الدائرة',
        'تاريخ_الصك_هجري',
        'تاريخ_الصك_ميلادي',
        'تاريخ_استلام_النسخة',
        'نوع_القضية',
      ],
    },
    الاطراف: {
      type: Type.OBJECT,
      properties: {
        المدعي: { type: Type.STRING },
        المدعى_عليه: { type: Type.STRING },
        رقم_هوية_المدعى_عليه: { type: Type.STRING },
        الجنسية: { type: Type.STRING },
      },
      required: ['المدعي', 'المدعى_عليه', 'رقم_هوية_المدعى_عليه', 'الجنسية'],
    },
    الوقائع: { type: Type.STRING },
    التهمة_والمادة_النظامية: { type: Type.STRING },
    التكييف_الشرعي_والنظامي: {
      type: Type.OBJECT,
      properties: {
        طبيعة_النزاع: { type: Type.STRING },
        الاساس_الشرعي_والنظامي: { type: Type.STRING },
        المواد_المذكورة_في_الصك: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
        },
      },
      required: ['طبيعة_النزاع', 'الاساس_الشرعي_والنظامي', 'المواد_المذكورة_في_الصك'],
    },
    الادلة: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
    منطوق_الحكم_حرفيا: { type: Type.STRING },
    تحليل_التسبيب_القضائي: {
      type: Type.OBJECT,
      properties: {
        سلامة_الاستدلال_بالمواد: { type: Type.STRING },
        تقييم_تقارير_الخبرة: { type: Type.STRING },
        نقاط_القوة_في_الحيثيات: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
        },
        نقاط_الضعف_والثغرات: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
        },
      },
      required: [
        'سلامة_الاستدلال_بالمواد',
        'تقييم_تقارير_الخبرة',
        'نقاط_القوة_في_الحيثيات',
        'نقاط_الضعف_والثغرات',
      ],
    },
    العقوبات: {
      type: Type.OBJECT,
      properties: {
        السجن: { type: Type.STRING },
        الغرامة: { type: Type.STRING },
        المنع_من_السفر: { type: Type.STRING },
        المصادرة: { type: Type.STRING },
        اشياء_اخرى: { type: Type.STRING },
      },
      required: ['السجن', 'الغرامة', 'المنع_من_السفر', 'المصادرة', 'اشياء_اخرى'],
    },
    الموقف_النظامي_الراهن: {
      type: Type.OBJECT,
      properties: {
        الحالة: { type: Type.STRING },
        نوع_المدة: { type: Type.STRING },
        هل_تجاوز_المدة: { type: Type.BOOLEAN },
        ملخص_الموقف: { type: Type.STRING },
      },
      required: ['الحالة', 'نوع_المدة', 'هل_تجاوز_المدة', 'ملخص_الموقف'],
    },
    هل_الحكم_نهائي: { type: Type.STRING },
    الصفة_النهائية: { type: Type.STRING },
    الاستئناف_والنقض: { type: Type.STRING },
    التماس_اعادة_النظر: {
      type: Type.OBJECT,
      properties: {
        هل_يقبل_التماس: { type: Type.STRING },
        السبب: { type: Type.STRING },
        الشروط_المطلوبة: { type: Type.STRING },
      },
      required: ['هل_يقبل_التماس', 'السبب', 'الشروط_المطلوبة'],
    },
    التوصيات_العملية_بالاولوية: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          الاولوية: { type: Type.STRING },
          الخطوة: { type: Type.STRING },
          التفاصيل: { type: Type.STRING },
          السند_النظامي: { type: Type.STRING },
        },
        required: ['الاولوية', 'الخطوة', 'التفاصيل', 'السند_النظامي'],
      },
    },
    تنبيهات_الدقة: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
    ملخص_بسيط_للمواطن: { type: Type.STRING },
  },
  required: [
    'بيانات_القضية',
    'الاطراف',
    'الوقائع',
    'التهمة_والمادة_النظامية',
    'التكييف_الشرعي_والنظامي',
    'الادلة',
    'منطوق_الحكم_حرفيا',
    'تحليل_التسبيب_القضائي',
    'العقوبات',
    'الموقف_النظامي_الراهن',
    'هل_الحكم_نهائي',
    'الصفة_النهائية',
    'الاستئناف_والنقض',
    'التماس_اعادة_النظر',
    'التوصيات_العملية_بالاولوية',
    'تنبيهات_الدقة',
    'ملخص_بسيط_للمواطن',
  ],
};

/**
 * 1) تحليل صك الحكم (ملف PDF أو صورة أو نص) مباشرة من المتصفح عبر @google/genai
 */
export async function analyzeJudgmentDeedClient(params: {
  file?: File | null;
  fileBase64?: string;
  mimeType?: string;
  fileName?: string;
  documentText?: string;
  userPartyRole?: UserPartyRole;
}): Promise<{ result: any; totalPages?: number }> {
  const resolvedPartyRole = normalizeUserPartyRole(params.userPartyRole) as UserPartyRole;
  const hasFile = Boolean(params.fileBase64 && params.fileBase64.trim().length > 0);
  const hasText = Boolean(params.documentText && params.documentText.trim().length > 0);

  if (!hasFile && !hasText) {
    throw new Error('يرجى إرفاق ملف صك الحكم بصيغة PDF أو صورة (JPG / PNG)، أو لصق نص الصك للتحليل.');
  }

  let effectiveMime = (params.mimeType || '').toLowerCase().trim();
  if (effectiveMime === 'image/jpg') effectiveMime = 'image/jpeg';
  if (!effectiveMime && params.fileName) {
    const lowerName = params.fileName.toLowerCase();
    if (lowerName.endsWith('.pdf')) effectiveMime = 'application/pdf';
    else if (lowerName.endsWith('.png')) effectiveMime = 'image/png';
    else if (lowerName.endsWith('.webp')) effectiveMime = 'image/webp';
    else if (lowerName.endsWith('.jpg') || lowerName.endsWith('.jpeg')) effectiveMime = 'image/jpeg';
  }

  const cleanBase64 = hasFile
    ? (params.fileBase64!.includes(';base64,')
        ? params.fileBase64!.split(';base64,')[1]
        : params.fileBase64!
      ).trim()
    : '';

  const client = createBrowserGeminiClient();
  const today = getTodaySaudiDates();
  const baseUserPrompt = buildDeedAnalysisUserPrompt(
    today.gregorianISO,
    today.hijriFormatted,
    resolvedPartyRole
  );
  const dynamicUserPrompt = hasText
    ? `${baseUserPrompt}\n\nنص صك الحكم المرفق للتحليل الحرفي:\n"""\n${params.documentText!.trim()}\n"""`
    : baseUserPrompt;

  let lastGeminiError: any = null;

  if (client) {
    const parts: any[] = [];
    if (hasFile && cleanBase64) {
      parts.push({
        inlineData: {
          mimeType: effectiveMime || 'application/pdf',
          data: cleanBase64,
        },
      });
    }
    parts.push({ text: dynamicUserPrompt });

    const attempts: Array<{ model: string; level?: ThinkingLevel; useSchema: boolean }> = [
      { model: HIGH_ACCURACY_MODEL, level: ThinkingLevel.LOW, useSchema: true },
      { model: HIGH_ACCURACY_MODEL, level: ThinkingLevel.LOW, useSchema: false },
      { model: HIGH_ACCURACY_FLASH_MODEL, useSchema: false },
    ];

    let parsed: Record<string, any> | null = null;
    for (const attempt of attempts) {
      try {
        const config = buildGeminiModelConfig(attempt.model, {
          systemInstruction: DEED_ANALYSIS_SYSTEM_PROMPT,
          responseMimeType: 'application/json',
          responseSchema: attempt.useSchema ? DEED_RESPONSE_SCHEMA : undefined,
          thinkingLevel: attempt.level,
          zeroTemperature: true,
        });

        const res = await client.models.generateContent({
          model: attempt.model,
          contents: { parts },
          config,
        });

        const rawText = extractGeminiResponseText(res);
        const candidateJson = safeExtractJsonObject(rawText);
        if (candidateJson && typeof candidateJson === 'object' && Object.keys(candidateJson).length > 0) {
          parsed = candidateJson;
          break;
        }
      } catch (err: any) {
        lastGeminiError = err;
        const rawErrMsg = err?.message || String(err);
        const msg = rawErrMsg.toLowerCase();
        console.error('[Gemini Deed Analysis Attempt Error]', {
          model: attempt.model,
          useSchema: attempt.useSchema,
          status: err?.status || err?.code,
          message: rawErrMsg,
        });
        if (
          msg.includes('unable to process') ||
          msg.includes('password') ||
          msg.includes('corrupt') ||
          msg.includes('no pages') ||
          msg.includes('too many pages') ||
          msg.includes('unsupported mime')
        ) {
          throw new Error(
            'تعذر قراءة الملف المرفوع. يرجى التأكد من أن ملف PDF أو الصورة سليم وواضح وغير محمي بكلمة مرور، أو استخدام خيار «لصق نص الصك».'
          );
        }
        if (
          msg.includes('permission_denied') ||
          msg.includes('api_key_invalid') ||
          msg.includes('api key not valid') ||
          msg.includes('403')
        ) {
          break;
        }
      }
    }

    if (parsed) {
      const normalized = normalizeHighAccuracyDeedResult(parsed, {
        fallbackText: MISSING_FIELD_TEXT || MISSING_DATA_PLACEHOLDER,
        userPartyRole: resolvedPartyRole,
      });
      return { result: normalized };
    }
  } else {
    console.warn(
      '[Gemini Deed Analysis] No GEMINI_API_KEY found in build env or localStorage; falling back to local browser PDF/text parser.'
    );
  }

  // Fallback directly inside browser via unpdf (for PDFs) or text literal analyzer
  if (hasText) {
    return {
      result: analyzeDeedTextToStructuredResult(params.documentText!, {
        userPartyRole: resolvedPartyRole,
        fileName: params.fileName,
      }),
    };
  }

  if (params.file && effectiveMime === 'application/pdf') {
    try {
      const extractedPdf = await extractTextFromPdfFileInBrowser(params.file);
      if (extractedPdf.text && extractedPdf.text.length >= 10) {
        return {
          result: analyzeDeedTextToStructuredResult(extractedPdf.text, {
            userPartyRole: resolvedPartyRole,
            fileName: params.file.name,
          }),
          totalPages: extractedPdf.totalPages,
        };
      }
    } catch (pdfErr: any) {
      console.error('[Browser PDF Fallback Extraction Error]', pdfErr);
    }
  }

  if (lastGeminiError) {
    const errText = String(lastGeminiError?.message || lastGeminiError || '').toLowerCase();
    if (
      errText.includes('api_key_invalid') ||
      errText.includes('api key not valid') ||
      errText.includes('permission_denied') ||
      errText.includes('403')
    ) {
      throw new Error(
        'تعذر الاتصال بمحرك الذكاء الاصطناعي لقراءة الصك المصوّر بسبب عدم صلاحية مفتاح Gemini API أو تقييده على نطاق مختلف (403 / API_KEY_INVALID). يمكنك رفع ملف PDF إلكتروني من ناجز أو استخدام خيار «لصق نص الصك» مباشرة (لم تُحتسب هذه المحاولة من تجربتك المجانية).'
      );
    }
    if (errText.includes('429') || errText.includes('resource_exhausted') || errText.includes('quota')) {
      throw new Error(
        'تم تجاوز الحد المسموح مؤقتاً لمحرك الذكاء الاصطناعي (429 / RESOURCE_EXHAUSTED). يرجى المحاولة بعد قليل أو استخدام خيار «لصق نص الصك» مباشرة (لم تُحتسب هذه المحاولة من تجربتك المجانية).'
      );
    }
    throw new Error(
      `تعذر قراءة الملف المرفوع عبر الذكاء الاصطناعي (${String(lastGeminiError?.status || lastGeminiError?.code || 'AI_ERROR')}). يرجى التأكد من رفع ملف PDF إلكتروني من ناجز أو استخدام خيار «لصق نص الصك» مباشرة (لم تُحتسب هذه المحاولة من تجربتك المجانية).`
    );
  }

  if (params.file && effectiveMime === 'application/pdf') {
    throw new Error(
      'الملف المرفوع يبدو صورة ممسوحة ضوئياً بدون طبقة نصية مقروءة، ولم يتم ربط مفتاح Gemini API في إعدادات النشر (GitHub Secrets: GEMINI_API_KEY) لقراءة الصكوك المصوّرة. يُرجى رفع ملف PDF الإلكتروني الأصلي الصادر من منصة ناجز أو استخدام خيار «لصق نص الصك» مباشرة (لم تُحتسب هذه المحاولة من تجربتك المجانية).'
    );
  }

  throw new Error(
    'لقراءة صور الصكوك مباشرة، يلزم إعداد مفتاح GEMINI_API_KEY في إعدادات النشر (GitHub Secrets) وإعادة النشر. حالياً يمكنك رفع ملف PDF الإلكتروني الصادر من منصة ناجز أو استخدام خيار «لصق نص الصك» مباشرة (لم تُحتسب هذه المحاولة من تجربتك المجانية).'
  );
}

/**
 * 2) تحليل نص الصك أو المحضر (tahlilSok) مباشرة من المتصفح
 */
export async function analyzeTextDeedClient(
  nasSok: string,
  userPartyRole: UserPartyRole = 'unspecified'
): Promise<string> {
  const cleaned = (nasSok || '').trim();
  if (!cleaned) {
    return '❌ خطأ: يرجى إدخال نص الصك أو المحضر للتحليل.';
  }

  const today = getTodaySaudiDates();
  const resolvedRole = normalizeUserPartyRole(userPartyRole) as UserPartyRole;
  const roleGuidance = buildPartyRoleGuidance(resolvedRole);

  try {
    const aiText = await generateContentInBrowser({
      contents: `تاريخ اليوم الحالي للمقارنة مع مدة الاعتراض (30 يوماً / 10 أيام للمستعجل):
- الميلادي: ${today.gregorianISO}
- الهجري (أم القرى): ${today.hijriFormatted}

${roleGuidance}

اقرأ هذا النص من صك الحكم أو المحضر بدقة حرفية تامة دون أي تحريف أو إضافة من خارج النص:

"""
${cleaned}
"""`,
      preferredModel: HIGH_ACCURACY_MODEL,
      zeroTemperature: true,
      systemInstruction: `أنت قاضٍ سابق ومستشار تدقيق قضائي سعودي خبير. قم بتحليل صكوك الأحكام القضائية ومحاضر الضبط والتحقيقات وفق أعلى معايير الدقة القانونية والنظامية السعودية دون أي تحريف أو اختلاق.

قواعد الدقة الإلزامية:
1. الاستخراج الحرفي المطلق: استخرج رقم القضية، رقم الصك، التواريخ الهجرية والميلادية، أسماء الأطراف، الدائرة القضائية، ومنطوق الحكم حرفياً دون تغيير كلمة واحدة.
2. منع الاختلاق: أي معلومة غير مذكورة اكتب أمامها حرفياً: "${MISSING_DATA_PLACEHOLDER}".
3. الفحص التلقائي لمدد الاعتراض (30 يوماً / 10 أيام للمستعجل): قارن تاريخ الصك أو استلامه بتاريخ اليوم (${today.gregorianISO} الموافق ${today.hijriFormatted}).
4. اعرض التحليل منظماً في الأقسام الستة:
   - أولاً: البيانات الأساسية الحرفية للصك ومنطوق الحكم حرفياً.
   - ثانياً: التكييف الشرعي والنظامي والمواد المذكورة صراحة في الصك فقط.
   - ثالثاً: أبرز نقاط القوة والضعف في التسبيب القضائي.
   - رابعاً: الموقف النظامي الراهن (قابل للاعتراض / قطعي) واحتساب المدة.
   - خامساً: ملاحظات استشارية وحلول نظامية بديلة بعد فوات المدة (التماس إعادة النظر م 200 / النقض م 193 / التصحيح والتفسير م 171-173 / التسوية التنفيذية وتراضي م 46).
   - سادساً: أهم 3 توصيات عملية مرتبة بالأولوية + تنبيهات الدقة.`,
    });

    if (aiText && aiText.trim()) {
      return aiText.trim();
    }
  } catch {
    // Seamless browser fallback below
  }

  return analyzeDeedTextToFormattedReport(cleaned, resolvedRole);
}

/**
 * 3) التوسع التفصيلي لنتيجة صك الحكم عند الطلب (الحالات السبع / التسبيب القضائي)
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
  const roleGuidance = buildPartyRoleGuidance(resolvedRole);
  const today = getTodaySaudiDates();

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

  try {
    if (mode === 'reasoning_deep') {
      const prompt = `
تاريخ اليوم: ${today.gregorianISO} (${today.hijriFormatted}).
${roleGuidance}

استناداً إلى بيانات الصك الحرفية التالية فقط (دون إضافة أي واقعة أو مادة غير موجودة في الصك):
${JSON.stringify(compactContext, null, 2)}

قدّم توسعاً تحليلياً معمقاً للتسبيب القضائي والتوصيات العملية بالأولوية لخدمة صفة المستفيد، وأعد JSON فقط بهذا الشكل:
{
  "تحليل_التسبيب_القضائي": {
    "سلامة_الاستدلال_بالمواد": "تحليل معمق لمدى سلامة استدلال الدائرة بالمواد النظامية والشرعية وربطها بالوقائع",
    "تقييم_تقارير_الخبرة": "تقييم تفصيلي للخبرة والأدلة الفنية إن وردت وإلا (غير مذكور في نص الصك المرفق)",
    "نقاط_القوة_في_الحيثيات": ["نقاط قوة مفصلة ومرتبطة بالنص"],
    "نقاط_الضعف_والثغرات": ["ثغرات التسبيب أو القصور أو الإغفال إن وجدت في النص فقط"]
  },
  "التوصيات_العملية_بالاولوية": [
    {
      "الاولوية": "قصوى",
      "الخطوة": "عنوان الخطوة الإجرائية",
      "التفاصيل": "توجيه عملي دقيق ومفصل مرتبط بوقائع الصك",
      "السند_النظامي": "المادة والنظام السعودي المعمول به"
    }
  ]
}`;

      const raw = await generateContentInBrowser({
        contents: prompt,
        systemInstruction: DEED_ANALYSIS_SYSTEM_PROMPT,
        preferredModel: HIGH_ACCURACY_MODEL,
        zeroTemperature: true,
        responseMimeType: 'application/json',
      });

      const parsed = safeExtractJsonObject(raw);
      if (parsed && typeof parsed === 'object') {
        const deadlineCheck =
          deedResult?.فحص_مدد_الاعتراض ||
          evaluateSaudiAppealDeadline({
            hijriDate: deedResult?.بيانات_القضية?.تاريخ_الصك_هجري,
            gregorianDate: deedResult?.بيانات_القضية?.تاريخ_الصك_ميلادي,
          });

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
    } else {
      const prompt = `
تاريخ اليوم: ${today.gregorianISO} (${today.hijriFormatted}).
${roleGuidance}

استناداً إلى بيانات الصك الحرفية التالية فقط (دون اختلاق أي واقعة أو مستند غير مذكور في الصك):
${JSON.stringify(compactContext, null, 2)}

أعد فحصاً تفصيلياً مخصصاً لوقائع هذا الصك لمسارات ما بعد فوات مدة الاعتراض (الحالات السبع لالتماس إعادة النظر، طلب النقض، التصحيح والتفسير والدعوى المستقلة، والتسوية التنفيذية/تراضي) بصيغة JSON فقط:
{
  "التماس_اعادة_النظر_تفصيلي": {
    "التقييم_العام": "تقييم معمق لفرص التماس إعادة النظر وفق المادة 200 مرافعات شرعية / المادة 204 إجراءات جزائية لخدمة صفة المستفيد",
    "فحص_الحالات_السبع": [
      { "الحالة": "1. بناء الحكم على ورقة مزورة أو شهادة زور", "الانطباق": "منطبق محتملاً / يتطلب تحققاً بمستندات جديدة / غير ظاهر في نص الصك", "التفصيل": "تقييم مرتبط بوقائع الصك" },
      { "الحالة": "2. الحصول بعد الحكم على أوراق قاطعة تعذر إبرازها", "الانطباق": "يتطلب تحققاً بمستندات جديدة", "التفصيل": "تقييم مرتبط بوقائع الصك" },
      { "الحالة": "3. وقوع غش من الخصم مؤثر في الحكم", "الانطباق": "غير ظاهر في نص الصك", "التفصيل": "تقييم مرتبط بوقائع الصك" },
      { "الحالة": "4. القضاء بشيء لم يطلبه الخصوم أو بأكثر مما طلبوه", "الانطباق": "غير ظاهر في نص الصك", "التفصيل": "مقارنة الطلبات بالمنطوق" },
      { "الحالة": "5. تناقض منطوق الحكم بعضه مع بعض", "الانطباق": "غير ظاهر في نص الصك", "التفصيل": "فحص اتساق بنود المنطوق" },
      { "الحالة": "6. صدور الحكم غيابياً", "الانطباق": "غير ظاهر في نص الصك", "التفصيل": "هل حضر المحكوم عليه أم صدر غيابياً وفق الصك" },
      { "الحالة": "7. صدور الحكم على من لم يكن ممثلاً تمثيلاً صحيحاً", "الانطباق": "غير ظاهر في نص الصك", "التفصيل": "فحص صحة الوكالة والتمثيل في الصك" }
    ]
  },
  "طلب_النقض_المحكمة_العليا": {
    "مدى_الانطباق": "ينطبق / غير منطبق / مرتبط بصدور حكم استئنافي ضمن المهلة",
    "تحليل_الشروط": "بيان انطباق شروط المادة 193 مرافعات شرعية / 198 إجراءات جزائية على هذا الصك"
  },
  "التصحيح_والتفسير_والدعوى_المستقلة": {
    "المسار_المناسب": "تصحيح خطأ مادي (م 171) / تفسير غموض (م 172) / إغفال طلبات أو دعوى مستقلة (م 173)",
    "التوضيح": "توجيه عملي مرتبط بمنطوق الصك"
  },
  "التسوية_والصلح_التنفيذي": {
    "الحلول_العملية": ["خطوة تنفيذية أو تسوية مخصصة لصفة المستفيد"],
    "تنبيه_التنفيذ": "توجيه تنفيذي عملي وفق نظام التنفيذ ومنصة تراضي"
  }
}`;

      const raw = await generateContentInBrowser({
        contents: prompt,
        systemInstruction: DEED_ANALYSIS_SYSTEM_PROMPT,
        preferredModel: HIGH_ACCURACY_MODEL,
        zeroTemperature: true,
        responseMimeType: 'application/json',
      });

      const parsed = safeExtractJsonObject(raw);
      if (parsed && typeof parsed === 'object') {
        const deadlineCheck =
          deedResult?.فحص_مدد_الاعتراض ||
          evaluateSaudiAppealDeadline({
            hijriDate: deedResult?.بيانات_القضية?.تاريخ_الصك_هجري,
            gregorianDate: deedResult?.بيانات_القضية?.تاريخ_الصك_ميلادي,
          });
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
    }
  } catch {
    // Fall back to deterministic browser expander
  }

  return expandDeedDetailsInBrowser(deedResult, mode, resolvedRole);
}

/**
 * 4) التحليل الشامل للوثائق القضائية ومحاضر الضبط (لوحة التحليل الرئيسية في App.tsx)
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
  const { documentText, documentType, imageBase64, fileBase64, mimeType, fileName, caseFocus } =
    payload;
  const rawData = fileBase64 || imageBase64;
  const today = getTodaySaudiDates();

  try {
    const parts: any[] = [];
    if (rawData) {
      const cleanBase64 = rawData.includes(';base64,') ? rawData.split(';base64,')[1] : rawData;
      let effectiveMime = (mimeType || '').toLowerCase().trim();
      if (effectiveMime === 'image/jpg') effectiveMime = 'image/jpeg';
      if (!effectiveMime && fileName) {
        const lower = fileName.toLowerCase();
        if (lower.endsWith('.pdf')) effectiveMime = 'application/pdf';
        else if (lower.endsWith('.png')) effectiveMime = 'image/png';
        else if (lower.endsWith('.webp')) effectiveMime = 'image/webp';
        else effectiveMime = 'image/jpeg';
      }
      if (!effectiveMime) effectiveMime = 'application/pdf';
      parts.push({ inlineData: { mimeType: effectiveMime, data: cleanBase64 } });
    }

    const promptText = `
تاريخ اليوم الحالي للفحص التلقائي لمدد الاعتراض (30 يوماً / 10 أيام للمستعجل):
- التاريخ الميلادي اليوم: ${today.gregorianISO}
- التاريخ الهجري اليوم (أم القرى): ${today.hijriFormatted}

قم بإجراء تحليل قضائي ونظامي شامل ومعمق لهذه الوثيقة العدلية وفق الأنظمة السعودية مع الالتزام المطلق بقاعدة منع التحريف والاستخراج الحرفي:
1. استخرج رقم القضية، رقم الصك، التواريخ (الهجرية والميلادية)، أسماء الأطراف، الدائرة القضائية، ومنطوق الحكم حرفياً دون تغيير كلمة واحدة.
2. يُمنع اختلاق مواد نظامية أو وقائع غير موجودة في المستند المرفق.
3. لأي معلومة غير مذكورة اكتب حرفياً: "${MISSING_DATA_PLACEHOLDER}".
4. حدد درجة الحكم بدقة (ابتدائي / استئنافي / نهائي بات) وافحص اكتساب القطعية (30 يوماً للعادي / 10 أيام للمستعجل).

نوع الوثيقة المحدد: ${documentType || 'صك حكم قضائي أو محضر ضبط جنائي'}
التركيز المطلوب: ${caseFocus || 'تقرير المستشار الشامل المتكامل وفحص مدد الاعتراض والحلول النظامية البديلة'}

نص الوثيقة المقدم:
"""
${documentText || '[مرفق ملف صك الحكم بصيغة PDF أو صورة ضوئية لقراءته مباشرة]'}
"""

أعد JSON صالحاً فقط مطابقاً لهيكل AnalysisResult (caseSummary, caseNumber, caseDate, caseDateGregorian, jurisdiction, parties, arrestDetails, proceduralLegality, chargesAndStatutes, physicalEvidence, testimonyComparison, evidenceEvaluationUnderSaudiEvidenceLaw, defenseStrategy, deedVerdict, detailedDeed, unclearOrMissingElements, disclaimer).`;

    parts.push({ text: promptText });

    const outputText = await generateContentInBrowser({
      contents: { parts },
      systemInstruction: SYSTEM_INSTRUCTION,
      responseMimeType: 'application/json',
      preferredModel: HIGH_ACCURACY_MODEL,
      zeroTemperature: true,
    });

    const parsedData = safeExtractJsonObject(outputText);
    if (parsedData && typeof parsedData === 'object') {
      return normalizeAnalysisResult(parsedData);
    }
  } catch {
    // Seamless fallback below
  }

  const textToAnalyze =
    documentText || (fileName ? `صك حكم قضائي: ${fileName}` : 'صك حكم قضائي');
  return generateSaudiLegalAnalysisFallback(
    textToAnalyze,
    documentType || 'صك حكم قضائي',
    caseFocus
  );
}

/**
 * 5) المحادثة الاستشارية التفاعلية متعددة الأدوار مباشرة من المتصفح عبر @google/genai
 */
export async function chatWithJudicialConsultantClient(params: {
  messages: Array<{ role: 'user' | 'model'; text: string }>;
  roleId: string;
  modelChoice?: string;
  userPartyRole?: UserPartyRole;
  deedContext?: ActiveDeedChatContext | null;
  analysis?: AnalysisResult | null;
}): Promise<string> {
  const { messages, roleId, modelChoice, deedContext, analysis } = params;
  const resolvedPartyRole = normalizeUserPartyRole(
    params.userPartyRole || deedContext?.userPartyRole
  ) as UserPartyRole;
  const partyRoleGuidance = buildPartyRoleGuidance(resolvedPartyRole);
  const today = getTodaySaudiDates();

  let roleInstruction = SYSTEM_INSTRUCTION;
  if (roleId === 'procedural_defense') {
    roleInstruction = `${SYSTEM_INSTRUCTION}\nأنت "مستشار الدفوع الجزائية ومشروعية الضبط الجنائي" المتخصص في فحص بطلانات الاستيقاف والقبض والتفتيش (المواد 30، 35، 40، 41) ومدد التوقيف (المواد 35، 113، 114 من نظام الإجراءات الجزائية).`;
  } else if (roleId === 'evidence_law') {
    roleInstruction = `${SYSTEM_INSTRUCTION}\nأنت "خبير نظام الإثبات السعودي وحجية الأدلة (المرسوم م/43)" المتخصص في الإقرار (المواد 14-20) والدليل الرقمي (53-64) والمحررات والشهود (25-80).`;
  } else if (roleId === 'prosecution_counsel') {
    roleInstruction = `${SYSTEM_INSTRUCTION}\nأنت "مستشار النيابة العامة وصياغة اللوائح الجزائية" المتخصص في تكييف الأفعال الجرمية وتقييم كفاية أدلة الاتهام وفق الأنظمة السعودية.`;
  }

  const hasActiveDeed = Boolean(
    deedContext &&
      (deedContext.deedFullText ||
        deedContext.structuredAnalysis ||
        deedContext.textAnalysisSummary ||
        deedContext.deedNumber ||
        deedContext.caseNumber)
  );

  roleInstruction = `
${roleInstruction}

تاريخ اليوم المرجعي: ${today.gregorianISO} ميلادي (الموافق ${today.hijriFormatted}).
${partyRoleGuidance}

قواعد الاستشارة التفاعلية المباشرة وصياغة المذكرات أثناء الحوار:
1. الالتزام الحرفي الكامل بنص الصك المرفق ووقائعه دون أي اختلاق، وأي معلومة غير موجودة اكتب لها: ${MISSING_DATA_PLACEHOLDER}.
2. التوجيه الدقيق وفق صفة المستخدم المختارة استناداً لوقائع الصك والأنظمة السعودية المعمول بها فقط.
3. اقتراح الحلول والمخارج النظامية العملية (ضمن مدة الاعتراض أو مسارات ما بعد فوات المدة: التماس إعادة النظر م 200 / النقض م 193 / التصحيح والتفسير م 171-173 / التنفيذ ومنصة تراضي).
4. عند طلب صياغة أو تعديل مذكرة أو لائحة، صُغها مباشرة بلغة عربية قضائية رصينة وجاهزة للنسخ والاستخدام دون ذكر أي أسماء محركات أو مصطلحات تقنية.
`;

  const formattedContents: any[] = [];
  if (hasActiveDeed && deedContext) {
    const deedSections: string[] = [
      `[ملف الصك والقضية النشطة محل الاستشارة — التزم بحرفيته دون أي اختلاق]:`,
      `- صفة المستفيد المختارة: ${
        resolvedPartyRole === 'plaintiff'
          ? 'المدّعي'
          : resolvedPartyRole === 'defendant'
            ? 'المدّعى عليه'
            : 'غير محدد (تحليل متوازن)'
      }`,
    ];
    if (deedContext.deedNumber) deedSections.push(`- رقم الصك: ${deedContext.deedNumber}`);
    if (deedContext.caseNumber) deedSections.push(`- رقم القضية: ${deedContext.caseNumber}`);
    if (deedContext.courtName) deedSections.push(`- المحكمة: ${deedContext.courtName}`);
    if (deedContext.circuitName) deedSections.push(`- الدائرة القضائية: ${deedContext.circuitName}`);
    if (deedContext.hijriDate) deedSections.push(`- تاريخ الصك الهجري: ${deedContext.hijriDate}`);
    if (deedContext.plaintiff) deedSections.push(`- المدّعي: ${deedContext.plaintiff}`);
    if (deedContext.defendant) deedSections.push(`- المدّعى عليه: ${deedContext.defendant}`);
    if (deedContext.deadlineStatusLabel) {
      deedSections.push(`- حالة مدة الاعتراض والقطعية: ${deedContext.deadlineStatusLabel}`);
    }
    if (deedContext.verbatimVerdict) {
      deedSections.push(`\n[منطوق الحكم حرفياً]:\n${deedContext.verbatimVerdict}`);
    }
    if (deedContext.deedFullText) {
      deedSections.push(`\n[النص الكامل للصك]:\n${String(deedContext.deedFullText).slice(0, 28000)}`);
    }
    if (deedContext.textAnalysisSummary) {
      deedSections.push(`\n[نتيجة تحليل الصك]:\n${String(deedContext.textAnalysisSummary).slice(0, 12000)}`);
    }
    if (deedContext.structuredAnalysis && typeof deedContext.structuredAnalysis === 'object') {
      deedSections.push(
        `\n[بيانات التحليل المنظم للصك]:\n${JSON.stringify(deedContext.structuredAnalysis, null, 2).slice(0, 24000)}`
      );
    }

    formattedContents.push({
      role: 'user',
      parts: [
        {
          text: `${deedSections.join('\n')}\n\nاعتمد هذا الصك ونتيجة تحليله وصفة المستفيد المختارة مرجعاً حصرياً وحرفياً لجميع الإجابات والمذكرات في هذه الجلسة.`,
        },
      ],
    });
    formattedContents.push({
      role: 'model',
      parts: [
        {
          text: 'تم استيعاب كامل بيانات الصك ووقائعه ومنطوقه ونتيجة تحليله وصفة المستفيد المختارة، وسألتزم حرفياً بما ورد في الصك دون إضافة أو اختلاق.',
        },
      ],
    });
  } else if (analysis) {
    const compactCase = {
      summary: analysis.caseSummary,
      caseNumber: analysis.caseNumber,
      parties: analysis.parties,
      proceduralLegality: analysis.proceduralLegality,
      charges: analysis.chargesAndStatutes,
      evidence: analysis.evidenceEvaluationUnderSaudiEvidenceLaw,
      discrepancies: analysis.testimonyComparison,
      userPartyRole: resolvedPartyRole,
    };
    formattedContents.push({
      role: 'user',
      parts: [{ text: `[معطيات القضية محل الاستشارة]:\n${JSON.stringify(compactCase, null, 2)}` }],
    });
    formattedContents.push({
      role: 'model',
      parts: [{ text: 'علمت وقائع القضية ومعطياتها، وأنا جاهز لتقديم الاستشارة النظامية المسببة.' }],
    });
  }

  const cleanHistory = messages.filter((m) => m && typeof m.text === 'string' && m.text.trim());
  let startedWithUser = false;
  for (const msg of cleanHistory) {
    const normalizedRole = msg.role === 'user' ? 'user' : 'model';
    if (!startedWithUser && normalizedRole === 'model' && formattedContents.length === 0) {
      continue;
    }
    if (normalizedRole === 'user') startedWithUser = true;
    formattedContents.push({ role: normalizedRole, parts: [{ text: msg.text }] });
  }

  const selectedModel =
    modelChoice === 'flash' || modelChoice === 'fast'
      ? HIGH_ACCURACY_FLASH_MODEL
      : HIGH_ACCURACY_MODEL;

  try {
    const reply = await generateContentInBrowser({
      contents: formattedContents,
      systemInstruction: roleInstruction,
      preferredModel: selectedModel,
      zeroTemperature: true,
    });
    if (reply && reply.trim()) {
      return reply.trim();
    }
  } catch {
    // Fall back to local deed-aware consultant
  }

  const lastUserMsg = cleanHistory[cleanHistory.length - 1]?.text || '';
  return buildDeedAwareChatReply({
    query: lastUserMsg,
    roleId,
    userPartyRole: resolvedPartyRole,
    deedContext,
    analysis,
  });
}

/**
 * 6) استوديو صياغة المذكرات واللوائح القانونية السعودية (6 أنواع) مباشرة من المتصفح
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
  const effectiveRole = (params.clientRole && params.clientRole.trim()) || defaultRoleForParty;
  const today = getTodaySaudiDates();

  const partyPerspectiveInstruction =
    resolvedPartyRole === 'plaintiff'
      ? `صُغ هذه المذكرة لخدمة مصلحة «المدّعي» نظاماً وباسمه (${effectiveRole}) استناداً إلى وقائع وأدلة الصك المرفق فقط دون أي اختلاق.`
      : resolvedPartyRole === 'defendant'
        ? `صُغ هذه المذكرة لخدمة مصلحة «المدّعى عليه» نظاماً وباسمه (${effectiveRole}) استناداً إلى وقائع وأدلة الصك المرفق فقط دون أي اختلاق.`
        : `صُغ المذكرة وفق الصفة الموضحة (${effectiveRole}) وبأسلوب نظامي متوازن يلتزم التزاماً تاماً بالوقائع المذكورة في المستند فقط.`;

  const prompt = `
أنت مستشار قضائي وصائغ مذكرات ولوائح عدلية سعودية محترف باللغة العربية الفصحى الرصينة.
تاريخ اليوم: ${today.gregorianISO} (الموافق هجرياً: ${today.hijriFormatted}).
نوع المذكرة المطلوب: «${meta.title}» (${meta.subtitle} — ${meta.statutoryContext}).
${partyPerspectiveInstruction}

ضوابط إلزامية صارمة:
1. يُمنع منعاً باتاً اختلاق أي وقائع أو تواريخ أو مبالغ أو أسماء أو أرقام صكوك أو مواد نظامية غير متحققة.
2. أي معلومة غير مذكورة في المعطيات المرفقة يجب كتابتها حرفياً: ${MEMO_MISSING_PLACEHOLDER}
3. نظّم المذكرة بعناوين قضائية سعودية واضحة (البسملة، الترويسة، بيانات الدعوى، أولاً، ثانياً، ثالثاً، رابعاً الطلبات الختامية).
4. اختم نص المذكرة (draftText) بإخلاء المسؤولية الإلزامي: "${MEMO_MANDATORY_DISCLAIMER}"

بيانات القضية المستخلصة:
${params.context ? JSON.stringify(params.context, null, 2) : `لم يُرفق ملف مُحلل مسبقاً — ضع ${MEMO_MISSING_PLACEHOLDER} لكل بيان ناقص.`}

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
  "independentAdvisoryNotes": {
    "show": true أو false,
    "title": "عنوان الملاحظات الاستشارية المستقلة",
    "summary": "ملخص الملاحظات الاستشارية والبدائل النظامية",
    "alternatives": [{ "title": "المسار البديل", "statutoryBasis": "السند النظامي", "guidance": "توجيه عملي" }]
  },
  "missingFieldsDetected": ["البيانات الناقصة للاستكمال من ملف القضية"]
}`;

  try {
    const rawJson = await generateContentInBrowser({
      contents: prompt,
      systemInstruction: SYSTEM_INSTRUCTION,
      preferredModel: HIGH_ACCURACY_MODEL,
      zeroTemperature: true,
      responseMimeType: 'application/json',
    });

    const parsed = safeExtractJsonObject(rawJson);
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
          alternatives: buildStandardPostDeadlineAlternatives(),
        };
      }

      const missingFieldsDetected =
        Array.isArray(parsed?.missingFieldsDetected) && parsed.missingFieldsDetected.length > 0
          ? parsed.missingFieldsDetected.map((x: any) => String(x))
          : extractMissingFieldsChecklist(params.context, draftText);

      return {
        memoTypeId: resolvedType,
        memoTitle: parsed?.memoTitle || meta.title,
        draftText,
        deadlineAlert: parsed?.deadlineAlert || undefined,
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
  } catch {
    // Fall back to deterministic zero-hallucination template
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
 * 7) صياغة اللائحة الاعتراضية الاستئنافية (مع التحقق الإلزامي من درجة المحكمة)
 */
export async function generateAppealBriefClient(params: {
  detailedDeed: Record<string, any>;
  appellantRole?: string;
  focusDefects?: string;
}): Promise<string | null> {
  const deed = params.detailedDeed || {};
  const courtName = deed.courtName || 'المحكمة الابتدائية';
  const deedNumber = deed.deedNumber || deed.originalCaseNumber || 'المرفق بالأوراق';
  const circuitType = deed.circuitType || 'تجارية أو جزائية أو عامة';
  const verdictText = deed.verdict?.pronouncedText || 'منطوق الحكم الصادر';
  const reasoningDefects = deed.reasoningAndGrounds?.reasoningDefects || [];
  const strategicPoints = deed.appealStrategicPoints || [];

  const prompt = `
القاعدة الأساسية الملزمة قبل الصياغة:
حدد نوع الحكم أولاً من منطوقه ورقمه والمحكمة المصدرة له، ولا تبدأ في صياغة أي لائحة إلا بعد التحديد الدقيق:
- إذا كان صادراً من المحكمة الابتدائية: هذا حكم ابتدائي، والطريق الصحيح عليه هو لائحة اعتراضية بالاستئناف أمام محكمة الاستئناف.
- إذا كان صادراً من محكمة الاستئناف: هذا حكم استئنافي، ولا يجوز أبداً صياغة لائحة اعتراضية استئنافية موجهة لمحكمة الاستئناف مرة ثانية؛ الطريق الصحيح هو طلب النقض أمام المحكمة العليا فقط. توقف عن صياغة لائحة استئناف، ونبّه المستخدم، وصحّح له المسار.
- إذا كان صادراً من المحكمة العليا: هذا حكم نهائي بات لا يقبل أي اعتراض. توقف تماماً ونبّه المستخدم.

بيانات الصك محل الطلب:
- المحكمة والدائرة مصدرة الحكم: ${courtName} (${deed.circuitName || circuitType})
- رقم صك الحكم: ${deedNumber} وتاريخه: ${deed.deedDate || 'غير محدد'}
- رقم القضية الأساسية: ${deed.originalCaseNumber || deedNumber}
- صفة مقدم الطلب: ${params.appellantRole || 'المستأنف / المحكوم ضده'}
- منطوق الحكم: "${verdictText}"
- الثغرات والقصور في التسبيب: ${reasoningDefects.join(' | ')}
- نقاط الطعن المقترحة: ${strategicPoints.join(' | ')}
- تركيز إضافي من المستخدم: ${params.focusDefects || 'فحص درجة الحكم أولاً ثم تحديد المسار النظامي الصحيح'}

إذا تبين أن الحكم ابتدائي ويقبل الاستئناف، فصُغ لائحة اعتراضية استئنافية سعودية متكاملة (البسملة، الترويسة، القبول الشكلي خلال ${deed.appealDeadline?.daysAllowed || 30} يوماً، الوقائع، أسباب ومطاعن الاستئناف، الطلبات الختامية الجازمة، والخاتمة).`;

  try {
    const text = await generateContentInBrowser({
      contents: prompt,
      systemInstruction: SYSTEM_INSTRUCTION,
      preferredModel: HIGH_ACCURACY_MODEL,
      zeroTemperature: true,
    });
    if (text && text.trim()) return text.trim();
  } catch {
    // Caller falls back to local appellate brief generator
  }

  return null;
}

/**
 * 8) شرح مادة نظامية سعودية داخل مستعرض الأنظمة مباشرة من المتصفح
 */
export async function consultStatuteArticleClient(params: {
  statuteName: string;
  articleNumber: number;
  title: string;
  text: string;
}): Promise<string> {
  const { statuteName, articleNumber, title, text } = params;
  const prompt = `أنت المستشار القانوني العدلي السعودي. اشرح باختصار ودقة المادة (${articleNumber}) بعنوان "${title}" من ${statuteName}، ونصها الحرفي: "${text}". بيّن: 1) المقصود النظامي، 2) أبرز التطبيقات العملية أمام المحاكم السعودية، 3) كيفية الاستناد إليها في الدفوع أو اللوائح الاعتراضية، دون اختلاق مواد غير واردة.`;

  try {
    const answer = await generateContentInBrowser({
      contents: prompt,
      systemInstruction: SYSTEM_INSTRUCTION,
      preferredModel: HIGH_ACCURACY_MODEL,
      zeroTemperature: true,
    });
    if (answer && answer.trim()) {
      return answer.trim();
    }
  } catch {
    // Seamless local fallback below
  }

  return explainSaudiStatuteArticleInBrowser(statuteName, articleNumber, title, text);
}

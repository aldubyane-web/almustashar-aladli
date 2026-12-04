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
} from '../prompt.js';

const EXTERNAL_FALLBACK_MODEL = 'gemini-2.5-flash';
const MISSING_DATA_PLACEHOLDER = '(غير مذكور في نص الصك المرفق)';
const ALLOWED_UPLOAD_MIMES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
]);

type GeminiEndpointMode = 'developer' | 'vertex';
let resolvedEndpointMode: GeminiEndpointMode | null = null;
let isPrimaryQuotaExhausted = false;

function sanitizeServerGeminiKey(raw: string | undefined): string {
  if (!raw) return '';
  const exact = raw.match(/(?:AIza[0-9A-Za-z_-]{20,}|AQ\.[0-9A-Za-z_.-]{20,})/);
  if (exact) return exact[0];
  const firstLine =
    raw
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

function getServerGeminiClients(): Array<{ mode: GeminiEndpointMode; client: GoogleGenAI }> {
  const apiKey = sanitizeServerGeminiKey(process.env.GEMINI_API_KEY);
  if (!apiKey) return [];

  const isAqKey = apiKey.startsWith('AQ.');
  const modes: GeminiEndpointMode[] = isAqKey
    ? resolvedEndpointMode === 'vertex'
      ? ['vertex', 'developer']
      : ['developer', 'vertex']
    : ['developer'];

  const httpOptions = {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  };

  return modes.map((mode) => ({
    mode,
    client:
      mode === 'vertex'
        ? new GoogleGenAI({ apiKey, vertexai: true, httpOptions })
        : new GoogleGenAI({ apiKey, httpOptions }),
  }));
}

function isServiceOrEndpointAuthError(errMsg: string): boolean {
  const lower = errMsg.toLowerCase();
  return (
    lower.includes('service_disabled') ||
    lower.includes('aiplatform.googleapis.com') ||
    lower.includes('generativelanguage.googleapis.com') ||
    lower.includes('permission_denied') ||
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('403') ||
    lower.includes('401')
  );
}

function getTodaySaudiDates() {
  const now = new Date();
  const gregorianISO = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Riyadh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
  let hijriFormatted = gregorianISO;
  try {
    hijriFormatted = new Intl.DateTimeFormat('ar-SA-u-ca-islamic-umalqura', {
      timeZone: 'Asia/Riyadh',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    }).format(now);
  } catch {
    // Fallback to Gregorian ISO
  }
  return { gregorianISO, hijriFormatted };
}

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

function safeExtractJsonObject(raw: string): Record<string, any> | null {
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

function buildGeminiModelConfig(
  model: string,
  options: {
    systemInstruction?: string;
    responseMimeType?: string;
    responseSchema?: any;
    thinkingLevel?: ThinkingLevel;
    zeroTemperature?: boolean;
  }
) {
  const config: Record<string, any> = {};
  if (options.systemInstruction) config.systemInstruction = options.systemInstruction;
  if (options.responseMimeType) config.responseMimeType = options.responseMimeType;
  if (options.responseSchema) config.responseSchema = options.responseSchema;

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
- القراءة الكاملة لجميع الصفحات: افحص كامل صفحات الصك حتى آخر سطر وختم وتذييل، ولا تفترض غياب منطوق الحكم أو أن الصك مجرد ضبط جلسة أو حكم ابتدائي لم يكتسب القطعية متى ورد في أي صفحة منطوق حكم أو ما يثبت اكتساب القطعية (بمضي المدة أو بتأييد الاستئناف/النقض) أو الصيغة التنفيذية (بما في ذلك «يُطلب من كافة الوزارات والأجهزة الحكومية...»).
- الاستخراج الحرفي الدقيق: انقل أسماء الأطراف الكاملة (الثلاثية والرباعية واللقب أو اسم المنشأة)، ورقم القضية، ورقم الصك، والهويات، والتواريخ (الهجرية والميلادية لإصدار الصك دون خلطها بتواريخ العقود أو الميلاد)، والمبالغ المالية مع العملة (ريال/ريال سعودي)، والدائرة القضائية، ومنطوق الحكم حرفياً وبنفس الصياغة والأرقام الواردة في المستند دون تحريف أو تشويه رموز الأرقام والعملة.
- مواءمة الموقف والتوصية والمذكرة مع حالة الحكم الفعلية: إذا تبيّن أن الحكم مكتسب القطعية أو نهائي أو واجب التنفيذ، صرّح بذلك بوضوح واجعل التوصيات والصياغة متوافقة مع وضعه النهائي/التنفيذي الفعلي.
- حظر الاختلاق: يُمنع منعاً باتاً اختلاق مواد نظامية أو وقائع غير موجودة في المستند المرفق.
- في حال عدم وضوح أي معلومة أو عدم ذكرها في المستند، اكتب حرفياً: "${MISSING_DATA_PLACEHOLDER}".
- إرفاق إخلاء المسؤولية العدلي الإلزامي في كل تحليل.
`;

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
    ملخص_الحكم_الابتدائي: { type: Type.STRING },
    اسباب_الاستئناف_واثره: { type: Type.STRING },
    حالة_الصيغة_التنفيذية: { type: Type.STRING },
    نقاط_الغموض_والتباين: { type: Type.ARRAY, items: { type: Type.STRING } },
    التكييف_الشرعي_والنظامي: {
      type: Type.OBJECT,
      properties: {
        طبيعة_النزاع: { type: Type.STRING },
        الاساس_الشرعي_والنظامي: { type: Type.STRING },
        المواد_المذكورة_في_الصك: { type: Type.ARRAY, items: { type: Type.STRING } },
      },
      required: ['طبيعة_النزاع', 'الاساس_الشرعي_والنظامي', 'المواد_المذكورة_في_الصك'],
    },
    الادلة: { type: Type.ARRAY, items: { type: Type.STRING } },
    منطوق_الحكم_حرفيا: { type: Type.STRING },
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
    تحليل_التسبيب_القضائي: {
      type: Type.OBJECT,
      properties: {
        سلامة_الاستدلال_بالمواد: { type: Type.STRING },
        تقييم_تقارير_الخبرة: { type: Type.STRING },
        نقاط_القوة_في_الحيثيات: { type: Type.ARRAY, items: { type: Type.STRING } },
        نقاط_الضعف_والثغرات: { type: Type.ARRAY, items: { type: Type.STRING } },
      },
      required: [
        'سلامة_الاستدلال_بالمواد',
        'تقييم_تقارير_الخبرة',
        'نقاط_القوة_في_الحيثيات',
        'نقاط_الضعف_والثغرات',
      ],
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
    ملاحظات_بعد_فوات_المدة: {
      type: Type.OBJECT,
      properties: {
        التماس_اعادة_النظر_تفصيلي: {
          type: Type.OBJECT,
          properties: {
            التقييم_العام: { type: Type.STRING },
            فحص_الحالات_السبع: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  الحالة: { type: Type.STRING },
                  الانطباق: { type: Type.STRING },
                  التفصيل: { type: Type.STRING },
                },
                required: ['الحالة', 'الانطباق', 'التفصيل'],
              },
            },
          },
          required: ['التقييم_العام', 'فحص_الحالات_السبع'],
        },
        طلب_النقض_المحكمة_العليا: {
          type: Type.OBJECT,
          properties: {
            مدى_الانطباق: { type: Type.STRING },
            تحليل_الشروط: { type: Type.STRING },
          },
          required: ['مدى_الانطباق', 'تحليل_الشروط'],
        },
        التصحيح_والتفسير_والدعوى_المستقلة: {
          type: Type.OBJECT,
          properties: {
            المسار_المناسب: { type: Type.STRING },
            التوضيح: { type: Type.STRING },
          },
          required: ['المسار_المناسب', 'التوضيح'],
        },
        التسوية_والصلح_التنفيذي: {
          type: Type.OBJECT,
          properties: {
            الحلول_العملية: { type: Type.ARRAY, items: { type: Type.STRING } },
            تنبيه_التنفيذ: { type: Type.STRING },
          },
          required: ['الحلول_العملية', 'تنبيه_التنفيذ'],
        },
      },
      required: [
        'التماس_اعادة_النظر_تفصيلي',
        'طلب_النقض_المحكمة_العليا',
        'التصحيح_والتفسير_والدعوى_المستقلة',
        'التسوية_والصلح_التنفيذي',
      ],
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
    تنبيهات_الدقة: { type: Type.ARRAY, items: { type: Type.STRING } },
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
    'العقوبات',
    'تحليل_التسبيب_القضائي',
    'الموقف_النظامي_الراهن',
    'ملاحظات_بعد_فوات_المدة',
    'التوصيات_العملية_بالاولوية',
    'هل_الحكم_نهائي',
    'الصفة_النهائية',
    'الاستئناف_والنقض',
    'التماس_اعادة_النظر',
    'تنبيهات_الدقة',
    'ملخص_بسيط_للمواطن',
  ],
};

function sanitizeMimeType(mimeType?: string, fileName?: string): string {
  let effective = String(mimeType || '').toLowerCase().trim();
  if (effective === 'image/jpg') effective = 'image/jpeg';
  if (!effective && fileName) {
    const lower = fileName.toLowerCase();
    if (lower.endsWith('.pdf')) effective = 'application/pdf';
    else if (lower.endsWith('.png')) effective = 'image/png';
    else if (lower.endsWith('.webp')) effective = 'image/webp';
    else if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) effective = 'image/jpeg';
  }
  if (!ALLOWED_UPLOAD_MIMES.has(effective)) {
    return 'application/pdf';
  }
  return effective === 'image/jpg' ? 'image/jpeg' : effective;
}

async function generateContentOnServer(options: {
  contents: any;
  systemInstruction?: string;
  responseMimeType?: string;
  responseSchema?: any;
  preferredModel?: string;
  zeroTemperature?: boolean;
  timeoutMs?: number;
}): Promise<string> {
  const clients = getServerGeminiClients();
  if (clients.length === 0) {
    throw Object.assign(new Error('NO_SERVER_GEMINI_KEY'), { code: 'NO_SERVER_GEMINI_KEY', status: 503 });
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
  pushUnique(EXTERNAL_FALLBACK_MODEL);

  const maxTimeoutMs = options.timeoutMs || 85000;
  const startedAt = Date.now();
  let lastErr: any = null;

  for (const { mode, client } of clients) {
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
        if (txt) {
          resolvedEndpointMode = mode;
          return txt;
        }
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

        if (isServiceOrEndpointAuthError(errMsg)) {
          break;
        }
      }
    }
  }

  throw lastErr || new Error('AI generation failed');
}

const ALLOWED_PAGE_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_PAGE_IMAGES = 14;
const MAX_SINGLE_PAGE_IMAGE_BASE64_LEN = 6 * 1024 * 1024;

export interface ServerPageImageInput {
  base64: string;
  mimeType?: string;
  pageNumber?: number;
}

export async function analyzeDeedOnServer(params: {
  fileBase64?: string;
  mimeType?: string;
  fileName?: string;
  documentText?: string;
  userPartyRole?: string;
  pageImages?: ServerPageImageInput[];
}): Promise<{ parsed: Record<string, any> | null; errorCode?: string; errorMessage?: string }> {
  const resolvedPartyRole = normalizeUserPartyRole(params.userPartyRole);
  const hasFile = Boolean(params.fileBase64 && params.fileBase64.trim());
  const hasText = Boolean(params.documentText && params.documentText.trim().length >= 20);

  const validPageImages: Array<{ data: string; mimeType: string; pageNumber: number }> = [];
  if (Array.isArray(params.pageImages)) {
    for (let i = 0; i < Math.min(params.pageImages.length, MAX_PAGE_IMAGES); i++) {
      const item = params.pageImages[i];
      if (!item || typeof item.base64 !== 'string') continue;
      const rawData = (
        item.base64.includes(';base64,') ? item.base64.split(';base64,')[1] : item.base64
      ).trim();
      if (!rawData || rawData.length < 100 || rawData.length > MAX_SINGLE_PAGE_IMAGE_BASE64_LEN) {
        continue;
      }
      let imgMime = String(item.mimeType || 'image/jpeg').toLowerCase().trim();
      if (imgMime === 'image/jpg') imgMime = 'image/jpeg';
      if (!ALLOWED_PAGE_IMAGE_MIMES.has(imgMime)) imgMime = 'image/jpeg';
      validPageImages.push({
        data: rawData,
        mimeType: imgMime,
        pageNumber:
          typeof item.pageNumber === 'number' && Number.isFinite(item.pageNumber)
            ? item.pageNumber
            : i + 1,
      });
    }
  }

  const hasPageImages = validPageImages.length > 0;

  if (!hasFile && !hasText && !hasPageImages) {
    return {
      parsed: null,
      errorCode: 'INVALID_INPUT',
      errorMessage: 'يرجى إرفاق ملف صك الحكم أو لصق نص الصك للتحليل.',
    };
  }

  const clients = getServerGeminiClients();
  if (clients.length === 0) {
    return { parsed: null, errorCode: 'NO_SERVER_GEMINI_KEY' };
  }

  const cleanBase64 = hasFile
    ? (params.fileBase64!.includes(';base64,')
        ? params.fileBase64!.split(';base64,')[1]
        : params.fileBase64!
      ).trim()
    : '';
  const effectiveMime = sanitizeMimeType(params.mimeType, params.fileName);

  const today = getTodaySaudiDates();
  const baseUserPrompt = buildDeedAnalysisUserPrompt(
    today.gregorianISO,
    today.hijriFormatted,
    resolvedPartyRole
  );

  const visualGuidance = hasPageImages
    ? `\n\nتنبيه قراءة بصرية مهم: الصور المرفقة (${validPageImages.length} صفحة، من بينها الصفحات الأولى والأخيرة من الصك) هي صفحات مصوّرة مباشرة من ملف PDF لتفادي أي تشوّه في ترميز الخط العربي. افحص جميع الصور صفحةً بصفحة حتى آخر تذييل وختم في الصفحة الأخيرة، واقرأ بدقة حرفية: تاريخ إصدار الصك الهجري والميلادي، رقم الصك، رقم القضية، المحكمة، الدائرة، أسماء الأطراف الكاملة (الثلاثية/الرباعية واللقب)، المبالغ المالية والعملة (ريال سعودي دون تشويه رمز الريال)، منطوق الحكم حرفياً، وتذييل اكتساب القطعية أو الصيغة التنفيذية؛ ولا تفترض غياب المنطوق أو القطعية ولا تترك أي حقل ظاهراً في الصور بعبارة (غير مذكور في نص الصك المرفق).`
    : '';

  const textReferenceSection = hasText
    ? `\n\n${
        hasFile || hasPageImages
          ? 'نص مرجعي مستخرج ومعالَج ترميزه من الصك للمطابقة وتفادي فقدان التواريخ والأرقام:'
          : 'نص صك الحكم المرفق للتحليل الحرفي:'
      }\n"""\n${params.documentText!.trim()}\n"""`
    : '';

  const dynamicUserPrompt = `${baseUserPrompt}${visualGuidance}${textReferenceSection}`;

  const parts: any[] = [];
  if (hasPageImages) {
    // نُرفق صور الصفحات مباشرة للتحليل البصري الصافي لتفادي اعتماد النموذج على طبقة نصية مشوّهة داخل PDF
    for (const pageImg of validPageImages) {
      parts.push({
        inlineData: {
          mimeType: pageImg.mimeType,
          data: pageImg.data,
        },
      });
    }
  } else if (hasFile && cleanBase64) {
    parts.push({
      inlineData: {
        mimeType: effectiveMime,
        data: cleanBase64,
      },
    });
  }
  parts.push({ text: dynamicUserPrompt });

  const attempts: Array<{ model: string; level?: ThinkingLevel; useSchema: boolean }> = [
    { model: HIGH_ACCURACY_MODEL, level: ThinkingLevel.LOW, useSchema: true },
    { model: HIGH_ACCURACY_MODEL, level: ThinkingLevel.LOW, useSchema: false },
    { model: HIGH_ACCURACY_FLASH_MODEL, useSchema: false },
    { model: EXTERNAL_FALLBACK_MODEL, useSchema: false },
  ];

  let lastErr: any = null;

  for (const { mode, client } of clients) {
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
          resolvedEndpointMode = mode;
          return { parsed: candidateJson };
        }
      } catch (err: any) {
        lastErr = err;
        const rawErrMsg = err?.message || String(err);
        const lower = rawErrMsg.toLowerCase();

        if (
          lower.includes('unable to process') ||
          lower.includes('password') ||
          lower.includes('corrupt') ||
          lower.includes('no pages') ||
          lower.includes('too many pages') ||
          lower.includes('unsupported mime')
        ) {
          return {
            parsed: null,
            errorCode: 'UNREADABLE_FILE',
            errorMessage:
              'تعذر قراءة الملف المرفوع. يرجى التأكد من أن ملف PDF أو الصورة سليم وواضح وغير محمي بكلمة مرور، أو استخدام خيار «لصق نص الصك».',
          };
        }

        if (isServiceOrEndpointAuthError(rawErrMsg)) {
          break;
        }
      }
    }
  }

  const errText = String(lastErr?.message || lastErr || '').toLowerCase();
  if (errText.includes('service_disabled') || errText.includes('aiplatform.googleapis.com')) {
    return { parsed: null, errorCode: 'SERVICE_DISABLED' };
  }
  if (
    errText.includes('api_key_invalid') ||
    errText.includes('api key not valid') ||
    errText.includes('permission_denied') ||
    errText.includes('403')
  ) {
    return { parsed: null, errorCode: 'AUTH_ERROR' };
  }
  if (errText.includes('429') || errText.includes('resource_exhausted') || errText.includes('quota')) {
    return { parsed: null, errorCode: 'QUOTA_EXCEEDED' };
  }
  return {
    parsed: null,
    errorCode: String(lastErr?.status || lastErr?.code || 'AI_ERROR'),
  };
}

export async function analyzeTextDeedOnServer(params: {
  nasSok: string;
  userPartyRole?: string;
}): Promise<string | null> {
  const cleaned = String(params.nasSok || '').trim();
  if (!cleaned) return null;

  const today = getTodaySaudiDates();
  const resolvedRole = normalizeUserPartyRole(params.userPartyRole);
  const roleGuidance = buildPartyRoleGuidance(resolvedRole);

  const aiText = await generateContentOnServer({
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
1. القراءة الشاملة لجميع أجزاء النص حتى آخر سطر وتذييل: لا تفترض غياب المنطوق أو أن المستند مجرد ضبط جلسة أو حكم غير نهائي إذا ورد فيه منطوق حكم أو ما يفيد اكتساب القطعية (بمضي المدة أو بتأييد الاستئناف/النقض) أو الصيغة التنفيذية.
2. الاستخراج الحرفي المطلق: انقل أسماء الأطراف الكاملة (الثلاثية والرباعية واللقب)، ورقم القضية، ورقم الصك، والتواريخ الهجرية والميلادية (دون خلطها بتواريخ العقود أو الميلاد)، والمبالغ المالية مع العملة دون تشويه رموزها، والدائرة القضائية، ومنطوق الحكم حرفياً دون تغيير كلمة أو رقم.
3. منع الاختلاق: أي معلومة غير مذكورة فعلاً اكتب أمامها حرفياً: "${MISSING_DATA_PLACEHOLDER}".
4. الفحص التلقائي لمدد الاعتراض ومواءمة التوصيات مع القطعية (30 يوماً / 10 أيام للمستعجل): قارن تاريخ الصك أو استلامه بتاريخ اليوم (${today.gregorianISO} الموافق ${today.hijriFormatted})، وإذا ثبت اكتساب القطعية أو الصيغة التنفيذية فصرّح بذلك ووجّه التوصيات للمسارات النظامية الفعلية للحكم النهائي.
5. اعرض التحليل منظماً في الأقسام الستة:
   - أولاً: البيانات الأساسية الحرفية للصك ومنطوق الحكم حرفياً.
   - ثانياً: التكييف الشرعي والنظامي والمواد المذكورة صراحة في الصك فقط.
   - ثالثاً: أبرز نقاط القوة والضعف في التسبيب القضائي.
   - رابعاً: الموقف النظامي الراهن (قابل للاعتراض / قطعي مكتسب الصفة النهائية / واجب التنفيذ) واحتساب المدة.
   - خامساً: ملاحظات استشارية وحلول نظامية بديلة بعد فوات المدة أو اكتساب القطعية (التماس إعادة النظر م 200 أو 204 / النقض م 193 أو 198 / التصحيح والتفسير م 171-173 / التنفيذ ومنصة تراضي م 46).
   - سادساً: أهم 3 توصيات عملية مرتبة بالأولوية متسقة تماماً مع حالة الحكم الفعلية + تنبيهات الدقة ومراجعة المختص.`,
  });

  return aiText && aiText.trim() ? aiText.trim() : null;
}

export async function expandDeedDetailsOnServer(params: {
  compactContext: Record<string, any>;
  mode: 'post_deadline_deep' | 'reasoning_deep';
  userPartyRole?: string;
}): Promise<Record<string, any> | null> {
  const resolvedRole = normalizeUserPartyRole(params.userPartyRole);
  const roleGuidance = buildPartyRoleGuidance(resolvedRole);
  const today = getTodaySaudiDates();

  const prompt =
    params.mode === 'reasoning_deep'
      ? `
تاريخ اليوم: ${today.gregorianISO} (${today.hijriFormatted}).
${roleGuidance}

استناداً إلى بيانات الصك الحرفية التالية فقط (دون إضافة أي واقعة أو مادة غير موجودة في الصك):
${JSON.stringify(params.compactContext || {}, null, 2)}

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
}`
      : `
تاريخ اليوم: ${today.gregorianISO} (${today.hijriFormatted}).
${roleGuidance}

استناداً إلى بيانات الصك الحرفية التالية فقط (دون اختلاق أي واقعة أو مستند غير مذكور في الصك):
${JSON.stringify(params.compactContext || {}, null, 2)}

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

  const raw = await generateContentOnServer({
    contents: prompt,
    systemInstruction: DEED_ANALYSIS_SYSTEM_PROMPT,
    preferredModel: HIGH_ACCURACY_MODEL,
    zeroTemperature: true,
    responseMimeType: 'application/json',
  });

  return safeExtractJsonObject(raw);
}

export async function analyzeGeneralDocumentOnServer(payload: {
  documentText?: string;
  documentType?: string;
  imageBase64?: string;
  fileBase64?: string;
  mimeType?: string;
  fileName?: string;
  caseFocus?: string;
}): Promise<Record<string, any> | null> {
  const { documentText, documentType, imageBase64, fileBase64, mimeType, fileName, caseFocus } =
    payload;
  const rawData = fileBase64 || imageBase64;
  const today = getTodaySaudiDates();

  const parts: any[] = [];
  if (rawData && typeof rawData === 'string') {
    const cleanBase64 = rawData.includes(';base64,') ? rawData.split(';base64,')[1] : rawData;
    const effectiveMime = sanitizeMimeType(mimeType, fileName);
    parts.push({ inlineData: { mimeType: effectiveMime, data: cleanBase64 } });
  }

  const promptText = `
تاريخ اليوم الحالي للفحص التلقائي لمدد الاعتراض (30 يوماً / 10 أيام للمستعجل):
- التاريخ الميلادي اليوم: ${today.gregorianISO}
- التاريخ الهجري اليوم (أم القرى): ${today.hijriFormatted}

قم بإجراء تحليل قضائي ونظامي شامل ومعمق لهذه الوثيقة العدلية وفق الأنظمة السعودية مع الالتزام المطلق بقاعدة القراءة الكاملة ومنع التحريف والاستخراج الحرفي:
1. اقرأ كامل صفحات الوثيقة حتى آخر سطر وتذييل وختم، ولا تفترض غياب المنطوق أو أن المستند مجرد ضبط جلسة إذا ورد فيه منطوق حكم أو تأكيد قطعية أو صيغة تنفيذية.
2. انقل أسماء الأطراف الكاملة (الثلاثية والرباعية واللقب)، ورقم القضية، ورقم الصك، والتواريخ الهجرية والميلادية الدقيقة لإصدار الصك، والمبالغ المالية مع العملة دون تشويه رموزها، والدائرة القضائية، ومنطوق الحكم حرفياً دون تغيير كلمة أو رقم.
3. يُمنع اختلاق مواد نظامية أو وقائع غير موجودة في المستند المرفق؛ ولأي معلومة غير مذكورة اكتب حرفياً: "${MISSING_DATA_PLACEHOLDER}".
4. حدد درجة الحكم وحالة القطعية بدقة (ابتدائي ضمن المدة / استئنافي / مكتسب القطعية بمضي المدة أو بتأييد الاستئناف / مذيّل بالصيغة التنفيذية / نهائي بات) ووائم كافة التوصيات مع وضعه النظامي الفعلي.

نوع الوثيقة المحدد: ${documentType || 'صك حكم قضائي أو محضر ضبط جنائي'}
التركيز المطلوب: ${caseFocus || 'تقرير المستشار الشامل المتكامل وفحص مدد الاعتراض والحلول النظامية البديلة'}

نص الوثيقة المقدم:
"""
${documentText || '[مرفق ملف صك الحكم بصيغة PDF أو صورة ضوئية لقراءته مباشرة]'}
"""

أعد JSON صالحاً فقط مطابقاً لهيكل AnalysisResult (caseSummary, caseNumber, caseDate, caseDateGregorian, jurisdiction, parties, arrestDetails, proceduralLegality, chargesAndStatutes, physicalEvidence, testimonyComparison, evidenceEvaluationUnderSaudiEvidenceLaw, defenseStrategy, deedVerdict, detailedDeed, unclearOrMissingElements, disclaimer).`;

  parts.push({ text: promptText });

  const outputText = await generateContentOnServer({
    contents: { parts },
    systemInstruction: SYSTEM_INSTRUCTION,
    responseMimeType: 'application/json',
    preferredModel: HIGH_ACCURACY_MODEL,
    zeroTemperature: true,
  });

  return safeExtractJsonObject(outputText);
}

export async function chatWithJudicialConsultantOnServer(params: {
  messages: Array<{ role: 'user' | 'model'; text: string }>;
  roleId: string;
  modelChoice?: string;
  userPartyRole?: string;
  deedContext?: Record<string, any> | null;
  analysis?: Record<string, any> | null;
}): Promise<string | null> {
  const { messages, roleId, modelChoice, deedContext, analysis } = params;
  const resolvedPartyRole = normalizeUserPartyRole(
    params.userPartyRole || deedContext?.userPartyRole
  );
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

  const cleanHistory = (Array.isArray(messages) ? messages : []).filter(
    (m) => m && typeof m.text === 'string' && m.text.trim()
  );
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

  const reply = await generateContentOnServer({
    contents: formattedContents,
    systemInstruction: roleInstruction,
    preferredModel: selectedModel,
    zeroTemperature: true,
  });

  return reply && reply.trim() ? reply.trim() : null;
}

export async function draftLegalMemorandumOnServer(params: {
  prompt: string;
}): Promise<Record<string, any> | null> {
  const prompt = String(params.prompt || '').trim();
  if (!prompt) return null;

  const rawJson = await generateContentOnServer({
    contents: prompt,
    systemInstruction: SYSTEM_INSTRUCTION,
    preferredModel: HIGH_ACCURACY_MODEL,
    zeroTemperature: true,
    responseMimeType: 'application/json',
  });

  return safeExtractJsonObject(rawJson);
}

export async function generateAppealBriefOnServer(params: {
  detailedDeed: Record<string, any>;
  appellantRole?: string;
  focusDefects?: string;
}): Promise<string | null> {
  const deed = params.detailedDeed || {};
  const courtName = deed.courtName || '(غير مذكور في نص الصك المرفق)';
  const deedNumber = deed.deedNumber || deed.originalCaseNumber || '(غير مذكور في نص الصك المرفق)';
  const circuitType = deed.circuitType || deed.legalQualification?.disputeNature || '(غير محدد)';
  const verdictText = deed.verdict?.pronouncedText || '(غير مذكور في نص الصك المرفق)';
  const claimSummary = deed.caseFacts?.claimSummary || '';
  const responseSummary = deed.caseFacts?.responseSummary || '';
  const expertAssessment = deed.reasoningAudit?.expertReportAssessment || '';
  const finalityStatus =
    deed.currentStanding?.status || deed.verdict?.executability || deed.appealDeadline?.deadlineNotes || '';
  const judicialGrounds = Array.isArray(deed.reasoningAndGrounds?.judicialGrounds)
    ? deed.reasoningAndGrounds.judicialGrounds
        .map((g: any) => g?.groundText)
        .filter(Boolean)
    : [];
  const reasoningDefects = Array.isArray(deed.reasoningAndGrounds?.reasoningDefects)
    ? deed.reasoningAndGrounds.reasoningDefects
    : [];
  const strategicPoints = Array.isArray(deed.appealStrategicPoints)
    ? deed.appealStrategicPoints
    : [];

  const plaintiffs = Array.isArray(deed.parties?.plaintiffs)
    ? deed.parties.plaintiffs.map((p: any) => p?.name).filter(Boolean).join('، ')
    : deed.parties?.publicProsecutor?.name || '(غير مذكور في نص الصك المرفق)';
  const defendants = Array.isArray(deed.parties?.defendants)
    ? deed.parties.defendants.map((p: any) => p?.name).filter(Boolean).join('، ')
    : '(غير مذكور في نص الصك المرفق)';

  const prompt = `
القاعدة الأساسية الملزمة قبل الصياغة (تُطبق ديناميكياً دون قوالب جاهزة):
1. حدد بدقة طبيعة القضية (مدنية/مقاولات/تجارية/عمالية/أحوال شخصية/إدارية/جزائية) ودرجة الحكم (ابتدائي / استئناف / محكمة عليا / مكتسب القطعية بمضي المدة).
2. إذا كانت القضية غير جزائية (مثل عقود المقاولات أو الحقوقية أو التجارية أو الأحوال الشخصية): يُمنع منعاً باتاً استخدام مصطلحات أو مواد نظام الإجراءات الجزائية (كالقبض والتفتيش والتلبس والمادة 194 والمادة 204 والبراءة). التزم بالأنظمة السعودية المطابقة لطبيعة النزاع فقط (نظام المعاملات المدنية، نظام المرافعات الشرعية، نظام الإثبات، نظام المحاكم التجارية، إلخ).
3. إذا كان الحكم قد اكتسب القطعية (بمضي المدة أو بتأييد الاستئناف أو من المحكمة العليا) أو ذُيّل بالصيغة التنفيذية أو صدر من محكمة الاستئناف: توقف فوراً عن صياغة لائحة استئناف تقليدية أو افتراض أنه مجرد ضبط جلسة/حكم ابتدائي غير نهائي، ووضّح صراحة حالة الحكم النهائية وآثارها والبدائل النظامية المناسبة لطبيعة الصك (النقض أمام المحكمة العليا إن كان استئنافياً ضمن المدة، التماس إعادة النظر، تصحيح/تفسير الحكم، أو المعالجة التنفيذية).
4. انقل الأسماء الكاملة للأطراف (الثلاثية والرباعية واللقب)، وأرقام الصك والقضية، والتواريخ، والمبالغ المالية مع العملة (ريال سعودي) حرفياً كما وردت في الصك دون تحريف أو تشويه، وابنِ الصياغة حصراً على الوقائع والأدلة وتقرير الخبير والأسباب الواردة أدناه دون إضافة أي وقائع خارجية، وضع علامة [غير مذكور في المستند - يُستكمل من ملف القضية] لأي بيان ناقص.

بيانات الصك المستخرجة فعلياً:
- المحكمة والدائرة: ${courtName} (${deed.circuitName || circuitType})
- رقم الصك: ${deedNumber} | رقم القضية: ${deed.originalCaseNumber || deedNumber} | التاريخ: ${deed.deedDate || '(غير مذكور في نص الصك المرفق)'}
- المدعي: ${plaintiffs}
- المدعى عليه: ${defendants}
- صفة مقدم الطلب: ${params.appellantRole || 'أحد أطراف الدعوى'}
- حالة النهائية والمدة: ${finalityStatus || '(يلزم التحقق من تاريخ الاستلام في ناجز)'}
- الوقائع والمطالبات: ${claimSummary || '(غير مذكور)'} ${responseSummary ? `| الرد: ${responseSummary}` : ''}
- تقرير الخبرة (إن وُجد): ${expertAssessment || 'لم يُذكر تقرير خبرة'}
- أسباب الحكم الواردة في الصك: ${judicialGrounds.join(' | ') || '(غير مفصّلة)'}
- منطوق الحكم حرفياً: "${verdictText}"
- مواضع القصور المرصودة: ${reasoningDefects.join(' | ') || '(تُفحص من أسباب الصك)'}
- نقاط الطعن المقترحة: ${strategicPoints.join(' | ') || '(وفق وقائع الصك)'}
- تركيز إضافي من المستخدم: ${params.focusDefects || 'لا يوجد'}

إذا تبين أن الحكم ابتدائي ويقبل الاستئناف، فصُغ لائحة اعتراضية استئنافية سعودية مبنية بالكامل على وقائع هذا الصك وحده (البسملة، الترويسة، القبول الشكلي خلال ${deed.appealDeadline?.daysAllowed || 30} يوماً، الوقائع الفعلية، مناقشة الأسباب وتقرير الخبير إن وُجد، أسباب الاستئناف، الطلبات الختامية، وإخلاء المسؤولية).`;

  const text = await generateContentOnServer({
    contents: prompt,
    systemInstruction: SYSTEM_INSTRUCTION,
    preferredModel: HIGH_ACCURACY_MODEL,
    zeroTemperature: true,
  });

  return text && text.trim() ? text.trim() : null;
}

export async function consultStatuteArticleOnServer(params: {
  statuteName: string;
  articleNumber: number;
  title: string;
  text: string;
}): Promise<string | null> {
  const { statuteName, articleNumber, title, text } = params;
  const prompt = `أنت المستشار القانوني العدلي السعودي. اشرح باختصار ودقة المادة (${articleNumber}) بعنوان "${title}" من ${statuteName}، ونصها الحرفي: "${text}". بيّن: 1) المقصود النظامي، 2) أبرز التطبيقات العملية أمام المحاكم السعودية، 3) كيفية الاستناد إليها في الدفوع أو اللوائح الاعتراضية، دون اختلاق مواد غير واردة.`;

  const answer = await generateContentOnServer({
    contents: prompt,
    systemInstruction: SYSTEM_INSTRUCTION,
    preferredModel: HIGH_ACCURACY_MODEL,
    zeroTemperature: true,
  });

  return answer && answer.trim() ? answer.trim() : null;
}

export { MISSING_FIELD_TEXT };

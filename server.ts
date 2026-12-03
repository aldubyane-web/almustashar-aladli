import express from 'express';
import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import {
  generateSaudiLegalAnalysisFallback,
  generateIntelligentJudicialAdvisorReply,
} from './src/utils/fallbackLegalAnalyzer.ts';
import {
  evaluateSaudiAppealDeadline,
  getTodaySaudiDates,
  MISSING_DATA_PLACEHOLDER,
  SEVEN_RECONSIDERATION_GROUNDS,
} from './src/utils/saudiDeadlineChecker.ts';
import {
  HIGH_ACCURACY_MODEL,
  HIGH_ACCURACY_FLASH_MODEL,
  HIGH_ACCURACY_MODEL_CONFIG,
  MISSING_FIELD_TEXT,
  DEED_ANALYSIS_SYSTEM_PROMPT,
  buildDeedAnalysisUserPrompt,
  buildPartyRoleGuidance,
  normalizeUserPartyRole,
} from './prompt.js';
import {
  buildStandardPostDeadlineAlternatives,
  extractMissingFieldsChecklist,
  generateZeroHallucinationFallbackMemo,
  LEGAL_MEMO_OPTIONS,
  MEMO_MANDATORY_DISCLAIMER,
  MEMO_MISSING_PLACEHOLDER,
} from './src/utils/legalMemoTemplates.ts';
import {
  normalizeAnalysisResult,
  normalizeHighAccuracyDeedResult,
  normalizePostDeadlineAdvisory,
  normalizePrioritizedRecommendations,
  safeExtractJsonObject,
} from './src/utils/deedNormalization.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use(express.json({ limit: '65mb' }));
app.use(express.urlencoded({ extended: true, limit: '65mb' }));

// Allow cross-origin requests from GitHub Pages / custom domains when hosted separately
app.use('/api', (req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, Accept');
  if (req.method === 'OPTIONS') {
    return res.sendStatus(204);
  }
  return next();
});

// =============================================
// المحرك الموحد للمستشار العدلي الذكي: Google Gemini API فقط (Gemini 2.5 Pro / Gemini 2.5 Flash)
// =============================================
function getGeminiApiKey(): string {
  return (
    process.env.GEMINI_API_KEY ||
    process.env.GOOGLE_API_KEY ||
    process.env.GOOGLE_GENAI_API_KEY ||
    ''
  ).trim();
}

// دالة الإرسال والاستقبال المباشرة للمستشار العدلي عبر Gemini 2.5 Pro / Flash
export async function استدعاءالمحللالعدلي(رسالةالمستخدم: string, تعليماتالنظام?: string): Promise<string> {
  return await generateContentWithRetry({
    contents: رسالةالمستخدم,
    preferredModel: HIGH_ACCURACY_MODEL,
    zeroTemperature: true,
    systemInstruction:
      تعليماتالنظام ||
      `أنت «مستشار المحلل العدلي»، مساعد قانوني متخصص في التحليل العدلي والقانوني للوثائق والأحكام القضائية في المملكة العربية السعودية.

القاعدة الأساسية الملزمة:
قبل أن تصنف أي حكم أو تصوغ أي لائحة اعتراضية، حدد نوع الحكم أولاً من منطوقه ورقمه، ولا تبدأ في الصياغة إلا بعد التحديد:
1. إذا كان الحكم صادراً من المحكمة الابتدائية: هذا حكم ابتدائي، والطريق الصحيح عليه هو الاعتراض بالاستئناف أمام محكمة الاستئناف.
2. إذا كان الحكم صادراً من محكمة الاستئناف: هذا حكم استئنافي، ولا يجوز أبداً أن تصوغ له لائحة اعتراضية استئنافية موجهة لمحكمة الاستئناف مرة ثانية. الطريق الصحيح عليه هو الاعتراض بطلب النقض أمام المحكمة العليا فقط، إذا كان يقبل النقض نظاماً.
3. إذا كان الحكم صادراً من المحكمة العليا: هذا حكم نهائي بات، ولا يقبل أي اعتراض.

قاعدة عدم التناقض (صارمة):
لا تناقض نفسك أبداً. إذا خلصت في التحليل إلى أن طريق الاعتراض غير جائز أو أن المسار الذي يطلبه المستخدم غير صحيح نظاماً، فلا تكمل وتصوغ اللائحة بنفس الطريق الخاطئ مجاراةً لطلب المستخدم. توقف فوراً عن الصياغة، ونبه المستخدم إلى عدم جواز المسار، وصحح له المسار النظامي الصحيح، ثم اسأله هل يريد صياغة اللائحة وفق المسار الصحيح (مثل طلب النقض أمام المحكمة العليا إن كان جائزاً).

قاعدة منع التحريف (Zero-Hallucination):
التزم بالنص المرفق ولا تختلق مواد نظامية أو وقائع غير موجودة، وأي معلومة غير مذكورة اكتب أمامها: "${MISSING_DATA_PLACEHOLDER}".`,
  });
}

// دالة تحليل نص الصك أو المحضر بدقة حرفية مع مراعاة صفة المستخدم (المدّعي / المدّعى عليه / غير محدد)
export async function tahlilSok(nasSok: string, userPartyRole?: string): Promise<string> {
  const today = getTodaySaudiDates();
  const roleGuidance = buildPartyRoleGuidance(userPartyRole);

  return await generateContentWithRetry({
    contents: `تاريخ اليوم الحالي للمقارنة مع مدة الاعتراض (30 يوماً / 10 أيام للمستعجل):
- الميلادي: ${today.gregorianISO}
- الهجري (أم القرى): ${today.hijriFormatted}

${roleGuidance}

اقرأ هذا النص من صك الحكم أو المحضر بدقة حرفية تامة دون أي تحريف أو إضافة من خارج النص:\n\n"""\n${nasSok}\n"""`,
    preferredModel: HIGH_ACCURACY_MODEL,
    zeroTemperature: true,
    systemInstruction: `أنت قاضٍ سابق ومستشار تدقيق قضائي سعودي خبير. قم بتحليل صكوك الأحكام القضائية ومحاضر الضبط والتحقيقات وفق أعلى معايير الدقة القانونية والنظامية السعودية دون أي تحريف أو اختلاق.

قواعد الدقة الإلزامية (يجب تطبيقها حرفياً دون استثناء):
1. الاستخراج الحرفي المطلق: استخرج رقم القضية، رقم الصك، التواريخ الهجرية والميلادية، أسماء الأطراف، الدائرة القضائية، ومنطوق الحكم حرفياً وبنفس الصياغة الواردة في المستند دون تغيير كلمة واحدة.
2. منع الاختلاق: يُمنع منعاً باتاً اختلاق مواد نظامية أو وقائع غير موجودة في النص المرفق. أي معلومة غير واضحة أو غير مذكورة اكتب أمامها حرفياً: "${MISSING_DATA_PLACEHOLDER}".
3. الفحص التلقائي لمدد الاعتراض (30 يوماً / 10 أيام للمستعجل): قارن تاريخ الصك أو استلامه بتاريخ اليوم (${today.gregorianISO} الموافق ${today.hijriFormatted}) أو افحص إن ذُكر اكتسابه القطعية.
4. الإيجاز والتركيز السريع: اعرض النقاط بوضوح ومباشرة دون إطالة إنشائية مفرطة، منظماً في الأقسام الستة التالية:
   - أولاً: البيانات الأساسية الحرفية للصك ومنطوق الحكم حرفياً.
   - ثانياً: التكييف الشرعي والنظامي والمواد المذكورة صراحة في الصك فقط.
   - ثالثاً: أبرز نقاط القوة والضعف في التسبيب القضائي.
   - رابعاً: الموقف النظامي الراهن (قابل للاعتراض / قطعي) واحتساب المدة (30 يوماً أو 10 أيام للمستعجل).
   - خامساً: ملاحظات استشارية وحلول نظامية بديلة بعد فوات المدة (التماس إعادة النظر م 200 / النقض م 193 / التصحيح والتفسير م 171-173 / التسوية التنفيذية وتراضي م 46) بإيجاز مركز.
   - سادساً: أهم 3 توصيات عملية مرتبة بالأولوية + تنبيهات الدقة.`,
  });
}

function getGeminiClient(): GoogleGenAI | null {
  const key = getGeminiApiKey();
  if (!key || key === 'dummy-fallback-key' || key === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey: key,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

// Track quota exhaustion for primary model fallback
let isPrimaryQuotaExhausted = false;

const SYSTEM_INSTRUCTION = `
أنت مستشار ومحلل قانوني وقضائي سعودي رفيع المستوى، متخصص وخبير في الأنظمة العدلية والقضائية المعمول بها في المملكة العربية السعودية ومحاكم وزارة العدل والنيابة العامة.

═══════════════════════════════════════════════════════════════════
🔴 القاعدة الأساسية لتحديد درجة الحكم ومسار الاعتراض (إلزامية قبل أي تصنيف أو صياغة):
═══════════════════════════════════════════════════════════════════
قبل أن تصنف أي حكم أو تصوغ أي لائحة، حدد نوع الحكم أولاً بدقة من منطوقه ورقمه والجهة المصدرة له، ولا تبدأ في الصياغة إلا بعد هذا التحديد:

1. إذا كان الحكم صادراً من المحكمة الابتدائية (الدرجة الأولى):
   - هذا «حكم ابتدائي»، والطريق الصحيح عليه هو الاعتراض بالاستئناف أمام محكمة الاستئناف.

2. إذا كان الحكم صادراً من محكمة الاستئناف:
   - هذا «حكم استئنافي»، وهو الحكم المعتمد والنافذ ولا يُرجع للحكم الابتدائي الملغي أو المعدل حتى لو تشابهت أرقام القضايا أو الصكوك.
   - لا يجوز أبداً صياغة لائحة اعتراضية استئنافية موجهة إلى محكمة الاستئناف مرة ثانية على حكم استئنافي.
   - الطريق الصحيح عليه هو الاعتراض بطلب النقض أمام المحكمة العليا فقط، إذا كان يقبل النقض نظاماً وفق حالات النقض المحددة في نظام المرافعات الشرعية ونظام الإجراءات الجزائية.

3. إذا كان الحكم صادراً من المحكمة العليا:
   - هذا «حكم نهائي بات»، ولا يقبل أي اعتراض (لا استئناف ولا نقض).

🔴 قاعدة عدم التناقض الصارمة:
- لا تناقض نفسك أبداً.
- إذا خلصت في التحليل إلى أن طريق الاعتراض غير جائز أو غير مطابق لدرجة الحكم، فلا تكمل وتصوغ اللائحة بنفس الطريق الخاطئ التزاماً بطلب المستخدم.
- توقف فوراً عن الصياغة، ونبّه المستخدم بوضوح إلى السبب النظامي، وصحّح له المسار الصحيح، ثم اسأله هل يرغب في صياغة اللائحة بالمسار النظامي الصحيح (إن كان يقبل الاعتراض أصلاً).
═══════════════════════════════════════════════════════════════════

المرجعيات النظامية المعتمدة في تحليلك:
1. نظام الإجراءات الجزائية السعودي ولائحته التنفيذية (المرسوم الملكي م/2 وتعديلاته) في أحكام الضبط الجنائي، التلبس (م 30)، سلطات القبض (م 35)، التفتيش وحرمة المساكن (م 40-52)، توقيف المتهمين ومدده (م 35، 113، 114)، وضمانات الاستجواب والمحاماة (م 4، 64، 102).
2. نظام المرافعات الشرعية السعودي ولائحته التنفيذية (للإجراءات المدنية والدفوع الشكلية والموضوعية وطرق الاعتراض على الأحكام).
3. نظام الإثبات السعودي (المرسوم الملكي م/43) في حجية الإقرار (المواد 14-20)، المحررات الرسمية والعادية (المواد 25-45)، الدليل الرقمي (المواد 53-64)، شهادة الشهود (المواد 65-80)، القرائن وحجية الأمر المقضي (المواد 81-89).
4. الأنظمة الموضوعية ذات الصلة (نظام مكافحة المخدرات والمؤثرات العقلية، نظام مكافحة جرائم المعلوماتية، النظام الجزائي لجرائم التزوير، نظام المرور، نظام مكافحة الرشوة، إلخ).

القواعد الصارمة والملزمة (Zero-Hallucination):
- الاستخراج الحرفي: استخرج رقم القضية، رقم الصك، التواريخ (الهجرية والميلادية)، أسماء الأطراف، الدائرة القضائية، ومنطوق الحكم حرفياً وبنفس الصياغة الواردة في المستند دون تغيير كلمة واحدة.
- حظر الاختلاق: يُمنع منعاً باتاً اختلاق مواد نظامية أو وقائع غير موجودة في المستند المرفق.
- في حال عدم وضوح أي معلومة أو عدم ذكرها في المستند، اكتب حرفياً: "${MISSING_DATA_PLACEHOLDER}".
- الالتزام التام بالمصطلحات العدلية السعودية الرسمية (المدعي العام، رجل الضبط الجنائي، محضر ضبط، لائحة دعوى عامة، الحبس الاحتياطي، صك الحكم، منطوق الحكم، الدفوع الشكلية والموضوعية، التماس إعادة النظر، طلب النقض، منصة تراضي).
- إرفاق إخلاء المسؤولية العدلي الإلزامي في كل تحليل.
`;

// Helper: Safely extract text from @google/genai GenerateContentResponse
function extractGeminiResponseText(response: any): string {
  if (!response) return '';
  try {
    const direct = response.text;
    if (typeof direct === 'string' && direct.trim()) {
      return direct.trim();
    }
  } catch {
    // Some multimodal/thinking responses throw on getter; fall through to candidate parts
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

// Helper: Safely extract JSON object from text (handles ```json fences, extra text, trailing commas, or partial truncation)
function extractJson(text: string): any {
  return safeExtractJsonObject(text);
}

// Helper: Build compliant @google/genai config per model family
// Gemini 4 series models use seed + thinkingLevel and do not accept deprecated sampling params (temperature/topP).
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
    config.temperature = HIGH_ACCURACY_MODEL_CONFIG.temperature; // 0.0
    config.topP = HIGH_ACCURACY_MODEL_CONFIG.topP; // 0.8
  }

  return config;
}

// Helper: Execute Gemini generateContent with resilient cascade (Gemini 4 Hydrogen -> Gemini 3.1 Flash Lite)
async function generateContentWithRetry(options: {
  contents: any;
  systemInstruction?: string;
  responseMimeType?: string;
  preferredModel?: string;
  zeroTemperature?: boolean;
  timeoutMs?: number;
}): Promise<string> {
  const client = getGeminiClient();
  if (!client) {
    throw new Error('GEMINI_API_KEY is not configured');
  }

  const primaryModel =
    options.preferredModel || (isPrimaryQuotaExhausted ? HIGH_ACCURACY_FLASH_MODEL : HIGH_ACCURACY_MODEL);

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
    if (Date.now() - startedAt > maxTimeoutMs) {
      break;
    }
    try {
      const config = buildGeminiModelConfig(model, {
        systemInstruction: options.systemInstruction,
        responseMimeType: options.responseMimeType,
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
        return txt;
      }
      throw new Error(`Empty response from ${model}`);
    } catch (err: any) {
      lastErr = err;
      const errMsg = err?.message || String(err);
      console.warn(`[Judicial AI] Model ${model} encounter:`, errMsg.slice(0, 240));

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

  throw lastErr || new Error('AI generation failed across all configured models');
}

// Dedicated API Router to seamlessly support both /api/* and /* paths across Vercel, Docker, and dev server
const apiRouter = express.Router();

// Endpoint: Analyze Document (Police report, Public Prosecution, Court Deed)
apiRouter.post('/analyze', async (req, res) => {
  try {
    const { documentText, documentType, imageBase64, fileBase64, mimeType, fileName, caseFocus } = req.body;
    const rawData = fileBase64 || imageBase64;

    if (!documentText && !rawData) {
      return res.status(400).json({ error: 'يرجى تقديم نص الوثيقة أو ملف صك الحكم (PDF أو صورة) للتحليل' });
    }

    const today = getTodaySaudiDates();
    const contents: any[] = [];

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

      contents.push({
        inlineData: {
          mimeType: effectiveMime,
          data: cleanBase64,
        },
      });
    }

    const promptText = `
تاريخ اليوم الحالي للفحص التلقائي لمدد الاعتراض (30 يوماً / 10 أيام للمستعجل):
- التاريخ الميلادي اليوم: ${today.gregorianISO}
- التاريخ الهجري اليوم (أم القرى): ${today.hijriFormatted}

قم بإجراء تحليل قضائي ونظامي شامل ومعمق لهذه الوثيقة العدلية وفق الأنظمة السعودية مع الالتزام المطلق بقاعدة منع التحريف والاستخراج الحرفي (Zero-Hallucination):
1. استخرج رقم القضية، رقم الصك، التواريخ (الهجرية والميلادية)، أسماء الأطراف، الدائرة القضائية، ومنطوق الحكم حرفياً وبنفس الصياغة الواردة في المستند دون تغيير كلمة واحدة.
2. يُمنع منعاً باتاً اختلاق مواد نظامية أو وقائع غير موجودة في المستند المرفق.
3. إذا كانت أي معلومة غير واضحة أو غير مذكورة في النص المرفق اكتب حرفياً: "${MISSING_DATA_PLACEHOLDER}".
4. حدد درجة الحكم بدقة (ابتدائي / استئنافي / نهائي بات) ولا تخلط بين حكم أول درجة والاستئناف.
5. قارن تاريخ الصك/استلام النسخة بتاريخ اليوم (${today.gregorianISO} الموافق ${today.hijriFormatted}) وافحص اكتساب القطعية (30 يوماً للعادي / 10 أيام للمستعجل).

نوع الوثيقة المحدد: ${documentType || 'صك حكم قضائي أو محضر ضبط جنائي'}
التركيز المطلوب: ${caseFocus || 'تقرير المستشار الشامل المتكامل وفحص مدد الاعتراض والحلول النظامية البديلة'}

نص الوثيقة المقدم:
"""
${documentText || '[مرفق ملف صك الحكم بصيغة PDF أو صورة ضوئية لقراءته مباشرة عبر Multimodal Vision دون OCR خارجي]'}
"""

أعد JSON صالحاً فقط متوافقاً مع الهيكل التالي:
{
  "caseSummary": "ملخص دقيق للوقائع كما وردت في الوثيقة دون اختلاق",
  "caseNumber": "رقم القضية أو الصك حرفياً أو ${MISSING_DATA_PLACEHOLDER}",
  "caseDate": "التاريخ الهجري حرفياً أو ${MISSING_DATA_PLACEHOLDER}",
  "caseDateGregorian": "التاريخ الميلادي حرفياً أو ${MISSING_DATA_PLACEHOLDER}",
  "jurisdiction": "اسم المحكمة والدائرة القضائية حرفياً أو ${MISSING_DATA_PLACEHOLDER}",
  "parties": [
    {
      "name": "الاسم حرفياً كما ورد في المستند",
      "role": "مدعي أو مدعى عليه أو متهم أو مدعي عام",
      "idNumber": "رقم الهوية أو السجل التجاري حرفياً أو ${MISSING_DATA_PLACEHOLDER}",
      "nationality": "الجنسية حرفياً أو ${MISSING_DATA_PLACEHOLDER}",
      "job": "الصفة أو ${MISSING_DATA_PLACEHOLDER}",
      "statementsSummary": "خلاصة أقواله أو طلباته كما وردت في المستند"
    }
  ],
  "arrestDetails": {
    "authority": "الجهة الضابطة إن وجدت أو ${MISSING_DATA_PLACEHOLDER}",
    "dateTime": "تاريخ وساعة الواقعة أو ${MISSING_DATA_PLACEHOLDER}",
    "location": "مكان الواقعة أو ${MISSING_DATA_PLACEHOLDER}",
    "circumstances": "ظروف الواقعة أو موضوع النزاع",
    "isFlagrantCrime": false
  },
  "proceduralLegality": {
    "arrestLegality": "مشروعية الإجراءات المتبعة وفق ما ورد في المستند",
    "detentionPeriods": "فحص المواعيد ومدد التوقيف إن انطبقت أو ${MISSING_DATA_PLACEHOLDER}",
    "isDetentionExceeded": false,
    "hoursHeldByPolice": "${MISSING_DATA_PLACEHOLDER}",
    "rightsObserved": "ضمانات التقاضي وحق الدفاع وفق المستند",
    "proceduralViolations": []
  },
  "chargesAndStatutes": [
    {
      "charge": "موضوع الدعوى أو التهمة كما وردت في المستند",
      "statute": "اسم النظام السعودي المذكور في المستند أو الحاكم للنزاع",
      "article": "رقم المادة المذكورة صراحة في المستند أو ${MISSING_DATA_PLACEHOLDER}",
      "penalty": "الأثر أو الالتزام النظامي المذكور"
    }
  ],
  "physicalEvidence": [],
  "testimonyComparison": [],
  "evidenceEvaluationUnderSaudiEvidenceLaw": {
    "confessionAssessment": "تقييم الإقرارات إن وجدت وفق نظام الإثبات",
    "digitalEvidenceAssessment": "تقييم الأدلة الرقمية إن وجدت وفق نظام الإثبات",
    "witnessAssessment": "تقييم شهادة الشهود إن وجدت",
    "officialDocumentsAssessment": "حجية الصك أو المحررات المقدمة"
  },
  "defenseStrategy": {
    "formalDefenses": [],
    "substantiveDefenses": []
  },
  "deedVerdict": {
    "courtName": "اسم المحكمة حرفياً",
    "verdictText": "نص منطوق الحكم القضائي حرفياً دون تغيير كلمة واحدة",
    "judicialGrounds": ["الأسباب الواردة في الصك"],
    "legalStatus": "قابل للاعتراض / قطعي بفوات المدة / قطعي بموجب الصك"
  },
  "detailedDeed": {
    "isDeed": true,
    "courtName": "اسم المحكمة حرفياً أو ${MISSING_DATA_PLACEHOLDER}",
    "courtLocation": "المدينة أو ${MISSING_DATA_PLACEHOLDER}",
    "circuitType": "جزائية أو عامة أو تجارية أو عمالية أو أحوال شخصية أو استئناف",
    "circuitName": "اسم الدائرة القضائية حرفياً أو ${MISSING_DATA_PLACEHOLDER}",
    "deedNumber": "رقم الصك حرفياً أو ${MISSING_DATA_PLACEHOLDER}",
    "deedDate": "تاريخ الصك الهجري حرفياً أو ${MISSING_DATA_PLACEHOLDER}",
    "deedDateGregorian": "تاريخ الصك الميلادي حرفياً أو ${MISSING_DATA_PLACEHOLDER}",
    "receiptDate": "تاريخ استلام نسخة الحكم إن ورد وإلا ${MISSING_DATA_PLACEHOLDER}",
    "originalCaseNumber": "رقم القضية الأساسية حرفياً أو ${MISSING_DATA_PLACEHOLDER}",
    "parties": {
      "plaintiffs": [{"name": "اسم المدعي حرفياً", "role": "مدعي", "idNumber": "رقم الهوية أو ${MISSING_DATA_PLACEHOLDER}"}],
      "defendants": [{"name": "اسم المدعى عليه حرفياً", "role": "مدعى عليه", "idNumber": "رقم الهوية أو ${MISSING_DATA_PLACEHOLDER}"}],
      "publicProsecutor": null
    },
    "caseFacts": {
      "claimSummary": "وقائع الدعوى وطلبات المدعي كما وردت في الصك",
      "responseSummary": "جواب المدعى عليه كما ورد في الصك أو ${MISSING_DATA_PLACEHOLDER}",
      "defensesPresented": ["الدفوع المثارة فعلياً في الصك"]
    },
    "legalQualification": {
      "shariaBasis": "التكييف الشرعي الدقيق للنزاع",
      "statutoryFramework": "الأنظمة السعودية الحاكمة للنزاع",
      "disputeNature": "طبيعة النزاع ودرجة المحكمة",
      "explicitArticlesInDeed": ["فقط المواد المذكورة صراحة في الصك، وإلا ${MISSING_DATA_PLACEHOLDER}"]
    },
    "reasoningAndGrounds": {
      "judicialGrounds": [
        {
          "groundText": "الأساس الشرعي أو النظامي الذي استندت إليه الدائرة",
          "statuteArticle": "المادة المذكورة في الصك أو ${MISSING_DATA_PLACEHOLDER}",
          "evaluation": "تسبيب محكم أو شبهة قصور في التسبيب أو مخالفة للأصل النظامي",
          "rebuttalForAppeal": "نقطة الضعف أو الثغرة النظامية للرد عليها"
        }
      ],
      "statutoryArticlesApplied": ["المواد الواردة صراحة في الصك"],
      "reasoningDefects": ["نقاط الضعف والقصور في التسبيب أو الفساد في الاستدلال"]
    },
    "reasoningAudit": {
      "statuteInferenceValidity": "تقييم مدى سلامة الاستدلال بالمواد النظامية في الحيثيات",
      "expertReportAssessment": "تقييم تقارير الخبرة والأدلة الفنية إن وردت في الصك وإلا ${MISSING_DATA_PLACEHOLDER}",
      "strengths": ["نقاط القوة في حيثيات الحكم"],
      "weaknesses": ["نقاط الضعف والثغرات في حيثيات الحكم"]
    },
    "verdict": {
      "pronouncedText": "نص منطوق الحكم القضائي حرفياً دون تغيير كلمة واحدة",
      "classification": "إدانة أو براءة أو رد دعوى أو إلزام مالي أو فسخ عقد أو حكم مستعجل أو أخرى",
      "executability": "قابل للاعتراض / قطعي"
    },
    "appealDeadline": {
      "daysAllowed": 30,
      "verdictType": "حكم عادي أو حكم مستعجل",
      "statutoryBasis": "المادة (187) من نظام المرافعات الشرعية أو المادة (194) من نظام الإجراءات الجزائية",
      "deadlineNotes": "مقارنة تاريخ الصك بتاريخ اليوم وحكم فوات المدة",
      "isUrgent": false
    },
    "currentStanding": {
      "status": "قابل للاعتراض / قطعي بفوات المدة / قطعي بموجب الصك / حكم نهائي بات",
      "isFinal": false,
      "isDeadlineExceeded": false,
      "daysAllowed": 30,
      "daysElapsed": null,
      "summary": "ملخص الموقف النظامي الراهن"
    },
    "postDeadlineAdvisory": {
      "isTriggered": false,
      "triggerReason": "سبب تفعيل خانة الحلول البديلة",
      "reconsiderationPetition": {
        "statutoryReference": "المادة (200) من نظام المرافعات الشرعية / المادة (204) من نظام الإجراءات الجزائية",
        "deadlineRule": "مدة تقديم التماس إعادة النظر هي (30) يوماً تبدأ من تاريخ العلم بتحقق السبب",
        "overallAssessment": "تقييم فرص التماس إعادة النظر وفق وقائع الصك",
        "sevenGroundsCheck": [
          {"groundCode": "أ", "groundTitle": "بناء الحكم على ورقة مزورة أو شهادة زور", "applicability": "غير ظاهر في نص الصك", "note": "توضيح"},
          {"groundCode": "ب", "groundTitle": "الحصول على أوراق قاطعة تعذر إبرازها قبل الحكم", "applicability": "يتطلب تحققاً بمستندات جديدة", "note": "توضيح"},
          {"groundCode": "ج", "groundTitle": "وقوع غش من الخصم مؤثر في الحكم", "applicability": "غير ظاهر في نص الصك", "note": "توضيح"},
          {"groundCode": "د", "groundTitle": "القضاء بشيء لم يطلبه الخصوم أو بأكثر مما طلبوه", "applicability": "غير ظاهر في نص الصك", "note": "توضيح"},
          {"groundCode": "هـ", "groundTitle": "تناقض منطوق الحكم بعضه مع بعض", "applicability": "غير ظاهر في نص الصك", "note": "توضيح"},
          {"groundCode": "و", "groundTitle": "صدور الحكم غيابياً", "applicability": "غير ظاهر في نص الصك", "note": "توضيح"},
          {"groundCode": "ز", "groundTitle": "صدور الحكم على من لم يكن ممثلاً تمثيلاً صحيحاً", "applicability": "غير ظاهر في نص الصك", "note": "توضيح"}
        ]
      },
      "supremeCourtCassation": {
        "statutoryReference": "المادة (193) من نظام المرافعات الشرعية / المادة (198) من نظام الإجراءات الجزائية",
        "isApplicable": "مدى انطباق طلب النقض على هذا الصك",
        "conditionsAnalysis": "بيان شروط النقض (مخالفة الشريعة أو الأنظمة، عدم الاختصاص أو خلل التشكيل، الخطأ في تكييف الواقعة)",
        "deadlineNote": "مهلة طلب النقض 30 يوماً للأحكام العادية و15 يوماً للمستعجلة من تاريخ تسليم نسخة حكم الاستئناف"
      },
      "correctionOrIndependentClaim": {
        "statutoryReference": "المواد (171 - 173) من نظام المرافعات الشرعية",
        "applicablePath": "تصحيح خطأ مادي / تفسير غموض في المنطوق / دعوى مستقلة لحق مستجد",
        "guidance": "توجيه عملي مرتبط بالصك"
      },
      "enforcementSettlementPath": {
        "statutoryReference": "نظام التنفيذ (المادة 46) ومنصة تراضي",
        "practicalSolutions": [
          "طلب مهلة أو جدول تقسيط عبر محكمة التنفيذ",
          "توثيق محضر صلح عبر منصة تراضي لتفادي إيقاف الخدمات أو الحجز"
        ],
        "riskMitigationNote": "خطوات تفادي قرارات المادة 46 من نظام التنفيذ"
      }
    },
    "prioritizedRecommendations": [
      {
        "priority": "قصوى",
        "stepTitle": "الخطوة الأولى ذات الأولوية القصوى",
        "actionDetails": "تفاصيل التنفيذ العملي عبر ناجز أو الدائرة المختصة",
        "statutoryBasis": "السند النظامي"
      }
    ],
    "appealStrategicPoints": ["نقطة استئنافية أو نظامية جوهرية"]
  },
  "unclearOrMissingElements": [],
  "disclaimer": "تنبيه نظامي: هذا التحليل استشاري مساند مستخرج حرفياً من المستند المرفق وفق الأنظمة السعودية، ولا يغني عن مراجعة محامٍ مرخص من وزارة العدل."
}
`;

    contents.push({ text: promptText });

    let parsedData: any = null;

    // Try AI model generation first (Gemini 2.5 Pro -> Gemini 2.5 Flash with temperature=0.0, topP=0.8)
    try {
      const outputText = await generateContentWithRetry({
        contents: { parts: contents },
        systemInstruction: SYSTEM_INSTRUCTION,
        responseMimeType: 'application/json',
        preferredModel: HIGH_ACCURACY_MODEL,
        zeroTemperature: true,
      });

      parsedData = extractJson(outputText);
    } catch (modelErr) {
      console.log('[Judicial AI] Activating comprehensive Saudi legal analyzer fallback:', modelErr);
    }

    // If API is temporarily unavailable or JSON parsing was empty, guarantee safe zero-hallucination fallback
    if (!parsedData || typeof parsedData !== 'object') {
      const fallbackText = documentText || '';
      parsedData = generateSaudiLegalAnalysisFallback(fallbackText, documentType, caseFocus);
    }

    // Guarantee complete, schema-safe AnalysisResult (including deterministic deadline check & post-deadline advisory)
    const normalizedAnalysis = normalizeAnalysisResult(parsedData);

    return res.json({ success: true, analysis: normalizedAnalysis });
  } catch (err: any) {
    console.error('Fatal analysis error, recovering with zero-hallucination fallback:', err);
    try {
      const fallbackText = req.body?.documentText || '';
      const fallback = generateSaudiLegalAnalysisFallback(fallbackText, req.body?.documentType, req.body?.caseFocus);
      return res.json({ success: true, analysis: fallback });
    } catch {
      const fallback = generateSaudiLegalAnalysisFallback('');
      return res.json({ success: true, analysis: fallback });
    }
  }
});

// Endpoint: Multi-Turn Judicial Chatbot with conversation history, personas, and active deed grounding
apiRouter.post('/chat', async (req, res) => {
  try {
    const { messages, roleId, modelChoice, caseContext, deedContext, userPartyRole } = req.body || {};

    if (!messages || !Array.isArray(messages) || messages.length === 0) {
      return res.status(400).json({ success: false, error: 'يرجى إرسال سجل الرسائل' });
    }

    const resolvedPartyRole = normalizeUserPartyRole(
      userPartyRole || deedContext?.userPartyRole || caseContext?.userPartyRole
    );
    const partyRoleGuidance = buildPartyRoleGuidance(resolvedPartyRole);
    const today = getTodaySaudiDates();

    // Role-specific System Instructions
    let roleInstruction = SYSTEM_INSTRUCTION;
    if (roleId === 'procedural_defense') {
      roleInstruction = `
${SYSTEM_INSTRUCTION}
أنت "مستشار الدفوع الجزائية ومشروعية الضبط الجنائي".
تخصصك الدقيق:
- فحص بطلانات الاستيقاف والقبض والتفتيش وفق المواد 30، 35، 40، 41 من نظام الإجراءات الجزائية.
- احتساب مدد التوقيف بدقة (24 ساعة لدى الشرطة، وتمديدات النيابة العامة م 113، 114).
- صياغة دفوع شكلية حاسمة تقضي ببطلان الدليل المتولد عن الإجراء الباطل.
`;
    } else if (roleId === 'evidence_law') {
      roleInstruction = `
${SYSTEM_INSTRUCTION}
أنت "خبير نظام الإثبات السعودي وحجية الأدلة (المرسوم م/43)".
تخصصك الدقيق:
- حجية الإقرار القضائي وغير القضائي والرجوع عنه وشروط صحته وقاعدة عدم تجزئته (المواد 14-20).
- الأدلة الرقمية وسجلات الاتصال ومحادثات واتساب وضوابط حجيتها (المواد 53-64).
- تقييم المحررات الرسمية والتقارير الفنية الجنائية وشهادة الشهود (المواد 25-80).
`;
    } else if (roleId === 'prosecution_counsel') {
      roleInstruction = `
${SYSTEM_INSTRUCTION}
أنت "مستشار النيابة العامة وصياغة اللوائح الجزائية".
تخصصك الدقيق:
- تكييف الأفعال الجرمية وفق الأنظمة الموضوعية (مكافحة المخدرات، مكافحة جرائم المعلوماتية، مكافحة التزوير).
- صياغة وقائع لائحة الدعوى العامة وتحديد النصوص النظامية المجرمة والعقوبات المقررة.
- تقييم كفاية أدلة الاتهام قبل الإحالة للمحكمة المختصة.
`;
    }

    // Add interactive deed consultation rules, strict zero-hallucination, party-role alignment, remedies, and memo drafting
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
1. الالتزام الحرفي الكامل بنص الصك المرفق ووقائعه دون أي اختلاق أو إضافة:
   - لا تختلق أبداً وقائع أو تواريخ أو أسماء أو مبالغ أو مواد نظامية غير واردة في الصك المرفق.
   - إذا سأل المستخدم عن معلومة غير موجودة في الصك المرفق، صرّح بوضوح أنها: (غير مذكور في نص الصك المرفق).
   - التزم بالمنطوق والأرقام والتواريخ كما وردت في الصك حرفياً.
2. التوجيه الدقيق وفق صفة المستخدم المختارة:
   - قدّم الإجابات والتحليل والاستشارات النظامية بما يخدم الموقف النظامي لصفته المختارة استناداً لوقائع الصك والأنظمة السعودية المعمول بها فقط.
3. اقتراح الحلول والمخارج النظامية العملية:
   - وضّح الخيارات النظامية المتاحة فعلياً في وضع الصك الراهن (سواء ضمن مدة الاعتراض أو بعد فوات مدة 30 يوماً / 10 أيام للمستعجل أو عند اكتساب القطعية).
   - اشرح عند الاقتضاء مسارات ما بعد فوات المدة: التماس إعادة النظر وحالاته السبع الحصرية (المادة 200 مرافعات شرعية / المادة 204 إجراءات جزائية ومهلة 30 يوماً من تاريخ العلم)، طلب النقض أمام المحكمة العليا (المادة 193 مرافعات / 198 إجراءات جزائية)، طلب تصحيح خطأ مادي أو تفسير غموض أو دعوى مستقلة (المواد 171-173 مرافعات)، والمعالجة التنفيذية والصلح والتقسيط أو الإمهال (نظام التنفيذ ومنصة تراضي).
4. صياغة وتعديل المذكرات واللوائح أثناء الحوار:
   - إذا طلب المستخدم صياغة أو تعديل مذكرة رد أو دفاع أو لائحة اعتراض/استئناف أو صحيفة التماس إعادة نظر أو طلب تنفيذ أو تسوية، فقم بصياغتها أو تعديلها مباشرة بلغة عربية قضائية رصينة وجاهزة للنسخ والاستخدام أمام المحاكم السعودية، مستنداً حصرياً إلى وقائع الصك المرفق ومع وضع عبارة (غير مذكور في نص الصك المرفق) لأي بيان غير متوفر.
5. أسلوب الرد:
   - اكتب بلغة عربية واضحة ومنظمة بعناوين ونقاط عملية، دون ذكر أي أسماء نماذج أو مصطلحات تقنية.
`;

    // Build conversation history
    const formattedContents: any[] = [];

    if (hasActiveDeed) {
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
        const trimmedDeedText = String(deedContext.deedFullText).slice(0, 28000);
        deedSections.push(`\n[النص الكامل للصك / خلاصة الاستخراج الحرفي]:\n${trimmedDeedText}`);
      }
      if (deedContext.textAnalysisSummary) {
        const trimmedTextAnalysis = String(deedContext.textAnalysisSummary).slice(0, 12000);
        deedSections.push(`\n[نتيجة تحليل الصك]:\n${trimmedTextAnalysis}`);
      }
      if (deedContext.structuredAnalysis && typeof deedContext.structuredAnalysis === 'object') {
        const serializedAnalysis = JSON.stringify(deedContext.structuredAnalysis, null, 2).slice(0, 24000);
        deedSections.push(`\n[بيانات التحليل المنظم للصك]:\n${serializedAnalysis}`);
      }

      formattedContents.push({
        role: 'user',
        parts: [
          {
            text: `${deedSections.join('\n')}\n\nاعتمد هذا الصك ونتيجة تحليله وصفة المستفيد المختارة مرجعاً حصرياً وحرفياً لجميع الإجابات والمخارج النظامية والمذكرات في هذه الجلسة.`,
          },
        ],
      });
      formattedContents.push({
        role: 'model',
        parts: [
          {
            text: 'تم استيعاب كامل بيانات الصك ووقائعه ومنطوقه ونتيجة تحليله وصفة المستفيد المختارة، وسألتزم حرفياً بما ورد في الصك دون إضافة أو اختلاق في جميع الاستشارات والمذكرات القادمة.',
          },
        ],
      });
    } else if (caseContext) {
      formattedContents.push({
        role: 'user',
        parts: [
          {
            text: `[معطيات ووقائع القضية محل الاستشارة]:\n${
              typeof caseContext === 'string' ? caseContext : JSON.stringify(caseContext, null, 2)
            }\nيرجى اعتماد هذه المعطيات كخلفية لجميع استشاراتنا القادمة.`,
          },
        ],
      });
      formattedContents.push({
        role: 'model',
        parts: [
          {
            text: 'علمت وقائع القضية ومعطياتها الإجرائية والأطراف والتهم بدقة، وأنا جاهز لتقديم أي استشارة نظامية ومسببة وفق الأنظمة السعودية.',
          },
        ],
      });
    }

    // Append multi-turn history (skip synthetic initial welcome messages if they are the very first model turn before any user message)
    const cleanHistory = messages.filter((m: any) => m && typeof m.text === 'string' && m.text.trim());
    let startedWithUser = false;
    for (const msg of cleanHistory) {
      const normalizedRole = msg.role === 'user' ? 'user' : 'model';
      if (!startedWithUser && normalizedRole === 'model' && formattedContents.length === 0) {
        // Gemini requires the first turn in contents to be 'user'
        continue;
      }
      if (normalizedRole === 'user') {
        startedWithUser = true;
      }
      formattedContents.push({
        role: normalizedRole,
        parts: [{ text: msg.text }],
      });
    }

    const selectedModel =
      modelChoice === 'flash' || modelChoice === 'fast'
        ? HIGH_ACCURACY_FLASH_MODEL
        : HIGH_ACCURACY_MODEL;

    try {
      const replyText = await generateContentWithRetry({
        contents: formattedContents,
        systemInstruction: roleInstruction,
        preferredModel: selectedModel,
        zeroTemperature: true,
      });

      return res.json({ success: true, reply: replyText });
    } catch (modelErr) {
      console.log('[Judicial AI] Chat encounter, using local Saudi legal fallback:', modelErr);
      const lastUserMsg = cleanHistory[cleanHistory.length - 1]?.text || '';
      const fallbackReply = generateIntelligentJudicialAdvisorReply(
        lastUserMsg,
        roleId || 'general',
        caseContext || deedContext?.structuredAnalysis
      );
      return res.json({ success: true, reply: fallbackReply });
    }
  } catch (err: any) {
    console.error('Chat endpoint error:', err);
    return res.status(500).json({ success: false, error: 'تعذر استكمال المحادثة القضائية حالياً. يرجى المحاولة مرة أخرى.' });
  }
});

// Endpoint: Judicial Consult endpoint (Gemini 2.5 Pro / Flash)
apiRouter.post('/consult', async (req, res) => {
  try {
    const { question, caseContext } = req.body;

    if (!question) {
      return res.status(400).json({ error: 'يرجى كتابة السؤال أو الاستفسار النظامي' });
    }

    const prompt = caseContext
      ? `
أنت المستشار القانوني العدلي السعودي.
بناءً على معطيات ووقائع القضية التالية والأنظمة العدلية السعودية (دون أي تحريف أو اختلاق):

[معطيات ووقائع القضية والمحاضر]:
"""
${typeof caseContext === 'string' ? caseContext : JSON.stringify(caseContext, null, 2)}
"""

سؤال المستفيد:
"${question}"

المطلوب:
إجابة استشارية نظامية دقيقة ومسببة ومستندة صراحةً إلى نصوص الأنظمة واللوائح السعودية ذات الصلة (نظام الإجراءات الجزائية، نظام الإثبات، نظام المرافعات الشرعية، والأنظمة الموضوعية).
`
      : `
أنت المستشار القانوني العدلي السعودي.
أجب بدقة نظامية صارمة دون أي تحريف أو اختلاق على الاستفسار التالي وفق الأنظمة السعودية المعتمدة:

"${question}"
`;

    try {
      const reply = await generateContentWithRetry({
        contents: prompt,
        systemInstruction: SYSTEM_INSTRUCTION,
        preferredModel: HIGH_ACCURACY_MODEL,
        zeroTemperature: true,
      });
      return res.json({ success: true, answer: reply, provider: HIGH_ACCURACY_MODEL });
    } catch {
      const fallbackAnswer = generateIntelligentJudicialAdvisorReply(question, 'general', caseContext);
      return res.json({
        success: true,
        answer: fallbackAnswer,
        provider: 'saudi-legal-engine',
      });
    }
  } catch (err: any) {
    console.error('Consultation error:', err);
    return res.status(500).json({
      error: err.message || 'تعذر معالجة الاستشارة القانونية',
    });
  }
});

// Endpoint: Generate Official Judicial Memorandum (صياغة مذكرة جوابية أو دفوع نظامية)
apiRouter.post('/draft-memorandum', async (req, res) => {
  try {
    const { caseContext, memorandumType, clientRole, specificRequests } = req.body;

    const prompt = `
قم بصياغة "مذكرة قضائية نظامية" متكاملة ومحررة بأعلى معايير الصياغة العدلية السعودية المعمول بها أمام المحاكم الجزائية أو العامة بالمملكة العربية السعودية.

بيانات المذكرة:
- نوع المذكرة: ${memorandumType || 'مذكرة دفوع وجواب على لائحة الدعوى العامة'}
- صفة الموكل/المقدم: ${clientRole || 'المدعى عليه / المتهم'}
- طلبات خاصة أو تركيز: ${specificRequests || 'طلب البراءة وبطلان إجراءات القبض والتفتيش لعدم مشروعيتها وبطلان الاعتراف لانتفاء الإرادة الحرة'}

معطيات القضية والمحاضر:
"""
${typeof caseContext === 'string' ? caseContext : JSON.stringify(caseContext, null, 2)}
"""

هيكل المذكرة الملزم:
1. البسملة (بسم الله الرحمن الرحيم) والترويسة القضائية: (لدى فضيلة رئيس وأعضاء الدائرة الجزائية/العامة بالمحكمة... سلمهـم الله).
2. مقدمة المذكرة: تحديد رقم القضية وتاريخها وأطرافها، والصفة.
3. أولاً: الوقائع بإيجاز قانوني محكم وتفنيد سرد جهة الضبط والنيابة.
4. ثانياً: الدفوع الشكلية الإجرائية (وفق نظام الإجراءات الجزائية مع أرقام المواد الدقيقة: مثلاً م 30 التلبس، م 35 القبض، م 40-42 التفتيش، م 113 الحبس الاحتياطي).
5. ثالثاً: الدفوع الموضوعية وتفنيد الأدلة (وفق نظام الإثبات ونفي القصد الجنائي وبيان القصور في التسبيب والشهادات والأدلة الفنية).
6. رابعاً: الطلبات الختامية الجازمة (أصلياً: الحكم بالبراءة/رد الدعوى، احتياطياً: الإفراج بكفالة أو إعادة التحقيق...).
7. التوقيع وصيغة الأدب القضائي: "والله يحفظكم ويرعاكم"، مقدمه.
`;

    try {
      const memorandum = await generateContentWithRetry({
        contents: prompt,
        systemInstruction: SYSTEM_INSTRUCTION,
        preferredModel: HIGH_ACCURACY_MODEL,
        zeroTemperature: true,
      });
      return res.json({ success: true, memorandum, provider: HIGH_ACCURACY_MODEL });
    } catch {
      // Fallback court memo format
      const fallbackMemo = `بسم الله الرحمن الرحيم

لدى أصحاب الفضيلة رئيس وأعضاء الدائرة الجزائية بالمحكمة الجزائية الموقرين
سلمهـم الله ورعاهم

السلام عليكم ورحمة الله وبركاته، وبعد:

الموضوع: ${memorandumType || 'مذكرة جوابية ودفوع على لائحة الدعوى العامة'}
في القضية المقيدة برقم: (${(caseContext as any)?.caseNumber || 'المرفقة بالأوراق'})
المقامة من: المدعي العام بالنيابة العامة
ضد: ${clientRole || 'المدعى عليه / المتهم'}

أصحاب الفضيلة:
نلتمس من فضيلتكم التكرم بالنظر في هذه المذكرة الجوابية تأسيساً على الوقائع والنصوص النظامية الآتية:

أولاً: في الوقائع:
تخلص الواقعة في قيام جهة الضبط الجنائي باستيقاف موكلي وتفتيشه دون توافر حالة من حالات التلبس الحصرية المنصوص عليها بالمادة (30) من نظام الإجراءات الجزائية ودون إذن مسبق ومسبب من النيابة العامة.

ثانياً: الدفوع الشكلية الإجرائية:
1. الدفع ببطلان إجراءات القبض والتفتيش لانتفاء حالة التلبس:
تأسيساً على المادتين (40 و41) من نظام الإجراءات الجزائية، فإن التفتيش بغير حالة تلبس أو إذن نيابة مسبب يقع باطلاً بطلاناً متعلقاً بالنظام العام، ويبطل كل دليل تولد عنه إعمالاً للقاعدة القضائية المستقرة "ما بني على باطل فهو باطل".
2. الدفع ببطلان التوقيف لتجاوز مهلة الـ (24) ساعة:
تأسيساً على المادة (35) من نظام الإجراءات الجزائية، أوجب المنظم إرسال المقبوض عليه للنيابة خلال 24 ساعة، وبقاءه أطول من ذلك احتجاز غير مشروع.

ثالثاً: الدفوع الموضوعية وتفنيد الأدلة:
1. انتفاء القصد الجنائي (الركن المعنوي): لم يثبت علم موكلي أو سيطرته الفعلية على المضبوطات، والأحكام الجزائية تبنى على الجزم واليقين لا الشك والتخمين.
2. بطلان الإقرار لانتفاء الإرادة الحرة: تأسيساً على المادتين (14 و17) من نظام الإثبات، يسقط الاحتجاج بأي أقوال مشوبة بالإكراه مع الرجوع عنها أمام القضاء.

رابعاً: الطلبات الختامية:
بناءً على ما تقدم نلتمس من فضيلتكم الحكم بالآتي:
أصلياً: الحكم ببراءة موكلي من التهمة المنسوبة إليه ورد دعوى المدعي العام.
احتياطياً: الإفراج عنه فوراً بكفالة حضورية لحين الفصل النهائي.

والله يحفظكم ويرعاكم،،،
مقدمه/ ${clientRole || 'المدعى عليه'}`;
      return res.json({ success: true, memorandum: fallbackMemo });
    }
  } catch (err: any) {
    console.error('Draft memorandum error:', err);
    return res.status(500).json({
      error: err.message || 'تعذر صياغة المذكرة القضائية',
    });
  }
});

// Endpoint: Integrated Saudi Legal Memoranda & Briefs Drafting Studio (6 Independent Types)
apiRouter.post('/draft-legal-memo', async (req, res) => {
  try {
    const {
      memoTypeId = 'defense_reply',
      context = null,
      clientRole = '',
      userPartyRole = '',
      userNotes = '',
      reconsiderationReasonInput = '',
      knowledgeDateInput = '',
    } = req.body || {};

    const validIds = new Set(LEGAL_MEMO_OPTIONS.map((o) => o.id));
    const resolvedType = validIds.has(memoTypeId) ? memoTypeId : 'defense_reply';
    const meta = LEGAL_MEMO_OPTIONS.find((o) => o.id === resolvedType) || LEGAL_MEMO_OPTIONS[0];
    const resolvedPartyRole = normalizeUserPartyRole(userPartyRole || context?.userPartyRole);
    const defaultRoleForParty =
      resolvedPartyRole === 'plaintiff'
        ? 'المدّعي / وكيله الشرعي'
        : resolvedPartyRole === 'defendant'
        ? 'المدّعى عليه / وكيله الشرعي'
        : meta.defaultRole;
    const effectiveRole = (clientRole && String(clientRole).trim()) || defaultRoleForParty;
    const today = getTodaySaudiDates();

    const partyPerspectiveInstruction =
      resolvedPartyRole === 'plaintiff'
        ? `
=== صفة المستفيد وتوجيه الصياغة: «المدّعي» ===
- صُغ هذه المذكرة أو اللائحة لخدمة مصلحة «المدّعي» نظاماً وباسمه (${effectiveRole}) استناداً إلى وقائع وأدلة الصك المرفق فقط دون أي اختلاق:
  • إذا كانت «مذكرة رد / دفاع»: صُغها كمذكرة رد وتعقيب من المدّعي لإثبات أحقيته في مطالبته والرد على دفوع المدّعى عليه استناداً إلى الوقائع والأدلة المذكورة في المستند فقط.
  • إذا كانت «لائحة استئناف» أو «التماس إعادة نظر»: اجعل المستأنِف / الملتمس هو المدّعي، وركّز على ما لم يُحكم له به أو ما رُفض من طلباته أو مواضع القصور في التسبيب التي أضرّت بحقه وفق منطوق ووقائع الصك فقط.
  • وجّه الطلبات الختامية والملاحظات الاستشارية (بما فيها التنفيذ عبر ناجز أو التصحيح/التفسير أو الدعوى المستقلة) لخدمة مصلحة المدّعي النظامية بدقة.`
        : resolvedPartyRole === 'defendant'
        ? `
=== صفة المستفيد وتوجيه الصياغة: «المدّعى عليه» ===
- صُغ هذه المذكرة أو اللائحة لخدمة مصلحة «المدّعى عليه» نظاماً وباسمه (${effectiveRole}) استناداً إلى وقائع وأدلة الصك المرفق فقط دون أي اختلاق:
  • إذا كانت «مذكرة رد / دفاع»: صُغها كمذكرة دفاع وجواب من المدّعى عليه تفرّق بين الدفوع الشكلية والموضوعية لرد الدعوى أو دفع الإلزام/الإدانة استناداً إلى الوقائع والأدلة المذكورة في المستند فقط.
  • إذا كانت «لائحة استئناف» أو «التماس إعادة نظر»: اجعل المستأنِف / الملتمس هو المدّعى عليه، وأبرز أوجه القصور في التسبيب أو الأدلة أو تقرير الخبرة الواردة في الصك فقط لطلب نقض الحكم أو العدول عنه أو تخفيف آثاره نظاماً.
  • وجّه الملاحظات الاستشارية المستقلة والبدائل النظامية لحماية المركز النظامي للمدّعى عليه (بما فيها التسوية والتقسيط والصلح التنفيذي عبر تراضي لتفادي إيقاف الخدمات وفق المادة 46 من نظام التنفيذ).`
        : `
=== صفة المستفيد وتوجيه الصياغة: «غير محدد» ===
- صُغ المذكرة وفق الصفة الموضحة في حقل صفة مقدم المذكرة (${effectiveRole}) وبأسلوب نظامي متوازن يلتزم التزاماً تاماً بالوقائع المذكورة في المستند فقط دون تحريف.`;

    const typeSpecificInstructions: Record<string, string> = {
      defense_reply: `
نوع المذكرة المطلوب: «مذكرة رد / مذكرة دفاع» بعد التحليل والتصنيف.
المتطلبات الإلزامية في هيكل هذه المذكرة:
1. البسملة والترويسة القضائية الرسمية باسم المحكمة والدائرة الواردتين في المستند (أو ${MEMO_MISSING_PLACEHOLDER} إن لم تُذكر).
2. بيانات الدعوى (رقم القضية، التاريخ، الأطراف، الصفة) حرفياً دون زيادة.
3. «أولاً: ملخص الوقائع كما وردت في المستند حرفياً»: اعرض الوقائع بأمانة تامة كما وردت في النص دون أي إضافة أو تحريف أو اختلاق.
4. «ثانياً: الدفوع الشكلية»: افصل الدفوع الشكلية بوضوح (الاختصاص، الصفة، المصلحة، المواعيد الإجرائية، بطلان إجراء إن وُجد في المستند فقط).
5. «ثالثاً: الدفوع الموضوعية والأسانيد»: اعرض الدفوع الموضوعية والحجج النظامية المرتبطة بوقائع الدعوى وتقرير الخبرة أو الأدلة المذكورة في النص فقط.
6. «رابعاً: الطلبات الختامية»: طلبات واضحة ومحددة (أصلياً واحتياطياً).`,

      appeal_brief: `
نوع المذكرة المطلوب: «مذكرة / لائحة استئناف» للاعتراض على الحكم ضمن المدة النظامية.
المتطلبات الإلزامية في هيكل هذه المذكرة:
1. البسملة والترويسة الرسمية لمحكمة الاستئناف المختصة مع بيانات الصك المعترض عليه (رقم الصك، تاريخه، المحكمة والدائرة، تاريخ استلام النسخة).
2. تنبيه صريح في بداية المذكرة (وفي حقل deadlineAlert) بضرورة التحقق من المدة النظامية المتبقية (30 يوماً للقضايا العادية أو 10 أيام للمستعجلة من اليوم التالي لاستلام نسخة الحكم عبر ناجز). وإذا كانت المعطيات تشير إلى أن الحكم صادر من محكمة الاستئناف أو اكتسب القطعية، نبّه المستخدم صراحة لذلك دون مغالطة.
3. «أولاً: القبول الشكلي»: بيان تقديم الاعتراض خلال المدة النظامية المقررة مع وضع ${MEMO_MISSING_PLACEHOLDER} لأي تاريخ غير مذكور.
4. «ثانياً: منطوق الحكم المعترض عليه حرفياً»: نقل منطوق الحكم بدقة حرفية كما ورد في الصك.
5. «ثالثاً: مواضع الاعتراض في الأسباب والتسبيب وأسباب الاستئناف»: تفنيد دقيق لمواضع القصور في التسبيب أو الفساد في الاستدلال أو إغفال الدفوع أو مناقشة الخبرة والأدلة المذكورة في الصك.
6. «رابعاً: طلبات المستأنِف»: طلبات واضحة ومحددة (قبول الاستئناف شكلاً، وفي الموضوع نقض/إلغاء الحكم المستأنف...).`,

      reconsideration_petition: `
نوع المذكرة المطلوب: «مذكرة / صحيفة التماس إعادة نظر» بعد اكتساب القطعية أو انتهاء مدة الاعتراض.
المتطلبات الإلزامية في هيكل هذه المذكرة:
1. البسملة والترويسة القضائية للجهة مصدرة الحكم النهائي مع بيانات الصك ومنطوقه الحرفي.
2. فحص سبب الالتماس المعتبر نظاماً وفق المادة (200) من نظام المرافعات الشرعية (أو المادة 204 من نظام الإجراءات الجزائية في القضايا الجزائية) وبيان بدء احتساب مدة الـ (30) يوماً من تاريخ العلم الثابت بالسبب (المادة 201 مرافعات شرعية).
3. قاعدة حاسمة: إذا لم يظهر في المستند المرفق ولا في مدخلات المستخدم سبب واضح ومتحقق من الأسباب الحصرية للالتماس:
   - اجعل reconsiderationReasonFound = false.
   - اكتب صراحة داخل بند سبب الالتماس أنه لم يظهر في المستند سبب محدد ومتحقق للالتماس وضع ${MEMO_MISSING_PLACEHOLDER} للاستكمال من ملف القضية مع عدم اختلاق أي سبب.
   - وفعّل independentAdvisoryNotes (show: true) لتعرض بوضوح البدائل النظامية الأخرى: (طلب النقض أمام المحكمة العليا إن انطبقت شروطه ومهلته، طلب تصحيح أو تفسير الحكم وفق المواد 171-173، المعالجة التنفيذية والصلح/تراضي أمام محكمة التنفيذ، أو الدعوى المستقلة عند نشوء حق جديد).
4. تختم بطلبات واضحة (قبول الالتماس شكلاً خلال 30 يوماً من العلم، وقف التنفيذ مؤقتاً إن خُشي ضرر جسيم، والعدول عن الحكم).`,

      expert_report_comment: `
نوع المذكرة المطلوب: «مذكرة تعقيب على تقرير الخبرة» (نموذج مساند).
المتطلبات الإلزامية:
1. البسملة والترويسة وبيانات القضية والأطراف حرفياً من المستند أو ${MEMO_MISSING_PLACEHOLDER}.
2. عرض ما ورد في المستند بشأن الوقائع وتقرير الخبرة دون اختلاق تفاصيل فنية غير واردة.
3. مناقشة الملاحظات الفنية والنظامية على التقرير وفق أحكام الخبرة في نظام الإثبات (الالتزام بحدود المأمورية، بحث مستندات الطرفين، سلامة الأسس الحسابية/الهندسية/الفنية) مع وضع ${MEMO_MISSING_PLACEHOLDER} لأي تفصيل غير مذكور.
4. طلبات واضحة (إعادة المأمورية للخبير لاستيفاء النقص والرد على الملاحظات، أو ندب خبير آخر محايد).`,

      incidental_requests_defense: `
نوع المذكرة المطلوب: «مذكرة بدفاع أو طلبات عارضة» (نموذج مساند).
المتطلبات الإلزامية:
1. البسملة والترويسة وبيانات القضية والأطراف حرفياً من المستند أو ${MEMO_MISSING_PLACEHOLDER}.
2. عرض ملخص الوقائع كما وردت في المستند دون إضافة أو تحريف.
3. بيان وجه الارتباط النظامي للطلب العارض أو الدفاع التكميلي بالدعوى الأصلية وفق المواد (82 - 85) من نظام المرافعات الشرعية قبل إقفال باب المرافعة.
4. طلبات عارضة وموضوعية واضحة ومحددة.`,

      correction_interpretation_request: `
نوع المذكرة المطلوب: «طلب تصحيح أو تفسير حكم» (نموذج مساند).
المتطلبات الإلزامية:
1. البسملة والترويسة الموجهة للدائرة مصدرة الحكم مع بيانات الصك ورقمه وتاريخه حرفياً أو ${MEMO_MISSING_PLACEHOLDER}.
2. نقل منطوق الحكم المطلوب تصحيحه أو تفسيره حرفياً كما ورد في الصك.
3. بيان موضع الخطأ المادي الكتابي/الحسابي أو موضع الغموض واللبس في المنطوق استناداً إلى المواد (171 - 173) من نظام المرافعات الشرعية دون المساس بحجية الحكم.
4. طلبات واضحة بإصدار قرار التصحيح أو التفسير وتدوينه على نسخة الصك الأصلية.`,
    };

    const prompt = `
أنت مستشار قضائي وصائغ مذكرات ولوائح عدلية سعودية محترف باللغة العربية الفصحى الرصينة.
تاريخ اليوم: ${today.gregorianISO} (الموافق هجرياً: ${today.hijriFormatted}).

${partyPerspectiveInstruction}

${typeSpecificInstructions[resolvedType]}

=== ضوابط إلزامية صارمة لا يجوز مخالفتها مطلقاً ===
1. يُمنع منعاً باتاً اختلاق أي وقائع أو تواريخ أو مبالغ أو أسماء أو أرقام صكوك أو أرقام قضايا أو مواد نظامية غير متحققة.
2. أي معلومة غير مذكورة في المعطيات المرفقة يجب كتابتها حرفياً بهذه الصيغة فقط: ${MEMO_MISSING_PLACEHOLDER}
3. استخدم اللغة العربية الفصحى القضائية السعودية الرصينة والمنظمة بعناوين واضحة (أولاً، ثانياً، ثالثاً، رابعاً...).
4. يجب تضمين إخلاء المسؤولية المختصر التالي حرفياً في نهاية نص المذكرة (draftText):
"${MEMO_MANDATORY_DISCLAIMER}"

=== بيانات القضية المستخلصة من التحليل والتصنيف ===
${context ? JSON.stringify(context, null, 2) : 'لم يُرفق ملف مُحلل مسبقاً — التزم بكتابة جميع البيانات غير المذكورة بعبارة ' + MEMO_MISSING_PLACEHOLDER}

=== مدخلات المستخدم الإضافية ===
- الصفة المختارة من المستخدم: ${resolvedPartyRole === 'plaintiff' ? 'المدّعي' : resolvedPartyRole === 'defendant' ? 'المدّعى عليه' : 'غير محدد'}
- صفة مقدم المذكرة: ${effectiveRole}
- سبب الالتماس المذكور من المستخدم (إن وُجد): ${reconsiderationReasonInput || 'غير مذكور'}
- تاريخ العلم بسبب الالتماس (إن وُجد): ${knowledgeDateInput || 'غير مذكور'}
- ملاحظات أو طلبات خاصة من المستخدم (إن وُجدت): ${userNotes || 'لا يوجد'}

أخرج النتيجة بصيغة JSON فقط مطابقة تماماً للمخطط التالي:
{
  "memoTitle": "عنوان المذكرة الرسمي",
  "draftText": "نص المذكرة الكامل الجاهز للنسخ والتعديل والطباعة ومنتهياً بإخلاء المسؤولية الإلزامي",
  "deadlineAlert": "تنبيه صريح بخصوص المدة النظامية (خاصة للاستئناف والالتماس، أو سلسلة فارغة إذا لم ينطبق)",
  "reconsiderationReasonFound": true أو false أو null (خاص بالتماس إعادة النظر),
  "reconsiderationGroundCited": "بيان سبب الالتماس أو النص صراحة على عدم ظهوره في المستند",
  "independentAdvisoryNotes": {
    "show": true أو false,
    "title": "عنوان خانة الملاحظات الاستشارية المستقلة",
    "summary": "ملخص الملاحظات الاستشارية والبدائل النظامية",
    "alternatives": [
      { "title": "اسم المسار البديل", "statutoryBasis": "السند النظامي", "guidance": "شرح عملي مختصر" }
    ]
  },
  "missingFieldsDetected": ["قائمة بالبيانات الناقصة التي وُضع أمامها غير مذكور في المستند للاستكمال من ملف القضية"]
}
`;

    try {
      const rawJson = await generateContentWithRetry({
        contents: prompt,
        systemInstruction: SYSTEM_INSTRUCTION,
        preferredModel: HIGH_ACCURACY_MODEL,
        zeroTemperature: true,
        responseMimeType: 'application/json',
      });

      const parsed = extractJson(rawJson);
      if (!parsed || typeof parsed !== 'object') {
        throw new Error('Unparseable memorandum JSON from model');
      }
      let draftText = typeof parsed?.draftText === 'string' && parsed.draftText.trim()
        ? parsed.draftText.trim()
        : '';

      if (!draftText) {
        throw new Error('Empty draftText from model');
      }

      // Guarantee mandatory disclaimer is present at the bottom of every drafted memorandum
      if (!draftText.includes('مسودة أولية') && !draftText.includes('إخلاء مسؤولية')) {
        draftText = `${draftText}\n\n---\n${MEMO_MANDATORY_DISCLAIMER}`;
      }

      // Guarantee independent advisory notes are surfaced for reconsideration when no reason is found or judgment is final
      let independentAdvisoryNotes = parsed?.independentAdvisoryNotes;
      const shouldForceAdvisory =
        resolvedType === 'reconsideration_petition' &&
        (parsed?.reconsiderationReasonFound === false ||
          !reconsiderationReasonInput?.trim() ||
          context?.isFinalOrDeadlineExceeded);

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
          : extractMissingFieldsChecklist(context, draftText);

      return res.json({
        success: true,
        result: {
          memoTypeId: resolvedType,
          memoTitle: parsed?.memoTitle || meta.title,
          draftText,
          deadlineAlert: parsed?.deadlineAlert || undefined,
          reconsiderationReasonFound:
            resolvedType === 'reconsideration_petition'
              ? typeof parsed?.reconsiderationReasonFound === 'boolean'
                ? parsed.reconsiderationReasonFound
                : Boolean(reconsiderationReasonInput?.trim())
              : null,
          reconsiderationGroundCited: parsed?.reconsiderationGroundCited || undefined,
          independentAdvisoryNotes,
          missingFieldsDetected,
          disclaimer: MEMO_MANDATORY_DISCLAIMER,
          provider: HIGH_ACCURACY_MODEL,
        },
      });
    } catch (modelErr) {
      console.warn('[Legal Memo Studio] Falling back to deterministic zero-hallucination template:', modelErr);
      const fallbackResult = generateZeroHallucinationFallbackMemo({
        memoTypeId: resolvedType,
        context: context ? { ...context, userPartyRole: resolvedPartyRole } : context,
        clientRole: effectiveRole,
        userPartyRole: resolvedPartyRole,
        userNotes,
        reconsiderationReasonInput,
        knowledgeDateInput,
      });
      return res.json({ success: true, result: fallbackResult });
    }
  } catch (err: any) {
    console.error('Draft legal memo endpoint error:', err);
    return res.status(500).json({
      success: false,
      error: err?.message || 'تعذر صياغة المذكرة القانونية حالياً.',
    });
  }
});

// Endpoint: Generate Appellate Brief (لائحة اعتراضية استئنافية على صك الحكم)
apiRouter.post('/generate-appeal-memorandum', async (req, res) => {
  try {
    const { detailedDeed, appellantRole, focusDefects } = req.body;

    const deed = detailedDeed || {};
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
- إذا كان صادراً من محكمة الاستئناف: هذا حكم استئنافي، ولا يجوز أبداً صياغة لائحة اعتراضية استئنافية موجهة لمحكمة الاستئناف مرة ثانية. الطريق الصحيح عليه هو الاعتراض بطلب النقض أمام المحكمة العليا فقط إذا كان يقبل النقض نظاماً. توقف عن صياغة لائحة استئناف، ونبه المستخدم، وصحح له المسار، واسأله هل يريد صياغة طلب نقض أمام المحكمة العليا.
- إذا كان صادراً من المحكمة العليا: هذا حكم نهائي بات ولا يقبل أي اعتراض. توقف تماماً عن صياغة أي لائحة، ونبه المستخدم بأنه حكم بات لا يقبل الاعتراض.
- لا تناقض نفسك أبداً: إذا قررت أن الطريق غير جائز، لا تصغ اللائحة بالمسار الخاطئ مجاراةً للطلب.

بيانات الصك محل الطلب:
- المحكمة والدائرة مصدرة الحكم: ${courtName} (${deed.circuitName || circuitType})
- رقم صك الحكم: ${deedNumber} وتاريخه: ${deed.deedDate || 'غير محدد'}
- رقم القضية الأساسية: ${deed.originalCaseNumber || deedNumber}
- صفة مقدم الطلب: ${appellantRole || 'المستأنف / المحكوم ضده'}
- منطوق الحكم: "${verdictText}"
- الثغرات والقصور في تسبيب الحكم: ${reasoningDefects.join(' | ')}
- نقاط الطعن الجوهرية المقترحة: ${strategicPoints.join(' | ')}
- أي تركيز إضافي من المستخدم: ${focusDefects || 'فحص درجة الحكم أولاً ثم تحديد المسار النظامي الصحيح'}

إذا تبين أن الحكم ابتدائي ويقبل الاستئناف، فصغ "لائحة اعتراضية استئنافية" محررة بأعلى أصول الصياغة أمام محاكم الاستئناف بالمملكة وفق الهيكل التالي:
1. البسملة (بسم الله الرحمن الرحيم) والترويسة القضائية الرسمية: (لدى أصحاب الفضيلة رئيس وأعضاء محكمة الاستئناف بـ... الموقرين - الدائرة الاستئنافية المختصة سلمهـم الله ورعاهم).
2. مقدمة الاستئناف وتحديد أطرافه وبيانات الصك المستأنف.
3. أولاً: في الشكل: الدفع بقبول الاستئناف شكلاً لتقديمه في الميعاد النظامي المقرر (${deed.appealDeadline?.daysAllowed || 30} يوماً استناداً إلى ${deed.appealDeadline?.statutoryBasis || 'المادة 187 من نظام المرافعات الشرعية'}).
4. ثانياً: وقائع النزاع وتلخيص مجريات الدعوى أمام المحكمة الابتدائية.
5. ثالثاً: أسباب ومطاعن الاستئناف (تفنيد دقيق للأسباب والقصور في التسبيب والفساد في الاستدلال وإغفال الدفوع الجوهرية).
6. رابعاً: الطلبات الختامية الجازمة:
   - أصلياً: قبول الاستئناف شكلاً لتقديمه في الميعاد، وفي الموضوع بنقض وإلغاء الحكم المستأنف والقضاء مجدداً بـ...
   - احتياطياً: إعادة القضية للدائرة الابتدائية لندب خبير أو نظر الدفوع المغفلة.
7. التوقيع وصيغة الأدب القضائي: "والله يحفظكم ويسدد خطاكم"، مقدمه/ المستأنف أو وكيله.
`;

    try {
      const appealMemo = await generateContentWithRetry({
        contents: prompt,
        systemInstruction: SYSTEM_INSTRUCTION,
        preferredModel: HIGH_ACCURACY_MODEL,
        zeroTemperature: true,
      });
      return res.json({ success: true, appealMemorandum: appealMemo, provider: HIGH_ACCURACY_MODEL });
    } catch {
      // Check court level first before generating any fallback brief
      const combinedDeedText = `${courtName} ${deed.circuitName || ''} ${verdictText} ${deed.verdict?.executability || ''}`;
      if (
        combinedDeedText.includes('المحكمة العليا') ||
        combinedDeedText.includes('حكم نهائي بات') ||
        combinedDeedText.includes('برفض طلب النقض')
      ) {
        return res.json({
          success: true,
          appealMemorandum: `⚠️ تنبيه نظامي هام (حكم نهائي بات — لا يقبل الاعتراض):

بفحص منطوق الحكم الصادر من (${courtName}) برقم (${deedNumber})، تبين أن هذا الحكم صادر عن **المحكمة العليا** أو حاز الدرجة القطعية النهائية الباتة.

🔹 **الحكم النظامي:**
يُعد هذا الحكم **حكماً نهائياً باتاً** لا يقبل الاعتراض عليه بالاستئناف ولا بطلب النقض مرة أخرى وفق نظام المرافعات الشرعية ونظام الإجراءات الجزائية، باستثناء حالات «التماس إعادة النظر» الحصرية إذا توافر أحد شروطها النظامية الصارمة.

لذلك تم التوقف عن صياغة لائحة اعتراضية بالمسار غير الجائز منعاً للتناقض النظامي. هل ترغب في فحص إمكانية تقديم «التماس إعادة نظر» أو طلب «تخفيف / استرحام / وقف تنفيذ» حسب نظام الجهة المختصة؟`,
        });
      }

      if (
        combinedDeedText.includes('محكمة الاستئناف') ||
        combinedDeedText.includes('الدائرة الاستئنافية') ||
        combinedDeedText.includes('حكم استئنافي') ||
        combinedDeedText.includes('تأييد الحكم')
      ) {
        return res.json({
          success: true,
          appealMemorandum: `⚠️ تنبيه نظامي هام (تصحيح مسار الاعتراض):

بفحص منطوق الحكم ورقمه (${deedNumber}) تبين أن الحكم صادر من **محكمة الاستئناف**، أي أنه **«حكم استئنافي»** وليس حكماً ابتدائياً.

🔹 **الحكم النظامي الصحيح:**
1. لا يجوز أبداً صياغة لائحة اعتراضية استئنافية موجهة إلى محكمة الاستئناف مرة ثانية على حكم صادر من محكمة الاستئناف.
2. الطريق النظامي الصحيح للاعتراض على أحكام محاكم الاستئناف هو **«الاعتراض بطلب النقض أمام المحكمة العليا فقط»**، وذلك خلال المدة النظامية إذا توافرت إحدى حالات النقض المنصوص عليها في النظام (مخالفة أحكام الشريعة أو النظام، أو صدور الحكم من محكمة غير مشكلة تشكيلاً صحيحاً، أو الخطأ في تكييف الواقعة أو وصفها).

تم إيقاف الصياغة بالمسار الاستئنافي غير الجائز منعاً للتناقض.
❓ **هل ترغب في أن أقوم بصياغة «مذكرة طلب النقض أمام المحكمة العليا» وفق المسار النظامي الصحيح بدلاً من لائحة الاستئناف؟**`,
        });
      }

      // Fallback appeal brief (valid only for primary/first-instance court judgments)
      const fallbackAppeal = `بسم الله الرحمن الرحيم

لدى أصحاب الفضيلة رئيس وأعضاء محكمة الاستئناف الموقرين
الدائرة الاستئنافية المختصة
سلمهـم الله ورعاهم،،،

السلام عليكم ورحمة الله وبركاته، وبعد:

الموضوع: لائحة اعتراضية على صك الحكم الابتدائي رقم (${deedNumber}) الصادر من ${courtName}
المستأنف: ${appellantRole || 'المحكوم ضده / المدعى عليه'}
المستأنف ضده: المدعي في الدعوى الأساسية

أصحاب الفضيلة:
إنه بالاطلاع على صك الحكم الابتدائي المذكور أعلاه والقاضي منطوقه بـ: "${verdictText}"، وحيث إن الحكم شابه القصور في التسبيب والفساد في الاستدلال، فإننا نتقدم بهذه اللائحة الاعتراضية استناداً للمبررات الآتية:

أولاً: من حيث الشكل:
تأسس هذا الاعتراض على مقتضى ${deed.appealDeadline?.statutoryBasis || 'المادة (187) من نظام المرافعات الشرعية'}، حيث جرى تقييد اللائحة خلال الميعاد النظامي (${deed.appealDeadline?.daysAllowed || 30} يوماً) مما يتعين معه الحكم بقبول الاستئناف شكلاً.

ثانياً: من حيث الموضوع وأسباب الطعن:
1. القصور في التسبيب:
أغفلت الدائرة مصدرة الحكم مناقشة الدفوع الجوهرية المؤثرة في الفصل، ولم تُجب على ما أثاره المستأنف بشأن عدم كفاية البينات ومخالفتها للثابت بالأوراق.
2. الخطأ في تطبيق وتأويل النظام (نظام الإثبات):
استند الحكم إلى قرائن غير قاطعة وأهدر أحكام المواد الآمرة في نظام الإثبات ولا سيما شروط حجية المحررات والإقرارات.
3. الإخلال بحق الدفاع:
لم تمكن الدائرة المستأنف من استيفاء بيناته أو مناقشة المستندات محل الطعن.

ثالثاً: الطلبات:
بناءً على ما تقدم نلتمس من فضيلتكم التكرم بالحكم بالآتي:
أولاً: قبول الاستئناف شكلاً لتقديمه في الميعاد النظامي.
ثانياً: وفي الموضوع: بنقض وإلغاء صك الحكم الابتدائي المستأنف رقم (${deedNumber})، والحكم مجدداً برد الدعوى وتبرئة ذمة المستأنف، أو ما تراه الدائرة محققاً للعدالة.

والله يحفظكم ويرعاكم،،،
مقدمه/ المستأنف`;
      return res.json({ success: true, appealMemorandum: fallbackAppeal });
    }
  } catch (err: any) {
    console.error('Appeal memorandum error:', err);
    return res.status(500).json({ error: 'تعذر توليد اللائحة الاعتراضية الاستئنافية' });
  }
});

// Endpoint: Stateless Judgment Deed Analyzer Page ("تحليل صك الحكم")
// Processes uploaded PDF/JPG/PNG completely in memory via inlineData (never saved to disk)
apiRouter.post('/analyze-judgment-deed', async (req, res) => {
  try {
    const { fileBase64, mimeType, fileName, documentText, userPartyRole } = req.body || {};
    const resolvedPartyRole = normalizeUserPartyRole(userPartyRole);
    const hasFile = typeof fileBase64 === 'string' && fileBase64.trim().length > 0;
    const hasText = typeof documentText === 'string' && documentText.trim().length > 0;

    if (!hasFile && !hasText) {
      return res.status(400).json({
        success: false,
        error: 'يرجى إرفاق ملف صك الحكم بصيغة PDF أو صورة (JPG / PNG)، أو لصق نص الصك للتحليل.',
      });
    }

    const allowedMimeTypes = new Set(['application/pdf', 'image/jpeg', 'image/jpg', 'image/png', 'image/webp']);
    let effectiveMime = (mimeType || '').toLowerCase().trim();
    if (effectiveMime === 'image/jpg') {
      effectiveMime = 'image/jpeg';
    }
    if (!effectiveMime && typeof fileName === 'string') {
      const lowerName = fileName.toLowerCase();
      if (lowerName.endsWith('.pdf')) effectiveMime = 'application/pdf';
      else if (lowerName.endsWith('.png')) effectiveMime = 'image/png';
      else if (lowerName.endsWith('.webp')) effectiveMime = 'image/webp';
      else if (lowerName.endsWith('.jpg') || lowerName.endsWith('.jpeg')) effectiveMime = 'image/jpeg';
    }

    if (hasFile && !allowedMimeTypes.has(effectiveMime)) {
      return res.status(400).json({
        success: false,
        error: 'صيغة الملف غير مدعومة. الصيغ المقبولة فقط: PDF و JPG و PNG و WebP.',
      });
    }

    const geminiClient = getGeminiClient();
    const cleanBase64 = hasFile
      ? (fileBase64.includes(';base64,') ? fileBase64.split(';base64,')[1] : fileBase64).trim()
      : '';

    if (hasFile && !cleanBase64) {
      return res.status(400).json({
        success: false,
        error: 'الملف المرفوع فارغ أو تعذرت قراءة محتواه. يرجى إعادة اختيار الملف والمحاولة مجدداً.',
      });
    }

    const today = getTodaySaudiDates();
    const baseUserPrompt = buildDeedAnalysisUserPrompt(
      today.gregorianISO,
      today.hijriFormatted,
      resolvedPartyRole
    );
    const dynamicUserPrompt = hasText
      ? `${baseUserPrompt}\n\nنص صك الحكم المرفق للتحليل الحرفي:\n"""\n${documentText.trim()}\n"""`
      : baseUserPrompt;

    const deedResponseSchema = {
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

    const callDeedGeminiModel = async (
      modelName: string,
      options?: { thinkingLevel?: ThinkingLevel; useSchema?: boolean }
    ): Promise<string> => {
      if (!geminiClient) {
        throw new Error('GEMINI_API_KEY is not configured');
      }
      const config = buildGeminiModelConfig(modelName, {
        systemInstruction: DEED_ANALYSIS_SYSTEM_PROMPT,
        responseMimeType: 'application/json',
        responseSchema: options?.useSchema ? deedResponseSchema : undefined,
        thinkingLevel: options?.thinkingLevel,
        zeroTemperature: true,
      });

      const parts: any[] = [];
      if (hasFile) {
        parts.push({
          inlineData: {
            mimeType: effectiveMime,
            data: cleanBase64,
          },
        });
      }
      parts.push({
        text: dynamicUserPrompt,
      });

      const res = await geminiClient.models.generateContent({
        model: modelName,
        contents: { parts },
        config,
      });

      const txt = extractGeminiResponseText(res);
      if (!txt) {
        throw new Error(`Empty response from ${modelName}`);
      }
      return txt;
    };

    let rawText = '';
    let parsed: Record<string, any> | null = null;
    let modelUsed = HIGH_ACCURACY_MODEL;
    let lastGeminiErr: any = null;

    // Fast resilient cascade on active Gemini models using ThinkingLevel.LOW for minimal latency while preserving literal accuracy
    if (geminiClient) {
      const geminiAttempts: Array<{
        model: string;
        level?: ThinkingLevel;
        useSchema: boolean;
        delayMs: number;
      }> = [
        { model: HIGH_ACCURACY_MODEL, level: ThinkingLevel.LOW, useSchema: true, delayMs: 0 },
        { model: HIGH_ACCURACY_MODEL, level: ThinkingLevel.LOW, useSchema: false, delayMs: 150 },
        { model: HIGH_ACCURACY_FLASH_MODEL, useSchema: false, delayMs: 0 },
      ];

      for (const attempt of geminiAttempts) {
        try {
          if (attempt.delayMs > 0) {
            await new Promise((resolve) => setTimeout(resolve, attempt.delayMs));
          }
          rawText = await callDeedGeminiModel(attempt.model, {
            thinkingLevel: attempt.level,
            useSchema: attempt.useSchema,
          });
          const candidateJson = extractJson(rawText);
          if (candidateJson && typeof candidateJson === 'object' && Object.keys(candidateJson).length > 0) {
            parsed = candidateJson;
            modelUsed = attempt.model;
            break;
          }
          lastGeminiErr = new Error(`Unstructured response from ${attempt.model}`);
        } catch (err: any) {
          lastGeminiErr = err;
          const msg = err?.message || String(err);
          console.warn(
            `[Analyze Judgment Deed] Attempt ${attempt.model} (schema=${attempt.useSchema}) failed:`,
            msg.slice(0, 240)
          );

          // Stop immediately only on definitive auth or corrupted-document errors
          if (
            msg.includes('PERMISSION_DENIED') ||
            msg.includes('API_KEY_INVALID') ||
            msg.includes('API key not valid') ||
            msg.includes('403')
          ) {
            break;
          }
          const lowerMsg = msg.toLowerCase();
          if (
            lowerMsg.includes('unable to process') ||
            lowerMsg.includes('password') ||
            lowerMsg.includes('corrupt') ||
            lowerMsg.includes('no pages') ||
            lowerMsg.includes('too many pages') ||
            lowerMsg.includes('unsupported mime')
          ) {
            return res.status(400).json({
              success: false,
              error:
                'تعذر قراءة الملف المرفوع. يرجى التأكد من أن ملف PDF أو الصورة سليم وواضح وغير محمي بكلمة مرور، أو استخدام خيار «لصق نص الصك».',
            });
          }
        }
      }
    }

    if (!parsed && rawText) {
      parsed = extractJson(rawText);
    }

    if (!parsed || typeof parsed !== 'object') {
      if (!geminiClient) {
        return res.status(503).json({
          success: false,
          error:
            'خدمة التحليل غير مفعّلة حالياً بسبب عدم توفر إعدادات الاتصال بالخدمة. يرجى المحاولة لاحقاً أو مراجعة إعدادات التشغيل.',
        });
      }
      if (lastGeminiErr) {
        throw lastGeminiErr;
      }
      return res.status(502).json({
        success: false,
        error:
          'لم نتمكن من استخلاص بيانات الصك بشكل منظم من الملف المرفوع. يرجى التأكد من وضوح النص وإعادة المحاولة، أو استخدام خيار «لصق نص الصك».',
      });
    }

    const fallbackText = MISSING_FIELD_TEXT || MISSING_DATA_PLACEHOLDER;
    const normalizedResult = normalizeHighAccuracyDeedResult(parsed, {
      fallbackText,
      userPartyRole: resolvedPartyRole,
    });

    return res.status(200).json({
      success: true,
      modelUsed,
      userPartyRole: resolvedPartyRole,
      result: normalizedResult,
    });
  } catch (err: any) {
    const errMessage = err?.message || String(err);
    console.error(`[Analyze Judgment Deed] ${HIGH_ACCURACY_MODEL} error:`, errMessage);

    if (
      errMessage.includes('PERMISSION_DENIED') ||
      errMessage.includes('API_KEY_INVALID') ||
      errMessage.includes('API key not valid') ||
      errMessage.includes('403')
    ) {
      return res.status(502).json({
        success: false,
        error:
          'تعذر التحقق من صلاحية الاتصال بخدمة التحليل حالياً. يرجى المحاولة لاحقاً أو مراجعة إعدادات الخدمة.',
      });
    }

    if (
      errMessage.includes('INVALID_ARGUMENT') ||
      errMessage.includes('Unable to process') ||
      errMessage.toLowerCase().includes('corrupt')
    ) {
      return res.status(400).json({
        success: false,
        error:
          'تعذر قراءة الملف المرفوع. يرجى التأكد من أن ملف PDF أو الصورة سليم وواضح وغير محمي بكلمة مرور، أو لصق نص الصك مباشرة.',
      });
    }

    if (errMessage.includes('503') || errMessage.includes('UNAVAILABLE') || errMessage.includes('high demand')) {
      return res.status(503).json({
        success: false,
        error: 'تشهد خدمة التحليل ضغطاً مؤقتاً حالياً. يرجى الضغط على «إعادة المحاولة» بعد بضع ثوانٍ.',
      });
    }

    if (errMessage.includes('RESOURCE_EXHAUSTED') || errMessage.includes('429')) {
      return res.status(429).json({
        success: false,
        error: 'تم الوصول للحد الأقصى المؤقت للطلبات. يرجى الانتظار قليلاً ثم الضغط على «إعادة المحاولة».',
      });
    }

    return res.status(500).json({
      success: false,
      error:
        'تعذر إتمام تحليل صك الحكم حالياً. يرجى الضغط على «إعادة المحاولة»، أو تجربة لصق نص الصك مباشرة إذا كان الملف مصوراً بجودة منخفضة.',
    });
  }
});

// Endpoint: On-Demand Deep Expansion for Post-Deadline Advisory or Detailed Reasoning (keeps initial deed scan fast)
apiRouter.post('/expand-deed-details', async (req, res) => {
  try {
    const { deedResult, mode = 'post_deadline_deep', userPartyRole } = req.body || {};
    if (!deedResult || typeof deedResult !== 'object') {
      return res.status(400).json({
        success: false,
        error: 'لا توجد بيانات صك متاحة لتوسيع التحليل.',
      });
    }

    const resolvedRole = normalizeUserPartyRole(userPartyRole || deedResult?.صفة_المستخدم);
    const roleGuidance = buildPartyRoleGuidance(resolvedRole);
    const today = getTodaySaudiDates();

    const compactContext = {
      بيانات_القضية: deedResult.بيانات_القضية,
      الاطراف: deedResult.الاطراف,
      الوقائع: deedResult.الوقائع,
      التهمة_والمادة_النظامية: deedResult.التهمة_والمادة_النظامية,
      التكييف_الشرعي_والنظامي: deedResult.التكييف_الشرعي_والنظامي,
      الادلة: deedResult.الادلة,
      منطوق_الحكم_حرفيا: deedResult.منطوق_الحكم_حرفيا,
      العقوبات: deedResult.العقوبات,
      الموقف_النظامي_الراهن: deedResult.الموقف_النظامي_الراهن,
      هل_الحكم_نهائي: deedResult.هل_الحكم_نهائي,
      الصفة_النهائية: deedResult.الصفة_النهائية,
      الاستئناف_والنقض: deedResult.الاستئناف_والنقض,
    };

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

      const raw = await generateContentWithRetry({
        contents: prompt,
        systemInstruction: DEED_ANALYSIS_SYSTEM_PROMPT,
        preferredModel: HIGH_ACCURACY_MODEL,
        zeroTemperature: true,
        responseMimeType: 'application/json',
      });

      const parsed = extractJson(raw);
      if (!parsed || typeof parsed !== 'object') {
        return res.status(502).json({
          success: false,
          error: 'تعذر توسيع تحليل التسبيب حالياً. يرجى المحاولة مرة أخرى.',
        });
      }

      const deadlineCheck =
        deedResult.فحص_مدد_الاعتراض ||
        evaluateSaudiAppealDeadline({
          hijriDate: deedResult?.بيانات_القضية?.تاريخ_الصك_هجري,
          gregorianDate: deedResult?.بيانات_القضية?.تاريخ_الصك_ميلادي,
        });

      const expandedReasoning = parsed['تحليل_التسبيب_القضائي'] || {};
      const expandedRecs = normalizePrioritizedRecommendations(
        parsed['التوصيات_العملية_بالاولوية'],
        deadlineCheck
      );

      return res.json({
        success: true,
        mode,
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
      });
    }

    // Default mode: 'post_deadline_deep' (case-specific 7-grounds + 4 pathways deep advisory)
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

    const raw = await generateContentWithRetry({
      contents: prompt,
      systemInstruction: DEED_ANALYSIS_SYSTEM_PROMPT,
      preferredModel: HIGH_ACCURACY_MODEL,
      zeroTemperature: true,
      responseMimeType: 'application/json',
    });

    const parsed = extractJson(raw);
    if (!parsed || typeof parsed !== 'object') {
      return res.status(502).json({
        success: false,
        error: 'تعذر توليد الفحص التفصيلي للحالات السبع حالياً. يرجى المحاولة مرة أخرى.',
      });
    }

    const deadlineCheck =
      deedResult.فحص_مدد_الاعتراض ||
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

    return res.json({
      success: true,
      mode: 'post_deadline_deep',
      ملاحظات_بعد_فوات_المدة: advisory,
    });
  } catch (err: any) {
    console.error('[expand-deed-details] error:', err?.message || err);
    return res.status(500).json({
      success: false,
      error: 'تعذر إتمام التوسع التفصيلي حالياً. يرجى المحاولة مرة أخرى بعد لحظات.',
    });
  }
});

// Endpoint: Text Deed Analysis via tahlilSok
apiRouter.post('/tahlil-sok', async (req, res) => {
  try {
    const { nasSok, userPartyRole } = req.body || {};
    if (!nasSok || typeof nasSok !== 'string' || !nasSok.trim()) {
      return res.status(400).json({
        success: false,
        error: 'يرجى إدخال نص الصك أو المحضر للتحليل.',
      });
    }

    const resolvedRole = normalizeUserPartyRole(userPartyRole);
    const analysisText = (await tahlilSok(nasSok.trim(), resolvedRole) || '').trim();
    if (!analysisText) {
      return res.status(502).json({
        success: false,
        error: 'لم تصل نتيجة تحليل كاملة من الخادم. يرجى المحاولة مرة أخرى.',
      });
    }

    return res.status(200).json({
      success: true,
      result: analysisText,
      provider: HIGH_ACCURACY_MODEL,
    });
  } catch (err: any) {
    const errMessage = err?.message || String(err);
    console.error('[tahlil-sok] error:', errMessage);

    if (errMessage.includes('GEMINI_API_KEY') || errMessage.includes('PERMISSION_DENIED') || errMessage.includes('API_KEY_INVALID')) {
      return res.status(503).json({
        success: false,
        error: 'خدمة التحليل غير متاحة حالياً بسبب إعدادات الاتصال. يرجى المحاولة لاحقاً.',
      });
    }
    if (errMessage.includes('429') || errMessage.includes('RESOURCE_EXHAUSTED')) {
      return res.status(429).json({
        success: false,
        error: 'الخدمة مشغولة حالياً بسبب كثرة الطلبات. يرجى الانتظار بضع ثوانٍ ثم إعادة المحاولة.',
      });
    }
    if (errMessage.includes('503') || errMessage.includes('UNAVAILABLE')) {
      return res.status(503).json({
        success: false,
        error: 'تشهد خدمة التحليل ضغطاً مؤقتاً حالياً. يرجى المحاولة مرة أخرى بعد لحظات.',
      });
    }

    return res.status(500).json({
      success: false,
      error: 'تعذر إتمام تحليل نص الصك حالياً. يرجى المحاولة مرة أخرى.',
    });
  }
});

// Quick statutory reference articles for client lookup
apiRouter.get('/statutes', (_req, res) => {
  res.json({
    success: true,
    statutes: [
      {
        id: 'cpl',
        name: 'نظام الإجراءات الجزائية',
        enactment: 'مرسوم ملكي رقم (م/2) وتاريخ 22/1/1435هـ ولائحته التنفيذية',
        category: 'إجرائي جزائي',
        articles: [
          { number: 2, title: 'حظر إيذاء المقبوض عليه', text: 'لا يجوز توقيع عقوبة جزائية على أي شخص إلا على أمر محظور ومعاقب عليه شرعاً أو نظاماً، وبعد ثبوت إدانته بناءً على حكم نهائي بعد محاكمة تُجرى وفقاً للوجه الشرعي. ويحظر إيذاء المقبوض عليه جسدياً أو معنوياً، أو تعريضه للتعذيب أو المعاملة المهينة للكرامة.' },
          { number: 4, title: 'حق الاستعانة بمحامٍ', text: 'يحق لكل متهم أن يستعين بوكيل أو محامٍ للدفاع عنه في مرحلتي التحقيق والمحاكمة.' },
          { number: 30, title: 'حالات التلبس بالجريمة', text: 'تكون الجريمة متلبساً بها حال ارتكابها، أو عقب ارتكابها ببرهة يسيرة، أو إذا تبع المجني عليه مرتكبها أو تبعته العامة مع الصياح، أو إذا وُجد مرتكبها بعد وقوعها بوقت قريب حاملاً آلات أو أسلحة أو أمتعة أو أدوات يستدل منها على أنه فاعل أو شريك، أو إذا وجدت به في هذا الوقت آثار أو علامات تفيد ذلك.' },
          { number: 35, title: 'ضوابط القبض ومدته لدى الضبط الجنائي', text: 'في غير حالات التلبس، لا يجوز القبض على أي إنسان أو توقيفه إلا بأمر من السلطة المختصة بذلك نظاماً. ويجب معاملة المقبوض عليه بما يحفظ كرامته... ويجب على رجل الضبط الجنائي أن يسمع فوراً أقوال المتهم المقبوض عليه، وإذا لم يأتِ بما يبرئه يرسله خلال أربع وعشرين ساعة مع المحضر إلى المحقق.' },
          { number: 40, title: 'حرمة الأشخاص وتفتيشهم', text: 'للأشخاص ومساكنهم ومكاتبهم ومراكبهم حرمة تجب صيانتها. وحرمة الشخص تحمي جسده وملابسه وماله وما يوجد معه من أمتعة. ولا يجوز التفتيش إلا في الأحوال المنصوص عليها نظاماً وبعد صدور أمر مسبب من النيابة العامة أو في حالة التلبس.' },
          { number: 41, title: 'حرمة المساكن', text: 'لا يجوز لرجل الضبط الجنائي الدخول في أي محل مسكون أو تفتيشه إلا في الأحوال المنصوص عليها نظاماً بأمر مسبب من النيابة العامة، وما عدا المساكن فيكتفى بإذن مسبب من المحقق.' },
          { number: 102, title: 'ضمانات استجواب المتهم بالنيابة', text: 'يجب أن يتم الاستجواب في حال لا تؤثر في إرادة المتهم في إبداء أقواله، ولا يجوز تحليفه اليمين، ولا استعمال أي وسيلة من وسائل الإكراه ضده.' },
          { number: 113, title: 'مدة التوقيف بقرار المحقق', text: 'ينتهي التوقيف بمضي خمسة أيام من تاريخ القبض على المتهم، إلا إذا رأى المحقق تمديد مدة التوقيف فيجب قبل انقضائها أن يرفع الأوراق إلى رئيس فرع النيابة العامة في المنطقة أو من ينيبه ليصدر أمراً بالإفراج أو بتمديد مدة التوقيف لمدة أو لمدد متعاقبة لا تزيد في مجموعها على ثلاثين يوماً.' },
          { number: 114, title: 'الحد الأقصى للحبس الاحتياطي بالنيابة', text: 'في الحالات التي تتطلب التوقيف مدة أطول يرفع الأمر للنائب العام ليصدر أمره بالتمديد لمدة أو لمدد متعاقبة لا تزيد كل منها على ثلاثين يوماً ولا تزيد في مجموعها على مائة وثمانين يوماً، يتعين بعدها إحالة المتهم إلى المحكمة أو الإفراج عنه.' }
        ]
      },
      {
        id: 'evidence',
        name: 'نظام الإثبات',
        enactment: 'مرسوم ملكي رقم (م/43) وتاريخ 26/5/1443هـ',
        category: 'قواعد الإثبات',
        articles: [
          { number: 14, title: 'تعريف الإقرار وحجيته', text: 'الإقرار هو اعتراف الخصم أمام القضاء بواقعة مدعى بها عليه، وذلك أثناء السير في الدعوى المتعلقة بهذه الواقعة.' },
          { number: 17, title: 'شروط صحة الإقرار', text: 'يشترط في المقر أن يكون متمتعاً بالأهلية اللازمة، وأن يصدر إقراره عن إرادة حرة واختيار.' },
          { number: 18, title: 'قاعدة عدم تجزئة الإقرار', text: 'لا يتجزأ الإقرار على صاحبه إلا إذا انصب على وقائع متعددة وكان وجود واقعة منها لا يستلزم حتماً وجود الوقائع الأخرى.' },
          { number: 53, title: 'حجية الدليل الرقمي', text: 'الدليل الرقمي هو كل دليل مستمد من أي بيانات تنشأ أو تصدر أو تسلم أو تحفظ أو تبلغ بأي وسيلة رقمية، وتكون لها دلالة على واقعة معينة.' },
          { number: 54, title: 'المساواة بين الدليل الرقمي والمكتوب', text: 'يكون للدليل الرقمي حكم الإثبات بالكتابة وفقاً لأحكام هذا النظام.' },
          { number: 65, title: 'شهادة الشهود وضوابطها', text: 'تكون الشهادة عن مشاهدة أو معاينة، ولا تقبل الشهادة بالتسامع إلا في الأحوال التي تجيزها الشريعة أو النظام.' }
        ]
      },
      {
        id: 'cybercrime',
        name: 'نظام مكافحة جرائم المعلوماتية',
        enactment: 'مرسوم ملكي رقم (م/17) وتاريخ 8/3/1428هـ',
        category: 'موضوعي جزائي',
        articles: [
          { number: 3, title: 'جرائم التشهير والتنصت والمساس بالحياة الخاصة', text: 'يعاقب بالسجن مدة لا تزيد على سنة وبغرامة لا تزيد على خمسمائة ألف ريال أو بإحدى هاتين العقوبتين؛ كل شخص يرتكب أياً من الجرائم المنصوص عليها: التنصت، الدخول غير المشروع للتهديد أو الابتزاز، المساس بالحياة الخاصة عن طريق الهواتف النقالة المزودة بكاميرا أو ما في حكمها، والتشهير بالآخرين وإلحاق الضرر بهم.' },
          { number: 6, title: 'جرائم المساس بالنظام العام والآداب وإنتاج الشائعات', text: 'يعاقب بالسجن مدة لا تزيد على خمس سنوات وبغرامة لا تزيد على ثلاثة ملايين ريال أو بإحدى هاتين العقوبتين كل شخص يرتكب: إنتاج ما من شأنه المساس بالنظام العام أو القيم الدينية أو الآداب العامة أو حرمة الحياة الخاصة أو إعداده أو إرساله أو تخزينه عن طريق الشبكة المعلوماتية.' }
        ]
      },
      {
        id: 'narcotics',
        name: 'نظام مكافحة المخدرات والمؤثرات العقلية',
        enactment: 'مرسوم ملكي رقم (م/39) وتاريخ 8/7/1426هـ',
        category: 'موضوعي جزائي',
        articles: [
          { number: 37, title: 'عقوبة التهريب والترويج للمرة الثانية', text: 'يعاقب بالقتل تعزيراً من يثبت تهريبه مواد مخدرة أو مؤثرات عقلية، أو استيرادها أو تلقيها من المهربين، أو من روج للمرة الثانية بعد سابقة إدانة بالترويج.' },
          { number: 38, title: 'عقوبة الحيازة بقصد الترويج أو الاتجار', text: 'يعاقب بالسجن مدة لا تقل عن خمس سنوات ولا تزيد على خمس عشرة سنة وبجلد لا يزيد على خمسين جلدة في كل دفعة وبغرامة من ألف إلى خمسين ألف ريال كل من حاز أو أحرز مواد مخدرة بقصد الاتجار أو الترويج بمقابل أو بدون مقابل.' },
          { number: 41, title: 'عقوبة التعاطي والحيازة بقصد الاستعمال الشخصي', text: 'يعاقب بالسجن مدة لا تقل عن ستة أشهر ولا تزيد على سنتين كل من ارتكب أفعال الحيازة أو الشراء أو التعاطي بقصد التعاطي أو الاستعمال الشخصي، وتجوز معاملته بالنزول عن العقوبة للمصلحة في المرة الأولى.' },
          { number: 42, title: 'الإعفاء من العقوبة للتقدم للعلاج أو الإبلاغ', text: 'لا تقام الدعوى الجزائية على من يتقدم من تلقاء نفسه للعلاج من التعاطي، أو من بادر بإبلاغ السلطات قبل البدء في ارتكاب الجريمة أو قبل علم السلطات بها.' }
        ]
      }
    ]
  });
});

// Mount API router on both '/api' and '/' to guarantee 100% matching on Vercel, Node, and containers
app.use('/api', apiRouter);
// Guarantee unmatched /api/* endpoints return JSON 404 instead of SPA index.html (HTTP 200)
app.use('/api', (_req, res) => {
  res.status(404).json({
    success: false,
    error: 'لم يتم العثور على خدمة التحليل المطلوبة. يرجى تحديث الصفحة والمحاولة مرة أخرى.',
  });
});
app.use('/', apiRouter);

// Guarantee Express body-parser / middleware errors return clean JSON instead of HTML error pages
app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (!err) return next();
  console.error('[Server Middleware Error]:', err?.message || err);
  if (err?.type === 'entity.too.large' || err?.status === 413) {
    return res.status(413).json({
      success: false,
      error:
        'حجم الملف المرفوع يتجاوز الحد المسموح به على الخادم. يرجى تقليل حجم الملف أو لصق نص الصك مباشرة.',
    });
  }
  if (err instanceof SyntaxError && 'body' in err) {
    return res.status(400).json({
      success: false,
      error: 'تعذر قراءة بيانات الطلب المرسلة. يرجى تحديث الصفحة وإعادة المحاولة.',
    });
  }
  if (req.path.startsWith('/api')) {
    return res.status(err?.status || 500).json({
      success: false,
      error: 'حدث خطأ غير متوقع أثناء معالجة الطلب. يرجى المحاولة مرة أخرى.',
    });
  }
  return next(err);
});

// Serve Digital Asset Links for Google Play TWA verification in both dev and production
app.get('/.well-known/assetlinks.json', (_req, res) => {
  const candidates = [
    path.resolve(__dirname, 'dist', '.well-known', 'assetlinks.json'),
    path.resolve(process.cwd(), 'dist', '.well-known', 'assetlinks.json'),
    path.resolve(__dirname, 'public', '.well-known', 'assetlinks.json'),
    path.resolve(process.cwd(), 'public', '.well-known', 'assetlinks.json'),
  ];
  const existingPath = candidates.find((p) => fs.existsSync(p));
  if (existingPath) {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=300');
    return res.sendFile(existingPath);
  }
  return res.status(404).json({ error: 'assetlinks.json not found' });
});

// Serve standalone Privacy Policy page for Google Play Store listing & TWA compliance
app.get(['/privacy', '/privacy/', '/privacy.html'], (_req, res) => {
  const candidates = [
    path.resolve(__dirname, 'dist', 'privacy.html'),
    path.resolve(process.cwd(), 'dist', 'privacy.html'),
    path.resolve(__dirname, 'public', 'privacy.html'),
    path.resolve(process.cwd(), 'public', 'privacy.html'),
  ];
  const existingPath = candidates.find((p) => fs.existsSync(p));
  if (existingPath) {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=300');
    return res.sendFile(existingPath);
  }
  return res.status(404).send('Privacy policy page not found');
});

// Setup Vite middlewares in development, serve static build in production
async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer } = await import('vite');
    const vite = await createServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      plugins: [
        {
          name: 'disable-vite-client-websocket',
          enforce: 'post',
          transform(code, id) {
            if (id.includes('/vite/dist/client/client.mjs') || id.endsWith('@vite/client')) {
              const patched = code.replace(
                /const transport = normalizeModuleRunnerTransport\(\(\(\) => \{[\s\S]*?\}\)\(\)\);/,
                'const transport = normalizeModuleRunnerTransport({ connect() {}, disconnect() {}, send() {} });'
              );
              return {
                code: patched,
                map: null,
              };
            }
            return null;
          },
        },
      ],
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const localDist = path.resolve(__dirname, 'dist');
    const cwdDist = path.resolve(process.cwd(), 'dist');
    const distPath = fs.existsSync(localDist) ? localDist : cwdDist;

    app.use(express.static(distPath, { dotfiles: 'allow' }));
    app.get('*', (req, res, next) => {
      if (
        req.path.startsWith('/assets/') ||
        req.path.startsWith('/.well-known/') ||
        req.path === '/privacy' ||
        req.path === '/privacy/' ||
        req.path === '/privacy.html'
      ) {
        return next();
      }
      res.sendFile(path.resolve(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Judicial Legal Analyzer server running at http://0.0.0.0:${PORT}`);
  });
}

// Run server in non-serverless environments (AI Studio dev server, container, Node.js)
if (!process.env.VERCEL && !process.env.AWS_LAMBDA_FUNCTION_NAME) {
  startServer();
}

export default app;

import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  ExternalLink,
  FileCheck2,
  FileSearch,
  FileSignature,
  FileText,
  FileUp,
  Gavel,
  Hash,
  Landmark,
  ListChecks,
  Loader2,
  MessageSquare,
  RefreshCw,
  Scale,
  ScrollText,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Tag,
  User,
  Users,
  Wallet,
  X,
  XCircle,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { printJudicialDocument } from '../utils/wordExport';
import { tahlilSok } from '../utils/tahlilSok';
import { PostDeadlineAdvisoryCard } from './PostDeadlineAdvisoryCard';
import { LegalMemorandaStudio } from './LegalMemorandaStudio';
import { AnalysisProgressIndicator } from './AnalysisProgressIndicator';
import {
  ActiveDeedChatContext,
  LegalMemoCategoryId,
  PostDeadlineAdvisory,
  PrioritizedRecommendation,
  UserPartyRole,
} from '../types/legal';
import {
  DeadlineEvaluationResult,
  MISSING_DATA_PLACEHOLDER,
} from '../utils/saudiDeadlineChecker';
import {
  buildMemoContextFromDeedJson,
  getUserPartyRoleLabel,
} from '../utils/legalMemoTemplates';
import { normalizeHighAccuracyDeedResult } from '../utils/deedNormalization';
import {
  analyzeJudgmentDeedClient,
  expandDeedDetailsClient,
} from '../utils/geminiClientService';
import { analyzeDeedTextToStructuredResult } from '../utils/clientDeedAnalyzer';
import { useAuthSubscription } from '../context/AuthSubscriptionContext';

export interface HighAccuracyDeedAnalysis {
  صفة_المستخدم?: UserPartyRole;
  بيانات_القضية: {
    رقم_الصك: string;
    رقم_القضية: string;
    المحكمة: string;
    الدائرة: string;
    تاريخ_الصك_هجري: string;
    تاريخ_الصك_ميلادي?: string;
    تاريخ_استلام_النسخة?: string;
    نوع_القضية: string;
  };
  الاطراف: {
    المدعي: string;
    المدعى_عليه: string;
    رقم_هوية_المدعى_عليه: string;
    الجنسية: string;
  };
  الوقائع: string;
  التهمة_والمادة_النظامية: string;
  الادلة: string[];
  منطوق_الحكم_حرفيا: string;
  العقوبات: {
    السجن: string;
    الغرامة: string;
    المنع_من_السفر: string;
    المصادرة: string;
    اشياء_اخرى: string;
  };
  التكييف_الشرعي_والنظامي?: {
    طبيعة_النزاع: string;
    الاساس_الشرعي_والنظامي: string;
    المواد_المذكورة_في_الصك: string[];
  };
  تحليل_التسبيب_القضائي?: {
    سلامة_الاستدلال_بالمواد: string;
    تقييم_تقارير_الخبرة: string;
    نقاط_القوة_في_الحيثيات: string[];
    نقاط_الضعف_والثغرات: string[];
  };
  الموقف_النظامي_الراهن?: {
    الحالة: string;
    نوع_المدة: string;
    هل_تجاوز_المدة: boolean;
    ملخص_الموقف: string;
  };
  فحص_مدد_الاعتراض?: DeadlineEvaluationResult;
  ملاحظات_بعد_فوات_المدة?: PostDeadlineAdvisory;
  التوصيات_العملية_بالاولوية?: PrioritizedRecommendation[];
  هل_الحكم_نهائي: string;
  الصفة_النهائية: string;
  الاستئناف_والنقض: string;
  ملخص_الحكم_الابتدائي?: string;
  اسباب_الاستئناف_واثره?: string;
  حالة_الصيغة_التنفيذية?: string;
  نقاط_الغموض_والتباين?: string[];
  التماس_اعادة_النظر: {
    هل_يقبل_التماس: string;
    السبب: string;
    الشروط_المطلوبة: string;
  };
  تنبيهات_الدقة: string[];
  ملخص_بسيط_للمواطن: string;
}

interface SourceModalState {
  isOpen: boolean;
  sectionTitle: string;
  extractedPreview: string;
  suggestedPage: number;
}

const ACCEPTED_TYPES = ['application/pdf', 'image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
const MAX_FILE_SIZE_BYTES = 35 * 1024 * 1024; // 35 MB (يكفي لصكوك تصل إلى 20+ صفحة)

function readRawFileAsBase64(file: File): Promise<{ base64: string; mimeType: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const base64 = dataUrl.includes(';base64,') ? dataUrl.split(';base64,')[1] : dataUrl;
      let mimeType = file.type.toLowerCase();
      if (!mimeType) {
        const lower = file.name.toLowerCase();
        if (lower.endsWith('.pdf')) mimeType = 'application/pdf';
        else if (lower.endsWith('.png')) mimeType = 'image/png';
        else if (lower.endsWith('.webp')) mimeType = 'image/webp';
        else if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) mimeType = 'image/jpeg';
      }
      if (mimeType === 'image/jpg') mimeType = 'image/jpeg';
      resolve({ base64, mimeType });
    };
    reader.onerror = () => reject(new Error('تعذر قراءة الملف داخل المتصفح.'));
    reader.readAsDataURL(file);
  });
}

async function readFileAsBase64(file: File): Promise<{ base64: string; mimeType: string }> {
  const lower = file.name.toLowerCase();
  const isImage =
    file.type.toLowerCase().startsWith('image/') ||
    lower.endsWith('.jpg') ||
    lower.endsWith('.jpeg') ||
    lower.endsWith('.png') ||
    lower.endsWith('.webp');

  // Optimize large phone/scanner images (> 900KB) while keeping Arabic text crisp
  if (isImage && file.size > 900 * 1024 && typeof document !== 'undefined') {
    try {
      const objectUrl = URL.createObjectURL(file);
      try {
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
          const el = new Image();
          el.onload = () => resolve(el);
          el.onerror = () => reject(new Error('image_load_failed'));
          el.src = objectUrl;
        });

        const maxDim = 2000;
        const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
        const targetW = Math.max(1, Math.round((img.width || maxDim) * scale));
        const targetH = Math.max(1, Math.round((img.height || maxDim) * scale));

        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        try {
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, targetW, targetH);
            ctx.drawImage(img, 0, 0, targetW, targetH);
            const dataUrl = canvas.toDataURL('image/jpeg', 0.86);
            const optimizedBase64 = dataUrl.includes(';base64,') ? dataUrl.split(';base64,')[1] : '';
            if (optimizedBase64 && optimizedBase64.length > 0) {
              return { base64: optimizedBase64, mimeType: 'image/jpeg' };
            }
          }
        } finally {
          canvas.width = 0;
          canvas.height = 0;
        }
      } finally {
        URL.revokeObjectURL(objectUrl);
      }
    } catch {
      // Fall back safely to raw file reading
    }
  }

  return readRawFileAsBase64(file);
}

async function estimatePdfPageCount(file: File): Promise<number> {
  try {
    const buffer = await file.arrayBuffer();
    const text = new TextDecoder('latin1').decode(buffer);
    const pageMatches = text.match(/\/Type\s*\/Page\b(?!s)/g);
    if (pageMatches && pageMatches.length > 0) {
      return pageMatches.length;
    }
    const countMatches = [...text.matchAll(/\/Count\s+(\d+)/g)].map((m) => Number(m[1]));
    if (countMatches.length > 0) {
      return Math.max(...countMatches);
    }
  } catch {
    // Fallback gracefully
  }
  return 1;
}

function formatFullAnalysisAsText(rawResult: HighAccuracyDeedAnalysis): string {
  const result = normalizeHighAccuracyDeedResult(rawResult) as HighAccuracyDeedAnalysis;
  const c = result.بيانات_القضية;
  const p = result.الاطراف;
  const pen = result.العقوبات;
  const pet = result.التماس_اعادة_النظر;
  const qual = result.التكييف_الشرعي_والنظامي;
  const audit = result.تحليل_التسبيب_القضائي;
  const standing = result.الموقف_النظامي_الراهن;
  const adv = result.ملاحظات_بعد_فوات_المدة;
  const recs = result.التوصيات_العملية_بالاولوية || [];

  const lines: string[] = [
    'تقرير المستشار العدلي الشامل',
    `صفة المستفيد في التحليل: ${getUserPartyRoleLabel(result.صفة_المستخدم)}`,
    '================================================================================',
    '',
    'ملخص بسيط للمواطن:',
    result.ملخص_بسيط_للمواطن,
    '',
    '1. البيانات الأساسية الحرفية للصك:',
    `- رقم الصك: ${c.رقم_الصك}`,
    `- رقم القضية: ${c.رقم_القضية}`,
    `- المحكمة: ${c.المحكمة}`,
    `- الدائرة القضائية: ${c.الدائرة}`,
    `- تاريخ الصك (هجري): ${c.تاريخ_الصك_هجري}`,
    `- تاريخ الصك (ميلادي): ${c.تاريخ_الصك_ميلادي || MISSING_DATA_PLACEHOLDER}`,
    `- تاريخ استلام النسخة: ${c.تاريخ_استلام_النسخة || MISSING_DATA_PLACEHOLDER}`,
    `- نوع القضية: ${c.نوع_القضية}`,
    `- المدعي: ${p.المدعي}`,
    `- المدعى عليه: ${p.المدعى_عليه}`,
    `- رقم هوية المدعى عليه: ${p.رقم_هوية_المدعى_عليه}`,
    `- الجنسية: ${p.الجنسية}`,
    '',
    'منطوق الحكم حرفياً كما ورد في الصك:',
    result.منطوق_الحكم_حرفيا,
    '',
    '2. التكييف الشرعي والنظامي للنزاع:',
    `- طبيعة النزاع: ${qual?.طبيعة_النزاع || c.نوع_القضية}`,
    `- الأساس الشرعي والنظامي: ${qual?.الاساس_الشرعي_والنظامي || result.التهمة_والمادة_النظامية}`,
    `- المواد النظامية المذكورة في الصك: ${
      qual?.المواد_المذكورة_في_الصك?.length
        ? qual.المواد_المذكورة_في_الصك.join(' | ')
        : MISSING_DATA_PLACEHOLDER
    }`,
    '',
    'الوقائع المذكورة في الصك:',
    result.الوقائع,
    '',
    'الأدلة والقرائن الواردة في الصك:',
    ...result.الادلة.map((ev, idx) => `${idx + 1}. ${ev}`),
    '',
    '3. تحليل التسبيب القضائي ونقاط القوة والضعف في حيثيات الحكم:',
    `- سلامة الاستدلال بالمواد النظامية: ${audit?.سلامة_الاستدلال_بالمواد || MISSING_DATA_PLACEHOLDER}`,
    `- تقييم تقارير الخبرة: ${audit?.تقييم_تقارير_الخبرة || MISSING_DATA_PLACEHOLDER}`,
    '- نقاط القوة في الحيثيات:',
    ...(audit?.نقاط_القوة_في_الحيثيات?.length
      ? audit.نقاط_القوة_في_الحيثيات.map((s, i) => `  ${i + 1}. ${s}`)
      : [`  - ${MISSING_DATA_PLACEHOLDER}`]),
    '- نقاط الضعف والثغرات النظامية:',
    ...(audit?.نقاط_الضعف_والثغرات?.length
      ? audit.نقاط_الضعف_والثغرات.map((w, i) => `  ${i + 1}. ${w}`)
      : [`  - ${MISSING_DATA_PLACEHOLDER}`]),
    '',
    '4. الموقف النظامي الراهن (قابل للاعتراض / قطعي) والعقوبات:',
    `- الحالة الراهنة: ${standing?.الحالة || result.هل_الحكم_نهائي}`,
    `- نوع المدة النظامية: ${standing?.نوع_المدة || '30 يوماً (عادي)'}`,
    `- ملخص الموقف: ${standing?.ملخص_الموقف || result.الصفة_النهائية}`,
    `- الاستئناف والنقض: ${result.الاستئناف_والنقض}`,
    ...(result.ملخص_الحكم_الابتدائي && result.ملخص_الحكم_الابتدائي !== MISSING_DATA_PLACEHOLDER
      ? [`- ملخص الحكم الابتدائي: ${result.ملخص_الحكم_الابتدائي}`]
      : []),
    ...(result.اسباب_الاستئناف_واثره && result.اسباب_الاستئناف_واثره !== MISSING_DATA_PLACEHOLDER
      ? [`- أسباب الاستئناف وأثره: ${result.اسباب_الاستئناف_واثره}`]
      : []),
    ...(result.حالة_الصيغة_التنفيذية && result.حالة_الصيغة_التنفيذية !== MISSING_DATA_PLACEHOLDER
      ? [`- حالة الصيغة التنفيذية: ${result.حالة_الصيغة_التنفيذية}`]
      : []),
    `- السجن: ${pen.السجن} | الغرامة: ${pen.الغرامة} | المنع من السفر: ${pen.المنع_من_السفر} | المصادرة: ${pen.المصادرة} | أخرى: ${pen.اشياء_اخرى}`,
    ...(Array.isArray(result.نقاط_الغموض_والتباين) && result.نقاط_الغموض_والتباين.length > 0
      ? [
          '',
          'نقاط الغموض أو التباين أو الحساب المستخرجة من الصك:',
          ...result.نقاط_الغموض_والتباين.map((pt, idx) => `${idx + 1}. ${pt}`),
        ]
      : []),
    '',
  ];

  if (adv) {
    lines.push(
      '5. ملاحظات استشارية وحلول نظامية بعد فوات مدة الاعتراض (اكتساب الحكم القطعية):',
      `- سبب التفعيل: ${adv.triggerReason}`,
      `- أولاً — التماس إعادة النظر (${adv.reconsiderationPetition.statutoryReference}): ${adv.reconsiderationPetition.overallAssessment}`,
      `  قاعدة الميعاد: ${adv.reconsiderationPetition.deadlineRule}`,
      ...adv.reconsiderationPetition.sevenGroundsCheck.map(
        (g) => `  [${g.groundCode}] ${g.groundTitle} (${g.applicability}): ${g.note}`
      ),
      `- ثانياً — طلب النقض أمام المحكمة العليا (${adv.supremeCourtCassation.statutoryReference}): ${adv.supremeCourtCassation.isApplicable} — ${adv.supremeCourtCassation.conditionsAnalysis}`,
      `- ثالثاً — تصحيح / تفسير الحكم أو دعوى مستقلة (${adv.correctionOrIndependentClaim.statutoryReference}): ${adv.correctionOrIndependentClaim.applicablePath} — ${adv.correctionOrIndependentClaim.guidance}`,
      `- رابعاً — التسوية والصلح التنفيذي (${adv.enforcementSettlementPath.statutoryReference}):`,
      ...adv.enforcementSettlementPath.practicalSolutions.map((sol, i) => `  ${i + 1}. ${sol}`),
      `  تنبيه التنفيذ: ${adv.enforcementSettlementPath.riskMitigationNote}`,
      ''
    );
  } else {
    lines.push(
      '5. التماس إعادة النظر:',
      `- هل يقبل التماس: ${pet.هل_يقبل_التماس}`,
      `- السبب: ${pet.السبب}`,
      `- الشروط المطلوبة: ${pet.الشروط_المطلوبة}`,
      ''
    );
  }

  lines.push(
    '6. التوصيات العملية والخطوات الإجرائية القادمة مرتبة بالأولوية:',
    ...(recs.length > 0
      ? recs.map(
          (r, i) =>
            `${i + 1}. [أولوية ${r.priority}] ${r.stepTitle}: ${r.actionDetails} (السند: ${r.statutoryBasis})`
        )
      : ['1. مراجعة محامٍ مرخص لتدقيق الصك والمستندات قبل اتخاذ أي إجراء نظامي.']),
    '',
    'تنبيهات الدقة:',
    ...(result.تنبيهات_الدقة.length > 0
      ? result.تنبيهات_الدقة.map((w, idx) => `${idx + 1}. ${w}`)
      : ['لا توجد تناقضات مرصودة.']),
    '',
    '--------------------------------------------------------------------------------',
    'هذا تحليل ذكاء اصطناعي بدقة عالية للتوضيح فقط، وليس استشارة قانونية، ويجب مراجعة محامي للتأكد'
  );

  return lines.join('\n');
}

interface JudgmentDeedAnalyzerPageProps {
  onOpenInteractiveChat?: (context: ActiveDeedChatContext) => void;
  onActiveDeedContextChange?: (context: ActiveDeedChatContext | null) => void;
}

export const JudgmentDeedAnalyzerPage: React.FC<JudgmentDeedAnalyzerPageProps> = ({
  onOpenInteractiveChat,
  onActiveDeedContextChange,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const pdfQuickInputRef = useRef<HTMLInputElement>(null);
  const deedSessionIdRef = useRef<string>(`deed-${Date.now()}`);

  const {
    isSubscribed,
    remainingTrialAnalyses,
    openSubscriptionModal,
    checkCanAnalyzeDeed,
    checkCanUseSubscriberFeature,
    recordDeedAnalysisUsage,
    saveDeedToArchive,
    registerOnSignOutReset,
  } = useAuthSubscription();

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [fileObjectUrl, setFileObjectUrl] = useState<string | null>(null);
  const [fileMimeType, setFileMimeType] = useState<string>('');
  const [isDragging, setIsDragging] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [result, setResult] = useState<HighAccuracyDeedAnalysis | null>(null);
  const [rawExtractedDeedText, setRawExtractedDeedText] = useState<string>('');
  const [activeTab, setActiveTab] = useState<'simple' | 'legal' | 'verbatim' | 'memoranda'>('legal');
  const [preferredMemoType, setPreferredMemoType] = useState<LegalMemoCategoryId | undefined>(undefined);
  const [copied, setCopied] = useState(false);
  const [copiedVerdict, setCopiedVerdict] = useState(false);

  const [userPartyRole, setUserPartyRole] = useState<UserPartyRole>('unspecified');
  const [analyzedPartyRole, setAnalyzedPartyRole] = useState<UserPartyRole>('unspecified');
  const [analysisStageHint, setAnalysisStageHint] = useState<number>(0);

  // On-demand deep expansion states (keeps initial scan fast)
  const [isExpandingPostDeadline, setIsExpandingPostDeadline] = useState(false);
  const [isPostDeadlineExpanded, setIsPostDeadlineExpanded] = useState(false);
  const [isExpandingReasoning, setIsExpandingReasoning] = useState(false);
  const [isReasoningExpanded, setIsReasoningExpanded] = useState(false);
  const [expansionError, setExpansionError] = useState<string | null>(null);

  // Text analysis mode
  const [inputMode, setInputMode] = useState<'file' | 'text'>('file');
  const [deedTextInput, setDeedTextInput] = useState('');
  const [textAnalysisResult, setTextAnalysisResult] = useState<string | null>(null);
  const [isTextLoading, setIsTextLoading] = useState(false);

  // Source verification modal state
  const [sourceModal, setSourceModal] = useState<SourceModalState>({
    isOpen: false,
    sectionTitle: '',
    extractedPreview: '',
    suggestedPage: 1,
  });
  const [pdfPageNumber, setPdfPageNumber] = useState<number>(1);
  const [estimatedTotalPages, setEstimatedTotalPages] = useState<number>(1);
  const [imageZoom, setImageZoom] = useState<number>(100);

  // Clean up object URL on unmount or file change
  useEffect(() => {
    return () => {
      if (fileObjectUrl) {
        URL.revokeObjectURL(fileObjectUrl);
      }
    };
  }, [fileObjectUrl]);

  const validateFile = (file: File): string | null => {
    const lowerName = file.name.toLowerCase();
    const isValidExt =
      lowerName.endsWith('.pdf') ||
      lowerName.endsWith('.jpg') ||
      lowerName.endsWith('.jpeg') ||
      lowerName.endsWith('.png') ||
      lowerName.endsWith('.webp');
    const isValidMime = ACCEPTED_TYPES.includes(file.type.toLowerCase());

    if (!isValidMime && !isValidExt) {
      return 'صيغة الملف غير مدعومة. يرجى اختيار ملف PDF أو صورة (JPG / PNG / WebP) فقط.';
    }
    if (file.size > MAX_FILE_SIZE_BYTES) {
      return 'حجم الملف يتجاوز الحد المسموح به (35 ميجابايت). يرجى اختيار ملف أصغر.';
    }
    return null;
  };

  const analyzeFile = async (file: File, roleOverride?: UserPartyRole) => {
    if (!checkCanAnalyzeDeed()) {
      return;
    }
    const activeRole = roleOverride ?? userPartyRole;
    const validationError = validateFile(file);
    if (validationError) {
      setErrorMessage(validationError);
      setResult(null);
      return;
    }

    if (fileObjectUrl) {
      URL.revokeObjectURL(fileObjectUrl);
    }

    const nextObjectUrl = URL.createObjectURL(file);
    setSelectedFile(file);
    setFileObjectUrl(nextObjectUrl);
    setErrorMessage(null);
    setExpansionError(null);
    setResult(null);
    setRawExtractedDeedText('');
    setIsPostDeadlineExpanded(false);
    setIsReasoningExpanded(false);
    setAnalysisStageHint(0);
    setIsLoading(true);

    try {
      const { base64, mimeType } = await readFileAsBase64(file);
      if (!base64 || !base64.trim()) {
        throw new Error('تعذرت قراءة محتوى الملف المرفوع. يرجى التأكد من سلامة الملف وإعادة المحاولة.');
      }

      setFileMimeType(mimeType);
      if (mimeType === 'application/pdf') {
        const count = await estimatePdfPageCount(file);
        setEstimatedTotalPages(count);
      } else {
        setEstimatedTotalPages(1);
      }

      setAnalysisStageHint(1);

      const clientOutcome = await analyzeJudgmentDeedClient({
        file,
        fileBase64: base64,
        mimeType,
        fileName: file.name,
        userPartyRole: activeRole,
      });

      if (clientOutcome.totalPages && clientOutcome.totalPages > 0) {
        setEstimatedTotalPages(clientOutcome.totalPages);
      }

      const safeResult = normalizeHighAccuracyDeedResult(clientOutcome.result, {
        userPartyRole: activeRole,
      }) as HighAccuracyDeedAnalysis;
      setAnalyzedPartyRole(activeRole);
      deedSessionIdRef.current = `deed-file-${Date.now()}`;
      setRawExtractedDeedText(clientOutcome.extractedText || '');
      setResult(safeResult);
      setActiveTab('legal');
      recordDeedAnalysisUsage().catch(() => {});

      const c = safeResult.بيانات_القضية;
      const p = safeResult.الاطراف;
      const dl = safeResult.فحص_مدد_الاعتراض;
      const standing = safeResult.الموقف_النظامي_الراهن;
      const hasDeedNum =
        Boolean(c?.رقم_الصك) && c.رقم_الصك !== MISSING_DATA_PLACEHOLDER && c.رقم_الصك !== 'غير مذكور';
      saveDeedToArchive({
        sourceMode: 'file',
        title: hasDeedNum ? `صك حكم رقم ${c.رقم_الصك}` : file.name,
        fileName: file.name,
        deedNumber: c?.رقم_الصك || '',
        caseNumber: c?.رقم_القضية || '',
        courtName: c?.المحكمة || '',
        hijriDate: c?.تاريخ_الصك_هجري || '',
        plaintiff: p?.المدعي || '',
        defendant: p?.المدعى_عليه || '',
        partyRole: activeRole,
        deadlineStatus: standing?.الحالة || dl?.statusLabel || safeResult.هل_الحكم_نهائي || '',
        isFinalOrExceeded: Boolean(
          dl?.isDeadlineExceeded ||
            dl?.isFinalByText ||
            dl?.isSupremeCourtFinal ||
            standing?.هل_تجاوز_المدة
        ),
        verbatimVerdict: safeResult.منطوق_الحكم_حرفيا || '',
        summaryText: safeResult.ملخص_بسيط_للمواطن || '',
        deedFullText: formatFullAnalysisAsText(safeResult),
      }).catch(() => {});
    } catch (err: any) {
      const msg =
        err?.message || 'حدث خطأ غير متوقع أثناء تحليل صك الحكم. يرجى المحاولة مرة أخرى.';
      setErrorMessage(msg);
    } finally {
      setIsLoading(false);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) {
      analyzeFile(file);
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      analyzeFile(file);
    }
  };

  const openSourceModal = (
    sectionTitle: string,
    extractedPreview: string,
    suggestedPage = 1
  ) => {
    const resolvedPage =
      suggestedPage >= 999
        ? Math.max(1, estimatedTotalPages)
        : Math.min(Math.max(1, suggestedPage), Math.max(1, estimatedTotalPages));
    setPdfPageNumber(resolvedPage);
    setImageZoom(100);
    setSourceModal({
      isOpen: true,
      sectionTitle,
      extractedPreview,
      suggestedPage: resolvedPage,
    });
  };

  const VerifySourceButton: React.FC<{
    sectionTitle: string;
    extractedPreview: string;
    suggestedPage?: number;
  }> = ({ sectionTitle, extractedPreview, suggestedPage = 1 }) => (
    <button
      type="button"
      onClick={() => openSourceModal(sectionTitle, extractedPreview, suggestedPage)}
      disabled={!fileObjectUrl}
      className="mt-3 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800/90 hover:bg-amber-600/20 text-amber-300 hover:text-amber-200 border border-amber-600/40 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-40"
    >
      <FileSearch className="w-3.5 h-3.5" />
      <span>تحقق من المصدر</span>
    </button>
  );

  const handleCopyFull = async () => {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(formatFullAnalysisAsText(result));
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setCopied(false);
    }
  };

  const handleCopyVerdict = async () => {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(result.منطوق_الحكم_حرفيا);
      setCopiedVerdict(true);
      setTimeout(() => setCopiedVerdict(false), 2500);
    } catch {
      setCopiedVerdict(false);
    }
  };

  const handleDownloadPdf = () => {
    if (!result) return;
    const c = result.بيانات_القضية;
    const p = result.الاطراف;

    printJudicialDocument({
      title: `تحليل صك الحكم - ${c.رقم_الصك}`,
      content: formatFullAnalysisAsText(result),
      courtName: c.المحكمة || 'المحكمة المختصة',
      caseNumber: c.رقم_الصك || c.رقم_القضية || 'غير مذكورة',
      parties: `المدعي: ${p.المدعي} | المدعى عليه: ${p.المدعى_عليه}`,
      date: c.تاريخ_الصك_هجري || new Date().toLocaleDateString('ar-SA'),
      appellantName: 'تحليل صك الحكم بدقة عالية',
    });
  };

  const handleQuickPdfAnalyze = async (file: File) => {
    setInputMode('file');
    await analyzeFile(file);
  };

  const handleQuickPdfChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) {
      handleQuickPdfAnalyze(file);
    }
  };

  const handleRunTextTahlil = async (roleOverride?: UserPartyRole) => {
    if (!deedTextInput.trim()) return;
    if (!checkCanAnalyzeDeed()) return;
    const activeRole = roleOverride ?? userPartyRole;
    setIsTextLoading(true);
    setErrorMessage(null);
    setTextAnalysisResult(null);
    try {
      const output = await tahlilSok(deedTextInput, activeRole);
      if (output.startsWith('❌ خطأ:')) {
        setErrorMessage(output.replace(/^❌\s*خطأ:\s*/, ''));
      } else {
        setAnalyzedPartyRole(activeRole);
        deedSessionIdRef.current = `deed-text-${Date.now()}`;
        setTextAnalysisResult(output);
        recordDeedAnalysisUsage().catch(() => {});

        const deedNumMatch = deedTextInput.match(/رقم\s*الصك\s*[:：]?\s*([0-9٠-٩\/-]+)/);
        const caseNumMatch = deedTextInput.match(/رقم\s*القضية\s*[:：]?\s*([0-9٠-٩\/-]+)/);
        const extractedDeedNum = deedNumMatch?.[1] || '';
        saveDeedToArchive({
          sourceMode: 'text',
          title: extractedDeedNum ? `صك حكم رقم ${extractedDeedNum}` : 'تحليل نص صك حكم',
          fileName: '',
          deedNumber: extractedDeedNum,
          caseNumber: caseNumMatch?.[1] || '',
          courtName: '',
          hijriDate: '',
          plaintiff: '',
          defendant: '',
          partyRole: activeRole,
          deadlineStatus: '',
          isFinalOrExceeded: false,
          verbatimVerdict: '',
          summaryText: output.slice(0, 3500),
          deedFullText: deedTextInput,
        }).catch(() => {});
      }
    } catch {
      setErrorMessage('حدث خطأ أثناء تحليل النص المدخل. يرجى المحاولة مرة أخرى.');
    } finally {
      setIsTextLoading(false);
    }
  };

  const handleExpandPostDeadline = async () => {
    if (!result || isExpandingPostDeadline) return;
    setIsExpandingPostDeadline(true);
    setExpansionError(null);
    try {
      const expanded = await expandDeedDetailsClient({
        deedResult: result,
        mode: 'post_deadline_deep',
        userPartyRole: analyzedPartyRole,
      });

      if (expanded.ملاحظات_بعد_فوات_المدة) {
        setResult((prev) =>
          prev
            ? {
                ...prev,
                ملاحظات_بعد_فوات_المدة: expanded.ملاحظات_بعد_فوات_المدة!,
              }
            : prev
        );
        setIsPostDeadlineExpanded(true);
      }
    } catch (err: any) {
      setExpansionError(
        err?.message || 'تعذر إجراء الفحص التفصيلي حالياً. يرجى المحاولة مرة أخرى.'
      );
    } finally {
      setIsExpandingPostDeadline(false);
    }
  };

  const handleExpandReasoning = async () => {
    if (!result || isExpandingReasoning) return;
    setIsExpandingReasoning(true);
    setExpansionError(null);
    try {
      const expanded = await expandDeedDetailsClient({
        deedResult: result,
        mode: 'reasoning_deep',
        userPartyRole: analyzedPartyRole,
      });

      const nextReasoning = expanded.تحليل_التسبيب_القضائي;
      const nextRecs = expanded.التوصيات_العملية_بالاولوية;

      if (nextReasoning) {
        setResult((prev) =>
          prev
            ? {
                ...prev,
                تحليل_التسبيب_القضائي: nextReasoning,
                التوصيات_العملية_بالاولوية:
                  Array.isArray(nextRecs) && nextRecs.length > 0
                    ? nextRecs
                    : prev.التوصيات_العملية_بالاولوية,
              }
            : prev
        );
        setIsReasoningExpanded(true);
      }
    } catch (err: any) {
      setExpansionError(
        err?.message || 'تعذر توسيع تحليل التسبيب حالياً. يرجى المحاولة مرة أخرى.'
      );
    } finally {
      setIsExpandingReasoning(false);
    }
  };

  const handleReset = () => {
    if (fileObjectUrl) {
      URL.revokeObjectURL(fileObjectUrl);
    }
    setSelectedFile(null);
    setFileObjectUrl(null);
    setFileMimeType('');
    setResult(null);
    setRawExtractedDeedText('');
    setTextAnalysisResult(null);
    setErrorMessage(null);
    setExpansionError(null);
    setIsPostDeadlineExpanded(false);
    setIsReasoningExpanded(false);
    setAnalysisStageHint(0);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
    if (pdfQuickInputRef.current) {
      pdfQuickInputRef.current.value = '';
    }
  };

  // Immediately clear visible private deed & text data when the subscriber signs out
  useEffect(() => {
    return registerOnSignOutReset(() => {
      setSelectedFile(null);
      setFileObjectUrl(null);
      setFileMimeType('');
      setDeedTextInput('');
      setResult(null);
      setRawExtractedDeedText('');
      setTextAnalysisResult(null);
      setErrorMessage(null);
      setExpansionError(null);
      setIsPostDeadlineExpanded(false);
      setIsReasoningExpanded(false);
      setAnalysisStageHint(0);
    });
  }, [registerOnSignOutReset]);

  const buildCurrentChatContext = (): ActiveDeedChatContext | null => {
    if (result) {
      const c = result.بيانات_القضية;
      const p = result.الاطراف;
      const dl = result.فحص_مدد_الاعتراض;
      const standing = result.الموقف_النظامي_الراهن;
      const isFinalOrExceeded = Boolean(
        dl?.isDeadlineExceeded ||
          dl?.isFinalByText ||
          dl?.isSupremeCourtFinal ||
          standing?.هل_تجاوز_المدة
      );
      const formattedSummary = formatFullAnalysisAsText(result);
      const combinedDeedText = rawExtractedDeedText.trim()
        ? `${rawExtractedDeedText.trim()}\n\n=== ملخص التحليل البنيوي المستخرج ===\n${formattedSummary}`
        : formattedSummary;
      return {
        id: deedSessionIdRef.current,
        sourceMode: 'file',
        fileName: selectedFile?.name,
        deedNumber: c.رقم_الصك,
        caseNumber: c.رقم_القضية,
        courtName: c.المحكمة,
        circuitName: c.الدائرة,
        caseType: c.نوع_القضية,
        hijriDate: c.تاريخ_الصك_هجري,
        plaintiff: p.المدعي,
        defendant: p.المدعى_عليه,
        verbatimVerdict: result.منطوق_الحكم_حرفيا,
        deadlineStatusLabel: standing?.الحالة || dl?.statusLabel || result.هل_الحكم_نهائي,
        isFinalOrDeadlineExceeded: isFinalOrExceeded,
        userPartyRole: userPartyRole,
        deedFullText: combinedDeedText,
        structuredAnalysis: result,
        textAnalysisSummary: null,
      };
    }

    if (textAnalysisResult) {
      const parsedTextDeed = analyzeDeedTextToStructuredResult(deedTextInput, {
        userPartyRole,
      }) as HighAccuracyDeedAnalysis;
      const c = parsedTextDeed.بيانات_القضية;
      const p = parsedTextDeed.الاطراف;
      const dl = parsedTextDeed.فحص_مدد_الاعتراض;
      const standing = parsedTextDeed.الموقف_النظامي_الراهن;
      const isFinalOrExceeded = Boolean(
        dl?.isDeadlineExceeded ||
          dl?.isFinalByText ||
          dl?.isSupremeCourtFinal ||
          standing?.هل_تجاوز_المدة
      );
      return {
        id: deedSessionIdRef.current,
        sourceMode: 'text',
        deedNumber: c?.رقم_الصك,
        caseNumber: c?.رقم_القضية,
        courtName: c?.المحكمة,
        circuitName: c?.الدائرة,
        caseType: c?.نوع_القضية,
        hijriDate: c?.تاريخ_الصك_هجري,
        plaintiff: p?.المدعي,
        defendant: p?.المدعى_عليه,
        verbatimVerdict: parsedTextDeed.منطوق_الحكم_حرفيا,
        deadlineStatusLabel: standing?.الحالة || dl?.statusLabel || parsedTextDeed.هل_الحكم_نهائي,
        isFinalOrDeadlineExceeded: isFinalOrExceeded,
        userPartyRole: userPartyRole,
        deedFullText: deedTextInput,
        structuredAnalysis: parsedTextDeed,
        textAnalysisSummary: textAnalysisResult,
      };
    }

    return null;
  };

  useEffect(() => {
    if (!onActiveDeedContextChange) return;
    onActiveDeedContextChange(buildCurrentChatContext());
  }, [result, rawExtractedDeedText, textAnalysisResult, userPartyRole, analyzedPartyRole]);

  const handleOpenDeedConsultation = () => {
    if (!checkCanUseSubscriberFeature('المحادثة والاستشارة المباشرة')) {
      return;
    }
    const ctx = buildCurrentChatContext();
    if (ctx && onOpenInteractiveChat) {
      onOpenInteractiveChat(ctx);
    }
  };

  const isPdfFile = fileMimeType === 'application/pdf' || selectedFile?.name.toLowerCase().endsWith('.pdf');

  return (
    <div className="space-y-6 max-w-full overflow-x-hidden" dir="rtl">
      {/* Page Hero Banner */}
      <div className="bg-gradient-to-br from-slate-900 via-slate-900 to-emerald-950/50 border border-emerald-800/40 rounded-2xl p-5 sm:p-6 shadow-xl">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-2">
            <h2 className="text-xl sm:text-2xl font-extrabold text-white flex items-center gap-2.5">
              <Gavel className="w-6 h-6 text-amber-400 shrink-0" />
              <span>تحليل صك الحكم</span>
            </h2>
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed max-w-2xl">
              ارفع ملف PDF أو صورة لصك الحكم، أو الصق نص الصك للحصول على تحليل نظامي دقيق وفحص مدد الاعتراض وتقرير استشاري متكامل.
            </p>
          </div>

          <div className="shrink-0 bg-slate-950/70 border border-slate-800 rounded-xl px-4 py-3 text-xs text-slate-300 space-y-1 max-w-xs">
            <div className="font-bold text-emerald-400 flex items-center gap-1.5">
              <FileCheck2 className="w-4 h-4" />
              <span>الالتزام الحرفي بنص الصك</span>
            </div>
            <p className="text-[11px] text-slate-400 leading-relaxed">
              لا إضافة ولا تحريف؛ أي معلومة غير واردة تُكتب كما هي:{' '}
              <span className="text-amber-300 font-semibold">(غير مذكور في نص الصك المرفق)</span>.
            </p>
          </div>
        </div>
      </div>

      {/* User Party Role Selector (Direct Question before Analysis) */}
      {!isLoading && !isTextLoading && !result && !textAnalysisResult && (
        <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4 sm:p-5 space-y-3 shadow-lg">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5">
            <h3 className="text-sm sm:text-base font-extrabold text-white flex items-center gap-2">
              <Users className="w-4 h-4 text-amber-400 shrink-0" />
              <span>هل أنت المدّعي أم المدّعى عليه؟</span>
            </h3>
            <span className="text-[11px] text-slate-400">
              يُوجَّه التحليل والتوصيات وصياغة المذكرات بما يخدم موقفك النظامي وفق وقائع الصك فقط
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {[
              {
                id: 'plaintiff' as UserPartyRole,
                label: 'المدّعي',
                hint: 'توجيه التحليل والمذكرات لمصلحة المدّعي',
              },
              {
                id: 'defendant' as UserPartyRole,
                label: 'المدّعى عليه',
                hint: 'توجيه التحليل والمذكرات لمصلحة المدّعى عليه',
              },
              {
                id: 'unspecified' as UserPartyRole,
                label: 'غير محدد (اختياري)',
                hint: 'تحليل عام متوازن للطرفين',
              },
            ].map((option) => {
              const isSelected = userPartyRole === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => setUserPartyRole(option.id)}
                  className={`text-right px-4 py-3 rounded-xl border transition-all cursor-pointer flex items-center justify-between gap-2 ${
                    isSelected
                      ? 'bg-emerald-950/60 border-emerald-500 text-white shadow-md shadow-emerald-950/40 ring-1 ring-emerald-400/40'
                      : 'bg-slate-950/75 border-slate-800 text-slate-300 hover:border-slate-600 hover:text-white'
                  }`}
                >
                  <div className="space-y-0.5">
                    <div className="text-xs sm:text-sm font-bold">{option.label}</div>
                    <div className="text-[11px] text-slate-400">{option.hint}</div>
                  </div>
                  {isSelected && (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Input Mode Switcher */}
      {!isLoading && !isTextLoading && !result && !textAnalysisResult && (
        <div className="flex items-center gap-2.5 flex-wrap">
          <button
            type="button"
            onClick={() => {
              setInputMode('file');
              setErrorMessage(null);
            }}
            className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition-all cursor-pointer ${
              inputMode === 'file'
                ? 'bg-blue-600 text-white shadow-md shadow-blue-950/50 border border-blue-400/60'
                : 'bg-slate-900 text-slate-300 hover:text-white border border-blue-800/40 hover:border-blue-600/60'
            }`}
          >
            <FileUp className="w-4 h-4 text-blue-200" />
            <span>رفع ملف أو صورة</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setInputMode('text');
              setErrorMessage(null);
            }}
            className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition-all cursor-pointer ${
              inputMode === 'text'
                ? 'bg-emerald-700 text-white shadow-md shadow-emerald-950/50 border border-emerald-400/60'
                : 'bg-slate-900 text-slate-300 hover:text-white border border-emerald-800/40 hover:border-emerald-600/60'
            }`}
          >
            <FileText className="w-4 h-4 text-emerald-200" />
            <span>لصق نص الصك</span>
          </button>
        </div>
      )}

      {/* File Upload Dropzone */}
      {inputMode === 'file' && !isLoading && !result && !textAnalysisResult && (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          className={`rounded-2xl border-2 border-dashed p-8 sm:p-10 text-center transition-all ${
            isDragging
              ? 'border-blue-400 bg-blue-950/30'
              : 'border-blue-700/60 bg-slate-900/70 hover:border-blue-500 hover:bg-slate-900'
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp"
            onChange={handleFileChange}
            className="hidden"
          />

          <div className="mx-auto w-14 h-14 rounded-2xl bg-blue-500/15 border border-blue-500/35 flex items-center justify-center text-blue-300 mb-4">
            <FileUp className="w-7 h-7" />
          </div>

          <h3 className="text-base sm:text-lg font-bold text-white mb-1.5">
            اسحب ملف صك الحكم أو صورته هنا
          </h3>
          <p className="text-xs sm:text-sm text-slate-400 mb-6">
            يدعم ملفات PDF الإلكترونية أو المصورة، وصور JPG وPNG وWebP.
          </p>

          <button
            type="button"
            onClick={() => {
              if (!checkCanAnalyzeDeed()) return;
              fileInputRef.current?.click();
            }}
            className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-gradient-to-r from-blue-700 to-blue-600 hover:from-blue-600 hover:to-blue-500 text-white text-sm font-bold shadow-lg shadow-blue-950/50 transition-all cursor-pointer"
          >
            <FileUp className="w-4 h-4" />
            <span>اختيار ملف أو صورة</span>
          </button>
        </div>
      )}

      {/* Text Paste Card */}
      {inputMode === 'text' && !isLoading && !isTextLoading && !result && !textAnalysisResult && (
        <div className="bg-slate-900 border border-emerald-800/50 rounded-2xl p-4 sm:p-6 space-y-4 shadow-xl">
          <input
            ref={pdfQuickInputRef}
            type="file"
            accept=".pdf,application/pdf"
            onChange={handleQuickPdfChange}
            className="hidden"
          />

          <div className="space-y-1">
            <h3 className="text-base font-bold text-white flex items-center gap-2">
              <FileText className="w-5 h-5 text-emerald-400 shrink-0" />
              <span>لصق نص الصك</span>
            </h3>
            <p className="text-xs text-slate-400 leading-relaxed">
              الصق نص صك الحكم أو محضر الضبط المنسوخ لتحليله مباشرة، أو ارفع ملف PDF.
            </p>
          </div>

          <textarea
            value={deedTextInput}
            onChange={(e) => setDeedTextInput(e.target.value)}
            rows={8}
            placeholder="الصق هنا نص صك الحكم أو محضر الضبط..."
            className="w-full rounded-xl bg-slate-950 border border-slate-700 focus:border-emerald-500 focus:outline-none p-4 text-xs sm:text-sm text-slate-100 leading-relaxed resize-y"
          />

          <div className="flex items-center justify-between flex-wrap gap-3">
            <button
              type="button"
              onClick={() => {
                if (!checkCanAnalyzeDeed()) return;
                pdfQuickInputRef.current?.click();
              }}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-700 hover:bg-blue-600 text-white text-xs sm:text-sm font-bold shadow-md transition-colors cursor-pointer"
            >
              <FileUp className="w-4 h-4 text-blue-200" />
              <span>رفع ملف PDF</span>
            </button>

            <button
              type="button"
              onClick={() => handleRunTextTahlil()}
              disabled={!deedTextInput.trim()}
              className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-600 disabled:opacity-40 text-white text-xs sm:text-sm font-bold shadow-md transition-colors cursor-pointer"
            >
              <Sparkles className="w-4 h-4 text-amber-300" />
              <span>تحليل النص</span>
            </button>
          </div>
        </div>
      )}

      {/* Active Progress Indicator for Text Mode */}
      {isTextLoading && (
        <AnalysisProgressIndicator
          mode="text"
          partyRoleLabel={getUserPartyRoleLabel(userPartyRole)}
          stageHint={1}
        />
      )}

      {/* Text Analysis Result Display */}
      {!isTextLoading && textAnalysisResult && (
        <div className="bg-slate-900 border border-emerald-800/50 rounded-2xl p-6 space-y-4 shadow-xl">
          <div className="flex items-center justify-between flex-wrap gap-3 border-b border-slate-800 pb-3">
            <div className="flex items-center gap-2.5 flex-wrap">
              <div className="flex items-center gap-2 text-emerald-400 font-bold text-base">
                <FileCheck2 className="w-5 h-5" />
                <span>نتيجة التحليل القضائي</span>
              </div>
              <span className="px-2.5 py-1 rounded-lg bg-slate-950 border border-emerald-700/50 text-xs font-bold text-amber-300">
                الصفة: {getUserPartyRoleLabel(analyzedPartyRole)}
              </span>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              {onOpenInteractiveChat && (
                <button
                  type="button"
                  onClick={handleOpenDeedConsultation}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-gradient-to-r from-emerald-700 to-amber-700 hover:from-emerald-600 hover:to-amber-600 text-xs font-bold text-white border border-amber-400/50 shadow-md transition-all cursor-pointer"
                >
                  <MessageSquare className="w-3.5 h-3.5 text-amber-200" />
                  <span>استشارة تفاعلية حول هذا الصك</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard
                    .writeText(textAnalysisResult)
                    .then(() => {
                      setCopied(true);
                      setTimeout(() => setCopied(false), 2500);
                    })
                    .catch(() => {});
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-bold text-slate-200 border border-slate-700 cursor-pointer"
              >
                {copied ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                    <span className="text-emerald-300">تم النسخ</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5 text-amber-300" />
                    <span>نسخ النتيجة</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={handleReset}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-950/80 hover:bg-emerald-900 text-xs font-bold text-emerald-200 border border-emerald-800 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>تحليل جديد</span>
              </button>
            </div>
          </div>
          <div className="text-xs sm:text-sm text-slate-100 leading-loose whitespace-pre-line bg-slate-950/70 border border-slate-800 rounded-xl p-5">
            {textAnalysisResult}
          </div>

          {!isSubscribed && remainingTrialAnalyses === 0 && (
            <div className="p-4 rounded-xl bg-gradient-to-l from-amber-950/40 via-slate-950 to-emerald-950/40 border border-amber-500/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="text-xs text-amber-100 leading-relaxed">
                <strong className="text-amber-300 block mb-0.5">
                  انتهت تجربتك المجانية الواحدة في قسم «تحليل صك الحكم»
                </strong>
                اشترك الآن في الباقة الشهرية (180 ريال / شهرياً) أو الباقة السنوية (460 ريال / سنوياً — توفير 79%) لتحليل صكوك غير محدودة وفتح صياغة المذكرات والاستشارة المباشرة وحفظ أرشيفك الخاص.
              </div>
              <button
                type="button"
                onClick={() => openSubscriptionModal()}
                className="px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-xs shrink-0 transition-colors cursor-pointer"
              >
                عرض باقات الاشتراك
              </button>
            </div>
          )}
        </div>
      )}

      {/* Active Progress Indicator for File Mode */}
      {isLoading && (
        <AnalysisProgressIndicator
          mode="file"
          fileName={selectedFile?.name}
          partyRoleLabel={getUserPartyRoleLabel(userPartyRole)}
          stageHint={analysisStageHint}
        />
      )}

      {/* Error Screen */}
      {!isLoading && errorMessage && (
        <div className="bg-rose-950/35 border border-rose-800/70 rounded-2xl p-6 sm:p-8 text-center space-y-4 shadow-xl">
          <div className="mx-auto w-14 h-14 rounded-full bg-rose-500/15 border border-rose-500/40 flex items-center justify-center text-rose-400">
            <XCircle className="w-7 h-7" />
          </div>
          <div className="space-y-1.5">
            <h3 className="text-lg font-bold text-rose-200">تعذر إتمام تحليل صك الحكم</h3>
            <p className="text-xs sm:text-sm text-rose-300/90 max-w-xl mx-auto leading-relaxed">
              {errorMessage}
            </p>
          </div>
          <div className="flex items-center justify-center gap-3 flex-wrap pt-2">
            {selectedFile && (
              <button
                type="button"
                onClick={() => analyzeFile(selectedFile)}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-rose-700 hover:bg-rose-600 text-white text-xs sm:text-sm font-bold transition-colors cursor-pointer"
              >
                <RefreshCw className="w-4 h-4" />
                <span>إعادة المحاولة</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs sm:text-sm font-semibold border border-slate-700 transition-colors cursor-pointer"
            >
              <FileUp className="w-4 h-4" />
              <span>رفع ملف آخر</span>
            </button>
          </div>
        </div>
      )}

      {/* Results View (3 Tabs) */}
      {!isLoading && result && (
        <div className="space-y-6">
          {!isSubscribed && remainingTrialAnalyses === 0 && (
            <div className="p-4 rounded-2xl bg-gradient-to-l from-amber-950/40 via-slate-900 to-emerald-950/40 border border-amber-500/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-lg">
              <div className="text-xs text-amber-100 leading-relaxed">
                <strong className="text-amber-300 block mb-0.5">
                  استهلكت تجربتك المجانية الواحدة في قسم «تحليل صك الحكم»
                </strong>
                للمتابعة بتحليل صكوك إضافية وفتح صياغة المذكرات والاستشارة المباشرة وحفظ الأرشيف، اختر الباقة الشهرية (180 ريال / شهرياً) أو الباقة السنوية (460 ريال / سنوياً — توفير 79%).
              </div>
              <button
                type="button"
                onClick={() => openSubscriptionModal()}
                className="px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-xs shrink-0 transition-colors cursor-pointer"
              >
                اشترك الآن
              </button>
            </div>
          )}

          {/* Top Action Toolbar */}
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-lg">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
                <FileCheck2 className="w-5 h-5" />
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-sm sm:text-base font-bold text-white">
                    صك رقم: {result.بيانات_القضية.رقم_الصك}
                  </h3>
                  <span className="px-2.5 py-0.5 rounded-lg bg-emerald-950/80 border border-emerald-700/50 text-[11px] font-bold text-amber-300">
                    {analyzedPartyRole === 'unspecified'
                      ? 'تحليل عام (غير محدد)'
                      : `موجّه لصالح: ${getUserPartyRoleLabel(analyzedPartyRole)}`}
                  </span>
                </div>
                {selectedFile && (
                  <p className="text-[11px] text-slate-400">{selectedFile.name}</p>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              {/* Quick Party Role Switcher in Results */}
              <div className="inline-flex items-center gap-1 bg-slate-950 border border-slate-800 rounded-xl p-1">
                {(
                  [
                    { id: 'plaintiff', label: 'المدّعي' },
                    { id: 'defendant', label: 'المدّعى عليه' },
                    { id: 'unspecified', label: 'غير محدد' },
                  ] as Array<{ id: UserPartyRole; label: string }>
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setUserPartyRole(item.id)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                      userPartyRole === item.id
                        ? 'bg-emerald-700 text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
                {selectedFile && userPartyRole !== analyzedPartyRole && (
                  <button
                    type="button"
                    onClick={() => analyzeFile(selectedFile, userPartyRole)}
                    className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-[11px] font-bold transition-colors cursor-pointer mr-1"
                  >
                    تحديث التحليل
                  </button>
                )}
              </div>

              {onOpenInteractiveChat && (
                <button
                  type="button"
                  onClick={handleOpenDeedConsultation}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-700 to-amber-700 hover:from-emerald-600 hover:to-amber-600 text-white text-xs font-bold border border-amber-400/50 shadow-md transition-all cursor-pointer"
                >
                  <MessageSquare className="w-4 h-4 text-amber-200" />
                  <span>استشارة تفاعلية حول هذا الصك</span>
                </button>
              )}

              <button
                type="button"
                onClick={() =>
                  openSourceModal('مستند صك الحكم الأصلي', `ملف: ${selectedFile?.name || 'الصك'}`, 1)
                }
                disabled={!fileObjectUrl}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-amber-300 text-xs font-bold border border-amber-700/40 transition-colors cursor-pointer"
              >
                <FileSearch className="w-4 h-4" />
                <span>عرض الصك الأصلي</span>
              </button>

              <button
                type="button"
                onClick={handleCopyFull}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-bold border border-slate-700 transition-colors cursor-pointer"
              >
                {copied ? (
                  <>
                    <Check className="w-4 h-4 text-emerald-400" />
                    <span className="text-emerald-300">تم النسخ</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-4 h-4 text-amber-300" />
                    <span>نسخ التحليل</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={handleDownloadPdf}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold shadow-md transition-colors cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>تحميل PDF للتحليل</span>
              </button>

              <button
                type="button"
                onClick={handleReset}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-950/80 hover:bg-emerald-900 text-emerald-200 text-xs font-semibold border border-emerald-800 transition-colors cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>تحليل صك جديد</span>
              </button>
            </div>
          </div>

          {/* Accuracy Alerts Banner (Always visible if contradictions or missing items exist) */}
          {result.تنبيهات_الدقة && result.تنبيهات_الدقة.length > 0 && (
            <div className="bg-amber-950/35 border border-amber-600/60 rounded-2xl p-5 space-y-2.5 shadow-md">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div className="flex items-center gap-2 text-amber-300 font-bold text-sm">
                  <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0" />
                  <span>تنبيهات الدقة وملاحظات التطابق في الصك</span>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    openSourceModal(
                      'التحقق من تنبيهات الدقة',
                      result.تنبيهات_الدقة.join('\n• '),
                      1
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-200 border border-amber-500/40 text-xs font-semibold cursor-pointer"
                >
                  <FileSearch className="w-3.5 h-3.5" />
                  <span>تحقق من المصدر</span>
                </button>
              </div>
              <ul className="list-disc list-inside space-y-1 text-xs sm:text-sm text-amber-100/90 leading-relaxed">
                {result.تنبيهات_الدقة.map((note, idx) => (
                  <li key={idx}>{note}</li>
                ))}
              </ul>
            </div>
          )}

          {/* Current Legal Standing & Automatic Deadline Status Banner */}
          {(() => {
            const dl = result.فحص_مدد_الاعتراض;
            const standing = result.الموقف_النظامي_الراهن;
            const isFinalOrExceeded = Boolean(
              dl?.isDeadlineExceeded ||
                dl?.isFinalByText ||
                dl?.isSupremeCourtFinal ||
                standing?.هل_تجاوز_المدة
            );
            const showIndependentAdvisory = Boolean(
              result.ملاحظات_بعد_فوات_المدة &&
                (result.ملاحظات_بعد_فوات_المدة.isTriggered ||
                  dl?.shouldShowPostDeadlineAdvisory ||
                  isFinalOrExceeded)
            );
            return (
              <div className="space-y-4">
                <div
                  className={`rounded-2xl p-4 sm:p-5 border flex flex-col lg:flex-row lg:items-center justify-between gap-4 shadow-lg ${
                    isFinalOrExceeded
                      ? 'bg-rose-950/35 border-rose-700/60'
                      : 'bg-emerald-950/30 border-emerald-700/50'
                  }`}
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-extrabold border ${
                          isFinalOrExceeded
                            ? 'bg-rose-500/20 text-rose-200 border-rose-500/40'
                            : 'bg-emerald-500/20 text-emerald-200 border-emerald-500/40'
                        }`}
                      >
                        {isFinalOrExceeded ? (
                          <ShieldAlert className="w-3.5 h-3.5 text-rose-300" />
                        ) : (
                          <ShieldCheck className="w-3.5 h-3.5 text-emerald-300" />
                        )}
                        <span>
                          الموقف النظامي الراهن:{' '}
                          {standing?.الحالة || dl?.statusLabel || result.هل_الحكم_نهائي}
                        </span>
                      </span>

                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-900/90 border border-slate-700 text-[11px] font-semibold text-amber-300">
                        <Clock className="w-3.5 h-3.5" />
                        <span>
                          {standing?.نوع_المدة ||
                            (dl?.isUrgent ? '10 أيام (قضية مستعجلة)' : '30 يوماً (قضية عادية)')}
                        </span>
                      </span>
                    </div>

                    <p className="text-xs sm:text-sm text-slate-200 leading-relaxed">
                      {dl?.statusDetail || standing?.ملخص_الموقف || result.الصفة_النهائية}
                    </p>
                  </div>

                  {dl && (
                    <div className="flex items-center gap-3 shrink-0 flex-wrap text-xs">
                      <div className="bg-slate-950/80 border border-slate-800 rounded-xl px-3.5 py-2">
                        <div className="text-[10px] text-slate-400">تاريخ الصك الهجري</div>
                        <div className="font-bold text-white">
                          {result.بيانات_القضية.تاريخ_الصك_هجري}
                        </div>
                      </div>
                      <div className="bg-slate-950/80 border border-slate-800 rounded-xl px-3.5 py-2">
                        <div className="text-[10px] text-slate-400">المقارنة مع تاريخ اليوم</div>
                        <div className="font-bold text-amber-300 font-mono">{dl.todayGregorian}</div>
                      </div>
                      {dl.daysElapsed !== null && (
                        <div className="bg-slate-950/80 border border-slate-800 rounded-xl px-3.5 py-2">
                          <div className="text-[10px] text-slate-400">المدة المنقضية</div>
                          <div
                            className={`font-extrabold ${
                              isFinalOrExceeded ? 'text-rose-300' : 'text-emerald-300'
                            }`}
                          >
                            {Math.max(0, dl.daysElapsed)} يوماً
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {expansionError && (
                  <div className="bg-rose-950/40 border border-rose-700/50 rounded-xl px-4 py-3 text-xs sm:text-sm text-rose-200 flex items-center justify-between gap-3">
                    <span>{expansionError}</span>
                    <button
                      type="button"
                      onClick={() => setExpansionError(null)}
                      className="text-rose-300 hover:text-white cursor-pointer"
                      aria-label="إغلاق التنبيه"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                )}

                {/* Independent Prominent Post-Deadline Advisory Panel (Auto-shown when > 30/10 days, final, or procedural defects) */}
                {showIndependentAdvisory && result.ملاحظات_بعد_فوات_المدة && (
                  <PostDeadlineAdvisoryCard
                    advisory={result.ملاحظات_بعد_فوات_المدة}
                    deadlineCheck={result.فحص_مدد_الاعتراض}
                    onOpenDrafting={(memoTypeId) => {
                      if (!checkCanUseSubscriberFeature('صياغة المذكرات واللوائح')) return;
                      setPreferredMemoType(memoTypeId);
                      setActiveTab('memoranda');
                    }}
                    onRequestDeepAudit={handleExpandPostDeadline}
                    isDeepAuditing={isExpandingPostDeadline}
                    isDeepAudited={isPostDeadlineExpanded}
                    deedDateLabel={
                      result.بيانات_القضية.تاريخ_الصك_هجري !== MISSING_DATA_PLACEHOLDER
                        ? `${result.بيانات_القضية.تاريخ_الصك_هجري}${
                            result.بيانات_القضية.تاريخ_الصك_ميلادي &&
                            result.بيانات_القضية.تاريخ_الصك_ميلادي !== MISSING_DATA_PLACEHOLDER
                              ? ` (${result.بيانات_القضية.تاريخ_الصك_ميلادي})`
                              : ''
                          }`
                        : result.بيانات_القضية.تاريخ_الصك_ميلادي || MISSING_DATA_PLACEHOLDER
                    }
                  />
                )}
              </div>
            );
          })()}

          {/* 3 Results Navigation Tabs */}
          <div className="flex items-center gap-2 border-b border-slate-800 pb-3 overflow-x-auto no-scrollbar">
            <button
              type="button"
              onClick={() => setActiveTab('legal')}
              className={`flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition-all whitespace-nowrap cursor-pointer ${
                activeTab === 'legal'
                  ? 'bg-emerald-700 text-white shadow-md border border-emerald-500/50'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
              }`}
            >
              <Scale className="w-4 h-4 text-emerald-300" />
              <span>1. تقرير المستشار الشامل المتكامل (6 أقسام)</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('simple')}
              className={`flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition-all whitespace-nowrap cursor-pointer ${
                activeTab === 'simple'
                  ? 'bg-emerald-700 text-white shadow-md border border-emerald-500/50'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
              }`}
            >
              <User className="w-4 h-4 text-amber-300" />
              <span>2. ملخص بسيط للمواطن</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('verbatim')}
              className={`flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition-all whitespace-nowrap cursor-pointer ${
                activeTab === 'verbatim'
                  ? 'bg-amber-600 text-white shadow-md border border-amber-400/50'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
              }`}
            >
              <ScrollText className="w-4 h-4 text-amber-200" />
              <span>3. منطوق الحكم حرفياً</span>
            </button>

            <button
              type="button"
              onClick={() => {
                if (!checkCanUseSubscriberFeature('صياغة المذكرات واللوائح')) return;
                setActiveTab('memoranda');
              }}
              className={`flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition-all whitespace-nowrap cursor-pointer ${
                activeTab === 'memoranda'
                  ? 'bg-gradient-to-r from-emerald-700 to-amber-700 text-white shadow-md border border-amber-400/60'
                  : 'bg-emerald-950/40 text-amber-200 hover:text-white border border-amber-500/30 hover:bg-emerald-900/50'
              }`}
            >
              <FileSignature className="w-4 h-4 text-amber-300" />
              <span>4. صياغة المذكرات واللوائح</span>
              {(result.فحص_مدد_الاعتراض?.isDeadlineExceeded ||
                result.فحص_مدد_الاعتراض?.isFinalByText ||
                result.الموقف_النظامي_الراهن?.هل_تجاوز_المدة) && (
                <span className="text-[10px] bg-rose-500/25 text-rose-200 border border-rose-400/50 px-1.5 py-0.5 rounded font-extrabold">
                  التماس إعادة نظر
                </span>
              )}
            </button>
          </div>

          {/* TAB 1: ملخص بسيط للمواطن */}
          {activeTab === 'simple' && (
            <div className="space-y-5">
              <div className="bg-gradient-to-br from-slate-900 to-emerald-950/40 border border-emerald-700/50 rounded-2xl p-6 shadow-lg space-y-3">
                <div className="flex items-center gap-2 text-emerald-300 text-base font-bold">
                  <CheckCircle2 className="w-5 h-5 text-emerald-400" />
                  <span>خلاصة الحكم بالعامية السعودية البسيطة</span>
                </div>
                <p className="text-sm sm:text-base text-white leading-loose whitespace-pre-line font-medium">
                  {result.ملخص_بسيط_للمواطن}
                </p>
                <VerifySourceButton
                  sectionTitle="ملخص بسيط للمواطن"
                  extractedPreview={result.ملخص_بسيط_للمواطن}
                  suggestedPage={1}
                />
              </div>

              {/* Quick Cards for Citizen Clarity */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-2">
                  <div className="text-sm font-bold text-amber-300 flex items-center gap-2">
                    <Gavel className="w-4 h-4" />
                    <span>هل الحكم نهائي؟</span>
                  </div>
                  <p className="text-sm font-bold text-white">{result.هل_الحكم_نهائي}</p>
                  <p className="text-xs text-slate-300 leading-relaxed whitespace-pre-line">
                    {result.الصفة_النهائية}
                  </p>
                  <VerifySourceButton
                    sectionTitle="الصفة النهائية والقطعية (راجع الصفحة الأخيرة)"
                    extractedPreview={`${result.هل_الحكم_نهائي}\n${result.الصفة_النهائية}`}
                    suggestedPage={999}
                  />
                </div>

                <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-2">
                  <div className="text-sm font-bold text-emerald-400 flex items-center gap-2">
                    <Wallet className="w-4 h-4" />
                    <span>العقوبات أو الحقوق المحكوم بها</span>
                  </div>
                  <ul className="space-y-1.5 text-xs sm:text-sm text-slate-200">
                    <li><strong className="text-slate-400">السجن:</strong> {result.العقوبات.السجن}</li>
                    <li><strong className="text-slate-400">الغرامة:</strong> {result.العقوبات.الغرامة}</li>
                    <li><strong className="text-slate-400">المنع من السفر:</strong> {result.العقوبات.المنع_من_السفر}</li>
                    <li><strong className="text-slate-400">المصادرة:</strong> {result.العقوبات.المصادرة}</li>
                    <li><strong className="text-slate-400">أشياء أخرى:</strong> {result.العقوبات.اشياء_اخرى}</li>
                  </ul>
                  <VerifySourceButton
                    sectionTitle="العقوبات المحكوم بها"
                    extractedPreview={result.منطوق_الحكم_حرفيا}
                    suggestedPage={1}
                  />
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: تقرير المستشار الشامل المتكامل (6 أقسام) */}
          {activeTab === 'legal' && (
            <div className="space-y-6">
              {/* القسم الأول: البيانات الأساسية الحرفية للصك */}
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
                <div className="flex items-center justify-between flex-wrap gap-2 border-b border-slate-800 pb-3">
                  <h3 className="text-base font-extrabold text-emerald-400 flex items-center gap-2">
                    <span className="w-6 h-6 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs flex items-center justify-center font-bold">
                      1
                    </span>
                    <Landmark className="w-5 h-5" />
                    <span>البيانات الأساسية الحرفية للصك (دون تحريف)</span>
                  </h3>
                  <span className="text-[11px] text-slate-400">
                    استخراج حرفي مطابق للأصل المرفوع
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs sm:text-sm">
                  <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3">
                    <div className="text-slate-400 text-xs flex items-center gap-1 mb-1">
                      <Hash className="w-3.5 h-3.5 text-emerald-400" /> رقم الصك
                    </div>
                    <div className="font-bold text-white">{result.بيانات_القضية.رقم_الصك}</div>
                  </div>
                  <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3">
                    <div className="text-slate-400 text-xs flex items-center gap-1 mb-1">
                      <Hash className="w-3.5 h-3.5 text-amber-400" /> رقم القضية
                    </div>
                    <div className="font-bold text-white">{result.بيانات_القضية.رقم_القضية}</div>
                  </div>
                  <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3">
                    <div className="text-slate-400 text-xs flex items-center gap-1 mb-1">
                      <Landmark className="w-3.5 h-3.5 text-emerald-400" /> المحكمة
                    </div>
                    <div className="font-bold text-white">{result.بيانات_القضية.المحكمة}</div>
                  </div>
                  <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3">
                    <div className="text-slate-400 text-xs flex items-center gap-1 mb-1">
                      <Scale className="w-3.5 h-3.5 text-amber-400" /> الدائرة القضائية
                    </div>
                    <div className="font-bold text-white">{result.بيانات_القضية.الدائرة}</div>
                  </div>
                  <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3">
                    <div className="text-slate-400 text-xs flex items-center gap-1 mb-1">
                      <Calendar className="w-3.5 h-3.5 text-emerald-400" /> تاريخ الصك (هجري)
                    </div>
                    <div className="font-bold text-white">{result.بيانات_القضية.تاريخ_الصك_هجري}</div>
                  </div>
                  <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3">
                    <div className="text-slate-400 text-xs flex items-center gap-1 mb-1">
                      <Calendar className="w-3.5 h-3.5 text-cyan-400" /> تاريخ الصك (ميلادي)
                    </div>
                    <div className="font-bold text-white">
                      {result.بيانات_القضية.تاريخ_الصك_ميلادي || MISSING_DATA_PLACEHOLDER}
                    </div>
                  </div>
                  <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3">
                    <div className="text-slate-400 text-xs flex items-center gap-1 mb-1">
                      <Clock className="w-3.5 h-3.5 text-amber-400" /> تاريخ استلام النسخة
                    </div>
                    <div className="font-bold text-white">
                      {result.بيانات_القضية.تاريخ_استلام_النسخة || MISSING_DATA_PLACEHOLDER}
                    </div>
                  </div>
                  <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3">
                    <div className="text-slate-400 text-xs flex items-center gap-1 mb-1">
                      <Tag className="w-3.5 h-3.5 text-amber-400" /> نوع القضية
                    </div>
                    <div className="font-bold text-white">{result.بيانات_القضية.نوع_القضية}</div>
                  </div>
                </div>

                {/* الأطراف داخل القسم الأول */}
                <div className="pt-2 space-y-2.5">
                  <div className="text-xs font-bold text-amber-300 flex items-center gap-1.5">
                    <Users className="w-4 h-4" />
                    <span>الأطراف كما وردت أسماؤهم حرفياً في الصك:</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs sm:text-sm">
                    <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3">
                      <div className="text-slate-400 text-xs mb-1">المدعي</div>
                      <div className="font-bold text-white">{result.الاطراف.المدعي}</div>
                    </div>
                    <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3">
                      <div className="text-slate-400 text-xs mb-1">المدعى عليه</div>
                      <div className="font-bold text-white">{result.الاطراف.المدعى_عليه}</div>
                    </div>
                    <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3">
                      <div className="text-slate-400 text-xs mb-1">رقم هوية المدعى عليه</div>
                      <div className="font-bold text-white">{result.الاطراف.رقم_هوية_المدعى_عليه}</div>
                    </div>
                    <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3">
                      <div className="text-slate-400 text-xs mb-1">الجنسية</div>
                      <div className="font-bold text-white">{result.الاطراف.الجنسية}</div>
                    </div>
                  </div>
                </div>

                <VerifySourceButton
                  sectionTitle="البيانات الأساسية والأطراف في الصك"
                  extractedPreview={`رقم الصك: ${result.بيانات_القضية.رقم_الصك}\nرقم القضية: ${result.بيانات_القضية.رقم_القضية}\nالمحكمة: ${result.بيانات_القضية.المحكمة}\nالتاريخ الهجري: ${result.بيانات_القضية.تاريخ_الصك_هجري}\nالمدعي: ${result.الاطراف.المدعي}\nالمدعى عليه: ${result.الاطراف.المدعى_عليه}`}
                  suggestedPage={1}
                />
              </div>

              {/* القسم الثاني: التكييف الشرعي والنظامي للنزاع */}
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
                <div className="flex items-center justify-between flex-wrap gap-2 border-b border-slate-800 pb-3">
                  <h3 className="text-base font-extrabold text-amber-300 flex items-center gap-2">
                    <span className="w-6 h-6 rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-300 text-xs flex items-center justify-center font-bold">
                      2
                    </span>
                    <BookOpen className="w-5 h-5" />
                    <span>التكييف الشرعي والنظامي للنزاع والوقائع والأدلة</span>
                  </h3>
                </div>

                {result.التكييف_الشرعي_والنظامي && (
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-4 space-y-1.5">
                      <div className="text-xs font-bold text-emerald-400">طبيعة النزاع وتكييفه</div>
                      <p className="text-xs sm:text-sm text-slate-100 leading-relaxed whitespace-pre-line">
                        {result.التكييف_الشرعي_والنظامي.طبيعة_النزاع}
                      </p>
                    </div>
                    <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-4 space-y-1.5">
                      <div className="text-xs font-bold text-amber-300">الأساس الشرعي والنظامي</div>
                      <p className="text-xs sm:text-sm text-slate-100 leading-relaxed whitespace-pre-line">
                        {result.التكييف_الشرعي_والنظامي.الاساس_الشرعي_والنظامي}
                      </p>
                    </div>
                  </div>
                )}

                {result.التكييف_الشرعي_والنظامي?.المواد_المذكورة_في_الصك &&
                  result.التكييف_الشرعي_والنظامي.المواد_المذكورة_في_الصك.length > 0 && (
                    <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-4 space-y-2">
                      <div className="text-xs font-bold text-cyan-300">
                        المواد النظامية المذكورة صراحةً في نص الصك (دون إضافة من خارج النص):
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {result.التكييف_الشرعي_والنظامي.المواد_المذكورة_في_الصك.map((art, i) => (
                          <span
                            key={i}
                            className="px-3 py-1 rounded-lg bg-slate-900 border border-cyan-800/50 text-xs text-cyan-200 font-semibold"
                          >
                            {art}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-4 space-y-1.5">
                  <div className="text-xs font-bold text-emerald-400 flex items-center gap-1.5">
                    <FileText className="w-4 h-4" />
                    <span>الوقائع (كاملة كما وردت في الصك)</span>
                  </div>
                  <p className="text-xs sm:text-sm text-slate-200 leading-relaxed whitespace-pre-line">
                    {result.الوقائع}
                  </p>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-4 space-y-2">
                    <div className="text-xs font-bold text-amber-300">التهمة / المطالبة والمادة النظامية</div>
                    <p className="text-xs sm:text-sm text-slate-200 leading-relaxed whitespace-pre-line">
                      {result.التهمة_والمادة_النظامية}
                    </p>
                  </div>

                  <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-4 space-y-2">
                    <div className="text-xs font-bold text-emerald-400 flex items-center gap-1.5">
                      <ListChecks className="w-4 h-4" />
                      <span>الأدلة والقرائن الواردة في الصك</span>
                    </div>
                    <ul className="list-disc list-inside space-y-1.5 text-xs sm:text-sm text-slate-200 leading-relaxed">
                      {result.الادلة.map((item, idx) => (
                        <li key={idx}>{item}</li>
                      ))}
                    </ul>
                  </div>
                </div>

                <VerifySourceButton
                  sectionTitle="الوقائع والتكييف النظامي والأدلة"
                  extractedPreview={`${result.التهمة_والمادة_النظامية}\n\n${result.الوقائع}`}
                  suggestedPage={2}
                />
              </div>

              {/* القسم الثالث: تحليل التسبيب القضائي ونقاط القوة والضعف في حيثيات الحكم */}
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
                <div className="flex items-center justify-between flex-wrap gap-2 border-b border-slate-800 pb-3">
                  <h3 className="text-base font-extrabold text-cyan-300 flex items-center gap-2">
                    <span className="w-6 h-6 rounded-lg bg-cyan-500/15 border border-cyan-500/30 text-cyan-300 text-xs flex items-center justify-center font-bold">
                      3
                    </span>
                    <Scale className="w-5 h-5" />
                    <span>تحليل التسبيب القضائي ونقاط القوة والضعف في حيثيات الحكم</span>
                  </h3>
                  <button
                    type="button"
                    onClick={handleExpandReasoning}
                    disabled={isExpandingReasoning}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold border transition-colors cursor-pointer disabled:opacity-60 ${
                      isReasoningExpanded
                        ? 'bg-emerald-950/60 text-emerald-200 border-emerald-700/60 hover:bg-emerald-900/60'
                        : 'bg-cyan-950/60 text-cyan-200 border-cyan-700/60 hover:bg-cyan-900/60'
                    }`}
                  >
                    {isExpandingReasoning ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>جارٍ التوسيع التفصيلي...</span>
                      </>
                    ) : isReasoningExpanded ? (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                        <span>تم توسيع التحليل</span>
                      </>
                    ) : (
                      <>
                        <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                        <span>توسيع تحليل التسبيب والثغرات</span>
                      </>
                    )}
                  </button>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-4 space-y-1.5">
                    <div className="text-xs font-bold text-cyan-300">
                      سلامة الاستدلال بالمواد النظامية والقواعد الشرعية
                    </div>
                    <p className="text-xs sm:text-sm text-slate-200 leading-relaxed whitespace-pre-line">
                      {result.تحليل_التسبيب_القضائي?.سلامة_الاستدلال_بالمواد ||
                        MISSING_DATA_PLACEHOLDER}
                    </p>
                  </div>

                  <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-4 space-y-1.5">
                    <div className="text-xs font-bold text-amber-300">
                      تقييم تقارير الخبرة والبينات الفنية في الصك
                    </div>
                    <p className="text-xs sm:text-sm text-slate-200 leading-relaxed whitespace-pre-line">
                      {result.تحليل_التسبيب_القضائي?.تقييم_تقارير_الخبرة ||
                        MISSING_DATA_PLACEHOLDER}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <div className="bg-emerald-950/20 border border-emerald-800/40 rounded-xl p-4 space-y-2.5">
                    <div className="text-xs font-bold text-emerald-300 flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                      <span>نقاط القوة في حيثيات وتسبيب الحكم</span>
                    </div>
                    <ul className="space-y-1.5 text-xs sm:text-sm text-slate-200">
                      {(result.تحليل_التسبيب_القضائي?.نقاط_القوة_في_الحيثيات?.length
                        ? result.تحليل_التسبيب_القضائي.نقاط_القوة_في_الحيثيات
                        : [MISSING_DATA_PLACEHOLDER]
                      ).map((item, idx) => (
                        <li key={idx} className="flex items-start gap-2">
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0 mt-2" />
                          <span className="leading-relaxed">{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="bg-rose-950/20 border border-rose-800/40 rounded-xl p-4 space-y-2.5">
                    <div className="text-xs font-bold text-rose-300 flex items-center gap-1.5">
                      <AlertTriangle className="w-4 h-4 text-rose-400" />
                      <span>نقاط الضعف والثغرات الإجرائية والموضوعية</span>
                    </div>
                    <ul className="space-y-1.5 text-xs sm:text-sm text-slate-200">
                      {(result.تحليل_التسبيب_القضائي?.نقاط_الضعف_والثغرات?.length
                        ? result.تحليل_التسبيب_القضائي.نقاط_الضعف_والثغرات
                        : ['لم تُرصد ثغرات إضافية خارج نص الصك المرفق.']
                      ).map((item, idx) => (
                        <li key={idx} className="flex items-start gap-2">
                          <span className="w-1.5 h-1.5 rounded-full bg-rose-400 shrink-0 mt-2" />
                          <span className="leading-relaxed">{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              </div>

              {/* القسم الرابع: الموقف النظامي الراهن (قابل للاعتراض / قطعي) والعقوبات */}
              <div className="bg-slate-900 border border-emerald-800/40 rounded-2xl p-5 space-y-4">
                <div className="flex items-center justify-between flex-wrap gap-2 border-b border-slate-800 pb-3">
                  <h3 className="text-base font-extrabold text-emerald-400 flex items-center gap-2">
                    <span className="w-6 h-6 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs flex items-center justify-center font-bold">
                      4
                    </span>
                    <Gavel className="w-5 h-5" />
                    <span>الموقف النظامي الراهن (قابل للاعتراض / قطعي) والمحكوم به</span>
                  </h3>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <div className="bg-slate-950/70 border border-amber-700/40 rounded-xl p-4 space-y-2">
                    <div className="text-xs font-bold text-amber-300">الصفة النهائية والقطعية</div>
                    <div className="text-xs sm:text-sm text-white font-semibold">
                      هل الحكم نهائي:{' '}
                      <span className="text-amber-300">{result.هل_الحكم_نهائي}</span>
                    </div>
                    <p className="text-xs sm:text-sm text-slate-200 leading-relaxed whitespace-pre-line">
                      {result.الصفة_النهائية}
                    </p>
                  </div>

                  <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-4 space-y-2">
                    <div className="text-xs font-bold text-emerald-400">
                      موقف الاستئناف والنقض المذكور في الصك
                    </div>
                    <p className="text-xs sm:text-sm text-slate-200 leading-relaxed whitespace-pre-line">
                      {result.الاستئناف_والنقض}
                    </p>
                  </div>
                </div>

                {/* قراءة شاملة إضافية: الحكم الابتدائي، أسباب الاستئناف وأثره، والصيغة التنفيذية */}
                {(Boolean(
                  result.ملخص_الحكم_الابتدائي &&
                    result.ملخص_الحكم_الابتدائي !== MISSING_DATA_PLACEHOLDER
                ) ||
                  Boolean(
                    result.اسباب_الاستئناف_واثره &&
                      result.اسباب_الاستئناف_واثره !== MISSING_DATA_PLACEHOLDER
                  ) ||
                  Boolean(
                    result.حالة_الصيغة_التنفيذية &&
                      result.حالة_الصيغة_التنفيذية !== MISSING_DATA_PLACEHOLDER
                  )) && (
                  <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
                    {result.ملخص_الحكم_الابتدائي &&
                      result.ملخص_الحكم_الابتدائي !== MISSING_DATA_PLACEHOLDER && (
                        <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3.5 space-y-1.5">
                          <div className="text-xs font-bold text-amber-300">
                            ملخص الحكم الابتدائي
                          </div>
                          <p className="text-xs text-slate-200 leading-relaxed whitespace-pre-line">
                            {result.ملخص_الحكم_الابتدائي}
                          </p>
                        </div>
                      )}
                    {result.اسباب_الاستئناف_واثره &&
                      result.اسباب_الاستئناف_واثره !== MISSING_DATA_PLACEHOLDER && (
                        <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3.5 space-y-1.5">
                          <div className="text-xs font-bold text-emerald-300">
                            أسباب الاستئناف وأثره على الحكم الابتدائي
                          </div>
                          <p className="text-xs text-slate-200 leading-relaxed whitespace-pre-line">
                            {result.اسباب_الاستئناف_واثره}
                          </p>
                        </div>
                      )}
                    {result.حالة_الصيغة_التنفيذية &&
                      result.حالة_الصيغة_التنفيذية !== MISSING_DATA_PLACEHOLDER && (
                        <div className="bg-slate-950/70 border border-emerald-700/40 rounded-xl p-3.5 space-y-1.5">
                          <div className="text-xs font-bold text-emerald-400">
                            حالة الصيغة التنفيذية والنفاذ
                          </div>
                          <p className="text-xs text-slate-200 leading-relaxed whitespace-pre-line">
                            {result.حالة_الصيغة_التنفيذية}
                          </p>
                        </div>
                      )}
                  </div>
                )}

                {/* نقاط الغموض أو التباين أو الحساب المستخرجة من نص الصك */}
                {Array.isArray(result.نقاط_الغموض_والتباين) &&
                  result.نقاط_الغموض_والتباين.length > 0 && (
                    <div className="bg-amber-950/20 border border-amber-700/40 rounded-xl p-4 space-y-2">
                      <div className="text-xs font-extrabold text-amber-300 flex items-center gap-1.5">
                        <AlertTriangle className="w-4 h-4 shrink-0" />
                        <span>
                          نقاط الغموض أو التباين أو الحساب المستخرجة من الصك (تُوظّف تلقائياً عند
                          صياغة المذكرات):
                        </span>
                      </div>
                      <ul className="space-y-1.5 text-xs text-slate-200">
                        {result.نقاط_الغموض_والتباين.map((pt, idx) => (
                          <li key={idx} className="flex items-start gap-2 leading-relaxed">
                            <span className="text-amber-400 font-bold">{idx + 1}.</span>
                            <span>{pt}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                <div className="space-y-2">
                  <div className="text-xs font-bold text-emerald-300 flex items-center gap-1.5">
                    <Wallet className="w-4 h-4" />
                    <span>العقوبات أو المبالغ والحقوق المحكوم بها:</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs sm:text-sm">
                    <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3">
                      <div className="text-slate-400 text-xs mb-1">السجن</div>
                      <div className="font-bold text-white">{result.العقوبات.السجن}</div>
                    </div>
                    <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3">
                      <div className="text-slate-400 text-xs mb-1">الغرامة</div>
                      <div className="font-bold text-white">{result.العقوبات.الغرامة}</div>
                    </div>
                    <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3">
                      <div className="text-slate-400 text-xs mb-1">المنع من السفر</div>
                      <div className="font-bold text-white">{result.العقوبات.المنع_من_السفر}</div>
                    </div>
                    <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3">
                      <div className="text-slate-400 text-xs mb-1">المصادرة</div>
                      <div className="font-bold text-white">{result.العقوبات.المصادرة}</div>
                    </div>
                    <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3">
                      <div className="text-slate-400 text-xs mb-1">أشياء أخرى / التزامات</div>
                      <div className="font-bold text-white">{result.العقوبات.اشياء_اخرى}</div>
                    </div>
                  </div>
                </div>

                <VerifySourceButton
                  sectionTitle="الصفة النهائية والعقوبات (راجع الصفحة الأخيرة)"
                  extractedPreview={`${result.هل_الحكم_نهائي}\n${result.الصفة_النهائية}\n${result.الاستئناف_والنقض}`}
                  suggestedPage={999}
                />
              </div>

              {/* القسم الخامس: خانة الملاحظات والحلول البديلة المستقلة */}
              {result.ملاحظات_بعد_فوات_المدة &&
                !(
                  result.ملاحظات_بعد_فوات_المدة.isTriggered ||
                  result.فحص_مدد_الاعتراض?.shouldShowPostDeadlineAdvisory ||
                  result.الموقف_النظامي_الراهن?.هل_تجاوز_المدة
                ) && (
                  <div className="space-y-3">
                    <div className="flex items-center gap-2 text-sm font-extrabold text-amber-300 px-1">
                      <span className="w-6 h-6 rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-300 text-xs flex items-center justify-center font-bold">
                        5
                      </span>
                      <span>
                        خانة الملاحظات والحلول البديلة (للاسترشاد الاحتياطي في حال فوات المدة أو اكتساب القطعية)
                      </span>
                    </div>
                    <PostDeadlineAdvisoryCard
                      advisory={result.ملاحظات_بعد_فوات_المدة}
                      deadlineCheck={result.فحص_مدد_الاعتراض}
                      deedDateLabel={result.بيانات_القضية.تاريخ_الصك_هجري}
                      onOpenDrafting={(memoTypeId) => {
                        if (!checkCanUseSubscriberFeature('صياغة المذكرات واللوائح')) return;
                        setPreferredMemoType(memoTypeId);
                        setActiveTab('memoranda');
                      }}
                      onRequestDeepAudit={handleExpandPostDeadline}
                      isDeepAuditing={isExpandingPostDeadline}
                      isDeepAudited={isPostDeadlineExpanded}
                    />
                  </div>
                )}

              {result.ملاحظات_بعد_فوات_المدة &&
                (result.ملاحظات_بعد_فوات_المدة.isTriggered ||
                  result.فحص_مدد_الاعتراض?.shouldShowPostDeadlineAdvisory ||
                  result.الموقف_النظامي_الراهن?.هل_تجاوز_المدة) && (
                  <div className="bg-amber-950/25 border border-amber-700/40 rounded-2xl p-4 flex items-center justify-between gap-3 text-xs sm:text-sm text-amber-100">
                    <div className="flex items-center gap-2.5">
                      <span className="w-6 h-6 rounded-lg bg-amber-500/20 border border-amber-500/40 text-amber-300 text-xs flex items-center justify-center font-bold shrink-0">
                        5
                      </span>
                      <span>
                        تم تفعيل وإبراز <strong>«خانة الملاحظات الاستشارية والحلول النظامية بعد فوات مدة الاعتراض»</strong> بشكل مستقل في أعلى صفحة النتائج لتجاوز المدة أو اكتساب القطعية.
                      </span>
                    </div>
                  </div>
                )}

              {/* القسم السادس: التوصيات العملية والخطوات الإجرائية القادمة مرتبة بالأولوية */}
              <div className="bg-slate-900 border border-emerald-700/40 rounded-2xl p-5 space-y-4">
                <div className="flex items-center justify-between flex-wrap gap-2 border-b border-slate-800 pb-3">
                  <h3 className="text-base font-extrabold text-white flex items-center gap-2">
                    <span className="w-6 h-6 rounded-lg bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-xs flex items-center justify-center font-bold">
                      6
                    </span>
                    <ListChecks className="w-5 h-5 text-emerald-400" />
                    <span>التوصيات العملية والخطوات الإجرائية القادمة مرتبة بالأولوية</span>
                  </h3>
                </div>

                <div className="space-y-3">
                  {(result.التوصيات_العملية_بالاولوية?.length
                    ? result.التوصيات_العملية_بالاولوية
                    : [
                        {
                          priority: 'قصوى' as const,
                          stepTitle: 'مراجعة محامٍ مرخص وتدقيق المواعيد عبر بوابة ناجز',
                          actionDetails:
                            'مراجعة الصك الأصلي وكافة مرفقات القضية في بوابة ناجز لتحديد الإجراء الأنسب (استئناف / نقض / التماس / تسوية تنفيذية).',
                          statutoryBasis: 'نظام المرافعات الشرعية ونظام المحاماة السعودي',
                        },
                      ]
                  ).map((rec, idx) => {
                    const priorityBadge =
                      rec.priority === 'قصوى'
                        ? 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                        : rec.priority === 'عالية'
                        ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                        : 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40';
                    return (
                      <div
                        key={idx}
                        className="bg-slate-950/80 border border-slate-800 rounded-xl p-4 space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <div className="flex items-center gap-2.5">
                            <span className="w-6 h-6 rounded-full bg-emerald-950 border border-emerald-700/60 text-emerald-300 text-xs font-bold flex items-center justify-center shrink-0">
                              {idx + 1}
                            </span>
                            <h4 className="text-xs sm:text-sm font-bold text-white">
                              {rec.stepTitle}
                            </h4>
                          </div>
                          <span
                            className={`text-[11px] font-bold px-2.5 py-0.5 rounded-md border ${priorityBadge}`}
                          >
                            أولوية {rec.priority}
                          </span>
                        </div>
                        <p className="text-xs sm:text-sm text-slate-300 leading-relaxed pr-8">
                          {rec.actionDetails}
                        </p>
                        <div className="text-[11px] text-amber-300/90 pr-8 font-medium">
                          السند النظامي: {rec.statutoryBasis}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: منطوق الحكم حرفياً */}
          {activeTab === 'verbatim' && (
            <div className="bg-gradient-to-br from-slate-900 to-amber-950/25 border border-amber-700/60 rounded-2xl p-6 sm:p-8 shadow-xl space-y-4">
              <div className="flex items-center justify-between flex-wrap gap-3">
                <div className="flex items-center gap-2.5 text-amber-300 font-bold text-base sm:text-lg">
                  <ScrollText className="w-6 h-6" />
                  <span>منطوق الحكم حرفياً كما ورد في الصك</span>
                </div>
                <button
                  type="button"
                  onClick={handleCopyVerdict}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-bold border border-slate-700 transition-colors cursor-pointer"
                >
                  {copiedVerdict ? (
                    <>
                      <Check className="w-4 h-4 text-emerald-400" />
                      <span className="text-emerald-300">تم نسخ المنطوق</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-4 h-4 text-amber-300" />
                      <span>نسخ المنطوق حرفياً</span>
                    </>
                  )}
                </button>
              </div>

              <div className="bg-slate-950/80 border border-slate-800 rounded-xl p-5 sm:p-6 text-sm sm:text-base text-white leading-loose whitespace-pre-line font-medium">
                {result.منطوق_الحكم_حرفيا}
              </div>

              <VerifySourceButton
                sectionTitle="منطوق الحكم حرفياً"
                extractedPreview={result.منطوق_الحكم_حرفيا}
                suggestedPage={2}
              />
            </div>
          )}

          {/* TAB 4: وحدة صياغة المذكرات واللوائح المرتبطة بنتيجة تحليل الصك */}
          {activeTab === 'memoranda' && (
            <LegalMemorandaStudio
              context={buildMemoContextFromDeedJson(result, userPartyRole)}
              initialMemoType={preferredMemoType}
            />
          )}
        </div>
      )}

      {/* Fixed Bottom Mandatory Disclaimer */}
      <div className="bg-amber-950/40 border border-amber-700/60 rounded-xl p-4 flex items-center gap-3 shadow-sm">
        <ShieldAlert className="w-5 h-5 text-amber-400 shrink-0" />
        <p className="text-xs sm:text-sm font-semibold text-amber-200 leading-relaxed">
          هذا تحليل ذكاء اصطناعي بدقة عالية للتوضيح فقط، وليس استشارة قانونية، ويجب مراجعة محامي
          للتأكد
        </p>
      </div>

      {/* In-App Source Verification Modal ("تحقق من المصدر") */}
      {sourceModal.isOpen && fileObjectUrl && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6"
          dir="rtl"
        >
          <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-6xl h-[90vh] flex flex-col shadow-2xl overflow-hidden">
            {/* Modal Header */}
            <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between gap-3 bg-slate-950/80">
              <div className="flex items-center gap-2.5">
                <FileSearch className="w-5 h-5 text-amber-400 shrink-0" />
                <div>
                  <h4 className="text-sm sm:text-base font-bold text-white">
                    تحقق من المصدر — {sourceModal.sectionTitle}
                  </h4>
                  <p className="text-[11px] text-slate-400">
                    مقارنة مباشرة مع ملف الصك الأصلي المرفوع ({selectedFile?.name})
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                {isPdfFile ? (
                  <div className="flex items-center gap-1.5 bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1 text-xs">
                    <span className="text-slate-400">انتقال لصفحة:</span>
                    <input
                      type="number"
                      min={1}
                      max={200}
                      value={pdfPageNumber}
                      onChange={(e) => setPdfPageNumber(Math.max(1, Number(e.target.value) || 1))}
                      className="w-14 bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 text-center text-white font-bold"
                    />
                    <button
                      type="button"
                      onClick={() => setPdfPageNumber(1)}
                      className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
                    >
                      الأولى
                    </button>
                    {estimatedTotalPages > 1 && (
                      <button
                        type="button"
                        onClick={() => setPdfPageNumber(estimatedTotalPages)}
                        className="px-2 py-0.5 rounded bg-amber-600/25 hover:bg-amber-600/40 text-amber-200 border border-amber-500/40 cursor-pointer"
                        title="الانتقال للصفحة الأخيرة (الصفة النهائية والصيغة التنفيذية)"
                      >
                        الأخيرة ({estimatedTotalPages})
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="flex items-center gap-1.5 bg-slate-900 border border-slate-700 rounded-lg px-2 py-1">
                    <button
                      type="button"
                      onClick={() => setImageZoom((z) => Math.max(50, z - 25))}
                      className="p-1 text-slate-300 hover:text-white cursor-pointer"
                      title="تصغير"
                    >
                      <ZoomOut className="w-4 h-4" />
                    </button>
                    <span className="text-xs text-slate-200 font-bold min-w-[42px] text-center">
                      {imageZoom}%
                    </span>
                    <button
                      type="button"
                      onClick={() => setImageZoom((z) => Math.min(250, z + 25))}
                      className="p-1 text-slate-300 hover:text-white cursor-pointer"
                      title="تكبير"
                    >
                      <ZoomIn className="w-4 h-4" />
                    </button>
                  </div>
                )}

                <a
                  href={fileObjectUrl}
                  download={selectedFile?.name || 'judgment-deed'}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-emerald-300 text-xs font-semibold border border-slate-700"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>تنزيل الأصل</span>
                </a>

                <button
                  type="button"
                  onClick={() => setSourceModal((prev) => ({ ...prev, isOpen: false }))}
                  className="p-1.5 rounded-lg bg-slate-800 hover:bg-rose-900/60 text-slate-300 hover:text-white transition-colors cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Extracted Comparison Strip */}
            <div className="px-5 py-3 bg-emerald-950/30 border-b border-emerald-900/40 text-xs text-slate-200 max-h-32 overflow-y-auto">
              <span className="font-bold text-amber-300 ml-2">المعلومة المستخرجة للمطابقة:</span>
              <span className="whitespace-pre-line">{sourceModal.extractedPreview}</span>
            </div>

            {/* Embedded Original File Viewer */}
            <div className="flex-1 bg-slate-950 overflow-auto flex items-center justify-center p-2">
              {isPdfFile ? (
                <iframe
                  key={`pdf-page-${pdfPageNumber}`}
                  src={`${fileObjectUrl}#page=${pdfPageNumber}`}
                  title="معاينة صك الحكم الأصلي"
                  className="w-full h-full rounded-lg border border-slate-800 bg-white"
                />
              ) : (
                <div className="w-full h-full overflow-auto flex items-center justify-center p-4">
                  <img
                    src={fileObjectUrl}
                    alt="صك الحكم الأصلي"
                    style={{ width: `${imageZoom}%`, maxWidth: 'none' }}
                    className="rounded-lg shadow-xl border border-slate-800 transition-all"
                  />
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  Edit3,
  FileCheck2,
  FileSignature,
  FileText,
  FileUp,
  Gavel,
  Info,
  Loader2,
  Printer,
  RotateCcw,
  Scale,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Wrench,
} from 'lucide-react';
import {
  DraftedMemorandumResult,
  LegalMemoCategoryId,
  LegalMemoContext,
  UserPartyRole,
} from '../types/legal';
import {
  buildMemoContextFromDeedJson,
  detectDeedNature,
  evaluateProcedureAndStatuteSuitability,
  generateZeroHallucinationFallbackMemo,
  getDefaultClientRoleForParty,
  getRecommendedMemoType,
  getUserPartyRoleLabel,
  hasMeaningfulMemoSource,
  LEGAL_MEMO_OPTIONS,
  MEMO_MANDATORY_DISCLAIMER,
  MEMO_MISSING_PLACEHOLDER,
} from '../utils/legalMemoTemplates';
import { analyzeDeedTextToStructuredResult } from '../utils/clientDeedAnalyzer';
import { SEVEN_RECONSIDERATION_GROUNDS } from '../utils/saudiDeadlineChecker';
import { exportJudicialTextToWord, printJudicialDocument } from '../utils/wordExport';
import {
  analyzeJudgmentDeedClient,
  draftLegalMemorandumClient,
} from '../utils/geminiClientService';
import { useAuthSubscription } from '../context/AuthSubscriptionContext';

interface LegalMemorandaStudioProps {
  context?: LegalMemoContext | null;
  initialMemoType?: LegalMemoCategoryId;
  compact?: boolean;
}

export const LegalMemorandaStudio: React.FC<LegalMemorandaStudioProps> = ({
  context = null,
  initialMemoType,
  compact = false,
}) => {
  const recommendedType = useMemo(() => getRecommendedMemoType(context), [context]);

  const [selectedType, setSelectedType] = useState<LegalMemoCategoryId>(
    initialMemoType || recommendedType
  );
  const [partyRole, setPartyRole] = useState<UserPartyRole>(
    context?.userPartyRole || 'unspecified'
  );
  const [clientRole, setClientRole] = useState<string>(() =>
    getDefaultClientRoleForParty(
      initialMemoType || recommendedType,
      context?.userPartyRole || 'unspecified'
    )
  );
  const [roleTouched, setRoleTouched] = useState(false);
  const [memoTypeTouched, setMemoTypeTouched] = useState(Boolean(initialMemoType));
  const [userNotes, setUserNotes] = useState('');
  const [manualSourceText, setManualSourceText] = useState('');
  const [uploadedFileContext, setUploadedFileContext] = useState<LegalMemoContext | null>(null);
  const [uploadedFileName, setUploadedFileName] = useState<string | null>(null);
  const [isReadingFile, setIsReadingFile] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [reconsiderationReasonInput, setReconsiderationReasonInput] = useState('');
  const [knowledgeDateInput, setKnowledgeDateInput] = useState('');

  const [isGenerating, setIsGenerating] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [draftResult, setDraftResult] = useState<DraftedMemorandumResult | null>(null);
  const [editableText, setEditableText] = useState('');
  const [isCopied, setIsCopied] = useState(false);
  const [isWordDownloaded, setIsWordDownloaded] = useState(false);
  const [savedToArchive, setSavedToArchive] = useState(false);

  const {
    user,
    checkCanUseSubscriberFeature,
    saveMemoToArchive,
    registerOnSignOutReset,
  } = useAuthSubscription();

  useEffect(() => {
    return registerOnSignOutReset(() => {
      setDraftResult(null);
      setEditableText('');
      setManualSourceText('');
      setUploadedFileContext(null);
      setUploadedFileName(null);
      setUserNotes('');
      setReconsiderationReasonInput('');
      setKnowledgeDateInput('');
      setSavedToArchive(false);
      setErrorMessage(null);
    });
  }, [registerOnSignOutReset]);

  // Sync party role when analysis context updates
  useEffect(() => {
    if (context?.userPartyRole) {
      setPartyRole(context.userPartyRole);
      setRoleTouched(false);
    }
  }, [context?.userPartyRole]);

  // Sync recommended memo type when a new analysis context arrives
  useEffect(() => {
    if (initialMemoType) {
      setSelectedType(initialMemoType);
    } else if (context) {
      setSelectedType(getRecommendedMemoType(context));
    }
  }, [initialMemoType, context?.caseNumber, context?.deedNumber, context?.isFinalOrDeadlineExceeded]);

  // Update default client role when switching memo type or party role (unless user typed a custom role)
  useEffect(() => {
    if (!roleTouched) {
      setClientRole(getDefaultClientRoleForParty(selectedType, partyRole));
    }
  }, [selectedType, partyRole, roleTouched]);

  const currentOption = useMemo(
    () => LEGAL_MEMO_OPTIONS.find((o) => o.id === selectedType) || LEGAL_MEMO_OPTIONS[0],
    [selectedType]
  );

  const primaryOptions = useMemo(
    () => LEGAL_MEMO_OPTIONS.filter((o) => o.group === 'primary'),
    []
  );
  const supplementaryOptions = useMemo(
    () => LEGAL_MEMO_OPTIONS.filter((o) => o.group === 'supplementary'),
    []
  );

  const effectiveContext: LegalMemoContext | null = useMemo(() => {
    if (context) return { ...context, userPartyRole: partyRole };
    if (uploadedFileContext) return { ...uploadedFileContext, userPartyRole: partyRole };
    if (manualSourceText.trim()) {
      const trimmed = manualSourceText.trim();
      const parsedManual = analyzeDeedTextToStructuredResult(trimmed, {
        userPartyRole: partyRole,
      });
      const built = buildMemoContextFromDeedJson(parsedManual, partyRole);
      const isManualJudgmentDeed =
        Boolean(built.verbatimVerdict) ||
        Boolean(built.isFinalOrDeadlineExceeded) ||
        Boolean(built.hasEnforceableFormula) ||
        /صك\s+حكم|حكمت\s+الدائرة|حكمت\s+المحكمة|قضت\s+الدائرة|قررت\s+الدائرة|منطوق\s+الحكم|الصيغة\s+التنفيذية|اكتسب\s+(?:الصفة\s+)?(?:القطعية|النهائية)|مكتسب\s+للقطعية|محكمة\s+الاستئناف|حكم\s+نهائي/u.test(
          trimmed
        );
      return {
        ...built,
        sourceLabel: 'نص مستند مُدخل يدوياً',
        rawTextExcerpt: trimmed,
        verbatimFacts: built.verbatimFacts || trimmed,
        isJudgmentDeed: isManualJudgmentDeed,
      };
    }
    return null;
  }, [context, uploadedFileContext, manualSourceText, partyRole]);

  const hasValidSource = useMemo(
    () => hasMeaningfulMemoSource(effectiveContext),
    [effectiveContext]
  );

  const detectedNature = useMemo(
    () => (hasValidSource ? detectDeedNature(effectiveContext) : null),
    [hasValidSource, effectiveContext]
  );

  // Auto-align selected memo type when pasted text reveals a judgment or final/enforceable deed
  useEffect(() => {
    if (memoTypeTouched || context || uploadedFileContext || !hasValidSource || !effectiveContext) {
      return;
    }
    const autoRec = getRecommendedMemoType(effectiveContext);
    if (autoRec !== selectedType) {
      setSelectedType(autoRec);
    }
  }, [
    memoTypeTouched,
    context,
    uploadedFileContext,
    hasValidSource,
    effectiveContext?.isJudgmentDeed,
    effectiveContext?.isFinalOrDeadlineExceeded,
    effectiveContext?.hasEnforceableFormula,
    effectiveContext?.isAppellateDeed,
    effectiveContext?.isSupremeCourtDeed,
  ]);

  const liveSuitability = useMemo(
    () =>
      hasValidSource && effectiveContext
        ? evaluateProcedureAndStatuteSuitability(selectedType, effectiveContext)
        : null,
    [hasValidSource, effectiveContext, selectedType]
  );

  const handleUploadDeedInStudio = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setIsReadingFile(true);
    setErrorMessage(null);
    setDraftResult(null);
    setEditableText('');
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const dataUrl = String(reader.result || '');
          resolve(dataUrl.includes(';base64,') ? dataUrl.split(';base64,')[1] : dataUrl);
        };
        reader.onerror = () => reject(new Error('تعذرت قراءة الملف المرفوع.'));
        reader.readAsDataURL(file);
      });

      const mimeType =
        file.type ||
        (file.name.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'image/jpeg');

      const outcome = await analyzeJudgmentDeedClient({
        file,
        fileBase64: base64,
        mimeType,
        fileName: file.name,
        userPartyRole: partyRole,
      });

      const built = buildMemoContextFromDeedJson(outcome.result, partyRole);
      built.sourceLabel = `صك مرفوع مباشرة: ${file.name}`;
      setUploadedFileContext(built);
      setUploadedFileName(file.name);
      setSelectedType(getRecommendedMemoType(built));
    } catch (err: any) {
      setErrorMessage(
        err?.message ||
          'تعذر استخراج بيانات الملف المرفوع؛ يمكنك لصق نص الصك يدوياً في الخانة أدناه.'
      );
    } finally {
      setIsReadingFile(false);
    }
  };

  const handleSelectMemoType = (typeId: LegalMemoCategoryId) => {
    setMemoTypeTouched(true);
    setSelectedType(typeId);
    setErrorMessage(null);
  };

  const handleGenerate = async (overrideType?: LegalMemoCategoryId) => {
    if (!checkCanUseSubscriberFeature('صياغة المذكرات واللوائح')) {
      return;
    }

    if (!hasValidSource || !effectiveContext) {
      setDraftResult(null);
      setEditableText('');
      setErrorMessage(
        'يرجى أولاً رفع صك الحكم (PDF أو صورة) أو لصق نص الصك ووقائع قضيتك في خانة المستند أعلاه؛ لا تُولّد المنظومة قوالب جاهزة دون بيانات القضية الفعلية.'
      );
      return;
    }

    const targetType = overrideType || selectedType;
    if (overrideType) {
      setSelectedType(overrideType);
    }

    setIsGenerating(true);
    setErrorMessage(null);
    setSavedToArchive(false);

    const persistDraft = (memoTitle: string, draftText: string) => {
      if (!user || !user.emailVerified || !draftText.trim()) return;
      saveMemoToArchive({
        memoTypeId: targetType,
        memoTitle,
        deedNumber: effectiveContext?.deedNumber || effectiveContext?.caseNumber || '',
        partyRole,
        draftText,
      })
        .then((id) => {
          if (id) setSavedToArchive(true);
        })
        .catch(() => {});
    };

    try {
      const drafted = await draftLegalMemorandumClient({
        memoTypeId: targetType,
        context: effectiveContext,
        userPartyRole: partyRole,
        clientRole: clientRole.trim(),
        userNotes: userNotes.trim(),
        reconsiderationReasonInput:
          targetType === 'reconsideration_petition' ? reconsiderationReasonInput.trim() : '',
        knowledgeDateInput:
          targetType === 'reconsideration_petition' ? knowledgeDateInput.trim() : '',
      });
      setDraftResult(drafted);
      setEditableText(drafted.draftText);
      persistDraft(drafted.memoTitle || currentOption.title, drafted.draftText);
    } catch {
      const fallback = generateZeroHallucinationFallbackMemo({
        memoTypeId: targetType,
        context: effectiveContext,
        userPartyRole: partyRole,
        clientRole: clientRole.trim(),
        userNotes: userNotes.trim(),
        reconsiderationReasonInput:
          targetType === 'reconsideration_petition' ? reconsiderationReasonInput.trim() : '',
        knowledgeDateInput:
          targetType === 'reconsideration_petition' ? knowledgeDateInput.trim() : '',
      });
      setDraftResult(fallback);
      setEditableText(fallback.draftText);
      persistDraft(fallback.memoTitle || currentOption.title, fallback.draftText);
    } finally {
      setIsGenerating(false);
    }
  };

  const handleCopy = async () => {
    if (!editableText) return;
    try {
      await navigator.clipboard.writeText(editableText);
      setIsCopied(true);
      setTimeout(() => setIsCopied(false), 2500);
    } catch {
      setIsCopied(false);
    }
  };

  const handlePrint = () => {
    if (!editableText) return;
    const caseNum = effectiveContext?.caseNumber || effectiveContext?.deedNumber || MEMO_MISSING_PLACEHOLDER;
    const courtName = effectiveContext?.courtName || 'الجهة القضائية المختصة';
    printJudicialDocument({
      title: draftResult?.memoTitle || currentOption.title,
      content: editableText,
      courtName,
      caseNumber: caseNum,
      parties: effectiveContext?.plaintiff || effectiveContext?.defendant
        ? `المدعي: ${effectiveContext?.plaintiff || MEMO_MISSING_PLACEHOLDER} | المدعى عليه: ${effectiveContext?.defendant || MEMO_MISSING_PLACEHOLDER}`
        : `مقدمه: ${clientRole}`,
      appellantName: clientRole || currentOption.defaultRole,
    });
  };

  const handleExportWord = () => {
    if (!editableText) return;
    const caseNum = effectiveContext?.caseNumber || effectiveContext?.deedNumber || 'قضية';
    const courtName = effectiveContext?.courtName || 'الجهة القضائية المختصة';
    const ok = exportJudicialTextToWord({
      filename: `${currentOption.shortTitle}_${caseNum}`,
      title: draftResult?.memoTitle || currentOption.title,
      content: editableText,
      courtName,
      caseNumber: caseNum,
      parties: effectiveContext?.plaintiff || effectiveContext?.defendant
        ? `المدعي: ${effectiveContext?.plaintiff || MEMO_MISSING_PLACEHOLDER} | المدعى عليه: ${effectiveContext?.defendant || MEMO_MISSING_PLACEHOLDER}`
        : `مقدمه: ${clientRole}`,
      appellantName: clientRole || currentOption.defaultRole,
    });
    if (ok) {
      setIsWordDownloaded(true);
      setTimeout(() => setIsWordDownloaded(false), 3000);
    }
  };

  const wordCount = useMemo(
    () => editableText.split(/\s+/).filter(Boolean).length,
    [editableText]
  );

  const isFinalOrExceeded = Boolean(effectiveContext?.isFinalOrDeadlineExceeded);

  return (
    <div className={`space-y-5 ${compact ? '' : 'max-w-full'}`} dir="rtl">
      {/* Studio Hero Header */}
      {!compact && (
        <div className="bg-gradient-to-br from-slate-900 via-slate-900 to-emerald-950/50 border border-emerald-800/40 rounded-2xl p-5 sm:p-6 shadow-xl">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-2">
              <h2 className="text-xl sm:text-2xl font-extrabold text-white flex items-center gap-2.5">
                <Scale className="w-6 h-6 text-amber-400 shrink-0" />
                <span>صياغة المذكرات واللوائح القانونية وفق الأنظمة السعودية</span>
              </h2>
              <p className="text-xs sm:text-sm text-slate-300 leading-relaxed max-w-3xl">
                مذكرات ولوائح محررة باللغة العربية الفصحى بأسلوب قضائي رصين، مرتبطة تلقائياً بنتيجة تحليل القضية
                وتصنيفها، مع الالتزام التام بوقائع المستند دون إضافة أو تحريف.
              </p>
            </div>

            <div className="shrink-0 bg-slate-950/80 border border-slate-800 rounded-xl p-3.5 text-xs space-y-1.5 max-w-xs">
              <div className="font-bold text-amber-300 flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>الالتزام الحرفي بنص المستند</span>
              </div>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                أي بيان غير مذكور في الصك أو المرفق يُكتب تلقائياً:{' '}
                <span className="text-amber-200 font-semibold">{MEMO_MISSING_PLACEHOLDER}</span>
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Linked Analysis Context Banner (or Required Manual Source Input + Direct Upload when standalone) */}
      {context || uploadedFileContext ? (
        <div
          className={`rounded-2xl p-4 border flex flex-col md:flex-row md:items-center justify-between gap-3 ${
            isFinalOrExceeded
              ? 'bg-rose-950/30 border-rose-700/60'
              : 'bg-emerald-950/25 border-emerald-800/50'
          }`}
        >
          <div className="space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-[11px] font-bold">
                <FileCheck2 className="w-3.5 h-3.5" />
                <span>مرتبط تلقائياً بـ: {(context || uploadedFileContext)?.sourceLabel}</span>
              </span>
              {detectedNature && (
                <span className="px-2.5 py-0.5 rounded-md bg-slate-900 border border-amber-600/40 text-amber-300 text-[11px] font-semibold">
                  طبيعة الصك: {detectedNature.natureLabel}
                </span>
              )}
              {(context || uploadedFileContext)?.caseNumber && (
                <span className="px-2.5 py-0.5 rounded-md bg-slate-900 border border-slate-700 text-slate-200 text-[11px] font-mono">
                  قضية رقم: {(context || uploadedFileContext)?.caseNumber}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">
              {(context || uploadedFileContext)?.courtName
                ? `المحكمة: ${(context || uploadedFileContext)?.courtName}`
                : 'المحكمة: [تُستكمل من ملف القضية]'}
              {(context || uploadedFileContext)?.hijriDate
                ? ` • التاريخ: ${(context || uploadedFileContext)?.hijriDate}`
                : ''}
              {(context || uploadedFileContext)?.deadlineStatusLabel
                ? ` • الموقف: ${(context || uploadedFileContext)?.deadlineStatusLabel}`
                : ''}
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap shrink-0">
            {isFinalOrExceeded && (
              <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-rose-900/40 border border-rose-500/50 text-xs text-rose-200 font-bold">
                <ShieldAlert className="w-4 h-4 text-rose-300 shrink-0" />
                <span>الحكم قطعي / نهائي — راجع البدائل النظامية</span>
              </div>
            )}
            {uploadedFileContext && !context && (
              <button
                type="button"
                onClick={() => {
                  setUploadedFileContext(null);
                  setUploadedFileName(null);
                  setDraftResult(null);
                  setEditableText('');
                }}
                className="px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 text-xs font-semibold cursor-pointer"
              >
                رفع صك آخر
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="bg-slate-900/90 border border-amber-700/40 rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <label className="text-xs font-bold text-slate-100 flex items-center gap-1.5">
              <BookOpen className="w-4 h-4 text-amber-400" />
              <span>نص الصك أو المستند القضائي (مطلوب لبناء المذكرة على وقائع قضيتك الفعلية):</span>
            </label>
            <div className="flex items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp"
                onChange={handleUploadDeedInStudio}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isReadingFile}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 disabled:opacity-50 text-white text-[11px] font-bold transition-colors cursor-pointer"
              >
                {isReadingFile ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>جارٍ قراءة الصك...</span>
                  </>
                ) : (
                  <>
                    <FileUp className="w-3.5 h-3.5" />
                    <span>رفع ملف الصك (PDF أو صورة)</span>
                  </>
                )}
              </button>
            </div>
          </div>

          <textarea
            rows={5}
            value={manualSourceText}
            onChange={(e) => {
              setManualSourceText(e.target.value);
              if (errorMessage) setErrorMessage(null);
            }}
            placeholder="الصق هنا نص صك الحكم أو لائحة الدعوى أو تقرير الخبرة (رقم الصك والقضية، المحكمة، الأطراف، الوقائع، الأسباب، المنطوق، وحالة القطعية) — أو اضغط على «رفع ملف الصك» أعلاه..."
            className="w-full rounded-xl bg-slate-950 border border-slate-700 focus:border-emerald-500 focus:outline-none p-3 text-xs sm:text-sm text-slate-100 leading-relaxed resize-y"
          />

          {detectedNature ? (
            <div className="flex items-center gap-2 flex-wrap text-[11px] text-emerald-300">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              <span>
                تم التعرف تلقائياً على المستند ({detectedNature.natureLabel}) — ستُبنى المذكرة على وقائعه فقط.
              </span>
            </div>
          ) : (
            <div className="flex items-center gap-2 text-[11px] text-amber-300/95">
              <Info className="w-3.5 h-3.5 shrink-0" />
              <span>
                {uploadedFileName
                  ? `الملف المحدد: ${uploadedFileName}`
                  : 'أدخل نص الصك أو ارفعه أولاً؛ لن يتم توليد أي قالب افتراضي بدون بيانات قضيتك الحقيقية.'}
              </span>
            </div>
          )}
        </div>
      )}

      {/* Step 1: Independent Memorandum Type Selector (Primary + Supplementary) */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4 shadow-lg">
        <div className="space-y-3">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <h3 className="text-sm font-extrabold text-white flex items-center gap-2">
              <Gavel className="w-4 h-4 text-amber-400" />
              <span>أولاً: اختر نوع المذكرة أو اللائحة القضائية</span>
            </h3>
            <span className="text-[11px] text-slate-400">
              6 نماذج عدلية مستقلة قابلة للتعديل والنسخ والطباعة والتصدير
            </span>
          </div>

          {/* Primary 3 Memoranda */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {primaryOptions.map((opt) => {
              const isSelected = selectedType === opt.id;
              const isReconsiderationHighlighted =
                opt.id === 'reconsideration_petition' && isFinalOrExceeded;
              const isRecommended = recommendedType === opt.id && Boolean(context);

              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handleSelectMemoType(opt.id)}
                  className={`text-right p-4 rounded-xl border transition-all flex flex-col justify-between gap-2.5 cursor-pointer ${
                    isSelected
                      ? isReconsiderationHighlighted
                        ? 'bg-rose-950/50 border-rose-500 shadow-lg shadow-rose-950/40 ring-1 ring-rose-400/50'
                        : 'bg-emerald-950/55 border-emerald-500 shadow-lg shadow-emerald-950/40 ring-1 ring-emerald-400/40'
                      : isReconsiderationHighlighted
                      ? 'bg-rose-950/25 border-rose-700/70 hover:border-rose-500'
                      : 'bg-slate-950/75 border-slate-800 hover:border-slate-600'
                  }`}
                >
                  <div className="space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <span
                        className={`text-xs sm:text-sm font-extrabold ${
                          isSelected ? 'text-white' : 'text-slate-100'
                        }`}
                      >
                        {opt.title}
                      </span>
                      {isReconsiderationHighlighted ? (
                        <span className="shrink-0 px-2 py-0.5 rounded bg-rose-500/20 border border-rose-400/50 text-rose-200 text-[10px] font-extrabold">
                          مُبرز — بعد القطعية
                        </span>
                      ) : isRecommended ? (
                        <span className="shrink-0 px-2 py-0.5 rounded bg-amber-500/20 border border-amber-400/40 text-amber-200 text-[10px] font-bold">
                          الأنسب للقضية
                        </span>
                      ) : null}
                    </div>
                    <p className="text-[11px] text-amber-300/90 font-semibold">{opt.subtitle}</p>
                    <p className="text-[11px] text-slate-400 leading-relaxed">{opt.description}</p>
                  </div>

                  <div className="pt-2 border-t border-slate-800/80 text-[10px] text-emerald-400/90 font-medium">
                    {opt.statutoryContext}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Supplementary 3 Models */}
        <div className="space-y-2.5 pt-2 border-t border-slate-800/80">
          <div className="text-xs font-bold text-slate-300 flex items-center gap-1.5">
            <Wrench className="w-3.5 h-3.5 text-amber-400" />
            <span>نماذج مساندة إضافية:</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
            {supplementaryOptions.map((opt) => {
              const isSelected = selectedType === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handleSelectMemoType(opt.id)}
                  className={`text-right p-3.5 rounded-xl border transition-all space-y-1 cursor-pointer ${
                    isSelected
                      ? 'bg-emerald-950/55 border-emerald-500 shadow-md ring-1 ring-emerald-400/40'
                      : 'bg-slate-950/60 border-slate-800 hover:border-slate-600'
                  }`}
                >
                  <div className="text-xs font-bold text-white flex items-center justify-between gap-2">
                    <span>{opt.title}</span>
                    {isSelected && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />}
                  </div>
                  <p className="text-[11px] text-slate-400 leading-relaxed">{opt.description}</p>
                  <div className="text-[10px] text-amber-300/85 pt-1">{opt.statutoryContext}</div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Explicit Deadline Warning if user selects Appeal on a Final / Expired Judgment */}
        {selectedType === 'appeal_brief' && isFinalOrExceeded && (
          <div className="p-3.5 rounded-xl bg-rose-950/40 border border-rose-700/60 text-xs text-rose-200 flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <div className="font-bold text-rose-100">
                تنبيه نظامي قبل صياغة الاستئناف: الصك يبدو متجاوزاً لمدة الاعتراض أو مكتسباً للقطعية
              </div>
              <p className="text-[11px] text-rose-200/90 leading-relaxed">
                يُرجى التحقق من تاريخ استلام الصك في بوابة ناجز. إذا انقضت مدة الاستئناف (30 يوماً أو 10 أيام للمستعجل)، فإن المسار النظامي المتاح هو «التماس إعادة النظر» عند توافر سببه أو أحد البدائل النظامية المستقلة.
              </p>
              <button
                type="button"
                onClick={() => handleSelectMemoType('reconsideration_petition')}
                className="mt-1 inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-rose-700 hover:bg-rose-600 text-white text-[11px] font-bold transition-colors cursor-pointer"
              >
                <ShieldAlert className="w-3.5 h-3.5" />
                <span>الانتقال إلى «مذكرة التماس إعادة نظر»</span>
              </button>
            </div>
          </div>
        )}

        {/* Party Role Selector inside Drafting Studio */}
        <div className="pt-2 border-t border-slate-800/80 space-y-2">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <label className="text-xs font-bold text-slate-200">
              هل أنت المدّعي أم المدّعى عليه؟
            </label>
            <span className="text-[11px] text-amber-300/90 font-semibold">
              الصفة الحالية: {getUserPartyRoleLabel(partyRole)}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                { id: 'plaintiff', label: 'المدّعي' },
                { id: 'defendant', label: 'المدّعى عليه' },
                { id: 'unspecified', label: 'غير محدد' },
              ] as Array<{ id: UserPartyRole; label: string }>
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  setPartyRole(opt.id);
                  setRoleTouched(false);
                }}
                className={`px-3 py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                  partyRole === opt.id
                    ? 'bg-emerald-950/60 border-emerald-500 text-white shadow-sm'
                    : 'bg-slate-950/75 border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-600'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Contextual Inputs */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 border-t border-slate-800/80">
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1">
              صفة مقدم المذكرة:
            </label>
            <input
              type="text"
              value={clientRole}
              onChange={(e) => {
                setRoleTouched(true);
                setClientRole(e.target.value);
              }}
              placeholder={getDefaultClientRoleForParty(selectedType, partyRole)}
              className="w-full bg-slate-950 border border-slate-700 focus:border-emerald-500 rounded-xl px-3 py-2 text-xs text-slate-100 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1">
              ملاحظات أو طلبات خاصة يرغب بإبرازها (اختياري):
            </label>
            <input
              type="text"
              value={userNotes}
              onChange={(e) => setUserNotes(e.target.value)}
              placeholder="مثال: التركيز على طلب ندب خبير آخر / طلب وقف التنفيذ / تصحيح خطأ حسابي محدد..."
              className="w-full bg-slate-950 border border-slate-700 focus:border-emerald-500 rounded-xl px-3 py-2 text-xs text-slate-100 focus:outline-none"
            />
          </div>
        </div>

        {/* Dedicated Reconsideration Fields (Reason + Knowledge Date) */}
        {selectedType === 'reconsideration_petition' && (
          <div className="p-4 rounded-xl bg-amber-950/20 border border-amber-700/40 space-y-3">
            <div className="flex items-center gap-2 text-xs font-bold text-amber-300">
              <Clock className="w-4 h-4 shrink-0" />
              <span>بيانات التماس إعادة النظر (المادتان 200-201 مرافعات شرعية / المادة 204 إجراءات جزائية)</span>
            </div>
            <p className="text-[11px] text-slate-300 leading-relaxed">
              تُحسب مدة الـ (30) يوماً من تاريخ العلم الفعلي بالسبب. إن لم يتوفر سبب محدد في الصك يمكنك ترك الحقل فارغاً ليبين النظام ذلك صراحة ويعرض البدائل النظامية في خانة الملاحظات المستقلة.
            </p>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="md:col-span-2">
                <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                  سبب الالتماس المعتبر نظاماً (اختياري — أو اختر من الحالات الحصرية أدناه):
                </label>
                <input
                  type="text"
                  value={reconsiderationReasonInput}
                  onChange={(e) => setReconsiderationReasonInput(e.target.value)}
                  placeholder="مثال: الحصول بعد الحكم على أوراق قاطعة في الدعوى تعذر إبرازها قبل الحكم..."
                  className="w-full bg-slate-950 border border-slate-700 focus:border-amber-500 rounded-xl px-3 py-2 text-xs text-slate-100 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                  تاريخ العلم بالسبب (اختياري):
                </label>
                <input
                  type="text"
                  value={knowledgeDateInput}
                  onChange={(e) => setKnowledgeDateInput(e.target.value)}
                  placeholder="مثال: 1446/08/15هـ"
                  className="w-full bg-slate-950 border border-slate-700 focus:border-amber-500 rounded-xl px-3 py-2 text-xs text-slate-100 focus:outline-none"
                />
              </div>
            </div>
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-[10px] text-slate-400">أسباب المادة (200) السريعة:</span>
              {SEVEN_RECONSIDERATION_GROUNDS.map((g) => (
                <button
                  key={g.code}
                  type="button"
                  onClick={() => setReconsiderationReasonInput(`${g.title} — ${g.statutoryText}`)}
                  className="px-2 py-0.5 rounded bg-slate-900 hover:bg-amber-900/40 border border-slate-700 hover:border-amber-600/50 text-[10px] text-slate-300 hover:text-amber-200 transition-colors cursor-pointer"
                >
                  ({g.code}) {g.title}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Live Procedure & Statute Suitability Check before drafting */}
        {liveSuitability && liveSuitability.level !== 'compatible' && (
          <div
            className={`p-3.5 rounded-xl border text-xs space-y-2 ${
              liveSuitability.level === 'mismatch'
                ? 'bg-rose-950/35 border-rose-600/60 text-rose-100'
                : 'bg-amber-950/35 border-amber-600/50 text-amber-100'
            }`}
          >
            <div className="flex items-start justify-between gap-2 flex-wrap">
              <div className="flex items-start gap-2">
                <AlertTriangle
                  className={`w-4 h-4 shrink-0 mt-0.5 ${
                    liveSuitability.level === 'mismatch' ? 'text-rose-400' : 'text-amber-400'
                  }`}
                />
                <div className="space-y-1">
                  <div className="font-extrabold">{liveSuitability.title}</div>
                  <p className="leading-relaxed text-[11px] opacity-95">{liveSuitability.summary}</p>
                </div>
              </div>
              {liveSuitability.suggestedAlternativeMemo &&
                liveSuitability.suggestedAlternativeMemo !== selectedType && (
                  <button
                    type="button"
                    onClick={() => handleSelectMemoType(liveSuitability.suggestedAlternativeMemo!)}
                    className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-amber-500/50 text-amber-200 text-[11px] font-bold transition-colors cursor-pointer shrink-0"
                  >
                    التبديل إلى:{' '}
                    {LEGAL_MEMO_OPTIONS.find((o) => o.id === liveSuitability.suggestedAlternativeMemo)
                      ?.shortTitle || 'البديل الملائم'}
                  </button>
                )}
            </div>
          </div>
        )}

        {/* Generate CTA */}
        <div className="flex items-center justify-between flex-wrap gap-3 pt-1">
          <div className="text-[11px] text-slate-400 flex items-center gap-1.5">
            <Info className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span>النتيجة مسودة قابلة للتعديل المباشر والنسخ والطباعة والتصدير بصيغة Word</span>
          </div>

          <button
            type="button"
            onClick={() => handleGenerate()}
            disabled={isGenerating}
            className="px-6 py-2.5 rounded-xl bg-gradient-to-r from-emerald-700 via-emerald-600 to-amber-700 hover:from-emerald-600 hover:to-amber-600 disabled:opacity-50 text-white font-bold text-xs sm:text-sm shadow-lg shadow-emerald-950/50 flex items-center gap-2 transition-all cursor-pointer"
          >
            {isGenerating ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>جارٍ صياغة «{currentOption.shortTitle}»...</span>
              </>
            ) : (
              <>
                <Sparkles className="w-4 h-4 text-amber-300" />
                <span>صياغة «{currentOption.shortTitle}» الآن</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Error Message */}
      {errorMessage && (
        <div className="p-3.5 rounded-xl bg-rose-950/40 border border-rose-700/60 text-xs text-rose-200 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* Output Area: Suitability Check + Ambiguities + Deadline Alert + Advisory + Editable Sheet */}
      {draftResult && (
        <div className="space-y-4">
          {/* 0. Procedure & Statute Suitability Check */}
          {draftResult.procedureSuitabilityAlert && (
            <div
              className={`p-4 rounded-xl border text-xs space-y-2.5 shadow-md ${
                draftResult.procedureSuitabilityAlert.level === 'mismatch'
                  ? 'bg-rose-950/40 border-rose-600/60 text-rose-100'
                  : draftResult.procedureSuitabilityAlert.level === 'review_needed'
                  ? 'bg-amber-950/35 border-amber-600/50 text-amber-100'
                  : 'bg-emerald-950/30 border-emerald-700/50 text-emerald-100'
              }`}
            >
              <div className="flex items-start justify-between gap-3 flex-wrap">
                <div className="flex items-start gap-2.5">
                  {draftResult.procedureSuitabilityAlert.level === 'compatible' ? (
                    <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                  ) : (
                    <ShieldAlert
                      className={`w-4 h-4 shrink-0 mt-0.5 ${
                        draftResult.procedureSuitabilityAlert.level === 'mismatch'
                          ? 'text-rose-400'
                          : 'text-amber-400'
                      }`}
                    />
                  )}
                  <div className="space-y-1">
                    <div className="font-extrabold">
                      {draftResult.procedureSuitabilityAlert.title}
                    </div>
                    <p className="leading-relaxed opacity-95">
                      {draftResult.procedureSuitabilityAlert.summary}
                    </p>
                  </div>
                </div>
                {draftResult.procedureSuitabilityAlert.suggestedAlternativeMemo &&
                  draftResult.procedureSuitabilityAlert.suggestedAlternativeMemo !==
                    draftResult.memoTypeId && (
                    <button
                      type="button"
                      onClick={() =>
                        handleGenerate(
                          draftResult.procedureSuitabilityAlert!.suggestedAlternativeMemo!
                        )
                      }
                      disabled={isGenerating}
                      className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-amber-500/60 text-amber-200 text-[11px] font-bold transition-colors cursor-pointer shrink-0"
                    >
                      صياغة البديل الملائم:{' '}
                      {LEGAL_MEMO_OPTIONS.find(
                        (o) =>
                          o.id === draftResult.procedureSuitabilityAlert?.suggestedAlternativeMemo
                      )?.shortTitle || 'البديل النظامي'}
                    </button>
                  )}
              </div>
              {draftResult.procedureSuitabilityAlert.recommendedStatutes?.length > 0 && (
                <div className="pt-1 border-t border-white/10 text-[11px] opacity-90">
                  <span className="font-bold">الأنظمة والمواد الملائمة لطبيعة الصك: </span>
                  <span>
                    {draftResult.procedureSuitabilityAlert.recommendedStatutes.join(' • ')}
                  </span>
                </div>
              )}
              <div className="text-[11px] opacity-90">
                <span className="font-bold">التوجيه الإجرائي: </span>
                <span>{draftResult.procedureSuitabilityAlert.suggestedActionText}</span>
              </div>
            </div>
          )}

          {/* 0.5. Detected Ambiguities & Calculation Points from Deed */}
          {draftResult.detectedAmbiguities && draftResult.detectedAmbiguities.length > 0 && (
            <div className="p-4 rounded-xl bg-slate-900 border border-amber-700/40 text-xs space-y-2.5 shadow-md">
              <div className="font-extrabold text-amber-300 flex items-center gap-2">
                <Scale className="w-4 h-4 shrink-0" />
                <span>
                  نقاط الإيضاح والحساب المستخرجة من نص الصك وما يلزم التحقق منه في ملف القضية (
                  {draftResult.detectedAmbiguities.length}):
                </span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {draftResult.detectedAmbiguities.map((item, idx) => (
                  <div
                    key={idx}
                    className="p-3 rounded-lg bg-slate-950/80 border border-slate-800 space-y-1"
                  >
                    <div className="font-bold text-emerald-300">
                      {idx + 1}. {item.topic}
                    </div>
                    <p className="text-[11px] text-slate-200 leading-relaxed">
                      <span className="text-slate-400 font-semibold">من نص الصك: </span>
                      {item.detailsFromDeed}
                    </p>
                    <p className="text-[11px] text-amber-200/90 leading-relaxed">
                      <span className="text-amber-400 font-semibold">يلزم التحقق من: </span>
                      {item.verificationNeeded}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 1. Explicit Deadline Alert (for Appeal or Reconsideration) */}
          {draftResult.deadlineAlert && (
            <div className="p-4 rounded-xl bg-amber-950/35 border border-amber-600/50 text-xs text-amber-100 flex items-start gap-2.5 shadow-md">
              <Clock className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <div className="font-extrabold text-amber-300">تنبيه صريح بشأن المدة النظامية:</div>
                <p className="leading-relaxed">{draftResult.deadlineAlert}</p>
              </div>
            </div>
          )}

          {/* 2. Independent Advisory Notes Box (Shown for Reconsideration without clear reason or post-finality) */}
          {draftResult.independentAdvisoryNotes?.show && (
            <div className="bg-gradient-to-br from-rose-950/40 via-slate-900 to-amber-950/30 border-2 border-amber-500/50 rounded-2xl p-5 space-y-4 shadow-xl">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-500/40 text-amber-300 flex items-center justify-center shrink-0">
                  <ShieldAlert className="w-5 h-5" />
                </div>
                <div className="space-y-1">
                  <h4 className="text-sm sm:text-base font-extrabold text-amber-200">
                    {draftResult.independentAdvisoryNotes.title}
                  </h4>
                  <p className="text-xs text-slate-200 leading-relaxed">
                    {draftResult.independentAdvisoryNotes.summary}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {(Array.isArray(draftResult.independentAdvisoryNotes.alternatives)
                  ? draftResult.independentAdvisoryNotes.alternatives
                  : []
                ).map((alt, idx) => (
                  <div
                    key={idx}
                    className="bg-slate-950/80 border border-slate-800 rounded-xl p-3.5 space-y-1.5"
                  >
                    <div className="text-xs font-extrabold text-emerald-300">{alt.title}</div>
                    <div className="text-[10px] text-amber-300/90 font-semibold">
                      السند: {alt.statutoryBasis}
                    </div>
                    <p className="text-[11px] text-slate-300 leading-relaxed">{alt.guidance}</p>
                  </div>
                ))}
              </div>

              <div className="flex items-center gap-2 flex-wrap pt-1 border-t border-slate-800/80">
                <span className="text-[11px] text-slate-400">صياغة بديل نظامي مباشر:</span>
                <button
                  type="button"
                  onClick={() => handleGenerate('correction_interpretation_request')}
                  disabled={isGenerating}
                  className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-emerald-900/60 text-emerald-200 border border-emerald-700/50 text-[11px] font-bold transition-colors cursor-pointer"
                >
                  صياغة طلب تصحيح أو تفسير حكم (م 171-173)
                </button>
              </div>
            </div>
          )}

          {/* 3. Missing Fields Checklist (Zero-Hallucination Audit) */}
          {draftResult.missingFieldsDetected && draftResult.missingFieldsDetected.length > 0 && (
            <div className="p-3.5 rounded-xl bg-slate-900 border border-slate-700/80 text-xs space-y-2">
              <div className="font-bold text-amber-300 flex items-center gap-1.5">
                <FileText className="w-3.5 h-3.5" />
                <span>بيانات لم ترد في المستند ووُضع لها فراغ استكمال من ملف القضية:</span>
              </div>
              <div className="flex items-center gap-1.5 flex-wrap">
                {draftResult.missingFieldsDetected.map((field, idx) => (
                  <span
                    key={idx}
                    className="px-2.5 py-0.5 rounded-md bg-slate-950 border border-slate-700 text-[11px] text-slate-300"
                  >
                    {field}
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* 4. Editable Memorandum Sheet + Copy / Print / Word Toolbar */}
          <div className="bg-slate-900 border border-emerald-800/50 rounded-2xl p-4 sm:p-5 space-y-3 shadow-xl">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800 pb-3">
              <div className="space-y-0.5">
                <div className="text-sm sm:text-base font-extrabold text-white flex items-center gap-2">
                  <Edit3 className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span>{draftResult.memoTitle}</span>
                </div>
                <div className="text-[11px] text-slate-400 flex items-center gap-2 flex-wrap">
                  <span>مسودة قابلة للتعديل المباشر أدناه • عدد الكلمات: {wordCount} كلمة</span>
                  {savedToArchive && (
                    <span className="px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 font-semibold">
                      حُفظت في أرشيفك الخاص
                    </span>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={handleCopy}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-bold text-slate-100 border border-slate-700 transition-colors cursor-pointer"
                >
                  {isCopied ? (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                      <span className="text-emerald-300">تم النسخ</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5 text-amber-300" />
                      <span>نسخ المذكرة</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={handlePrint}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-bold text-slate-100 border border-slate-700 transition-colors cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5 text-amber-400" />
                  <span>طباعة رسمية</span>
                </button>

                <button
                  type="button"
                  onClick={handleExportWord}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-600 text-xs font-bold text-white shadow-sm transition-colors cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{isWordDownloaded ? 'تم تصدير Word!' : 'تصدير Word (.doc)'}</span>
                </button>

                {editableText !== draftResult.draftText && (
                  <button
                    type="button"
                    onClick={() => setEditableText(draftResult.draftText)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-950 hover:bg-slate-800 text-[11px] font-semibold text-slate-300 border border-slate-700 transition-colors cursor-pointer"
                    title="استعادة النص الأصلي المولّد"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>استعادة</span>
                  </button>
                )}
              </div>
            </div>

            <div className="bg-slate-950 border border-slate-800 rounded-xl p-4 sm:p-6 shadow-inner">
              <textarea
                rows={22}
                value={editableText}
                onChange={(e) => setEditableText(e.target.value)}
                className="w-full bg-transparent text-slate-100 text-xs sm:text-sm leading-loose font-sans focus:outline-none resize-y"
              />
            </div>

            {/* Mandatory Short Disclaimer Bar */}
            <div className="p-3 rounded-xl bg-amber-950/25 border border-amber-700/40 text-[11px] text-amber-200/95 flex items-start gap-2 leading-relaxed">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <span>{draftResult.disclaimer || MEMO_MANDATORY_DISCLAIMER}</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

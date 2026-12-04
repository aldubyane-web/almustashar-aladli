import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  Sparkles,
  Printer,
  Copy,
  CheckCircle2,
  Gavel,
  Edit3,
  Download,
  ShieldAlert,
  AlertTriangle,
} from 'lucide-react';
import { DetailedDeedAnalysis, LegalMemoContext } from '../types/legal';
import { exportJudicialTextToWord, printJudicialDocument } from '../utils/wordExport';
import {
  draftLegalMemorandumClient,
  generateAppealBriefClient,
} from '../utils/geminiClientService';
import {
  detectDeedNature,
  evaluateProcedureAndStatuteSuitability,
  generateZeroHallucinationFallbackMemo,
  hasMeaningfulMemoSource,
  MEMO_MISSING_PLACEHOLDER,
} from '../utils/legalMemoTemplates';

interface AppealBriefModalProps {
  isOpen: boolean;
  onClose: () => void;
  deed: DetailedDeedAnalysis | null;
}

function buildContextFromDetailedDeed(deed: DetailedDeedAnalysis): LegalMemoContext {
  const plaintiff =
    deed.parties?.plaintiffs?.[0]?.name || deed.parties?.publicProsecutor?.name || undefined;
  const defendant = deed.parties?.defendants?.[0]?.name || undefined;
  const groundsText = deed.reasoningAndGrounds?.judicialGrounds
    ?.map((g) => g.groundText)
    .filter(Boolean)
    .join('\n- ');
  const finalityText = [
    deed.currentStanding?.status,
    deed.verdict?.executability,
    deed.appealDeadline?.deadlineNotes,
  ]
    .filter(Boolean)
    .join(' — ');

  return {
    sourceLabel: 'صك الحكم المحلل',
    caseNumber: deed.originalCaseNumber || deed.deedNumber || undefined,
    deedNumber: deed.deedNumber || undefined,
    courtName: deed.courtName || undefined,
    circuitName: deed.circuitName || deed.circuitType || undefined,
    caseClassification: deed.circuitType || deed.legalQualification?.disputeNature || undefined,
    hijriDate: deed.deedDate || undefined,
    gregorianDate: deed.deedDateGregorian || undefined,
    receiptDate: deed.receiptDate || undefined,
    plaintiff,
    defendant,
    claimsOrCharges: deed.caseFacts?.claimSummary || undefined,
    verbatimFacts: [deed.caseFacts?.claimSummary, deed.caseFacts?.responseSummary]
      .filter(Boolean)
      .join('\n') || undefined,
    verbatimVerdict: deed.verdict?.pronouncedText || undefined,
    finalityAndEnforcementStatus: finalityText || undefined,
    reasoningSummary: groundsText ? `- ${groundsText}` : undefined,
    reasoningDefects: deed.reasoningAndGrounds?.reasoningDefects || [],
    expertReportDetails: deed.reasoningAudit?.expertReportAssessment || undefined,
    explicitStatutesInDocument: deed.legalQualification?.explicitArticlesInDeed || [],
    isJudgmentDeed: true,
    isFinalOrDeadlineExceeded: Boolean(
      deed.currentStanding?.isFinal ||
        deed.currentStanding?.isDeadlineExceeded ||
        deed.postDeadlineAdvisory?.isTriggered
    ),
    isUrgent: Boolean(deed.appealDeadline?.isUrgent),
    appealDaysAllowed: deed.appealDeadline?.daysAllowed || 30,
    deadlineStatusLabel: deed.currentStanding?.status || deed.verdict?.executability,
    deadlineStatusDetail: deed.appealDeadline?.deadlineNotes,
  };
}

export const AppealBriefModal: React.FC<AppealBriefModalProps> = ({
  isOpen,
  onClose,
  deed,
}) => {
  const [appellantRole, setAppellantRole] = useState(
    'المستأنِف (أحد أطراف الدعوى / وكيله الشرعي)'
  );
  const [focusDefects, setFocusDefects] = useState('');
  const [appealBriefText, setAppealBriefText] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isCopied, setIsCopied] = useState(false);
  const [isWordDownloaded, setIsWordDownloaded] = useState(false);

  const deedContext = useMemo(
    () => (deed ? buildContextFromDetailedDeed(deed) : null),
    [deed]
  );
  const hasValidSource = useMemo(() => hasMeaningfulMemoSource(deedContext), [deedContext]);
  const nature = useMemo(
    () => (hasValidSource ? detectDeedNature(deedContext) : null),
    [hasValidSource, deedContext]
  );
  const suitability = useMemo(
    () =>
      hasValidSource && deedContext
        ? evaluateProcedureAndStatuteSuitability('appeal_brief', deedContext)
        : null,
    [hasValidSource, deedContext]
  );

  useEffect(() => {
    if (isOpen) {
      setAppealBriefText('');
      setErrorMessage(null);
    }
  }, [isOpen, deed?.deedNumber, deed?.originalCaseNumber]);

  if (!isOpen || !deed) return null;

  const handleGenerate = async () => {
    if (!hasValidSource || !deedContext) {
      setErrorMessage(
        'بيانات الصك غير مكتملة؛ يرجى رفع الصك كاملاً أو إدخال نصه قبل التوليد.'
      );
      return;
    }

    setIsGenerating(true);
    setErrorMessage(null);
    try {
      // إذا كان الحكم نهائياً أو استئنافياً أو من المحكمة العليا: نستخدم محرك المذكرات الديناميكي
      // الذي يُصدر بيان الحالة النهائية والبدائل النظامية بدلاً من لائحة استئناف تقليدية
      if (nature?.isFinal || nature?.isAppellate || nature?.isSupreme) {
        const drafted = await draftLegalMemorandumClient({
          memoTypeId: 'appeal_brief',
          context: deedContext,
          clientRole: appellantRole,
          userNotes: focusDefects.trim(),
        });
        setAppealBriefText(drafted.draftText);
        return;
      }

      const generated = await generateAppealBriefClient({
        detailedDeed: deed,
        appellantRole,
        focusDefects: focusDefects.trim(),
      });

      if (generated) {
        setAppealBriefText(generated);
        return;
      }

      const dynamicFallback = generateZeroHallucinationFallbackMemo({
        memoTypeId: 'appeal_brief',
        context: deedContext,
        clientRole: appellantRole,
        userNotes: focusDefects.trim(),
      });
      setAppealBriefText(dynamicFallback.draftText);
    } catch {
      const dynamicFallback = generateZeroHallucinationFallbackMemo({
        memoTypeId: 'appeal_brief',
        context: deedContext,
        clientRole: appellantRole,
        userNotes: focusDefects.trim(),
      });
      setAppealBriefText(dynamicFallback.draftText);
    } finally {
      setIsGenerating(false);
    }
  };

  const handleCopy = () => {
    navigator.clipboard.writeText(appealBriefText);
    setIsCopied(true);
    setTimeout(() => setIsCopied(false), 2500);
  };

  const handleDownloadWord = () => {
    if (!appealBriefText) return;
    const deedNumber = deed.deedNumber || deed.originalCaseNumber || 'صك_قضائي';
    const courtName = deed.courtName || 'الجهة القضائية المختصة';

    const success = exportJudicialTextToWord({
      filename: `لائحة_اعتراضية_صك_${deedNumber}`,
      title:
        nature?.isFinal || nature?.isAppellate
          ? `بيان الموقف النظامي والبدائل - صك رقم ${deedNumber}`
          : `لائحة اعتراضية استئنافية - صك رقم ${deedNumber}`,
      content: appealBriefText,
      courtName,
      caseNumber: deedNumber,
      parties: `المستأنف: ${appellantRole}`,
    });

    if (success) {
      setIsWordDownloaded(true);
      setTimeout(() => setIsWordDownloaded(false), 3000);
    }
  };

  const handlePrint = () => {
    if (!appealBriefText) return;
    const deedNumber = deed.deedNumber || deed.originalCaseNumber || MEMO_MISSING_PLACEHOLDER;
    const courtName = deed.courtName || 'الجهة القضائية المختصة';

    printJudicialDocument({
      title:
        nature?.isFinal || nature?.isAppellate
          ? `بيان الموقف النظامي والبدائل - صك رقم ${deedNumber}`
          : `لائحة اعتراضية استئنافية - صك رقم ${deedNumber}`,
      content: appealBriefText,
      courtName,
      caseNumber: deedNumber,
      parties: `المستأنف: ${appellantRole}`,
      appellantName: appellantRole,
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/80 backdrop-blur-sm overflow-y-auto"
      dir="rtl"
    >
      <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-4xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between bg-slate-950/80">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-400 flex items-center justify-center">
              <Gavel className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-bold text-white flex items-center gap-2 flex-wrap">
                <span>صائغ اللائحة الاعتراضية (مبني على وقائع الصك)</span>
                {nature && (
                  <span className="text-[10px] bg-amber-500/20 text-amber-300 border border-amber-500/30 px-2 py-0.5 rounded-md font-semibold">
                    {nature.natureLabel}
                  </span>
                )}
              </h2>
              <p className="text-xs text-slate-400">
                صياغة ديناميكية تستند مباشرةً إلى وقائع وأسباب ومنطوق الصك رقم ({deed.deedNumber || MEMO_MISSING_PLACEHOLDER})
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {suitability && suitability.level !== 'compatible' && (
            <div
              className={`p-4 rounded-xl border text-xs space-y-1.5 ${
                suitability.level === 'mismatch'
                  ? 'bg-rose-950/40 border-rose-600/60 text-rose-100'
                  : 'bg-amber-950/35 border-amber-600/50 text-amber-100'
              }`}
            >
              <div className="font-extrabold flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 shrink-0" />
                <span>{suitability.title}</span>
              </div>
              <p className="leading-relaxed opacity-95">{suitability.summary}</p>
              <p className="text-[11px] opacity-90">
                <strong>الأنظمة الملائمة لطبيعة الصك:</strong>{' '}
                {suitability.recommendedStatutes.join(' • ')}
              </p>
            </div>
          )}

          {/* Controls Bar */}
          <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-4 space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              <div>
                <span className="text-slate-400 block mb-1">المحكمة والدائرة المصدرة:</span>
                <div className="bg-slate-900 p-2.5 rounded-lg text-slate-200 border border-slate-800 font-semibold truncate">
                  {deed.courtName || MEMO_MISSING_PLACEHOLDER} (
                  {deed.circuitName || deed.circuitType || MEMO_MISSING_PLACEHOLDER})
                </div>
              </div>

              <div>
                <span className="text-slate-400 block mb-1">النظام الملائم ومدة الاعتراض:</span>
                <div className="bg-slate-900 p-2.5 rounded-lg text-amber-300 border border-slate-800 font-semibold truncate">
                  {suitability?.recommendedStatutes?.[0] || deed.appealDeadline?.statutoryBasis} (
                  {deed.appealDeadline?.daysAllowed || 30} يوماً)
                </div>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">
                صفة مقدم الطلب:
              </label>
              <input
                type="text"
                value={appellantRole}
                onChange={(e) => setAppellantRole(e.target.value)}
                className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-emerald-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">
                ملاحظات أو محاور إضافية من ملف القضية (اختياري):
              </label>
              <input
                type="text"
                value={focusDefects}
                onChange={(e) => setFocusDefects(e.target.value)}
                placeholder="اتركه فارغاً للاعتماد على الوقائع والأسباب المستخرجة من الصك المرفق فقط..."
                className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-emerald-500"
              />
            </div>

            {errorMessage && (
              <div className="p-3 rounded-lg bg-rose-950/40 border border-rose-700/60 text-xs text-rose-200 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                <span>{errorMessage}</span>
              </div>
            )}

            <div className="flex justify-end pt-1">
              <button
                type="button"
                onClick={handleGenerate}
                disabled={isGenerating}
                className="px-5 py-2 rounded-xl bg-gradient-to-r from-amber-600 to-emerald-700 hover:from-amber-500 hover:to-emerald-600 text-white font-bold text-xs shadow-md shadow-amber-950 flex items-center gap-2 disabled:opacity-50 cursor-pointer"
              >
                {isGenerating ? (
                  <>
                    <div className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    <span>جارٍ بناء الصياغة من وقائع الصك...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                    <span>
                      {nature?.isFinal || nature?.isAppellate
                        ? 'توليد بيان الموقف النظامي والبدائل'
                        : 'توليد مسودة اللائحة من وقائع الصك'}
                    </span>
                  </>
                )}
              </button>
            </div>
          </div>

          {appealBriefText ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <span className="text-xs font-bold text-slate-300 flex items-center gap-1.5">
                  <Edit3 className="w-3.5 h-3.5 text-emerald-400" />
                  <span>المسودة الجاهزة (قابلة للتعديل المباشر):</span>
                </span>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleCopy}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200 border border-slate-700 transition-colors cursor-pointer"
                  >
                    {isCopied ? (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                        <span>تم النسخ</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>نسخ</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={handleDownloadWord}
                    className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-600 text-white text-xs font-bold shadow-md transition-all cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>{isWordDownloaded ? 'تم التصدير!' : 'تصدير Word'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={handlePrint}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200 border border-slate-700 transition-colors cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5 text-amber-400" />
                    <span>طباعة</span>
                  </button>
                </div>
              </div>

              <div className="bg-slate-950 p-6 sm:p-8 rounded-xl border border-slate-800 shadow-inner">
                <textarea
                  rows={18}
                  value={appealBriefText}
                  onChange={(e) => setAppealBriefText(e.target.value)}
                  className="w-full bg-transparent text-slate-100 text-xs sm:text-sm font-sans leading-relaxed focus:outline-none resize-y border-none"
                />
              </div>
            </div>
          ) : (
            <div className="text-center py-10 border border-dashed border-slate-800 rounded-xl bg-slate-950/40 text-slate-400 space-y-2">
              <Gavel className="w-8 h-8 mx-auto text-slate-600" />
              <p className="text-xs font-medium">
                اضغط على زر التوليد لبناء مسودة ديناميكية مبنية حصراً على وقائع وأسباب ومنطوق الصك المرفق
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

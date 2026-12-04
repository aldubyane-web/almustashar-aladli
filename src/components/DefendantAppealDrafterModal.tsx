import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  Sparkles,
  Printer,
  Copy,
  CheckCircle2,
  Scale,
  Gavel,
  Edit3,
  AlertTriangle,
  Download,
  ShieldAlert,
  CheckSquare,
  Square,
  FileText,
} from 'lucide-react';
import { DetailedDeedAnalysis, AnalysisResult, LegalMemoContext } from '../types/legal';
import { exportJudicialTextToWord, printJudicialDocument } from '../utils/wordExport';
import { draftLegalMemorandumClient } from '../utils/geminiClientService';
import {
  buildMemoContextFromAnalysis,
  buildMemoContextFromDeedJson,
  detectDeedNature,
  evaluateProcedureAndStatuteSuitability,
  generateZeroHallucinationFallbackMemo,
  hasMeaningfulMemoSource,
  MEMO_MISSING_PLACEHOLDER,
} from '../utils/legalMemoTemplates';
import { analyzeDeedTextToStructuredResult } from '../utils/clientDeedAnalyzer';

interface DefendantAppealDrafterModalProps {
  isOpen: boolean;
  onClose: () => void;
  analysis: AnalysisResult | null;
  deed?: DetailedDeedAnalysis | null;
}

interface DynamicFocusOption {
  id: string;
  label: string;
  description: string;
  criminalOnly?: boolean;
  civilOrCommercialOnly?: boolean;
  expertOnly?: boolean;
}

const DYNAMIC_FOCUS_OPTIONS: DynamicFocusOption[] = [
  {
    id: 'reasoning_inadequacy',
    label: 'القصور في التسبيب وإغفال الدفوع الجوهرية',
    description: 'بيان عدم كفاية الأسباب التي بُني عليها المنطوق أو عدم الرد على دفوع جوهرية مؤثرة.',
  },
  {
    id: 'corrupt_deduction',
    label: 'الفساد في الاستدلال ومخالفة الثابت بالأوراق',
    description: 'إثبات أن النتيجة التي انتهى إليها الحكم لا تتفق مع المستندات أو الوقائع الواردة في الصك.',
  },
  {
    id: 'evidence_law',
    label: 'مخالفة قواعد الإثبات النظامية (نظام الإثبات)',
    description: 'مناقشة حجية المستندات أو الإقرار أو الشهادة أو الدليل الرقمي وفق نظام الإثبات السعودي.',
  },
  {
    id: 'contract_civil_terms',
    label: 'الخطأ في تفسير بنود العقد أو الالتزامات التعاقدية',
    description: 'مراجعة تطبيق نصوص العقد أو نظام المعاملات المدنية أو نظام المحاكم التجارية على الوقائع.',
    civilOrCommercialOnly: true,
  },
  {
    id: 'expert_report',
    label: 'مناقشة تقرير الخبير الفني / الهندسي / المحاسبي',
    description: 'إبراز الملاحظات الجوهرية على تقرير الخبرة الوارد في الصك وعدم مناقشة الاعتراضات عليه.',
    expertOnly: true,
  },
  {
    id: 'criminal_procedure',
    label: 'مراجعة سلامة الإجراءات الجزائية والضبط (للقضايا الجزائية فقط)',
    description: 'فحص الضمانات الإجرائية المقررة في نظام الإجراءات الجزائية استناداً للثابت في الصك فقط.',
    criminalOnly: true,
  },
];

export const DefendantAppealDrafterModal: React.FC<DefendantAppealDrafterModalProps> = ({
  isOpen,
  onClose,
  analysis,
  deed,
}) => {
  const [manualDeedText, setManualDeedText] = useState('');
  const [appellantName, setAppellantName] = useState('');
  const [selectedFocusIds, setSelectedFocusIds] = useState<string[]>([
    'reasoning_inadequacy',
    'corrupt_deduction',
  ]);
  const [userNotes, setUserNotes] = useState('');
  const [appealBriefText, setAppealBriefText] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isCopiedForNajiz, setIsCopiedForNajiz] = useState(false);
  const [isWordDownloaded, setIsWordDownloaded] = useState(false);

  const baseContext = useMemo<LegalMemoContext | null>(() => {
    if (analysis) {
      const mergedAnalysis: AnalysisResult = deed
        ? { ...analysis, detailedDeed: deed }
        : analysis;
      return buildMemoContextFromAnalysis(mergedAnalysis);
    }
    if (deed) {
      return buildMemoContextFromAnalysis({
        caseSummary: [deed.caseFacts?.claimSummary, deed.caseFacts?.responseSummary]
          .filter(Boolean)
          .join('\n'),
        caseNumber: deed.originalCaseNumber || deed.deedNumber || '',
        caseDate: deed.deedDate || '',
        jurisdiction: deed.courtName || '',
        parties: [
          ...(deed.parties?.plaintiffs || []),
          ...(deed.parties?.defendants || []),
          ...(deed.parties?.publicProsecutor ? [deed.parties.publicProsecutor] : []),
        ],
        arrestDetails: {
          authority: '',
          dateTime: '',
          location: '',
          circumstances: '',
        },
        proceduralLegality: {
          arrestLegality: '',
          detentionPeriods: '',
          isDetentionExceeded: false,
          hoursHeldByPolice: '',
          rightsObserved: '',
          proceduralViolations: [],
        },
        testimonyComparison: [],
        evidenceEvaluationUnderSaudiEvidenceLaw: {
          confessionAssessment: '',
          digitalEvidenceAssessment: '',
          witnessAssessment: '',
          officialDocumentsAssessment: '',
          statuteArticlesReferenced: deed.legalQualification?.explicitArticlesInDeed || [],
        },
        physicalEvidence: [],
        chargesAndStatutes: [],
        defenseStrategy: { formalDefenses: [], substantiveDefenses: [] },
        unclearOrMissingElements: [],
        disclaimer: '',
        detailedDeed: deed,
      });
    }
    if (manualDeedText.trim()) {
      const parsed = analyzeDeedTextToStructuredResult(manualDeedText.trim(), {
        userPartyRole: 'defendant',
      });
      const built = buildMemoContextFromDeedJson(parsed, 'defendant');
      return {
        ...built,
        sourceLabel: 'نص صك مُدخل يدوياً',
        rawTextExcerpt: manualDeedText.trim(),
        verbatimFacts: built.verbatimFacts || manualDeedText.trim(),
      };
    }
    return null;
  }, [analysis, deed, manualDeedText]);

  const hasValidSource = useMemo(() => hasMeaningfulMemoSource(baseContext), [baseContext]);
  const nature = useMemo(
    () => (hasValidSource ? detectDeedNature(baseContext) : null),
    [hasValidSource, baseContext]
  );
  const suitability = useMemo(
    () =>
      hasValidSource && baseContext
        ? evaluateProcedureAndStatuteSuitability('appeal_brief', baseContext)
        : null,
    [hasValidSource, baseContext]
  );

  const visibleFocusOptions = useMemo(() => {
    return DYNAMIC_FOCUS_OPTIONS.filter((opt) => {
      if (opt.criminalOnly && !nature?.isCriminal) return false;
      if (opt.civilOrCommercialOnly && nature?.isCriminal) return false;
      if (opt.expertOnly && !nature?.hasExpertReport) return false;
      return true;
    });
  }, [nature]);

  useEffect(() => {
    if (isOpen) {
      setAppellantName(baseContext?.defendant || '');
      setErrorMessage(null);
      setAppealBriefText('');
    }
  }, [isOpen, baseContext?.defendant, baseContext?.deedNumber, baseContext?.caseNumber]);

  if (!isOpen) return null;

  const toggleFocus = (id: string) => {
    setSelectedFocusIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleGenerateAppeal = async () => {
    if (!hasValidSource || !baseContext) {
      setErrorMessage(
        'يرجى أولاً إدخال أو لصق نص الصك وبيانات قضيتك الفعلية أعلاه قبل التوليد؛ لا يتم إنشاء أي لائحة افتراضية دون مستند.'
      );
      return;
    }

    setIsGenerating(true);
    setErrorMessage(null);

    const chosenFocusLabels = visibleFocusOptions
      .filter((opt) => selectedFocusIds.includes(opt.id))
      .map((opt) => `- ${opt.label}`);

    const combinedNotes = [
      chosenFocusLabels.length > 0
        ? `محاور التركيز المختارة من واقع الصك:\n${chosenFocusLabels.join('\n')}`
        : '',
      userNotes.trim() ? `ملاحظات إضافية من مقدم الطلب:\n${userNotes.trim()}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');

    const effectiveRole = appellantName.trim()
      ? `المدّعى عليه / المستأنِف: ${appellantName.trim()}`
      : 'المدّعى عليه / وكيله الشرعي';

    try {
      const drafted = await draftLegalMemorandumClient({
        memoTypeId: 'appeal_brief',
        context: baseContext,
        userPartyRole: 'defendant',
        clientRole: effectiveRole,
        userNotes: combinedNotes,
      });
      setAppealBriefText(drafted.draftText);
    } catch {
      const fallback = generateZeroHallucinationFallbackMemo({
        memoTypeId: 'appeal_brief',
        context: baseContext,
        userPartyRole: 'defendant',
        clientRole: effectiveRole,
        userNotes: combinedNotes,
      });
      setAppealBriefText(fallback.draftText);
    } finally {
      setIsGenerating(false);
    }
  };

  const handleCopyForNajiz = () => {
    if (!appealBriefText) return;
    const cleanText = appealBriefText
      .replace(/#{1,6}\s?/g, '')
      .replace(/\*\*/g, '')
      .trim();
    navigator.clipboard.writeText(cleanText);
    setIsCopiedForNajiz(true);
    setTimeout(() => setIsCopiedForNajiz(false), 3000);
  };

  const handleDownloadWord = () => {
    if (!appealBriefText) return;
    const caseNo = baseContext?.deedNumber || baseContext?.caseNumber || 'قضية';
    const courtLabel = baseContext?.courtName || 'الجهة القضائية المختصة';
    const success = exportJudicialTextToWord({
      filename: `مذكرة_اعتراض_صك_${caseNo}`,
      title:
        nature?.isFinal || nature?.isAppellate
          ? `بيان الموقف النظامي والبدائل - صك رقم ${caseNo}`
          : `لائحة اعتراضية - صك رقم ${caseNo}`,
      content: appealBriefText,
      courtName: courtLabel,
      caseNumber: caseNo,
      parties: `المدعي: ${baseContext?.plaintiff || MEMO_MISSING_PLACEHOLDER} | المدعى عليه: ${
        appellantName || baseContext?.defendant || MEMO_MISSING_PLACEHOLDER
      }`,
    });
    if (success) {
      setIsWordDownloaded(true);
      setTimeout(() => setIsWordDownloaded(false), 3000);
    }
  };

  const handlePrint = () => {
    if (!appealBriefText) return;
    const caseNo = baseContext?.deedNumber || baseContext?.caseNumber || MEMO_MISSING_PLACEHOLDER;
    printJudicialDocument({
      title:
        nature?.isFinal || nature?.isAppellate
          ? `بيان الموقف النظامي والبدائل - صك رقم ${caseNo}`
          : `لائحة اعتراضية - صك رقم ${caseNo}`,
      content: appealBriefText,
      courtName: baseContext?.courtName || 'الجهة القضائية المختصة',
      caseNumber: caseNo,
      parties: `المدعي: ${baseContext?.plaintiff || MEMO_MISSING_PLACEHOLDER} | المدعى عليه: ${
        appellantName || baseContext?.defendant || MEMO_MISSING_PLACEHOLDER
      }`,
      appellantName: appellantName || baseContext?.defendant || 'مقدم الطلب',
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/85 backdrop-blur-md overflow-y-auto"
      dir="rtl"
    >
      <div className="bg-slate-900 border border-amber-600/40 rounded-2xl w-full max-w-5xl max-h-[94vh] flex flex-col shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between bg-gradient-to-r from-slate-950 via-slate-900 to-amber-950/40">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-amber-600 to-emerald-700 flex items-center justify-center text-white shadow-md">
              <Scale className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-bold text-white flex items-center gap-2 flex-wrap">
                <span>صياغة اللائحة الاعتراضية أو بيان الحالة النهائية (ديناميكي من الصك)</span>
                {nature && (
                  <span className="text-[10px] bg-amber-500/20 text-amber-300 border border-amber-500/30 px-2 py-0.5 rounded-md font-semibold">
                    {nature.natureLabel}
                  </span>
                )}
              </h2>
              <p className="text-xs text-slate-300 mt-0.5">
                تُبنى الصياغة حصراً على وقائع وأطراف وأسباب ومنطوق الصك المرفق دون أي قوالب محفوظة مسبقاً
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

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5">
          {/* Source Input when no analyzed deed/analysis exists */}
          {!analysis && !deed && (
            <div className="bg-slate-950/80 border border-amber-700/50 rounded-xl p-4 space-y-2">
              <label className="text-xs font-bold text-amber-300 flex items-center gap-1.5">
                <FileText className="w-4 h-4" />
                <span>أدخل أو الصق نص الصك المرفق أولاً (مطلوب):</span>
              </label>
              <textarea
                rows={5}
                value={manualDeedText}
                onChange={(e) => {
                  setManualDeedText(e.target.value);
                  if (errorMessage) setErrorMessage(null);
                }}
                placeholder="الصق هنا نص صك الحكم كاملاً (المحكمة، رقم الصك والقضية، الأطراف، الوقائع، تقرير الخبير إن وُجد، الأسباب، المنطوق، وحالة القطعية)..."
                className="w-full bg-slate-900 border border-slate-700 focus:border-emerald-500 rounded-xl p-3 text-xs text-slate-100 leading-relaxed focus:outline-none resize-y"
              />
            </div>
          )}

          {/* Suitability & Finality Alert */}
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
                <strong>الأنظمة الملائمة:</strong> {suitability.recommendedStatutes.join(' • ')}
              </p>
            </div>
          )}

          {/* Extracted Deed Summary */}
          {hasValidSource && baseContext && (
            <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-4 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">
                    اسم مقدم الطلب (المدعى عليه / المستأنف):
                  </label>
                  <input
                    type="text"
                    value={appellantName}
                    onChange={(e) => setAppellantName(e.target.value)}
                    placeholder={MEMO_MISSING_PLACEHOLDER}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-amber-500"
                  />
                </div>
                <div>
                  <span className="block text-[11px] text-slate-400 mb-1">رقم الصك / القضية:</span>
                  <div className="bg-slate-900 border border-slate-800 rounded-lg px-3 py-2 text-slate-200 font-mono truncate">
                    {baseContext.deedNumber || baseContext.caseNumber || MEMO_MISSING_PLACEHOLDER}
                  </div>
                </div>
                <div>
                  <span className="block text-[11px] text-slate-400 mb-1">المحكمة المصدرة:</span>
                  <div className="bg-slate-900 border border-slate-800 rounded-lg px-3 py-2 text-slate-200 truncate">
                    {baseContext.courtName || MEMO_MISSING_PLACEHOLDER}
                  </div>
                </div>
              </div>

              {/* Dynamic Case-Specific Focus Options */}
              <div className="space-y-2 pt-2 border-t border-slate-800">
                <div className="text-xs font-bold text-emerald-300 flex items-center gap-1.5">
                  <Gavel className="w-4 h-4" />
                  <span>محاور التركيز النظامية الملائمة لطبيعة هذا الصك:</span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs text-slate-200">
                  {visibleFocusOptions.map((opt) => {
                    const checked = selectedFocusIds.includes(opt.id);
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => toggleFocus(opt.id)}
                        className="text-right flex items-start gap-2.5 p-2.5 rounded-lg bg-slate-900/80 border border-slate-800 hover:border-slate-700 cursor-pointer transition-colors"
                      >
                        <span className="mt-0.5 text-amber-400 shrink-0">
                          {checked ? (
                            <CheckSquare className="w-4 h-4" />
                          ) : (
                            <Square className="w-4 h-4 text-slate-600" />
                          )}
                        </span>
                        <span>
                          <strong className="block text-slate-100">{opt.label}</strong>
                          <span className="text-[11px] text-slate-400">{opt.description}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-[11px] text-slate-400 mb-1">
                  ملاحظات أو وقائع إضافية من ملف القضية يرغب المستخدم بإبرازها (اختياري):
                </label>
                <textarea
                  rows={2}
                  value={userNotes}
                  onChange={(e) => setUserNotes(e.target.value)}
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg p-2.5 text-xs text-slate-200 focus:outline-none focus:border-emerald-500"
                  placeholder="أضف أي ملاحظة دقيقة من ملف قضيتك الفعلية فقط (اتركه فارغاً للاكتفاء بما ورد في الصك)..."
                />
              </div>
            </div>
          )}

          {errorMessage && (
            <div className="p-3.5 rounded-xl bg-rose-950/40 border border-rose-700/60 text-xs text-rose-200 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
              <span>{errorMessage}</span>
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="button"
              onClick={handleGenerateAppeal}
              disabled={isGenerating}
              className="px-6 py-2.5 rounded-xl bg-gradient-to-r from-amber-600 to-emerald-700 hover:from-amber-500 hover:to-emerald-600 text-white font-bold text-xs sm:text-sm shadow-lg flex items-center gap-2 transition-all disabled:opacity-50 cursor-pointer"
            >
              {isGenerating ? (
                <>
                  <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  <span>جارٍ بناء الصياغة من وقائع الصك...</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4 text-amber-300" />
                  <span>
                    {nature?.isFinal || nature?.isAppellate
                      ? 'توليد بيان الموقف النظامي والبدائل من الصك'
                      : 'توليد اللائحة الاعتراضية من وقائع الصك'}
                  </span>
                </>
              )}
            </button>
          </div>

          {appealBriefText && (
            <div className="space-y-3 pt-2 border-t border-slate-800">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <span className="text-xs sm:text-sm font-bold text-white flex items-center gap-2">
                  <Edit3 className="w-4 h-4 text-emerald-400" />
                  <span>المسودة المبنية على وقائع الصك (قابلة للتعديل والنسخ):</span>
                </span>
                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={handleCopyForNajiz}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-bold cursor-pointer"
                  >
                    {isCopiedForNajiz ? (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5 text-amber-300" />
                        <span>تم النسخ!</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>نسخ لمنصة ناجز</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadWord}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-600 text-white text-xs font-bold cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>{isWordDownloaded ? 'تم التصدير!' : 'تصدير Word'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handlePrint}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold border border-slate-700 cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5 text-amber-400" />
                    <span>طباعة</span>
                  </button>
                </div>
              </div>
              <div className="bg-slate-950 p-5 sm:p-6 rounded-2xl border border-slate-800 shadow-inner">
                <textarea
                  rows={20}
                  value={appealBriefText}
                  onChange={(e) => setAppealBriefText(e.target.value)}
                  className="w-full bg-transparent text-slate-100 text-xs sm:text-sm font-sans leading-relaxed focus:outline-none resize-y border-none"
                />
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

import React, { useMemo, useState } from 'react';
import {
  Gavel,
  Scale,
  Calendar,
  Building2,
  Hash,
  Users,
  FileCheck2,
  AlertTriangle,
  Clock,
  Sparkles,
  FileText,
  Copy,
  CheckCircle2,
  ShieldAlert,
  ShieldCheck,
  HeartHandshake,
  Download,
  BookOpen,
  ListChecks,
} from 'lucide-react';
import { DetailedDeedAnalysis, AnalysisResult, PostDeadlineAdvisory } from '../types/legal';
import { exportJudicialTextToWord } from '../utils/wordExport';
import { PostDeadlineAdvisoryCard } from './PostDeadlineAdvisoryCard';
import {
  evaluateSaudiAppealDeadline,
  MISSING_DATA_PLACEHOLDER,
} from '../utils/saudiDeadlineChecker';
import {
  normalizeDetailedDeed,
  normalizePostDeadlineAdvisory,
} from '../utils/deedNormalization';

interface DeedVerdictAnalysisDashboardProps {
  analysis: AnalysisResult;
  onOpenAppealGenerator: (deed: DetailedDeedAnalysis) => void;
}

export const DeedVerdictAnalysisDashboard: React.FC<DeedVerdictAnalysisDashboardProps> = ({
  analysis,
  onOpenAppealGenerator,
}) => {
  const deed = analysis.detailedDeed;
  const deedVerdict = analysis.deedVerdict;

  const [activeDeedTab, setActiveDeedTab] = useState<
    | 'comprehensive_report'
    | 'deed_meta'
    | 'facts_claims'
    | 'reasoning_grounds'
    | 'verdict_pronouncement'
    | 'appeal_deadline'
  >('comprehensive_report');

  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [receiptDate, setReceiptDate] = useState<string>(() => {
    const d = new Date();
    return d.toISOString().split('T')[0];
  });
  const [userChangedReceiptDate, setUserChangedReceiptDate] = useState(false);

  // Deeply normalized deed structure so partial or missing fields never break any dashboard tab
  const effectiveDeed: DetailedDeedAnalysis = useMemo(
    () => normalizeDetailedDeed(deed, analysis),
    [deed, analysis]
  );

  // Deterministic deadline check comparing deed/receipt date with today + finality wording
  const deadlineCheck = useMemo(() => {
    return evaluateSaudiAppealDeadline({
      hijriDate: effectiveDeed.deedDate,
      gregorianDate: userChangedReceiptDate
        ? receiptDate
        : effectiveDeed.deedDateGregorian || analysis.caseDateGregorian,
      receiptDate: userChangedReceiptDate ? receiptDate : effectiveDeed.receiptDate,
      finalityText: `${effectiveDeed.verdict.executability} ${effectiveDeed.appealDeadline.deadlineNotes}`,
      verdictText: `${effectiveDeed.verdict.pronouncedText} ${analysis.caseSummary}`,
      courtName: effectiveDeed.courtName,
      isUrgent: effectiveDeed.appealDeadline.isUrgent,
      circuitType: effectiveDeed.circuitType,
      hasProceduralGaps:
        (effectiveDeed.reasoningAndGrounds.reasoningDefects?.length || 0) > 0,
    });
  }, [effectiveDeed, analysis, receiptDate, userChangedReceiptDate]);

  const effectiveAdvisory: PostDeadlineAdvisory = useMemo(() => {
    const isCriminal =
      effectiveDeed.circuitType === 'جزائية' ||
      `${effectiveDeed.courtName} ${effectiveDeed.circuitName}`.includes('جزائي');
    return normalizePostDeadlineAdvisory(effectiveDeed.postDeadlineAdvisory, deadlineCheck, {
      isCriminal,
      standingExceeded: Boolean(
        effectiveDeed.currentStanding?.isDeadlineExceeded || effectiveDeed.currentStanding?.isFinal
      ),
    });
  }, [effectiveDeed, deadlineCheck]);

  const [isDeedWordDownloaded, setIsDeedWordDownloaded] = useState(false);

  if (!deed && !deedVerdict) {
    return null;
  }

  const handleCopy = (text: string, key: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  const getCircuitBadge = (circuit: string) => {
    switch (circuit) {
      case 'تجارية':
        return 'bg-amber-500/15 text-amber-300 border-amber-500/30';
      case 'جزائية':
        return 'bg-rose-500/15 text-rose-300 border-rose-500/30';
      case 'عمالية':
        return 'bg-blue-500/15 text-blue-300 border-blue-500/30';
      case 'أحوال شخصية':
        return 'bg-purple-500/15 text-purple-300 border-purple-500/30';
      default:
        return 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30';
    }
  };

  const getClassificationBadge = (classification: string) => {
    switch (classification) {
      case 'براءة':
        return 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40';
      case 'رد دعوى':
        return 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40';
      case 'إدانة':
        return 'bg-rose-500/20 text-rose-300 border-rose-500/40';
      case 'إلزام مالي':
        return 'bg-amber-500/20 text-amber-300 border-amber-500/40';
      default:
        return 'bg-slate-700/40 text-slate-300 border-slate-600/40';
    }
  };

  const handleExportDeedToWord = () => {
    const recs = effectiveDeed.prioritizedRecommendations || [];
    const content = `
الموضوع: تقرير المستشار العدلي الشامل المتكامل لصك الحكم رقم (${effectiveDeed.deedNumber})

1. البيانات الأساسية الحرفية للصك:
- المحكمة والدائرة: ${effectiveDeed.courtName} (${effectiveDeed.circuitName})
- رقم صك الحكم: ${effectiveDeed.deedNumber}
- رقم القضية الأساسية: ${effectiveDeed.originalCaseNumber}
- تاريخ الصك (هجري): ${effectiveDeed.deedDate}
- تاريخ الصك (ميلادي): ${effectiveDeed.deedDateGregorian || MISSING_DATA_PLACEHOLDER}
- تصنيف الحكم: ${effectiveDeed.verdict.classification} (${effectiveDeed.verdict.executability})
- منطوق الحكم حرفياً:
"${effectiveDeed.verdict.pronouncedText}"

2. التكييف الشرعي والنظامي للنزاع:
- طبيعة النزاع: ${effectiveDeed.legalQualification?.disputeNature || effectiveDeed.circuitType}
- الأساس الشرعي: ${effectiveDeed.legalQualification?.shariaBasis || MISSING_DATA_PLACEHOLDER}
- الإطار النظامي: ${effectiveDeed.legalQualification?.statutoryFramework || MISSING_DATA_PLACEHOLDER}
- المواد النظامية المذكورة في الصك: ${
      effectiveDeed.legalQualification?.explicitArticlesInDeed?.length
        ? effectiveDeed.legalQualification.explicitArticlesInDeed.join(' | ')
        : MISSING_DATA_PLACEHOLDER
    }
- ملخص الدعوى: ${effectiveDeed.caseFacts.claimSummary}
- جواب المدعى عليه: ${effectiveDeed.caseFacts.responseSummary}

3. تحليل التسبيب القضائي ونقاط القوة والضعف في حيثيات الحكم:
- سلامة الاستدلال بالمواد: ${effectiveDeed.reasoningAudit?.statuteInferenceValidity || MISSING_DATA_PLACEHOLDER}
- تقييم تقارير الخبرة: ${effectiveDeed.reasoningAudit?.expertReportAssessment || MISSING_DATA_PLACEHOLDER}
- نقاط القوة:
${(effectiveDeed.reasoningAudit?.strengths || [MISSING_DATA_PLACEHOLDER])
  .map((s: string, i: number) => `  ${i + 1}. ${s}`)
  .join('\n')}
- نقاط الضعف والثغرات:
${(effectiveDeed.reasoningAudit?.weaknesses || effectiveDeed.reasoningAndGrounds.reasoningDefects || [MISSING_DATA_PLACEHOLDER])
  .map((w: string, i: number) => `  ${i + 1}. ${w}`)
  .join('\n')}

4. الموقف النظامي الراهن (قابل للاعتراض / قطعي):
- الحالة الراهنة: ${effectiveDeed.currentStanding?.status || deadlineCheck.statusLabel}
- المهلة النظامية: ${deadlineCheck.daysAllowed} يوماً (${deadlineCheck.isUrgent ? 'مستعجل' : 'عادي'})
- تفصيل الفحص التلقائي: ${deadlineCheck.statusDetail}

5. ملاحظات استشارية وحلول نظامية بعد فوات مدة الاعتراض (اكتساب الحكم القطعية):
- التماس إعادة النظر (${effectiveAdvisory.reconsiderationPetition.statutoryReference}): ${effectiveAdvisory.reconsiderationPetition.overallAssessment}
  قاعدة الميعاد: ${effectiveAdvisory.reconsiderationPetition.deadlineRule}
- طلب النقض أمام المحكمة العليا (${effectiveAdvisory.supremeCourtCassation.statutoryReference}): ${effectiveAdvisory.supremeCourtCassation.isApplicable} — ${effectiveAdvisory.supremeCourtCassation.conditionsAnalysis}
- تصحيح / تفسير الحكم أو دعوى مستقلة (${effectiveAdvisory.correctionOrIndependentClaim.statutoryReference}): ${effectiveAdvisory.correctionOrIndependentClaim.guidance}
- التسوية والصلح التنفيذي (${effectiveAdvisory.enforcementSettlementPath.statutoryReference}):
${effectiveAdvisory.enforcementSettlementPath.practicalSolutions.map((sol, i) => `  ${i + 1}. ${sol}`).join('\n')}

6. التوصيات العملية والخطوات الإجرائية القادمة مرتبة بالأولوية:
${(recs.length > 0
  ? recs.map(
      (r, i) =>
        `${i + 1}. [أولوية ${r.priority}] ${r.stepTitle}: ${r.actionDetails} (السند: ${r.statutoryBasis})`
    )
  : ['1. مراجعة محامٍ مرخص وتدقيق الصك عبر بوابة ناجز قبل اتخاذ الإجراء النظامي.']
).join('\n')}
    `.trim();

    const success = exportJudicialTextToWord({
      filename: `تقرير_تحليل_صك_${effectiveDeed.deedNumber}`,
      title: `تقرير التحليل القضائي لصك حكم رقم ${effectiveDeed.deedNumber}`,
      content,
      courtName: effectiveDeed.courtName,
      caseNumber: effectiveDeed.deedNumber,
      parties: `صادر من: ${effectiveDeed.circuitName}`,
    });

    if (success) {
      setIsDeedWordDownloaded(true);
      setTimeout(() => setIsDeedWordDownloaded(false), 3000);
    }
  };

  return (
    <div className="bg-slate-900/90 border border-slate-800 rounded-2xl shadow-xl overflow-hidden space-y-5 p-5 sm:p-7">
      {/* Top Banner: Court Deed Header */}
      <div className="bg-gradient-to-r from-slate-950 via-slate-900 to-emerald-950/40 p-4 sm:p-5 rounded-xl border border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 flex-wrap">
            <span
              className={`text-xs font-bold px-3 py-1 rounded-full border ${getCircuitBadge(
                effectiveDeed.circuitType
              )}`}
            >
              المحكمة ال{effectiveDeed.circuitType} • {effectiveDeed.courtLocation}
            </span>

            <span
              className={`text-xs font-bold px-3 py-1 rounded-full border ${getClassificationBadge(
                effectiveDeed.verdict.classification
              )}`}
            >
              تصنيف الحكم: {effectiveDeed.verdict.classification}
            </span>

            {effectiveDeed.appealDeadline.isUrgent && (
              <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-rose-500/20 text-rose-300 border border-rose-500/30">
                حكم مستعجل (10 أيام للاستئناف)
              </span>
            )}
          </div>

          <h3 className="text-base sm:text-lg font-bold text-white flex items-center gap-2">
            <Gavel className="w-5 h-5 text-amber-400" />
            <span>صك حكم قضائي: {effectiveDeed.courtName}</span>
          </h3>

          <div className="flex items-center gap-4 text-xs text-slate-400 flex-wrap">
            <span>
              رقم الصك: <strong className="text-slate-200 font-mono">{effectiveDeed.deedNumber}</strong>
            </span>
            <span>•</span>
            <span>
              رقم القضية الأساسية: <strong className="text-slate-200 font-mono">{effectiveDeed.originalCaseNumber}</strong>
            </span>
            <span>•</span>
            <span>
              تاريخ الصك: <strong className="text-slate-200 font-mono">{effectiveDeed.deedDate}</strong>
            </span>
          </div>
        </div>

        {/* Action Buttons: Word Export & Defendant Appeal Drafter */}
        <div className="shrink-0 self-start md:self-auto flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={handleExportDeedToWord}
            className="px-3.5 py-2.5 rounded-xl bg-blue-700 hover:bg-blue-600 text-white font-bold text-xs sm:text-sm shadow-md flex items-center gap-2 transition-all border border-blue-400/30"
            title="تصدير تقرير التحليل القضائي الكامل كملف Word رسمي جاهز للطباعة"
          >
            <Download className="w-4 h-4" />
            <span>{isDeedWordDownloaded ? 'تم تحميل (Word)!' : 'تصدير التحليل (Word)'}</span>
          </button>

          <button
            type="button"
            onClick={() => onOpenAppealGenerator(effectiveDeed)}
            className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-amber-600 to-emerald-700 hover:from-amber-500 hover:to-emerald-600 text-white font-bold text-xs sm:text-sm shadow-lg shadow-amber-950 flex items-center gap-2 transition-all border border-amber-400/30"
          >
            <HeartHandshake className="w-4 h-4 text-amber-200" />
            <span>توليد لائحة الاعتراض للمدعى عليه</span>
          </button>
        </div>
      </div>

      {/* Current Standing Status Strip & Auto Post-Deadline Advisory Panel */}
      <div
        className={`rounded-xl p-4 border flex flex-col lg:flex-row lg:items-center justify-between gap-3 ${
          deadlineCheck.isDeadlineExceeded || deadlineCheck.isFinalByText || deadlineCheck.isSupremeCourtFinal
            ? 'bg-rose-950/35 border-rose-700/60'
            : 'bg-emerald-950/25 border-emerald-700/50'
        }`}
      >
        <div className="space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <span
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-extrabold border ${
                deadlineCheck.isDeadlineExceeded || deadlineCheck.isFinalByText || deadlineCheck.isSupremeCourtFinal
                  ? 'bg-rose-500/20 text-rose-200 border-rose-500/40'
                  : 'bg-emerald-500/20 text-emerald-200 border-emerald-500/40'
              }`}
            >
              {deadlineCheck.isDeadlineExceeded || deadlineCheck.isFinalByText || deadlineCheck.isSupremeCourtFinal ? (
                <ShieldAlert className="w-3.5 h-3.5 text-rose-300" />
              ) : (
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-300" />
              )}
              <span>
                الموقف النظامي الراهن:{' '}
                {effectiveDeed.currentStanding?.status || deadlineCheck.statusLabel}
              </span>
            </span>
            <span className="text-[11px] font-semibold text-amber-300 bg-slate-950/80 border border-slate-800 px-2.5 py-1 rounded-lg">
              المهلة النظامية: {deadlineCheck.daysAllowed} {deadlineCheck.isUrgent ? 'أيام (مستعجل)' : 'يوماً (عادي)'}
            </span>
          </div>
          <p className="text-xs text-slate-200 leading-relaxed">{deadlineCheck.statusDetail}</p>
        </div>
        <div className="flex items-center gap-2.5 shrink-0 text-xs">
          <div className="bg-slate-950/80 border border-slate-800 rounded-xl px-3 py-1.5">
            <div className="text-[10px] text-slate-400">تاريخ اليوم</div>
            <div className="font-bold text-amber-300 font-mono">{deadlineCheck.todayGregorian}</div>
          </div>
          {deadlineCheck.daysElapsed !== null && (
            <div className="bg-slate-950/80 border border-slate-800 rounded-xl px-3 py-1.5">
              <div className="text-[10px] text-slate-400">المدة المنقضية</div>
              <div
                className={`font-extrabold ${
                  deadlineCheck.isDeadlineExceeded ? 'text-rose-300' : 'text-emerald-300'
                }`}
              >
                {Math.max(0, deadlineCheck.daysElapsed)} يوماً
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Automatic Independent Post-Deadline Advisory Panel */}
      {effectiveAdvisory.isTriggered && (
        <PostDeadlineAdvisoryCard
          advisory={effectiveAdvisory}
          deadlineCheck={deadlineCheck}
          deedDateLabel={
            effectiveDeed.deedDate !== MISSING_DATA_PLACEHOLDER
              ? `${effectiveDeed.deedDate}${
                  effectiveDeed.deedDateGregorian &&
                  effectiveDeed.deedDateGregorian !== MISSING_DATA_PLACEHOLDER
                    ? ` (${effectiveDeed.deedDateGregorian})`
                    : ''
                }`
              : effectiveDeed.deedDateGregorian || MISSING_DATA_PLACEHOLDER
          }
        />
      )}

      {/* Deed Tabs Bar */}
      <div className="flex items-center gap-1.5 border-b border-slate-800 pb-2 overflow-x-auto no-scrollbar">
        <button
          type="button"
          onClick={() => setActiveDeedTab('comprehensive_report')}
          className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition-colors whitespace-nowrap ${
            activeDeedTab === 'comprehensive_report'
              ? 'bg-emerald-700 text-white shadow-md'
              : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800'
          }`}
        >
          <BookOpen className="w-3.5 h-3.5 text-amber-300" />
          <span>تقرير المستشار الشامل (6 أقسام)</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveDeedTab('verdict_pronouncement')}
          className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition-colors whitespace-nowrap ${
            activeDeedTab === 'verdict_pronouncement'
              ? 'bg-amber-600 text-white shadow-md'
              : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800'
          }`}
        >
          <Gavel className="w-3.5 h-3.5" />
          <span>منطوق صك الحكم</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveDeedTab('appeal_deadline')}
          className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition-colors whitespace-nowrap ${
            activeDeedTab === 'appeal_deadline'
              ? 'bg-amber-600 text-white shadow-md'
              : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800'
          }`}
        >
          <Clock className="w-3.5 h-3.5 text-amber-300" />
          <span>مدد الاعتراض ({deadlineCheck.daysAllowed} يوماً)</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveDeedTab('reasoning_grounds')}
          className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition-colors whitespace-nowrap ${
            activeDeedTab === 'reasoning_grounds'
              ? 'bg-amber-600 text-white shadow-md'
              : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800'
          }`}
        >
          <Scale className="w-3.5 h-3.5" />
          <span>أسباب وتسبيب الحكم والثغرات</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveDeedTab('facts_claims')}
          className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition-colors whitespace-nowrap ${
            activeDeedTab === 'facts_claims'
              ? 'bg-amber-600 text-white shadow-md'
              : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800'
          }`}
        >
          <FileText className="w-3.5 h-3.5" />
          <span>وقائع الدعوى والدفوع</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveDeedTab('deed_meta')}
          className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition-colors whitespace-nowrap ${
            activeDeedTab === 'deed_meta'
              ? 'bg-amber-600 text-white shadow-md'
              : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800'
          }`}
        >
          <Users className="w-3.5 h-3.5" />
          <span>أطراف الدعوى وبيانات الصك</span>
        </button>
      </div>

      {/* Tab 0: Comprehensive 6-Part Consultant Report */}
      {activeDeedTab === 'comprehensive_report' && (
        <div className="space-y-5">
          {/* 1. البيانات الأساسية الحرفية للصك */}
          <div className="bg-slate-950/75 border border-slate-800 rounded-2xl p-5 space-y-4">
            <h4 className="text-sm sm:text-base font-extrabold text-emerald-400 flex items-center gap-2">
              <span className="w-6 h-6 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs flex items-center justify-center">
                1
              </span>
              <span>البيانات الأساسية الحرفية للصك (دون تحريف)</span>
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-3">
                <span className="text-slate-400 block mb-0.5">رقم الصك</span>
                <strong className="text-white">{effectiveDeed.deedNumber}</strong>
              </div>
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-3">
                <span className="text-slate-400 block mb-0.5">رقم القضية</span>
                <strong className="text-white">{effectiveDeed.originalCaseNumber}</strong>
              </div>
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-3">
                <span className="text-slate-400 block mb-0.5">المحكمة والدائرة</span>
                <strong className="text-white">
                  {effectiveDeed.courtName} — {effectiveDeed.circuitName}
                </strong>
              </div>
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-3">
                <span className="text-slate-400 block mb-0.5">التاريخ الهجري / الميلادي</span>
                <strong className="text-white">
                  {effectiveDeed.deedDate} /{' '}
                  {effectiveDeed.deedDateGregorian || MISSING_DATA_PLACEHOLDER}
                </strong>
              </div>
            </div>
            <div className="bg-slate-900 border border-amber-900/40 rounded-xl p-4 space-y-1.5">
              <div className="text-xs font-bold text-amber-300">منطوق الحكم حرفياً:</div>
              <p className="text-xs sm:text-sm text-white leading-relaxed whitespace-pre-line">
                {effectiveDeed.verdict.pronouncedText}
              </p>
            </div>
          </div>

          {/* 2. التكييف الشرعي والنظامي للنزاع */}
          <div className="bg-slate-950/75 border border-slate-800 rounded-2xl p-5 space-y-3">
            <h4 className="text-sm sm:text-base font-extrabold text-amber-300 flex items-center gap-2">
              <span className="w-6 h-6 rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-300 text-xs flex items-center justify-center">
                2
              </span>
              <span>التكييف الشرعي والنظامي للنزاع</span>
            </h4>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-3.5 space-y-1">
                <span className="text-emerald-400 font-bold block">طبيعة النزاع</span>
                <p className="text-slate-200 leading-relaxed">
                  {effectiveDeed.legalQualification?.disputeNature || effectiveDeed.circuitType}
                </p>
              </div>
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-3.5 space-y-1">
                <span className="text-amber-300 font-bold block">الأساس الشرعي والنظامي</span>
                <p className="text-slate-200 leading-relaxed">
                  {effectiveDeed.legalQualification?.shariaBasis ||
                    effectiveDeed.legalQualification?.statutoryFramework ||
                    MISSING_DATA_PLACEHOLDER}
                </p>
                {effectiveDeed.legalQualification?.statutoryFramework &&
                  effectiveDeed.legalQualification?.shariaBasis && (
                    <p className="text-slate-400 text-[11px] leading-relaxed pt-1 border-t border-slate-800">
                      {effectiveDeed.legalQualification.statutoryFramework}
                    </p>
                  )}
              </div>
            </div>
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-3.5 space-y-2">
              <span className="text-xs font-bold text-cyan-300 block">
                المواد النظامية المذكورة صراحةً في نص الصك:
              </span>
              <div className="flex flex-wrap gap-2">
                {(effectiveDeed.legalQualification?.explicitArticlesInDeed?.length
                  ? effectiveDeed.legalQualification.explicitArticlesInDeed
                  : effectiveDeed.reasoningAndGrounds.statutoryArticlesApplied?.length
                  ? effectiveDeed.reasoningAndGrounds.statutoryArticlesApplied
                  : [MISSING_DATA_PLACEHOLDER]
                ).map((art: string, i: number) => (
                  <span
                    key={i}
                    className="px-2.5 py-1 rounded-lg bg-slate-950 border border-cyan-800/50 text-[11px] text-cyan-200 font-semibold"
                  >
                    {art}
                  </span>
                ))}
              </div>
            </div>
          </div>

          {/* 3. تحليل التسبيب القضائي ونقاط القوة والضعف في حيثيات الحكم */}
          <div className="bg-slate-950/75 border border-slate-800 rounded-2xl p-5 space-y-4">
            <h4 className="text-sm sm:text-base font-extrabold text-cyan-300 flex items-center gap-2">
              <span className="w-6 h-6 rounded-lg bg-cyan-500/15 border border-cyan-500/30 text-cyan-300 text-xs flex items-center justify-center">
                3
              </span>
              <span>تحليل التسبيب القضائي ونقاط القوة والضعف في حيثيات الحكم</span>
            </h4>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-3.5 space-y-1">
                <span className="text-cyan-300 font-bold block">سلامة الاستدلال بالمواد النظامية</span>
                <p className="text-slate-200 leading-relaxed">
                  {effectiveDeed.reasoningAudit?.statuteInferenceValidity ||
                    MISSING_DATA_PLACEHOLDER}
                </p>
              </div>
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-3.5 space-y-1">
                <span className="text-amber-300 font-bold block">تقييم تقارير الخبرة والبينات الفنية</span>
                <p className="text-slate-200 leading-relaxed">
                  {effectiveDeed.reasoningAudit?.expertReportAssessment ||
                    MISSING_DATA_PLACEHOLDER}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              <div className="bg-emerald-950/20 border border-emerald-800/40 rounded-xl p-3.5 space-y-2">
                <span className="text-emerald-300 font-bold block">نقاط القوة في الحيثيات</span>
                <ul className="space-y-1.5 text-slate-200">
                  {(effectiveDeed.reasoningAudit?.strengths?.length
                    ? effectiveDeed.reasoningAudit.strengths
                    : [MISSING_DATA_PLACEHOLDER]
                  ).map((s: string, i: number) => (
                    <li key={i} className="flex items-start gap-2">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                      <span>{s}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="bg-rose-950/20 border border-rose-800/40 rounded-xl p-3.5 space-y-2">
                <span className="text-rose-300 font-bold block">نقاط الضعف والثغرات النظامية</span>
                <ul className="space-y-1.5 text-slate-200">
                  {(effectiveDeed.reasoningAudit?.weaknesses?.length
                    ? effectiveDeed.reasoningAudit.weaknesses
                    : effectiveDeed.reasoningAndGrounds.reasoningDefects?.length
                    ? effectiveDeed.reasoningAndGrounds.reasoningDefects
                    : ['لم تُرصد ثغرات إضافية خارج نص الصك المرفق.']
                  ).map((w: string, i: number) => (
                    <li key={i} className="flex items-start gap-2">
                      <AlertTriangle className="w-3.5 h-3.5 text-rose-400 shrink-0 mt-0.5" />
                      <span>{w}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>

          {/* 4. الموقف النظامي الراهن */}
          <div className="bg-slate-950/75 border border-slate-800 rounded-2xl p-5 space-y-2">
            <h4 className="text-sm sm:text-base font-extrabold text-white flex items-center gap-2">
              <span className="w-6 h-6 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs flex items-center justify-center">
                4
              </span>
              <span>الموقف النظامي الراهن (قابل للاعتراض / قطعي)</span>
            </h4>
            <p className="text-xs sm:text-sm text-slate-200 leading-relaxed">
              <strong className="text-amber-300">
                {effectiveDeed.currentStanding?.status || deadlineCheck.statusLabel}:
              </strong>{' '}
              {effectiveDeed.currentStanding?.summary || deadlineCheck.statusDetail}
            </p>
          </div>

          {/* 5. خانة الملاحظات والحلول البديلة (إذا لم تكن ظاهرة بالأعلى) */}
          {!effectiveAdvisory.isTriggered && (
            <div className="space-y-2.5">
              <div className="flex items-center gap-2 text-xs sm:text-sm font-extrabold text-amber-300">
                <span className="w-6 h-6 rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-300 text-xs flex items-center justify-center">
                  5
                </span>
                <span>خانة الملاحظات والحلول البديلة المستقلة (استرشادياً حال اكتساب القطعية)</span>
              </div>
              <PostDeadlineAdvisoryCard
                advisory={effectiveAdvisory}
                deadlineCheck={deadlineCheck}
                deedDateLabel={effectiveDeed.deedDate}
              />
            </div>
          )}

          {/* 6. التوصيات العملية والخطوات الإجرائية القادمة مرتبة بالأولوية */}
          <div className="bg-slate-950/75 border border-emerald-800/40 rounded-2xl p-5 space-y-3">
            <h4 className="text-sm sm:text-base font-extrabold text-emerald-300 flex items-center gap-2">
              <span className="w-6 h-6 rounded-lg bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-xs flex items-center justify-center">
                6
              </span>
              <ListChecks className="w-4 h-4" />
              <span>التوصيات العملية والخطوات الإجرائية القادمة مرتبة بالأولوية</span>
            </h4>
            <div className="space-y-2.5">
              {(effectiveDeed.prioritizedRecommendations?.length
                ? effectiveDeed.prioritizedRecommendations
                : [
                    {
                      priority: 'قصوى' as const,
                      stepTitle: 'تدقيق المواعيد عبر بوابة ناجز ومراجعة محامٍ مرخص',
                      actionDetails:
                        'التحقق من تاريخ إيداع نسخة الصك في بوابة ناجز وتجهيز المسار الإجرائي المناسب (استئناف / نقض / التماس / تسوية تنفيذية).',
                      statutoryBasis: 'نظام المرافعات الشرعية ونظام التنفيذ السعودي',
                    },
                  ]
              ).map((rec, idx) => (
                <div
                  key={idx}
                  className="bg-slate-900 border border-slate-800 rounded-xl p-3.5 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-xs sm:text-sm font-bold text-white">
                      {idx + 1}. {rec.stepTitle}
                    </span>
                    <span
                      className={`text-[10px] font-bold px-2.5 py-0.5 rounded-md border ${
                        rec.priority === 'قصوى'
                          ? 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                          : rec.priority === 'عالية'
                          ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                          : 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                      }`}
                    >
                      أولوية {rec.priority}
                    </span>
                  </div>
                  <p className="text-xs text-slate-300 leading-relaxed">{rec.actionDetails}</p>
                  <div className="text-[11px] text-amber-300/90">السند: {rec.statutoryBasis}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Tab 1: Verdict Pronouncement (منطوق الحكم) */}
      {activeDeedTab === 'verdict_pronouncement' && (
        <div className="space-y-4">
          <div className="bg-slate-950 p-5 sm:p-6 rounded-2xl border border-amber-900/40 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-amber-300 flex items-center gap-2">
                <Gavel className="w-4 h-4 text-amber-400" />
                <span>نص منطوق الحكم القضائي بحرفيته:</span>
              </span>

              <button
                type="button"
                onClick={() => handleCopy(effectiveDeed.verdict.pronouncedText, 'verdict')}
                className="flex items-center gap-1 text-[11px] text-slate-400 hover:text-white px-2.5 py-1 rounded bg-slate-900 border border-slate-800"
              >
                {copiedKey === 'verdict' ? (
                  <>
                    <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                    <span>تم النسخ</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3 h-3" />
                    <span>نسخ المنطوق</span>
                  </>
                )}
              </button>
            </div>

            <div className="bg-gradient-to-r from-amber-950/20 via-slate-900 to-slate-950 p-4 rounded-xl border border-slate-800 text-sm sm:text-base font-semibold text-slate-100 leading-relaxed font-sans">
              {effectiveDeed.verdict.pronouncedText}
            </div>

            <div className="flex items-center justify-between text-xs text-slate-400 pt-1">
              <span>الصفة الإجرائية: {effectiveDeed.verdict.executability}</span>
              <span className="text-emerald-400 font-mono">
                صادر طبقاً للأنظمة القضائية السعودية
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Tab 2: Appeal Deadline (مدد الاعتراض بالاستئناف) */}
      {activeDeedTab === 'appeal_deadline' && (() => {
        const daysAllowed = effectiveDeed.appealDeadline.daysAllowed || 30;
        const parsedReceipt = new Date(receiptDate);
        const expiryTime = !isNaN(parsedReceipt.getTime())
          ? parsedReceipt.getTime() + daysAllowed * 24 * 60 * 60 * 1000
          : Date.now() + daysAllowed * 24 * 60 * 60 * 1000;
        const expiryDate = new Date(expiryTime);
        const todayZero = new Date();
        todayZero.setHours(0, 0, 0, 0);
        const expiryZero = new Date(expiryDate);
        expiryZero.setHours(0, 0, 0, 0);
        const daysRemaining = Math.round((expiryZero.getTime() - todayZero.getTime()) / (1000 * 60 * 60 * 24));

        let urgencyColor = 'bg-emerald-950/60 border-emerald-700/60 text-emerald-300';
        let urgencyBadge = 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30';
        let urgencyText = `متبقي ${daysRemaining} يوماً على نهاية المهلة`;

        if (daysRemaining < 0) {
          urgencyColor = 'bg-rose-950/80 border-rose-700 text-rose-300';
          urgencyBadge = 'bg-rose-500/20 text-rose-300 border-rose-500/30';
          urgencyText = `انقضت المهلة النظامية منذ ${Math.abs(daysRemaining)} يوماً`;
        } else if (daysRemaining <= 5) {
          urgencyColor = 'bg-rose-950/80 border-rose-600 text-rose-200 animate-pulse';
          urgencyBadge = 'bg-rose-500/30 text-rose-200 border-rose-500/50';
          urgencyText = `حرج للغاية: متبقي ${daysRemaining} أيام فقط قبل سقوط الحق!`;
        } else if (daysRemaining <= 12) {
          urgencyColor = 'bg-amber-950/70 border-amber-600/70 text-amber-200';
          urgencyBadge = 'bg-amber-500/20 text-amber-300 border-amber-500/30';
          urgencyText = `متبقي ${daysRemaining} يوماً - يُنصح بالمسارعة في التقديم`;
        }

        return (
          <div className="space-y-4">
            {/* Top Stat Banner */}
            <div className="bg-slate-950 p-5 sm:p-6 rounded-2xl border border-amber-500/30 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                <div className="flex items-center gap-3.5">
                  <div className="w-14 h-14 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-amber-400 flex flex-col items-center justify-center font-mono font-bold shadow-inner">
                    <span className="text-xl leading-none">{daysAllowed}</span>
                    <span className="text-[10px] text-amber-300/80 mt-0.5">يوماً</span>
                  </div>
                  <div>
                    <h4 className="text-base sm:text-lg font-bold text-white flex items-center gap-2">
                      <span>الميعاد النظامي للاعتراض بطلب الاستئناف</span>
                    </h4>
                    <p className="text-xs text-amber-300 font-medium mt-0.5">
                      السند النظامي: {effectiveDeed.appealDeadline.statutoryBasis}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 self-start sm:self-auto">
                  <span className="px-3 py-1 rounded-full text-xs font-bold bg-amber-950 border border-amber-700/50 text-amber-300">
                    {effectiveDeed.appealDeadline.verdictType}
                  </span>
                </div>
              </div>

              {/* Interactive Deadline Countdown Calculator */}
              <div className="p-4 sm:p-5 bg-slate-900/90 rounded-2xl border border-slate-800 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-800/80">
                  <div>
                    <h5 className="text-xs sm:text-sm font-bold text-white flex items-center gap-2">
                      <Calendar className="w-4 h-4 text-emerald-400" />
                      <span>حاسبة موعد الاستئناف النهائي والعد التنازلي:</span>
                    </h5>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      حدد تاريخ تسلّم أو إبلاغ صك الحكم لحساب آخر يوم متاح لتقديم اللائحة عبر منصة ناجز
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="text-xs text-slate-300 font-medium">تاريخ الاستلام:</span>
                    <input
                      type="date"
                      value={receiptDate}
                      onChange={(e) => {
                        setReceiptDate(e.target.value);
                        setUserChangedReceiptDate(true);
                      }}
                      className="bg-slate-950 border border-slate-700 text-slate-100 text-xs px-3 py-1.5 rounded-xl focus:outline-none focus:border-amber-500"
                    />
                  </div>
                </div>

                {/* Expiry Date Display Card */}
                <div className={`p-4 rounded-xl border flex flex-col md:flex-row md:items-center justify-between gap-3 ${urgencyColor}`}>
                  <div className="space-y-1">
                    <span className="text-xs font-bold block">
                      الموعد النهائي لتقديم الاعتراض قبل سقوط الحق:
                    </span>
                    <div className="text-sm sm:text-base font-extrabold text-white flex items-center gap-2">
                      <Clock className="w-4 h-4 text-amber-400 shrink-0" />
                      <span>{expiryDate.toLocaleDateString('ar-SA', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}</span>
                      <span className="text-xs font-mono text-slate-300">({expiryDate.toISOString().split('T')[0]})</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 self-start md:self-auto">
                    <span className={`px-3 py-1.5 rounded-xl text-xs font-bold border ${urgencyBadge}`}>
                      {urgencyText}
                    </span>
                  </div>
                </div>

                <div className="text-[11px] text-amber-400/90 flex items-start gap-1.5">
                  <AlertTriangle className="w-4 h-4 shrink-0 text-amber-400 mt-0.5" />
                  <span>
                    يبدأ احتساب الميعاد النظامي من اليوم التالي لتسليم صورة صك الحكم للمحكوم ضده أو إيداعه في بوابة ناجز القضائية.
                  </span>
                </div>
              </div>

              {/* Step-by-Step Electronic Appeal Filing via Najiz */}
              <div className="space-y-2.5">
                <h5 className="text-xs sm:text-sm font-bold text-slate-200 flex items-center gap-2">
                  <Building2 className="w-4 h-4 text-emerald-400" />
                  <span>خطوات رفع اللائحة الاعتراضية إلكترونياً عبر بوابة ناجز (وزارة العدل):</span>
                </h5>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 pt-1 text-xs">
                  <div className="bg-slate-900/80 border border-slate-800 p-3 rounded-xl space-y-1">
                    <div className="w-5 h-5 rounded-md bg-emerald-950 text-emerald-400 flex items-center justify-center font-bold text-[10px]">
                      1
                    </div>
                    <strong className="text-white block text-xs">تسجيل الدخول</strong>
                    <p className="text-[11px] text-slate-400 leading-relaxed">
                      الدخول لبوابة ناجز (najiz.sa) بحساب النفاذ الوطني الموحد (أبشر).
                    </p>
                  </div>

                  <div className="bg-slate-900/80 border border-slate-800 p-3 rounded-xl space-y-1">
                    <div className="w-5 h-5 rounded-md bg-emerald-950 text-emerald-400 flex items-center justify-center font-bold text-[10px]">
                      2
                    </div>
                    <strong className="text-white block text-xs">اختيار القضية</strong>
                    <p className="text-[11px] text-slate-400 leading-relaxed">
                      الانتقال إلى تبويب (القضاء) ثم (القضايا) وتحديد القضية رقم ({effectiveDeed.originalCaseNumber}).
                    </p>
                  </div>

                  <div className="bg-slate-900/80 border border-slate-800 p-3 rounded-xl space-y-1">
                    <div className="w-5 h-5 rounded-md bg-emerald-950 text-emerald-400 flex items-center justify-center font-bold text-[10px]">
                      3
                    </div>
                    <strong className="text-white block text-xs">طلب الاستئناف</strong>
                    <p className="text-[11px] text-slate-400 leading-relaxed">
                      الضغط على (الصكوك والأحكام) ثم النقر على زر (تقديم طلب استئناف).
                    </p>
                  </div>

                  <div className="bg-slate-900/80 border border-slate-800 p-3 rounded-xl space-y-1">
                    <div className="w-5 h-5 rounded-md bg-emerald-950 text-emerald-400 flex items-center justify-center font-bold text-[10px]">
                      4
                    </div>
                    <strong className="text-white block text-xs">إرفاق اللائحة</strong>
                    <p className="text-[11px] text-slate-400 leading-relaxed">
                      لصق النص أو إرفاق ملف Word/PDF المجهز من التطبيق وإرسال الطلب.
                    </p>
                  </div>
                </div>
              </div>

              {/* Action Banner to Open Appeal Generator */}
              <div className="p-4 bg-gradient-to-r from-amber-950/40 via-slate-900 to-emerald-950/40 rounded-xl border border-amber-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <h6 className="text-xs sm:text-sm font-bold text-white flex items-center gap-1.5">
                    <Sparkles className="w-4 h-4 text-amber-400" />
                    <span>جاهزية اللائحة الاعتراضية الاستئنافية</span>
                  </h6>
                  <p className="text-[11px] text-slate-300">
                    يمكنك توليد لائحة محكمة تتضمن الدفوع الإجرائية وموجبات الرأفة وتحميلها بصيغة Word مهيأة لناجز
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => onOpenAppealGenerator(effectiveDeed)}
                  className="px-4 py-2 rounded-xl bg-gradient-to-r from-amber-600 to-amber-700 hover:from-amber-500 hover:to-amber-600 text-white font-bold text-xs shadow-md shadow-amber-950 flex items-center gap-2 transition-all shrink-0"
                >
                  <HeartHandshake className="w-4 h-4 text-amber-200" />
                  <span>فتح صائغ اللائحة للمدعى عليه</span>
                </button>
              </div>

              {/* Appeal Strategic Attack Points */}
              <div className="space-y-2 pt-2">
                <h5 className="text-xs font-bold text-slate-200 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                  <span>نقاط ومحاور الطعن الاستئنافية المقترحة للنقض:</span>
                </h5>
                <div className="space-y-2">
                  {effectiveDeed.appealStrategicPoints.map((pt, idx) => (
                    <div
                      key={idx}
                      className="p-3 rounded-xl bg-slate-900 border border-emerald-900/30 text-xs text-slate-300 flex items-start gap-2"
                    >
                      <span className="w-5 h-5 rounded-full bg-emerald-950 text-emerald-400 flex items-center justify-center text-[10px] font-bold shrink-0 mt-0.5">
                        {idx + 1}
                      </span>
                      <span className="leading-relaxed">{pt}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Tab 3: Reasoning and Grounds (أسباب وتسبيب الحكم وكشف الثغرات) */}
      {activeDeedTab === 'reasoning_grounds' && (
        <div className="space-y-5">
          {/* Reasoning Defects / Loopholes */}
          <div className="bg-rose-950/20 border border-rose-900/40 rounded-2xl p-4 sm:p-5 space-y-3">
            <h4 className="text-xs sm:text-sm font-bold text-rose-300 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-400" />
              <span>الثغرات والقصور في تسبيب الحكم (محاور الطعن بالاستئناف):</span>
            </h4>
            <div className="space-y-2">
              {effectiveDeed.reasoningAndGrounds.reasoningDefects.map((defect, idx) => (
                <div
                  key={idx}
                  className="bg-slate-950/80 p-3 rounded-xl border border-rose-900/30 text-xs text-slate-200 flex items-start gap-2.5"
                >
                  <span className="w-2 h-2 rounded-full bg-rose-500 shrink-0 mt-1.5"></span>
                  <span className="leading-relaxed">{defect}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Detailed Grounds Breakdown */}
          <div className="space-y-3">
            <h4 className="text-xs sm:text-sm font-bold text-slate-200 flex items-center gap-2">
              <Scale className="w-4 h-4 text-emerald-400" />
              <span>الأسس الشرعية والنظامية ومواد الأنظمة التي بنى عليها القاضي قراره:</span>
            </h4>

            <div className="space-y-3">
              {effectiveDeed.reasoningAndGrounds.judicialGrounds.map((ground, idx) => (
                <div
                  key={idx}
                  className="bg-slate-950/70 border border-slate-800 rounded-xl p-4 space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-xs font-bold text-slate-100 flex items-center gap-2">
                      <span className="w-5 h-5 rounded-md bg-emerald-950 text-emerald-300 font-mono text-[11px] flex items-center justify-center font-bold">
                        {idx + 1}
                      </span>
                      <span>{ground.groundText}</span>
                    </span>

                    <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-900 text-amber-300 border border-slate-800 shrink-0">
                      {ground.statuteArticle || 'مبادئ القضاء'}
                    </span>
                  </div>

                  {ground.rebuttalForAppeal && (
                    <div className="text-[11px] bg-slate-900/90 border border-amber-900/30 p-2.5 rounded-lg text-amber-200/90 space-y-0.5">
                      <span className="font-bold text-amber-400 block text-[10px]">
                        الثغرة الاستئنافية للرد على هذا السبب:
                      </span>
                      <p>{ground.rebuttalForAppeal}</p>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Tab 4: Facts and Claims (وقائع الدعوى والدفوع) */}
      {activeDeedTab === 'facts_claims' && (
        <div className="space-y-4">
          {/* Claim Summary */}
          <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-4 space-y-1.5">
            <h4 className="text-xs font-bold text-emerald-300 flex items-center gap-2">
              <FileCheck2 className="w-4 h-4" />
              <span>وقائع دعوى المدعي وطلباته الختامية:</span>
            </h4>
            <p className="text-xs text-slate-200 leading-relaxed">
              {effectiveDeed.caseFacts.claimSummary}
            </p>
          </div>

          {/* Response Summary */}
          <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-4 space-y-1.5">
            <h4 className="text-xs font-bold text-amber-300 flex items-center gap-2">
              <Scale className="w-4 h-4" />
              <span>جواب المدعى عليه والدفوع الموضوعية والشكلية:</span>
            </h4>
            <p className="text-xs text-slate-200 leading-relaxed">
              {effectiveDeed.caseFacts.responseSummary}
            </p>
          </div>

          {/* Defenses list */}
          {effectiveDeed.caseFacts.defensesPresented?.length > 0 && (
            <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-4 space-y-2">
              <h4 className="text-xs font-bold text-slate-300">
                الدفوع المثارة أثناء جلسات المحاكمة:
              </h4>
              <ul className="space-y-1 text-xs text-slate-300 list-disc list-inside">
                {effectiveDeed.caseFacts.defensesPresented.map((d, i) => (
                  <li key={i}>{d}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {/* Tab 5: Parties & Deed Meta (أطراف الدعوى وبيانات الصك) */}
      {activeDeedTab === 'deed_meta' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Plaintiffs */}
            <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-4 space-y-2">
              <h4 className="text-xs font-bold text-emerald-300 flex items-center gap-2">
                <Users className="w-4 h-4" />
                <span>المدعي / المستأنف ضده:</span>
              </h4>
              {effectiveDeed.parties.plaintiffs.map((p, i) => (
                <div key={i} className="text-xs text-slate-200">
                  <p className="font-bold">{p.name}</p>
                  <p className="text-[11px] text-slate-400">
                    الهوية/السجل: {p.idNumber || MISSING_DATA_PLACEHOLDER}
                  </p>
                </div>
              ))}
            </div>

            {/* Defendants */}
            <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-4 space-y-2">
              <h4 className="text-xs font-bold text-amber-300 flex items-center gap-2">
                <Users className="w-4 h-4" />
                <span>المدعى عليه / المستأنف:</span>
              </h4>
              {effectiveDeed.parties.defendants.map((d, i) => (
                <div key={i} className="text-xs text-slate-200">
                  <p className="font-bold">{d.name}</p>
                  <p className="text-[11px] text-slate-400">
                    الهوية/السجل: {d.idNumber || MISSING_DATA_PLACEHOLDER}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

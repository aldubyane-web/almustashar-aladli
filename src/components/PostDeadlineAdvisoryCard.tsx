import React, { useState } from 'react';
import {
  AlertTriangle,
  Scale,
  Gavel,
  FileEdit,
  Handshake,
  Clock,
  ChevronDown,
  ChevronUp,
  CheckCircle2,
  ShieldAlert,
  BookOpen,
  Landmark,
  FileSignature,
  Loader2,
  Sparkles,
} from 'lucide-react';
import { LegalMemoCategoryId, PostDeadlineAdvisory } from '../types/legal';
import { DeadlineEvaluationResult, SEVEN_RECONSIDERATION_GROUNDS } from '../utils/saudiDeadlineChecker';

interface PostDeadlineAdvisoryCardProps {
  advisory: PostDeadlineAdvisory;
  deadlineCheck?: DeadlineEvaluationResult | null;
  deedDateLabel?: string;
  onOpenDrafting?: (memoTypeId: LegalMemoCategoryId) => void;
  onRequestDeepAudit?: () => Promise<void>;
  isDeepAuditing?: boolean;
  isDeepAudited?: boolean;
}

export const PostDeadlineAdvisoryCard: React.FC<PostDeadlineAdvisoryCardProps> = ({
  advisory: rawAdvisory,
  deadlineCheck,
  deedDateLabel,
  onOpenDrafting,
  onRequestDeepAudit,
  isDeepAuditing = false,
  isDeepAudited = false,
}) => {
  const [showAllSevenGrounds, setShowAllSevenGrounds] = useState(true);

  const safeRecons = rawAdvisory?.reconsiderationPetition || ({} as any);
  const safeCassation = rawAdvisory?.supremeCourtCassation || ({} as any);
  const safeCorrection = rawAdvisory?.correctionOrIndependentClaim || ({} as any);
  const safeEnforcement = rawAdvisory?.enforcementSettlementPath || ({} as any);

  const advisory: PostDeadlineAdvisory = {
    isTriggered: Boolean(rawAdvisory?.isTriggered),
    triggerReason: String(rawAdvisory?.triggerReason || deadlineCheck?.statusDetail || ''),
    reconsiderationPetition: {
      statutoryReference: String(
        safeRecons.statutoryReference ||
          'المادة (200) من نظام المرافعات الشرعية / المادة (204) من نظام الإجراءات الجزائية'
      ),
      deadlineRule: String(
        safeRecons.deadlineRule ||
          'المهلة النظامية لالتماس إعادة النظر هي (30) يوماً تبدأ من تاريخ علم الملتمس بتحقق السبب.'
      ),
      overallAssessment: String(
        safeRecons.overallAssessment ||
          'يُبحث توافر إحدى الحالات السبع الحصرية المنصوص عليها في المادة (200) من نظام المرافعات الشرعية أو المادة (204) من نظام الإجراءات الجزائية.'
      ),
      sevenGroundsCheck: Array.isArray(safeRecons.sevenGroundsCheck)
        ? safeRecons.sevenGroundsCheck
        : [],
    },
    supremeCourtCassation: {
      statutoryReference: String(
        safeCassation.statutoryReference ||
          'المادة (193) من نظام المرافعات الشرعية / المادة (198) من نظام الإجراءات الجزائية'
      ),
      isApplicable: String(
        safeCassation.isApplicable || 'يشترط صدور حكم من محكمة الاستئناف أولاً'
      ),
      conditionsAnalysis: String(
        safeCassation.conditionsAnalysis ||
          'يشترط لقبول النقض توافر إحدى حالات المادة (193): مخالفة الشريعة أو الأنظمة، أو عدم الاختصاص أو خلل التشكيل، أو الخطأ في تكييف الواقعة.'
      ),
      deadlineNote: String(
        safeCassation.deadlineNote ||
          'المهلة النظامية لطلب النقض (30) يوماً للأحكام العادية و(15) يوماً للمستعجلة من تاريخ تسليم نسخة حكم الاستئناف.'
      ),
    },
    correctionOrIndependentClaim: {
      statutoryReference: String(
        safeCorrection.statutoryReference || 'المواد (171 - 173) من نظام المرافعات الشرعية'
      ),
      applicablePath: String(
        safeCorrection.applicablePath ||
          'طلب تصحيح خطأ مادي (م 171) / تفسير غموض في المنطوق (م 172) / دعوى مستقلة لحق مستجد (م 173)'
      ),
      guidance: String(
        safeCorrection.guidance ||
          'يُتاح التقدم للدائرة مصدرة الحكم لتصحيح الأخطاء الكتابية أو الحسابية البحتة أو تفسير أي غموض في المنطوق.'
      ),
    },
    enforcementSettlementPath: {
      statutoryReference: String(
        safeEnforcement.statutoryReference ||
          'نظام التنفيذ السعودي (المادة 46) ومنصة تراضي (وزارة العدل)'
      ),
      practicalSolutions:
        Array.isArray(safeEnforcement.practicalSolutions) &&
        safeEnforcement.practicalSolutions.length > 0
          ? safeEnforcement.practicalSolutions.map((s: any) => String(s || '')).filter(Boolean)
          : [
              'التقدم عبر بوابة ناجز (التنفيذ) بطلب مهلة سداد أو جدولة وتقسيط المبلغ المحكوم به.',
              'طلب جلسة صلح إلكترونية وتوثيق اتفاق تسوية عبر منصة تراضي لإنهاء النزاع التنفيذي بالتراضي.',
            ],
      riskMitigationNote: String(
        safeEnforcement.riskMitigationNote ||
          'التحرك النظامي المبكر بطلب الصلح أو الجدولة خلال مهلة التبليغ بأمر التنفيذ (5 أيام) يجنّب تطبيق قرارات المادة (46).'
      ),
    },
  };

  const sevenGrounds =
    advisory.reconsiderationPetition.sevenGroundsCheck.length > 0
      ? advisory.reconsiderationPetition.sevenGroundsCheck
      : SEVEN_RECONSIDERATION_GROUNDS.map((g) => ({
          groundCode: g.code,
          groundTitle: g.title,
          applicability: 'يتطلب تحققاً بمستندات الدعوى',
          note: g.statutoryText,
        }));

  const getApplicabilityStyle = (val: unknown) => {
    const text = String(val || '');
    if (text.includes('منطبق') && !text.includes('غير')) {
      return 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40';
    }
    if (text.includes('تحقق') || text.includes('محتمل') || text.includes('مستندات')) {
      return 'bg-amber-500/20 text-amber-300 border-amber-500/40';
    }
    return 'bg-slate-800 text-slate-400 border-slate-700';
  };

  return (
    <section
      dir="rtl"
      className="bg-gradient-to-br from-rose-950/35 via-slate-900 to-amber-950/30 border-2 border-amber-500/50 rounded-2xl p-5 sm:p-7 shadow-2xl space-y-6"
    >
      {/* Prominent Header */}
      <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4 border-b border-amber-500/25 pb-5">
        <div className="space-y-2">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-lg bg-rose-500/20 border border-rose-500/40 text-xs font-bold text-rose-200">
            <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0" />
            <span>
              {deadlineCheck?.isDeadlineExceeded
                ? `تنبيه تلقائي: تجاوز مهلة الاعتراض (${deadlineCheck.daysAllowed} يوماً)`
                : deadlineCheck?.isFinalByText || deadlineCheck?.isSupremeCourtFinal
                ? 'حكم مكتسب الصفة القطعية / النهائية'
                : 'خانة الملاحظات والحلول البديلة المستقلة'}
            </span>
          </div>

          <h3 className="text-lg sm:text-xl font-extrabold text-white leading-snug flex items-start gap-2.5">
            <Scale className="w-6 h-6 text-amber-400 shrink-0 mt-0.5" />
            <span>
              ملاحظات استشارية وحلول نظامية بعد فوات مدة الاعتراض (اكتساب الحكم القطعية)
            </span>
          </h3>

          <p className="text-xs sm:text-sm text-amber-100/90 leading-relaxed max-w-4xl">
            {advisory.triggerReason || deadlineCheck?.statusDetail}
          </p>
        </div>

        {/* Date & Deadline Comparison Metrics */}
        {deadlineCheck && (
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-2 gap-2.5 shrink-0 min-w-[260px]">
            <div className="bg-slate-950/80 border border-slate-800 rounded-xl p-3">
              <div className="text-[11px] text-slate-400">تاريخ اليوم</div>
              <div className="text-xs font-bold text-white font-mono mt-0.5">
                {deadlineCheck.todayGregorian}
              </div>
              <div className="text-[10px] text-amber-300 mt-0.5">{deadlineCheck.todayHijri}</div>
            </div>

            <div className="bg-slate-950/80 border border-slate-800 rounded-xl p-3">
              <div className="text-[11px] text-slate-400">تاريخ الصك المرجعي</div>
              <div className="text-xs font-bold text-slate-100 mt-0.5">
                {deedDateLabel || deadlineCheck.parsedDeedDateGregorian || '(غير مذكور في نص الصك المرفق)'}
              </div>
            </div>

            <div className="bg-slate-950/80 border border-slate-800 rounded-xl p-3">
              <div className="text-[11px] text-slate-400">المهلة النظامية</div>
              <div className="text-sm font-extrabold text-amber-300 mt-0.5">
                {deadlineCheck.daysAllowed} {deadlineCheck.isUrgent ? 'أيام (مستعجل)' : 'يوماً (عادي)'}
              </div>
            </div>

            <div className="bg-slate-950/80 border border-rose-900/50 rounded-xl p-3">
              <div className="text-[11px] text-slate-400">المدة المنقضية</div>
              <div className="text-sm font-extrabold text-rose-300 mt-0.5">
                {deadlineCheck.daysElapsed !== null
                  ? `${Math.max(0, deadlineCheck.daysElapsed)} يوماً`
                  : 'بحسب تذييل الصك'}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Pathway 1: التماس إعادة النظر (المادة 200 مرافعات / المادة 204 إجراءات جزائية) */}
      <div className="bg-slate-950/85 border border-amber-700/40 rounded-2xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="space-y-1">
            <div className="text-xs font-bold text-amber-400">المسار النظامي الأول</div>
            <h4 className="text-base font-extrabold text-white flex items-center gap-2">
              <BookOpen className="w-5 h-5 text-amber-400 shrink-0" />
              <span>التماس إعادة النظر (الحالات السبع الحصرية)</span>
            </h4>
            <p className="text-xs text-emerald-300 font-semibold">
              {advisory.reconsiderationPetition.statutoryReference}
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap self-start sm:self-auto">
            <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-500/15 border border-amber-500/35 text-xs font-bold text-amber-200">
              <Clock className="w-4 h-4 text-amber-400 shrink-0" />
              <span>مهلة 30 يوماً من تاريخ العلم بالسبب</span>
            </div>
            {onRequestDeepAudit && !isDeepAudited && (
              <button
                type="button"
                onClick={onRequestDeepAudit}
                disabled={isDeepAuditing}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-amber-600/20 hover:bg-amber-600/35 disabled:opacity-60 text-amber-200 border border-amber-500/45 text-xs font-bold transition-colors cursor-pointer"
              >
                {isDeepAuditing ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-300" />
                    <span>جارٍ الفحص التفصيلي...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                    <span>فحص تفصيلي للحالات السبع</span>
                  </>
                )}
              </button>
            )}
            {isDeepAudited && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-500/35 text-[11px] font-bold text-emerald-300">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>تم الفحص التفصيلي</span>
              </span>
            )}
            {onOpenDrafting && (
              <button
                type="button"
                onClick={() => onOpenDrafting('reconsideration_petition')}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-rose-700 hover:bg-rose-600 text-white border border-rose-400/50 text-xs font-bold shadow-sm transition-colors cursor-pointer"
              >
                <FileSignature className="w-3.5 h-3.5 text-amber-200" />
                <span>صياغة مذكرة التماس إعادة نظر</span>
              </button>
            )}
          </div>
        </div>

        <p className="text-xs sm:text-sm text-slate-200 leading-relaxed bg-slate-900/80 border border-slate-800 rounded-xl p-3.5">
          {advisory.reconsiderationPetition.overallAssessment}
        </p>

        <div className="text-xs text-amber-200/90 flex items-start gap-2 bg-amber-950/30 border border-amber-800/40 rounded-xl px-3.5 py-2.5">
          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
          <span>{advisory.reconsiderationPetition.deadlineRule}</span>
        </div>

        {/* Seven Exclusive Grounds Accordion/Grid */}
        <div className="space-y-2.5">
          <button
            type="button"
            onClick={() => setShowAllSevenGrounds((v) => !v)}
            className="w-full flex items-center justify-between px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800/80 border border-slate-800 text-xs font-bold text-slate-200 transition-colors cursor-pointer"
          >
            <span>فحص الحالات السبع الحصرية لالتماس إعادة النظر (المادة 200 مرافعات / 204 جزائية)</span>
            {showAllSevenGrounds ? (
              <ChevronUp className="w-4 h-4 text-amber-400" />
            ) : (
              <ChevronDown className="w-4 h-4 text-amber-400" />
            )}
          </button>

          {showAllSevenGrounds && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {sevenGrounds.map((item, idx) => (
                <div
                  key={idx}
                  className="bg-slate-900/90 border border-slate-800 rounded-xl p-3.5 space-y-1.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="w-6 h-6 rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-300 font-bold text-xs flex items-center justify-center shrink-0">
                        {item.groundCode || idx + 1}
                      </span>
                      <span className="text-xs font-bold text-white leading-snug">
                        {item.groundTitle}
                      </span>
                    </div>
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-md border shrink-0 ${getApplicabilityStyle(
                        item.applicability
                      )}`}
                    >
                      {item.applicability}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-300 leading-relaxed pr-8">{item.note}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Pathways 2, 3, 4 Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Pathway 2: طلب النقض أمام المحكمة العليا (المادة 193) */}
        <div className="bg-slate-950/85 border border-slate-800 hover:border-emerald-700/50 rounded-2xl p-5 space-y-3 transition-colors flex flex-col">
          <div className="space-y-1">
            <div className="text-xs font-bold text-emerald-400">المسار النظامي الثاني</div>
            <h4 className="text-sm sm:text-base font-extrabold text-white flex items-center gap-2">
              <Landmark className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>طلب النقض أمام المحكمة العليا</span>
            </h4>
            <p className="text-[11px] text-emerald-300/90 font-semibold">
              {advisory.supremeCourtCassation.statutoryReference}
            </p>
          </div>

          <div className="text-xs font-bold px-3 py-1.5 rounded-lg bg-emerald-950/60 border border-emerald-800/50 text-emerald-200">
            مدى الانطباق: {advisory.supremeCourtCassation.isApplicable}
          </div>

          <p className="text-xs text-slate-300 leading-relaxed flex-1">
            {advisory.supremeCourtCassation.conditionsAnalysis}
          </p>

          <div className="text-[11px] text-slate-400 bg-slate-900 border border-slate-800 rounded-xl p-2.5">
            {advisory.supremeCourtCassation.deadlineNote}
          </div>
        </div>

        {/* Pathway 3: دعوى مستقلة أو عارضة / تصحيح أو تفسير الحكم (المواد 171 - 173) */}
        <div className="bg-slate-950/85 border border-slate-800 hover:border-cyan-700/50 rounded-2xl p-5 space-y-3 transition-colors flex flex-col">
          <div className="space-y-1">
            <div className="text-xs font-bold text-cyan-400">المسار النظامي الثالث</div>
            <h4 className="text-sm sm:text-base font-extrabold text-white flex items-center gap-2">
              <FileEdit className="w-4 h-4 text-cyan-400 shrink-0" />
              <span>تصحيح / تفسير الحكم أو دعوى مستقلة</span>
            </h4>
            <p className="text-[11px] text-cyan-300/90 font-semibold">
              {advisory.correctionOrIndependentClaim.statutoryReference}
            </p>
          </div>

          <div className="text-xs font-bold px-3 py-1.5 rounded-lg bg-cyan-950/60 border border-cyan-800/50 text-cyan-200">
            {advisory.correctionOrIndependentClaim.applicablePath}
          </div>

          <p className="text-xs text-slate-300 leading-relaxed flex-1">
            {advisory.correctionOrIndependentClaim.guidance}
          </p>

          <div className="text-[11px] text-slate-400 bg-slate-900 border border-slate-800 rounded-xl p-2.5 space-y-2">
            <div>
              يشمل: تصحيح الأخطاء الكتابية والحسابية (م 171)، تفسير غموض المنطوق (م 172)، وإغفال الطلبات أو نشوء حق/تعويض جديد لاحق للحكم (م 173).
            </div>
            {onOpenDrafting && (
              <button
                type="button"
                onClick={() => onOpenDrafting('correction_interpretation_request')}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-950/70 hover:bg-cyan-900/70 text-cyan-200 border border-cyan-600/40 text-[11px] font-bold transition-colors cursor-pointer"
              >
                <FileSignature className="w-3.5 h-3.5" />
                <span>صياغة طلب تصحيح أو تفسير حكم</span>
              </button>
            )}
          </div>
        </div>

        {/* Pathway 4: مسار التسوية والصلح التنفيذي (محكمة التنفيذ ومنصة تراضي) */}
        <div className="bg-slate-950/85 border border-slate-800 hover:border-amber-700/50 rounded-2xl p-5 space-y-3 transition-colors flex flex-col">
          <div className="space-y-1">
            <div className="text-xs font-bold text-amber-400">المسار النظامي الرابع</div>
            <h4 className="text-sm sm:text-base font-extrabold text-white flex items-center gap-2">
              <Handshake className="w-4 h-4 text-amber-400 shrink-0" />
              <span>التسوية والصلح التنفيذي (محكمة التنفيذ)</span>
            </h4>
            <p className="text-[11px] text-amber-300/90 font-semibold">
              {advisory.enforcementSettlementPath.statutoryReference}
            </p>
          </div>

          <ul className="space-y-2 text-xs text-slate-200 flex-1">
            {advisory.enforcementSettlementPath.practicalSolutions.map((sol, idx) => (
              <li key={idx} className="flex items-start gap-2">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                <span className="leading-relaxed">{sol}</span>
              </li>
            ))}
          </ul>

          <div className="text-[11px] text-amber-200/90 bg-amber-950/35 border border-amber-800/40 rounded-xl p-2.5 flex items-start gap-1.5">
            <Gavel className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
            <span>{advisory.enforcementSettlementPath.riskMitigationNote}</span>
          </div>
        </div>
      </div>
    </section>
  );
};

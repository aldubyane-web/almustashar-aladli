import React, { useState } from 'react';
import {
  X,
  Crown,
  CheckCircle2,
  ShieldCheck,
  Sparkles,
  Loader2,
  AlertCircle,
  Smartphone,
} from 'lucide-react';
import { useAuthSubscription } from '../context/AuthSubscriptionContext';
import { SUBSCRIPTION_PLANS } from '../types/subscription';

export const SubscriptionPlansModal: React.FC = () => {
  const {
    user,
    profile,
    isSubscribed,
    isSubscriptionModalOpen,
    subscriptionPromptReason,
    closeSubscriptionModal,
    activatePlan,
    openAccountModal,
  } = useAuthSubscription();

  const [activatingPlan, setActivatingPlan] = useState<'monthly' | 'annual' | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  if (!isSubscriptionModalOpen) return null;

  const monthlyPlan = SUBSCRIPTION_PLANS.monthly;
  const annualPlan = SUBSCRIPTION_PLANS.annual;
  const currentPlanId = isSubscribed ? profile?.subscriptionPlan : 'none';

  const handleSelectPlan = async (planId: 'monthly' | 'annual') => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setActivatingPlan(planId);
    try {
      await activatePlan(planId);
      const selected = SUBSCRIPTION_PLANS[planId];
      setSuccessMsg(
        `تم تفعيل ${selected.nameAr} (${selected.priceSar} ${selected.periodLabelAr}) على حسابك بنجاح. أصبحت جميع مزايا التطبيق والأرشيف الخاص متاحة لك.`
      );
    } catch (err: any) {
      setErrorMsg(err?.message || 'تعذر إتمام تفعيل الاشتراك حالياً. يرجى المحاولة مجدداً.');
    } finally {
      setActivatingPlan(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 backdrop-blur-sm p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="plans-modal-title"
    >
      <div className="w-full max-w-4xl bg-slate-900 border border-emerald-800/50 rounded-2xl shadow-2xl overflow-hidden my-auto">
        {/* Header */}
        <div className="bg-gradient-to-l from-emerald-950 via-slate-900 to-amber-950/30 px-6 py-5 border-b border-slate-800 flex items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Crown className="w-5 h-5 text-amber-400" />
              <h2 id="plans-modal-title" className="text-lg sm:text-xl font-extrabold text-white">
                باقات الاشتراك في المستشار العدلي الذكي
              </h2>
            </div>
            <p className="text-xs sm:text-sm text-slate-300">
              اختر الباقة المناسبة لك للاستفادة الكاملة من تحليل الصكوك وصياغة المذكرات والاستشارات المباشرة وحفظ أرشيفك الخاص.
            </p>
          </div>
          <button
            type="button"
            onClick={closeSubscriptionModal}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors shrink-0"
            aria-label="إغلاق"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {/* Gentle Prompt Banner if triggered by trial limit */}
          {subscriptionPromptReason && !successMsg && (
            <div className="p-4 rounded-xl bg-amber-950/40 border border-amber-600/40 text-xs sm:text-sm text-amber-100 flex items-start gap-3">
              <Sparkles className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
              <p className="leading-relaxed">{subscriptionPromptReason}</p>
            </div>
          )}

          {errorMsg && (
            <div className="p-3.5 rounded-xl bg-rose-950/50 border border-rose-800/60 text-xs text-rose-200 flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <span className="leading-relaxed">{errorMsg}</span>
            </div>
          )}

          {successMsg && (
            <div className="p-4 rounded-xl bg-emerald-950/60 border border-emerald-600/50 text-xs sm:text-sm text-emerald-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
                <span className="leading-relaxed font-medium">{successMsg}</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  closeSubscriptionModal();
                  openAccountModal('subscription');
                }}
                className="px-3.5 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-bold shrink-0"
              >
                عرض تفاصيل اشتراكي
              </button>
            </div>
          )}

          {/* Two Plan Cards */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {/* Annual Plan (Highlighted Savings) */}
            <div
              className={`relative rounded-2xl p-6 border flex flex-col justify-between transition-all ${
                currentPlanId === 'annual'
                  ? 'bg-emerald-950/50 border-emerald-400 shadow-lg shadow-emerald-950/50'
                  : 'bg-gradient-to-b from-emerald-950/40 via-slate-900 to-slate-950 border-amber-500/60 shadow-xl'
              }`}
            >
              <div className="absolute -top-3 left-5 px-3 py-1 rounded-full bg-amber-500 text-slate-950 text-[11px] font-extrabold shadow-md">
                {annualPlan.badge}
              </div>

              <div className="space-y-4">
                <div className="flex items-center justify-between pt-1">
                  <div>
                    <h3 className="text-lg font-extrabold text-white">{annualPlan.nameAr}</h3>
                    <p className="text-xs text-amber-300 mt-0.5">
                      الأكثر توفيراً للمستفيدين والمحامين
                    </p>
                  </div>
                  {currentPlanId === 'annual' && (
                    <span className="px-2.5 py-1 rounded-lg bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 text-xs font-bold">
                      باقتك الحالية
                    </span>
                  )}
                </div>

                <div className="pb-4 border-b border-slate-800">
                  <div className="flex items-baseline gap-2">
                    <span className="text-4xl font-extrabold text-white">
                      {annualPlan.priceSar}
                    </span>
                    <span className="text-sm font-semibold text-amber-300">
                      {annualPlan.periodLabelAr}
                    </span>
                  </div>
                  <p className="text-xs text-slate-400 mt-1.5">
                    توفير 79% مقارنة بالدفع الشهري — بدلاً من{' '}
                    <span className="line-through text-slate-500">2,160 ريالاً</span> سنوياً (توفير{' '}
                    <span className="text-amber-300 font-bold">1,700 ريال</span> — ما يعادل{' '}
                    <span className="text-emerald-300 font-bold">38 ريالاً شهرياً</span>)
                  </p>
                </div>

                <ul className="space-y-2.5 text-xs text-slate-200">
                  {annualPlan.features.map((feat, idx) => (
                    <li key={idx} className="flex items-start gap-2">
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                      <span className="leading-relaxed">{feat}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="pt-6">
                <button
                  type="button"
                  disabled={activatingPlan !== null || currentPlanId === 'annual'}
                  onClick={() => handleSelectPlan('annual')}
                  className={`w-full py-3 rounded-xl font-extrabold text-sm flex items-center justify-center gap-2 transition-all cursor-pointer ${
                    currentPlanId === 'annual'
                      ? 'bg-emerald-900/50 text-emerald-300 border border-emerald-700/50 cursor-default'
                      : 'bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-slate-950 shadow-lg'
                  }`}
                >
                  {activatingPlan === 'annual' && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>
                    {currentPlanId === 'annual'
                      ? 'الاشتراك السنوي فعّال حالياً'
                      : user
                        ? 'اختيار الباقة السنوية (460 ريال / سنوياً)'
                        : 'سجّل الدخول للاشتراك السنوي (460 ريال / سنوياً)'}
                  </span>
                </button>
              </div>
            </div>

            {/* Monthly Plan */}
            <div
              className={`rounded-2xl p-6 border flex flex-col justify-between transition-all ${
                currentPlanId === 'monthly'
                  ? 'bg-emerald-950/40 border-emerald-400 shadow-lg'
                  : 'bg-slate-950/70 border-slate-800 hover:border-slate-700'
              }`}
            >
              <div className="space-y-4">
                <div className="flex items-center justify-between pt-1">
                  <div>
                    <h3 className="text-lg font-extrabold text-white">{monthlyPlan.nameAr}</h3>
                    <p className="text-xs text-slate-400 mt-0.5">
                      مرونة كاملة مع إمكانية الإلغاء في أي وقت
                    </p>
                  </div>
                  {currentPlanId === 'monthly' && (
                    <span className="px-2.5 py-1 rounded-lg bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 text-xs font-bold">
                      باقتك الحالية
                    </span>
                  )}
                </div>

                <div className="pb-4 border-b border-slate-800">
                  <div className="flex items-baseline gap-2">
                    <span className="text-4xl font-extrabold text-white">
                      {monthlyPlan.priceSar}
                    </span>
                    <span className="text-sm font-semibold text-emerald-300">
                      {monthlyPlan.periodLabelAr}
                    </span>
                  </div>
                  <p className="text-xs text-slate-400 mt-1.5">
                    تجديد شهري مرن مع كامل صلاحيات التحليل والصياغة والأرشفة
                  </p>
                </div>

                <ul className="space-y-2.5 text-xs text-slate-300">
                  {monthlyPlan.features.map((feat, idx) => (
                    <li key={idx} className="flex items-start gap-2">
                      <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                      <span className="leading-relaxed">{feat}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="pt-6">
                <button
                  type="button"
                  disabled={activatingPlan !== null || currentPlanId === 'monthly'}
                  onClick={() => handleSelectPlan('monthly')}
                  className={`w-full py-3 rounded-xl font-bold text-sm flex items-center justify-center gap-2 transition-all cursor-pointer ${
                    currentPlanId === 'monthly'
                      ? 'bg-emerald-900/50 text-emerald-300 border border-emerald-700/50 cursor-default'
                      : 'bg-emerald-700 hover:bg-emerald-600 text-white shadow-md'
                  }`}
                >
                  {activatingPlan === 'monthly' && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>
                    {currentPlanId === 'monthly'
                      ? 'الاشتراك الشهري فعّال حالياً'
                      : user
                        ? 'اختيار الباقة الشهرية (180 ريال / شهرياً)'
                        : 'سجّل الدخول للاشتراك الشهري (180 ريال / شهرياً)'}
                  </span>
                </button>
              </div>
            </div>
          </div>

          {/* Footer Reassurances */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <div className="p-3 rounded-xl bg-slate-950/80 border border-slate-800 flex items-start gap-2.5 text-[11px] text-slate-400">
              <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              <p className="leading-relaxed">
                حساب مستقل لكل مشترك مع عزل تام للصكوك والمذكرات وسجل الاستشارات، وإمكانية حذف الحساب وجميع البيانات نهائياً في أي وقت.
              </p>
            </div>
            <div className="p-3 rounded-xl bg-slate-950/80 border border-slate-800 flex items-start gap-2.5 text-[11px] text-slate-400">
              <Smartphone className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <p className="leading-relaxed">
                الباقات متوافقة مع إدارة الاشتراكات والفوترة عبر متجر Google Play على أجهزة أندرويد.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

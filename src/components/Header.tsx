import React from 'react';
import {
  Scale,
  BookOpen,
  FileSignature,
  MessageSquare,
  Printer,
  RotateCcw,
  HeartHandshake,
  FileSearch,
  LogIn,
  LogOut,
  Crown,
  User as UserIcon,
  Archive,
  Info,
  HelpCircle,
} from 'lucide-react';
import { PWAInstallButton } from './PWAInstallButton';
import { useAuthSubscription } from '../context/AuthSubscriptionContext';

interface HeaderProps {
  onOpenStatutes: () => void;
  onOpenMemorandum: () => void;
  onOpenDefendantAppeal?: () => void;
  onReset: () => void;
  onOpenChat?: () => void;
  onOpenDeedAnalyzer?: () => void;
  onOpenAbout?: () => void;
  onOpenFaq?: () => void;
  isDeedAnalyzerActive?: boolean;
  isChatActive?: boolean;
  hasActiveDeedForChat?: boolean;
  isMemoStudioActive?: boolean;
  hasAnalysis: boolean;
  onPrint: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  onOpenStatutes,
  onOpenMemorandum,
  onOpenDefendantAppeal,
  onReset,
  onOpenChat,
  onOpenDeedAnalyzer,
  onOpenAbout,
  onOpenFaq,
  isDeedAnalyzerActive,
  isChatActive,
  hasActiveDeedForChat,
  isMemoStudioActive,
  hasAnalysis,
  onPrint,
}) => {
  const {
    user,
    profile,
    isSubscribed,
    archivedDeeds,
    archivedMemoranda,
    archivedConsultations,
    openAuthModal,
    openSubscriptionModal,
    openAccountModal,
    checkCanUseSubscriberFeature,
    signOutUser,
  } = useAuthSubscription();

  const subscriberLabel =
    profile?.displayName || user?.displayName || user?.email?.split('@')[0] || 'مشترك';
  const totalArchivedCount =
    archivedDeeds.length + archivedMemoranda.length + archivedConsultations.length;

  return (
    <header className="bg-slate-900/90 border-b border-emerald-900/40 sticky top-0 z-40 backdrop-blur-md">
      {/* Top Subscriber & Account Strip */}
      <div className="bg-slate-950/90 border-b border-slate-800/80">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-2 flex items-center justify-between gap-3 flex-wrap">
          {user ? (
            <>
              <div className="flex items-center gap-2.5 min-w-0">
                <button
                  type="button"
                  onClick={() => openAccountModal('profile')}
                  className="flex items-center gap-2 px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700/80 transition-colors min-w-0 cursor-pointer"
                  title="إعدادات الحساب والملف الشخصي"
                >
                  <span className="w-6 h-6 rounded-full bg-emerald-600/25 border border-emerald-500/40 flex items-center justify-center text-[11px] font-bold text-emerald-300 shrink-0">
                    {subscriberLabel.charAt(0)}
                  </span>
                  <div className="text-right min-w-0">
                    <span className="text-xs font-bold text-white block truncate max-w-[160px] sm:max-w-[220px]">
                      {subscriberLabel}
                    </span>
                    {user.email && (
                      <span
                        className="text-[10px] text-slate-400 hidden sm:block truncate max-w-[220px]"
                        dir="ltr"
                      >
                        {user.email}
                      </span>
                    )}
                  </div>
                </button>

                <span
                  className={`px-2 py-0.5 rounded-md text-[11px] font-bold border shrink-0 ${
                    isSubscribed
                      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                      : 'bg-slate-800 text-slate-300 border-slate-700'
                  }`}
                >
                  {isSubscribed
                    ? profile?.subscriptionPlan === 'annual'
                      ? 'مشترك • الباقة السنوية'
                      : 'مشترك • الباقة الشهرية'
                    : 'غير مشترك'}
                </span>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() => {
                    if (!checkCanUseSubscriberFeature('حفظ السجل والأرشيف الكامل')) return;
                    openAccountModal('archive');
                  }}
                  className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-200 border border-slate-700/80 text-xs font-semibold transition-colors cursor-pointer"
                >
                  <Archive className="w-3.5 h-3.5 text-emerald-400" />
                  <span>أرشيفي</span>
                  {totalArchivedCount > 0 && (
                    <span className="px-1.5 rounded-full bg-emerald-700/80 text-white text-[10px] font-bold">
                      {totalArchivedCount}
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() =>
                    isSubscribed ? openAccountModal('subscription') : openSubscriptionModal()
                  }
                  className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold transition-colors border cursor-pointer ${
                    isSubscribed
                      ? 'bg-slate-900 hover:bg-slate-800 text-amber-300 border-amber-700/50'
                      : 'bg-amber-500 hover:bg-amber-400 text-slate-950 border-amber-400'
                  }`}
                >
                  <Crown className="w-3.5 h-3.5" />
                  <span>{isSubscribed ? 'إدارة الاشتراك' : 'باقات الاشتراك'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => openAccountModal('profile')}
                  className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-800 text-xs font-medium transition-colors cursor-pointer"
                >
                  <UserIcon className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">حسابي</span>
                </button>

                <button
                  type="button"
                  onClick={signOutUser}
                  className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-rose-950/50 hover:bg-rose-900/70 text-rose-200 border border-rose-800/60 text-xs font-bold transition-colors cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>تسجيل الخروج</span>
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="text-[11px] sm:text-xs text-slate-400">
                سجّل الدخول لحفظ صكوكك ومذكراتك واستشاراتك في حسابك الخاص المعزول
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => openSubscriptionModal()}
                  className="flex items-center gap-1.5 px-3 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/40 text-xs font-bold transition-colors cursor-pointer"
                >
                  <Crown className="w-3.5 h-3.5" />
                  <span>باقات الاشتراك</span>
                </button>

                <button
                  type="button"
                  onClick={() => openAuthModal('login')}
                  className="flex items-center gap-1.5 px-3 py-1 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-bold transition-colors cursor-pointer"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  <span>تسجيل الدخول</span>
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Main Navigation Row */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3.5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        {/* Brand & Emblem */}
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-emerald-600 via-emerald-800 to-amber-700 p-0.5 shadow-lg shadow-emerald-950/50 flex items-center justify-center">
            <div className="w-full h-full bg-slate-950/80 rounded-[10px] flex items-center justify-center text-amber-400">
              <Scale className="w-6 h-6 stroke-[2.2]" />
            </div>
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-white flex items-center gap-2">
                <span>المستشار العدلي الذكي</span>
                <span className="text-xs bg-amber-500/20 text-amber-300 border border-amber-500/30 px-2 py-0.5 rounded-md font-normal">
                  الأنظمة السعودية
                </span>
              </h1>
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              فحص محاضر الضبط الجنائي وتحقيقات النيابة وصكوك المحاكم طبقاً لنظام الإجراءات الجزائية ونظام الإثبات
            </p>
          </div>
        </div>

        {/* Action Controls */}
        <div className="flex items-center gap-2 flex-nowrap overflow-x-auto no-scrollbar -mx-4 px-4 pb-1 md:mx-0 md:px-0 md:pb-0 md:flex-wrap md:overflow-visible [&>button]:shrink-0 [&>button]:whitespace-nowrap">
          {onOpenDeedAnalyzer && (
            <button
              onClick={onOpenDeedAnalyzer}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors shadow-sm border ${
                isDeedAnalyzerActive
                  ? 'bg-amber-600 text-white border-amber-400'
                  : 'bg-slate-800 hover:bg-slate-700 text-amber-300 border-amber-700/50'
              }`}
              title="تحليل صك الحكم"
            >
              <FileSearch className="w-3.5 h-3.5" />
              <span>تحليل صك الحكم</span>
            </button>
          )}

          {onOpenChat && (
            <button
              onClick={onOpenChat}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors shadow-sm border cursor-pointer ${
                isChatActive
                  ? 'bg-emerald-700 text-white border-emerald-400'
                  : 'bg-emerald-950/80 hover:bg-emerald-900 text-emerald-300 border-emerald-700/60'
              }`}
              title="المحادثة والاستشارة العدلية المباشرة"
            >
              <MessageSquare className="w-3.5 h-3.5 text-amber-300" />
              <span>المحادثة والاستشارة المباشرة</span>
              {hasActiveDeedForChat && (
                <span className="w-2 h-2 rounded-full bg-amber-300 shrink-0" />
              )}
            </button>
          )}

          {onOpenDefendantAppeal && (
            <button
              onClick={onOpenDefendantAppeal}
              className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold bg-gradient-to-r from-amber-600 to-amber-700 hover:from-amber-500 hover:to-amber-600 text-white shadow-md shadow-amber-950/40 border border-amber-400/40 transition-all"
              title="توليد لائحة اعتراضية استئنافية ومساندة أهل المدعى عليه"
            >
              <HeartHandshake className="w-3.5 h-3.5 text-amber-200" />
              <span>لائحة الاعتراض للمدعى عليه (ناجز)</span>
            </button>
          )}

          <button
            onClick={onOpenMemorandum}
            className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all shadow-sm border ${
              isMemoStudioActive
                ? 'bg-emerald-600 text-white border-emerald-400 shadow-emerald-950/50'
                : 'bg-gradient-to-r from-emerald-800 to-emerald-700 hover:from-emerald-700 hover:to-emerald-600 text-white border-emerald-500/40'
            }`}
            title="وحدة صياغة المذكرات واللوائح القانونية"
          >
            <FileSignature className="w-3.5 h-3.5 text-amber-300" />
            <span>صياغة المذكرات واللوائح</span>
          </button>

          <button
            onClick={onOpenStatutes}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700/80 transition-colors shadow-sm cursor-pointer"
            title="تصفح مواد الأنظمة العدلية المعتمدة"
          >
            <BookOpen className="w-3.5 h-3.5 text-emerald-400" />
            <span>مستعرض المواد النظامية</span>
          </button>

          {onOpenAbout && (
            <button
              type="button"
              onClick={onOpenAbout}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700/80 transition-colors shadow-sm cursor-pointer"
              title="من نحن"
            >
              <Info className="w-3.5 h-3.5 text-emerald-400" />
              <span>من نحن</span>
            </button>
          )}

          {onOpenFaq && (
            <button
              type="button"
              onClick={onOpenFaq}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700/80 transition-colors shadow-sm cursor-pointer"
              title="الأسئلة الشائعة"
            >
              <HelpCircle className="w-3.5 h-3.5 text-amber-400" />
              <span>الأسئلة الشائعة</span>
            </button>
          )}

          <PWAInstallButton />

          {hasAnalysis && (
            <>
              <button
                onClick={onPrint}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 transition-colors"
                title="طباعة تقرير التحليل"
              >
                <Printer className="w-3.5 h-3.5 text-slate-400" />
                <span>طباعة</span>
              </button>

              <button
                onClick={onReset}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-400 hover:text-slate-200 hover:bg-slate-800 transition-colors"
                title="تحليل قضية جديدة"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>جديد</span>
              </button>
            </>
          )}
        </div>
      </div>
    </header>
  );
};

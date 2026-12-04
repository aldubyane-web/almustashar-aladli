import React, { useEffect, useState } from 'react';
import {
  X,
  User as UserIcon,
  Crown,
  Archive,
  Trash2,
  LogOut,
  CheckCircle2,
  AlertTriangle,
  Calendar,
  FileSearch,
  FileSignature,
  MessageSquare,
  Copy,
  Check,
  Loader2,
  ShieldAlert,
  RefreshCw,
  MailCheck,
} from 'lucide-react';
import {
  AccountModalTab,
  useAuthSubscription,
} from '../context/AuthSubscriptionContext';
import { ArchivedDeedRecord, SUBSCRIPTION_PLANS } from '../types/subscription';
import { UserPartyRole } from '../types/legal';

interface AccountSettingsModalProps {
  onOpenArchivedDeedInChat?: (deed: ArchivedDeedRecord) => void;
  onOpenPrivacyPolicy?: () => void;
}

function formatArabicDate(isoOrTimestamp: any): string {
  if (!isoOrTimestamp) return '—';
  try {
    let date: Date | null = null;
    if (typeof isoOrTimestamp === 'string') {
      const parsed = Date.parse(isoOrTimestamp);
      if (Number.isFinite(parsed)) date = new Date(parsed);
    } else if (typeof isoOrTimestamp?.toDate === 'function') {
      date = isoOrTimestamp.toDate();
    } else if (typeof isoOrTimestamp?.seconds === 'number') {
      date = new Date(isoOrTimestamp.seconds * 1000);
    }
    if (!date) return '—';
    return new Intl.DateTimeFormat('ar-SA', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    }).format(date);
  } catch {
    return '—';
  }
}

function partyRoleLabel(role?: UserPartyRole): string {
  if (role === 'plaintiff') return 'المدّعي';
  if (role === 'defendant') return 'المدّعى عليه';
  return 'غير محدد';
}

export const AccountSettingsModal: React.FC<AccountSettingsModalProps> = ({
  onOpenArchivedDeedInChat,
  onOpenPrivacyPolicy,
}) => {
  const {
    user,
    profile,
    isSubscribed,
    remainingTrialAnalyses,
    isEmailUnverified,
    archivedDeeds,
    archivedMemoranda,
    archivedConsultations,
    isAccountModalOpen,
    accountModalTab,
    closeAccountModal,
    openSubscriptionModal,
    signOutUser,
    resendVerificationEmail,
    cancelActivePlan,
    deleteAccountPermanently,
    deleteDeedFromArchive,
    deleteMemoFromArchive,
    deleteConsultationFromArchive,
  } = useAuthSubscription();

  const [activeTab, setActiveTab] = useState<AccountModalTab>(accountModalTab);
  const [archiveSubTab, setArchiveSubTab] = useState<'deeds' | 'memoranda' | 'consultations'>(
    'deeds'
  );
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [expandedItemId, setExpandedItemId] = useState<string | null>(null);
  const [confirmCancelSub, setConfirmCancelSub] = useState(false);
  const [isCancellingSub, setIsCancellingSub] = useState(false);

  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deleteAckChecked, setDeleteAckChecked] = useState(false);
  const [isDeletingAccount, setIsDeletingAccount] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [isResendingEmail, setIsResendingEmail] = useState(false);

  useEffect(() => {
    if (isAccountModalOpen) {
      setActiveTab(accountModalTab);
      setActionError(null);
      setActionSuccess(null);
      setConfirmCancelSub(false);
      setDeleteConfirmText('');
      setDeleteAckChecked(false);
    }
  }, [isAccountModalOpen, accountModalTab]);

  if (!isAccountModalOpen || !user) return null;

  const displayName =
    profile?.displayName || user.displayName || user.email?.split('@')[0] || 'مشترك';
  const email = profile?.email || user.email || '';

  const statusMeta = (() => {
    if (isSubscribed) {
      return {
        label: 'نشط',
        className: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40',
      };
    }
    if (profile?.subscriptionStatus === 'cancelled') {
      return {
        label: 'ملغى',
        className: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
      };
    }
    return {
      label: 'غير مشترك',
      className: 'bg-slate-800 text-slate-300 border-slate-700',
    };
  })();

  const activePlanConfig =
    profile?.subscriptionPlan === 'monthly'
      ? SUBSCRIPTION_PLANS.monthly
      : profile?.subscriptionPlan === 'annual'
        ? SUBSCRIPTION_PLANS.annual
        : null;

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2000);
    } catch {
      // ignore clipboard error
    }
  };

  const handleCancelSubscription = async () => {
    setActionError(null);
    setActionSuccess(null);
    setIsCancellingSub(true);
    try {
      await cancelActivePlan();
      setConfirmCancelSub(false);
      setActionSuccess('تم إلغاء التجديد التلقائي للاشتراك بنجاح.');
    } catch (err: any) {
      setActionError(err?.message || 'تعذر إلغاء الاشتراك حالياً.');
    } finally {
      setIsCancellingSub(false);
    }
  };

  const handleResendVerification = async () => {
    setActionError(null);
    setActionSuccess(null);
    setIsResendingEmail(true);
    try {
      await resendVerificationEmail();
      setActionSuccess('تم إرسال رابط التفعيل مجدداً إلى بريدك الإلكتروني.');
    } catch {
      setActionError('تعذر إرسال رابط التفعيل حالياً. يرجى المحاولة بعد قليل.');
    } finally {
      setIsResendingEmail(false);
    }
  };

  const handleRefreshVerification = async () => {
    try {
      await user.reload();
      window.location.reload();
    } catch {
      // ignore
    }
  };

  const handleDeleteAccount = async () => {
    if (!deleteAckChecked || deleteConfirmText.trim() !== 'حذف') return;
    setActionError(null);
    setIsDeletingAccount(true);
    try {
      await deleteAccountPermanently();
    } catch (err: any) {
      setActionError(
        err?.message || 'تعذر حذف الحساب حالياً. يرجى تسجيل الدخول مجدداً ثم إعادة المحاولة.'
      );
      setIsDeletingAccount(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 backdrop-blur-sm p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="account-modal-title"
    >
      <div className="w-full max-w-4xl bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl overflow-hidden my-auto flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="bg-gradient-to-l from-emerald-950/90 via-slate-900 to-slate-900 px-6 py-4 border-b border-slate-800 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-full bg-emerald-600/20 border border-emerald-500/40 flex items-center justify-center text-emerald-300 font-bold text-base shrink-0">
              {displayName.charAt(0)}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2
                  id="account-modal-title"
                  className="text-base font-bold text-white truncate"
                >
                  {displayName}
                </h2>
                <span
                  className={`px-2 py-0.5 rounded-md text-[11px] font-bold border ${statusMeta.className}`}
                >
                  {statusMeta.label}
                </span>
              </div>
              <p className="text-xs text-slate-400 truncate" dir="ltr">
                {email}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={signOutUser}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-950/50 hover:bg-rose-900/70 text-rose-200 border border-rose-800/60 text-xs font-bold transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>تسجيل الخروج</span>
            </button>
            <button
              type="button"
              onClick={closeAccountModal}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
              aria-label="إغلاق"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="flex items-center gap-1.5 px-6 pt-3 border-b border-slate-800 overflow-x-auto no-scrollbar shrink-0 bg-slate-950/40">
          <button
            type="button"
            onClick={() => {
              setActiveTab('profile');
              setActionError(null);
              setActionSuccess(null);
            }}
            className={`flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-bold border-b-2 transition-colors whitespace-nowrap ${
              activeTab === 'profile'
                ? 'border-emerald-400 text-emerald-300'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <UserIcon className="w-3.5 h-3.5" />
            <span>حسابي</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab('subscription');
              setActionError(null);
              setActionSuccess(null);
            }}
            className={`flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-bold border-b-2 transition-colors whitespace-nowrap ${
              activeTab === 'subscription'
                ? 'border-amber-400 text-amber-300'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Crown className="w-3.5 h-3.5" />
            <span>إدارة الاشتراك</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab('archive');
              setActionError(null);
              setActionSuccess(null);
            }}
            className={`flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-bold border-b-2 transition-colors whitespace-nowrap ${
              activeTab === 'archive'
                ? 'border-emerald-400 text-emerald-300'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Archive className="w-3.5 h-3.5" />
            <span>أرشيفي الخاص</span>
            <span className="px-1.5 py-0.2 rounded-full bg-slate-800 text-[10px] text-slate-300">
              {archivedDeeds.length + archivedMemoranda.length + archivedConsultations.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab('security');
              setActionError(null);
              setActionSuccess(null);
            }}
            className={`flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-bold border-b-2 transition-colors whitespace-nowrap ${
              activeTab === 'security'
                ? 'border-rose-400 text-rose-300'
                : 'border-transparent text-slate-400 hover:text-rose-300'
            }`}
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>حذف الحساب</span>
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="p-6 overflow-y-auto space-y-5 flex-1">
          {actionError && (
            <div className="p-3.5 rounded-xl bg-rose-950/50 border border-rose-800/60 text-xs text-rose-200 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <span>{actionError}</span>
            </div>
          )}

          {actionSuccess && (
            <div className="p-3.5 rounded-xl bg-emerald-950/50 border border-emerald-700/60 text-xs text-emerald-200 flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              <span>{actionSuccess}</span>
            </div>
          )}

          {/* TAB 1: PROFILE */}
          {activeTab === 'profile' && (
            <div className="space-y-5">
              {isEmailUnverified && (
                <div className="p-4 rounded-xl bg-amber-950/40 border border-amber-600/40 space-y-2.5">
                  <div className="flex items-start gap-2.5 text-xs text-amber-200">
                    <MailCheck className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                    <p className="leading-relaxed">
                      يرجى تأكيد بريدك الإلكتروني عبر الرابط المرسل إليك لتفعيل حفظ أرشيفك وإدارة اشتراكك.
                    </p>
                  </div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      type="button"
                      disabled={isResendingEmail}
                      onClick={handleResendVerification}
                      className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-slate-950 font-bold text-xs cursor-pointer"
                    >
                      {isResendingEmail ? 'جارٍ الإرسال...' : 'إعادة إرسال رابط التفعيل'}
                    </button>
                    <button
                      type="button"
                      onClick={handleRefreshVerification}
                      className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>تم التفعيل، تحديث الحالة</span>
                    </button>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="p-4 rounded-xl bg-slate-950 border border-slate-800">
                  <span className="text-[11px] text-slate-400 block">الصكوك المحفوظة</span>
                  <span className="text-2xl font-extrabold text-white mt-1 block">
                    {archivedDeeds.length}
                  </span>
                </div>
                <div className="p-4 rounded-xl bg-slate-950 border border-slate-800">
                  <span className="text-[11px] text-slate-400 block">المذكرات واللوائح</span>
                  <span className="text-2xl font-extrabold text-amber-300 mt-1 block">
                    {archivedMemoranda.length}
                  </span>
                </div>
                <div className="p-4 rounded-xl bg-slate-950 border border-slate-800">
                  <span className="text-[11px] text-slate-400 block">سجل الاستشارات</span>
                  <span className="text-2xl font-extrabold text-emerald-300 mt-1 block">
                    {archivedConsultations.length}
                  </span>
                </div>
              </div>

              <div className="p-4 rounded-xl bg-slate-950/70 border border-slate-800 space-y-2.5 text-xs">
                <div className="flex items-center justify-between py-1.5 border-b border-slate-800/80">
                  <span className="text-slate-400">اسم المشترك</span>
                  <span className="text-white font-semibold">{displayName}</span>
                </div>
                <div className="flex items-center justify-between py-1.5 border-b border-slate-800/80">
                  <span className="text-slate-400">البريد الإلكتروني</span>
                  <span className="text-slate-200" dir="ltr">
                    {email}
                  </span>
                </div>
                <div className="flex items-center justify-between py-1.5 border-b border-slate-800/80">
                  <span className="text-slate-400">حالة الاشتراك</span>
                  <span
                    className={`px-2 py-0.5 rounded-md font-bold border ${statusMeta.className}`}
                  >
                    {statusMeta.label}
                  </span>
                </div>
                <div className="flex items-center justify-between py-1.5 border-b border-slate-800/80">
                  <span className="text-slate-400">عزل البيانات والخصوصية</span>
                  <span className="text-emerald-400 font-semibold">
                    مفعّل — معزول بحسابك وحدك
                  </span>
                </div>
                <div className="flex items-center justify-between py-1.5">
                  <span className="text-slate-400">السياسة القانونية والخصوصية</span>
                  {onOpenPrivacyPolicy ? (
                    <button
                      type="button"
                      onClick={onOpenPrivacyPolicy}
                      className="text-emerald-400 hover:text-emerald-300 font-bold underline underline-offset-4 transition-colors cursor-pointer"
                    >
                      سياسة الخصوصية وشروط الاستخدام
                    </button>
                  ) : (
                    <a
                      href="./privacy.html"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-emerald-400 hover:text-emerald-300 font-bold underline underline-offset-4 transition-colors"
                    >
                      سياسة الخصوصية وشروط الاستخدام
                    </a>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: SUBSCRIPTION MANAGEMENT */}
          {activeTab === 'subscription' && (
            <div className="space-y-5">
              <div className="p-5 rounded-2xl bg-gradient-to-l from-emerald-950/50 via-slate-950 to-slate-950 border border-slate-800 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <span className="text-xs text-slate-400 block">الباقة الحالية</span>
                    <h3 className="text-lg font-extrabold text-white mt-0.5">
                      {activePlanConfig
                        ? `${activePlanConfig.nameAr}: ${activePlanConfig.priceSar} ${activePlanConfig.periodLabelAr}`
                        : 'لا يوجد اشتراك فعّال حالياً'}
                    </h3>
                  </div>
                  <span
                    className={`px-3 py-1 rounded-lg text-xs font-bold border self-start ${statusMeta.className}`}
                  >
                    الحالة: {statusMeta.label}
                  </span>
                </div>

                {activePlanConfig && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                    <div className="p-3.5 rounded-xl bg-slate-900/90 border border-slate-800 flex items-center gap-3">
                      <Calendar className="w-4 h-4 text-emerald-400 shrink-0" />
                      <div>
                        <span className="text-[11px] text-slate-400 block">تاريخ بدء الاشتراك</span>
                        <span className="text-xs font-bold text-white">
                          {formatArabicDate(profile?.subscriptionStartDate)}
                        </span>
                      </div>
                    </div>
                    <div className="p-3.5 rounded-xl bg-slate-900/90 border border-slate-800 flex items-center gap-3">
                      <Calendar className="w-4 h-4 text-amber-400 shrink-0" />
                      <div>
                        <span className="text-[11px] text-slate-400 block">
                          {profile?.autoRenew ? 'تاريخ التجديد القادم' : 'تاريخ انتهاء الصلاحية'}
                        </span>
                        <span className="text-xs font-bold text-white">
                          {formatArabicDate(profile?.subscriptionRenewalDate)}
                        </span>
                      </div>
                    </div>
                  </div>
                )}

                <div className="flex items-center gap-2.5 flex-wrap pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      closeAccountModal();
                      openSubscriptionModal();
                    }}
                    className="px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-xs transition-colors cursor-pointer"
                  >
                    {isSubscribed ? 'تغيير أو ترقية الباقة' : 'استعراض الباقات والاشتراك'}
                  </button>

                  {isSubscribed && !confirmCancelSub && (
                    <button
                      type="button"
                      onClick={() => setConfirmCancelSub(true)}
                      className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-rose-950/60 hover:text-rose-200 hover:border-rose-800/60 text-slate-300 border border-slate-700 font-semibold text-xs transition-colors cursor-pointer"
                    >
                      إلغاء الاشتراك
                    </button>
                  )}
                </div>

                {confirmCancelSub && (
                  <div className="p-4 rounded-xl bg-rose-950/40 border border-rose-800/60 space-y-3">
                    <p className="text-xs text-rose-200 leading-relaxed">
                      هل ترغب فعلاً في إلغاء اشتراكك الحالي؟ يمكنك إعادة الاشتراك في أي وقت لاحقاً.
                    </p>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={isCancellingSub}
                        onClick={handleCancelSubscription}
                        className="px-3.5 py-2 rounded-lg bg-rose-700 hover:bg-rose-600 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                      >
                        {isCancellingSub && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                        <span>تأكيد الإلغاء</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmCancelSub(false)}
                        className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold cursor-pointer"
                      >
                        تراجع
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <div className="p-4 rounded-xl bg-slate-950/80 border border-slate-800 text-xs text-slate-400 leading-relaxed">
                <strong className="text-slate-200 block mb-1">
                  تفاصيل الباقات وإدارة الاشتراك
                </strong>
                الباقة الشهرية: 180 ريال / شهرياً، والباقة السنوية: 460 ريال / سنوياً (توفير 79% مقارنة بالدفع الشهري — توفير 1,700 ريال سنوياً)، مع توافق كامل مع إدارة الاشتراكات والفوترة عبر متجر Google Play.
              </div>
            </div>
          )}

          {/* TAB 3: PERSONAL ISOLATED ARCHIVE */}
          {activeTab === 'archive' && !isSubscribed && Number.isFinite(remainingTrialAnalyses) && (
            <div className="p-6 rounded-2xl bg-amber-950/25 border border-amber-600/40 text-center space-y-3.5">
              <div className="w-12 h-12 rounded-2xl bg-amber-500/15 border border-amber-500/40 flex items-center justify-center text-amber-300 mx-auto">
                <Crown className="w-6 h-6" />
              </div>
              <h3 className="text-base font-extrabold text-white">
                حفظ السجل والأرشيف الكامل متاح للمشتركين فقط
              </h3>
              <p className="text-xs text-slate-300 leading-relaxed max-w-lg mx-auto">
                التجربة المجانية مقتصرة على تحليل صك واحد فقط. اشترك الآن في الباقة الشهرية (180 ريال / شهرياً) أو الباقة السنوية (460 ريال / سنوياً — توفير 79% مقارنة بالدفع الشهري) لحفظ سجل صكوكك ومذكراتك واستشاراتك والوصول إليها في أي وقت.
              </p>
              <button
                type="button"
                onClick={() => {
                  closeAccountModal();
                  openSubscriptionModal();
                }}
                className="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-xs transition-colors cursor-pointer"
              >
                عرض باقات الاشتراك
              </button>
            </div>
          )}

          {activeTab === 'archive' && (isSubscribed || !Number.isFinite(remainingTrialAnalyses)) && (
            <div className="space-y-4">
              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() => setArchiveSubTab('deeds')}
                  className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition-colors ${
                    archiveSubTab === 'deeds'
                      ? 'bg-emerald-700 text-white'
                      : 'bg-slate-950 text-slate-400 border border-slate-800 hover:text-slate-200'
                  }`}
                >
                  <FileSearch className="w-3.5 h-3.5" />
                  <span>الصكوك المحلّلة ({archivedDeeds.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setArchiveSubTab('memoranda')}
                  className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition-colors ${
                    archiveSubTab === 'memoranda'
                      ? 'bg-emerald-700 text-white'
                      : 'bg-slate-950 text-slate-400 border border-slate-800 hover:text-slate-200'
                  }`}
                >
                  <FileSignature className="w-3.5 h-3.5" />
                  <span>المذكرات المحفوظة ({archivedMemoranda.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setArchiveSubTab('consultations')}
                  className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition-colors ${
                    archiveSubTab === 'consultations'
                      ? 'bg-emerald-700 text-white'
                      : 'bg-slate-950 text-slate-400 border border-slate-800 hover:text-slate-200'
                  }`}
                >
                  <MessageSquare className="w-3.5 h-3.5" />
                  <span>سجل الاستشارات ({archivedConsultations.length})</span>
                </button>
              </div>

              {/* Deeds List */}
              {archiveSubTab === 'deeds' && (
                <div className="space-y-3">
                  {archivedDeeds.length === 0 ? (
                    <div className="p-8 rounded-2xl bg-slate-950/60 border border-slate-800 text-center text-xs text-slate-400">
                      لا توجد صكوك محفوظة في أرشيفك بعد. عند تحليل أي صك حكم سيتم حفظه تلقائياً هنا لحسابك وحدك.
                    </div>
                  ) : (
                    archivedDeeds.map((deed) => (
                      <div
                        key={deed.id}
                        className="p-4 rounded-xl bg-slate-950/80 border border-slate-800 space-y-2.5"
                      >
                        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                          <div>
                            <h4 className="text-sm font-bold text-white">{deed.title}</h4>
                            <div className="flex items-center gap-2 flex-wrap text-[11px] text-slate-400 mt-1">
                              {deed.courtName && <span>{deed.courtName}</span>}
                              {deed.deedNumber && <span>• صك رقم: {deed.deedNumber}</span>}
                              <span>• الصفة: {partyRoleLabel(deed.partyRole)}</span>
                              <span>• {formatArabicDate(deed.createdAt)}</span>
                            </div>
                          </div>
                          {deed.deadlineStatus && (
                            <span
                              className={`px-2 py-0.5 rounded-md text-[11px] font-semibold shrink-0 self-start ${
                                deed.isFinalOrExceeded
                                  ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                                  : 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                              }`}
                            >
                              {deed.deadlineStatus}
                            </span>
                          )}
                        </div>

                        {deed.verbatimVerdict && (
                          <p className="text-xs text-slate-300 line-clamp-2 bg-slate-900/80 p-2.5 rounded-lg border border-slate-800/80">
                            {deed.verbatimVerdict}
                          </p>
                        )}

                        <div className="flex items-center gap-2 flex-wrap pt-1">
                          {onOpenArchivedDeedInChat && (
                            <button
                              type="button"
                              onClick={() => {
                                onOpenArchivedDeedInChat(deed);
                                closeAccountModal();
                              }}
                              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-bold cursor-pointer"
                            >
                              <MessageSquare className="w-3.5 h-3.5" />
                              <span>ناقش مع المستشار</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              handleCopy(
                                deed.id,
                                `${deed.title}\nالمنطوق:\n${deed.verbatimVerdict}\n\nالملخص:\n${deed.summaryText}`
                              )
                            }
                            className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs cursor-pointer"
                          >
                            {copiedId === deed.id ? (
                              <Check className="w-3.5 h-3.5 text-emerald-400" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                            <span>{copiedId === deed.id ? 'تم النسخ' : 'نسخ'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteDeedFromArchive(deed.id)}
                            className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-rose-950/60 text-rose-300 border border-slate-800 text-xs cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>حذف</span>
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}

              {/* Memoranda List */}
              {archiveSubTab === 'memoranda' && (
                <div className="space-y-3">
                  {archivedMemoranda.length === 0 ? (
                    <div className="p-8 rounded-2xl bg-slate-950/60 border border-slate-800 text-center text-xs text-slate-400">
                      لا توجد مذكرات محفوظة في أرشيفك بعد. عند صياغة أي مذكرة أو لائحة سيتم حفظها في حسابك الخاص.
                    </div>
                  ) : (
                    archivedMemoranda.map((memo) => (
                      <div
                        key={memo.id}
                        className="p-4 rounded-xl bg-slate-950/80 border border-slate-800 space-y-2.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <h4 className="text-sm font-bold text-white">{memo.memoTitle}</h4>
                            <div className="flex items-center gap-2 flex-wrap text-[11px] text-slate-400 mt-1">
                              {memo.deedNumber && <span>صك رقم: {memo.deedNumber}</span>}
                              <span>• الصفة: {partyRoleLabel(memo.partyRole)}</span>
                              <span>• {formatArabicDate(memo.createdAt)}</span>
                            </div>
                          </div>
                        </div>

                        <div
                          className={`text-xs text-slate-300 whitespace-pre-wrap bg-slate-900/80 p-3 rounded-lg border border-slate-800/80 ${
                            expandedItemId === memo.id ? '' : 'line-clamp-3'
                          }`}
                        >
                          {memo.draftText}
                        </div>

                        <div className="flex items-center gap-2 flex-wrap">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedItemId((prev) => (prev === memo.id ? null : memo.id))
                            }
                            className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs cursor-pointer"
                          >
                            {expandedItemId === memo.id ? 'طي النص' : 'عرض النص كاملاً'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleCopy(memo.id, memo.draftText)}
                            className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-800/70 hover:bg-emerald-700 text-white text-xs cursor-pointer"
                          >
                            {copiedId === memo.id ? (
                              <Check className="w-3.5 h-3.5 text-emerald-300" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                            <span>{copiedId === memo.id ? 'تم النسخ' : 'نسخ المذكرة'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteMemoFromArchive(memo.id)}
                            className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-rose-950/60 text-rose-300 border border-slate-800 text-xs cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>حذف</span>
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}

              {/* Consultations List */}
              {archiveSubTab === 'consultations' && (
                <div className="space-y-3">
                  {archivedConsultations.length === 0 ? (
                    <div className="p-8 rounded-2xl bg-slate-950/60 border border-slate-800 text-center text-xs text-slate-400">
                      لا يوجد سجل استشارات محفوظ بعد. عند إجراء محادثة استشارية ستُحفظ تلقائياً في أرشيفك الخاص.
                    </div>
                  ) : (
                    archivedConsultations.map((cons) => (
                      <div
                        key={cons.id}
                        className="p-4 rounded-xl bg-slate-950/80 border border-slate-800 space-y-2.5"
                      >
                        <div>
                          <h4 className="text-sm font-bold text-white">{cons.title}</h4>
                          <div className="flex items-center gap-2 flex-wrap text-[11px] text-slate-400 mt-1">
                            {cons.deedNumber && <span>صك رقم: {cons.deedNumber}</span>}
                            <span>• الصفة: {partyRoleLabel(cons.partyRole)}</span>
                            <span>
                              • {cons.messageCount}{' '}
                              {cons.messageCount === 1
                                ? 'رسالة'
                                : cons.messageCount === 2
                                  ? 'رسالتان'
                                  : cons.messageCount <= 10
                                    ? 'رسائل'
                                    : 'رسالة'}
                            </span>
                            <span>• {formatArabicDate(cons.updatedAt || cons.createdAt)}</span>
                          </div>
                        </div>

                        <div
                          className={`text-xs text-slate-300 whitespace-pre-wrap bg-slate-900/80 p-3 rounded-lg border border-slate-800/80 ${
                            expandedItemId === cons.id ? '' : 'line-clamp-3'
                          }`}
                        >
                          {expandedItemId === cons.id
                            ? cons.transcriptText
                            : cons.lastMessagePreview || cons.transcriptText}
                        </div>

                        <div className="flex items-center gap-2 flex-wrap">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedItemId((prev) => (prev === cons.id ? null : cons.id))
                            }
                            className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs cursor-pointer"
                          >
                            {expandedItemId === cons.id ? 'طي المحادثة' : 'قراءة السجل كاملاً'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleCopy(cons.id, cons.transcriptText)}
                            className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-800/70 hover:bg-emerald-700 text-white text-xs cursor-pointer"
                          >
                            {copiedId === cons.id ? (
                              <Check className="w-3.5 h-3.5 text-emerald-300" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                            <span>{copiedId === cons.id ? 'تم النسخ' : 'نسخ السجل'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteConsultationFromArchive(cons.id)}
                            className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-rose-950/60 text-rose-300 border border-slate-800 text-xs cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>حذف</span>
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          )}

          {/* TAB 4: PERMANENT ACCOUNT & DATA DELETION (GOOGLE PLAY REQUIREMENT) */}
          {activeTab === 'security' && (
            <div className="p-5 rounded-2xl bg-rose-950/25 border border-rose-800/60 space-y-4">
              <div className="flex items-start gap-3">
                <ShieldAlert className="w-6 h-6 text-rose-400 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <h3 className="text-base font-extrabold text-rose-200">
                    حذف الحساب وجميع البيانات نهائياً
                  </h3>
                  <p className="text-xs text-rose-200/80 leading-relaxed">
                    سيؤدي هذا الإجراء إلى حذف حسابك نهائياً وإزالة جميع الصكوك المحلّلة، والمذكرات المحفوظة، وسجل الاستشارات المباشرة، وبيانات الاشتراك المرتبطة به دون إمكانية الاسترجاع.
                  </p>
                </div>
              </div>

              <label className="flex items-start gap-2.5 text-xs text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={deleteAckChecked}
                  onChange={(e) => setDeleteAckChecked(e.target.checked)}
                  className="mt-0.5 rounded border-slate-600 accent-rose-600"
                />
                <span>
                  أؤكد رغبتي في حذف حسابي وجميع بياناتي وأرشيفي القانوني نهائياً دون إمكانية الاسترجاع.
                </span>
              </label>

              <div className="space-y-1.5">
                <label className="text-xs text-slate-300 block">
                  للتأكيد، اكتب كلمة <strong className="text-rose-300">حذف</strong> في الحقل أدناه:
                </label>
                <input
                  type="text"
                  value={deleteConfirmText}
                  onChange={(e) => setDeleteConfirmText(e.target.value)}
                  placeholder="اكتب كلمة: حذف"
                  className="w-full max-w-xs px-3.5 py-2.5 rounded-xl bg-slate-950 border border-rose-800/60 focus:border-rose-500 focus:outline-none text-sm text-white placeholder:text-slate-500"
                />
              </div>

              <button
                type="button"
                disabled={
                  !deleteAckChecked || deleteConfirmText.trim() !== 'حذف' || isDeletingAccount
                }
                onClick={handleDeleteAccount}
                className="px-5 py-3 rounded-xl bg-rose-700 hover:bg-rose-600 disabled:opacity-40 disabled:cursor-not-allowed text-white font-extrabold text-xs sm:text-sm flex items-center gap-2 transition-all cursor-pointer"
              >
                {isDeletingAccount ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Trash2 className="w-4 h-4" />
                )}
                <span>حذف الحساب وجميع البيانات نهائياً</span>
              </button>
            </div>
          )}
        </div>

        {/* Account Modal Footer */}
        <div className="px-6 py-3 border-t border-slate-800 bg-slate-950/70 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
          <span className="text-slate-400">
            تطوير: <strong className="text-amber-300">أحمد الذبياني</strong>
          </span>
          {onOpenPrivacyPolicy ? (
            <button
              type="button"
              onClick={onOpenPrivacyPolicy}
              className="text-emerald-400 hover:text-emerald-300 font-semibold underline underline-offset-4 transition-colors cursor-pointer"
            >
              سياسة الخصوصية وشروط الاستخدام
            </button>
          ) : (
            <a
              href="./privacy.html"
              target="_blank"
              rel="noopener noreferrer"
              className="text-emerald-400 hover:text-emerald-300 font-semibold underline underline-offset-4 transition-colors"
            >
              سياسة الخصوصية وشروط الاستخدام
            </a>
          )}
        </div>
      </div>
    </div>
  );
};

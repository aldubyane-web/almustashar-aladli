import React, { useEffect, useState } from 'react';
import {
  X,
  Mail,
  Lock,
  User as UserIcon,
  ShieldCheck,
  Eye,
  EyeOff,
  Loader2,
  AlertCircle,
  CheckCircle2,
  Scale,
  ExternalLink,
} from 'lucide-react';
import { useAuthSubscription } from '../context/AuthSubscriptionContext';
import { firebaseConfigStatus } from '../firebase';

interface MappedAuthError {
  message: string;
  code: string;
  showRedirectFallback?: boolean;
}

function mapAuthErrorToArabic(err: any): MappedAuthError {
  const rawCode = typeof err?.code === 'string' ? err.code.trim() : '';
  const rawMsg = typeof err?.message === 'string' ? err.message.trim() : '';
  const hostname =
    typeof window !== 'undefined' && window.location?.hostname
      ? window.location.hostname
      : 'aldubyane-web.github.io';
  const projectLabel = firebaseConfigStatus.projectId || 'Firebase';

  switch (rawCode) {
    case 'auth/unauthorized-domain':
      return {
        code: rawCode,
        message: `النطاق الحالي (${hostname}) غير مضاف ضمن النطاقات المصرح بها في مشروع Firebase (${projectLabel}). أضف «${hostname}» في Firebase Console ← Authentication ← Settings ← Authorized domains، أو اربط مشروع Firebase الخاص بك عبر إعدادات GitHub Secrets (VITE_FIREBASE_*) ثم أعد النشر.`,
      };
    case 'auth/operation-not-allowed':
    case 'auth/configuration-not-found':
      return {
        code: rawCode,
        message:
          'طريقة تسجيل الدخول المختارة غير مفعّلة حالياً في إعدادات Firebase. فعّل «Email/Password» و«Google» من Firebase Console ← Authentication ← Sign-in method، أو استخدم الدخول السريع بحساب Google.',
      };
    case 'auth/invalid-api-key':
    case 'auth/api-key-not-valid.-please-pass-a-valid-api-key.':
    case 'auth/app-not-authorized':
      return {
        code: rawCode,
        message:
          'مفتاح API أو إعدادات تطبيق Firebase غير صالحة أو مقيّدة على نطاق مختلف. يرجى التحقق من إعدادات Firebase وقيود مفتاح API في Google Cloud Console.',
      };
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return {
        code: rawCode,
        message: 'البريد الإلكتروني أو كلمة المرور غير صحيحة. يرجى التحقق والمحاولة مجدداً.',
      };
    case 'auth/email-already-in-use':
      return {
        code: rawCode,
        message: 'هذا البريد الإلكتروني مسجّل مسبقاً. يرجى الانتقال إلى «تسجيل الدخول».',
      };
    case 'auth/weak-password':
      return {
        code: rawCode,
        message: 'كلمة المرور ضعيفة؛ يرجى اختيار 6 أحرف أو أرقام على الأقل.',
      };
    case 'auth/invalid-email':
      return {
        code: rawCode,
        message: 'صيغة البريد الإلكتروني غير صحيحة.',
      };
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return {
        code: rawCode,
        showRedirectFallback: true,
        message:
          'تم إغلاق نافذة تسجيل الدخول قبل إكمال العملية. يمكنك المحاولة مجدداً أو استخدام خيار «الدخول بحساب Google عبر إعادة التوجيه» أدناه.',
      };
    case 'auth/popup-blocked':
    case 'auth/operation-not-supported-in-this-environment':
      return {
        code: rawCode,
        showRedirectFallback: true,
        message:
          'منع المتصفح نافذة تسجيل الدخول المنبثقة. اضغط على «الدخول بحساب Google عبر إعادة التوجيه» أدناه أو اسمح بالنوافذ المنبثقة.',
      };
    case 'auth/too-many-requests':
      return {
        code: rawCode,
        message:
          'تم تكرار محاولات الدخول بشكل متسارع. يرجى الانتظار قليلاً ثم المحاولة مرة أخرى.',
      };
    case 'auth/network-request-failed':
      return {
        code: rawCode,
        message: 'تعذر الاتصال بالشبكة. يرجى التحقق من اتصالك بالإنترنت والمحاولة مجدداً.',
      };
    case 'auth/internal-error':
      return {
        code: rawCode,
        showRedirectFallback: true,
        message: `حدث خطأ داخلي أثناء المصادقة. تأكد من إضافة النطاق «${hostname}» في Authorized domains وتفعيل مزوّد الدخول، أو جرّب الدخول عبر إعادة التوجيه أدناه.`,
      };
    default:
      return {
        code: rawCode || 'auth/unknown-error',
        showRedirectFallback: true,
        message:
          rawMsg && !rawMsg.includes('Firebase:')
            ? rawMsg
            : `تعذر إتمام العملية حالياً.${rawCode ? '' : rawMsg ? ` (${rawMsg})` : ''}`,
      };
  }
}

interface AuthModalProps {
  onOpenPrivacyPolicy?: () => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({ onOpenPrivacyPolicy }) => {
  const {
    isAuthModalOpen,
    authModalInitialMode,
    closeAuthModal,
    authRedirectError,
    clearAuthRedirectError,
    signInWithGoogle,
    signInWithGoogleRedirect,
    signInWithEmail,
    registerWithEmail,
  } = useAuthSubscription();

  const [mode, setMode] = useState<'login' | 'register'>(authModalInitialMode);
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const [errorState, setErrorState] = useState<MappedAuthError | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  useEffect(() => {
    if (isAuthModalOpen) {
      setMode(authModalInitialMode);
      setInfoMsg(null);
      setPassword('');
      if (authRedirectError) {
        setErrorState(mapAuthErrorToArabic(authRedirectError));
      } else {
        setErrorState(null);
      }
    }
  }, [isAuthModalOpen, authModalInitialMode, authRedirectError]);

  if (!isAuthModalOpen) return null;

  const handleGoogleSignIn = async () => {
    setErrorState(null);
    setInfoMsg(null);
    clearAuthRedirectError();
    setIsGoogleLoading(true);
    try {
      await signInWithGoogle();
    } catch (err: any) {
      console.error('[AuthModal] Google sign-in error:', { code: err?.code, name: err?.name });
      setErrorState(mapAuthErrorToArabic(err));
    } finally {
      setIsGoogleLoading(false);
    }
  };

  const handleGoogleRedirectSignIn = async () => {
    setErrorState(null);
    setInfoMsg('جارٍ تحويلك لإتمام تسجيل الدخول بحساب Google...');
    clearAuthRedirectError();
    setIsGoogleLoading(true);
    try {
      await signInWithGoogleRedirect();
    } catch (err: any) {
      console.error('[AuthModal] Google redirect sign-in error:', { code: err?.code, name: err?.name });
      setInfoMsg(null);
      setErrorState(mapAuthErrorToArabic(err));
      setIsGoogleLoading(false);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorState(null);
    setInfoMsg(null);
    clearAuthRedirectError();

    if (!email.trim() || !password) {
      setErrorState({
        code: 'validation/missing-fields',
        message: 'يرجى إدخال البريد الإلكتروني وكلمة المرور.',
      });
      return;
    }

    if (mode === 'register') {
      if (!displayName.trim()) {
        setErrorState({
          code: 'validation/missing-name',
          message: 'يرجى إدخال الاسم الكامل.',
        });
        return;
      }
      if (password.length < 6) {
        setErrorState({
          code: 'auth/weak-password',
          message: 'يرجى اختيار كلمة مرور لا تقل عن 6 أحرف أو أرقام.',
        });
        return;
      }
    }

    setIsSubmitting(true);
    try {
      if (mode === 'login') {
        await signInWithEmail(email, password);
      } else {
        await registerWithEmail(displayName, email, password);
        setInfoMsg('تم إنشاء حسابك بنجاح، وتم إرسال رابط تفعيل إلى بريدك الإلكتروني.');
      }
    } catch (err: any) {
      console.error('[AuthModal] Email auth error:', { code: err?.code, name: err?.name });
      setErrorState(mapAuthErrorToArabic(err));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
    >
      <div className="w-full max-w-md bg-slate-900 border border-emerald-800/50 rounded-2xl shadow-2xl overflow-hidden my-auto">
        {/* Header */}
        <div className="bg-gradient-to-l from-emerald-950/90 via-slate-900 to-slate-900 px-6 py-5 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-amber-400">
              <Scale className="w-5 h-5" />
            </div>
            <div>
              <h2 id="auth-modal-title" className="text-base font-bold text-white">
                {mode === 'login' ? 'تسجيل الدخول إلى حسابك' : 'إنشاء حساب مشترك جديد'}
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                حساب مستقل وآمن لحفظ صكوكك ومذكراتك واستشاراتك
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={closeAuthModal}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
            aria-label="إغلاق"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 space-y-5">
          {/* Mode Tabs */}
          <div className="grid grid-cols-2 bg-slate-950 p-1 rounded-xl border border-slate-800">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setErrorState(null);
              }}
              className={`py-2 rounded-lg text-xs font-bold transition-all ${
                mode === 'login'
                  ? 'bg-emerald-700 text-white shadow-sm'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              تسجيل الدخول
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setErrorState(null);
              }}
              className={`py-2 rounded-lg text-xs font-bold transition-all ${
                mode === 'register'
                  ? 'bg-emerald-700 text-white shadow-sm'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              إنشاء حساب جديد
            </button>
          </div>

          {/* Quick Google Sign-In */}
          <div className="space-y-2">
            <button
              type="button"
              onClick={handleGoogleSignIn}
              disabled={isGoogleLoading || isSubmitting}
              className="w-full py-3 px-4 rounded-xl bg-white hover:bg-slate-100 text-slate-900 font-bold text-xs sm:text-sm flex items-center justify-center gap-2.5 shadow-md transition-all disabled:opacity-60 cursor-pointer"
            >
              {isGoogleLoading ? (
                <Loader2 className="w-4 h-4 animate-spin text-emerald-700" />
              ) : (
                <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M23.745 12.27c0-.79-.07-1.54-.19-2.27h-11.3v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
                  />
                  <path
                    fill="#34A853"
                    d="M12.255 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96h-3.98v3.09C3.515 21.3 7.565 24 12.255 24z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.525 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62h-3.98a11.86 11.86 0 000 10.76l3.98-3.09z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12.255 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C18.205 1.19 15.495 0 12.255 0c-4.69 0-8.74 2.7-10.71 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
                  />
                </svg>
              )}
              <span>الدخول السريع بحساب Google</span>
            </button>

            <button
              type="button"
              onClick={handleGoogleRedirectSignIn}
              disabled={isGoogleLoading || isSubmitting}
              className="w-full py-1.5 text-[11px] text-slate-400 hover:text-emerald-300 flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50 cursor-pointer"
            >
              <ExternalLink className="w-3 h-3" />
              <span>مشكلة في النافذة المنبثقة؟ الدخول عبر إعادة التوجيه</span>
            </button>
          </div>

          {/* Divider */}
          <div className="relative flex items-center justify-center">
            <div className="border-t border-slate-800 w-full" />
            <span className="bg-slate-900 px-3 text-[11px] text-slate-500 whitespace-nowrap">
              أو بالبريد الإلكتروني وكلمة المرور
            </span>
            <div className="border-t border-slate-800 w-full" />
          </div>

          {/* Alerts */}
          {errorState && (
            <div className="p-3.5 rounded-xl bg-rose-950/60 border border-rose-800/70 text-xs text-rose-100 space-y-2.5">
              <div className="flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                <div className="space-y-1.5 flex-1">
                  <p className="leading-relaxed">{errorState.message}</p>
                  {errorState.code && !errorState.code.startsWith('validation/') && (
                    <div
                      dir="ltr"
                      className="inline-block px-2 py-0.5 rounded bg-rose-900/70 border border-rose-700/60 font-mono text-[11px] text-rose-200"
                    >
                      {errorState.code}
                    </div>
                  )}
                </div>
              </div>
              {errorState.showRedirectFallback && (
                <button
                  type="button"
                  onClick={handleGoogleRedirectSignIn}
                  disabled={isGoogleLoading || isSubmitting}
                  className="w-full py-2 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 border border-rose-700/50 text-amber-300 font-bold text-[11px] flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>الدخول بحساب Google عبر إعادة التوجيه</span>
                </button>
              )}
            </div>
          )}

          {infoMsg && (
            <div className="p-3 rounded-xl bg-emerald-950/50 border border-emerald-700/60 text-xs text-emerald-200 flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              <span className="leading-relaxed">{infoMsg}</span>
            </div>
          )}

          {/* Email Form */}
          <form onSubmit={handleEmailSubmit} className="space-y-3.5">
            {mode === 'register' && (
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-300 block">الاسم الكامل</label>
                <div className="relative">
                  <UserIcon className="w-4 h-4 text-slate-500 absolute right-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="مثال: عبدالله بن محمد"
                    autoComplete="name"
                    className="w-full pr-10 pl-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700 focus:border-emerald-500 focus:outline-none text-sm text-white placeholder:text-slate-500"
                  />
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-300 block">البريد الإلكتروني</label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-500 absolute right-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
                  dir="ltr"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@example.com"
                  autoComplete="email"
                  className="w-full pr-10 pl-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700 focus:border-emerald-500 focus:outline-none text-sm text-white text-right placeholder:text-slate-500"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-300 block">كلمة المرور</label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-500 absolute right-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  dir="ltr"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  className="w-full pr-10 pl-10 py-2.5 rounded-xl bg-slate-950 border border-slate-700 focus:border-emerald-500 focus:outline-none text-sm text-white text-right placeholder:text-slate-500"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300"
                  aria-label={showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={isSubmitting || isGoogleLoading}
              className="w-full py-3 rounded-xl bg-gradient-to-r from-emerald-700 to-emerald-600 hover:from-emerald-600 hover:to-emerald-500 text-white font-bold text-sm flex items-center justify-center gap-2 shadow-lg transition-all disabled:opacity-60 cursor-pointer"
            >
              {isSubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>{mode === 'login' ? 'تسجيل الدخول' : 'إنشاء الحساب'}</span>
            </button>
          </form>

          {/* Privacy & Isolation Note */}
          <div className="p-3 rounded-xl bg-slate-950/80 border border-slate-800 space-y-2 text-[11px] text-slate-400">
            <div className="flex items-start gap-2.5">
              <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              <p className="leading-relaxed">
                تُحفظ جميع صكوكك ومذكراتك واستشاراتك داخل حسابك الخاص بشكل معزول تماماً، ولا يمكن لأي مستخدم آخر الاطلاع عليها.
              </p>
            </div>
            <div className="pt-1.5 border-t border-slate-800/80 flex items-center justify-between gap-2 flex-wrap">
              <span>بمتابعة التسجيل أو الدخول فأنت توافق على:</span>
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

          <button
            type="button"
            onClick={closeAuthModal}
            className="w-full text-center text-xs text-slate-400 hover:text-slate-200 transition-colors cursor-pointer"
          >
            المتابعة دون تسجيل الدخول
          </button>
        </div>
      </div>
    </div>
  );
};

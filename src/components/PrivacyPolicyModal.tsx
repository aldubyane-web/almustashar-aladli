import React, { useEffect } from 'react';
import {
  X,
  ShieldCheck,
  Database,
  Lock,
  Scale,
  Trash2,
  UserCheck,
  FileText,
  ExternalLink,
  ArrowRight,
} from 'lucide-react';
import { getPublicAssetUrl } from '../utils/clientDeedAnalyzer';

interface PrivacyPolicyModalProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenAccountDeletion?: () => void;
  isLoggedIn?: boolean;
}

interface PrivacyPolicyContentProps {
  onOpenAccountDeletion?: () => void;
  isLoggedIn?: boolean;
}

export const PrivacyPolicyContent: React.FC<PrivacyPolicyContentProps> = ({
  onOpenAccountDeletion,
  isLoggedIn = false,
}) => {
  return (
    <div className="space-y-5 text-sm text-slate-300 leading-relaxed">
      {/* Intro & Developer Banner */}
      <div className="p-4 rounded-xl bg-gradient-to-l from-emerald-950/60 via-slate-950 to-slate-950 border border-emerald-800/40 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-emerald-300 font-bold text-sm">
            <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>التزامنا بحماية خصوصيتك وسرية مستنداتك القضائية</span>
          </div>
          <span className="text-[11px] font-semibold text-amber-300 bg-amber-500/10 border border-amber-500/30 px-2.5 py-0.5 rounded-md">
            تطوير: أحمد الذبياني
          </span>
        </div>
        <p className="text-xs text-slate-300 leading-relaxed">
          تنطبق هذه السياسة وشروط الاستخدام على تطبيق وموقع{' '}
          <strong className="text-white">«المستشار العدلي الذكي»</strong>، وتوضح بشفافية تامة آلية
          جمع البيانات وحمايتها وعزلها، وضوابط استخدام المخرجات التحليلية، وحقك الكامل في حذف
          حسابك وبياناتك في أي وقت.
        </p>
      </div>

      {/* Section 1: Data Collected */}
      <section className="p-4 rounded-xl bg-slate-950/80 border border-slate-800 space-y-2.5">
        <h3 className="text-sm font-extrabold text-white flex items-center gap-2">
          <Database className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>أولاً: البيانات التي يتم جمعها</span>
        </h3>
        <p className="text-xs text-slate-300">
          يقتصر جمع البيانات في تطبيق «المستشار العدلي الذكي» على الحد الأدنى اللازم لتشغيل
          الخدمات وتخصيص حسابك المستقل، ويشمل ذلك:
        </p>
        <ul className="space-y-2 text-xs text-slate-300 pr-4 list-disc marker:text-emerald-500">
          <li>
            <strong className="text-slate-100">بيانات الحساب:</strong> الاسم والبريد الإلكتروني
            المرتبطان بحسابك عند إنشاء حساب جديد أو تسجيل الدخول السريع بحساب Google، وذلك
            لتعريف حسابك وحفظ أرشيفك الخاص.
          </li>
          <li>
            <strong className="text-slate-100">النصوص والمستندات المرفوعة للتحليل:</strong> صكوك
            الأحكام، والمحاضر، والنصوص، والملفات، والأسئلة التي ترفعها أو تدخلها بغرض التحليل
            وصياغة المذكرات والاستشارة المباشرة.
          </li>
          <li>
            <strong className="text-slate-100">حالة الاشتراك:</strong> نوع الباقة (الشهرية أو
            السنوية)، وحالة التفعيل، وتواريخ البدء والتجديد أو الإلغاء،{' '}
            <strong className="text-emerald-300">
              دون تخزين أي بيانات للبطاقات البنكية أو أرقام الحسابات المالية
            </strong>{' '}
            داخل التطبيق؛ حيث تتم عمليات الدفع والفوترة عبر قنوات الدفع المعتمدة مثل متجر Google
            Play.
          </li>
        </ul>
      </section>

      {/* Section 2: Data Isolation & Confidentiality */}
      <section className="p-4 rounded-xl bg-slate-950/80 border border-slate-800 space-y-2.5">
        <h3 className="text-sm font-extrabold text-white flex items-center gap-2">
          <Lock className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>ثانياً: عزل البيانات والسرية وعدم البيع لأي طرف ثالث</span>
        </h3>
        <ul className="space-y-2 text-xs text-slate-300 pr-4 list-disc marker:text-emerald-500">
          <li>
            تُحفظ بيانات ومستندات كل مشترك (الصكوك المحلّلة، المذكرات واللوائح، وسجل الاستشارات)
            <strong className="text-slate-100"> بمعزل تام في حسابه الخاص</strong> ووفق صلاحيات
            وصول مقيدة بصاحب الحساب وحده، بحيث لا يمكن لأي مستخدم آخر الاطلاع عليها.
          </li>
          <li>
            يلتزم التطبيق بالحفاظ على سرية كافة النصوص والوثائق المرفوعة،{' '}
            <strong className="text-emerald-300">
              ولا يقوم ببيع بيانات المستخدمين أو تأجيرها أو مشاركتها مع أي طرف ثالث
            </strong>{' '}
            لأغراض إعلانية أو تسويقية.
          </li>
          <li>
            عند قيامك بـ «تسجيل الخروج»، يتم إنهاء الجلسة فوراً وإخفاء جميع بياناتك وأرشيفك عن
            الشاشة حتى تعود لتسجيل الدخول مجدداً.
          </li>
        </ul>
      </section>

      {/* Section 3: Legal Disclaimer & Terms of Use */}
      <section className="p-4 rounded-xl bg-amber-950/20 border border-amber-700/40 space-y-2.5">
        <h3 className="text-sm font-extrabold text-amber-200 flex items-center gap-2">
          <Scale className="w-4 h-4 text-amber-400 shrink-0" />
          <span>ثالثاً: إخلاء المسؤولية وشروط الاستخدام</span>
        </h3>
        <ul className="space-y-2 text-xs text-slate-200/90 pr-4 list-disc marker:text-amber-400">
          <li>
            جميع المخرجات والتحليلات والتوصيات ومسودات المذكرات واللوائح التي يقدّمها التطبيق هي{' '}
            <strong className="text-amber-200">
              للتوضيح والمساعدة في الفهم والصياغة فقط، ولا تُعد استشارة قانونية رسمية ولا تغني عن
              مراجعة المحامي المرخص
            </strong>{' '}
            أو الجهات القضائية المختصة.
          </li>
          <li>
            يتحمل المستخدم كامل المسؤولية النظامية عن مراجعة وتدقيق جميع التواريخ والوقائع والمدد
            النظامية والصياغات قبل اعتمادها أو تقديمها للمحاكم أو منصة ناجز أو أي جهة رسمية.
          </li>
          <li>
            يلتزم المستخدم باستخدام التطبيق للأغراض المشروعة فقط، وبعدم إساءة استخدام الخدمة أو
            رفع محتوى ينتهك الأنظمة المرعية أو حقوق الآخرين.
          </li>
          <li>
            تُدار الباقات والاشتراكات (الباقة الشهرية والباقة السنوية) بشفافية، ويحق للمشترك إلغاء
            التجديد التلقائي في أي وقت من صفحة إدارة الاشتراك.
          </li>
        </ul>
      </section>

      {/* Section 4: Account & Data Deletion */}
      <section className="p-4 rounded-xl bg-rose-950/20 border border-rose-800/40 space-y-2.5">
        <h3 className="text-sm font-extrabold text-rose-200 flex items-center gap-2">
          <Trash2 className="w-4 h-4 text-rose-400 shrink-0" />
          <span>رابعاً: حذف الحساب وجميع البيانات نهائياً</span>
        </h3>
        <p className="text-xs text-slate-200/90 leading-relaxed">
          يمنحك التطبيق تحكماً كاملاً في بياناتك؛ حيث يمكنك{' '}
          <strong className="text-white">حذف حسابك وجميع بياناتك نهائياً في أي وقت</strong>{' '}
          مباشرةً من داخل صفحة <strong className="text-rose-200">«حسابي» ← تبويب «حذف الحساب»</strong>{' '}
          داخل التطبيق، مما يؤدي إلى الإزالة النهائية للحساب وكافة الصكوك المحلّلة والمذكرات
          المحفوظة وسجل الاستشارات وبيانات الاشتراك المرتبطة به دون إمكانية الاسترجاع.
        </p>
        {isLoggedIn && onOpenAccountDeletion && (
          <div className="pt-1">
            <button
              type="button"
              onClick={onOpenAccountDeletion}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-900/50 hover:bg-rose-800/70 text-rose-100 border border-rose-700/60 text-xs font-bold transition-colors cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>الانتقال إلى خيار حذف الحساب والبيانات</span>
            </button>
          </div>
        )}
      </section>

      {/* Section 5: Developer Details & Updates */}
      <section className="p-4 rounded-xl bg-slate-950/80 border border-slate-800 space-y-2.5">
        <h3 className="text-sm font-extrabold text-white flex items-center gap-2">
          <UserCheck className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>خامساً: بيانات المطور وتحديثات السياسة</span>
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
          <div className="p-3 rounded-lg bg-slate-900/90 border border-slate-800">
            <span className="text-[11px] text-slate-400 block">اسم التطبيق</span>
            <span className="font-bold text-white mt-0.5 block">المستشار العدلي الذكي</span>
          </div>
          <div className="p-3 rounded-lg bg-slate-900/90 border border-slate-800">
            <span className="text-[11px] text-slate-400 block">المطور</span>
            <span className="font-bold text-amber-300 mt-0.5 block">تطوير: أحمد الذبياني</span>
          </div>
        </div>
        <p className="text-[11px] text-slate-400 leading-relaxed">
          قد نقوم بتحديث سياسة الخصوصية وشروط الاستخدام عند الحاجة لمواكبة التطويرات الجديدة أو
          المتطلبات التنظيمية، ويُعرض دائماً أحدث إصدار داخل التطبيق وعلى الصفحة المستقلة للخصوصية.
        </p>
      </section>
    </div>
  );
};

export const PrivacyPolicyModal: React.FC<PrivacyPolicyModalProps> = ({
  isOpen,
  onClose,
  onOpenAccountDeletion,
  isLoggedIn = false,
}) => {
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/85 backdrop-blur-sm p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="privacy-policy-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-3xl bg-slate-900 border border-emerald-800/50 rounded-2xl shadow-2xl overflow-hidden my-auto flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="bg-gradient-to-l from-emerald-950/90 via-slate-900 to-slate-900 px-6 py-4 border-b border-slate-800 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
              <FileText className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2
                id="privacy-policy-modal-title"
                className="text-base font-extrabold text-white truncate"
              >
                سياسة الخصوصية وشروط الاستخدام
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                المستشار العدلي الذكي • تطوير: أحمد الذبياني
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
            aria-label="إغلاق"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="p-6 overflow-y-auto flex-1">
          <PrivacyPolicyContent
            isLoggedIn={isLoggedIn}
            onOpenAccountDeletion={
              onOpenAccountDeletion
                ? () => {
                    onClose();
                    onOpenAccountDeletion();
                  }
                : undefined
            }
          />
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 border-t border-slate-800 bg-slate-950/70 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <a
            href={getPublicAssetUrl('privacy.html')}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-400 hover:text-emerald-300 transition-colors"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>فتح الصفحة المستقلة لسياسة الخصوصية</span>
          </a>

          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-bold transition-colors cursor-pointer"
          >
            إغلاق
          </button>
        </div>
      </div>
    </div>
  );
};

interface PrivacyPolicyStandaloneViewProps {
  onBackToApp: () => void;
}

export const PrivacyPolicyStandaloneView: React.FC<PrivacyPolicyStandaloneViewProps> = ({
  onBackToApp,
}) => {
  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col" dir="rtl">
      <header className="border-b border-slate-800 bg-slate-900/80 backdrop-blur-md sticky top-0 z-20">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 py-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-amber-400">
              <Scale className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-base sm:text-lg font-extrabold text-white">
                سياسة الخصوصية وشروط الاستخدام
              </h1>
              <p className="text-xs text-slate-400">
                تطبيق المستشار العدلي الذكي • تطوير: أحمد الذبياني
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onBackToApp}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-bold transition-colors cursor-pointer shrink-0"
          >
            <ArrowRight className="w-4 h-4" />
            <span>العودة للتطبيق</span>
          </button>
        </div>
      </header>

      <main className="max-w-4xl w-full mx-auto px-4 sm:px-6 py-8 flex-1">
        <PrivacyPolicyContent />
      </main>

      <footer className="border-t border-slate-900 bg-slate-950 py-6 text-center text-xs text-slate-500 space-y-1.5">
        <p className="text-slate-300 font-semibold">تطوير: أحمد الذبياني</p>
        <p>المستشار العدلي الذكي • الأنظمة القضائية بالمملكة العربية السعودية</p>
      </footer>
    </div>
  );
};

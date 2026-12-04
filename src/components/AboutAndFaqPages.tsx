import React, { useEffect } from 'react';
import { X, Scale, Info, HelpCircle, AlertTriangle, ArrowRight } from 'lucide-react';

export const FAQ_ITEMS: ReadonlyArray<{ question: string; answer: string }> = [
  {
    question: 'س: ما هي الخدمات التي تقدمها المنصة؟',
    answer:
      'ج: نقدم تحليلاً أولياً لصكوك الأحكام، ومحاضر الضبط، وتحقيقات النيابة، بالإضافة إلى مساعدة في صياغة المذكرات واللوائح، واستعراض المواد النظامية وفق الأنظمة المعمول بها في المملكة العربية السعودية.',
  },
  {
    question: 'س: ما أنواع الملفات التي يمكنني رفعها؟',
    answer:
      'ج: نقبل ملفات PDF، وصور JPG وPNG وWebP، كما يمكنك لصق نص الصك أو المستند مباشرة في المربع المخصص.',
  },
  {
    question: 'س: هل التحليل الذي أحصل عليه يغني عن مراجعة المحامي؟',
    answer:
      'ج: لا أبداً. التحليل والمسودات الناتجة هما أداة مساعدة للتوضيح والتهيئة الأولية فقط، ولا يُعدّان استشارة قانونية، ويجب عليك دائماً مراجعة محامٍ مختص ومطابقة البيانات مع الصك الأصلي وملف القضية قبل التقديم.',
  },
  {
    question: 'س: كم يستغرق الحصول على التحليل؟',
    answer:
      'ج: تتم معالجة الطلبات بسرعة فورية عادةً، وقد يختلف الوقت قليلاً بحسب حجم الملف أو عدد صفحاته أو وضوح النص والصور المرفقة.',
  },
  {
    question: 'س: ما الذي يجب مراعاته عند مراجعة المخرجات قبل استخدامها؟',
    answer:
      'ج: يُنصح دائماً بمراجعة دقة الأسماء والأرقام والتواريخ والمبالغ، والتحقق من درجة الحكم وحالته النظامية (ابتدائي، مستأنف، مكتسب القطعية، أو واجب التنفيذ)، واستكمال أي بيانات غير واردة في المستند من ملف القضية أو منصة ناجز.',
  },
];

export const AboutUsContent: React.FC = () => {
  return (
    <div className="space-y-5 text-sm text-slate-200 leading-relaxed" dir="rtl">
      <section className="p-5 rounded-xl bg-gradient-to-l from-emerald-950/60 via-slate-950 to-slate-950 border border-emerald-800/40 space-y-4">
        <h3 className="text-base font-extrabold text-white">من نحن</h3>
        <p className="text-sm text-slate-200 leading-8">
          نحن منصة المستشار العدلي الذكي، منصة متخصصة في تقديم أدوات مساعدة لفحص وتحليل صكوك
          الأحكام، ومحاضر الضبط الجنائي، وتحقيقات النيابة العامة، ودعم قراءة الصكوك والمستندات في
          مختلف المسارات (الجزائية، والحقوقية، والمقاولات، وغيرها من الأنظمة ذات الصلة) وفقاً للأنظمة
          السارية في المملكة العربية السعودية، مثل نظام الإجراءات الجزائية، ونظام الإثبات، ونظام
          المرافعات الشرعية، ونظام المعاملات المدنية.
        </p>
        <p className="text-sm text-slate-300 leading-8">
          تهدف المنصة إلى تسهيل فهم النصوص النظامية والقضائية على الأفراد، من خلال تقديم تحليلات
          ومسوّدات أولية تساعدهم على معرفة موقفهم، والتعرف على مدد الاعتراض والحالات الإجرائية،
          وصياغة المذكرات واللوائح بناءً على ما يرد في المستند المرفق أو المدخل دون إضافة وقائع من
          خارج النص.
        </p>
      </section>

      <section className="p-5 rounded-xl bg-amber-950/25 border border-amber-700/45 space-y-2">
        <div className="flex items-start gap-2.5">
          <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-1" />
          <p className="text-sm text-amber-100/95 leading-8">
            <strong className="text-amber-300">تنبيه هام:</strong> جميع ما تقدمه المنصة هو لأغراض
            التوضيح والمساعدة الأولية فقط، ولا يُعتبر بأي حال من الأحوال استشارة قانونية رسمية أو
            بديلاً عن دراسة ملف القضية بالكامل، لذلك ننصح دائماً بمراجعة محامٍ أو مختص نظامي مرخص
            قبل اعتماد أي مذكرة أو اتخاذ أي إجراء قضائي.
          </p>
        </div>
      </section>

      <div className="pt-1 text-center">
        <p className="text-sm font-bold text-emerald-300">منصة المستشار العدلي الذكي</p>
      </div>
    </div>
  );
};

export const FaqContent: React.FC = () => {
  return (
    <div className="space-y-4 text-sm text-slate-200 leading-relaxed" dir="rtl">
      {FAQ_ITEMS.map((item, index) => (
        <section
          key={index}
          className="p-4 sm:p-5 rounded-xl bg-slate-950/85 border border-slate-800 space-y-2.5"
        >
          <h3 className="text-sm sm:text-base font-extrabold text-emerald-300 leading-7">
            {item.question}
          </h3>
          <p className="text-sm text-slate-200 leading-8">{item.answer}</p>
        </section>
      ))}

      <div className="pt-2 text-center">
        <p className="text-sm font-bold text-emerald-300">منصة المستشار العدلي الذكي</p>
      </div>
    </div>
  );
};

interface InfoModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const AboutUsModal: React.FC<InfoModalProps> = ({ isOpen, onClose }) => {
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
      aria-labelledby="about-us-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-3xl bg-slate-900 border border-emerald-800/50 rounded-2xl shadow-2xl overflow-hidden my-auto flex flex-col max-h-[90vh]">
        <div className="bg-gradient-to-l from-emerald-950/90 via-slate-900 to-slate-900 px-6 py-4 border-b border-slate-800 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
              <Info className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 id="about-us-modal-title" className="text-base font-extrabold text-white truncate">
                من نحن
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">منصة المستشار العدلي الذكي</p>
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

        <div className="p-6 overflow-y-auto flex-1">
          <AboutUsContent />
        </div>

        <div className="px-6 py-3.5 border-t border-slate-800 bg-slate-950/70 flex items-center justify-end shrink-0">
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

export const FaqModal: React.FC<InfoModalProps> = ({ isOpen, onClose }) => {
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
      aria-labelledby="faq-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-3xl bg-slate-900 border border-emerald-800/50 rounded-2xl shadow-2xl overflow-hidden my-auto flex flex-col max-h-[90vh]">
        <div className="bg-gradient-to-l from-emerald-950/90 via-slate-900 to-slate-900 px-6 py-4 border-b border-slate-800 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-amber-400 shrink-0">
              <HelpCircle className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 id="faq-modal-title" className="text-base font-extrabold text-white truncate">
                الأسئلة الشائعة
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">منصة المستشار العدلي الذكي</p>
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

        <div className="p-6 overflow-y-auto flex-1">
          <FaqContent />
        </div>

        <div className="px-6 py-3.5 border-t border-slate-800 bg-slate-950/70 flex items-center justify-end shrink-0">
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

interface StandaloneInfoViewProps {
  onBackToApp: () => void;
}

export const AboutUsStandaloneView: React.FC<StandaloneInfoViewProps> = ({ onBackToApp }) => {
  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col" dir="rtl">
      <header className="border-b border-slate-800 bg-slate-900/80 backdrop-blur-md sticky top-0 z-20">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 py-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-amber-400">
              <Scale className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-base sm:text-lg font-extrabold text-white">من نحن</h1>
              <p className="text-xs text-slate-400">منصة المستشار العدلي الذكي</p>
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
        <AboutUsContent />
      </main>

      <footer className="border-t border-slate-900 bg-slate-950 py-6 text-center text-xs text-slate-500">
        <p className="text-slate-300 font-semibold">منصة المستشار العدلي الذكي</p>
      </footer>
    </div>
  );
};

export const FaqStandaloneView: React.FC<StandaloneInfoViewProps> = ({ onBackToApp }) => {
  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col" dir="rtl">
      <header className="border-b border-slate-800 bg-slate-900/80 backdrop-blur-md sticky top-0 z-20">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 py-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-amber-400">
              <Scale className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-base sm:text-lg font-extrabold text-white">الأسئلة الشائعة</h1>
              <p className="text-xs text-slate-400">منصة المستشار العدلي الذكي</p>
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
        <FaqContent />
      </main>

      <footer className="border-t border-slate-900 bg-slate-950 py-6 text-center text-xs text-slate-500">
        <p className="text-slate-300 font-semibold">منصة المستشار العدلي الذكي</p>
      </footer>
    </div>
  );
};

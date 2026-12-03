import React, { useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  // Suppress button when already running as an installed standalone/TWA app
  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-emerald-700 hover:bg-emerald-600 text-white border border-emerald-400/50 transition-colors shadow-sm cursor-pointer"
        title="تثبيت التطبيق على جهازك للوصول السريع"
      >
        <Download className="w-3.5 h-3.5 text-amber-200" />
        <span>تثبيت التطبيق</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-emerald-300 border border-emerald-700/50 transition-colors cursor-pointer"
          title="إضافة التطبيق إلى الشاشة الرئيسية"
        >
          <Download className="w-3.5 h-3.5 text-amber-300" />
          <span>تثبيت التطبيق</span>
        </button>

        {showIOSGuide && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
            dir="rtl"
          >
            <div className="w-full max-w-sm rounded-2xl bg-slate-900 border border-emerald-800/60 p-6 shadow-2xl space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold text-white flex items-center gap-2">
                  <Share className="w-4 h-4 text-amber-400" />
                  <span>تثبيت التطبيق على iPhone و iPad</span>
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
                  aria-label="إغلاق"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <ol className="space-y-2 text-xs sm:text-sm text-slate-300 leading-relaxed list-decimal list-inside">
                <li>
                  اضغط على زر <strong className="text-white">المشاركة</strong> في شريط متصفح Safari.
                </li>
                <li>
                  مرّر للأسفل واختر <strong className="text-emerald-300">إضافة إلى الصفحة الرئيسية</strong>.
                </li>
                <li>
                  اضغط على <strong className="text-white">إضافة</strong> ليظهر التطبيق مباشرة على شاشتك.
                </li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="w-full rounded-xl bg-emerald-700 hover:bg-emerald-600 py-2.5 text-xs font-bold text-white transition-colors cursor-pointer"
              >
                حسناً
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};

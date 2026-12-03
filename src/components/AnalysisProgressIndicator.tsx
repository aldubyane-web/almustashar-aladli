import React, { useEffect, useState } from 'react';
import { CheckCircle2, Clock, FileText, Loader2 } from 'lucide-react';

interface AnalysisProgressIndicatorProps {
  mode: 'file' | 'text';
  fileName?: string;
  partyRoleLabel?: string;
  /** Optional stage hint from caller (0 = preparing file, 1+ = server analysis active) */
  stageHint?: number;
}

const FILE_STAGES = [
  'قراءة وتجهيز الملف المرفق',
  'استخراج البيانات والمنطوق والتواريخ حرفياً',
  'فحص مدد الاعتراض وتصنيف الموقف النظامي',
  'إعداد التقرير والتوصيات حسب صفتك',
];

const TEXT_STAGES = [
  'مراجعة النص المدخل وتحديد أطرافه',
  'استخراج الوقائع والمنطوق والتواريخ حرفياً',
  'فحص مدد الاعتراض والموقف النظامي',
  'تجهيز التقرير والتوصيات حسب صفتك',
];

export const AnalysisProgressIndicator: React.FC<AnalysisProgressIndicatorProps> = ({
  mode,
  fileName,
  partyRoleLabel,
  stageHint = 0,
}) => {
  const stages = mode === 'file' ? FILE_STAGES : TEXT_STAGES;
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [progress, setProgress] = useState(12);

  useEffect(() => {
    const startTime = Date.now();
    const timer = window.setInterval(() => {
      const secs = Math.floor((Date.now() - startTime) / 1000);
      setElapsedSeconds(secs);

      // Smooth asymptotic progress up to 94% so the indicator stays clearly active
      setProgress((prev) => {
        const target =
          secs < 2
            ? 24
            : secs < 5
            ? 46
            : secs < 9
            ? 68
            : secs < 15
            ? 82
            : Math.min(94, 82 + Math.floor((secs - 15) * 0.8));
        return Math.max(prev, target);
      });
    }, 350);

    return () => window.clearInterval(timer);
  }, []);

  const computedStageIndex =
    stageHint === 0 && elapsedSeconds < 1
      ? 0
      : elapsedSeconds < 3
      ? 1
      : elapsedSeconds < 8
      ? 2
      : 3;

  const activeStageIndex = Math.min(stages.length - 1, Math.max(stageHint, computedStageIndex));

  const formatTimer = (secs: number) => {
    const mins = Math.floor(secs / 60);
    const rem = secs % 60;
    return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  };

  return (
    <div
      className="bg-slate-900 border border-emerald-800/50 rounded-2xl p-6 sm:p-8 shadow-xl space-y-5"
      dir="rtl"
    >
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-emerald-500/15 border border-emerald-500/35 flex items-center justify-center shrink-0">
            <Loader2 className="w-6 h-6 text-amber-400 animate-spin" />
          </div>
          <div className="space-y-0.5">
            <h3 className="text-base sm:text-lg font-extrabold text-white">
              {mode === 'file' ? 'جارٍ فحص الصك وقراءة صفحاته...' : 'جارٍ فحص نص الصك وتحليله...'}
            </h3>
            <p className="text-xs text-slate-400">
              {stages[activeStageIndex]}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {partyRoleLabel && partyRoleLabel !== 'غير محدد' && (
            <span className="px-2.5 py-1 rounded-lg bg-emerald-950/70 border border-emerald-700/50 text-[11px] font-bold text-amber-300">
              الصفة: {partyRoleLabel}
            </span>
          )}
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-slate-950 border border-slate-800 text-xs font-mono text-slate-300">
            <Clock className="w-3.5 h-3.5 text-emerald-400" />
            <span>{formatTimer(elapsedSeconds)}</span>
          </div>
        </div>
      </div>

      {/* Progress Bar */}
      <div className="space-y-2">
        <div className="flex items-center justify-between text-xs">
          <span className="text-slate-300 font-semibold">تقدّم الفحص الأساسي</span>
          <span className="font-mono font-bold text-emerald-400">{progress}%</span>
        </div>
        <div className="w-full h-2.5 bg-slate-950 border border-slate-800 rounded-full overflow-hidden">
          <div
            className="h-full bg-gradient-to-l from-emerald-500 via-emerald-400 to-amber-400 rounded-full transition-all duration-500 ease-out"
            style={{ width: `${progress}%` }}
          />
        </div>
      </div>

      {/* Multi-Step Live Stage Checklist */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        {stages.map((label, idx) => {
          const isDone = idx < activeStageIndex;
          const isActive = idx === activeStageIndex;
          return (
            <div
              key={idx}
              className={`flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl border text-xs transition-all ${
                isDone
                  ? 'bg-emerald-950/30 border-emerald-800/50 text-emerald-200'
                  : isActive
                  ? 'bg-slate-950 border-amber-500/50 text-white shadow-sm'
                  : 'bg-slate-950/50 border-slate-800/80 text-slate-500'
              }`}
            >
              {isDone ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              ) : isActive ? (
                <Loader2 className="w-4 h-4 text-amber-400 animate-spin shrink-0" />
              ) : (
                <span className="w-4 h-4 rounded-full border border-slate-700 text-[10px] flex items-center justify-center shrink-0">
                  {idx + 1}
                </span>
              )}
              <span className={isActive ? 'font-bold' : 'font-medium'}>{label}</span>
            </div>
          );
        })}
      </div>

      {/* File Info Footer */}
      <div className="flex items-center justify-between flex-wrap gap-2 pt-1 text-[11px] text-slate-400">
        {fileName ? (
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-800 text-slate-300">
            <FileText className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span className="truncate max-w-xs">{fileName}</span>
          </div>
        ) : (
          <span>يتم الالتزام الحرفي الكامل بنص الصك دون إضافة أو تحريف.</span>
        )}
        <span>تُجهَّز المذكرات والتفصيلات الإضافية عند طلبها لتسريع الفحص الأولي</span>
      </div>
    </div>
  );
};

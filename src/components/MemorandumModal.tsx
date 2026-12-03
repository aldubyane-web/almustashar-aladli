import React, { useMemo } from 'react';
import { FileSignature, X } from 'lucide-react';
import { AnalysisResult, LegalMemoCategoryId, LegalMemoContext } from '../types/legal';
import { buildMemoContextFromAnalysis } from '../utils/legalMemoTemplates';
import { LegalMemorandaStudio } from './LegalMemorandaStudio';

interface MemorandumModalProps {
  isOpen: boolean;
  onClose: () => void;
  analysis: AnalysisResult | null;
  customContext?: LegalMemoContext | null;
  initialMemoType?: LegalMemoCategoryId;
}

export const MemorandumModal: React.FC<MemorandumModalProps> = ({
  isOpen,
  onClose,
  analysis,
  customContext = null,
  initialMemoType,
}) => {
  const memoContext = useMemo<LegalMemoContext | null>(() => {
    if (customContext) return customContext;
    if (analysis) return buildMemoContextFromAnalysis(analysis);
    return null;
  }, [analysis, customContext]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/80 backdrop-blur-sm overflow-y-auto" dir="rtl">
      <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-5xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between bg-slate-950/80">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-400 flex items-center justify-center">
              <FileSignature className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-bold text-white">
                وحدة صياغة المذكرات واللوائح القانونية والعدلية (الأنظمة السعودية)
              </h2>
              <p className="text-xs text-slate-400">
                مذكرة رد/دفاع • لائحة استئناف • التماس إعادة نظر • تعقيب خبرة • طلبات عارضة • تصحيح/تفسير حكم
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
            title="إغلاق"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Integrated Studio Content */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5">
          <LegalMemorandaStudio
            context={memoContext}
            initialMemoType={initialMemoType}
            compact
          />
        </div>
      </div>
    </div>
  );
};

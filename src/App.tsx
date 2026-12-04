/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import {
  Scale,
  Shield,
  FileText,
  AlertTriangle,
  BookOpen,
  ArrowLeftRight,
  FileCheck,
  CheckCircle2,
  Sparkles,
  Printer,
  Gavel,
  ShieldAlert,
  HelpCircle,
  Users,
  MessageSquare,
  X,
  RotateCcw,
  FileUp,
  Clock,
  FileSearch,
  FileSignature
} from 'lucide-react';
import { Header } from './components/Header';
import { DisclaimerBanner } from './components/DisclaimerBanner';
import { CaseInputCard } from './components/CaseInputCard';
import { PdfJudgmentUploadCard } from './components/PdfJudgmentUploadCard';
import { JudgmentDeedAnalyzerPage } from './components/JudgmentDeedAnalyzerPage';
import { DeedVerdictAnalysisDashboard } from './components/DeedVerdictAnalysisDashboard';
import { AppealBriefModal } from './components/AppealBriefModal';
import { DefendantAppealDrafterModal } from './components/DefendantAppealDrafterModal';
import { CaseSummaryBanner } from './components/CaseSummaryBanner';
import { PartiesCard } from './components/PartiesCard';
import { ProceduralLegalitySection } from './components/ProceduralLegalitySection';
import { TestimonyComparisonTable } from './components/TestimonyComparisonTable';
import { EvidenceEvaluationCard } from './components/EvidenceEvaluationCard';
import { ChargesAndDefensesCard } from './components/ChargesAndDefensesCard';
import { JudicialConsultantChat } from './components/JudicialConsultantChat';
import { LegalMemorandaStudio } from './components/LegalMemorandaStudio';
import { MemorandumModal } from './components/MemorandumModal';
import { StatutesDrawer } from './components/StatutesDrawer';
import { OfflineIndicator } from './components/OfflineIndicator';
import { AuthModal } from './components/AuthModal';
import { SubscriptionPlansModal } from './components/SubscriptionPlansModal';
import { AccountSettingsModal } from './components/AccountSettingsModal';
import { PrivacyPolicyModal, PrivacyPolicyStandaloneView } from './components/PrivacyPolicyModal';
import {
  AboutUsModal,
  AboutUsStandaloneView,
  FaqModal,
  FaqStandaloneView,
} from './components/AboutAndFaqPages';
import { useAuthSubscription } from './context/AuthSubscriptionContext';
import { ArchivedDeedRecord } from './types/subscription';
import { ActiveDeedChatContext, AnalysisResult, DetailedDeedAnalysis, UserPartyRole } from './types/legal';
import { generateSaudiLegalAnalysisFallback } from './utils/fallbackLegalAnalyzer';
import {
  buildMemoContextFromAnalysis,
  buildMemoContextFromDeedJson,
} from './utils/legalMemoTemplates';
import { normalizeAnalysisResult } from './utils/deedNormalization';
import { analyzeGeneralDocumentClient } from './utils/geminiClientService';
import { printJudicialDocument } from './utils/wordExport';

export default function App() {
  const [analysis, setAnalysis] = useState<AnalysisResult | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [lastPayload, setLastPayload] = useState<any>(null);

  // Home view mode: 'deed_gemini' | 'pdf_deed' | 'analyzer' | 'memo_studio' | 'standalone_chat'
  const [viewMode, setViewMode] = useState<'analyzer' | 'pdf_deed' | 'deed_gemini' | 'memo_studio' | 'standalone_chat'>('deed_gemini');

  const [activeTab, setActiveTab] = useState<
    'deed' | 'overview' | 'legality' | 'testimony' | 'evidence' | 'defenses' | 'memoranda' | 'consultant'
  >('deed');

  const [isMemorandumOpen, setIsMemorandumOpen] = useState(false);
  const [isStatutesOpen, setIsStatutesOpen] = useState(false);
  const [isAppealModalOpen, setIsAppealModalOpen] = useState(false);
  const [isDefendantAppealModalOpen, setIsDefendantAppealModalOpen] = useState(false);
  const [isPrivacyModalOpen, setIsPrivacyModalOpen] = useState(false);
  const [isAboutModalOpen, setIsAboutModalOpen] = useState(false);
  const [isFaqModalOpen, setIsFaqModalOpen] = useState(false);
  const [standaloneRoute, setStandaloneRoute] = useState<'none' | 'privacy' | 'about' | 'faq'>(() => {
    if (typeof window === 'undefined') return 'none';
    const p = window.location.pathname.replace(/\/+$/, '');
    if (p === '/privacy') return 'privacy';
    if (p === '/about') return 'about';
    if (p === '/faq') return 'faq';
    return 'none';
  });
  const [selectedDeedForAppeal, setSelectedDeedForAppeal] = useState<DetailedDeedAnalysis | null>(null);
  const [activeDeedChatContext, setActiveDeedChatContext] = useState<ActiveDeedChatContext | null>(null);

  const {
    user,
    isSubscribed,
    isEmailUnverified,
    remainingTrialAnalyses,
    openSubscriptionModal,
    openAccountModal,
    checkCanAnalyzeDeed,
    checkCanUseSubscriberFeature,
    recordDeedAnalysisUsage,
    registerOnSignOutReset,
  } = useAuthSubscription();

  useEffect(() => {
    const handlePopState = () => {
      const p = window.location.pathname.replace(/\/+$/, '');
      if (p === '/privacy') setStandaloneRoute('privacy');
      else if (p === '/about') setStandaloneRoute('about');
      else if (p === '/faq') setStandaloneRoute('faq');
      else setStandaloneRoute('none');
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  useEffect(() => {
    return registerOnSignOutReset(() => {
      setAnalysis(null);
      setActiveDeedChatContext(null);
      setErrorMessage(null);
      setLastPayload(null);
      setSelectedDeedForAppeal(null);
      setIsMemorandumOpen(false);
      setIsAppealModalOpen(false);
      setIsDefendantAppealModalOpen(false);
      setActiveTab('deed');
      setViewMode('deed_gemini');
    });
  }, [registerOnSignOutReset]);

  const handleAnalyze = async (payload: {
    documentText?: string;
    documentType: string;
    imageBase64?: string;
    fileBase64?: string;
    mimeType?: string;
    fileName?: string;
    caseFocus: string;
  }) => {
    if (viewMode === 'analyzer') {
      if (!checkCanUseSubscriberFeature('فحص محاضر الضبط والنيابة')) {
        return;
      }
    } else if (!checkCanAnalyzeDeed()) {
      return;
    }

    setIsLoading(true);
    setErrorMessage(null);
    setLastPayload(payload);

    try {
      const analyzed = await analyzeGeneralDocumentClient(payload);
      const normalized = normalizeAnalysisResult(analyzed);
      setAnalysis(normalized);
      recordDeedAnalysisUsage().catch(() => {});
      if (normalized.detailedDeed || normalized.deedVerdict) {
        setActiveTab('deed');
      } else {
        setActiveTab('overview');
      }
      return;
    } catch {
      try {
        const textToAnalyze =
          payload.documentText ||
          (payload.fileName ? `صك حكم قضائي: ${payload.fileName}` : 'صك حكم قضائي');
        const fallbackAnalysis = generateSaudiLegalAnalysisFallback(
          textToAnalyze,
          payload.documentType || 'صك حكم قضائي',
          payload.caseFocus
        );
        if (fallbackAnalysis) {
          setAnalysis(fallbackAnalysis);
          recordDeedAnalysisUsage().catch(() => {});
          if (fallbackAnalysis.detailedDeed || fallbackAnalysis.deedVerdict) {
            setActiveTab('deed');
          } else {
            setActiveTab('overview');
          }
          return;
        }
      } catch {
        // handled below
      }

      setErrorMessage(
        'تعذر إتمام التحليل حالياً أو حدث تأخر في الاستجابة. يمكنك الضغط على «إعادة المحاولة» لإعادة فحص الوثيقة.'
      );
    } finally {
      setIsLoading(false);
    }
  };

  const handleRetry = () => {
    if (lastPayload) {
      handleAnalyze(lastPayload);
    }
  };

  const handleReset = () => {
    setAnalysis(null);
    setActiveDeedChatContext(null);
    setErrorMessage(null);
    setActiveTab('deed');
    setViewMode('deed_gemini');
  };

  const handleOpenDeedInteractiveChat = (context: ActiveDeedChatContext) => {
    if (!checkCanUseSubscriberFeature('المحادثة والاستشارة المباشرة')) {
      return;
    }
    setActiveDeedChatContext(context);
    setAnalysis(null);
    setErrorMessage(null);
    setViewMode('standalone_chat');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleOpenArchivedDeedInChat = (deed: ArchivedDeedRecord) => {
    const context: ActiveDeedChatContext = {
      id: `archived-${deed.id}`,
      sourceMode: deed.sourceMode || 'file',
      fileName: deed.fileName || deed.title,
      deedNumber: deed.deedNumber,
      caseNumber: deed.caseNumber,
      courtName: deed.courtName,
      hijriDate: deed.hijriDate,
      plaintiff: deed.plaintiff,
      defendant: deed.defendant,
      verbatimVerdict: deed.verbatimVerdict,
      deadlineStatusLabel: deed.deadlineStatus,
      isFinalOrDeadlineExceeded: deed.isFinalOrExceeded,
      userPartyRole: deed.partyRole || 'unspecified',
      deedFullText: deed.deedFullText || deed.summaryText,
      structuredAnalysis: null,
      textAnalysisSummary: deed.summaryText || null,
    };
    handleOpenDeedInteractiveChat(context);
  };

  const handleChatPartyRoleChange = (role: UserPartyRole) => {
    setActiveDeedChatContext((prev) => (prev ? { ...prev, userPartyRole: role } : prev));
  };

  const handlePrint = () => {
    if (!analysis) {
      window.print();
      return;
    }

    const deed = analysis.detailedDeed;
    const caseNum = deed?.deedNumber || analysis.caseNumber || 'تقرير_تحليلي';
    const courtName = deed?.courtName || analysis.jurisdiction || 'المحكمة المختصة';

    const content = `
الموضوع: تقرير التحليل القضائي والنظامي للقضية رقم (${caseNum})

أولاً: ملخص وقائع الدعوى:
${analysis.caseSummary}

ثانياً: أطراف النزاع:
${analysis.parties.map((p, i) => `${i + 1}. ${p.role}: ${p.name} (${p.idNumber || 'مدون بالأوراق'})`).join('\n')}

${
  deed
    ? `ثالثاً: منطوق الحكم الصادر:
"${deed.verdict.pronouncedText}"

رابعاً: أسباب وتسبيب الحكم:
${deed.reasoningAndGrounds.judicialGrounds.map((g, i) => `${i + 1}. ${g.groundText} - السند: ${g.statuteArticle}`).join('\n')}

خامساً: مواعيد الاستئناف والتقييم:
- مهلة الاستئناف: ${deed.appealDeadline.daysAllowed} يوماً
- السند النظامي: ${deed.appealDeadline.statutoryBasis}`
    : `ثالثاً: التكييف الجرمي والأنظمة المطبقة:
${analysis.chargesAndStatutes.map((c, i) => `${i + 1}. ${c.charge} - ${c.statute} (${c.article})`).join('\n')}`
}
    `.trim();

    printJudicialDocument({
      title: `تقرير التحليل القضائي - قضية رقم ${caseNum}`,
      content,
      courtName,
      caseNumber: caseNum,
      parties: analysis.parties.map((p) => `${p.role}: ${p.name}`).join(' | '),
      appellantName: 'منصة المستشار العدلي الذكي',
    });
  };

  const handleOpenAppealGenerator = (deed: DetailedDeedAnalysis) => {
    if (!checkCanUseSubscriberFeature('لائحة الاعتراض للمدعى عليه')) {
      return;
    }
    setSelectedDeedForAppeal(deed);
    setIsDefendantAppealModalOpen(true);
  };

  const isDeedPresent = !!(analysis?.detailedDeed || analysis?.deedVerdict);

  if (standaloneRoute === 'privacy') {
    return (
      <PrivacyPolicyStandaloneView
        onBackToApp={() => {
          window.history.pushState({}, '', '/');
          setStandaloneRoute('none');
        }}
      />
    );
  }

  if (standaloneRoute === 'about') {
    return (
      <AboutUsStandaloneView
        onBackToApp={() => {
          window.history.pushState({}, '', '/');
          setStandaloneRoute('none');
        }}
      />
    );
  }

  if (standaloneRoute === 'faq') {
    return (
      <FaqStandaloneView
        onBackToApp={() => {
          window.history.pushState({}, '', '/');
          setStandaloneRoute('none');
        }}
      />
    );
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col font-sans selection:bg-emerald-700 selection:text-white">
      {/* Top Header */}
      <Header
        onOpenStatutes={() => setIsStatutesOpen(true)}
        onOpenMemorandum={() => {
          if (!checkCanUseSubscriberFeature('صياغة المذكرات واللوائح')) {
            return;
          }
          if (analysis) {
            setActiveTab('memoranda');
          } else {
            setErrorMessage(null);
            setViewMode('memo_studio');
          }
        }}
        onOpenDefendantAppeal={() => {
          if (!checkCanUseSubscriberFeature('لائحة الاعتراض للمدعى عليه')) {
            return;
          }
          setIsDefendantAppealModalOpen(true);
        }}
        onReset={handleReset}
        onOpenChat={() => {
          if (!checkCanUseSubscriberFeature('المحادثة والاستشارة المباشرة')) {
            return;
          }
          if (analysis) {
            setActiveTab('consultant');
          } else {
            setViewMode('standalone_chat');
          }
        }}
        onOpenDeedAnalyzer={() => {
          setAnalysis(null);
          setErrorMessage(null);
          setViewMode('deed_gemini');
        }}
        onOpenAbout={() => setIsAboutModalOpen(true)}
        onOpenFaq={() => setIsFaqModalOpen(true)}
        isDeedAnalyzerActive={!analysis && viewMode === 'deed_gemini'}
        isChatActive={(!analysis && viewMode === 'standalone_chat') || (!!analysis && activeTab === 'consultant')}
        hasActiveDeedForChat={Boolean(activeDeedChatContext)}
        isMemoStudioActive={(!analysis && viewMode === 'memo_studio') || (!!analysis && activeTab === 'memoranda')}
        hasAnalysis={!!analysis}
        onPrint={handlePrint}
      />

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        {/* Email verification reminder (only for unverified email/password accounts) */}
        {isEmailUnverified && (
          <div className="bg-amber-950/40 border border-amber-600/50 rounded-xl px-4 py-3 text-xs text-amber-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <span>
              حسابك مسجّل بنجاح — يرجى تفعيل بريدك الإلكتروني عبر الرابط المرسل إليك لحفظ أرشيفك وتفعيل الاشتراك.
            </span>
            <button
              type="button"
              onClick={() => openAccountModal('profile')}
              className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs shrink-0 self-start sm:self-auto cursor-pointer"
            >
              إدارة التفعيل
            </button>
          </div>
        )}

        {/* Calm Trial & Subscription Notice (only when trial quota limit is active) */}
        {!isSubscribed && !isEmailUnverified && Number.isFinite(remainingTrialAnalyses) && (
          <div className="bg-slate-900/90 border border-emerald-900/50 rounded-xl px-4 py-2.5 text-xs text-slate-300 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-semibold text-emerald-300">
                {remainingTrialAnalyses > 0
                  ? 'التجربة المجانية المتاحة: تجربة واحدة فقط في قسم «تحليل صك الحكم»'
                  : 'انتهت التجربة المجانية لتحليل الصك'}
              </span>
              <span className="text-slate-400">
                • الباقة الشهرية: 180 ريال / شهرياً — الباقة السنوية: 460 ريال / سنوياً (توفير 79% مقارنة بالدفع الشهري).
              </span>
            </div>
            <button
              type="button"
              onClick={() => openSubscriptionModal()}
              className="px-3 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/40 font-bold text-xs shrink-0 self-start sm:self-auto transition-colors cursor-pointer"
            >
              عرض الباقات
            </button>
          </div>
        )}

        {/* Error notification banner with retry and dismiss */}
        {errorMessage && (
          <div className="bg-rose-950/40 border border-rose-800/60 rounded-xl p-4 text-xs text-rose-200 flex items-start justify-between gap-3 shadow-lg">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <span className="font-bold block text-rose-300">
                  تنبيه أثناء معالجة الوثيقة العدلية:
                </span>
                <p className="leading-relaxed">{errorMessage}</p>
                {lastPayload && (
                  <button
                    type="button"
                    onClick={handleRetry}
                    className="mt-2 inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-rose-900/60 hover:bg-rose-800 text-white font-semibold transition-colors border border-rose-700/50"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>إعادة المحاولة الفورية</span>
                  </button>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={() => setErrorMessage(null)}
              className="p-1 rounded-lg text-rose-400 hover:text-white hover:bg-rose-900/40 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Home Mode Switcher (When no analysis is active) */}
        {!analysis && (
          <div className="flex items-center gap-2 border-b border-slate-800 pb-3 overflow-x-auto no-scrollbar">
            <button
              type="button"
              onClick={() => setViewMode('deed_gemini')}
              className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-all whitespace-nowrap ${
                viewMode === 'deed_gemini'
                  ? 'bg-blue-700 text-white shadow-md border border-blue-500/40'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
              }`}
            >
              <FileSearch className="w-4 h-4 text-blue-200" />
              <span>تحليل صك الحكم</span>
            </button>

            <button
              type="button"
              onClick={() => setViewMode('pdf_deed')}
              className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-all whitespace-nowrap ${
                viewMode === 'pdf_deed'
                  ? 'bg-amber-600 text-white shadow-md'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
              }`}
            >
              <FileUp className="w-4 h-4 text-amber-200" />
              <span>تفنيد الصك والاعتراض</span>
            </button>

            <button
              type="button"
              onClick={() => {
                if (!checkCanUseSubscriberFeature('فحص محاضر الضبط والنيابة')) return;
                setViewMode('analyzer');
              }}
              className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-all whitespace-nowrap ${
                viewMode === 'analyzer'
                  ? 'bg-emerald-800 text-white shadow-md'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
              }`}
            >
              <FileText className="w-4 h-4 text-emerald-300" />
              <span>فحص محاضر الضبط والنيابة</span>
            </button>

            <button
              type="button"
              onClick={() => {
                if (!checkCanUseSubscriberFeature('صياغة المذكرات واللوائح')) return;
                setViewMode('memo_studio');
              }}
              className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-all whitespace-nowrap ${
                viewMode === 'memo_studio'
                  ? 'bg-emerald-700 text-white shadow-md border border-emerald-400/50'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
              }`}
            >
              <FileSignature className="w-4 h-4 text-amber-300" />
              <span>صياغة المذكرات واللوائح</span>
            </button>

            <button
              type="button"
              onClick={() => {
                if (!checkCanUseSubscriberFeature('المحادثة والاستشارة المباشرة')) return;
                setViewMode('standalone_chat');
              }}
              className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-all whitespace-nowrap ${
                viewMode === 'standalone_chat'
                  ? 'bg-emerald-800 text-white shadow-md border border-emerald-500/40'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
              }`}
            >
              <MessageSquare className="w-4 h-4 text-amber-300" />
              <span>المحادثة والاستشارة المباشرة</span>
              {activeDeedChatContext && (
                <span
                  className="w-2 h-2 rounded-full bg-emerald-400 shrink-0"
                  title="مربوط بالصك المحلّل حالياً"
                />
              )}
            </button>
          </div>
        )}

        {/* 1. PDF Deed Upload View (Featured) */}
        {!analysis && viewMode === 'pdf_deed' && (
          <div className="space-y-6">
            <PdfJudgmentUploadCard onAnalyzePdf={handleAnalyze} isLoading={isLoading} />
            <DisclaimerBanner />
          </div>
        )}

        {/* 1b. Dedicated Judgment Deed Analysis Page ("تحليل صك الحكم") — kept mounted to preserve analyzed deed when navigating to chat */}
        {!analysis && (
          <div className={viewMode === 'deed_gemini' ? 'block' : 'hidden'}>
            <JudgmentDeedAnalyzerPage
              onOpenInteractiveChat={handleOpenDeedInteractiveChat}
              onActiveDeedContextChange={setActiveDeedChatContext}
            />
          </div>
        )}

        {/* 1c. Standalone Integrated Legal Memoranda & Briefs Drafting Studio (auto-linked to active analyzed deed if present) */}
        {!analysis && viewMode === 'memo_studio' && (
          <div className="space-y-4">
            <LegalMemorandaStudio
              context={
                activeDeedChatContext?.structuredAnalysis
                  ? buildMemoContextFromDeedJson(
                      activeDeedChatContext.structuredAnalysis,
                      activeDeedChatContext.userPartyRole
                    )
                  : activeDeedChatContext
                  ? {
                      sourceLabel: `صك محلل: ${activeDeedChatContext.fileName || activeDeedChatContext.deedNumber || 'الصك النشط'}`,
                      userPartyRole: activeDeedChatContext.userPartyRole,
                      caseNumber: activeDeedChatContext.caseNumber,
                      deedNumber: activeDeedChatContext.deedNumber,
                      courtName: activeDeedChatContext.courtName,
                      circuitName: activeDeedChatContext.circuitName,
                      caseClassification: activeDeedChatContext.caseType,
                      hijriDate: activeDeedChatContext.hijriDate,
                      plaintiff: activeDeedChatContext.plaintiff,
                      defendant: activeDeedChatContext.defendant,
                      verbatimVerdict: activeDeedChatContext.verbatimVerdict,
                      verbatimFacts: activeDeedChatContext.deedFullText || activeDeedChatContext.textAnalysisSummary || undefined,
                      rawTextExcerpt: activeDeedChatContext.deedFullText || activeDeedChatContext.textAnalysisSummary || undefined,
                      deadlineStatusLabel: activeDeedChatContext.deadlineStatusLabel,
                      isJudgmentDeed: true,
                      isFinalOrDeadlineExceeded: Boolean(activeDeedChatContext.isFinalOrDeadlineExceeded),
                    }
                  : null
              }
            />
            <DisclaimerBanner />
          </div>
        )}

        {/* 2. Interactive Consultation Chat View (linked to active analyzed deed & party role) */}
        {!analysis && viewMode === 'standalone_chat' && (
          <div className="space-y-4">
            <JudicialConsultantChat
              analysis={analysis}
              deedContext={activeDeedChatContext}
              onPartyRoleChange={handleChatPartyRoleChange}
              onStartNewConsultation={() => setActiveDeedChatContext(null)}
              onBackToDeedReport={activeDeedChatContext ? () => setViewMode('deed_gemini') : undefined}
            />
            <DisclaimerBanner />
          </div>
        )}

        {/* 3. General Police & Investigation Report Ingestion View */}
        {!analysis && viewMode === 'analyzer' && (
          <div className="space-y-6">
            {/* Judicial Introduction Card */}
            <div className="bg-gradient-to-br from-slate-900 via-slate-900 to-emerald-950/40 border border-slate-800 rounded-2xl p-6 sm:p-8 shadow-xl">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
                <div className="space-y-3 max-w-3xl">
                  <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/20 text-xs font-semibold text-emerald-300">
                    <Scale className="w-3.5 h-3.5 text-amber-400" />
                    <span>المحلل القضائي الذكي المعتمد للأنظمة العدلية بالمملكة</span>
                  </div>

                  <h2 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
                    فحص وتفنيد محاضر الضبط الجنائي والنيابة العامة وصكوك المحاكم
                  </h2>

                  <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                    منظومة ذكية مدربة على القواعد القضائية السعودية، تتولى استخراج الوقائع، وتقييم مشروعية إجراءات القبض والتفتيش وفق <span className="text-emerald-400 font-semibold">نظام الإجراءات الجزائية</span> (المواد 30، 35، 40، 113)، ومقارنة تطابق وتناقض الأقوال، وتقييم الأدلة والإقرارات الرقمية والمحررات طبقاً لـ <span className="text-amber-400 font-semibold">نظام الإثبات (المرسوم م/43)</span> مع صياغة مذكرات الدفوع القضائية الجاهزة.
                  </p>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 text-[11px] text-slate-400">
                    <div className="flex items-center gap-1.5 bg-slate-950/60 p-2 rounded-lg border border-slate-800">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      <span>نظام الإجراءات الجزائية</span>
                    </div>
                    <div className="flex items-center gap-1.5 bg-slate-950/60 p-2 rounded-lg border border-slate-800">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      <span>نظام الإثبات الجديد</span>
                    </div>
                    <div className="flex items-center gap-1.5 bg-slate-950/60 p-2 rounded-lg border border-slate-800">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      <span>مكافحة المخدرات والمعلوماتية</span>
                    </div>
                    <div className="flex items-center gap-1.5 bg-slate-950/60 p-2 rounded-lg border border-slate-800">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      <span>صياغة المذكرات القضائية</span>
                    </div>
                  </div>
                </div>

                <div className="shrink-0 flex flex-col items-center justify-center p-5 rounded-2xl bg-slate-950/80 border border-emerald-900/40 text-center max-w-[220px]">
                  <div className="w-12 h-12 rounded-full bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-amber-400 mb-2">
                    <Gavel className="w-6 h-6" />
                  </div>
                  <span className="text-xs font-bold text-slate-200">الأمان والحياد العدلي</span>
                  <span className="text-[10px] text-slate-400 mt-1">
                    الالتزام الحرفي بوقائع المحاضر والوثائق المرفوعة دون أي إضافة
                  </span>
                </div>
              </div>
            </div>

            {/* Input Card */}
            <CaseInputCard onAnalyze={handleAnalyze} isLoading={isLoading} />
            <DisclaimerBanner />
          </div>
        )}

        {/* Structured Results Dashboard (when analysis is present) */}
        {analysis && (
          <div className="space-y-6">
            {/* Case Summary Top Banner */}
            <CaseSummaryBanner
              summary={analysis.caseSummary}
              caseNumber={analysis.caseNumber}
              caseDate={analysis.caseDate}
              jurisdiction={analysis.jurisdiction}
              deedVerdict={analysis.deedVerdict}
              unclearOrMissing={analysis.unclearOrMissingElements}
            />

            {/* Navigation Tabs */}
            <div className="flex items-center gap-2 border-b border-slate-800 overflow-x-auto pb-2 no-scrollbar">
              {isDeedPresent && (
                <button
                  type="button"
                  onClick={() => setActiveTab('deed')}
                  className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition-all whitespace-nowrap ${
                    activeTab === 'deed'
                      ? 'bg-amber-600 text-white shadow-md shadow-amber-950'
                      : 'text-amber-300 hover:text-white hover:bg-slate-900'
                  }`}
                >
                  <Gavel className="w-4 h-4 text-amber-200" />
                  <span>تفنيد صك الحكم والاستئناف</span>
                  <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse"></span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setActiveTab('overview')}
                className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-semibold transition-all whitespace-nowrap ${
                  activeTab === 'overview'
                    ? 'bg-emerald-800 text-white shadow-md shadow-emerald-950'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
                }`}
              >
                <Users className="w-4 h-4 text-emerald-300" />
                <span>الوقائع والأطراف والتهم</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('legality')}
                className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-semibold transition-all whitespace-nowrap ${
                  activeTab === 'legality'
                    ? 'bg-emerald-800 text-white shadow-md shadow-emerald-950'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
                }`}
              >
                <Scale className="w-4 h-4 text-amber-300" />
                <span>مشروعية الضبط ومدد التوقيف</span>
                {analysis.proceduralLegality?.proceduralViolations?.length > 0 && (
                  <span className="w-5 h-5 rounded-full bg-rose-500 text-white text-[10px] flex items-center justify-center font-bold">
                    {analysis.proceduralLegality.proceduralViolations.length}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('testimony')}
                className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-semibold transition-all whitespace-nowrap ${
                  activeTab === 'testimony'
                    ? 'bg-emerald-800 text-white shadow-md shadow-emerald-950'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
                }`}
              >
                <ArrowLeftRight className="w-4 h-4 text-indigo-300" />
                <span>مقارنة الأقوال والتناقضات</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('evidence')}
                className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-semibold transition-all whitespace-nowrap ${
                  activeTab === 'evidence'
                    ? 'bg-emerald-800 text-white shadow-md shadow-emerald-950'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
                }`}
              >
                <FileCheck className="w-4 h-4 text-cyan-300" />
                <span>تقييم الأدلة ونظام الإثبات</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('defenses')}
                className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-semibold transition-all whitespace-nowrap ${
                  activeTab === 'defenses'
                    ? 'bg-emerald-800 text-white shadow-md shadow-emerald-950'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
                }`}
              >
                <Shield className="w-4 h-4 text-amber-400" />
                <span>الدفوع النظامية واستراتيجية البراءة</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  if (!checkCanUseSubscriberFeature('صياغة المذكرات واللوائح')) return;
                  setActiveTab('memoranda');
                }}
                className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition-all whitespace-nowrap ${
                  activeTab === 'memoranda'
                    ? 'bg-gradient-to-r from-emerald-700 to-amber-700 text-white shadow-md border border-amber-400/40'
                    : 'text-amber-300 hover:text-white hover:bg-slate-900'
                }`}
              >
                <FileSignature className="w-4 h-4 text-amber-200" />
                <span>صياغة المذكرات واللوائح</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  if (!checkCanUseSubscriberFeature('المحادثة والاستشارة المباشرة')) return;
                  setActiveTab('consultant');
                }}
                className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-semibold transition-all whitespace-nowrap ${
                  activeTab === 'consultant'
                    ? 'bg-emerald-800 text-white shadow-md shadow-emerald-950'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
                }`}
              >
                <Sparkles className="w-4 h-4 text-amber-300" />
                <span>المستشار القضائي المباشر</span>
              </button>
            </div>

            {/* Tab: Deed Analysis (When doc is a court verdict) */}
            {activeTab === 'deed' && (
              isDeedPresent ? (
                <DeedVerdictAnalysisDashboard
                  analysis={analysis}
                  onOpenAppealGenerator={handleOpenAppealGenerator}
                />
              ) : (
                <div className="bg-slate-900 border border-slate-800 rounded-2xl p-8 text-center space-y-3">
                  <div className="w-12 h-12 rounded-full bg-slate-800 flex items-center justify-center mx-auto text-slate-400">
                    <Gavel className="w-6 h-6" />
                  </div>
                  <h4 className="text-base font-bold text-white">الوثيقة الحالية ليست صك حكم قضائي</h4>
                  <p className="text-xs text-slate-400 max-w-md mx-auto">
                    هذا التحليل خاص بمحضر ضبط أو تحقيق. يمكنك استعراض الأطراف والتهم ومشروعية الإجراءات من التبويبات المجاورة.
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveTab('overview')}
                    className="px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-semibold"
                  >
                    الانتقال لتبويب الوقائع والأطراف
                  </button>
                </div>
              )
            )}

            {/* Tab 1: Overview, Parties & Charges */}
            {activeTab === 'overview' && (
              <div className="space-y-6">
                <PartiesCard parties={analysis.parties} />
                <ChargesAndDefensesCard
                  charges={analysis.chargesAndStatutes}
                  defenseStrategy={analysis.defenseStrategy}
                />
              </div>
            )}

            {/* Tab 2: Procedural Legality & Detention Periods */}
            {activeTab === 'legality' && (
              <div className="space-y-6">
                <ProceduralLegalitySection
                  proceduralLegality={analysis.proceduralLegality}
                  arrestDetails={analysis.arrestDetails}
                />
              </div>
            )}

            {/* Tab 3: Testimony Comparison Matrix */}
            {activeTab === 'testimony' && (
              <div className="space-y-6">
                <TestimonyComparisonTable comparisons={analysis.testimonyComparison} />
              </div>
            )}

            {/* Tab 4: Saudi Evidence Law Evaluation */}
            {activeTab === 'evidence' && (
              <div className="space-y-6">
                <EvidenceEvaluationCard
                  evidenceEvaluation={analysis.evidenceEvaluationUnderSaudiEvidenceLaw}
                  physicalEvidence={analysis.physicalEvidence}
                />
              </div>
            )}

            {/* Tab 5: Defenses Strategy */}
            {activeTab === 'defenses' && (
              <div className="space-y-6">
                <ChargesAndDefensesCard
                  charges={analysis.chargesAndStatutes}
                  defenseStrategy={analysis.defenseStrategy}
                />

                {/* Dynamic Appeal / Post-Judgment Brief Drafter */}
                <div className="p-4 bg-gradient-to-r from-amber-950/40 via-slate-900 to-emerald-950/40 border border-amber-600/30 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-lg">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-amber-300 flex items-center gap-1.5">
                        <Scale className="w-4 h-4 text-amber-400" />
                        <span>صائغ اللائحة الاعتراضية أو بيان الحالة النهائية للصك</span>
                      </span>
                      <span className="text-[10px] bg-amber-500/20 text-amber-200 border border-amber-500/30 px-2 py-0.2 rounded-full font-semibold">
                        مهيأ لمنصة ناجز و Word
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-300">
                      صياغة ديناميكية مبنية حصراً على وقائع وأسباب ومنطوق المستند المرفق، مع التكيف التلقائي مع نوع القضية ودرجة الحكم وحالة القطعية.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      if (!checkCanUseSubscriberFeature('صياغة المذكرات واللوائح')) return;
                      setIsDefendantAppealModalOpen(true);
                    }}
                    className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-amber-600 to-emerald-700 hover:from-amber-500 hover:to-emerald-600 text-white font-bold text-xs flex items-center gap-1.5 transition-all shrink-0 shadow-md border border-amber-400/30"
                  >
                    <Gavel className="w-3.5 h-3.5 text-amber-200" />
                    <span>توليد لائحة اعتراض مبنية على الصك</span>
                  </button>
                </div>

                {/* Trial Memorandum Drafter */}
                <div className="p-4 bg-emerald-950/30 border border-emerald-800/40 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h4 className="text-xs font-bold text-emerald-300">
                      هل ترغب في صياغة هذه الدفوع في مذكرة قضائية رسمية للمحكمة الابتدائية؟
                    </h4>
                    <p className="text-[11px] text-slate-300 mt-0.5">
                      يتم تحرير المذكرة بالبسملة والوقائع والأسانيد والطلبات الختامية الجازمة
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      if (!checkCanUseSubscriberFeature('صياغة المذكرات واللوائح')) return;
                      setIsMemorandumOpen(true);
                    }}
                    className="px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-600 text-white font-bold text-xs flex items-center gap-1.5 transition-colors shrink-0 shadow-md"
                  >
                    <FileText className="w-3.5 h-3.5 text-amber-300" />
                    <span>فتح محرر المذكرة القضائية</span>
                  </button>
                </div>
              </div>
            )}

            {/* Tab 6: Integrated Legal Memoranda & Briefs Drafting Studio (Linked to Analysis) */}
            {activeTab === 'memoranda' && (
              <div className="space-y-6">
                <LegalMemorandaStudio context={buildMemoContextFromAnalysis(analysis)} />
              </div>
            )}

            {/* Tab 7: Interactive Legal Consultant Multi-Turn Chatbot */}
            {activeTab === 'consultant' && (
              <div className="space-y-6">
                <JudicialConsultantChat analysis={analysis} />
              </div>
            )}

            {/* Mandatory Disclaimer */}
            <DisclaimerBanner customText={analysis.disclaimer} />
          </div>
        )}
      </main>

      {/* Footer */}
      <footer className="border-t border-slate-900 bg-slate-950 py-6 mt-12 text-center text-xs text-slate-500 space-y-2.5 px-4">
        <p className="flex items-center justify-center gap-2 flex-wrap text-slate-300 font-semibold">
          <span>المستشار والمحلل العدلي الذكي</span>
          <span className="text-slate-600">•</span>
          <span>الأنظمة القضائية بالمملكة العربية السعودية</span>
        </p>
        <p className="text-[11px] text-slate-500">
          مرجعيات التحليل: نظام الإجراءات الجزائية ولائحته • نظام الإثبات (م/43) • نظام المرافعات الشرعية • الأنظمة الموضوعية
        </p>
        <div className="flex items-center justify-center gap-3 flex-wrap pt-1 text-xs">
          <span className="text-amber-300/90 font-bold">تطوير: أحمد الذبياني</span>
          <span className="text-slate-700">|</span>
          <button
            type="button"
            onClick={() => setIsAboutModalOpen(true)}
            className="text-emerald-400 hover:text-emerald-300 underline underline-offset-4 font-semibold transition-colors cursor-pointer"
          >
            من نحن
          </button>
          <span className="text-slate-700">|</span>
          <button
            type="button"
            onClick={() => setIsFaqModalOpen(true)}
            className="text-emerald-400 hover:text-emerald-300 underline underline-offset-4 font-semibold transition-colors cursor-pointer"
          >
            الأسئلة الشائعة
          </button>
          <span className="text-slate-700">|</span>
          <button
            type="button"
            onClick={() => setIsPrivacyModalOpen(true)}
            className="text-emerald-400 hover:text-emerald-300 underline underline-offset-4 font-semibold transition-colors cursor-pointer"
          >
            سياسة الخصوصية وشروط الاستخدام
          </button>
        </div>
      </footer>

      {/* Memorandum Drafter Modal */}
      <MemorandumModal
        isOpen={isMemorandumOpen}
        onClose={() => setIsMemorandumOpen(false)}
        analysis={analysis}
      />

      {/* Appeal Brief Drafter Modal */}
      <AppealBriefModal
        isOpen={isAppealModalOpen}
        onClose={() => setIsAppealModalOpen(false)}
        deed={selectedDeedForAppeal || analysis?.detailedDeed || null}
      />

      {/* Defendant Family Appeal Drafter Modal (Najiz & Word Export) */}
      <DefendantAppealDrafterModal
        isOpen={isDefendantAppealModalOpen}
        onClose={() => setIsDefendantAppealModalOpen(false)}
        analysis={analysis}
        deed={selectedDeedForAppeal || analysis?.detailedDeed || null}
      />

      {/* Statutes Lookup Drawer */}
      <StatutesDrawer isOpen={isStatutesOpen} onClose={() => setIsStatutesOpen(false)} />

      {/* Independent Accounts, Subscriptions & Personal Archive Modals */}
      <AuthModal onOpenPrivacyPolicy={() => setIsPrivacyModalOpen(true)} />
      <SubscriptionPlansModal />
      <AccountSettingsModal
        onOpenArchivedDeedInChat={handleOpenArchivedDeedInChat}
        onOpenPrivacyPolicy={() => setIsPrivacyModalOpen(true)}
      />

      {/* About Us & FAQ Modals */}
      <AboutUsModal isOpen={isAboutModalOpen} onClose={() => setIsAboutModalOpen(false)} />
      <FaqModal isOpen={isFaqModalOpen} onClose={() => setIsFaqModalOpen(false)} />

      {/* Privacy Policy & Terms of Use Modal */}
      <PrivacyPolicyModal
        isOpen={isPrivacyModalOpen}
        onClose={() => setIsPrivacyModalOpen(false)}
        isLoggedIn={Boolean(user)}
        onOpenAccountDeletion={() => openAccountModal('security')}
      />

      {/* Offline Connectivity Indicator */}
      <OfflineIndicator />
    </div>
  );
}

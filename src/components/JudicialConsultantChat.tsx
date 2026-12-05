import React, { useState, useRef, useEffect, useMemo } from 'react';
import {
  Send,
  Sparkles,
  Scale,
  Bot,
  User,
  HelpCircle,
  Copy,
  CheckCircle2,
  Trash2,
  Zap,
  Sliders,
  BookOpen,
  FileCheck2,
  PlusCircle,
  ArrowRight,
  Printer,
  Users,
  RefreshCw,
} from 'lucide-react';
import { ActiveDeedChatContext, AnalysisResult, UserPartyRole } from '../types/legal';
import { getUserPartyRoleLabel } from '../utils/legalMemoTemplates';
import { MISSING_DATA_PLACEHOLDER } from '../utils/saudiDeadlineChecker';
import { printJudicialDocument } from '../utils/wordExport';
import {
  chatWithJudicialConsultantClient,
  POLITE_CHAT_UNAVAILABLE_REPLY,
} from '../utils/geminiClientService';
import { useAuthSubscription } from '../context/AuthSubscriptionContext';

interface JudicialConsultantChatProps {
  analysis?: AnalysisResult | null;
  deedContext?: ActiveDeedChatContext | null;
  onPartyRoleChange?: (role: UserPartyRole) => void;
  onStartNewConsultation?: () => void;
  onBackToDeedReport?: () => void;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  time: string;
  roleId?: string;
  isWelcome?: boolean;
  isTemporaryError?: boolean;
  retryPrompt?: string;
  diagnosticCode?: string;
  diagnosticDetails?: string;
}

function isValidDisplayValue(val?: string | null): boolean {
  if (!val) return false;
  const trimmed = val.trim();
  return Boolean(trimmed && trimmed !== MISSING_DATA_PLACEHOLDER && trimmed !== 'غير مذكور');
}

function buildWelcomeMessage(
  deedContext?: ActiveDeedChatContext | null,
  analysis?: AnalysisResult | null,
  partyRole: UserPartyRole = 'unspecified'
): ChatMessage {
  if (deedContext) {
    const deedNum = isValidDisplayValue(deedContext.deedNumber)
      ? `صك رقم (${deedContext.deedNumber})`
      : isValidDisplayValue(deedContext.caseNumber)
      ? `قضية رقم (${deedContext.caseNumber})`
      : deedContext.fileName
      ? `الملف (${deedContext.fileName})`
      : 'الصك المحلّل حالياً';

    const courtPart = isValidDisplayValue(deedContext.courtName)
      ? ` — ${deedContext.courtName}`
      : '';

    const roleDescription =
      partyRole === 'plaintiff'
        ? 'المدّعي (سيتم توجيه الاستشارة والحلول والمذكرات لخدمة موقفك كمدّعٍ وفق وقائع الصك)'
        : partyRole === 'defendant'
        ? 'المدّعى عليه (سيتم توجيه الاستشارة والحلول والمذكرات لخدمة موقفك كمدّعى عليه وفق وقائع الصك)'
        : 'غير محدد (تحليل متوازن للطرفين — ويمكنك تحديد صفتك من الشريط العلوي في أي وقت)';

    const statusLine = isValidDisplayValue(deedContext.deadlineStatusLabel)
      ? `\n• حالة المدة والقطعية: ${deedContext.deadlineStatusLabel}`
      : '';

    const pathsDescription = deedContext.isFinalOrDeadlineExceeded
      ? 'التماس إعادة النظر عند تحقق شروطه، طلب النقض إن انطبق، التصحيح والتفسير، أو إجراءات التنفيذ والتسوية'
      : 'الاعتراض، الاستئناف، التماس إعادة النظر، النقض، أو التسوية والمعالجة التنفيذية';

    return {
      id: `welcome-deed-${deedContext.id}`,
      role: 'model',
      isWelcome: true,
      text: `مرحباً بك في الاستشارة التفاعلية المباشرة.\n\nتم ربط هذه الجلسة تلقائياً بملف ${deedNum}${courtPart}:\n• الصفة المختارة: ${roleDescription}${statusLine}\n\nيمكنك الآن سؤالي مباشرة عن:\n1. موقفك النظامي بدقة استناداً لوقائع الصك ومنطوقه دون أي إضافة.\n2. المخارج والحلول النظامية المتاحة (${pathsDescription}).\n3. صياغة أو تعديل أي مذكرة أو لائحة أو رد أو التماس تطلبه مباشرة أثناء الحوار.`,
      time: 'الآن',
    };
  }

  if (analysis) {
    return {
      id: `welcome-analysis-${analysis.caseNumber || 'active'}`,
      role: 'model',
      isWelcome: true,
      text: `مرحباً بك في الاستشارة التفاعلية المباشرة.\n\nتم ربط الجلسة بوقائع القضية رقم (${analysis.caseNumber || 'المحملة'}). تفضل بطرح سؤالك حول الموقف النظامي أو الدفوع أو طلب صياغة مذكرة مرتبطة بوقائع الملف.`,
      time: 'الآن',
    };
  }

  return {
    id: 'welcome-general',
    role: 'model',
    isWelcome: true,
    text: 'مرحباً بك في المحادثة والاستشارة العدلية المباشرة وفق الأنظمة السعودية.\n\nيمكنك استشارتي في أي وقت حول:\n- إجراءات الاعتراض والاستئناف والتماس إعادة النظر والنقض ومواعيدها النظامية.\n- فحص مشروعية إجراءات الضبط والتفتيش وحجية الأدلة وفق نظام الإجراءات الجزائية ونظام الإثبات.\n- صياغة وتعديل المذكرات واللوائح القانونية والردود القضائية.\n\nكما يمكنك رفع صك حكم في صفحة «تحليل صك الحكم» ثم الانتقال مباشرة إلى هنا لمناقشة قضيتك.',
    time: 'الآن',
  };
}

export const JudicialConsultantChat: React.FC<JudicialConsultantChatProps> = ({
  analysis,
  deedContext,
  onPartyRoleChange,
  onStartNewConsultation,
  onBackToDeedReport,
}) => {
  const [activePartyRole, setActivePartyRole] = useState<UserPartyRole>(
    deedContext?.userPartyRole || 'unspecified'
  );

  const [messages, setMessages] = useState<ChatMessage[]>(() => [
    buildWelcomeMessage(deedContext, analysis, deedContext?.userPartyRole || 'unspecified'),
  ]);

  const [inputText, setInputText] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  // Specialized advisory focus
  const [selectedRole, setSelectedRole] = useState<
    'general' | 'procedural_defense' | 'evidence_law' | 'prosecution_counsel'
  >(deedContext ? 'general' : 'procedural_defense');

  // Depth selector: deep legal review vs quick reply
  const [modelChoice, setModelChoice] = useState<'pro' | 'flash'>('pro');

  const lastDeedIdRef = useRef<string | null>(deedContext?.id ?? null);
  const activeConsultationDocIdRef = useRef<string | undefined>(undefined);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const {
    user,
    checkCanUseSubscriberFeature,
    saveConsultationToArchive,
    registerOnSignOutReset,
  } = useAuthSubscription();

  // Immediately wipe visible chat history on sign-out
  useEffect(() => {
    return registerOnSignOutReset(() => {
      activeConsultationDocIdRef.current = undefined;
      setInputText('');
      setConfirmReset(false);
      setActivePartyRole('unspecified');
      setMessages([buildWelcomeMessage(null, null, 'unspecified')]);
    });
  }, [registerOnSignOutReset]);

  // Sync when a newly analyzed deed is passed into the chat
  useEffect(() => {
    const incomingId = deedContext?.id ?? null;
    if (deedContext?.userPartyRole) {
      setActivePartyRole(deedContext.userPartyRole);
    }
    if (incomingId !== lastDeedIdRef.current) {
      lastDeedIdRef.current = incomingId;
      activeConsultationDocIdRef.current = undefined;
      if (deedContext) {
        setSelectedRole('general');
      }
      setMessages([
        buildWelcomeMessage(deedContext, analysis, deedContext?.userPartyRole || 'unspecified'),
      ]);
      setConfirmReset(false);
    }
  }, [deedContext?.id, deedContext?.userPartyRole, analysis]);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages, isLoading]);

  const handlePartyRoleSwitch = (nextRole: UserPartyRole) => {
    setActivePartyRole(nextRole);
    onPartyRoleChange?.(nextRole);
  };

  const rolesList = [
    {
      id: 'general',
      title: 'المستشار القضائي الشامل',
      subtitle: 'الأنظمة السعودية وصكوك المحاكم والمذكرات',
    },
    {
      id: 'procedural_defense',
      title: 'مستشار الدفوع الجزائية ومشروعية الضبط',
      subtitle: 'نظام الإجراءات الجزائية (تلبس، تفتيش، ٢٤ ساعة)',
    },
    {
      id: 'evidence_law',
      title: 'خبير نظام الإثبات وحجية الأدلة (م/43)',
      subtitle: 'الإقرار، الدليل الرقمي، المحررات، الشهود',
    },
    {
      id: 'prosecution_counsel',
      title: 'مستشار التكييف الجرمي وصياغة اللوائح',
      subtitle: 'التكييف النظامي ولوائح الدعوى',
    },
  ];

  const quickPrompts = useMemo(() => {
    if (deedContext) {
      if (activePartyRole === 'defendant') {
        if (deedContext.isFinalOrDeadlineExceeded) {
          return [
            'ما هي أقوى فرص التماس إعادة النظر في هذا الصك؟',
            'صُغ لي صحيفة التماس إعادة نظر بناءً على وقائع الصك',
            'ما الحلول التنفيذية والتسوية أو التقسيط المتاحة لي الآن؟',
            'هل توجد ثغرات في التسبيب أو خطأ مادي يقبل التصحيح؟',
          ];
        }
        return [
          'ما أقوى أسباب الاعتراض والاستئناف لصالحي كمدّعى عليه؟',
          'صُغ لي لائحة اعتراضية استئنافية كاملة بناءً على وقائع الصك',
          'ما الدفوع الشكلية والموضوعية الأهم لتخفيف أو نقض الحكم؟',
          'هل يوجد قصور في التسبيب أو استدلال غير سليم في الحيثيات؟',
        ];
      }

      if (activePartyRole === 'plaintiff') {
        if (deedContext.isFinalOrDeadlineExceeded) {
          return [
            'ما خطوات تنفيذ هذا الصك وتحصيل حقي عبر بوابة ناجز؟',
            'هل يمكن للمدّعى عليه تقديم التماس إعادة نظر وكيف أحصّن موقفي؟',
            'صُغ لي مذكرة رد جوابية تدعم موقفي كمدّعٍ وفق وقائع الصك',
            'هل هناك طلبات أُغفلت في الحكم تتيح طلب التصحيح أو دعوى مستقلة؟',
          ];
        }
        return [
          'ما تقييمك لصالحي في منطوق الحكم وهل أنصح بالاعتراض أم الاكتفاء؟',
          'ما الثغرات التي قد يستند عليها المدّعى عليه للاعتراض وكيف أرد عليها؟',
          'صُغ لي لائحة اعتراض أو مذكرة رد تخدم موقفي كمدّعٍ وفق الصك',
          'متى يصبح هذا الحكم نهائياً وقابلاً للتنفيذ الجبري؟',
        ];
      }

      if (deedContext.isFinalOrDeadlineExceeded) {
        return [
          'لخّص الموقف النظامي والمخارج المتاحة بعد اكتساب هذا الحكم القطعية',
          'ما أبرز نقاط القوة والضعف في تسبيب هذا الحكم؟',
          'هل تنطبق حالات التماس إعادة النظر أو التصحيح والتفسير على هذا الصك؟',
          'صُغ لي مذكرة مناسبة لوضع هذا الحكم النهائي الراهن',
        ];
      }

      return [
        'لخّص الموقف النظامي والمخارج العملية المتاحة في هذا الصك',
        'ما أبرز نقاط القوة والضعف في تسبيب هذا الحكم؟',
        'ما فرص الاعتراض أو التماس إعادة النظر بناءً على وقائع الصك؟',
        'صُغ لي مذكرة قانونية مناسبة لوضع هذا الصك الراهن',
      ];
    }

    return [
      'ما هي أقوى صيغة للدفع ببطلان التفتيش لانتفاء التلبس؟',
      'ما هي الحالات السبع لالتماس إعادة النظر بعد فوات 30 يوماً؟',
      'ما حجية الإقرار في محضر الشرطة بعد إنكاره أمام القاضي؟',
      'ما الفرق بين مدة الاعتراض العادية (30 يوماً) والمستعجلة (10 أيام)؟',
      'كيف تُصاغ لائحة اعتراضية استئنافية مقبولة شكلاً وموضوعاً؟',
    ];
  }, [deedContext, activePartyRole]);

  const handleSend = async (
    textToSend?: string,
    options?: { isRetry?: boolean; removeErrorMsgId?: string }
  ) => {
    const text = (textToSend || inputText).trim();
    if (!text || isLoading) return;
    if (!checkCanUseSubscriberFeature('المحادثة والاستشارة المباشرة')) return;

    const baseMessages = options?.removeErrorMsgId
      ? messages.filter((m) => m.id !== options.removeErrorMsgId)
      : messages;

    const newHistory: ChatMessage[] = options?.isRetry
      ? baseMessages
      : [
          ...baseMessages,
          {
            id: Date.now().toString(),
            role: 'user',
            text,
            time: new Date().toLocaleTimeString('ar-SA', { hour: '2-digit', minute: '2-digit' }),
          },
        ];

    setMessages(newHistory);
    if (!textToSend) setInputText('');
    setIsLoading(true);

    const appendPoliteTemporaryApology = (diagnosticDetails?: string, diagnosticCode?: string) => {
      const apologyMsg: ChatMessage = {
        id: `temp-err-${Date.now()}`,
        role: 'model',
        text: POLITE_CHAT_UNAVAILABLE_REPLY,
        time: new Date().toLocaleTimeString('ar-SA', { hour: '2-digit', minute: '2-digit' }),
        roleId: selectedRole,
        isTemporaryError: true,
        retryPrompt: text,
        diagnosticCode,
        diagnosticDetails,
      };
      setMessages([...newHistory, apologyMsg]);
    };

    try {
      const conversationHistory = newHistory
        .filter((m) => !m.isWelcome && !m.isTemporaryError)
        .map((m) => ({
          role: m.role,
          text: m.text,
        }));

      const effectiveDeedContext = deedContext
        ? {
            ...deedContext,
            userPartyRole: activePartyRole,
          }
        : undefined;

      const persistConversation = (updatedMessages: ChatMessage[], replyText: string) => {
        if (!user || !user.emailVerified) return;
        const cleanArchived = updatedMessages.filter((m) => !m.isTemporaryError);
        const firstUserMsg = cleanArchived.find((m) => m.role === 'user')?.text || text;
        const deedNum = isValidDisplayValue(deedContext?.deedNumber)
          ? deedContext!.deedNumber!
          : isValidDisplayValue(deedContext?.caseNumber)
            ? deedContext!.caseNumber!
            : analysis?.caseNumber || '';
        const sessionTitle = deedNum
          ? `استشارة حول صك/قضية رقم ${deedNum}`
          : firstUserMsg.slice(0, 80);
        const transcript = cleanArchived
          .map((m) => `${m.role === 'user' ? 'المستفيد' : 'المستشار العدلي'}:\n${m.text}`)
          .join('\n\n────────────────\n\n');

        saveConsultationToArchive({
          consultationId: activeConsultationDocIdRef.current,
          title: sessionTitle,
          deedNumber: deedNum,
          partyRole: activePartyRole,
          lastMessagePreview: replyText.slice(0, 240),
          messageCount: cleanArchived.length,
          transcriptText: transcript,
        })
          .then((docId) => {
            if (docId) {
              activeConsultationDocIdRef.current = docId;
            }
          })
          .catch(() => {});
      };

      const response = await chatWithJudicialConsultantClient({
        messages: conversationHistory,
        roleId: selectedRole,
        modelChoice,
        userPartyRole: activePartyRole,
        deedContext: effectiveDeedContext,
        analysis,
      });

      if (response.isTemporaryError) {
        console.error(
          `[JudicialConsultantChat] Consultation request failed: code=${response.errorCode || 'UNKNOWN'} error=${String(response.technicalError || '').slice(0, 260)}`,
          {
            errorCode: response.errorCode,
            technicalError: response.technicalError,
            diagnosticText: response.diagnosticText,
            roleId: selectedRole,
            modelChoice,
          }
        );
        appendPoliteTemporaryApology(
          response.diagnosticText || response.technicalError || response.errorCode,
          response.errorCode
        );
        return;
      }

      const replyMsg: ChatMessage = {
        id: (Date.now() + 1).toString(),
        role: 'model',
        text: response.reply,
        time: new Date().toLocaleTimeString('ar-SA', { hour: '2-digit', minute: '2-digit' }),
        roleId: selectedRole,
      };
      const updatedMessages = [...newHistory, replyMsg];
      setMessages(updatedMessages);
      persistConversation(updatedMessages, response.reply);
    } catch (err: any) {
      console.error('[JudicialConsultantChat] Unexpected client exception:', err);
      appendPoliteTemporaryApology(
        `استثناء غير متوقع في المتصفح: ${String(err?.message || err || 'Unknown error')}`,
        'CLIENT_EXCEPTION'
      );
    } finally {
      setIsLoading(false);
    }
  };

  const handleCopy = (text: string, id: string) => {
    navigator.clipboard.writeText(text).catch(() => {});
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handlePrintReply = (text: string) => {
    printJudicialDocument({
      title: deedContext?.deedNumber
        ? `استشارة ومذكرة قضائية - صك رقم ${deedContext.deedNumber}`
        : 'استشارة ومذكرة قضائية',
      content: text,
      courtName: isValidDisplayValue(deedContext?.courtName)
        ? deedContext!.courtName!
        : analysis?.jurisdiction || 'المحكمة المختصة',
      caseNumber: isValidDisplayValue(deedContext?.deedNumber)
        ? deedContext!.deedNumber!
        : isValidDisplayValue(deedContext?.caseNumber)
        ? deedContext!.caseNumber!
        : analysis?.caseNumber || 'غير محدد',
      parties:
        isValidDisplayValue(deedContext?.plaintiff) || isValidDisplayValue(deedContext?.defendant)
          ? `المدّعي: ${deedContext?.plaintiff || MISSING_DATA_PLACEHOLDER} | المدّعى عليه: ${
              deedContext?.defendant || MISSING_DATA_PLACEHOLDER
            }`
          : undefined,
      date: isValidDisplayValue(deedContext?.hijriDate)
        ? deedContext!.hijriDate!
        : new Date().toLocaleDateString('ar-SA'),
      appellantName: `الصفة: ${getUserPartyRoleLabel(activePartyRole)}`,
    });
  };

  const handleClearHistory = () => {
    if (!confirmReset) {
      setConfirmReset(true);
      setTimeout(() => setConfirmReset(false), 4000);
      return;
    }
    setConfirmReset(false);
    activeConsultationDocIdRef.current = undefined;
    setMessages([buildWelcomeMessage(deedContext, analysis, activePartyRole)]);
  };

  const handleStartFreshConsultation = () => {
    setConfirmReset(false);
    activeConsultationDocIdRef.current = undefined;
    if (onStartNewConsultation) {
      onStartNewConsultation();
    }
    setActivePartyRole('unspecified');
    setMessages([buildWelcomeMessage(null, null, 'unspecified')]);
  };

  const activeCaseIdentifier = useMemo(() => {
    if (deedContext) {
      if (isValidDisplayValue(deedContext.deedNumber)) {
        return `صك رقم: ${deedContext.deedNumber}`;
      }
      if (isValidDisplayValue(deedContext.caseNumber)) {
        return `قضية رقم: ${deedContext.caseNumber}`;
      }
      if (deedContext.fileName) {
        return `ملف الصك: ${deedContext.fileName}`;
      }
      return 'صك حكم محلّل حالياً';
    }
    if (analysis) {
      return `قضية رقم: ${analysis.caseNumber || 'المحملة'}`;
    }
    return null;
  }, [deedContext, analysis]);

  const roleBadgeLabel =
    activePartyRole === 'unspecified'
      ? 'الصفة: غير محدد (تحليل عام)'
      : `موجّه لصالح: ${getUserPartyRoleLabel(activePartyRole)}`;

  return (
    <div
      className="bg-slate-900/90 border border-slate-800 rounded-2xl shadow-xl flex flex-col h-[calc(100dvh-200px)] min-h-[460px] max-h-[760px] sm:h-[700px] overflow-hidden"
      dir="rtl"
    >
      {/* Active Case Context Bar (Compact top bar when linked to a deed or case) */}
      {activeCaseIdentifier && (
        <div className="bg-gradient-to-l from-emerald-950/90 via-slate-950 to-amber-950/40 px-4 py-2.5 border-b border-emerald-700/50 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-500/40 text-xs font-extrabold text-emerald-200">
              <FileCheck2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span>القضية النشطة: {activeCaseIdentifier}</span>
            </span>

            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-500/15 border border-amber-500/40 text-xs font-bold text-amber-200">
              <Users className="w-3.5 h-3.5 text-amber-300 shrink-0" />
              <span>{roleBadgeLabel}</span>
            </span>

            {isValidDisplayValue(deedContext?.deadlineStatusLabel) && (
              <span
                className={`px-2 py-0.5 rounded-md text-[11px] font-bold border ${
                  deedContext?.isFinalOrDeadlineExceeded
                    ? 'bg-rose-500/15 text-rose-200 border-rose-500/40'
                    : 'bg-emerald-500/10 text-emerald-300 border-emerald-600/40'
                }`}
              >
                {deedContext?.deadlineStatusLabel}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {/* Inline Party Role Switcher */}
            <div className="inline-flex items-center gap-1 bg-slate-950/90 border border-slate-800 rounded-lg p-0.5">
              {(
                [
                  { id: 'plaintiff', label: 'المدّعي' },
                  { id: 'defendant', label: 'المدّعى عليه' },
                  { id: 'unspecified', label: 'غير محدد' },
                ] as Array<{ id: UserPartyRole; label: string }>
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handlePartyRoleSwitch(item.id)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-colors cursor-pointer ${
                    activePartyRole === item.id
                      ? 'bg-emerald-700 text-white shadow-sm'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            {onBackToDeedReport && deedContext && (
              <button
                type="button"
                onClick={onBackToDeedReport}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-200 border border-slate-700 text-[11px] font-bold transition-colors cursor-pointer"
              >
                <ArrowRight className="w-3.5 h-3.5 text-amber-300" />
                <span>تقرير الصك</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleStartFreshConsultation}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-rose-950/60 text-slate-300 hover:text-rose-200 border border-slate-700 hover:border-rose-700/50 text-[11px] font-bold transition-colors cursor-pointer"
              title="فصل الصك الحالي وبدء استشارة عامة جديدة"
            >
              <PlusCircle className="w-3.5 h-3.5 text-amber-300" />
              <span>استشارة جديدة</span>
            </button>
          </div>
        </div>
      )}

      {/* Top Bar: Header, Analysis Depth & Role Specialization */}
      <div className="bg-slate-950 p-4 border-b border-slate-800 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-emerald-600 to-amber-700 flex items-center justify-center text-white shadow-md">
              <Scale className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-bold text-white flex items-center gap-2">
                <span>المحادثة والاستشارة المباشرة</span>
              </h3>
              <p className="text-[11px] text-slate-400">
                {deedContext
                  ? 'استشارة مرتبطة حرفياً بوقائع الصك المرفق مع إمكانية صياغة وتعديل المذكرات مباشرة'
                  : 'محادثة استشارية تحفظ سياق الحوار وتستند إلى الأنظمة القضائية السعودية'}
              </p>
            </div>
          </div>

          {/* Analysis Depth Selector & Reset */}
          <div className="flex items-center gap-2 flex-wrap">
            {!activeCaseIdentifier && (
              <div className="inline-flex items-center gap-1 bg-slate-900 border border-slate-800 rounded-lg p-0.5 text-[11px]">
                {(
                  [
                    { id: 'plaintiff', label: 'المدّعي' },
                    { id: 'defendant', label: 'المدّعى عليه' },
                    { id: 'unspecified', label: 'غير محدد' },
                  ] as Array<{ id: UserPartyRole; label: string }>
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handlePartyRoleSwitch(item.id)}
                    className={`px-2 py-1 rounded-md font-bold transition-colors cursor-pointer ${
                      activePartyRole === item.id
                        ? 'bg-emerald-700 text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            )}

            <div className="flex items-center bg-slate-900 border border-slate-800 rounded-lg p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setModelChoice('pro')}
                className={`px-2.5 py-1 rounded-md transition-colors flex items-center gap-1.5 cursor-pointer ${
                  modelChoice === 'pro'
                    ? 'bg-emerald-800 text-white border border-emerald-500/50 font-bold shadow-sm'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
                title="تحليل قضائي معمّق وتدقيق شامل للمواد والأحكام"
              >
                <Sparkles className="w-3 h-3 text-amber-300" />
                <span>تحليل معمّق</span>
              </button>
              <button
                type="button"
                onClick={() => setModelChoice('flash')}
                className={`px-2.5 py-1 rounded-md transition-colors flex items-center gap-1 cursor-pointer ${
                  modelChoice === 'flash'
                    ? 'bg-amber-700 text-white font-semibold'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
                title="إجابة سريعة ومباشرة للاستفسارات اليومية"
              >
                <Zap className="w-3 h-3 text-amber-300" />
                <span>إجابة سريعة</span>
              </button>
            </div>

            <button
              type="button"
              onClick={handleClearHistory}
              className={`p-1.5 rounded-lg transition-all flex items-center gap-1.5 text-xs cursor-pointer ${
                confirmReset
                  ? 'bg-rose-950/80 border border-rose-600/80 text-rose-300 px-2.5 font-bold shadow-sm'
                  : 'text-slate-400 hover:text-rose-400 hover:bg-slate-900'
              }`}
              title={confirmReset ? 'انقر مرة أخرى لتأكيد مسح السجل' : 'مسح سجل المحادثة'}
            >
              <Trash2 className="w-4 h-4 text-rose-400" />
              {confirmReset && <span>تأكيد المسح؟</span>}
            </button>
          </div>
        </div>

        {/* Roles Carousel / Selector */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar text-xs">
          <span className="text-[11px] text-slate-500 shrink-0 font-medium flex items-center gap-1">
            <Sliders className="w-3 h-3" />
            <span>نطاق الاستشارة:</span>
          </span>
          {rolesList.map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => setSelectedRole(r.id as any)}
              className={`px-3 py-1.5 rounded-xl border text-xs whitespace-nowrap transition-all flex items-center gap-1.5 cursor-pointer ${
                selectedRole === r.id
                  ? 'bg-emerald-900/60 border-emerald-500 text-emerald-200 font-bold shadow-sm'
                  : 'bg-slate-900/80 border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-700'
              }`}
            >
              <span>{r.title}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Quick Questions Suggestions */}
      <div className="bg-slate-950/60 px-4 py-2 border-b border-slate-800/80 flex items-center gap-2 overflow-x-auto no-scrollbar">
        <span className="text-[11px] text-slate-500 shrink-0 flex items-center gap-1">
          <HelpCircle className="w-3.5 h-3.5 text-amber-400" />
          <span>{deedContext ? 'أسئلة وطلبات سريعة حول الصك:' : 'استفسارات نموذجية:'}</span>
        </span>
        {quickPrompts.map((q, idx) => (
          <button
            key={idx}
            type="button"
            disabled={isLoading}
            onClick={() => handleSend(q)}
            className="text-[11px] bg-slate-900 hover:bg-emerald-950/50 text-slate-300 hover:text-emerald-300 border border-slate-800 hover:border-emerald-700/50 px-3 py-1 rounded-lg whitespace-nowrap transition-colors shrink-0 cursor-pointer disabled:opacity-50"
          >
            {q}
          </button>
        ))}
      </div>

      {/* Messages Thread (Scrollable) */}
      <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
        {deedContext && (
          <div className="p-2.5 bg-emerald-950/25 border border-emerald-800/40 rounded-xl text-xs text-emerald-200 flex items-center justify-between gap-2 flex-wrap">
            <span className="flex items-center gap-2">
              <BookOpen className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span>
                المستشار متصل حرفياً بنص الصك ونتيجة تحليله — أي مذكرة أو رأي يُبنى على وقائع الصك فقط.
              </span>
            </span>
          </div>
        )}

        {messages.map((msg) => (
          <div
            key={msg.id}
            className={`flex items-start gap-3 ${
              msg.role === 'user' ? 'flex-row-reverse' : ''
            }`}
          >
            {/* Avatar */}
            <div
              className={`w-8 h-8 rounded-full shrink-0 flex items-center justify-center text-xs shadow-sm ${
                msg.role === 'user'
                  ? 'bg-amber-600 text-white'
                  : 'bg-gradient-to-br from-emerald-800 to-slate-900 text-emerald-300 border border-emerald-700/40'
              }`}
            >
              {msg.role === 'user' ? <User className="w-4 h-4" /> : <Bot className="w-4 h-4" />}
            </div>

            {/* Bubble */}
            <div
              className={`max-w-[88%] rounded-2xl p-4 text-xs sm:text-sm leading-relaxed ${
                msg.role === 'user'
                  ? 'bg-gradient-to-r from-amber-700 to-amber-800 text-white rounded-tl-none shadow-md'
                  : msg.isTemporaryError
                    ? 'bg-amber-950/35 border border-amber-700/50 text-amber-100 rounded-tr-none shadow-sm'
                    : 'bg-slate-950/95 border border-slate-800 text-slate-200 rounded-tr-none shadow-sm'
              }`}
            >
              <div className="whitespace-pre-wrap font-sans">{msg.text}</div>

              {msg.isTemporaryError && (
                <div className="mt-3 space-y-2.5">
                  {msg.retryPrompt && (
                    <button
                      type="button"
                      disabled={isLoading}
                      onClick={() =>
                        handleSend(msg.retryPrompt, {
                          isRetry: true,
                          removeErrorMsgId: msg.id,
                        })
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-700/80 hover:bg-amber-600 text-white text-xs font-bold transition-colors cursor-pointer disabled:opacity-50"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>إعادة المحاولة</span>
                    </button>
                  )}

                  {msg.diagnosticDetails && (
                    <details className="rounded-lg bg-slate-950/70 border border-amber-800/40 px-3 py-2 text-[11px] text-amber-200/90">
                      <summary className="cursor-pointer font-semibold text-amber-300 select-none">
                        عرض تفاصيل الخطأ التقنية للتشخيص
                        {msg.diagnosticCode ? ` (${msg.diagnosticCode})` : ''}
                      </summary>
                      <pre
                        dir="auto"
                        className="mt-2 whitespace-pre-wrap break-words font-mono text-[10px] leading-relaxed text-slate-300"
                      >
                        {msg.diagnosticDetails}
                      </pre>
                    </details>
                  )}
                </div>
              )}

              {/* Bottom metadata */}
              <div className="mt-2.5 pt-2 border-t border-white/10 flex items-center justify-between gap-3 text-[10px] text-slate-400">
                <span>{msg.time}</span>
                {msg.role === 'model' && !msg.isTemporaryError && (
                  <div className="flex items-center gap-3">
                    {msg.text.length > 260 && (
                      <button
                        type="button"
                        onClick={() => handlePrintReply(msg.text)}
                        className="flex items-center gap-1 hover:text-amber-300 transition-colors cursor-pointer"
                      >
                        <Printer className="w-3 h-3" />
                        <span>طباعة / حفظ</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleCopy(msg.text, msg.id)}
                      className="flex items-center gap-1 hover:text-emerald-400 transition-colors cursor-pointer"
                    >
                      {copiedId === msg.id ? (
                        <>
                          <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                          <span>تم النسخ</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" />
                          <span>نسخ الرد</span>
                        </>
                      )}
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        ))}

        {isLoading && (
          <div className="flex items-start gap-3">
            <div className="w-8 h-8 rounded-full shrink-0 bg-emerald-900/60 text-emerald-300 border border-emerald-700/40 flex items-center justify-center">
              <Bot className="w-4 h-4" />
            </div>
            <div className="bg-slate-950/95 border border-slate-800 p-4 rounded-2xl rounded-tr-none text-xs text-slate-300 flex items-center gap-2 shadow-sm">
              <div className="w-4 h-4 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin"></div>
              <span>
                {deedContext
                  ? 'جارٍ مراجعة وقائع الصك وتأصيل الرأي النظامي...'
                  : 'جارٍ تأصيل الرأي والبحث في المواد القضائية ذات الصلة...'}
              </span>
            </div>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* Input Box Form */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          handleSend();
        }}
        className="p-3.5 bg-slate-950 border-t border-slate-800 flex items-center gap-2"
      >
        <input
          type="text"
          value={inputText}
          onChange={(e) => setInputText(e.target.value)}
          placeholder={
            deedContext
              ? 'اسأل عن موقفك في الصك، أو اطلب حلاً نظامياً، أو صياغة وتعديل مذكرة...'
              : 'اكتب استشارتك القضائية أو سؤالك حول الإجراءات والدفوع...'
          }
          className="flex-1 bg-slate-900 border border-slate-700 focus:border-emerald-500 rounded-xl px-4 py-2.5 text-xs sm:text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none transition-colors"
        />
        <button
          type="submit"
          disabled={!inputText.trim() || isLoading}
          className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-emerald-700 to-amber-700 hover:from-emerald-600 hover:to-amber-600 disabled:opacity-40 disabled:cursor-not-allowed text-white font-bold text-xs sm:text-sm flex items-center gap-1.5 transition-all shadow-md shrink-0 cursor-pointer"
        >
          <Send className="w-4 h-4 rotate-180" />
          <span>إرسال</span>
        </button>
      </form>
    </div>
  );
};

export type CourtCircuitType = 'جزائية' | 'عامة' | 'تجارية' | 'عمالية' | 'أحوال شخصية' | 'استئناف' | 'أخرى';
export type VerdictClassification = 'إدانة' | 'براءة' | 'رد دعوى' | 'إلزام مالي' | 'فسخ عقد' | 'حكم مستعجل' | 'أخرى';

export interface AppealDeadlineInfo {
  daysAllowed: number; // 30 for regular, 10 for urgent
  verdictType: 'حكم عادي' | 'حكم مستعجل' | string;
  statutoryBasis: string; // e.g. المادة 187 من نظام المرافعات الشرعية أو المادة 194 من نظام الإجراءات الجزائية
  deadlineNotes: string;
  isUrgent: boolean;
}

export interface JudicialGroundDetail {
  groundText: string;
  statuteArticle?: string;
  evaluation: 'تسبيب محكم' | 'شبهة قصور في التسبيب' | 'مخالفة للأصل النظامي' | 'استدلال سليم' | string;
  rebuttalForAppeal?: string; // ثغرة الطعن بالاستئناف
}

export interface DetailedDeedAnalysis {
  isDeed: boolean;
  courtName: string;
  courtLocation: string;
  circuitType: CourtCircuitType;
  circuitName: string;
  deedNumber: string;
  deedDate: string;
  originalCaseNumber: string;
  originalCaseDate?: string;
  parties: {
    plaintiffs: Party[];
    defendants: Party[];
    publicProsecutor?: Party;
  };
  caseFacts: {
    claimSummary: string; // ملخص دعوى المدعي
    responseSummary: string; // جواب المدعى عليه
    defensesPresented: string[]; // الدفوع المثارة أثناء الجلسات
  };
  reasoningAndGrounds: {
    judicialGrounds: JudicialGroundDetail[];
    statutoryArticlesApplied: string[];
    reasoningDefects: string[]; // الثغرات والقصور في التسبيب
  };
  verdict: {
    pronouncedText: string; // نص منطوق الحكم
    classification: VerdictClassification;
    executability?: string; // الصفة التنفيذية
  };
  appealDeadline: AppealDeadlineInfo;
  appealStrategicPoints: string[]; // نقاط الطعن الجوهرية بالاستئناف
  deedDateGregorian?: string;
  receiptDate?: string;
  legalQualification?: {
    shariaBasis: string;
    statutoryFramework: string;
    disputeNature: string;
    explicitArticlesInDeed: string[];
  };
  reasoningAudit?: {
    statuteInferenceValidity: string;
    expertReportAssessment: string;
    strengths: string[];
    weaknesses: string[];
  };
  currentStanding?: {
    status: 'قابل للاعتراض' | 'قطعي' | 'قطعي بفوات المدة' | 'حكم نهائي بات' | string;
    isFinal: boolean;
    isDeadlineExceeded: boolean;
    daysAllowed: number;
    daysElapsed?: number | null;
    summary: string;
  };
  postDeadlineAdvisory?: PostDeadlineAdvisory;
  prioritizedRecommendations?: PrioritizedRecommendation[];
}

export interface ReconsiderationGroundAssessment {
  groundCode: string;
  groundTitle: string;
  applicability: 'منطبق محتملاً' | 'يتطلب تحققاً بمستندات جديدة' | 'غير ظاهر في نص الصك' | string;
  note: string;
}

export interface PostDeadlineAdvisory {
  isTriggered: boolean;
  triggerReason: string;
  reconsiderationPetition: {
    statutoryReference: string; // المادة 200 مرافعات / المادة 204 إجراءات جزائية
    deadlineRule: string; // 30 يوماً من تاريخ العلم بالسبب
    overallAssessment: string;
    sevenGroundsCheck: ReconsiderationGroundAssessment[];
  };
  supremeCourtCassation: {
    statutoryReference: string; // المادة 193 مرافعات / المادة 198 إجراءات جزائية
    isApplicable: string;
    conditionsAnalysis: string;
    deadlineNote: string;
  };
  correctionOrIndependentClaim: {
    statutoryReference: string; // المواد 171 - 173 مرافعات شرعية
    applicablePath: string;
    guidance: string;
  };
  enforcementSettlementPath: {
    statutoryReference: string; // نظام التنفيذ ومنصة تراضي
    practicalSolutions: string[];
    riskMitigationNote: string;
  };
}

export interface PrioritizedRecommendation {
  priority: 'قصوى' | 'عالية' | 'متوسطة' | string;
  stepTitle: string;
  actionDetails: string;
  statutoryBasis?: string;
}

export interface Party {
  name: string;
  role: 'متهم' | 'مجني عليه' | 'شاهد' | 'مدعي عام' | 'رجل ضبط جنائي' | 'مدعي' | 'مدعى عليه' | 'خبير فني' | string;
  idNumber?: string;
  nationality?: string;
  job?: string;
  statementsSummary?: string;
}

export interface ArrestDetails {
  authority: string;
  dateTime: string;
  location: string;
  circumstances: string;
  isFlagrantCrime?: boolean;
}

export interface ProceduralViolation {
  violation: string;
  articleReference: string;
  legalImpact: string;
}

export interface ProceduralLegality {
  arrestLegality: string;
  detentionPeriods: string;
  isDetentionExceeded?: boolean;
  hoursHeldByPolice?: string;
  rightsObserved: string;
  proceduralViolations: ProceduralViolation[];
}

export interface ChargeAndStatute {
  charge: string;
  statute: string;
  article: string;
  penalty?: string;
}

export interface PhysicalEvidence {
  description: string;
  seizureMethod?: string;
  forensicReport?: string;
  validityNotes?: string;
}

export interface TestimonyComparison {
  partyName: string;
  policeStatement: string;
  prosecutionStatement: string;
  courtStatement?: string;
  discrepancies: string;
  claimsOfCoercion?: string;
}

export interface EvidenceEvaluation {
  confessionAssessment?: string;
  digitalEvidenceAssessment?: string;
  witnessAssessment?: string;
  officialDocumentsAssessment?: string;
  statuteArticlesReferenced?: string[];
}

export interface LegalDefenseItem {
  defense: string;
  legalGround: string;
  practicalApplication: string;
}

export interface DefenseStrategy {
  formalDefenses: LegalDefenseItem[];
  substantiveDefenses: LegalDefenseItem[];
}

export interface DeedVerdict {
  courtName?: string;
  verdictText: string;
  judicialGrounds?: string[];
  legalStatus?: string;
  detailedDeed?: DetailedDeedAnalysis;
}

export interface AnalysisResult {
  caseSummary: string;
  caseNumber?: string;
  caseDate?: string;
  caseDateGregorian?: string;
  jurisdiction?: string;
  parties: Party[];
  arrestDetails?: ArrestDetails;
  proceduralLegality: ProceduralLegality;
  chargesAndStatutes: ChargeAndStatute[];
  physicalEvidence?: PhysicalEvidence[];
  testimonyComparison?: TestimonyComparison[];
  evidenceEvaluationUnderSaudiEvidenceLaw: EvidenceEvaluation;
  defenseStrategy: DefenseStrategy;
  deedVerdict?: DeedVerdict;
  detailedDeed?: DetailedDeedAnalysis;
  unclearOrMissingElements?: string[];
  disclaimer: string;
  documentSourceType?: 'text' | 'image' | 'pdf';
  fileName?: string;
}

export interface StatuteArticle {
  number: number;
  title: string;
  text: string;
}

export interface StatuteCategory {
  id: string;
  name: string;
  enactment: string;
  category: string;
  articles: StatuteArticle[];
}

export type UserPartyRole = 'plaintiff' | 'defendant' | 'unspecified';

export type LegalMemoCategoryId =
  | 'defense_reply'
  | 'appeal_brief'
  | 'reconsideration_petition'
  | 'expert_report_comment'
  | 'incidental_requests_defense'
  | 'correction_interpretation_request';

export interface LegalMemoAmbiguityItem {
  topic: string;
  detailsFromDeed: string;
  verificationNeeded: string;
}

export interface ProcedureSuitabilityAlert {
  level: 'compatible' | 'review_needed' | 'mismatch';
  title: string;
  summary: string;
  recommendedStatutes: string[];
  suggestedAlternativeMemo?: LegalMemoCategoryId;
  suggestedActionText: string;
}

export interface LegalMemoContext {
  sourceLabel: string;
  userPartyRole?: UserPartyRole;
  caseNumber?: string;
  deedNumber?: string;
  courtName?: string;
  circuitName?: string;
  caseClassification?: string;
  hijriDate?: string;
  gregorianDate?: string;
  receiptDate?: string;
  plaintiff?: string;
  defendant?: string;
  defendantId?: string;
  verbatimFacts?: string;
  claimsOrCharges?: string;
  firstInstanceJudgment?: string;
  appealReasonsAndEffect?: string;
  finalityAndEnforcementStatus?: string;
  penaltiesSummary?: string;
  ambiguityPoints?: string[];
  verbatimVerdict?: string;
  reasoningSummary?: string;
  reasoningDefects?: string[];
  expertReportDetails?: string;
  evidenceList?: string[];
  explicitStatutesInDocument?: string[];
  formalDefensesFromAnalysis?: { defense: string; legalGround: string; practicalApplication?: string }[];
  substantiveDefensesFromAnalysis?: { defense: string; legalGround: string; practicalApplication?: string }[];
  proceduralViolations?: string[];
  isJudgmentDeed: boolean;
  isFinalOrDeadlineExceeded: boolean;
  isAppellateDeed?: boolean;
  isSupremeCourtDeed?: boolean;
  hasEnforceableFormula?: boolean;
  isUrgent?: boolean;
  appealDaysAllowed?: number;
  daysElapsed?: number | null;
  daysRemaining?: number | null;
  deadlineStatusLabel?: string;
  deadlineStatusDetail?: string;
  rawTextExcerpt?: string;
}

export interface LegalMemoAlternativePath {
  title: string;
  statutoryBasis: string;
  guidance: string;
}

export interface DraftedMemorandumResult {
  memoTypeId: LegalMemoCategoryId;
  memoTitle: string;
  draftText: string;
  deadlineAlert?: string;
  procedureSuitabilityAlert?: ProcedureSuitabilityAlert;
  detectedAmbiguities?: LegalMemoAmbiguityItem[];
  reconsiderationReasonFound?: boolean | null;
  reconsiderationGroundCited?: string;
  independentAdvisoryNotes?: {
    show: boolean;
    title: string;
    summary: string;
    alternatives: LegalMemoAlternativePath[];
  };
  missingFieldsDetected: string[];
  disclaimer: string;
  provider?: string;
}

export interface ActiveDeedChatContext {
  id: string;
  sourceMode: 'file' | 'text';
  fileName?: string;
  deedNumber?: string;
  caseNumber?: string;
  courtName?: string;
  circuitName?: string;
  caseType?: string;
  hijriDate?: string;
  plaintiff?: string;
  defendant?: string;
  verbatimVerdict?: string;
  deadlineStatusLabel?: string;
  isFinalOrDeadlineExceeded?: boolean;
  userPartyRole: UserPartyRole;
  deedFullText?: string;
  structuredAnalysis?: Record<string, any> | null;
  textAnalysisSummary?: string | null;
}


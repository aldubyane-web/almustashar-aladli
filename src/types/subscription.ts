import { UserPartyRole } from './legal';

export type SubscriptionPlanId = 'none' | 'monthly' | 'annual';
export type SubscriptionStatus = 'active' | 'inactive' | 'cancelled';
export type BillingChannel = 'none' | 'web_direct' | 'google_play_twa';

export interface SubscriptionPlanConfig {
  id: 'monthly' | 'annual';
  nameAr: string;
  priceSar: number;
  periodLabelAr: string;
  durationDays: number;
  googlePlayProductId: string;
  savingsPercent?: number;
  savingsAmountSar?: number;
  monthlyEquivalentSar: number;
  badge?: string;
  features: string[];
}

export const FREE_TRIAL_LIMIT = 1;

export const SUBSCRIPTION_PLANS: Record<'monthly' | 'annual', SubscriptionPlanConfig> = {
  monthly: {
    id: 'monthly',
    nameAr: 'الباقة الشهرية',
    priceSar: 180,
    periodLabelAr: 'ريال / شهرياً',
    durationDays: 30,
    googlePlayProductId: 'judicial_advisor_monthly_180',
    monthlyEquivalentSar: 180,
    features: [
      'تحليل غير محدود لصكوك الأحكام ومحاضر الضبط (ملفات وصور ونصوص)',
      'الفحص التلقائي لمدد الاعتراض (30 يوماً / 10 أيام) وحلول ما بعد فوات المدة',
      'صياغة وتعديل جميع المذكرات واللوائح ولائحة الاعتراض للمدعى عليه',
      'محادثة استشارية تفاعلية مفتوحة ومرتبطة بسياق الصك المحلّل',
      'حفظ السجل والأرشيف الكامل (الصكوك والمذكرات والاستشارات) في حسابك المستقل',
    ],
  },
  annual: {
    id: 'annual',
    nameAr: 'الباقة السنوية',
    priceSar: 460,
    periodLabelAr: 'ريال / سنوياً',
    durationDays: 365,
    googlePlayProductId: 'judicial_advisor_annual_460',
    savingsPercent: 79,
    savingsAmountSar: 1700,
    monthlyEquivalentSar: 38,
    badge: 'توفير 79% مقارنة بالدفع الشهري',
    features: [
      'جميع مزايا الباقة الشهرية كاملةً دون أي قيود طوال العام',
      'توفير 1,700 ريال سنوياً مقارنة بالدفع الشهري (ما يعادل 38 ريالاً شهرياً بدلاً من 180 ريالاً)',
      'تحليل غير محدود للصكوك وفحص شامل للحالات السبع لالتماس إعادة النظر',
      'صياغة جميع المذكرات واللوائح ولائحة الاعتراض للمدعى عليه والمحادثة الاستشارية المباشرة',
      'أرشيف خاص ومعزول بالكامل لحفظ سجل صكوكك ومذكراتك واستشاراتك داخل حسابك',
    ],
  },
};

export interface UserProfileDoc {
  userId: string;
  displayName: string;
  email: string;
  authProvider: 'google' | 'email';
  subscriptionStatus: SubscriptionStatus;
  subscriptionPlan: SubscriptionPlanId;
  subscriptionPriceSar: number;
  billingChannel: BillingChannel;
  googlePlayProductId: string;
  googlePlayPurchaseToken: string;
  subscriptionStartDate: string;
  subscriptionRenewalDate: string;
  autoRenew: boolean;
  trialAnalysesUsed: number;
  createdAt?: any;
  updatedAt?: any;
}

export interface ArchivedDeedRecord {
  id: string;
  userId: string;
  sourceMode: 'file' | 'text';
  title: string;
  fileName: string;
  deedNumber: string;
  caseNumber: string;
  courtName: string;
  hijriDate: string;
  plaintiff: string;
  defendant: string;
  partyRole: UserPartyRole;
  deadlineStatus: string;
  isFinalOrExceeded: boolean;
  verbatimVerdict: string;
  summaryText: string;
  deedFullText: string;
  createdAt?: any;
  updatedAt?: any;
}

export interface ArchivedMemoRecord {
  id: string;
  userId: string;
  memoTypeId: string;
  memoTitle: string;
  deedNumber: string;
  partyRole: UserPartyRole;
  draftText: string;
  createdAt?: any;
  updatedAt?: any;
}

export interface ArchivedConsultationRecord {
  id: string;
  userId: string;
  title: string;
  deedNumber: string;
  partyRole: UserPartyRole;
  lastMessagePreview: string;
  messageCount: number;
  transcriptText: string;
  createdAt?: any;
  updatedAt?: any;
}

/**
 * Detects whether the app is currently running inside an installed Android TWA
 * where Google Play Billing (Digital Goods API) can be bridged.
 */
export function detectGooglePlayTwaEnvironment(): boolean {
  if (typeof window === 'undefined') return false;
  const isStandalone = window.matchMedia('(display-mode: standalone)').matches;
  const referrerIsAndroid = document.referrer.startsWith('android-app://');
  const hasDigitalGoods = typeof (window as any).getDigitalGoodsService === 'function';
  return Boolean(referrerIsAndroid || (isStandalone && hasDigitalGoods));
}

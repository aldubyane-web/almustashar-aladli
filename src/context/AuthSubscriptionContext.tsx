import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  deleteUser,
  getRedirectResult,
  onAuthStateChanged,
  reauthenticateWithPopup,
  sendEmailVerification,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  updateProfile,
  User,
} from 'firebase/auth';
import { doc, onSnapshot } from 'firebase/firestore';
import {
  auth,
  db,
  firebaseConfigStatus,
  googleProvider,
  handleFirestoreError,
  OperationType,
} from '../firebase';
import {
  ArchivedConsultationRecord,
  ArchivedDeedRecord,
  ArchivedMemoRecord,
  BillingChannel,
  detectGooglePlayTwaEnvironment,
  FREE_TRIAL_LIMIT,
  SUBSCRIPTION_PLANS,
  UserProfileDoc,
} from '../types/subscription';
import {
  activateOrSwitchUserSubscription,
  buildUserSubcollectionQuery,
  cancelUserSubscription,
  deleteAllUserFirestoreData,
  deleteConsultationArchiveDoc,
  deleteDeedArchiveDoc,
  deleteMemorandumArchiveDoc,
  ensureUserProfileDoc,
  incrementUserTrialCount,
  resetUserTrialCount,
  saveConsultationArchiveDoc,
  saveDeedArchiveDoc,
  saveMemorandumArchiveDoc,
} from '../services/userArchiveService';
import { UserPartyRole } from '../types/legal';

const LEGACY_GUEST_TRIAL_STORAGE_KEY = 'judicial_advisor_guest_trial_count_v1';
const GUEST_TRIAL_STORAGE_KEY = 'judicial_advisor_guest_trial_count_v2';
const USER_TRIAL_STORAGE_PREFIX = 'judicial_advisor_user_trial_count_v2_';
const USER_TRIAL_V2_MIGRATED_PREFIX = 'judicial_advisor_trial_v2_migrated_';

function readCountFromStorage(key: string): number {
  try {
    const raw = window.localStorage.getItem(key);
    const num = Number(raw);
    return Number.isFinite(num) && num >= 0 ? Math.min(100, Math.floor(num)) : 0;
  } catch {
    return 0;
  }
}

function writeCountToStorage(key: string, count: number) {
  try {
    window.localStorage.setItem(key, String(Math.max(0, Math.min(100, Math.floor(count)))));
  } catch {
    // ignore storage errors
  }
}

function readGuestTrialCount(): number {
  try {
    // Clear stale pre-fix v1 guest counter that could leak across tests
    window.localStorage.removeItem(LEGACY_GUEST_TRIAL_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
  return readCountFromStorage(GUEST_TRIAL_STORAGE_KEY);
}

function writeGuestTrialCount(count: number) {
  writeCountToStorage(GUEST_TRIAL_STORAGE_KEY, count);
}

function readUserLocalTrialCount(uid: string): number {
  return readCountFromStorage(`${USER_TRIAL_STORAGE_PREFIX}${uid}`);
}

function writeUserLocalTrialCount(uid: string, count: number) {
  writeCountToStorage(`${USER_TRIAL_STORAGE_PREFIX}${uid}`, count);
}

function hasTrialV2Migrated(uid: string): boolean {
  try {
    return window.localStorage.getItem(`${USER_TRIAL_V2_MIGRATED_PREFIX}${uid}`) === '1';
  } catch {
    return false;
  }
}

function markTrialV2Migrated(uid: string) {
  try {
    window.localStorage.setItem(`${USER_TRIAL_V2_MIGRATED_PREFIX}${uid}`, '1');
  } catch {
    // ignore storage errors
  }
}

export type AccountModalTab = 'profile' | 'subscription' | 'archive' | 'security';

interface AuthSubscriptionContextValue {
  user: User | null;
  profile: UserProfileDoc | null;
  isAuthReady: boolean;
  isProfileLoading: boolean;
  isSubscribed: boolean;
  isEmailUnverified: boolean;
  isGooglePlayTwa: boolean;
  remainingTrialAnalyses: number;
  usedTrialAnalyses: number;
  archivedDeeds: ArchivedDeedRecord[];
  archivedMemoranda: ArchivedMemoRecord[];
  archivedConsultations: ArchivedConsultationRecord[];

  // Modals state
  isAuthModalOpen: boolean;
  authModalInitialMode: 'login' | 'register';
  openAuthModal: (mode?: 'login' | 'register') => void;
  closeAuthModal: () => void;

  isSubscriptionModalOpen: boolean;
  subscriptionPromptReason: string | null;
  openSubscriptionModal: (reason?: string) => void;
  closeSubscriptionModal: () => void;

  isAccountModalOpen: boolean;
  accountModalTab: AccountModalTab;
  openAccountModal: (tab?: AccountModalTab) => void;
  closeAccountModal: () => void;

  // Auth actions
  authRedirectError: any | null;
  clearAuthRedirectError: () => void;
  signInWithGoogle: () => Promise<void>;
  signInWithGoogleRedirect: () => Promise<void>;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  registerWithEmail: (displayName: string, email: string, password: string) => Promise<void>;
  resendVerificationEmail: () => Promise<void>;
  signOutUser: () => Promise<void>;
  deleteAccountPermanently: () => Promise<void>;

  // Subscription & Entitlements
  checkCanAnalyzeDeed: () => boolean;
  checkCanUseSubscriberFeature: (featureLabel: string) => boolean;
  recordDeedAnalysisUsage: () => Promise<void>;
  activatePlan: (planId: 'monthly' | 'annual') => Promise<void>;
  cancelActivePlan: () => Promise<void>;

  // Isolated Archive actions
  saveDeedToArchive: (
    payload: Omit<ArchivedDeedRecord, 'id' | 'userId' | 'createdAt' | 'updatedAt'>
  ) => Promise<string | null>;
  deleteDeedFromArchive: (deedId: string) => Promise<void>;
  saveMemoToArchive: (payload: {
    memoTypeId: string;
    memoTitle: string;
    deedNumber: string;
    partyRole: UserPartyRole;
    draftText: string;
  }) => Promise<string | null>;
  deleteMemoFromArchive: (memoId: string) => Promise<void>;
  saveConsultationToArchive: (payload: {
    consultationId?: string;
    title: string;
    deedNumber: string;
    partyRole: UserPartyRole;
    lastMessagePreview: string;
    messageCount: number;
    transcriptText: string;
  }) => Promise<string | null>;
  deleteConsultationFromArchive: (consultationId: string) => Promise<void>;

  // Logout reset hook registration so App clears visible deed/chat data immediately
  registerOnSignOutReset: (fn: () => void) => () => void;
}

const AuthSubscriptionContext = createContext<AuthSubscriptionContextValue | null>(null);

export const AuthSubscriptionProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfileDoc | null>(null);
  const [isAuthReady, setIsAuthReady] = useState(false);
  const [isProfileLoading, setIsProfileLoading] = useState(false);
  const [guestTrialCount, setGuestTrialCount] = useState<number>(() => readGuestTrialCount());
  const [userLocalTrialCount, setUserLocalTrialCount] = useState<number>(0);

  const [archivedDeeds, setArchivedDeeds] = useState<ArchivedDeedRecord[]>([]);
  const [archivedMemoranda, setArchivedMemoranda] = useState<ArchivedMemoRecord[]>([]);
  const [archivedConsultations, setArchivedConsultations] = useState<ArchivedConsultationRecord[]>(
    []
  );

  // Modal UI state
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [authModalInitialMode, setAuthModalInitialMode] = useState<'login' | 'register'>('login');
  const [isSubscriptionModalOpen, setIsSubscriptionModalOpen] = useState(false);
  const [subscriptionPromptReason, setSubscriptionPromptReason] = useState<string | null>(null);
  const [isAccountModalOpen, setIsAccountModalOpen] = useState(false);
  const [accountModalTab, setAccountModalTab] = useState<AccountModalTab>('profile');
  const [authRedirectError, setAuthRedirectError] = useState<any | null>(null);

  const signOutListenersRef = useRef<Set<() => void>>(new Set());
  const isGooglePlayTwa = useMemo(() => detectGooglePlayTwaEnvironment(), []);

  // Capture result or error when returning from signInWithRedirect (Google fallback)
  useEffect(() => {
    getRedirectResult(auth)
      .then((result) => {
        if (result?.user) {
          setAuthRedirectError(null);
          setIsAuthModalOpen(false);
        }
      })
      .catch((err: any) => {
        console.error('[Firebase Auth Redirect Error]', {
          code: err?.code,
          message: err?.message,
          hostname: typeof window !== 'undefined' ? window.location.hostname : '',
          authDomain: firebaseConfigStatus.authDomain,
        });
        setAuthRedirectError(err);
        setIsAuthModalOpen(true);
      });
  }, []);

  const clearAllPrivateState = () => {
    setProfile(null);
    setUserLocalTrialCount(0);
    setArchivedDeeds([]);
    setArchivedMemoranda([]);
    setArchivedConsultations([]);
    signOutListenersRef.current.forEach((cb) => {
      try {
        cb();
      } catch {
        // ignore listener errors
      }
    });
  };

  // 1. Auth state listener
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      setUser(firebaseUser);
      setIsAuthReady(true);

      if (!firebaseUser) {
        clearAllPrivateState();
        setIsProfileLoading(false);
        return;
      }

      setUserLocalTrialCount(readUserLocalTrialCount(firebaseUser.uid));

      if (!firebaseUser.emailVerified) {
        // Email/password user has not verified email yet; don't attempt protected Firestore writes until verified
        setIsProfileLoading(false);
        return;
      }

      setIsProfileLoading(true);
      try {
        const providerId = firebaseUser.providerData?.[0]?.providerId;
        await ensureUserProfileDoc({
          userId: firebaseUser.uid,
          displayName: firebaseUser.displayName || firebaseUser.email?.split('@')[0] || 'مشترك',
          email: firebaseUser.email || '',
          authProvider: providerId === 'password' ? 'email' : 'google',
        });
      } catch (err) {
        console.error('Failed to ensure user profile:', err);
      } finally {
        setIsProfileLoading(false);
      }
    });

    return () => unsubscribe();
  }, []);

  // 2. Live Firestore listeners (ONLY attached when auth is ready & user is signed in)
  useEffect(() => {
    if (!isAuthReady || !user) {
      return;
    }

    const uid = user.uid;
    const unsubscribers: Array<() => void> = [];

    const logSnapshotError = (error: unknown, op: OperationType, path: string) => {
      try {
        handleFirestoreError(error, op, path);
      } catch {
        // Already logged structured FirestoreErrorInfo; avoid crashing UI tree on external project misconfiguration
      }
      setIsProfileLoading(false);
    };

    // User profile & subscription listener
    const profilePath = `users/${uid}`;
    unsubscribers.push(
      onSnapshot(
        doc(db, 'users', uid),
        (snap) => {
          if (snap.exists()) {
            setProfile(snap.data() as UserProfileDoc);
          } else {
            setProfile(null);
          }
          setIsProfileLoading(false);
        },
        (error) => {
          logSnapshotError(error, OperationType.GET, profilePath);
        }
      )
    );

    const toMillis = (ts: any): number => {
      if (!ts) return 0;
      if (typeof ts?.toMillis === 'function') return ts.toMillis();
      if (typeof ts?.seconds === 'number') return ts.seconds * 1000;
      return 0;
    };

    // Private archived deeds listener
    const deedsPath = `users/${uid}/deeds`;
    unsubscribers.push(
      onSnapshot(
        buildUserSubcollectionQuery(uid, 'deeds'),
        (snap) => {
          const items = snap.docs
            .map((d) => ({
              id: d.id,
              ...(d.data() as Omit<ArchivedDeedRecord, 'id'>),
            }))
            .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
          setArchivedDeeds(items);
        },
        (error) => {
          logSnapshotError(error, OperationType.LIST, deedsPath);
        }
      )
    );

    // Private archived memoranda listener
    const memosPath = `users/${uid}/memoranda`;
    unsubscribers.push(
      onSnapshot(
        buildUserSubcollectionQuery(uid, 'memoranda'),
        (snap) => {
          const items = snap.docs
            .map((d) => ({
              id: d.id,
              ...(d.data() as Omit<ArchivedMemoRecord, 'id'>),
            }))
            .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
          setArchivedMemoranda(items);
        },
        (error) => {
          logSnapshotError(error, OperationType.LIST, memosPath);
        }
      )
    );

    // Private archived consultations listener
    const consultsPath = `users/${uid}/consultations`;
    unsubscribers.push(
      onSnapshot(
        buildUserSubcollectionQuery(uid, 'consultations'),
        (snap) => {
          const items = snap.docs
            .map((d) => ({
              id: d.id,
              ...(d.data() as Omit<ArchivedConsultationRecord, 'id'>),
            }))
            .sort((a, b) => toMillis(b.updatedAt || b.createdAt) - toMillis(a.updatedAt || a.createdAt));
          setArchivedConsultations(items);
        },
        (error) => {
          logSnapshotError(error, OperationType.LIST, consultsPath);
        }
      )
    );

    return () => {
      unsubscribers.forEach((unsub) => unsub());
    };
  }, [isAuthReady, user?.uid, user?.emailVerified]);

  const isEmailUnverified = Boolean(user && !user.emailVerified);

  const isSubscribed = useMemo(() => {
    if (!user || !profile) return false;
    if (profile.subscriptionStatus !== 'active') return false;
    if (profile.subscriptionPlan !== 'monthly' && profile.subscriptionPlan !== 'annual') {
      return false;
    }
    if (profile.subscriptionRenewalDate) {
      const renewalTime = Date.parse(profile.subscriptionRenewalDate);
      if (Number.isFinite(renewalTime) && renewalTime < Date.now()) {
        return false;
      }
    }
    return true;
  }, [user, profile]);

  // One-time reset for existing accounts whose trial counter was previously blocked/consumed during pre-fix builds
  useEffect(() => {
    if (!user || !user.emailVerified || !profile || isSubscribed) return;
    if (hasTrialV2Migrated(user.uid)) return;

    markTrialV2Migrated(user.uid);
    if ((profile.trialAnalysesUsed ?? 0) > 0 && readUserLocalTrialCount(user.uid) === 0) {
      setUserLocalTrialCount(0);
      writeUserLocalTrialCount(user.uid, 0);
      setProfile((prev) => (prev ? { ...prev, trialAnalysesUsed: 0 } : prev));
      resetUserTrialCount(user.uid).catch(() => {
        // Ignore if Firestore write is unavailable on external project
      });
    }
  }, [user?.uid, user?.emailVerified, profile?.trialAnalysesUsed, isSubscribed]);

  // وضع الاختبار المفتوح: إتاحة تحليل الصكوك وكافة خصائص التحليل والمخرجات دون حد التجربة الواحدة أو قيود الحصص
  const isUnrestrictedAccess = true;

  const usedTrialAnalyses = useMemo(() => {
    if (isUnrestrictedAccess || isSubscribed) return 0;
    if (user) {
      // Signed-in accounts are strictly isolated from guest localStorage counts
      if (profile) {
        return Math.max(profile.trialAnalysesUsed ?? 0, userLocalTrialCount, 0);
      }
      return Math.max(userLocalTrialCount, 0);
    }
    return Math.max(guestTrialCount, 0);
  }, [isUnrestrictedAccess, isSubscribed, user, profile, userLocalTrialCount, guestTrialCount]);

  const remainingTrialAnalyses =
    isUnrestrictedAccess || isSubscribed
      ? Number.POSITIVE_INFINITY
      : Math.max(0, FREE_TRIAL_LIMIT - usedTrialAnalyses);

  const openAuthModal = (mode: 'login' | 'register' = 'login') => {
    setAuthModalInitialMode(mode);
    setIsAuthModalOpen(true);
  };

  const closeAuthModal = () => setIsAuthModalOpen(false);

  const openSubscriptionModal = (reason?: string) => {
    setSubscriptionPromptReason(reason || null);
    setIsSubscriptionModalOpen(true);
  };

  const closeSubscriptionModal = () => {
    setIsSubscriptionModalOpen(false);
    setSubscriptionPromptReason(null);
  };

  const openAccountModal = (tab: AccountModalTab = 'profile') => {
    setAccountModalTab(tab);
    setIsAccountModalOpen(true);
  };

  const closeAccountModal = () => setIsAccountModalOpen(false);

  const clearAuthRedirectError = () => setAuthRedirectError(null);

  const signInWithGoogleRedirect = async () => {
    setAuthRedirectError(null);
    if (!firebaseConfigStatus.isValid) {
      const cfgErr: any = new Error('إعدادات Firebase غير مكتملة.');
      cfgErr.code = 'auth/invalid-api-key';
      throw cfgErr;
    }
    try {
      await signInWithRedirect(auth, googleProvider);
    } catch (err: any) {
      console.error('[Firebase Auth Google Redirect Error]', {
        code: err?.code,
        message: err?.message,
        hostname: typeof window !== 'undefined' ? window.location.hostname : '',
        authDomain: firebaseConfigStatus.authDomain,
      });
      throw err;
    }
  };

  const signInWithGoogle = async () => {
    setAuthRedirectError(null);
    if (!firebaseConfigStatus.isValid) {
      const cfgErr: any = new Error('إعدادات Firebase غير مكتملة.');
      cfgErr.code = 'auth/invalid-api-key';
      throw cfgErr;
    }
    try {
      await signInWithPopup(auth, googleProvider);
      setIsAuthModalOpen(false);
    } catch (err: any) {
      const code = err?.code || '';
      console.error('[Firebase Auth Google Popup Error]', {
        code,
        message: err?.message,
        hostname: typeof window !== 'undefined' ? window.location.hostname : '',
        authDomain: firebaseConfigStatus.authDomain,
        projectId: firebaseConfigStatus.projectId,
      });

      // Automatically fall back to redirect only at top-level window (not inside an iframe)
      const isTopLevelWindow =
        typeof window !== 'undefined' && window.self === window.top;
      if (
        isTopLevelWindow &&
        (code === 'auth/popup-blocked' ||
          code === 'auth/operation-not-supported-in-this-environment')
      ) {
        await signInWithRedirect(auth, googleProvider);
        return;
      }

      throw err;
    }
  };

  const signInWithEmail = async (email: string, password: string) => {
    setAuthRedirectError(null);
    try {
      await signInWithEmailAndPassword(auth, email.trim(), password);
      setIsAuthModalOpen(false);
    } catch (err: any) {
      console.error('[Firebase Auth Email Sign-In Error]', {
        code: err?.code,
        message: err?.message,
        hostname: typeof window !== 'undefined' ? window.location.hostname : '',
      });
      throw err;
    }
  };

  const registerWithEmail = async (displayName: string, email: string, password: string) => {
    setAuthRedirectError(null);
    try {
      const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
      if (displayName.trim()) {
        await updateProfile(cred.user, { displayName: displayName.trim() });
      }
      try {
        await sendEmailVerification(cred.user);
      } catch {
        // ignore verification send hiccup
      }
      setIsAuthModalOpen(false);
    } catch (err: any) {
      console.error('[Firebase Auth Email Register Error]', {
        code: err?.code,
        message: err?.message,
        hostname: typeof window !== 'undefined' ? window.location.hostname : '',
      });
      throw err;
    }
  };

  const resendVerificationEmail = async () => {
    if (auth.currentUser && !auth.currentUser.emailVerified) {
      await sendEmailVerification(auth.currentUser);
    }
  };

  const signOutUser = async () => {
    clearAllPrivateState();
    setIsAccountModalOpen(false);
    setIsSubscriptionModalOpen(false);
    await signOut(auth);
  };

  const deleteAccountPermanently = async () => {
    const current = auth.currentUser;
    if (!current) return;
    const uid = current.uid;

    // 1. Delete all Firestore subcollections & user profile first while still authenticated
    await deleteAllUserFirestoreData(uid);

    // 2. Delete Firebase Auth account (handle recent-login requirement smoothly for Google users)
    try {
      await deleteUser(current);
    } catch (err: any) {
      if (err?.code === 'auth/requires-recent-login') {
        const providerId = current.providerData?.[0]?.providerId;
        if (providerId === 'google.com') {
          await reauthenticateWithPopup(current, googleProvider);
          await deleteUser(current);
        } else {
          throw new Error(
            'لحماية حسابك، يرجى تسجيل الخروج ثم تسجيل الدخول مجدداً قبل تأكيد الحذف النهائي.'
          );
        }
      } else {
        throw err;
      }
    }

    clearAllPrivateState();
    setIsAccountModalOpen(false);
    setIsSubscriptionModalOpen(false);
  };

  const checkCanAnalyzeDeed = (): boolean => {
    if (isUnrestrictedAccess || isSubscribed) return true;
    if (remainingTrialAnalyses > 0) return true;
    openSubscriptionModal(
      'استهلكت التجربة المجانية الوحيدة المتاحة في قسم «تحليل صك الحكم». اشترك الآن في الباقة الشهرية (180 ريال / شهرياً) أو الباقة السنوية (460 ريال / سنوياً — توفير 79% مقارنة بالدفع الشهري) للمتابعة دون قيود.'
    );
    return false;
  };

  const checkCanUseSubscriberFeature = (featureLabel: string): boolean => {
    if (isUnrestrictedAccess || isSubscribed) return true;
    openSubscriptionModal(
      `خدمة «${featureLabel}» تتطلب اشتراكاً فعّالاً (التجربة المجانية مقتصرة على تجربة واحدة داخل قسم «تحليل صك الحكم» فقط). اختر الباقة الشهرية (180 ريال / شهرياً) أو الباقة السنوية (460 ريال / سنوياً — توفير 79% مقارنة بالدفع الشهري) لفتح جميع الخدمات والأرشيف الكامل.`
    );
    return false;
  };

  const recordDeedAnalysisUsage = async () => {
    if (isUnrestrictedAccess || isSubscribed) return;
    if (user) {
      markTrialV2Migrated(user.uid);
      const currentCount = profile
        ? Math.max(profile.trialAnalysesUsed ?? 0, userLocalTrialCount, 0)
        : userLocalTrialCount;
      const nextCount = Math.min(100, currentCount + 1);
      setUserLocalTrialCount(nextCount);
      writeUserLocalTrialCount(user.uid, nextCount);

      if (user.emailVerified && profile) {
        try {
          await incrementUserTrialCount(user.uid, currentCount);
        } catch {
          // Per-UID local counter already recorded usage cleanly
        }
      }
      return;
    }
    const next = Math.min(100, guestTrialCount + 1);
    setGuestTrialCount(next);
    writeGuestTrialCount(next);
  };

  const activatePlan = async (planId: 'monthly' | 'annual') => {
    if (!user) {
      closeSubscriptionModal();
      openAuthModal('login');
      throw new Error('يرجى تسجيل الدخول أو إنشاء حساب أولاً لتفعيل اشتراكك وربطه بحسابك الخاص.');
    }
    if (!user.emailVerified) {
      throw new Error(
        'يرجى تفعيل بريدك الإلكتروني من الرابط المرسل إليك أولاً، أو تسجيل الدخول السريع بحساب Google.'
      );
    }

    const plan = SUBSCRIPTION_PLANS[planId];
    let billingChannel: BillingChannel = isGooglePlayTwa ? 'google_play_twa' : 'web_direct';
    let purchaseToken = '';

    // Ready for Google Play Digital Goods API when running inside Google Play TWA bundle
    if (typeof window !== 'undefined' && typeof (window as any).getDigitalGoodsService === 'function') {
      try {
        const service = await (window as any).getDigitalGoodsService(
          'https://play.google.com/billing'
        );
        if (service && typeof service.getDetails === 'function') {
          const details = await service.getDetails([plan.googlePlayProductId]);
          if (Array.isArray(details) && details.length > 0) {
            billingChannel = 'google_play_twa';
            purchaseToken = `gplay_ready_${plan.googlePlayProductId}`;
          }
        }
      } catch {
        // Fallback smoothly to web_direct when Play Billing service isn't bound yet
      }
    }

    await activateOrSwitchUserSubscription({
      userId: user.uid,
      planId,
      billingChannel,
      googlePlayPurchaseToken: purchaseToken,
    });
  };

  const cancelActivePlan = async () => {
    if (!user || !profile) return;
    await cancelUserSubscription(user.uid, profile);
  };

  const saveDeedToArchive = async (
    payload: Omit<ArchivedDeedRecord, 'id' | 'userId' | 'createdAt' | 'updatedAt'>
  ): Promise<string | null> => {
    if (!user || !user.emailVerified || (!isUnrestrictedAccess && !isSubscribed)) return null;
    try {
      return await saveDeedArchiveDoc(user.uid, payload);
    } catch {
      return null;
    }
  };

  const deleteDeedFromArchive = async (deedId: string) => {
    if (!user) return;
    await deleteDeedArchiveDoc(user.uid, deedId);
  };

  const saveMemoToArchive = async (payload: {
    memoTypeId: string;
    memoTitle: string;
    deedNumber: string;
    partyRole: UserPartyRole;
    draftText: string;
  }): Promise<string | null> => {
    if (!user || !user.emailVerified || (!isUnrestrictedAccess && !isSubscribed)) return null;
    try {
      return await saveMemorandumArchiveDoc(user.uid, payload);
    } catch {
      return null;
    }
  };

  const deleteMemoFromArchive = async (memoId: string) => {
    if (!user) return;
    await deleteMemorandumArchiveDoc(user.uid, memoId);
  };

  const saveConsultationToArchive = async (payload: {
    consultationId?: string;
    title: string;
    deedNumber: string;
    partyRole: UserPartyRole;
    lastMessagePreview: string;
    messageCount: number;
    transcriptText: string;
  }): Promise<string | null> => {
    if (!user || !user.emailVerified || (!isUnrestrictedAccess && !isSubscribed)) return null;
    try {
      return await saveConsultationArchiveDoc(user.uid, payload);
    } catch {
      return null;
    }
  };

  const deleteConsultationFromArchive = async (consultationId: string) => {
    if (!user) return;
    await deleteConsultationArchiveDoc(user.uid, consultationId);
  };

  const registerOnSignOutReset = (fn: () => void) => {
    signOutListenersRef.current.add(fn);
    return () => {
      signOutListenersRef.current.delete(fn);
    };
  };

  const value: AuthSubscriptionContextValue = {
    user,
    profile,
    isAuthReady,
    isProfileLoading,
    isSubscribed,
    isEmailUnverified,
    isGooglePlayTwa,
    remainingTrialAnalyses,
    usedTrialAnalyses,
    archivedDeeds,
    archivedMemoranda,
    archivedConsultations,
    isAuthModalOpen,
    authModalInitialMode,
    openAuthModal,
    closeAuthModal,
    isSubscriptionModalOpen,
    subscriptionPromptReason,
    openSubscriptionModal,
    closeSubscriptionModal,
    isAccountModalOpen,
    accountModalTab,
    openAccountModal,
    closeAccountModal,
    authRedirectError,
    clearAuthRedirectError,
    signInWithGoogle,
    signInWithGoogleRedirect,
    signInWithEmail,
    registerWithEmail,
    resendVerificationEmail,
    signOutUser,
    deleteAccountPermanently,
    checkCanAnalyzeDeed,
    checkCanUseSubscriberFeature,
    recordDeedAnalysisUsage,
    activatePlan,
    cancelActivePlan,
    saveDeedToArchive,
    deleteDeedFromArchive,
    saveMemoToArchive,
    deleteMemoFromArchive,
    saveConsultationToArchive,
    deleteConsultationFromArchive,
    registerOnSignOutReset,
  };

  return (
    <AuthSubscriptionContext.Provider value={value}>{children}</AuthSubscriptionContext.Provider>
  );
};

export function useAuthSubscription() {
  const ctx = useContext(AuthSubscriptionContext);
  if (!ctx) {
    throw new Error('useAuthSubscription must be used inside AuthSubscriptionProvider');
  }
  return ctx;
}

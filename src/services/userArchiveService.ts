import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  ArchivedConsultationRecord,
  ArchivedDeedRecord,
  ArchivedMemoRecord,
  BillingChannel,
  SUBSCRIPTION_PLANS,
  UserProfileDoc,
} from '../types/subscription';
import { UserPartyRole } from '../types/legal';

function clampString(val: unknown, maxLen: number): string {
  const s = String(val ?? '').trim();
  return s.length > maxLen ? s.slice(0, maxLen) : s;
}

function createSafeDocId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now()}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

export async function ensureUserProfileDoc(params: {
  userId: string;
  displayName: string;
  email: string;
  authProvider: 'google' | 'email';
}): Promise<UserProfileDoc | null> {
  const path = `users/${params.userId}`;
  const ref = doc(db, 'users', params.userId);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      return snap.data() as UserProfileDoc;
    }

    const newProfile: UserProfileDoc = {
      userId: params.userId,
      displayName: clampString(params.displayName || 'مشترك جديد', 120),
      email: clampString(params.email || '', 160),
      authProvider: params.authProvider,
      subscriptionStatus: 'inactive',
      subscriptionPlan: 'none',
      subscriptionPriceSar: 0,
      billingChannel: 'none',
      googlePlayProductId: '',
      googlePlayPurchaseToken: '',
      subscriptionStartDate: '',
      subscriptionRenewalDate: '',
      autoRenew: false,
      trialAnalysesUsed: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    await setDoc(ref, newProfile);
    return newProfile;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateUserDisplayName(userId: string, displayName: string, email: string) {
  const path = `users/${userId}`;
  try {
    await updateDoc(doc(db, 'users', userId), {
      displayName: clampString(displayName, 120),
      email: clampString(email, 160),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function incrementUserTrialCount(userId: string, currentCount: number) {
  const path = `users/${userId}`;
  const nextCount = Math.min(100, Math.max(0, Math.floor(currentCount) + 1));
  try {
    await updateDoc(doc(db, 'users', userId), {
      trialAnalysesUsed: nextCount,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function resetUserTrialCount(userId: string) {
  const path = `users/${userId}`;
  try {
    await updateDoc(doc(db, 'users', userId), {
      trialAnalysesUsed: 0,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function activateOrSwitchUserSubscription(params: {
  userId: string;
  planId: 'monthly' | 'annual';
  billingChannel: BillingChannel;
  googlePlayPurchaseToken?: string;
}) {
  const plan = SUBSCRIPTION_PLANS[params.planId];
  const now = new Date();
  const renewal = new Date(now.getTime() + plan.durationDays * 24 * 60 * 60 * 1000);
  const path = `users/${params.userId}`;

  try {
    await updateDoc(doc(db, 'users', params.userId), {
      subscriptionStatus: 'active',
      subscriptionPlan: plan.id,
      subscriptionPriceSar: plan.priceSar,
      billingChannel: params.billingChannel,
      googlePlayProductId: clampString(plan.googlePlayProductId, 80),
      googlePlayPurchaseToken: clampString(params.googlePlayPurchaseToken || '', 256),
      subscriptionStartDate: now.toISOString(),
      subscriptionRenewalDate: renewal.toISOString(),
      autoRenew: true,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function cancelUserSubscription(userId: string, existingProfile: UserProfileDoc) {
  const path = `users/${userId}`;
  const normalizedPrice =
    existingProfile.subscriptionPlan === 'monthly'
      ? SUBSCRIPTION_PLANS.monthly.priceSar
      : existingProfile.subscriptionPlan === 'annual'
        ? SUBSCRIPTION_PLANS.annual.priceSar
        : 0;
  try {
    await updateDoc(doc(db, 'users', userId), {
      subscriptionStatus: 'cancelled',
      subscriptionPlan: existingProfile.subscriptionPlan,
      subscriptionPriceSar: normalizedPrice,
      billingChannel: existingProfile.billingChannel,
      googlePlayProductId: clampString(existingProfile.googlePlayProductId, 80),
      googlePlayPurchaseToken: clampString(existingProfile.googlePlayPurchaseToken, 256),
      subscriptionStartDate: clampString(existingProfile.subscriptionStartDate, 40),
      subscriptionRenewalDate: clampString(existingProfile.subscriptionRenewalDate, 40),
      autoRenew: false,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function saveDeedArchiveDoc(
  userId: string,
  payload: Omit<ArchivedDeedRecord, 'id' | 'userId' | 'createdAt' | 'updatedAt'>
): Promise<string> {
  const deedId = createSafeDocId('deed');
  const path = `users/${userId}/deeds/${deedId}`;
  try {
    await setDoc(doc(db, 'users', userId, 'deeds', deedId), {
      userId,
      sourceMode: payload.sourceMode === 'text' ? 'text' : 'file',
      title: clampString(payload.title || 'صك حكم محلّل', 200),
      fileName: clampString(payload.fileName, 200),
      deedNumber: clampString(payload.deedNumber, 80),
      caseNumber: clampString(payload.caseNumber, 80),
      courtName: clampString(payload.courtName, 160),
      hijriDate: clampString(payload.hijriDate, 60),
      plaintiff: clampString(payload.plaintiff, 160),
      defendant: clampString(payload.defendant, 160),
      partyRole: payload.partyRole,
      deadlineStatus: clampString(payload.deadlineStatus, 120),
      isFinalOrExceeded: Boolean(payload.isFinalOrExceeded),
      verbatimVerdict: clampString(payload.verbatimVerdict, 12000),
      summaryText: clampString(payload.summaryText, 30000),
      deedFullText: clampString(payload.deedFullText, 45000),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return deedId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteDeedArchiveDoc(userId: string, deedId: string) {
  const path = `users/${userId}/deeds/${deedId}`;
  try {
    await deleteDoc(doc(db, 'users', userId, 'deeds', deedId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveMemorandumArchiveDoc(
  userId: string,
  payload: {
    memoTypeId: string;
    memoTitle: string;
    deedNumber: string;
    partyRole: UserPartyRole;
    draftText: string;
  }
): Promise<string> {
  const memoId = createSafeDocId('memo');
  const path = `users/${userId}/memoranda/${memoId}`;
  try {
    await setDoc(doc(db, 'users', userId, 'memoranda', memoId), {
      userId,
      memoTypeId: clampString(payload.memoTypeId, 60),
      memoTitle: clampString(payload.memoTitle || 'مذكرة قضائية', 200),
      deedNumber: clampString(payload.deedNumber, 80),
      partyRole: payload.partyRole,
      draftText: clampString(payload.draftText, 60000),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return memoId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteMemorandumArchiveDoc(userId: string, memoId: string) {
  const path = `users/${userId}/memoranda/${memoId}`;
  try {
    await deleteDoc(doc(db, 'users', userId, 'memoranda', memoId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveConsultationArchiveDoc(
  userId: string,
  payload: {
    consultationId?: string;
    title: string;
    deedNumber: string;
    partyRole: UserPartyRole;
    lastMessagePreview: string;
    messageCount: number;
    transcriptText: string;
  }
): Promise<string> {
  const consultationId = payload.consultationId || createSafeDocId('consult');
  const path = `users/${userId}/consultations/${consultationId}`;
  const docRef = doc(db, 'users', userId, 'consultations', consultationId);
  try {
    if (payload.consultationId) {
      const existingSnap = await getDoc(docRef);
      if (existingSnap.exists()) {
        await updateDoc(docRef, {
          title: clampString(payload.title || 'استشارة عدلية', 200),
          partyRole: payload.partyRole,
          lastMessagePreview: clampString(payload.lastMessagePreview, 500),
          messageCount: Math.min(5000, Math.max(0, Math.floor(payload.messageCount))),
          transcriptText: clampString(payload.transcriptText, 60000),
          updatedAt: serverTimestamp(),
        });
        return consultationId;
      }
    }

    await setDoc(docRef, {
      userId,
      title: clampString(payload.title || 'استشارة عدلية', 200),
      deedNumber: clampString(payload.deedNumber, 80),
      partyRole: payload.partyRole,
      lastMessagePreview: clampString(payload.lastMessagePreview, 500),
      messageCount: Math.min(5000, Math.max(0, Math.floor(payload.messageCount))),
      transcriptText: clampString(payload.transcriptText, 60000),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return consultationId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteConsultationArchiveDoc(userId: string, consultationId: string) {
  const path = `users/${userId}/consultations/${consultationId}`;
  try {
    await deleteDoc(doc(db, 'users', userId, 'consultations', consultationId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function buildUserSubcollectionQuery(
  userId: string,
  subcollectionName: 'deeds' | 'memoranda' | 'consultations'
) {
  return query(
    collection(db, 'users', userId, subcollectionName),
    where('userId', '==', userId),
    limit(50)
  );
}

/**
 * Permanently deletes all subcollections (deeds, memoranda, consultations) and
 * the user's profile document from Firestore for Google Play account deletion compliance.
 */
export async function deleteAllUserFirestoreData(userId: string): Promise<void> {
  const subcollections: Array<'deeds' | 'memoranda' | 'consultations'> = [
    'deeds',
    'memoranda',
    'consultations',
  ];

  for (const sub of subcollections) {
    const colPath = `users/${userId}/${sub}`;
    try {
      const q = query(collection(db, 'users', userId, sub), where('userId', '==', userId));
      const snap = await getDocs(q);
      if (!snap.empty) {
        const batch = writeBatch(db);
        snap.docs.forEach((d) => batch.delete(d.ref));
        await batch.commit();
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, colPath);
    }
  }

  const userPath = `users/${userId}`;
  try {
    await deleteDoc(doc(db, 'users', userId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, userPath);
  }
}

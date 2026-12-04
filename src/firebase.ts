import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import appletFirebaseConfig from '../firebase-applet-config.json';

function pickConfigValue(envVal: unknown, jsonVal: unknown): string {
  const fromEnv = typeof envVal === 'string' ? envVal.trim() : '';
  if (fromEnv) return fromEnv;
  return typeof jsonVal === 'string' ? jsonVal.trim() : '';
}

const resolvedFirebaseConfig = {
  apiKey: pickConfigValue(import.meta.env.VITE_FIREBASE_API_KEY, appletFirebaseConfig.apiKey),
  authDomain: pickConfigValue(
    import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
    appletFirebaseConfig.authDomain
  ),
  projectId: pickConfigValue(
    import.meta.env.VITE_FIREBASE_PROJECT_ID,
    appletFirebaseConfig.projectId
  ),
  storageBucket: pickConfigValue(
    import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
    appletFirebaseConfig.storageBucket
  ),
  messagingSenderId: pickConfigValue(
    import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
    appletFirebaseConfig.messagingSenderId
  ),
  appId: pickConfigValue(import.meta.env.VITE_FIREBASE_APP_ID, appletFirebaseConfig.appId),
};

const resolvedFirestoreDatabaseId = pickConfigValue(
  import.meta.env.VITE_FIREBASE_DATABASE_ID,
  appletFirebaseConfig.firestoreDatabaseId
);

const missingRequiredKeys = (['apiKey', 'authDomain', 'projectId', 'appId'] as const).filter(
  (key) => !resolvedFirebaseConfig[key]
);

export const firebaseConfigStatus = {
  isValid: missingRequiredKeys.length === 0,
  missingKeys: missingRequiredKeys,
  projectId: resolvedFirebaseConfig.projectId,
  authDomain: resolvedFirebaseConfig.authDomain,
};

if (!firebaseConfigStatus.isValid) {
  console.error(
    '[Firebase Config Error] Missing required Firebase configuration fields:',
    missingRequiredKeys
  );
}

const app = initializeApp(resolvedFirebaseConfig);
export const db = resolvedFirestoreDatabaseId
  ? getFirestore(app, resolvedFirestoreDatabaseId)
  : getFirestore(app);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();

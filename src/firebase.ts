import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import { doc, getDocFromServer, getFirestore, initializeFirestore } from 'firebase/firestore';
import appletFirebaseConfig from '../firebase-applet-config.json';

function cleanFirstLine(val: unknown): string {
  if (typeof val !== 'string') return '';
  const firstNonEmpty = val
    .replace(/\r/g, '\n')
    .split('\n')
    .map((line) =>
      line
        .replace(/^\s*(?:export\s+)?[A-Za-z0-9_]+\s*=\s*/, '')
        .replace(/[`'"]/g, '')
        .trim()
    )
    .find((line) => line.length > 0 && !line.startsWith('```'));
  return firstNonEmpty || '';
}

function sanitizeFirebaseApiKey(val: unknown): string {
  if (typeof val !== 'string') return '';
  const exact = val.match(/AIza[0-9A-Za-z_-]{20,}/);
  if (exact) return exact[0];
  const line = cleanFirstLine(val);
  return /^[A-Za-z0-9_.-]{16,120}$/.test(line) ? line : '';
}

function sanitizeFirebaseProjectId(val: unknown): string {
  const line = cleanFirstLine(val);
  if (!line) return '';
  const exact = line.match(/^[a-z0-9][a-z0-9-]{3,62}[a-z0-9]$/i);
  if (exact) return exact[0];
  const token = line.match(/[a-z0-9][a-z0-9-]{3,62}[a-z0-9]/i);
  return token ? token[0] : '';
}

function sanitizeFirebaseHost(val: unknown): string {
  const line = cleanFirstLine(val);
  if (!line) return '';
  const exact = line.match(/[a-z0-9-]+(?:\.[a-z0-9-]+)+/i);
  return exact ? exact[0] : '';
}

function sanitizeSenderId(val: unknown): string {
  const line = cleanFirstLine(val);
  if (!line) return '';
  const exact = line.match(/\d{6,20}/);
  return exact ? exact[0] : '';
}

function sanitizeFirebaseAppId(val: unknown): string {
  if (typeof val !== 'string') return '';
  const exact = val.match(/\d+:\d+:(?:web|android|ios):[0-9a-zA-Z]+/);
  return exact ? exact[0] : '';
}

function sanitizeDatabaseId(val: unknown): string {
  const line = cleanFirstLine(val);
  if (!line) return '';
  return /^[a-zA-Z0-9()_-]{1,128}$/.test(line) ? line : '';
}

function pickConfigValue(
  envVal: unknown,
  jsonVal: unknown,
  sanitizer: (v: unknown) => string
): string {
  const fromEnv = sanitizer(envVal);
  if (fromEnv) return fromEnv;
  return sanitizer(jsonVal);
}

const envProjectId = sanitizeFirebaseProjectId(import.meta.env.VITE_FIREBASE_PROJECT_ID);
const envApiKey = sanitizeFirebaseApiKey(import.meta.env.VITE_FIREBASE_API_KEY);
const envAuthDomain = sanitizeFirebaseHost(import.meta.env.VITE_FIREBASE_AUTH_DOMAIN);
const envStorageBucket = sanitizeFirebaseHost(import.meta.env.VITE_FIREBASE_STORAGE_BUCKET);
const envMessagingSenderId = sanitizeSenderId(import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID);
const envAppId = sanitizeFirebaseAppId(import.meta.env.VITE_FIREBASE_APP_ID);
const envDatabaseId = sanitizeDatabaseId(import.meta.env.VITE_FIREBASE_DATABASE_ID);

const defaultFirebaseConfig = {
  apiKey: sanitizeFirebaseApiKey(appletFirebaseConfig.apiKey),
  authDomain: sanitizeFirebaseHost(appletFirebaseConfig.authDomain),
  projectId: sanitizeFirebaseProjectId(appletFirebaseConfig.projectId),
  storageBucket: sanitizeFirebaseHost(appletFirebaseConfig.storageBucket),
  messagingSenderId: sanitizeSenderId(appletFirebaseConfig.messagingSenderId),
  appId: sanitizeFirebaseAppId(appletFirebaseConfig.appId),
};

const hasCompleteCustomProject =
  Boolean(envProjectId) &&
  Boolean(envApiKey) &&
  (envProjectId !== defaultFirebaseConfig.projectId ||
    envApiKey !== defaultFirebaseConfig.apiKey);

const resolvedFirebaseConfig = hasCompleteCustomProject
  ? {
      apiKey: envApiKey,
      authDomain: envAuthDomain || `${envProjectId}.firebaseapp.com`,
      projectId: envProjectId,
      storageBucket: envStorageBucket || `${envProjectId}.firebasestorage.app`,
      messagingSenderId: envMessagingSenderId,
      appId: envAppId || defaultFirebaseConfig.appId,
    }
  : {
      apiKey: pickConfigValue(envApiKey, defaultFirebaseConfig.apiKey, sanitizeFirebaseApiKey),
      authDomain: pickConfigValue(
        envAuthDomain,
        defaultFirebaseConfig.authDomain,
        sanitizeFirebaseHost
      ),
      projectId: pickConfigValue(
        envProjectId,
        defaultFirebaseConfig.projectId,
        sanitizeFirebaseProjectId
      ),
      storageBucket: pickConfigValue(
        envStorageBucket,
        defaultFirebaseConfig.storageBucket,
        sanitizeFirebaseHost
      ),
      messagingSenderId: pickConfigValue(
        envMessagingSenderId,
        defaultFirebaseConfig.messagingSenderId,
        sanitizeSenderId
      ),
      appId: pickConfigValue(envAppId, defaultFirebaseConfig.appId, sanitizeFirebaseAppId),
    };

const isUsingBundledAppletProject =
  resolvedFirebaseConfig.projectId === defaultFirebaseConfig.projectId;

// لا نُمرّر معرّف قاعدة بيانات AI Studio المدمجة إلى مشروع Firebase مخصص مختلف (وإلا ستظهر رسالة client is offline)
const resolvedFirestoreDatabaseId = isUsingBundledAppletProject
  ? envDatabaseId || sanitizeDatabaseId(appletFirebaseConfig.firestoreDatabaseId)
  : envDatabaseId;

const missingRequiredKeys = (['apiKey', 'authDomain', 'projectId', 'appId'] as const).filter(
  (key) => !resolvedFirebaseConfig[key]
);

export const firebaseConfigStatus = {
  isValid: missingRequiredKeys.length === 0,
  missingKeys: missingRequiredKeys,
  projectId: resolvedFirebaseConfig.projectId,
  authDomain: resolvedFirebaseConfig.authDomain,
  databaseId: resolvedFirestoreDatabaseId || '(default)',
  isCustomExternalProject: !isUsingBundledAppletProject,
};

if (!firebaseConfigStatus.isValid) {
  console.error(
    '[Firebase Config Error] Missing required Firebase configuration fields:',
    missingRequiredKeys
  );
}

function createFirestoreInstance(
  firebaseApp: ReturnType<typeof initializeApp>,
  databaseId: string
): ReturnType<typeof getFirestore> {
  try {
    return databaseId
      ? initializeFirestore(
          firebaseApp,
          { experimentalAutoDetectLongPolling: true },
          databaseId
        )
      : initializeFirestore(firebaseApp, { experimentalAutoDetectLongPolling: true });
  } catch {
    return databaseId ? getFirestore(firebaseApp, databaseId) : getFirestore(firebaseApp);
  }
}

let app: ReturnType<typeof initializeApp>;
let activeDb: ReturnType<typeof getFirestore>;
let activeAuth: ReturnType<typeof getAuth>;

try {
  app = initializeApp(resolvedFirebaseConfig);
  activeDb = createFirestoreInstance(app, resolvedFirestoreDatabaseId);
  activeAuth = getAuth(app);
} catch (initError) {
  console.error(
    '[Firebase Init Error] Falling back to bundled applet Firebase config:',
    initError
  );
  app = initializeApp(defaultFirebaseConfig, 'fallback-applet-app');
  const fallbackDbId = sanitizeDatabaseId(appletFirebaseConfig.firestoreDatabaseId);
  activeDb = createFirestoreInstance(app, fallbackDbId);
  activeAuth = getAuth(app);
}

export const db = activeDb;
export const auth = activeAuth;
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
      console.error(
        `Please check your Firebase configuration. (projectId=${firebaseConfigStatus.projectId}, databaseId=${firebaseConfigStatus.databaseId}, customExternal=${firebaseConfigStatus.isCustomExternalProject})`
      );
    }
  }
}

void testConnection();

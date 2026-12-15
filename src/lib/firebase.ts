import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  onAuthStateChanged,
  User,
} from 'firebase/auth';
import {
  getFirestore,
  doc,
  getDocFromServer,
  setDoc,
  updateDoc,
  collection,
  addDoc,
  getDocs,
  query,
  where,
  limit,
  serverTimestamp,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);

// Initialize Firestore explicitly with provisioned database ID
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

// Google Auth Provider with Google Workspace Scopes
export const googleAuthProvider = new GoogleAuthProvider();

// Least-Privilege Scopes for Google Docs, Drive (App Files), Gmail Send, and Google Forms
googleAuthProvider.addScope('https://www.googleapis.com/auth/documents');
googleAuthProvider.addScope('https://www.googleapis.com/auth/drive.file');
googleAuthProvider.addScope('https://www.googleapis.com/auth/gmail.send');
googleAuthProvider.addScope('https://www.googleapis.com/auth/forms.body');
googleAuthProvider.addScope('https://www.googleapis.com/auth/forms.responses.readonly');

// In-memory access token cache (Strict security: Never store in localStorage)
let cachedAccessToken: string | null = null;
let isSigningIn = false;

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

export const initAuth = (
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: () => void
) => {
  return onAuthStateChanged(auth, async (user: User | null) => {
    if (user) {
      if (cachedAccessToken) {
        if (onAuthSuccess) onAuthSuccess(user, cachedAccessToken);
      } else if (!isSigningIn) {
        cachedAccessToken = null;
        if (onAuthFailure) onAuthFailure();
      }
    } else {
      cachedAccessToken = null;
      if (onAuthFailure) onAuthFailure();
    }
  });
};

export async function syncFirebaseUserProfile(user: User): Promise<void> {
  if (!user || !user.email) return;
  const userRef = doc(db, 'users', user.uid);
  try {
    const snap = await getDocFromServer(userRef);
    if (!snap.exists()) {
      await setDoc(userRef, {
        uid: user.uid,
        email: user.email,
        displayName: (user.displayName || '').slice(0, 150),
        photoUrl: (user.photoURL || '').slice(0, 500),
        createdAt: serverTimestamp(),
      });
    } else {
      await updateDoc(userRef, {
        displayName: (user.displayName || '').slice(0, 150),
        photoUrl: (user.photoURL || '').slice(0, 500),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    // Non-blocking: do not break sign-in flow if offline
    console.warn('Firestore user profile sync skipped:', err instanceof Error ? err.message : err);
  }
}

export const googleSignIn = async (): Promise<{ user: User; accessToken: string } | null> => {
  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, googleAuthProvider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    const token = credential?.accessToken;
    if (!token) {
      throw new Error('Failed to retrieve OAuth access token from Google sign-in.');
    }
    cachedAccessToken = token;
    syncFirebaseUserProfile(result.user);
    return { user: result.user, accessToken: token };
  } catch (error: any) {
    console.error('Sign-in error:', error);
    throw error;
  } finally {
    isSigningIn = false;
  }
};

export const getAccessToken = async (): Promise<string | null> => {
  return cachedAccessToken;
};

export const logout = async () => {
  try {
    if (auth.currentUser) {
      await authFetch('/api/auth/revoke-firebase', { method: 'POST' });
    }
  } catch {
    // Proceed cleanly with client sign-out even if offline
  }
  await signOut(auth);
  cachedAccessToken = null;
};

export async function authFetch(input: string, init: RequestInit = {}): Promise<Response> {
  await auth.authStateReady();
  const user = auth.currentUser;
  if (!user) {
    throw new Error('User must be signed in.');
  }
  const idToken = await user.getIdToken();
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${idToken}`);
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  return fetch(input, { ...init, headers });
}

// Firestore connection test probe (startup validation)
export const testFirestoreConnection = async (): Promise<boolean> => {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error: any) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
    if (error?.code === 'permission-denied') return true;
    return false;
  }
};

export interface WorkspaceRecordItem {
  id?: string;
  ownerId: string;
  userEmail: string;
  service: 'docs' | 'drive' | 'gmail' | 'forms';
  title: string;
  resourceId: string;
  url: string;
  createdAt?: any;
}

export async function saveWorkspaceRecordToFirestore(
  record: Omit<WorkspaceRecordItem, 'id' | 'ownerId' | 'userEmail' | 'createdAt'>
): Promise<string | null> {
  const user = auth.currentUser;
  if (!user) return null;

  const path = 'workspace_records';
  try {
    const docRef = await addDoc(collection(db, path), {
      ownerId: user.uid,
      userEmail: user.email || '',
      service: record.service,
      title: record.title.slice(0, 250),
      resourceId: record.resourceId.slice(0, 128),
      url: record.url.slice(0, 500),
      createdAt: serverTimestamp(),
    });
    return docRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function loadWorkspaceRecordsFromFirestore(): Promise<WorkspaceRecordItem[]> {
  const uid = auth.currentUser?.uid;
  if (!uid) return [];

  const path = 'workspace_records';
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', uid),
      limit(25)
    );
    const snap = await getDocs(q);
    const items = snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<WorkspaceRecordItem, 'id'>),
    }));
    return items.sort((a, b) => {
      const aMs = a.createdAt?.toMillis ? a.createdAt.toMillis() : 0;
      const bMs = b.createdAt?.toMillis ? b.createdAt.toMillis() : 0;
      return bMs - aMs;
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

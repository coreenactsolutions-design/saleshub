import { getApps, initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  type User,
} from 'firebase/auth';
import firebaseConfig from '../../../firebase-applet-config.json';

export const SCOPES = [
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/drive.metadata.readonly',
];

const app = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
const auth = getAuth(app);

function createGoogleProvider(loginHint?: string): GoogleAuthProvider {
  const p = new GoogleAuthProvider();
  SCOPES.forEach((scope) => p.addScope(scope));
  const params: Record<string, string> = { prompt: 'select_account consent' };
  const trimmedHint = loginHint?.trim();
  if (trimmedHint && trimmedHint.includes('@')) {
    params.login_hint = trimmedHint;
  }
  p.setCustomParameters(params);
  return p;
}

// Keep Google OAuth access token strictly in JS memory (never localStorage/sessionStorage).
let isSigningIn = false;
let cachedAccessToken: string | null = null;
let cachedUser: User | null = null;

export const initGoogleAuth = (
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: () => void,
) => {
  return onAuthStateChanged(auth, (user: User | null) => {
    if (user) {
      cachedUser = user;
      if (cachedAccessToken) {
        onAuthSuccess?.(user, cachedAccessToken);
      } else if (!isSigningIn) {
        cachedAccessToken = null;
        onAuthFailure?.();
      }
    } else {
      cachedUser = null;
      cachedAccessToken = null;
      onAuthFailure?.();
    }
  });
};

export const googleSignIn = async (options?: {
  loginHint?: string;
  switchAccount?: boolean;
}): Promise<{ user: User; accessToken: string }> => {
  try {
    isSigningIn = true;
    if (options?.switchAccount) {
      cachedAccessToken = null;
      cachedUser = null;
      await auth.signOut().catch(() => undefined);
    }
    const signInProvider = createGoogleProvider(options?.loginHint);
    const result = await signInWithPopup(auth, signInProvider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Could not obtain Google Workspace access token. Please allow requested permissions.');
    }
    cachedAccessToken = credential.accessToken;
    cachedUser = result.user;
    return { user: result.user, accessToken: cachedAccessToken };
  } finally {
    isSigningIn = false;
  }
};

export const getGoogleAccessToken = (): string | null => cachedAccessToken;

export const getGoogleAuthUser = (): User | null => cachedUser;

export const clearGoogleMemoryToken = () => {
  cachedAccessToken = null;
};

export const googleSignOut = async () => {
  cachedAccessToken = null;
  cachedUser = null;
  await auth.signOut().catch(() => undefined);
};

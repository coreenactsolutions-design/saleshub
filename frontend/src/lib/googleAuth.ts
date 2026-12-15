export const SCOPES = [
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/drive.metadata.readonly',
];

const OAUTH_REQUEST_SCOPES = [...SCOPES, 'openid', 'email', 'profile'].join(' ');
const GIS_SCRIPT_URL = 'https://accounts.google.com/gsi/client';

export interface GoogleAuthUser {
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
}

interface GisTokenResponse {
  access_token?: string;
  expires_in?: number;
  scope?: string;
  error?: string;
  error_description?: string;
}

interface GisTokenClient {
  requestAccessToken: (overrideConfig?: { prompt?: string; hint?: string }) => void;
}

interface GisCodeResponse {
  code?: string;
  scope?: string;
  error?: string;
  error_description?: string;
}

interface GisCodeClient {
  requestCode: () => void;
}

interface GoogleAccountsOAuth2 {
  initTokenClient: (config: {
    client_id: string;
    scope: string;
    prompt?: string;
    hint?: string;
    callback: (response: GisTokenResponse) => void;
    error_callback?: (error: { type?: string; message?: string }) => void;
  }) => GisTokenClient;
  initCodeClient?: (config: {
    client_id: string;
    scope: string;
    ux_mode?: 'popup' | 'redirect';
    select_account?: boolean;
    login_hint?: string;
    callback: (response: GisCodeResponse) => void;
    error_callback?: (error: { type?: string; message?: string }) => void;
  }) => GisCodeClient;
  revoke: (token: string, done?: () => void) => void;
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        oauth2?: GoogleAccountsOAuth2;
      };
    };
  }
}

// Keep Google OAuth access token strictly in JS memory (never localStorage/sessionStorage).
let cachedAccessToken: string | null = null;
let cachedTokenExpiresAt = 0;
let cachedUser: GoogleAuthUser | null = null;
let gisScriptPromise: Promise<GoogleAccountsOAuth2> | null = null;

type AuthListener = (user: GoogleAuthUser | null, token: string | null) => void;
const listeners = new Set<AuthListener>();

function notifyListeners() {
  for (const fn of listeners) {
    fn(cachedUser, cachedAccessToken);
  }
}

function loadGoogleIdentityServices(): Promise<GoogleAccountsOAuth2> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Google sign-in is only available in the browser.'));
  }
  if (window.google?.accounts?.oauth2) {
    return Promise.resolve(window.google.accounts.oauth2);
  }
  if (gisScriptPromise) return gisScriptPromise;

  gisScriptPromise = new Promise<GoogleAccountsOAuth2>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${GIS_SCRIPT_URL}"]`);
    if (existing) {
      existing.addEventListener('load', () => {
        if (window.google?.accounts?.oauth2) resolve(window.google.accounts.oauth2);
        else reject(new Error('Google Identity Services loaded without OAuth2 client.'));
      });
      existing.addEventListener('error', () => reject(new Error('Failed to load Google Identity Services script.')));
      return;
    }

    const script = document.createElement('script');
    script.src = GIS_SCRIPT_URL;
    script.async = true;
    script.defer = true;
    script.onload = () => {
      if (window.google?.accounts?.oauth2) {
        resolve(window.google.accounts.oauth2);
      } else {
        gisScriptPromise = null;
        reject(new Error('Google Identity Services failed to initialize.'));
      }
    };
    script.onerror = () => {
      gisScriptPromise = null;
      reject(new Error('Could not load Google Identity Services. Check network access to accounts.google.com.'));
    };
    document.head.appendChild(script);
  });

  return gisScriptPromise;
}

async function fetchGoogleProfile(accessToken: string): Promise<GoogleAuthUser> {
  try {
    const res = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!res.ok) return { email: null, displayName: null, photoURL: null };
    const info = (await res.json()) as { email?: string; name?: string; picture?: string };
    return {
      email: info.email ?? null,
      displayName: info.name ?? info.email ?? null,
      photoURL: info.picture ?? null,
    };
  } catch {
    return { email: null, displayName: null, photoURL: null };
  }
}

export const initGoogleAuth = (
  onAuthSuccess?: (user: GoogleAuthUser, token: string) => void,
  onAuthFailure?: () => void,
) => {
  const listener: AuthListener = (user, token) => {
    if (user && token && Date.now() < cachedTokenExpiresAt) {
      onAuthSuccess?.(user, token);
    } else {
      onAuthFailure?.();
    }
  };
  listeners.add(listener);
  listener(cachedUser, cachedAccessToken);
  return () => {
    listeners.delete(listener);
  };
};

export const googleSignIn = async (options?: {
  clientId?: string | null;
  loginHint?: string;
  switchAccount?: boolean;
}): Promise<{ user: GoogleAuthUser; accessToken: string }> => {
  const clientId =
    options?.clientId?.trim() ||
    (import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined)?.trim() ||
    '';

  if (!clientId) {
    throw new Error(
      'Google OAuth Client ID is not configured. Set GOOGLE_CLIENT_ID (or VITE_GOOGLE_CLIENT_ID) in your deployment environment variables.',
    );
  }

  if (options?.switchAccount) {
    cachedAccessToken = null;
    cachedTokenExpiresAt = 0;
    cachedUser = null;
    notifyListeners();
  }

  const oauth2 = await loadGoogleIdentityServices();

  const tokenResp = await new Promise<GisTokenResponse>((resolve, reject) => {
    const trimmedHint = options?.loginHint?.trim();
    const hint = trimmedHint && trimmedHint.includes('@') ? trimmedHint : undefined;

    const client = oauth2.initTokenClient({
      client_id: clientId,
      scope: OAUTH_REQUEST_SCOPES,
      prompt: 'select_account consent',
      ...(hint ? { hint } : {}),
      callback: (response) => {
        if (response.error) {
          reject(new Error(response.error_description || `Google authorization failed (${response.error}).`));
          return;
        }
        if (!response.access_token) {
          reject(new Error('Could not obtain Google Workspace access token. Please allow the requested permissions.'));
          return;
        }
        resolve(response);
      },
      error_callback: (err) => {
        if (err?.type === 'popup_closed') {
          reject(new Error('Google sign-in popup was closed before completing authorization.'));
          return;
        }
        if (err?.type === 'popup_failed_to_open') {
          reject(new Error('Popup was blocked by the browser. Please allow popups for this site and try again.'));
          return;
        }
        reject(new Error(err?.message || 'Google sign-in could not be completed.'));
      },
    });

    client.requestAccessToken({
      prompt: 'select_account consent',
      ...(hint ? { hint } : {}),
    });
  });

  const token = tokenResp.access_token!;
  const expiresInSec = Math.max(300, Number(tokenResp.expires_in ?? 3500));
  const user = await fetchGoogleProfile(token);

  cachedAccessToken = token;
  cachedTokenExpiresAt = Date.now() + expiresInSec * 1000;
  cachedUser = user;
  notifyListeners();

  return { user, accessToken: token };
};

export const requestGoogleOfflineAuthCode = async (options?: {
  clientId?: string | null;
  loginHint?: string;
  switchAccount?: boolean;
}): Promise<{ code: string }> => {
  const clientId =
    options?.clientId?.trim() ||
    (import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined)?.trim() ||
    '';

  if (!clientId) {
    throw new Error(
      'Google OAuth Client ID is not configured. Set GOOGLE_CLIENT_ID (or VITE_GOOGLE_CLIENT_ID) in your deployment environment variables.',
    );
  }

  const oauth2 = await loadGoogleIdentityServices();
  if (!oauth2.initCodeClient) {
    throw new Error('Google Identity Services code client is unavailable.');
  }

  const trimmedHint = options?.loginHint?.trim();
  const hint = trimmedHint && trimmedHint.includes('@') ? trimmedHint : undefined;

  const code = await new Promise<string>((resolve, reject) => {
    const client = oauth2.initCodeClient!({
      client_id: clientId,
      scope: OAUTH_REQUEST_SCOPES,
      ux_mode: 'popup',
      select_account: Boolean(options?.switchAccount),
      ...(hint ? { login_hint: hint } : {}),
      callback: (response) => {
        if (response.error) {
          reject(new Error(response.error_description || `Google authorization failed (${response.error}).`));
          return;
        }
        if (!response.code) {
          reject(new Error('Could not obtain offline authorization code from Google.'));
          return;
        }
        resolve(response.code);
      },
      error_callback: (err) => {
        if (err?.type === 'popup_closed') {
          reject(new Error('Google sign-in popup was closed before completing authorization.'));
          return;
        }
        if (err?.type === 'popup_failed_to_open') {
          reject(new Error('Popup was blocked by the browser. Please allow popups for this site and try again.'));
          return;
        }
        reject(new Error(err?.message || 'Google offline authorization could not be completed.'));
      },
    });
    client.requestCode();
  });

  return { code };
};

export const getGoogleAccessToken = (): string | null => {
  if (cachedAccessToken && Date.now() >= cachedTokenExpiresAt) {
    cachedAccessToken = null;
    cachedTokenExpiresAt = 0;
  }
  return cachedAccessToken;
};

export const getGoogleAuthUser = (): GoogleAuthUser | null => cachedUser;

export const clearGoogleMemoryToken = () => {
  cachedAccessToken = null;
  cachedTokenExpiresAt = 0;
  notifyListeners();
};

export const googleSignOut = async () => {
  const tokenToRevoke = cachedAccessToken;
  cachedAccessToken = null;
  cachedTokenExpiresAt = 0;
  cachedUser = null;
  notifyListeners();

  if (tokenToRevoke && typeof window !== 'undefined' && window.google?.accounts?.oauth2) {
    await new Promise<void>((resolve) => {
      try {
        window.google!.accounts!.oauth2!.revoke(tokenToRevoke, () => resolve());
      } catch {
        resolve();
      }
    });
  }
};

import {
  DEFAULT_PALETTE_ID,
  normalizePaletteId,
  sanitizePaletteOverrides,
  type PaletteId,
  type PaletteOverrides,
} from '@/lib/themePalettes';

const LEGACY_TOKEN_KEY = 'peoplehub.token';
const LEGACY_SESSION_KEY = 'peoplehub.session.token';
const THEME_KEY = 'peoplehub.theme';
const PALETTE_KEY = 'peoplehub.palette';
const PALETTE_OVERRIDES_KEY = 'peoplehub.palette_overrides';

/**
 * Base URL of the API.
 *
 * By default the SPA calls `/api/v1` on its own origin, which is what the Vite dev
 * proxy and the nginx container both forward to the Express server. Set
 * `VITE_API_URL` (build-time) when the web app is hosted somewhere that does not
 * proxy `/api` — for example `VITE_API_URL=https://api.peoplehub.example/api/v1`.
 */
export const apiBase = (
  (import.meta.env.VITE_API_URL as string | undefined) ?? '/api/v1'
).replace(/\/+$/, '');

// Access tokens are kept strictly in JavaScript memory (never localStorage/sessionStorage).
// Long-lived refresh tokens live exclusively in HttpOnly cookies managed by the backend.
let memoryToken: string | null = null;
let memoryTokenExpiresAt: number | null = null;
let memoryTheme: 'light' | 'dark' = 'light';
let memoryPalette: PaletteId = DEFAULT_PALETTE_ID;
let memoryPaletteOverrides: PaletteOverrides = {};
let authEpoch = 0;

export interface RefreshedSession {
  token: string;
  expiresInSec: number;
  me: any;
}

let unauthorizedHandler: (() => void) | null = null;
let sessionUpdateHandler: ((session: RefreshedSession) => void) | null = null;
let inFlightRefresh: Promise<RefreshedSession | null> | null = null;

function purgeLegacyStorageTokens() {
  try {
    localStorage.removeItem(LEGACY_TOKEN_KEY);
    localStorage.removeItem(LEGACY_SESSION_KEY);
  } catch {
    // Ignore storage restriction errors
  }
  try {
    sessionStorage.removeItem(LEGACY_TOKEN_KEY);
    sessionStorage.removeItem(LEGACY_SESSION_KEY);
  } catch {
    // Ignore storage restriction errors
  }
}

// Immediately scrub any tokens left behind by earlier builds.
purgeLegacyStorageTokens();

export function registerUnauthorizedHandler(handler: (() => void) | null) {
  unauthorizedHandler = handler;
}

export function registerSessionUpdateHandler(handler: ((session: RefreshedSession) => void) | null) {
  sessionUpdateHandler = handler;
}

export function getAuthEpoch(): number {
  return authEpoch;
}

export function bumpAuthEpoch(): number {
  authEpoch += 1;
  return authEpoch;
}

export const tokenStore = {
  get: (): string | null => memoryToken,
  getExpiresAt: (): number | null => memoryTokenExpiresAt,
  set: (t: string, expiresInSec?: number) => {
    memoryToken = t;
    memoryTokenExpiresAt =
      typeof expiresInSec === 'number' && Number.isFinite(expiresInSec) && expiresInSec > 0
        ? Date.now() + expiresInSec * 1000
        : Date.now() + 15 * 60 * 1000;
    purgeLegacyStorageTokens();
  },
  clear: () => {
    memoryToken = null;
    memoryTokenExpiresAt = null;
    purgeLegacyStorageTokens();
  },
};

export const themeStore = {
  get: (): 'light' | 'dark' => {
    try {
      return (localStorage.getItem(THEME_KEY) as 'light' | 'dark') ?? memoryTheme;
    } catch {
      return memoryTheme;
    }
  },
  set: (t: 'light' | 'dark') => {
    memoryTheme = t;
    try {
      localStorage.setItem(THEME_KEY, t);
    } catch {
      // Ignore storage restriction errors
    }
    document.documentElement.setAttribute('data-theme', t);
  },
};

export const paletteStore = {
  get: (): PaletteId => {
    try {
      return normalizePaletteId(localStorage.getItem(PALETTE_KEY) ?? memoryPalette);
    } catch {
      return memoryPalette;
    }
  },
  set: (p: PaletteId) => {
    const next = normalizePaletteId(p);
    memoryPalette = next;
    try {
      localStorage.setItem(PALETTE_KEY, next);
    } catch {
      // Ignore storage restriction errors
    }
    document.documentElement.setAttribute('data-palette', next);
  },
};

export const paletteOverridesStore = {
  get: (): PaletteOverrides => {
    try {
      const raw = localStorage.getItem(PALETTE_OVERRIDES_KEY);
      if (!raw) return memoryPaletteOverrides;
      return sanitizePaletteOverrides(JSON.parse(raw));
    } catch {
      return memoryPaletteOverrides;
    }
  },
  set: (overrides: PaletteOverrides) => {
    const clean = sanitizePaletteOverrides(overrides);
    memoryPaletteOverrides = clean;
    try {
      localStorage.setItem(PALETTE_OVERRIDES_KEY, JSON.stringify(clean));
    } catch {
      // Ignore storage restriction errors
    }
  },
};

export class ApiError extends Error {
  status: number;
  code: string;
  /** true when the API could not be reached or answered with something other than JSON */
  transport: boolean;
  hint?: string;
  constructor(status: number, message: string, code = 'error', transport = false, hint?: string) {
    super(message);
    this.status = status;
    this.code = code;
    this.transport = transport;
    this.hint = hint;
  }
}

type Options = {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  tenantId?: string | null;
  headers?: Record<string, string>;
  raw?: boolean;
  skipAuthRefresh?: boolean;
};

const looksLikeHtml = (body: string) => /^\s*</.test(body);

function unreachable(path: string, body: string, status: number, contentType: string): ApiError {
  const snippet = body.trim().replace(/\s+/g, ' ').slice(0, 120);
  const where = `${apiBase}${path}`;
  const html = looksLikeHtml(body) || contentType.includes('text/html');
  const isGatewayTimeout = status === 502 || status === 503 || status === 504;

  const hint = isGatewayTimeout
    ? 'The Flo360 server is waking up or restarting. Please wait a few seconds and retry.'
    : html || status === 404
      ? `The web app is running, but nothing is serving the API at ${apiBase}. ` +
        'Start the backend (npm run dev:api, or the api service in docker compose) ' +
        'and reload — or set VITE_API_URL if the API lives on another host.'
      : `The request reached ${where} but came back as ${contentType || 'a non-JSON response'} ` +
        'instead of JSON. That usually means the backend is not running, or a proxy is intercepting /api.';

  return new ApiError(
    status || 0,
    isGatewayTimeout
      ? `The Flo360 API is temporarily unavailable (HTTP ${status}).`
      : `The Flo360 API did not respond with JSON (HTTP ${status || 'no response'}).`,
    isGatewayTimeout ? 'service_unavailable' : 'api_unreachable',
    true,
    hint + (!isGatewayTimeout && snippet ? ` Response began: "${snippet}"` : ''),
  );
}

const PUBLIC_ROUTE_PREFIXES = ['/pricing', '/presentation', '/login', '/signup', '/register'];

function isOnPublicRoute(): boolean {
  if (typeof location === 'undefined') return false;
  return PUBLIC_ROUTE_PREFIXES.some(
    (p) => location.pathname === p || location.pathname.startsWith(`${p}/`),
  );
}

function shouldSkipRefreshForPath(path: string, errorCode?: string): boolean {
  if (path.startsWith('/auth/login')) return true;
  if (path.startsWith('/auth/refresh')) return true;
  if (path.startsWith('/auth/logout')) return true;
  if (path.startsWith('/auth/signup')) return true;
  if (path.startsWith('/auth/register-demo')) return true;
  if (path.startsWith('/auth/forgot-password')) return true;
  if (path.startsWith('/auth/reset-password')) return true;
  if (path.startsWith('/auth/activate')) return true;
  if (errorCode && errorCode.startsWith('google_')) return true;
  return false;
}

/**
 * Single-flight session refresh using the backend-managed HttpOnly refresh cookie.
 * Returns the new access token & hydrated `me` payload on success, `null` when
 * genuinely unauthenticated (HTTP 401), or throws a transport `ApiError` on
 * transient network / 502 / 503 / 504 failures so callers don't force logout.
 */
export async function refreshSessionToken(): Promise<RefreshedSession | null> {
  if (inFlightRefresh) return inFlightRefresh;

  const epochAtStart = authEpoch;
  inFlightRefresh = (async (): Promise<RefreshedSession | null> => {
    let res: Response;
    try {
      res = await fetch(`${apiBase}/auth/refresh`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        credentials: 'include',
        cache: 'no-store',
      });
    } catch {
      throw new ApiError(
        0,
        `Cannot reach the Flo360 API at ${apiBase}/auth/refresh.`,
        'network_error',
        true,
      );
    }

    if (res.status === 502 || res.status === 503 || res.status === 504) {
      throw new ApiError(
        res.status,
        `The Flo360 API is temporarily unavailable (HTTP ${res.status}).`,
        'service_unavailable',
        true,
      );
    }

    const contentType = res.headers.get('content-type') ?? '';
    const text = await res.text();

    if (res.status === 401 || res.status === 403) {
      if (authEpoch === epochAtStart) {
        tokenStore.clear();
      }
      return null;
    }

    if (!contentType.includes('application/json')) {
      throw unreachable('/auth/refresh', text, res.status, contentType);
    }

    let payload: any;
    try {
      payload = text ? JSON.parse(text) : {};
    } catch {
      throw unreachable('/auth/refresh', text, res.status, contentType);
    }

    if (!res.ok) {
      throw new ApiError(
        res.status,
        payload?.error?.message ?? `Session refresh failed (HTTP ${res.status})`,
        String(payload?.error?.code ?? 'refresh_failed'),
        res.status >= 500,
      );
    }

    const token: string | undefined = payload?.data?.access_token ?? payload?.data?.token;
    const expiresInSec = Number(payload?.data?.expires_in ?? 900);
    const me = payload?.data?.me ?? null;

    if (!token) {
      return null;
    }

    // Only apply refreshed credentials if no newer login/logout superseded this refresh.
    if (authEpoch === epochAtStart) {
      tokenStore.set(token, expiresInSec);
      const session: RefreshedSession = { token, expiresInSec, me };
      sessionUpdateHandler?.(session);
      return session;
    }

    return { token, expiresInSec, me };
  })().finally(() => {
    inFlightRefresh = null;
  });

  return inFlightRefresh;
}

function handleDefinitiveUnauthorized(path: string, requestEpoch: number) {
  if (requestEpoch !== authEpoch) return;
  tokenStore.clear();
  if (!path.startsWith('/auth/me') && !path.startsWith('/auth/refresh') && !isOnPublicRoute()) {
    unauthorizedHandler?.();
  }
}

async function apiInternal<T = any>(
  path: string,
  opts: Options = {},
  retried = false,
  transientAttempt = 0,
): Promise<T> {
  const requestEpoch = authEpoch;
  const method = opts.method ?? 'GET';
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'XMLHttpRequest',
    ...(opts.headers ?? {}),
  };
  const token = tokenStore.get();
  if (token) headers.Authorization = `Bearer ${token}`;
  if (opts.tenantId) headers['X-Tenant-Id'] = opts.tenantId;

  let res: Response;
  try {
    res = await fetch(`${apiBase}${path}`, {
      method,
      headers,
      credentials: 'include',
      cache: 'no-store',
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
  } catch {
    if (method === 'GET' && transientAttempt < 2) {
      await new Promise((r) => setTimeout(r, 700 * (transientAttempt + 1)));
      return apiInternal<T>(path, opts, retried, transientAttempt + 1);
    }
    throw new ApiError(
      0,
      `Cannot reach the Flo360 API at ${apiBase}${path}. ` +
        'Check that the backend is running and that this origin is allowed to call it.',
      'network_error',
      true,
    );
  }

  if (res.status === 204) return undefined as T;

  if ((res.status === 502 || res.status === 503 || res.status === 504) && method === 'GET' && transientAttempt < 2) {
    await new Promise((r) => setTimeout(r, 800 * (transientAttempt + 1)));
    return apiInternal<T>(path, opts, retried, transientAttempt + 1);
  }

  const contentType = res.headers.get('content-type') ?? '';
  const text = await res.text();

  if (!contentType.includes('application/json')) {
    if (res.status === 401 && !opts.skipAuthRefresh && !shouldSkipRefreshForPath(path)) {
      if (requestEpoch !== authEpoch) {
        throw new ApiError(401, 'Session state changed during request.', 'unauthorized');
      }
      if (!retried) {
        const refreshed = await refreshSessionToken();
        if (refreshed?.token) {
          return apiInternal<T>(path, opts, true, transientAttempt);
        }
      }
      handleDefinitiveUnauthorized(path, requestEpoch);
      throw new ApiError(401, 'Your session has expired. Please sign in again.', 'unauthorized');
    }
    throw unreachable(path, text, res.status, contentType);
  }

  let payload: any;
  try {
    payload = text ? JSON.parse(text) : {};
  } catch {
    throw unreachable(path, text, res.status, contentType);
  }

  const errorCode = String(payload?.error?.code ?? 'error');

  if (res.status === 401 && !opts.skipAuthRefresh && !shouldSkipRefreshForPath(path, errorCode)) {
    if (requestEpoch !== authEpoch) {
      throw new ApiError(
        401,
        payload?.error?.message ?? 'Session state changed during request.',
        errorCode === 'error' ? 'unauthorized' : errorCode,
      );
    }
    if (!retried) {
      const refreshed = await refreshSessionToken();
      if (refreshed?.token) {
        return apiInternal<T>(path, opts, true);
      }
    }
    handleDefinitiveUnauthorized(path, requestEpoch);
    throw new ApiError(
      401,
      payload?.error?.message ?? 'Your session has expired. Please sign in again.',
      errorCode === 'error' ? 'unauthorized' : errorCode,
    );
  }

  if (!res.ok) {
    throw new ApiError(
      res.status,
      payload?.error?.message ?? `Request failed (HTTP ${res.status})`,
      errorCode,
    );
  }
  return payload as T;
}

export async function api<T = any>(path: string, opts: Options = {}): Promise<T> {
  return apiInternal<T>(path, opts, false);
}

/**
 * Authenticated binary/file download helper with the same credentials and
 * single-flight 401 token refresh behavior as `api()`.
 */
export async function apiBlob(
  path: string,
  opts: { method?: 'GET' | 'POST'; headers?: Record<string, string> } = {},
  retried = false,
): Promise<Blob> {
  const requestEpoch = authEpoch;
  const headers: Record<string, string> = {
    'X-Requested-With': 'XMLHttpRequest',
    ...(opts.headers ?? {}),
  };
  const token = tokenStore.get();
  if (token) headers.Authorization = `Bearer ${token}`;

  let res: Response;
  try {
    res = await fetch(`${apiBase}${path}`, {
      method: opts.method ?? 'GET',
      headers,
      credentials: 'include',
      cache: 'no-store',
    });
  } catch {
    throw new ApiError(0, `Cannot reach the Flo360 API at ${apiBase}${path}.`, 'network_error', true);
  }

  if (res.status === 401) {
    if (requestEpoch === authEpoch && !retried) {
      const refreshed = await refreshSessionToken();
      if (refreshed?.token) {
        return apiBlob(path, opts, true);
      }
    }
    handleDefinitiveUnauthorized(path, requestEpoch);
    throw new ApiError(401, 'Your session has expired. Please sign in again.', 'unauthorized');
  }

  if (!res.ok) {
    throw new ApiError(res.status, `Download failed (HTTP ${res.status})`, 'download_failed');
  }

  return res.blob();
}

export interface ApiHealth {
  ok: boolean;
  transient?: boolean;
  message?: string;
  hint?: string;
  status?: number;
}

/** Lightweight probe used by the login screen and the shell banner. */
export async function checkApi(): Promise<ApiHealth> {
  try {
    const res = await fetch(`${apiBase}/health`, {
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      credentials: 'include',
    });
    const contentType = res.headers.get('content-type') ?? '';
    if (!contentType.includes('application/json')) {
      const body = await res.text();
      const err = unreachable('/health', body, res.status, contentType);
      return {
        ok: false,
        transient: res.status === 502 || res.status === 503 || res.status === 504,
        message: err.message,
        hint: err.hint,
        status: res.status,
      };
    }
    const payload = await res.json();
    if (res.ok && payload?.status === 'ok') return { ok: true, status: res.status };
    const statusText = payload?.status ?? payload?.error?.code ?? `HTTP ${res.status}`;
    const detail =
      typeof payload?.error === 'string'
        ? payload.error
        : payload?.error?.message ?? payload?.message ?? payload?.detail;
    return {
      ok: false,
      transient:
        payload?.status === 'starting' ||
        res.status === 502 ||
        res.status === 503 ||
        res.status === 504,
      status: res.status,
      message: detail
        ? `The API at ${apiBase} returned an error: ${detail}`
        : `The API is up at ${apiBase} but reports "${statusText}".`,
      hint: 'The workspace database may still be starting up. Click Retry in a moment.',
    };
  } catch {
    return {
      ok: false,
      transient: true,
      message: `Cannot reach the API at ${apiBase}.`,
      hint: 'The server may still be starting up. Wait a moment and click Retry.',
    };
  }
}

export const qs = (params: Record<string, unknown>) => {
  const search = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v === undefined || v === null || v === '' || v === 'all') return;
    search.set(k, String(v));
  });
  const s = search.toString();
  return s ? `?${s}` : '';
};

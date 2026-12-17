const TOKEN_KEY = 'peoplehub.token';
const THEME_KEY = 'peoplehub.theme';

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

let memoryToken: string | null = null;
let memoryTheme: 'light' | 'dark' = 'light';

let unauthorizedHandler: (() => void) | null = null;

export function registerUnauthorizedHandler(handler: (() => void) | null) {
  unauthorizedHandler = handler;
}

const SESSION_KEY = 'peoplehub.session.token';

export const tokenStore = {
  get: () => {
    if (memoryToken) return memoryToken;
    try {
      const fromLocal = localStorage.getItem(TOKEN_KEY);
      if (fromLocal) {
        memoryToken = fromLocal;
        return fromLocal;
      }
    } catch {
      // Ignore storage restriction errors
    }
    try {
      const fromSession = sessionStorage.getItem(SESSION_KEY);
      if (fromSession) {
        memoryToken = fromSession;
        return fromSession;
      }
    } catch {
      // Ignore storage restriction errors
    }
    return null;
  },
  set: (t: string) => {
    memoryToken = t;
    try {
      localStorage.setItem(TOKEN_KEY, t);
    } catch {
      // Fall back to sessionStorage / in-memory token when storage is restricted
    }
    try {
      sessionStorage.setItem(SESSION_KEY, t);
    } catch {
      // Ignore storage restriction errors
    }
  },
  clear: () => {
    memoryToken = null;
    try {
      localStorage.removeItem(TOKEN_KEY);
    } catch {
      // Ignore storage restriction errors
    }
    try {
      sessionStorage.removeItem(SESSION_KEY);
    } catch {
      // Ignore storage restriction errors
    }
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
};

const looksLikeHtml = (body: string) => /^\s*</.test(body);

function unreachable(path: string, body: string, status: number, contentType: string): ApiError {
  const snippet = body.trim().replace(/\s+/g, ' ').slice(0, 120);
  const where = `${apiBase}${path}`;
  const html = looksLikeHtml(body) || contentType.includes('text/html');

  const hint = html || status === 404
    ? `The web app is running, but nothing is serving the API at ${apiBase}. ` +
      'Start the backend (npm run dev:api, or the api service in docker compose) ' +
      'and reload — or set VITE_API_URL if the API lives on another host.'
    : `The request reached ${where} but came back as ${contentType || 'a non-JSON response'} ` +
      'instead of JSON. That usually means the backend is not running, or a proxy is intercepting /api.';

  return new ApiError(
    status || 0,
    `The Flo360 API did not respond with JSON (HTTP ${status || 'no response'}).`,
    'api_unreachable',
    true,
    hint + (snippet ? ` Response began: "${snippet}"` : ''),
  );
}

export async function api<T = any>(path: string, opts: Options = {}): Promise<T> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json', ...(opts.headers ?? {}) };
  const token = tokenStore.get();
  if (token) headers.Authorization = `Bearer ${token}`;
  if (opts.tenantId) headers['X-Tenant-Id'] = opts.tenantId;

  let res: Response;
  try {
    res = await fetch(`${apiBase}${path}`, {
      method: opts.method ?? 'GET',
      headers,
      credentials: 'include',
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
  } catch {
    throw new ApiError(
      0,
      `Cannot reach the Flo360 API at ${apiBase}${path}. ` +
        'Check that the backend is running and that this origin is allowed to call it.',
      'network_error',
      true,
    );
  }

  if (res.status === 204) return undefined as T;

  const contentType = res.headers.get('content-type') ?? '';
  const text = await res.text();

  if (!contentType.includes('application/json')) {
    if (res.status === 401 && !path.startsWith('/auth/login') && !path.startsWith('/integrations/google')) {
      tokenStore.clear();
      const publicPrefixes = ['/pricing', '/login', '/signup', '/register'];
      const onPublicRoute =
        publicPrefixes.some((p) => location.pathname === p || location.pathname.startsWith(`${p}/`));
      if (!path.startsWith('/auth/me') && !onPublicRoute) {
        if (unauthorizedHandler) {
          unauthorizedHandler();
        } else {
          location.href = '/login';
        }
      }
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
  const isGoogleAuthError = path.startsWith('/integrations/google') || errorCode.startsWith('google_');

  if (res.status === 401 && !path.startsWith('/auth/login') && !isGoogleAuthError) {
    tokenStore.clear();
    const publicPrefixes = ['/pricing', '/login', '/signup', '/register'];
    const onPublicRoute =
      publicPrefixes.some((p) => location.pathname === p || location.pathname.startsWith(`${p}/`));
    if (!path.startsWith('/auth/me') && !onPublicRoute) {
      if (unauthorizedHandler) {
        unauthorizedHandler();
      } else {
        location.href = '/login';
      }
    }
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

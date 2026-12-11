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

export const tokenStore = {
  get: () => localStorage.getItem(TOKEN_KEY),
  set: (t: string) => localStorage.setItem(TOKEN_KEY, t),
  clear: () => localStorage.removeItem(TOKEN_KEY),
};

export const themeStore = {
  get: (): 'light' | 'dark' => (localStorage.getItem(THEME_KEY) as 'light' | 'dark') ?? 'light',
  set: (t: 'light' | 'dark') => {
    localStorage.setItem(THEME_KEY, t);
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
    `The Peoplehub API did not respond with JSON (HTTP ${status || 'no response'}).`,
    'api_unreachable',
    true,
    hint + (snippet ? ` Response began: "${snippet}"` : ''),
  );
}

export async function api<T = any>(path: string, opts: Options = {}): Promise<T> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const token = tokenStore.get();
  if (token) headers.Authorization = `Bearer ${token}`;
  if (opts.tenantId) headers['X-Tenant-Id'] = opts.tenantId;

  let res: Response;
  try {
    res = await fetch(`${apiBase}${path}`, {
      method: opts.method ?? 'GET',
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
  } catch {
    throw new ApiError(
      0,
      `Cannot reach the Peoplehub API at ${apiBase}${path}. ` +
        'Check that the backend is running and that this origin is allowed to call it.',
      'network_error',
      true,
    );
  }

  if (res.status === 401) {
    tokenStore.clear();
    if (!location.pathname.startsWith('/login')) location.href = '/login';
    throw new ApiError(401, 'Your session has expired. Please sign in again.', 'unauthorized');
  }
  if (res.status === 204) return undefined as T;

  const contentType = res.headers.get('content-type') ?? '';
  const text = await res.text();

  if (!contentType.includes('application/json')) {
    throw unreachable(path, text, res.status, contentType);
  }

  let payload: any;
  try {
    payload = text ? JSON.parse(text) : {};
  } catch {
    throw unreachable(path, text, res.status, contentType);
  }

  if (!res.ok) {
    throw new ApiError(
      res.status,
      payload?.error?.message ?? `Request failed (HTTP ${res.status})`,
      payload?.error?.code ?? 'error',
    );
  }
  return payload as T;
}

export interface ApiHealth {
  ok: boolean;
  message?: string;
  hint?: string;
  status?: number;
  /** raw, truncated response body — shown so the cause is visible without devtools */
  response?: string;
}

/** Lightweight probe used by the login screen and the shell banner. */
export async function checkApi(): Promise<ApiHealth> {
  const url = `${apiBase}/health`;
  let res: Response;
  try {
    res = await fetch(url, { headers: { Accept: 'application/json' } });
  } catch {
    return {
      ok: false,
      message: `Cannot reach the API at ${url}.`,
      hint: 'Nothing answered on that address. Start the backend (npm run dev:api, or the api service in docker compose), then retry.',
    };
  }

  const contentType = res.headers.get('content-type') ?? '';
  const body = await res.text();
  const snippet = body.trim().replace(/\s+/g, ' ').slice(0, 160);

  if (!contentType.includes('application/json')) {
    const err = unreachable('/health', body, res.status, contentType);
    return { ok: false, message: err.message, hint: err.hint, status: res.status, response: snippet };
  }

  let payload: any;
  try {
    payload = body ? JSON.parse(body) : {};
  } catch {
    return {
      ok: false,
      status: res.status,
      message: `The API answered ${url} with JSON that could not be parsed.`,
      hint: 'A proxy or host is intercepting /api. Check VITE_API_URL and the nginx/vite proxy config.',
      response: snippet,
    };
  }

  if (res.ok && payload?.status === 'ok') return { ok: true, status: res.status };

  if (payload?.status === 'degraded') {
    return {
      ok: false,
      status: res.status,
      message: 'The API is running, but it cannot reach its database.',
      hint:
        `PostgreSQL is down or DATABASE_URL is wrong${payload?.detail ? ` (${payload.detail})` : ''}. ` +
        'Start the database and run the migration, then retry: ' +
        'docker compose up -d db, npm run db:migrate -w backend, npm run db:seed -w backend.',
      response: snippet,
    };
  }

  // Something answered with JSON, but not our health payload.
  return {
    ok: false,
    status: res.status,
    message: `Something other than the Peoplehub API answered ${url}.`,
    hint:
      'The response is JSON but has no "status" field, so it is not this API. ' +
      'Another service is probably on that port, or a host is serving /api. ' +
      'Check PORT, VITE_API_URL and the proxy target, then confirm with: ' +
      'curl ' + url,
    response: snippet,
  };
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

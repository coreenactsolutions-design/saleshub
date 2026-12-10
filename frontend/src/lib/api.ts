const TOKEN_KEY = 'peoplehub.token';
const THEME_KEY = 'peoplehub.theme';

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
  constructor(status: number, message: string, code = 'error') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

type Options = {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  tenantId?: string | null;
  raw?: boolean;
};

export async function api<T = any>(path: string, opts: Options = {}): Promise<T> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const token = tokenStore.get();
  if (token) headers.Authorization = `Bearer ${token}`;
  if (opts.tenantId) headers['X-Tenant-Id'] = opts.tenantId;

  const res = await fetch(`/api/v1${path}`, {
    method: opts.method ?? 'GET',
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });

  if (res.status === 401) {
    tokenStore.clear();
    if (!location.pathname.startsWith('/login')) location.href = '/login';
    throw new ApiError(401, 'Your session has expired. Please sign in again.', 'unauthorized');
  }
  if (res.status === 204) return undefined as T;

  const text = await res.text();
  const payload = text ? JSON.parse(text) : {};
  if (!res.ok) {
    throw new ApiError(
      res.status,
      payload?.error?.message ?? 'Request failed',
      payload?.error?.code ?? 'error',
    );
  }
  return payload as T;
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

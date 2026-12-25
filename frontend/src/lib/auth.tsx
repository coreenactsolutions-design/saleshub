import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  ApiError,
  api,
  bumpAuthEpoch,
  getAuthEpoch,
  paletteOverridesStore,
  paletteStore,
  refreshSessionToken,
  registerSessionUpdateHandler,
  registerUnauthorizedHandler,
  themeStore,
  tokenStore,
  type RefreshedSession,
} from './api';
import {
  applyPaletteCssVars,
  normalizeHex,
  normalizePaletteId,
  sanitizePaletteOverrides,
  type PaletteId,
  type PaletteOverrides,
  type SwatchRole,
} from './themePalettes';

export interface UserPreferencesState {
  notifications?: {
    channels?: { in_app?: boolean; email?: boolean; whatsapp?: boolean };
    digest_frequency?: 'instant' | 'daily' | 'weekly';
    events?: Record<string, string[]>;
  };
  appearance?: {
    theme?: 'light' | 'dark';
    sidebar_collapsed_default?: boolean;
    dashboard_layout?: 'comfortable' | 'compact';
    dashboard_widgets?: {
      kpis?: boolean;
      ai_recommendations?: boolean;
      priority_tasks?: boolean;
      commitments?: boolean;
      role_pulse?: boolean;
      top_leads_deals?: boolean;
    };
  };
  locale?: {
    language?: string;
    date_format?: string;
    time_format?: '12h' | '24h';
    timezone?: string;
    currency?: string;
  };
  availability?: {
    working_hours_start?: string;
    working_hours_end?: string;
    working_days?: string[];
    ooo_enabled?: boolean;
    ooo_start?: string | null;
    ooo_end?: string | null;
    ooo_message?: string;
    delegate_user_id?: string | null;
    default_calendar_view?: 'day' | 'week' | 'month';
  };
}

export interface SessionUser {
  id: string;
  name: string;
  email: string;
  role_code: string;
  role_name: string;
  is_platform_admin: boolean;
  avatar_url?: string | null;
  avatar_initials?: string | null;
  phone?: string | null;
  mobile?: string | null;
  title?: string | null;
  department?: string | null;
  employee_code?: string | null;
  user_code?: string | null;
  account_status?: string | null;
  must_change_password?: boolean;
  mfa_enabled?: boolean;
  mfa_method?: string;
  preferences?: UserPreferencesState;
}
export interface TenantSummary {
  id: string; code: string; name: string; mode: string; plan: string;
  logo_initials?: string; brand_color?: string; role_name?: string;
}

export interface Me {
  user: SessionUser;
  tenant: TenantSummary & {
    legal_name?: string; gstin?: string; pan?: string; state_code?: string;
    address_line1?: string; city?: string; state?: string; pincode?: string;
    status?: string; trial_ends_on?: string; settings?: Record<string, any>;
  };
  subscription?: { plan: string; modules: string[]; seats: number; seats_used: number; status?: string; renews_on?: string; mrr?: string } | null;
  permissions: string[];
  entitlements: string[];
  unread_notifications: number;
  pending_registrations?: number;
  tenants: TenantSummary[];
}

export interface MfaChallengePayload {
  mfa_required: true;
  mfa_method: string;
  challenge_token: string;
  delivery_email_masked?: string;
  demo_mfa_code?: string;
  user: { id: string; name: string; email: string };
  tenant: TenantSummary;
  tenants: TenantSummary[];
}

export type LoginResult =
  | { mfaRequired: false }
  | ({ mfaRequired: true } & MfaChallengePayload);

export interface SignupInput {
  workspaceName: string;
  fullName: string;
  email: string;
  password: string;
  plan?: 'starter' | 'growth' | 'professional' | 'enterprise';
  billingCycle?: 'annual' | 'monthly';
  gstin?: string;
  stateCode?: string;
}

export type AuthStatus = 'initializing' | 'authenticated' | 'unauthenticated';

interface AuthState {
  me: Me | null;
  status: AuthStatus;
  loading: boolean;
  isAuthenticated: boolean;
  theme: 'light' | 'dark';
  palette: PaletteId;
  paletteOverrides: PaletteOverrides;
  can: (permission: string) => boolean;
  login: (email: string, password: string) => Promise<LoginResult>;
  completeMfaLogin: (challengeToken: string, code: string, tenantId?: string) => Promise<void>;
  signup: (input: SignupInput) => Promise<{ requiresApproval?: boolean; email?: string; company_name?: string }>;
  logout: () => void;
  switchTenant: (tenantId: string) => Promise<void>;
  directLoginTenant: (tenantId: string) => Promise<void>;
  updateAccessToken: (token: string, expiresInSec?: number) => void;
  refresh: () => Promise<void>;
  toggleTheme: () => void;
  applyTheme: (next: 'light' | 'dark') => void;
  applyPalette: (next: PaletteId) => void;
  applyPaletteOverrides: (next: PaletteOverrides) => void;
  setPaletteSwatch: (paletteId: PaletteId, role: SwatchRole, hex: string) => PaletteOverrides;
  resetPaletteColors: (paletteId: PaletteId) => PaletteOverrides;
}

const AuthContext = createContext<AuthState | undefined>(undefined);

export function canWith(permissions: string[], required: string): boolean {
  if (!required) return true;
  if (permissions.includes('*') || permissions.includes(required)) return true;
  const [mod] = required.split(':');
  return permissions.includes(`${mod}:*`);
}

function isTransientAuthError(err: unknown): boolean {
  if (!(err instanceof ApiError)) return false;
  return err.transport || err.status === 0 || err.status === 502 || err.status === 503 || err.status === 504;
}

// Cross-tab event bus (contains ONLY event type + timestamp — never tokens or credentials).
type AuthSyncEventType = 'login' | 'logout' | 'switch_tenant';
const AUTH_CHANNEL_NAME = 'flo360-auth-sync';
const AUTH_STORAGE_PING_KEY = 'flo360.auth.event';

function broadcastAuthEvent(type: AuthSyncEventType, tabId: string) {
  const payload = { type, tabId, ts: Date.now() };
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel(AUTH_CHANNEL_NAME);
      ch.postMessage(payload);
      ch.close();
    }
  } catch {
    // Ignore BroadcastChannel restriction errors
  }
  try {
    localStorage.setItem(AUTH_STORAGE_PING_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage restriction errors
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const locationRef = useRef(location);
  locationRef.current = location;

  const [me, setMe] = useState<Me | null>(null);
  const [status, setStatus] = useState<AuthStatus>('initializing');
  const [theme, setTheme] = useState<'light' | 'dark'>(themeStore.get());
  const [palette, setPalette] = useState<PaletteId>(paletteStore.get());
  const [paletteOverrides, setPaletteOverrides] = useState<PaletteOverrides>(() => paletteOverridesStore.get());
  const tabIdRef = useRef(
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random()}`,
  );
  const refreshTimerRef = useRef<number | null>(null);

  const loading = status === 'initializing';
  const isAuthenticated = status === 'authenticated' && Boolean(me);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  useEffect(() => {
    document.documentElement.setAttribute('data-palette', palette);
    applyPaletteCssVars(palette, theme, paletteOverrides);
  }, [palette, theme, paletteOverrides]);

  const applyTheme = useCallback((next: 'light' | 'dark') => {
    themeStore.set(next);
    setTheme(next);
  }, []);

  const applyPalette = useCallback((next: PaletteId) => {
    const normalized = normalizePaletteId(next);
    paletteStore.set(normalized);
    setPalette(normalized);
  }, []);

  const applyPaletteOverrides = useCallback((next: PaletteOverrides) => {
    const clean = sanitizePaletteOverrides(next);
    paletteOverridesStore.set(clean);
    setPaletteOverrides(clean);
  }, []);

  const setPaletteSwatch = useCallback((paletteId: PaletteId, role: SwatchRole, hex: string): PaletteOverrides => {
    const valid = normalizeHex(hex);
    if (!valid) return paletteOverrides;
    const next: PaletteOverrides = {
      ...paletteOverrides,
      [paletteId]: {
        ...(paletteOverrides[paletteId] ?? {}),
        [role]: valid,
      },
    };
    const clean = sanitizePaletteOverrides(next);
    paletteOverridesStore.set(clean);
    setPaletteOverrides(clean);
    return clean;
  }, [paletteOverrides]);

  const resetPaletteColors = useCallback((paletteId: PaletteId): PaletteOverrides => {
    const next: PaletteOverrides = { ...paletteOverrides };
    delete next[paletteId];
    const clean = sanitizePaletteOverrides(next);
    paletteOverridesStore.set(clean);
    setPaletteOverrides(clean);
    return clean;
  }, [paletteOverrides]);

  const clearScheduledRefresh = useCallback(() => {
    if (refreshTimerRef.current !== null) {
      window.clearTimeout(refreshTimerRef.current);
      refreshTimerRef.current = null;
    }
  }, []);

  const applyUserPreferencesTheme = useCallback((nextMe: Me | null) => {
    const savedTheme = nextMe?.user?.preferences?.appearance?.theme;
    if (savedTheme === 'light' || savedTheme === 'dark') {
      themeStore.set(savedTheme);
      setTheme(savedTheme);
    }
    const tenantPalette = (nextMe?.tenant as any)?.settings?.color_palette;
    if (tenantPalette === 'azure' || tenantPalette === 'midnight' || tenantPalette === 'forest') {
      paletteStore.set(tenantPalette);
      setPalette(tenantPalette);
    }
    const tenantOverrides = (nextMe?.tenant as any)?.settings?.palette_overrides;
    if (tenantOverrides && typeof tenantOverrides === 'object') {
      const clean = sanitizePaletteOverrides(tenantOverrides);
      paletteOverridesStore.set(clean);
      setPaletteOverrides(clean);
    }
  }, []);

  const redirectToLogin = useCallback(() => {
    const loc = locationRef.current;
    const publicPrefixes = ['/pricing', '/presentation', '/login', '/signup', '/register'];
    const onPublic = publicPrefixes.some(
      (p) => loc.pathname === p || loc.pathname.startsWith(`${p}/`),
    );
    if (onPublic) return;
    if (loc.pathname === '/') {
      navigate('/login', { replace: true });
      return;
    }
    const from = `${loc.pathname}${loc.search}${loc.hash}`;
    navigate('/login', { state: { from }, replace: true });
  }, [navigate]);

  const clearAuthState = useCallback(
    (shouldRedirect: boolean) => {
      clearScheduledRefresh();
      tokenStore.clear();
      setMe(null);
      setStatus('unauthenticated');
      queryClient.clear();
      if (shouldRedirect) {
        redirectToLogin();
      }
    },
    [clearScheduledRefresh, queryClient, redirectToLogin],
  );

  const scheduleProactiveRefresh = useCallback(
    (expiresInSec?: number) => {
      clearScheduledRefresh();
      const ttlMs =
        typeof expiresInSec === 'number' && Number.isFinite(expiresInSec) && expiresInSec > 0
          ? expiresInSec * 1000
          : 15 * 60 * 1000;
      // Refresh 60 seconds before expiry (minimum 30s delay to avoid tight loops).
      const delayMs = Math.max(30_000, ttlMs - 60_000);
      refreshTimerRef.current = window.setTimeout(() => {
        if (document.visibilityState === 'visible') {
          void refreshSessionToken()
            .then((refreshed) => {
              if (!refreshed) {
                bumpAuthEpoch();
                clearAuthState(true);
              }
            })
            .catch(() => {
              // Retry again shortly on transient connectivity glitches.
              scheduleProactiveRefresh(120);
            });
        }
      }, delayMs);
    },
    [clearAuthState, clearScheduledRefresh],
  );

  const handleSessionUpdated = useCallback(
    (session: RefreshedSession) => {
      if (session.me) {
        setMe(session.me as Me);
        applyUserPreferencesTheme(session.me as Me);
        setStatus('authenticated');
      }
      scheduleProactiveRefresh(session.expiresInSec);
    },
    [applyUserPreferencesTheme, scheduleProactiveRefresh],
  );

  useEffect(() => {
    registerSessionUpdateHandler(handleSessionUpdated);
    return () => registerSessionUpdateHandler(null);
  }, [handleSessionUpdated]);

  useEffect(() => {
    registerUnauthorizedHandler(() => {
      bumpAuthEpoch();
      clearAuthState(true);
    });
    return () => registerUnauthorizedHandler(null);
  }, [clearAuthState]);

  /**
   * Restores session on application startup using the HttpOnly refresh cookie
   * via `POST /api/v1/auth/refresh`, with bounded retries for transient server restarts.
   */
  const restoreSession = useCallback(async () => {
    const epoch = getAuthEpoch();
    const maxAttempts = 3;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      if (getAuthEpoch() !== epoch) return;
      try {
        const refreshed = await refreshSessionToken();
        if (getAuthEpoch() !== epoch) return;
        if (refreshed?.token) {
          if (refreshed.me) {
            setMe(refreshed.me as Me);
            applyUserPreferencesTheme(refreshed.me as Me);
            setStatus('authenticated');
            scheduleProactiveRefresh(refreshed.expiresInSec);
            return;
          }
          // Fallback if server omitted `me`: fetch it with the freshly issued memory token.
          const meRes = await api<{ data: Me }>('/auth/me');
          if (getAuthEpoch() !== epoch) return;
          setMe(meRes.data);
          applyUserPreferencesTheme(meRes.data);
          setStatus('authenticated');
          scheduleProactiveRefresh(refreshed.expiresInSec);
          return;
        }
        // Definitively unauthenticated (no valid HttpOnly refresh cookie).
        clearScheduledRefresh();
        tokenStore.clear();
        setMe(null);
        setStatus('unauthenticated');
        return;
      } catch (err) {
        if (getAuthEpoch() !== epoch) return;
        if (attempt < maxAttempts - 1 && isTransientAuthError(err)) {
          await new Promise((r) => setTimeout(r, 700 * (attempt + 1)));
          continue;
        }
        if (err instanceof ApiError && err.status === 401) {
          clearScheduledRefresh();
          tokenStore.clear();
          setMe(null);
          setStatus('unauthenticated');
          return;
        }
        // On persistent network failure during startup, preserve any existing auth state
        // or finish initializing cleanly so the user sees the API banner instead of an infinite spinner.
        setMe((prev) => prev ?? null);
        setStatus((prev) => (prev === 'authenticated' ? 'authenticated' : 'unauthenticated'));
        return;
      }
    }
  }, [applyUserPreferencesTheme, clearScheduledRefresh, scheduleProactiveRefresh]);

  /**
   * Public refresh method used by profile/settings pages after updating user or tenant info.
   * Does not flip `status` back to `'initializing'` so active screens never unmount.
   */
  const refresh = useCallback(async () => {
    const epoch = getAuthEpoch();
    try {
      const res = await api<{ data: Me }>('/auth/me');
      if (getAuthEpoch() !== epoch) return;
      setMe(res.data);
      applyUserPreferencesTheme(res.data);
      setStatus('authenticated');
    } catch (err) {
      if (getAuthEpoch() !== epoch) return;
      if (err instanceof ApiError && err.status === 401) {
        bumpAuthEpoch();
        clearAuthState(true);
      }
    }
  }, [applyUserPreferencesTheme, clearAuthState]);

  // Run startup restoration once on mount.
  useEffect(() => {
    void restoreSession();
    return () => clearScheduledRefresh();
  }, [restoreSession, clearScheduledRefresh]);

  // Keep active sessions fresh when returning to a tab or while working without hammering /auth/me.
  const lastAuthSyncRef = useRef<number>(Date.now());
  useEffect(() => {
    if (!isAuthenticated) return;

    const syncOnFocus = () => {
      if (document.visibilityState !== 'visible') return;
      const expiresAt = tokenStore.getExpiresAt();
      if (!tokenStore.get() || !expiresAt || expiresAt - Date.now() < 90_000) {
        lastAuthSyncRef.current = Date.now();
        void refreshSessionToken()
          .then((refreshed) => {
            if (!refreshed) {
              bumpAuthEpoch();
              clearAuthState(true);
            }
          })
          .catch(() => undefined);
      } else if (Date.now() - lastAuthSyncRef.current > 2 * 60_000) {
        lastAuthSyncRef.current = Date.now();
        void refresh();
      }
    };

    window.addEventListener('focus', syncOnFocus);
    document.addEventListener('visibilitychange', syncOnFocus);
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        lastAuthSyncRef.current = Date.now();
        void refresh();
      }
    }, 5 * 60_000);

    return () => {
      window.removeEventListener('focus', syncOnFocus);
      document.removeEventListener('visibilitychange', syncOnFocus);
      window.clearInterval(timer);
    };
  }, [isAuthenticated, refresh, clearAuthState]);

  // Cross-tab synchronization for login, logout, and workspace switching.
  useEffect(() => {
    const handleSyncMessage = (data: { type?: AuthSyncEventType; tabId?: string } | null) => {
      if (!data || !data.type || data.tabId === tabIdRef.current) return;
      if (data.type === 'logout') {
        bumpAuthEpoch();
        clearAuthState(true);
      } else if (data.type === 'login' || data.type === 'switch_tenant') {
        bumpAuthEpoch();
        queryClient.clear();
        void restoreSession();
      }
    };

    let channel: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        channel = new BroadcastChannel(AUTH_CHANNEL_NAME);
        channel.onmessage = (event) => handleSyncMessage(event.data);
      }
    } catch {
      channel = null;
    }

    const onStorage = (event: StorageEvent) => {
      if (event.key !== AUTH_STORAGE_PING_KEY || !event.newValue) return;
      try {
        handleSyncMessage(JSON.parse(event.newValue));
      } catch {
        // Ignore malformed payloads
      }
    };
    window.addEventListener('storage', onStorage);

    return () => {
      channel?.close();
      window.removeEventListener('storage', onStorage);
    };
  }, [clearAuthState, queryClient, restoreSession]);

  const applyAuthenticatedSession = useCallback(
    async (
      token: string,
      expiresInSec: number | undefined,
      preloadedMe: Me | null | undefined,
      eventType: AuthSyncEventType,
    ) => {
      const epoch = bumpAuthEpoch();
      tokenStore.set(token, expiresInSec);
      try {
        const nextMe = preloadedMe ?? (await api<{ data: Me }>('/auth/me')).data;
        if (getAuthEpoch() !== epoch) return;
        queryClient.clear();
        setMe(nextMe);
        applyUserPreferencesTheme(nextMe);
        setStatus('authenticated');
        scheduleProactiveRefresh(expiresInSec);
        broadcastAuthEvent(eventType, tabIdRef.current);
      } catch (err) {
        if (getAuthEpoch() === epoch) {
          clearScheduledRefresh();
          tokenStore.clear();
          setMe(null);
          setStatus('unauthenticated');
        }
        throw err;
      }
    },
    [applyUserPreferencesTheme, clearScheduledRefresh, queryClient, scheduleProactiveRefresh],
  );

  const login = useCallback(
    async (email: string, password: string): Promise<LoginResult> => {
      const res = await api<{
        data: { token?: string; access_token?: string; expires_in?: number; me?: Me | null } & Partial<MfaChallengePayload>;
      }>('/auth/login', {
        method: 'POST',
        body: { email, password },
        skipAuthRefresh: true,
      });
      if (res.data?.mfa_required && res.data?.challenge_token) {
        return {
          mfaRequired: true,
          mfa_required: true,
          mfa_method: 'email',
          challenge_token: res.data.challenge_token,
          delivery_email_masked: res.data.delivery_email_masked,
          demo_mfa_code: res.data.demo_mfa_code,
          user: res.data.user!,
          tenant: res.data.tenant!,
          tenants: res.data.tenants ?? [],
        };
      }
      const nextToken = res.data?.access_token ?? res.data?.token;
      if (nextToken) {
        await applyAuthenticatedSession(nextToken, res.data?.expires_in, res.data?.me, 'login');
      }
      return { mfaRequired: false };
    },
    [applyAuthenticatedSession],
  );

  const completeMfaLogin = useCallback(
    async (challengeToken: string, code: string, tenantId?: string) => {
      const res = await api<{
        data: { token: string; access_token?: string; expires_in?: number; me?: Me | null };
      }>('/auth/login/mfa', {
        method: 'POST',
        body: { challengeToken, code, ...(tenantId ? { tenantId } : {}) },
        skipAuthRefresh: true,
      });
      const nextToken = res.data?.access_token ?? res.data?.token;
      await applyAuthenticatedSession(nextToken, res.data?.expires_in, res.data?.me, 'login');
    },
    [applyAuthenticatedSession],
  );

  const signup = useCallback(
    async (input: SignupInput) => {
      const res = await api<{
        data: {
          token?: string;
          access_token?: string;
          expires_in?: number;
          me?: Me | null;
          requiresApproval?: boolean;
          email?: string;
          company_name?: string;
        };
      }>('/auth/signup', {
        method: 'POST',
        body: input,
        skipAuthRefresh: true,
      });
      const nextToken = res.data?.access_token ?? res.data?.token;
      if (nextToken) {
        await applyAuthenticatedSession(nextToken, res.data?.expires_in, res.data?.me, 'login');
      }
      return res.data;
    },
    [applyAuthenticatedSession],
  );

  const logout = useCallback(() => {
    bumpAuthEpoch();
    clearScheduledRefresh();
    const finishLogout = () => {
      tokenStore.clear();
      setMe(null);
      setStatus('unauthenticated');
      queryClient.clear();
      broadcastAuthEvent('logout', tabIdRef.current);
      navigate('/login', { replace: true });
    };
    void api('/auth/logout', { method: 'POST', skipAuthRefresh: true })
      .catch(() => undefined)
      .finally(finishLogout);
  }, [clearScheduledRefresh, navigate, queryClient]);

  const switchTenant = useCallback(
    async (tenantId: string) => {
      const res = await api<{
        data: { token: string; access_token?: string; expires_in?: number; me?: Me | null };
      }>('/auth/switch-tenant', {
        method: 'POST',
        body: { tenantId },
      });
      const nextToken = res.data?.access_token ?? res.data?.token;
      await applyAuthenticatedSession(nextToken, res.data?.expires_in, res.data?.me, 'switch_tenant');
      navigate('/');
    },
    [applyAuthenticatedSession, navigate],
  );

  const directLoginTenant = useCallback(
    async (tenantId: string) => {
      const res = await api<{
        data: { token: string; access_token?: string; expires_in?: number; me?: Me | null };
      }>(`/admin/tenants/${tenantId}/login`, {
        method: 'POST',
      });
      const nextToken = res.data?.access_token ?? res.data?.token;
      await applyAuthenticatedSession(nextToken, res.data?.expires_in, res.data?.me, 'switch_tenant');
      navigate('/');
    },
    [applyAuthenticatedSession, navigate],
  );

  const updateAccessToken = useCallback(
    (token: string, expiresInSec?: number) => {
      tokenStore.set(token, expiresInSec);
      scheduleProactiveRefresh(expiresInSec);
    },
    [scheduleProactiveRefresh],
  );

  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next = prev === 'light' ? 'dark' : 'light';
      themeStore.set(next);
      return next;
    });
  }, []);

  const value = useMemo<AuthState>(
    () => ({
      me,
      status,
      loading,
      isAuthenticated,
      theme,
      palette,
      paletteOverrides,
      can: (permission: string) => canWith(me?.permissions ?? [], permission),
      login,
      completeMfaLogin,
      signup,
      logout,
      switchTenant,
      directLoginTenant,
      updateAccessToken,
      refresh,
      toggleTheme,
      applyTheme,
      applyPalette,
      applyPaletteOverrides,
      setPaletteSwatch,
      resetPaletteColors,
    }),
    [
      me,
      status,
      loading,
      isAuthenticated,
      theme,
      palette,
      paletteOverrides,
      login,
      completeMfaLogin,
      signup,
      logout,
      switchTenant,
      directLoginTenant,
      updateAccessToken,
      refresh,
      toggleTheme,
      applyTheme,
      applyPalette,
      applyPaletteOverrides,
      setPaletteSwatch,
      resetPaletteColors,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

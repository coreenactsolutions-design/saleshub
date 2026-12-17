import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { ApiError, api, registerUnauthorizedHandler, themeStore, tokenStore } from './api';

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

interface AuthState {
  me: Me | null;
  loading: boolean;
  theme: 'light' | 'dark';
  can: (permission: string) => boolean;
  login: (email: string, password: string) => Promise<LoginResult>;
  completeMfaLogin: (challengeToken: string, code: string, tenantId?: string) => Promise<void>;
  signup: (input: SignupInput) => Promise<{ requiresApproval?: boolean; email?: string; company_name?: string }>;
  logout: () => void;
  switchTenant: (tenantId: string) => Promise<void>;
  directLoginTenant: (tenantId: string) => Promise<void>;
  refresh: () => Promise<void>;
  toggleTheme: () => void;
  applyTheme: (next: 'light' | 'dark') => void;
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

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [me, setMe] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);
  const [theme, setTheme] = useState<'light' | 'dark'>(themeStore.get());
  const authEpochRef = useRef(0);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  const applyTheme = useCallback((next: 'light' | 'dark') => {
    themeStore.set(next);
    setTheme(next);
  }, []);

  const refresh = useCallback(async () => {
    const epoch = authEpochRef.current;
    const maxAttempts = 3;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      if (authEpochRef.current !== epoch) return;
      try {
        const res = await api<{ data: Me }>('/auth/me');
        if (authEpochRef.current !== epoch) return;
        setMe(res.data);
        const savedTheme = res.data?.user?.preferences?.appearance?.theme;
        if (savedTheme === 'light' || savedTheme === 'dark') {
          themeStore.set(savedTheme);
          setTheme(savedTheme);
        }
        setLoading(false);
        return;
      } catch (err: any) {
        if (authEpochRef.current !== epoch) return;
        if (attempt < maxAttempts - 1 && isTransientAuthError(err)) {
          await new Promise((r) => setTimeout(r, 700 * (attempt + 1)));
          continue;
        }
        if (err instanceof ApiError && err.status === 401) {
          tokenStore.clear();
          setMe(null);
        } else if (!isTransientAuthError(err)) {
          setMe(null);
        } else {
          // Keep stored token intact on transient network failure; only drop view if no prior user
          setMe((prev) => prev ?? null);
        }
        setLoading(false);
        return;
      }
    }
  }, []);

  const refreshSilent = useCallback(async () => {
    const epoch = authEpochRef.current;
    try {
      const res = await api<{ data: Me }>('/auth/me');
      if (authEpochRef.current !== epoch) return;
      setMe(res.data);
    } catch (err: any) {
      if (authEpochRef.current !== epoch) return;
      if (err instanceof ApiError && err.status === 401) {
        authEpochRef.current += 1;
        tokenStore.clear();
        setMe(null);
        queryClient.clear();
        navigate('/login', { replace: true });
      }
      // Ignore transient background polling errors.
    }
  }, [navigate, queryClient]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (!me) return;
    const onFocus = () => {
      if (document.visibilityState === 'visible') {
        void refreshSilent();
      }
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void refreshSilent();
      }
    }, 45_000);
    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
      window.clearInterval(timer);
    };
  }, [Boolean(me), refreshSilent]);

  useEffect(() => {
    registerUnauthorizedHandler(() => {
      authEpochRef.current += 1;
      tokenStore.clear();
      setMe(null);
      queryClient.clear();
      navigate('/login', { replace: true });
    });
    return () => registerUnauthorizedHandler(null);
  }, [navigate, queryClient]);

  const loadSessionFromToken = useCallback(async (token: string) => {
    const epoch = ++authEpochRef.current;
    tokenStore.set(token);
    setLoading(true);
    try {
      const meRes = await api<{ data: Me }>('/auth/me');
      if (authEpochRef.current !== epoch) return;
      queryClient.clear();
      setMe(meRes.data);
      const savedTheme = meRes.data?.user?.preferences?.appearance?.theme;
      if (savedTheme === 'light' || savedTheme === 'dark') {
        themeStore.set(savedTheme);
        setTheme(savedTheme);
      }
    } catch (err) {
      if (authEpochRef.current === epoch) {
        tokenStore.clear();
        setMe(null);
      }
      throw err;
    } finally {
      if (authEpochRef.current === epoch) {
        setLoading(false);
      }
    }
  }, [queryClient]);

  const login = useCallback(async (email: string, password: string): Promise<LoginResult> => {
    const res = await api<{ data: ({ token?: string } & Partial<MfaChallengePayload>) }>('/auth/login', {
      method: 'POST',
      body: { email, password },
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
    if (res.data?.token) {
      await loadSessionFromToken(res.data.token);
    }
    return { mfaRequired: false };
  }, [loadSessionFromToken]);

  const completeMfaLogin = useCallback(async (challengeToken: string, code: string, tenantId?: string) => {
    const res = await api<{ data: { token: string } }>('/auth/login/mfa', {
      method: 'POST',
      body: { challengeToken, code, ...(tenantId ? { tenantId } : {}) },
    });
    await loadSessionFromToken(res.data.token);
  }, [loadSessionFromToken]);

  const signup = useCallback(async (input: SignupInput) => {
    const res = await api<{ data: { token?: string; requiresApproval?: boolean; email?: string; company_name?: string } }>('/auth/signup', {
      method: 'POST',
      body: input,
    });
    if (res.data?.token) {
      await loadSessionFromToken(res.data.token);
    }
    return res.data;
  }, [loadSessionFromToken]);

  const logout = useCallback(() => {
    authEpochRef.current += 1;
    const finishLogout = () => {
      tokenStore.clear();
      setMe(null);
      queryClient.clear();
      navigate('/login', { replace: true });
    };
    void api('/auth/logout', { method: 'POST' }).catch(() => undefined).finally(finishLogout);
  }, [navigate, queryClient]);

  const switchTenant = useCallback(async (tenantId: string) => {
    const res = await api<{ data: { token: string } }>('/auth/switch-tenant', {
      method: 'POST',
      body: { tenantId },
    });
    await loadSessionFromToken(res.data.token);
    navigate('/');
  }, [loadSessionFromToken, navigate]);

  const directLoginTenant = useCallback(async (tenantId: string) => {
    const res = await api<{ data: { token: string } }>(`/admin/tenants/${tenantId}/login`, {
      method: 'POST',
    });
    await loadSessionFromToken(res.data.token);
    navigate('/');
  }, [loadSessionFromToken, navigate]);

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
      loading,
      theme,
      can: (permission: string) => canWith(me?.permissions ?? [], permission),
      login,
      completeMfaLogin,
      signup,
      logout,
      switchTenant,
      directLoginTenant,
      refresh,
      toggleTheme,
      applyTheme,
    }),
    [me, loading, theme, login, completeMfaLogin, signup, logout, switchTenant, directLoginTenant, refresh, toggleTheme, applyTheme],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

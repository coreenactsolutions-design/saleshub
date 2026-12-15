import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { api, themeStore, tokenStore } from './api';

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
  demoLogin: (email: string) => Promise<LoginResult>;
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

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [me, setMe] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);
  const [theme, setTheme] = useState<'light' | 'dark'>(themeStore.get());

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  const applyTheme = useCallback((next: 'light' | 'dark') => {
    themeStore.set(next);
    setTheme(next);
  }, []);

  const refresh = useCallback(async () => {
    if (!tokenStore.get()) {
      setMe(null);
      setLoading(false);
      return;
    }
    try {
      const res = await api<{ data: Me }>('/auth/me');
      setMe(res.data);
      const savedTheme = res.data?.user?.preferences?.appearance?.theme;
      if (savedTheme === 'light' || savedTheme === 'dark') {
        themeStore.set(savedTheme);
        setTheme(savedTheme);
      }
    } catch {
      setMe(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const loadSessionFromToken = useCallback(async (token: string) => {
    tokenStore.set(token);
    setLoading(true);
    try {
      const meRes = await api<{ data: Me }>('/auth/me');
      setMe(meRes.data);
      const savedTheme = meRes.data?.user?.preferences?.appearance?.theme;
      if (savedTheme === 'light' || savedTheme === 'dark') {
        themeStore.set(savedTheme);
        setTheme(savedTheme);
      }
    } catch (err) {
      tokenStore.clear();
      setMe(null);
      throw err;
    } finally {
      setLoading(false);
    }
  }, []);

  const login = useCallback(async (email: string, password: string): Promise<LoginResult> => {
    const res = await api<{ data: ({ token: string } & Partial<MfaChallengePayload>) }>('/auth/login', {
      method: 'POST',
      body: { email, password },
    });
    if (res.data?.mfa_required && res.data?.challenge_token) {
      return {
        mfaRequired: true,
        mfa_required: true,
        mfa_method: res.data.mfa_method || 'totp',
        challenge_token: res.data.challenge_token,
        delivery_email_masked: res.data.delivery_email_masked,
        demo_mfa_code: res.data.demo_mfa_code,
        user: res.data.user!,
        tenant: res.data.tenant!,
        tenants: res.data.tenants ?? [],
      };
    }
    await loadSessionFromToken(res.data.token);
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
      tokenStore.set(res.data.token);
      setLoading(true);
      await refresh();
    }
    return res.data;
  }, [refresh]);

  const demoLogin = useCallback(async (email: string): Promise<LoginResult> => {
    const res = await api<{ data: ({ token?: string } & Partial<MfaChallengePayload>) }>('/auth/demo-login', {
      method: 'POST',
      body: { email },
    });
    if (res.data?.mfa_required && res.data?.challenge_token) {
      return {
        mfaRequired: true,
        mfa_required: true,
        mfa_method: res.data.mfa_method || 'totp',
        challenge_token: res.data.challenge_token,
        delivery_email_masked: res.data.delivery_email_masked,
        demo_mfa_code: res.data.demo_mfa_code,
        user: res.data.user!,
        tenant: res.data.tenant!,
        tenants: res.data.tenants ?? [],
      };
    }
    if (!res.data?.token) {
      throw new Error('Authentication did not return a session token');
    }
    await loadSessionFromToken(res.data.token);
    return { mfaRequired: false };
  }, [loadSessionFromToken]);

  const logout = useCallback(() => {
    const finishLogout = () => {
      tokenStore.clear();
      setMe(null);
      queryClient.clear();
      navigate('/login', { replace: true });
    };
    const currentToken = tokenStore.get();
    if (currentToken) {
      void api('/auth/logout', { method: 'POST' }).catch(() => undefined).finally(finishLogout);
    } else {
      finishLogout();
    }
  }, [navigate, queryClient]);

  const switchTenant = useCallback(async (tenantId: string) => {
    const res = await api<{ data: { token: string } }>('/auth/switch-tenant', {
      method: 'POST',
      body: { tenantId },
    });
    tokenStore.set(res.data.token);
    queryClient.clear();
    await refresh();
    navigate('/');
  }, [navigate, queryClient, refresh]);

  const directLoginTenant = useCallback(async (tenantId: string) => {
    const res = await api<{ data: { token: string } }>(`/admin/tenants/${tenantId}/login`, {
      method: 'POST',
    });
    tokenStore.set(res.data.token);
    queryClient.clear();
    await refresh();
    navigate('/');
  }, [navigate, queryClient, refresh]);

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
      demoLogin,
      logout,
      switchTenant,
      directLoginTenant,
      refresh,
      toggleTheme,
      applyTheme,
    }),
    [me, loading, theme, login, completeMfaLogin, signup, demoLogin, logout, switchTenant, directLoginTenant, refresh, toggleTheme, applyTheme],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

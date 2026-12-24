import { useCallback, useEffect, useState } from 'react';
import { LogOut, Plus, RefreshCw } from 'lucide-react';
import { apiBase } from '@/lib/api';
import { fmtDate, inr, titleCase } from '@/lib/format';

/**
 * Standalone customer portal. Customers sign in with the portal credentials created by their
 * account manager (POST /api/v1/portal/accounts/:id/users) and only ever see their own account.
 * This page never uses the staff session — it talks to /portal-auth/* with its own bearer token.
 */

interface PortalMe {
  user: { id: string; name: string; email: string };
  account: { id: string; name: string };
  tenant: { name: string; legal_name: string | null; brand_color: string | null; logo_initials: string | null };
}

interface PortalAccount {
  account: { id: string; legal_name: string; code: string };
  invoices: any[];
  quotations: any[];
  tickets: any[];
  projects: any[];
  contracts: any[];
  contacts: any[];
  documents: any[];
}

const TOKEN_KEY = 'peoplehub.portal.token';

async function portalFetch<T>(path: string, token: string | null, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${apiBase}/portal-auth${path}`, {
    ...init,
    headers: {
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init.headers ?? {}),
    },
  });
  const text = await res.text();
  let parsed: any = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = null;
  }
  if (!res.ok) {
    throw new Error(parsed?.error?.message ?? 'Something went wrong. Please try again.');
  }
  return parsed?.data as T;
}

export default function PortalLogin() {
  const [token, setToken] = useState<string | null>(() => {
    try {
      return sessionStorage.getItem(TOKEN_KEY);
    } catch {
      return null;
    }
  });
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [me, setMe] = useState<PortalMe | null>(null);
  const [data, setData] = useState<PortalAccount | null>(null);
  const [loading, setLoading] = useState(false);

  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [ticketBusy, setTicketBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const clearSession = useCallback(() => {
    try {
      sessionStorage.removeItem(TOKEN_KEY);
    } catch {
      /* ignore */
    }
    setToken(null);
    setMe(null);
    setData(null);
  }, []);

  const load = useCallback(async (activeToken: string) => {
    setLoading(true);
    setError(null);
    try {
      const profile = await portalFetch<PortalMe>('/me', activeToken);
      const account = await portalFetch<PortalAccount>('/me/account', activeToken);
      setMe(profile);
      setData(account);
    } catch (err: any) {
      setError(err?.message ?? 'Could not load your account.');
      clearSession();
    } finally {
      setLoading(false);
    }
  }, [clearSession]);

  useEffect(() => {
    if (token) void load(token);
  }, [token, load]);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const result = await portalFetch<{ token: string }>('/login', null, {
        method: 'POST',
        body: JSON.stringify({ email: email.trim(), password }),
      });
      try {
        sessionStorage.setItem(TOKEN_KEY, result.token);
      } catch {
        /* ignore */
      }
      setPassword('');
      setToken(result.token);
    } catch (err: any) {
      setError(err?.message ?? 'Sign-in failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleLogout() {
    if (token) {
      await portalFetch('/logout', token, { method: 'POST' }).catch(() => undefined);
    }
    clearSession();
  }

  async function raiseTicket(e: React.FormEvent) {
    e.preventDefault();
    if (!token || !subject.trim()) return;
    setTicketBusy(true);
    setNotice(null);
    setError(null);
    try {
      await portalFetch('/me/tickets', token, {
        method: 'POST',
        body: JSON.stringify({ subject: subject.trim(), description }),
      });
      setSubject('');
      setDescription('');
      setNotice('Request submitted to the support desk.');
      await load(token);
    } catch (err: any) {
      setError(err?.message ?? 'Could not submit the request.');
    } finally {
      setTicketBusy(false);
    }
  }

  const brand = me?.tenant.brand_color || '#4f46e5';

  return (
    <div className="min-h-screen w-full p-4 sm:p-10" style={{ background: 'var(--surface-2)', color: 'var(--ink)' }}>
      <div className="mx-auto w-full max-w-5xl">
        <div className="flex items-center justify-between gap-3 mb-6">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className="h-9 w-9 rounded-lg grid place-items-center text-white text-[13px] font-semibold shrink-0"
              style={{ background: brand }}
            >
              {(me?.tenant.logo_initials || me?.tenant.name || 'P').slice(0, 2).toUpperCase()}
            </div>
            <div className="min-w-0">
              <div className="text-[15px] font-semibold truncate">{me?.tenant.legal_name || me?.tenant.name || 'Customer portal'}</div>
              <div className="text-[12px] muted truncate">
                {me ? 'Customer portal' : 'Sign in to view invoices, tickets and projects'}
              </div>
            </div>
          </div>
          {me ? (
            <div className="flex items-center gap-2">
              <span className="text-[12px] muted hidden sm:inline">{me.user.name} · {me.account.name}</span>
              <button type="button" className="btn" onClick={() => token && void load(token)} disabled={loading}>
                <RefreshCw size={14} /> Refresh
              </button>
              <button type="button" className="btn" onClick={() => void handleLogout()}>
                <LogOut size={14} /> Sign out
              </button>
            </div>
          ) : null}
        </div>

        {!me ? (
          <form className="card card-pad max-w-md mx-auto" onSubmit={handleLogin}>
            <h1 className="text-[20px] font-semibold mb-1">Sign in to your portal</h1>
            <p className="text-[12.5px] muted mb-4">Use the portal credentials shared by your account manager.</p>
            <div className="space-y-3">
              <div>
                <label className="label" htmlFor="portal-email">Email</label>
                <input
                  id="portal-email"
                  className="input"
                  type="email"
                  autoComplete="username"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
              </div>
              <div>
                <label className="label" htmlFor="portal-password">Password</label>
                <input
                  id="portal-password"
                  className="input"
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
              </div>
              {error ? <div className="text-[12.5px]" style={{ color: 'var(--danger, #dc2626)' }}>{error}</div> : null}
              <button type="submit" className="btn btn-primary w-full justify-center" disabled={busy}>
                {busy ? 'Signing in…' : 'Sign in'}
              </button>
            </div>
          </form>
        ) : loading && !data ? (
          <div className="card card-pad">Loading your account…</div>
        ) : data ? (
          <div className="space-y-4">
            {error ? <div className="card card-pad text-[12.5px]" style={{ color: 'var(--danger, #dc2626)' }}>{error}</div> : null}
            {notice ? <div className="card card-pad text-[12.5px]">{notice}</div> : null}

            <div className="card card-pad">
              <div className="text-[16px] font-semibold">{data.account.legal_name}</div>
              <div className="text-[12px] muted">Account {data.account.code}</div>
            </div>

            <div className="card card-pad">
              <h2 className="text-[14px] font-semibold mb-3">Invoices</h2>
              {data.invoices.length === 0 ? (
                <div className="text-[12.5px] muted">No invoices yet.</div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-[12.5px]">
                    <thead>
                      <tr className="text-left muted">
                        <th className="py-1.5 pr-3">Invoice</th>
                        <th className="py-1.5 pr-3">Date</th>
                        <th className="py-1.5 pr-3">Due</th>
                        <th className="py-1.5 pr-3 text-right">Total</th>
                        <th className="py-1.5 pr-3 text-right">Balance</th>
                        <th className="py-1.5">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.invoices.map((inv) => (
                        <tr key={inv.id} style={{ borderTop: '1px solid var(--line)' }}>
                          <td className="py-1.5 pr-3 font-medium">{inv.code}</td>
                          <td className="py-1.5 pr-3">{fmtDate(inv.invoice_date)}</td>
                          <td className="py-1.5 pr-3">{fmtDate(inv.due_date)}</td>
                          <td className="py-1.5 pr-3 text-right">{inr(inv.total)}</td>
                          <td className="py-1.5 pr-3 text-right">{inr(inv.balance)}</td>
                          <td className="py-1.5">{titleCase(inv.status)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="card card-pad">
                <h2 className="text-[14px] font-semibold mb-3">Support tickets</h2>
                {data.tickets.length === 0 ? (
                  <div className="text-[12.5px] muted mb-3">No tickets yet.</div>
                ) : (
                  <ul className="space-y-2 mb-4">
                    {data.tickets.map((t) => (
                      <li key={t.id} className="flex items-center justify-between gap-3 text-[12.5px]">
                        <span className="min-w-0 truncate">
                          <span className="font-medium">{t.code}</span> · {t.subject}
                        </span>
                        <span className="muted shrink-0">{titleCase(t.status)}</span>
                      </li>
                    ))}
                  </ul>
                )}
                <form className="space-y-2" onSubmit={raiseTicket}>
                  <div className="text-[12.5px] font-medium">Raise a request</div>
                  <input
                    className="input"
                    placeholder="Subject"
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    maxLength={200}
                    required
                  />
                  <textarea
                    className="input"
                    rows={3}
                    placeholder="Describe the issue (optional)"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                  />
                  <button type="submit" className="btn btn-primary" disabled={ticketBusy || !subject.trim()}>
                    <Plus size={14} /> {ticketBusy ? 'Submitting…' : 'Submit request'}
                  </button>
                </form>
              </div>

              <div className="card card-pad">
                <h2 className="text-[14px] font-semibold mb-3">Projects</h2>
                {data.projects.length === 0 ? (
                  <div className="text-[12.5px] muted">No projects yet.</div>
                ) : (
                  <ul className="space-y-2">
                    {data.projects.map((p) => (
                      <li key={p.id} className="flex items-center justify-between gap-3 text-[12.5px]">
                        <span className="min-w-0 truncate">
                          <span className="font-medium">{p.code}</span> · {p.name}
                        </span>
                        <span className="muted shrink-0">{titleCase(p.status)}</span>
                      </li>
                    ))}
                  </ul>
                )}

                <h2 className="text-[14px] font-semibold mt-5 mb-3">Contracts</h2>
                {data.contracts.length === 0 ? (
                  <div className="text-[12.5px] muted">No contracts yet.</div>
                ) : (
                  <ul className="space-y-2">
                    {data.contracts.map((c) => (
                      <li key={c.id} className="flex items-center justify-between gap-3 text-[12.5px]">
                        <span className="min-w-0 truncate">
                          <span className="font-medium">{c.code}</span> · {titleCase(c.type || '')}
                        </span>
                        <span className="muted shrink-0">{fmtDate(c.end_on)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </div>
        ) : (
          <div className="card card-pad">Loading your account…</div>
        )}
      </div>
    </div>
  );
}

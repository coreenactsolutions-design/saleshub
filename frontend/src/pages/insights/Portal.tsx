import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Globe, Plus } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { Badge, Modal, Spinner, useToast } from '@/components/ui/Primitives';
import { CompanyLogoMark, resolveBrandColor, resolveCompanyLogoUrl } from '@/components/ui/CompanyBrand';
import { fmtDate, inr, titleCase } from '@/lib/format';

export default function Portal() {
  const { me } = useAuth();
  const { push } = useToast();
  const qc = useQueryClient();
  const [accountId, setAccountId] = useState<string | null>(null);
  const [ticketOpen, setTicketOpen] = useState(false);
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [portalUserOpen, setPortalUserOpen] = useState(false);
  const [puName, setPuName] = useState('');
  const [puEmail, setPuEmail] = useState('');
  const [puPassword, setPuPassword] = useState('');

  const accounts = useQuery({ queryKey: ['portal-accounts'], queryFn: () => api<{ data: any[] }>('/portal/accounts') });
  const rows = accounts.data?.data ?? [];
  const effectiveAccountId = accountId ?? rows[0]?.id ?? null;

  const detail = useQuery({
    queryKey: ['portal', effectiveAccountId],
    enabled: Boolean(effectiveAccountId),
    queryFn: () => api<{ data: any }>(`/portal/${effectiveAccountId}`),
  });

  const portalUsers = useQuery({
    queryKey: ['portal-users', effectiveAccountId],
    enabled: Boolean(effectiveAccountId),
    queryFn: () => api<{ data: any[] }>(`/portal/accounts/${effectiveAccountId}/users`),
  });
  const portalUserRows = portalUsers.data?.data ?? [];

  const createPortalUser = useMutation({
    mutationFn: () =>
      api<{ data: any }>(`/portal/accounts/${effectiveAccountId}/users`, {
        method: 'POST',
        body: { name: puName, email: puEmail, ...(puPassword ? { password: puPassword } : {}) },
      }),
    onSuccess: (res: any) => {
      qc.invalidateQueries({ queryKey: ['portal-users', effectiveAccountId] });
      setPortalUserOpen(false);
      setPuName('');
      setPuEmail('');
      setPuPassword('');
      const pw = res?.data?.initial_password;
      push(pw ? `Portal login created. Temporary password: ${pw}` : 'Portal login created');
    },
    onError: (e: any) => push(e.message, 'error'),
  });

  const setPortalUserStatus = useMutation({
    mutationFn: ({ id, status }: { id: string; status: 'active' | 'disabled' }) =>
      api(`/portal/accounts/${effectiveAccountId}/users/${id}`, { method: 'PATCH', body: { status } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['portal-users', effectiveAccountId] });
      push('Portal login updated');
    },
    onError: (e: any) => push(e.message, 'error'),
  });

  const raise = useMutation({
    mutationFn: () => api(`/portal/${effectiveAccountId}/tickets`, { method: 'POST', body: { subject, description } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['portal', effectiveAccountId] });
      setTicketOpen(false);
      setSubject('');
      setDescription('');
      push('Request submitted to the support desk');
    },
    onError: (e: any) => push(e.message, 'error'),
  });

  if (accounts.isLoading) return <Spinner />;
  const d = detail.data?.data;
  const tenant = me?.tenant;
  const tenantSettings = (tenant?.settings && typeof tenant.settings === 'object' ? tenant.settings : {}) as Record<string, any>;
  const brandColor = resolveBrandColor(tenant?.brand_color);
  const providerName = tenant?.legal_name || tenant?.name || 'Workspace';

  return (
    <div>
      <div className="page-head">
        <div>
          <h1 className="page-title">Customer portal</h1>
          <p className="page-sub">Exactly what your customer sees — invoices, tickets, projects and documents.</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap w-full sm:w-auto">
          <Globe size={15} className="shrink-0" style={{ color: 'var(--ink-muted)' }} />
          <select className="select w-full sm:w-auto max-w-full" value={effectiveAccountId ?? ''} onChange={(e) => setAccountId(e.target.value)}>
            {rows.map((a) => <option key={a.id} value={a.id}>{a.legal_name}</option>)}
          </select>
        </div>
      </div>

      {!d ? <Spinner /> : (
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_340px] gap-3.5 items-start">
          <div className="space-y-4 min-w-0">
            <div className="card overflow-hidden">
              <div style={{ height: 4, background: brandColor }} />
              <div className="card-pad">
                <div className="flex items-center justify-between gap-3 flex-wrap pb-4 mb-4" style={{ borderBottom: '1px solid var(--line)' }}>
                  <div className="flex items-center gap-3 min-w-0">
                    <CompanyLogoMark
                      logoUrl={resolveCompanyLogoUrl(tenantSettings)}
                      name={providerName}
                      initials={tenant?.logo_initials}
                      brandColor={brandColor}
                      height={30}
                    />
                    <div className="min-w-0">
                      <div className="text-[12.5px] font-semibold truncate">{providerName}</div>
                      <div className="text-[11px] muted truncate">
                        {tenantSettings.invoice_tagline || 'Client service & billing portal'}
                      </div>
                    </div>
                  </div>
                  <Badge value={d.account.status} />
                </div>
                <div className="flex items-start justify-between gap-4 flex-wrap">
                  <div>
                    <div className="text-[11px] uppercase tracking-wider muted">Welcome back</div>
                    <div className="text-[20px] font-semibold mt-1">{d.account.legal_name}</div>
                    <div className="text-[12.5px] muted">{d.account.city ?? ''} · customer since {fmtDate(d.account.created_at)}</div>
                  </div>
                </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mt-5">
                <div>
                  <div className="kpi-label">Outstanding</div>
                  <div className="kpi-value mono" style={{ fontSize: 20 }}>
                    {inr(d.invoices.reduce((s: number, i: any) => s + Number(i.balance), 0))}
                  </div>
                </div>
                <div>
                  <div className="kpi-label">Open tickets</div>
                  <div className="kpi-value mono" style={{ fontSize: 20 }}>
                    {d.tickets.filter((t: any) => !['resolved', 'closed'].includes(t.status)).length}
                  </div>
                </div>
                <div>
                  <div className="kpi-label">Active projects</div>
                  <div className="kpi-value mono" style={{ fontSize: 20 }}>
                    {d.projects.filter((p: any) => p.status !== 'completed').length}
                  </div>
                </div>
              </div>
              </div>
            </div>

            <div className="card">
              <div className="px-4 py-3 flex items-center justify-between" style={{ borderBottom: '1px solid var(--line)' }}>
                <div className="text-[13.5px] font-semibold">Invoices</div>
                <span className="text-[12px] muted">{d.invoices.length} documents</span>
              </div>
              <div className="table-wrap">
                <table className="data">
                  <thead><tr><th>Document</th><th>Date</th><th>Due</th><th className="text-right">Total</th><th className="text-right">Balance</th><th>Status</th></tr></thead>
                  <tbody>
                    {d.invoices.map((i: any) => (
                      <tr key={i.id} style={{ cursor: 'default' }}>
                        <td className="mono cell-strong">{i.code}</td>
                        <td className="muted">{fmtDate(i.invoice_date)}</td>
                        <td className="muted">{fmtDate(i.due_date)}</td>
                        <td className="num">{inr(i.total)}</td>
                        <td className="num">{inr(i.balance)}</td>
                        <td><Badge value={i.status} /></td>
                      </tr>
                    ))}
                    {!d.invoices.length ? <tr><td colSpan={6} className="text-center muted py-6">No invoices yet.</td></tr> : null}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="card">
              <div className="px-4 py-3 flex items-center justify-between" style={{ borderBottom: '1px solid var(--line)' }}>
                <div className="text-[13.5px] font-semibold">Support requests</div>
                <button className="btn btn-sm" onClick={() => setTicketOpen(true)}><Plus size={13} /> Raise request</button>
              </div>
              <div className="p-4 space-y-2">
                {d.tickets.map((t: any) => (
                  <div key={t.id} className="flex items-center gap-3 py-2" style={{ borderBottom: '1px solid var(--line)' }}>
                    <div className="min-w-0 flex-1">
                      <div className="text-[12.8px] font-medium truncate">{t.subject}</div>
                      <div className="text-[11px] muted mono">{t.code} · raised {fmtDate(t.created_at)}</div>
                    </div>
                    <Badge value={t.priority} />
                    <Badge value={t.status} />
                  </div>
                ))}
                {!d.tickets.length ? <div className="text-[13px] muted py-4 text-center">No support requests.</div> : null}
              </div>
            </div>
          </div>

          <div className="space-y-4">
            <div className="card card-pad">
              <div className="flex items-center justify-between gap-2 mb-3">
                <div className="text-[13px] font-semibold">Portal logins</div>
                <button className="btn btn-sm" onClick={() => setPortalUserOpen(true)}><Plus size={13} /> Add login</button>
              </div>
              {portalUserRows.map((pu: any) => (
                <div key={pu.id} className="py-2" style={{ borderBottom: '1px solid var(--line)' }}>
                  <div className="text-[12.8px] font-medium truncate">{pu.name}</div>
                  <div className="text-[11px] muted truncate">{pu.email}</div>
                  <div className="flex items-center gap-2 mt-1.5">
                    <Badge value={pu.status} />
                    <button
                      className="btn btn-sm ml-auto"
                      disabled={setPortalUserStatus.isPending}
                      onClick={() => setPortalUserStatus.mutate({ id: pu.id, status: pu.status === 'active' ? 'disabled' : 'active' })}
                    >
                      {pu.status === 'active' ? 'Disable' : 'Enable'}
                    </button>
                  </div>
                </div>
              ))}
              {!portalUserRows.length ? (
                <div className="text-[12.5px] muted">No portal logins yet. Add one to let this customer sign in at /portal/login.</div>
              ) : null}
            </div>

            <div className="card card-pad">
              <div className="text-[13px] font-semibold mb-3">Your projects</div>
              {d.projects.map((p: any) => (
                <div key={p.id} className="py-2" style={{ borderBottom: '1px solid var(--line)' }}>
                  <div className="text-[12.8px] font-medium">{p.name}</div>
                  <div className="flex items-center gap-2 mt-1">
                    <Badge value={p.status} />
                    <span className="text-[11px] muted">due {fmtDate(p.due_on)}</span>
                    <span className="ml-auto mono text-[11.5px]">{p.progress}%</span>
                  </div>
                </div>
              ))}
              {!d.projects.length ? <div className="text-[12.5px] muted">No active projects.</div> : null}
            </div>

            <div className="card card-pad">
              <div className="text-[13px] font-semibold mb-3">Contracts</div>
              {d.contracts.map((c: any) => (
                <div key={c.id} className="py-2" style={{ borderBottom: '1px solid var(--line)' }}>
                  <div className="text-[12.8px] font-medium mono">{c.code}</div>
                  <div className="text-[11px] muted">{titleCase(c.type)} · {fmtDate(c.start_on)} → {fmtDate(c.end_on)}</div>
                </div>
              ))}
              {!d.contracts.length ? <div className="text-[12.5px] muted">No contracts on file.</div> : null}
            </div>

            <div className="card card-pad">
              <div className="text-[13px] font-semibold mb-3">Your contacts</div>
              {d.contacts.map((c: any) => (
                <div key={c.id} className="py-1.5 text-[12.5px]">
                  <div className="font-medium">{c.name}</div>
                  <div className="text-[11px] muted">{c.designation ?? ''} {c.email ? `· ${c.email}` : ''}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      <Modal
        open={portalUserOpen}
        title="Add a portal login"
        onClose={() => setPortalUserOpen(false)}
        footer={
          <>
            <button className="btn btn-sm" onClick={() => setPortalUserOpen(false)}>Cancel</button>
            <button
              className="btn btn-primary btn-sm"
              disabled={!puName.trim() || !puEmail.trim() || createPortalUser.isPending}
              onClick={() => createPortalUser.mutate()}
            >
              Create login
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <div>
            <label className="label">Full name</label>
            <input className="input" value={puName} onChange={(e) => setPuName(e.target.value)} />
          </div>
          <div>
            <label className="label">Email</label>
            <input className="input" type="email" value={puEmail} onChange={(e) => setPuEmail(e.target.value)} />
          </div>
          <div>
            <label className="label">Password (optional)</label>
            <input className="input" value={puPassword} onChange={(e) => setPuPassword(e.target.value)} placeholder="Leave blank to generate one" />
          </div>
          <div className="text-[11.5px] muted">
            The customer signs in at <span className="mono">/portal/login</span> and only sees this account.
          </div>
        </div>
      </Modal>

      <Modal
        open={ticketOpen}
        title="Raise a support request"
        onClose={() => setTicketOpen(false)}
        footer={
          <>
            <button className="btn btn-sm" onClick={() => setTicketOpen(false)}>Cancel</button>
            <button className="btn btn-primary btn-sm" disabled={!subject || raise.isPending} onClick={() => raise.mutate()}>
              Submit
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <div>
            <label className="label">Subject</label>
            <input className="input" value={subject} onChange={(e) => setSubject(e.target.value)} />
          </div>
          <div>
            <label className="label">Details</label>
            <textarea className="textarea" value={description} onChange={(e) => setDescription(e.target.value)} />
          </div>
        </div>
      </Modal>
    </div>
  );
}

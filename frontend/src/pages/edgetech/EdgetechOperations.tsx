import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { History, PackageCheck, RefreshCw, Server, Target, Wrench } from 'lucide-react';
import { api } from '@/lib/api';
import { fmtDate, inr, inrShort } from '@/lib/format';
import { Spinner, useToast } from '@/components/ui/Primitives';
import { statusBadgeTone, toneBadgeClass } from '@/lib/edgetech';

export default function EdgetechOperations() {
  const qc = useQueryClient();
  const toast = useToast();
  const [params] = useSearchParams();
  const initialTab = (params.get('tab') as any) || 'erp';
  const [tab, setTab] = useState<'erp' | 'orders' | 'aftersales' | 'targets' | 'audit'>(initialTab);

  const { data: ordersData } = useQuery({ queryKey: ['edg-orders'], queryFn: () => api<{ data: any[] }>('/edgetech/sales-orders') });
  const { data: erpData, isLoading: erpLoading } = useQuery({ queryKey: ['edg-erp'], queryFn: () => api<{ data: any[] }>('/edgetech/erp-sync') });
  const { data: afterData } = useQuery({ queryKey: ['edg-aftersales'], queryFn: () => api<{ data: any }>('/edgetech/after-sales') });
  const { data: tgtData } = useQuery({ queryKey: ['edg-targets'], queryFn: () => api<{ data: any }>('/edgetech/targets-contributions') });
  const { data: auditData } = useQuery({ queryKey: ['edg-audit'], queryFn: () => api<{ data: any[] }>('/edgetech/audit-logs') });

  const retryErpMut = useMutation({
    mutationFn: (id: string) => api(`/edgetech/erp-sync/${id}/retry`, { method: 'POST' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['edg-erp'] });
      qc.invalidateQueries({ queryKey: ['edgetech-dashboard'] });
      toast.push('ERP transaction retried and synchronized', 'success');
    },
  });

  const orders = ordersData?.data ?? [];
  const erpLogs = erpData?.data ?? [];
  const after = afterData?.data ?? { installations: [], assets: [], tickets: [], amcs: [] };
  const contribs = tgtData?.data?.contributions ?? [];
  const targets = tgtData?.data?.targets ?? [];
  const audits = auditData?.data ?? [];

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight flex items-center gap-2">
            <Server size={20} style={{ color: 'var(--brand)' }} />
            Orders, ERP Sync, After-Sales & Credits
          </h1>
          <p className="text-[13px] muted mt-0.5">
            ERP integration monitoring with retry logs, commissioning, warranty/AMC, and 100%-capped sales credit allocation
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {[
            { id: 'erp', label: `ERP Sync (${erpLogs.length})`, icon: <Server size={14} /> },
            { id: 'orders', label: `Sales Orders (${orders.length})`, icon: <PackageCheck size={14} /> },
            { id: 'aftersales', label: 'Install & AMC', icon: <Wrench size={14} /> },
            { id: 'targets', label: 'Targets & Credit', icon: <Target size={14} /> },
            { id: 'audit', label: 'Audit Trail', icon: <History size={14} /> },
          ].map((t) => (
            <button key={t.id} onClick={() => setTab(t.id as any)} className={`btn btn-sm ${tab === t.id ? 'btn-primary' : 'btn-secondary'}`}>
              {t.icon} {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* ERP INTEGRATION */}
      {tab === 'erp' ? (
        erpLoading ? <Spinner label="Loading ERP sync logs…" /> : (
          <div className="card overflow-x-auto">
            <table className="table w-full text-[13px]">
              <thead><tr><th>TX Ref</th><th>Sales Order</th><th>ERP Ref</th><th>Direction / Entity</th><th>Snapshot</th><th>Status</th><th>Action</th></tr></thead>
              <tbody>
                {erpLogs.map((l) => (
                  <tr key={l.id}>
                    <td className="font-mono font-semibold text-[12px]">{l.tx_ref}</td>
                    <td>{l.so_no ?? '—'}<div className="text-[11px] muted">{l.project_code}</div></td>
                    <td className="font-mono text-[12px]">{l.erp_order_ref ?? '—'}</td>
                    <td>{l.direction} · {l.entity_type}</td>
                    <td className="text-[11.5px] max-w-xs">
                      {l.error_message ? <span style={{ color: 'var(--danger)' }}>{l.error_message}</span> : (
                        <span>
                          Prod: <strong>{l.erp_snapshot?.production ?? '—'}</strong> · Dispatch: <strong>{l.erp_snapshot?.dispatch_status ?? '—'}</strong>
                        </span>
                      )}
                    </td>
                    <td><span className={toneBadgeClass(statusBadgeTone(l.erp_status))}>{l.erp_status}</span></td>
                    <td>
                      {l.erp_status === 'failed' ? (
                        <button onClick={() => retryErpMut.mutate(l.id)} className="btn btn-primary btn-sm">
                          <RefreshCw size={12} /> Retry
                        </button>
                      ) : <span className="muted text-[11px]">Retries: {l.retry_count}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      ) : null}

      {/* SALES ORDERS */}
      {tab === 'orders' ? (
        <div className="card overflow-x-auto">
          <table className="table w-full text-[13px]">
            <thead><tr><th>SO No</th><th>Project</th><th>Customer PO</th><th>Order Value</th><th>ERP Ref</th><th>Status</th></tr></thead>
            <tbody>
              {orders.map((so) => (
                <tr key={so.id}>
                  <td className="font-mono font-semibold">{so.so_no}</td>
                  <td>{so.project_code}<div className="text-[11px] muted">{so.customer_name}</div></td>
                  <td className="font-mono text-[12px]">{so.customer_po_no}<div className="muted">{fmtDate(so.customer_po_date)}</div></td>
                  <td className="font-mono font-bold">{inr(Number(so.total_value))}</td>
                  <td className="font-mono text-[12px]">{so.erp_order_ref ?? 'Pending'}</td>
                  <td><span className={toneBadgeClass(statusBadgeTone(so.status))}>{so.status.replace(/_/g, ' ')}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {/* INSTALLATION, ASSETS, SERVICE & AMC */}
      {tab === 'aftersales' ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="card p-4 space-y-2.5">
            <h3 className="font-bold text-[14px]">Installations & Commissioning ({after.installations.length})</h3>
            {after.installations.map((i: any) => (
              <div key={i.id} className="p-3 rounded-lg" style={{ background: 'var(--surface-2)' }}>
                <div className="flex justify-between"><strong className="font-mono text-[12px]">{i.install_no} · {i.project_code}</strong><span className={toneBadgeClass(statusBadgeTone(i.status))}>{i.status.replace(/_/g, ' ')}</span></div>
                <div className="text-[12px] mt-1">{i.equipment_summary}</div>
                <div className="text-[11px] muted mt-0.5">{i.site_location} · Team: {i.installation_team}</div>
              </div>
            ))}
          </div>
          <div className="card p-4 space-y-2.5">
            <h3 className="font-bold text-[14px]">Service Tickets ({after.tickets.length})</h3>
            {after.tickets.map((t: any) => (
              <div key={t.id} className="p-3 rounded-lg" style={{ background: 'var(--surface-2)' }}>
                <div className="flex justify-between"><strong className="font-mono text-[12px]">{t.ticket_no} · {t.serial_no}</strong><span className={toneBadgeClass(statusBadgeTone(t.status))}>{t.status}</span></div>
                <div className="text-[12px] mt-1">{t.complaint}</div>
                <div className="text-[11px] muted mt-0.5">{t.customer_name} · Warranty: {t.warranty_covered ? 'Covered' : 'Billable'}</div>
              </div>
            ))}
          </div>
          <div className="card p-4 space-y-2.5">
            <h3 className="font-bold text-[14px]">Installed Equipment Assets ({after.assets.length})</h3>
            {after.assets.map((a: any) => (
              <div key={a.id} className="p-3 rounded-lg" style={{ background: 'var(--surface-2)' }}>
                <div className="flex justify-between"><strong className="font-mono text-[12px]">{a.serial_no}</strong><span className={toneBadgeClass(statusBadgeTone(a.amc_status))}>{a.amc_status}</span></div>
                <div className="text-[12px] mt-1">{a.category} — {a.model}</div>
                <div className="text-[11px] muted mt-0.5">Warranty ends: {fmtDate(a.warranty_end)}</div>
              </div>
            ))}
          </div>
          <div className="card p-4 space-y-2.5">
            <h3 className="font-bold text-[14px]">AMC Contracts ({after.amcs.length})</h3>
            {after.amcs.map((m: any) => (
              <div key={m.id} className="p-3 rounded-lg" style={{ background: 'var(--surface-2)' }}>
                <div className="flex justify-between"><strong className="font-mono text-[12px]">{m.contract_no}</strong><span className={toneBadgeClass(statusBadgeTone(m.renewal_status))}>{m.renewal_status.replace(/_/g, ' ')}</span></div>
                <div className="text-[12px] mt-1">{m.customer_name} · <strong>{inr(Number(m.value))}</strong></div>
                <div className="text-[11px] muted mt-0.5">Ends: {fmtDate(m.end_date)} · {m.coverage}</div>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {/* TARGETS & CREDIT ALLOCATION */}
      {tab === 'targets' ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="card p-5 space-y-3">
            <h3 className="font-bold text-[15px]">Sales Credit Allocation (Capped at 100%)</h3>
            <p className="text-[12px] muted">Backend enforces total sales credit ≤ 100% per project.</p>
            {contribs.map((c: any) => (
              <div key={c.id} className="flex items-center justify-between p-3 rounded-lg" style={{ background: 'var(--surface-2)' }}>
                <div>
                  <div className="font-semibold text-[13px]">{c.user_name} <span className="muted font-normal">({c.zone_name})</span></div>
                  <div className="text-[11px] muted">{c.project_code} · {c.contribution_role.replace(/_/g, ' ')}</div>
                </div>
                <div className="text-right font-mono">
                  <div className="font-bold">{c.share_pct}%</div>
                  <div className="text-[11px] muted">{inrShort(Number(c.credit_amount))}</div>
                </div>
              </div>
            ))}
          </div>
          <div className="card p-5 space-y-3">
            <h3 className="font-bold text-[15px]">FY 2026-27 Zone Targets</h3>
            {targets.map((t: any) => {
              const pct = Number(t.target_amount) > 0 ? Math.round((Number(t.achieved_amount) / Number(t.target_amount)) * 100) : 0;
              return (
                <div key={t.id} className="flex items-center justify-between p-3 rounded-lg" style={{ background: 'var(--surface-2)' }}>
                  <span className="font-semibold text-[13px]">{t.zone_name}</span>
                  <span className="font-mono text-[12px]">{inrShort(Number(t.achieved_amount))} / {inrShort(Number(t.target_amount))} <strong>({pct}%)</strong></span>
                </div>
              );
            })}
          </div>
        </div>
      ) : null}

      {/* AUDIT TRAIL */}
      {tab === 'audit' ? (
        <div className="card overflow-x-auto">
          <table className="table w-full text-[12.5px]">
            <thead><tr><th>When</th><th>Actor</th><th>Action</th><th>Entity</th><th>Details</th></tr></thead>
            <tbody>
              {audits.map((a) => (
                <tr key={a.id}>
                  <td className="font-mono text-[11px] muted">{new Date(a.created_at).toLocaleString()}</td>
                  <td className="font-medium">{a.actor_name}</td>
                  <td><span className={toneBadgeClass('info')}>{a.action}</span></td>
                  <td>{a.entity_type}</td>
                  <td className="font-mono text-[11px] muted max-w-xs truncate">{JSON.stringify(a.details)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { api } from '@/lib/api';
import { Badge, Modal, Spinner, useToast } from '@/components/ui/Primitives';
import { inr, titleCase } from '@/lib/format';

export function ProjectFlowTargetsPage() {
  const qc = useQueryClient();
  const { push } = useToast();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ zone_code: 'NORTH', owner_name: '', role_label: 'Sales Executive', target_amount: 30000000, booked_amount: 0, invoiced_amount: 0, incentive_pct: 1.5 });
  const q = useQuery({ queryKey: ['pf-targets'], queryFn: () => api<{ data: any[] }>('/project-flow/targets') });
  const save = useMutation({
    mutationFn: () => api('/project-flow/targets', { method: 'POST', body: { ...form, target_amount: Number(form.target_amount), booked_amount: Number(form.booked_amount), invoiced_amount: Number(form.invoiced_amount), incentive_pct: Number(form.incentive_pct) } }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['pf-targets'] }); setOpen(false); push('Sales target saved'); },
    onError: (e: any) => push(e.message, 'error'),
  });
  if (q.isLoading) return <Spinner />;
  const rows = q.data?.data ?? [];
  return (
    <div className="space-y-4">
      <div className="page-head">
        <div>
          <h1 className="page-title">Sales Targets &amp; Incentives</h1>
          <p className="page-sub">Zone-wise and executive-wise annual booking targets, achievement %, and incentive accruals.</p>
        </div>
        <button className="btn btn-primary btn-sm" onClick={() => setOpen(true)}><Plus size={14} /> Add / Update Target</button>
      </div>
      <div className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="table w-full">
            <thead><tr><th>Zone</th><th>Owner / Role</th><th className="text-right">Target</th><th className="text-right">Booked</th><th className="text-right">Achievement</th><th className="text-right">Est. Incentive</th></tr></thead>
            <tbody>
              {rows.map((r) => {
                const pct = r.target_amount > 0 ? Math.round((Number(r.booked_amount) / Number(r.target_amount)) * 100) : 0;
                const incentive = Number(r.booked_amount || 0) * (Number(r.incentive_pct || 0) / 100);
                return (
                  <tr key={r.id}>
                    <td><Badge value="info" label={r.zone_code} /></td>
                    <td><div className="font-semibold text-[13px]">{r.owner_name}</div><div className="text-[11px] muted">{r.role_label}</div></td>
                    <td className="num mono">{inr(r.target_amount)}</td>
                    <td className="num mono">{inr(r.booked_amount)}</td>
                    <td className="num"><span className="font-semibold">{pct}%</span><div className="h-1.5 w-24 ml-auto mt-1 rounded-full overflow-hidden" style={{ background: 'var(--surface-3)' }}><div className="h-full" style={{ width: `${Math.min(100, pct)}%`, background: pct >= 75 ? '#16a34a' : '#0284c7' }} /></div></td>
                    <td className="num mono">{inr(Math.round(incentive))} <span className="muted text-[11px]">({r.incentive_pct}%)</span></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
      <Modal open={open} title="Add / Update Target" onClose={() => setOpen(false)} footer={<button className="btn btn-primary btn-sm" disabled={!form.owner_name} onClick={() => save.mutate()}>Save Target</button>}>
        <div className="grid grid-cols-2 gap-3">
          <div><label className="label">Zone</label><select className="select" value={form.zone_code} onChange={(e) => setForm({ ...form, zone_code: e.target.value })}>{['NORTH', 'WEST', 'SOUTH', 'EAST', 'CENTRAL'].map((z) => <option key={z}>{z}</option>)}</select></div>
          <div><label className="label">Owner *</label><input className="input" value={form.owner_name} onChange={(e) => setForm({ ...form, owner_name: e.target.value })} /></div>
          <div><label className="label">Target (₹)</label><input type="number" className="input" value={form.target_amount} onChange={(e) => setForm({ ...form, target_amount: Number(e.target.value) })} /></div>
          <div><label className="label">Booked (₹)</label><input type="number" className="input" value={form.booked_amount} onChange={(e) => setForm({ ...form, booked_amount: Number(e.target.value) })} /></div>
          <div><label className="label">Invoiced (₹)</label><input type="number" className="input" value={form.invoiced_amount} onChange={(e) => setForm({ ...form, invoiced_amount: Number(e.target.value) })} /></div>
          <div><label className="label">Incentive %</label><input type="number" step="0.1" className="input" value={form.incentive_pct} onChange={(e) => setForm({ ...form, incentive_pct: Number(e.target.value) })} /></div>
        </div>
      </Modal>
    </div>
  );
}

export function ProjectFlowReportsPage() {
  const q = useQuery({ queryKey: ['pf-reports'], queryFn: () => api<{ data: any }>('/project-flow/reports') });
  if (q.isLoading) return <Spinner />;
  const r = q.data?.data ?? {};
  const maxZone = Math.max(1, ...(r.zone_performance ?? []).map((z: any) => Number(z.target || 0)));

  return (
    <div className="space-y-4">
      <div className="page-head">
        <div>
          <h1 className="page-title">Reports &amp; Analytics</h1>
          <p className="page-sub">Section 26 · National sales performance, lead funnel, weighted pipeline, win/loss reasons &amp; receivables.</p>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 alt-kpi">
        <div className="card p-4"><div className="text-[11.5px] muted">Weighted Pipeline</div><div className="text-[22px] font-bold mt-1">{inr(r.weighted_pipeline || 0)}</div></div>
        <div className="card p-4"><div className="text-[11.5px] muted">Total Won</div><div className="text-[22px] font-bold mt-1">{inr(r.won_value || 0)}</div></div>
        <div className="card p-4"><div className="text-[11.5px] muted">Lead → Qualified → Converted</div><div className="text-[19px] font-bold mt-1">{r.lead_funnel?.total ?? 0} → {r.lead_funnel?.qualified ?? 0} → {r.lead_funnel?.converted ?? 0}</div></div>
        <div className="card p-4"><div className="text-[11.5px] muted">Outstanding Receivables</div><div className="text-[22px] font-bold mt-1">{inr(r.receivables?.total_outstanding || 0)}</div></div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="card p-4 space-y-3">
          <div className="font-semibold text-[13.5px]">Zone-wise Target vs Achieved</div>
          {(r.zone_performance ?? []).map((z: any) => (
            <div key={z.code} className="space-y-1">
              <div className="flex justify-between text-[12px]"><span>{z.zone}</span><span className="mono">{inr(z.achieved)} / {inr(z.target)}</span></div>
              <div className="h-2.5 rounded-full overflow-hidden" style={{ background: 'var(--surface-3)' }}>
                <div className="h-full rounded-full" style={{ width: `${Math.min(100, (Number(z.achieved || 0) / maxZone) * 100)}%`, background: '#0284c7' }} />
              </div>
            </div>
          ))}
        </div>

        <div className="card p-4 space-y-3">
          <div className="font-semibold text-[13.5px]">Product Category Pipeline</div>
          {(r.by_category ?? []).map((c: any) => (
            <div key={c.category} className="flex items-center justify-between text-[12.5px] py-1.5" style={{ borderBottom: '1px solid var(--line)' }}>
              <span>{c.category}</span><span className="mono font-semibold">{inr(c.value)}</span>
            </div>
          ))}
          <div className="pt-2 grid grid-cols-2 gap-3 text-[12px]">
            <div>
              <div className="font-semibold mb-1">Win Reasons</div>
              {(r.win_reasons ?? []).length === 0 ? <span className="muted">None recorded</span> : r.win_reasons.map((w: any) => <div key={w.reason} className="flex justify-between"><span>{w.reason}</span><Badge value="success" label={String(w.count)} /></div>)}
            </div>
            <div>
              <div className="font-semibold mb-1">Loss Reasons</div>
              {(r.loss_reasons ?? []).length === 0 ? <span className="muted">None recorded</span> : r.loss_reasons.map((w: any) => <div key={w.reason} className="flex justify-between"><span>{w.reason}</span><Badge value="danger" label={String(w.count)} /></div>)}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

const MASTER_CATEGORIES = [
  'lead_source', 'product_category', 'industry', 'enquiring_party',
  'opportunity_stage', 'win_reason', 'loss_reason',
  'payment_terms', 'delivery_terms', 'warranty_terms', 'document_numbering',
];

export function ProjectFlowMastersPage() {
  const qc = useQueryClient();
  const { push } = useToast();
  const [activeCat, setActiveCat] = useState('lead_source');
  const [label, setLabel] = useState('');
  const q = useQuery({ queryKey: ['pf-masters'], queryFn: () => api<{ data: any[] }>('/project-flow/masters') });
  const add = useMutation({
    mutationFn: () => api('/project-flow/masters', { method: 'POST', body: { category: activeCat, label } }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['pf-masters'] }); setLabel(''); push('Master item added'); },
    onError: (e: any) => push(e.message, 'error'),
  });
  const del = useMutation({
    mutationFn: (id: string) => api(`/project-flow/masters/${id}`, { method: 'DELETE' }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['pf-masters'] }); push('Removed'); },
    onError: (e: any) => push(e.message, 'error'),
  });

  if (q.isLoading) return <Spinner />;
  const items = (q.data?.data ?? []).filter((m) => m.category === activeCat);

  return (
    <div className="space-y-4">
      <div className="page-head">
        <div>
          <h1 className="page-title">Master Data Configuration</h1>
          <p className="page-sub">Section 24 · Manage Sales, Product, Commercial &amp; Document Numbering masters for this Project Flow workspace.</p>
        </div>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {MASTER_CATEGORIES.map((cat) => (
          <button key={cat} className={`btn btn-sm ${activeCat === cat ? 'btn-primary' : ''}`} onClick={() => setActiveCat(cat)}>{titleCase(cat)}</button>
        ))}
      </div>
      <div className="card p-4 space-y-3">
        <div className="flex gap-2">
          <input className="input flex-1" placeholder={`Add new ${titleCase(activeCat)}…`} value={label} onChange={(e) => setLabel(e.target.value)} />
          <button className="btn btn-primary btn-sm" disabled={!label.trim() || add.isPending} onClick={() => add.mutate()}><Plus size={14} /> Add</button>
        </div>
        <div className="divide-y" style={{ borderColor: 'var(--line)' }}>
          {items.map((item) => (
            <div key={item.id} className="py-2.5 flex items-center justify-between gap-2 text-[13px]">
              <div>
                <span className="font-medium">{item.label}</span>
                <span className="mono muted text-[11px] ml-2">{item.code}</span>
                {item.meta?.probability !== undefined ? <Badge value="info" label={`${item.meta.probability}%`} /> : null}
                {item.meta?.prefix ? <span className="badge badge-brand ml-2 mono text-[10px]">{item.meta.prefix}000001</span> : null}
              </div>
              <button className="btn btn-ghost btn-icon btn-sm" onClick={() => del.mutate(item.id)} aria-label="Delete master item"><Trash2 size={14} /></button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

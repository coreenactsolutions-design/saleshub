import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Bell, Boxes, Plus, ShoppingCart } from 'lucide-react';
import { api } from '@/lib/api';
import { inr } from '@/lib/format';
import { Modal, Spinner, useToast } from '@/components/ui/Primitives';
import { TransactionWorkspaceDrawer, type WorkspaceTarget } from '@/components/edgetech/TransactionWorkspaceDrawer';

export function ProjectFlowProcurementPage() {
  const qc = useQueryClient();
  const { push } = useToast();
  const [target, setTarget] = useState<WorkspaceTarget | null>(null);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({
    so_number: 'SO-EDGE-000128', vendor_bc_no: 'VEND-20011', vendor_name: 'Bharat Bijlee Motors Ltd.',
    item_code: 'INV-MTR-30HP', item_description: '30 HP IE3 Induction Motor', required_qty: 2, ordered_qty: 2, unit_cost: 88000, expected_delivery: '',
  });

  const { data: res, isLoading } = useQuery({
    queryKey: ['pf-procurement'],
    queryFn: () => api<{ data: any[] }>('/project-flow/workspace/procurement'),
  });

  const createMut = useMutation({
    mutationFn: () => api('/project-flow/workspace/procurement', { method: 'POST', body: JSON.stringify(form) }),
    onSuccess: () => { push('Purchase Order recorded.'); setOpen(false); qc.invalidateQueries({ queryKey: ['pf-procurement'] }); qc.invalidateQueries({ queryKey: ['pf-dashboard-cards'] }); },
    onError: (e: any) => push(e.message, 'error'),
  });

  if (isLoading) return <div className="p-8"><Spinner label="Loading BC purchase orders…" /></div>;
  const rows = res?.data ?? [];

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h1 className="serif text-[25px] flex items-center gap-2"><ShoppingCart size={20} /> Procurement &amp; Vendor POs</h1>
          <p className="text-[13px] muted">D365 Business Central purchase orders synced for operational visibility. Click any row to open the full 12-tab transaction workspace.</p>
        </div>
        <button type="button" className="btn btn-primary btn-sm" onClick={() => setOpen(true)}><Plus size={14} /> Log BC PO</button>
      </div>

      <div className="card overflow-hidden">
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>PO No.</th>
                <th>SO / Project</th>
                <th>Vendor</th>
                <th>Item</th>
                <th className="text-right">Ord / Rec / Pend</th>
                <th>Expected</th>
                <th>Stage</th>
                <th>Delay Reason</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr><td colSpan={8} className="text-center py-6 muted">No procurement purchase orders yet.</td></tr>
              ) : rows.map((p) => (
                <tr key={p.id} className="cursor-pointer hover:bg-black/5" onClick={() => setTarget({ entityType: 'procurement', id: p.id })}>
                  <td className="font-mono text-[12px] font-semibold" style={{ color: 'var(--brand)' }}>{p.po_no}</td>
                  <td><div className="font-mono text-[12px]">{p.so_number || '—'}</div><div className="text-[11px] muted">{p.project_code || ''}</div></td>
                  <td><div className="font-medium text-[13px]">{p.vendor_name}</div><div className="text-[11px] muted font-mono">{p.vendor_bc_no}</div></td>
                  <td><div className="text-[12.5px] font-medium">{p.item_description}</div><div className="text-[11px] muted font-mono">{p.item_code}</div></td>
                  <td className="text-right font-mono text-[12px]">{p.ordered_qty} / {p.received_qty} / <span style={{ color: Number(p.pending_qty) > 0 ? 'var(--warning)' : undefined }}>{p.pending_qty}</span></td>
                  <td className="text-[12px] muted">{p.expected_delivery || '—'}</td>
                  <td><span className="badge badge-neutral">{String(p.stage).replace(/_/g, ' ')}</span></td>
                  <td className="text-[12px] muted max-w-[200px] truncate">{p.delay_reason || 'On schedule'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <Modal open={open} onClose={() => setOpen(false)} title="Record Vendor Purchase Order (BC → CRM)">
        <div className="grid grid-cols-2 gap-3">
          <div><label className="text-[12px] font-medium">SO Number</label><input className="input w-full mt-1" value={form.so_number} onChange={(e) => setForm({ ...form, so_number: e.target.value })} /></div>
          <div><label className="text-[12px] font-medium">Vendor BC No.</label><input className="input w-full mt-1" value={form.vendor_bc_no} onChange={(e) => setForm({ ...form, vendor_bc_no: e.target.value })} /></div>
          <div className="col-span-2"><label className="text-[12px] font-medium">Vendor Name</label><input className="input w-full mt-1" value={form.vendor_name} onChange={(e) => setForm({ ...form, vendor_name: e.target.value })} /></div>
          <div><label className="text-[12px] font-medium">Item Code</label><input className="input w-full mt-1" value={form.item_code} onChange={(e) => setForm({ ...form, item_code: e.target.value })} /></div>
          <div><label className="text-[12px] font-medium">Expected Delivery</label><input type="date" className="input w-full mt-1" value={form.expected_delivery} onChange={(e) => setForm({ ...form, expected_delivery: e.target.value })} /></div>
          <div className="col-span-2"><label className="text-[12px] font-medium">Item Description</label><input className="input w-full mt-1" value={form.item_description} onChange={(e) => setForm({ ...form, item_description: e.target.value })} /></div>
          <div><label className="text-[12px] font-medium">Ordered Qty</label><input type="number" className="input w-full mt-1" value={form.ordered_qty} onChange={(e) => setForm({ ...form, ordered_qty: Number(e.target.value), required_qty: Number(e.target.value) })} /></div>
          <div><label className="text-[12px] font-medium">Unit Cost (₹)</label><input type="number" className="input w-full mt-1" value={form.unit_cost} onChange={(e) => setForm({ ...form, unit_cost: Number(e.target.value) })} /></div>
        </div>
        <div className="flex justify-end gap-2 mt-4">
          <button type="button" className="btn btn-sm" onClick={() => setOpen(false)}>Cancel</button>
          <button type="button" className="btn btn-primary btn-sm" disabled={createMut.isPending} onClick={() => createMut.mutate()}>Save PO</button>
        </div>
      </Modal>

      <TransactionWorkspaceDrawer target={target} onClose={() => setTarget(null)} onNavigate={setTarget} />
    </div>
  );
}

export function ProjectFlowInventoryPage() {
  const qc = useQueryClient();
  const { push } = useToast();
  const [target, setTarget] = useState<WorkspaceTarget | null>(null);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({
    item_no: 'INV-MTR-30HP', item_description: '30 HP IE3 Induction Motor', location_code: 'PUNE-MAIN',
    so_number: 'SO-EDGE-000128', available_qty: 4, required_qty: 6, incoming_qty: 2,
  });

  const { data: res, isLoading } = useQuery({
    queryKey: ['pf-inventory'],
    queryFn: () => api<{ data: any[] }>('/project-flow/workspace/inventory'),
  });

  const reserveMut = useMutation({
    mutationFn: () => api('/project-flow/workspace/inventory/reserve', { method: 'POST', body: JSON.stringify(form) }),
    onSuccess: () => { push('Material reservation checked & updated.'); setOpen(false); qc.invalidateQueries({ queryKey: ['pf-inventory'] }); qc.invalidateQueries({ queryKey: ['pf-dashboard-cards'] }); },
    onError: (e: any) => push(e.message, 'error'),
  });

  if (isLoading) return <div className="p-8"><Spinner label="Loading BC inventory reservations…" /></div>;
  const rows = res?.data ?? [];

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h1 className="serif text-[25px] flex items-center gap-2"><Boxes size={20} /> Inventory &amp; Material Reservations</h1>
          <p className="text-[13px] muted">Real-time D365 BC stock availability, reservations, and shortage alerts. Click any row to open the transaction workspace.</p>
        </div>
        <button type="button" className="btn btn-primary btn-sm" onClick={() => setOpen(true)}><Plus size={14} /> Reserve Stock</button>
      </div>

      <div className="card overflow-hidden">
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Reservation</th>
                <th>BC Item</th>
                <th>Location</th>
                <th>SO / Project</th>
                <th className="text-right">Available</th>
                <th className="text-right">Reserved</th>
                <th className="text-right">Required</th>
                <th className="text-right">Shortage</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr><td colSpan={9} className="text-center py-6 muted">No stock reservations yet.</td></tr>
              ) : rows.map((r) => (
                <tr key={r.id} className="cursor-pointer hover:bg-black/5" onClick={() => setTarget({ entityType: 'inventory', id: r.id })}>
                  <td className="font-mono text-[12px] font-semibold" style={{ color: 'var(--brand)' }}>{r.reservation_no}</td>
                  <td><div className="font-medium text-[13px]">{r.item_description}</div><div className="text-[11px] muted font-mono">{r.item_no}</div></td>
                  <td className="font-mono text-[12px]">{r.location_code}</td>
                  <td><div className="font-mono text-[12px]">{r.so_number || '—'}</div><div className="text-[11px] muted">{r.project_code || ''}</div></td>
                  <td className="text-right">{r.available_qty}</td>
                  <td className="text-right">{r.reserved_qty}</td>
                  <td className="text-right">{r.required_qty}</td>
                  <td className="text-right font-semibold" style={{ color: Number(r.shortage_qty) > 0 ? 'var(--danger)' : 'var(--success)' }}>{r.shortage_qty}</td>
                  <td>
                    <span className={`badge ${Number(r.shortage_qty) > 0 ? 'badge-danger' : 'badge-success'}`}>
                      {Number(r.shortage_qty) > 0 ? 'Shortage' : 'Allocated'}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <Modal open={open} onClose={() => setOpen(false)} title="Reserve Material from D365 BC Inventory">
        <div className="grid grid-cols-2 gap-3">
          <div><label className="text-[12px] font-medium">BC Item No.</label><input className="input w-full mt-1" value={form.item_no} onChange={(e) => setForm({ ...form, item_no: e.target.value })} /></div>
          <div><label className="text-[12px] font-medium">Location Code</label><input className="input w-full mt-1" value={form.location_code} onChange={(e) => setForm({ ...form, location_code: e.target.value })} /></div>
          <div className="col-span-2"><label className="text-[12px] font-medium">Item Description</label><input className="input w-full mt-1" value={form.item_description} onChange={(e) => setForm({ ...form, item_description: e.target.value })} /></div>
          <div><label className="text-[12px] font-medium">Available Qty</label><input type="number" className="input w-full mt-1" value={form.available_qty} onChange={(e) => setForm({ ...form, available_qty: Number(e.target.value) })} /></div>
          <div><label className="text-[12px] font-medium">Required Qty</label><input type="number" className="input w-full mt-1" value={form.required_qty} onChange={(e) => setForm({ ...form, required_qty: Number(e.target.value) })} /></div>
          <div><label className="text-[12px] font-medium">Incoming Qty</label><input type="number" className="input w-full mt-1" value={form.incoming_qty} onChange={(e) => setForm({ ...form, incoming_qty: Number(e.target.value) })} /></div>
          <div><label className="text-[12px] font-medium">SO Number</label><input className="input w-full mt-1" value={form.so_number} onChange={(e) => setForm({ ...form, so_number: e.target.value })} /></div>
        </div>
        <div className="flex justify-end gap-2 mt-4">
          <button type="button" className="btn btn-sm" onClick={() => setOpen(false)}>Cancel</button>
          <button type="button" className="btn btn-primary btn-sm" disabled={reserveMut.isPending} onClick={() => reserveMut.mutate()}>Check &amp; Reserve</button>
        </div>
      </Modal>

      <TransactionWorkspaceDrawer target={target} onClose={() => setTarget(null)} onNavigate={setTarget} />
    </div>
  );
}

export function ProjectFlowEscalationsPage() {
  const qc = useQueryClient();
  const { push } = useToast();

  const { data: res, isLoading } = useQuery({
    queryKey: ['pf-escalations'],
    queryFn: () => api<{ data: { rules: any[]; milestones: any[] } }>('/project-flow/workspace/escalation-rules'),
  });

  const toggleMut = useMutation({
    mutationFn: ({ id, enabled }: { id: string; enabled: boolean }) =>
      api(`/project-flow/workspace/escalation-rules/${id}`, { method: 'PATCH', body: JSON.stringify({ enabled }) }),
    onSuccess: () => { push('Notification rule updated.'); qc.invalidateQueries({ queryKey: ['pf-escalations'] }); },
    onError: (e: any) => push(e.message, 'error'),
  });

  if (isLoading) return <div className="p-8"><Spinner label="Loading collection escalation matrix…" /></div>;
  const rules = res?.data?.rules ?? [];
  const milestones = res?.data?.milestones ?? [];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="serif text-[25px] flex items-center gap-2"><Bell size={20} /> Payment Milestones &amp; Escalation Matrix</h1>
        <p className="text-[13px] muted">Configurable automated notification rules tied to D365 Business Central invoice receipts and dispatch payment holds.</p>
      </div>

      <div className="card overflow-hidden">
        <div className="px-4 py-3 border-b font-semibold text-[14px]" style={{ borderColor: 'var(--line)' }}>Active Payment Milestones</div>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr><th>SO Number</th><th>Customer</th><th>Milestone</th><th className="text-right">Due</th><th className="text-right">Received</th><th>Due Date</th><th>Alert</th></tr>
            </thead>
            <tbody>
              {milestones.map((m) => (
                <tr key={m.id}>
                  <td className="font-mono text-[12px] font-semibold">{m.so_number}</td>
                  <td className="font-medium">{m.customer_name}</td>
                  <td>{m.milestone_label}</td>
                  <td className="text-right">{inr(m.amount_due)}</td>
                  <td className="text-right">{inr(m.amount_received)}</td>
                  <td className="text-[12px] muted">{m.due_date || '—'}</td>
                  <td>
                    <span className={`badge ${m.status === 'paid' ? 'badge-success' : m.status === 'overdue' ? 'badge-danger' : 'badge-warning'}`}>
                      {m.status === 'overdue' ? <><AlertTriangle size={10} className="inline mr-1" />overdue</> : m.status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card overflow-hidden">
        <div className="px-4 py-3 border-b font-semibold text-[14px]" style={{ borderColor: 'var(--line)' }}>Configurable Notification &amp; Escalation Rules</div>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr><th>Event Trigger</th><th>Days Offset</th><th>Recipient</th><th>Channel</th><th className="text-right">Enabled</th></tr>
            </thead>
            <tbody>
              {rules.map((r) => (
                <tr key={r.id}>
                  <td className="font-medium">{r.event_label}</td>
                  <td className="font-mono text-[12px]">{r.days_offset > 0 ? `+${r.days_offset}d` : `${r.days_offset}d`}</td>
                  <td>{r.recipient_role}</td>
                  <td className="text-[12px] muted">{r.channel}</td>
                  <td className="text-right">
                    <button
                      type="button"
                      className={`btn btn-sm ${r.enabled ? 'btn-primary' : ''}`}
                      onClick={() => toggleMut.mutate({ id: r.id, enabled: !r.enabled })}
                    >
                      {r.enabled ? 'Active' : 'Paused'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { IndianRupee } from 'lucide-react';
import { api, qs } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { RESOURCES } from '@/lib/resources';
import { ResourcePage } from '@/components/crud/ResourcePage';
import { useToast } from '@/components/ui/Primitives';
import { fmtDate, inr } from '@/lib/format';

function PaymentAllocationPanel({ record }: { record: any }) {
  const { can } = useAuth();
  const { push } = useToast();
  const qc = useQueryClient();
  const unallocated = Number(record.unallocated ?? 0);
  const [invoiceId, setInvoiceId] = useState('');
  const [allocAmount, setAllocAmount] = useState('');

  const { data: invoicesRes, isLoading } = useQuery({
    queryKey: ['invoices', 'for-allocation', record.account_id],
    enabled: Boolean(record.account_id) && unallocated > 0 && can('payments:write'),
    queryFn: () =>
      api<{ data: any[] }>(`/invoices${qs({ account_id: record.account_id, pageSize: 100 })}`),
  });

  const openInvoices = (invoicesRes?.data ?? []).filter(
    (inv) => ['issued', 'partially_paid', 'overdue'].includes(inv.status) && Number(inv.balance) > 0,
  );

  useEffect(() => {
    if (!openInvoices.length) {
      setInvoiceId('');
      setAllocAmount('');
      return;
    }
    const chosen = openInvoices.find((i) => i.id === invoiceId) ?? openInvoices[0];
    setInvoiceId(chosen.id);
    setAllocAmount(String(Math.min(unallocated, Number(chosen.balance))));
  }, [invoicesRes, record.id]);

  const allocate = useMutation({
    mutationFn: () =>
      api(`/payments/${record.id}/allocate`, {
        method: 'POST',
        body: { invoiceId, amount: Number(allocAmount) },
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['payments'] });
      qc.invalidateQueries({ queryKey: ['invoices'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
      push('Payment allocated to invoice');
    },
    onError: (e: any) => push(e.message ?? 'Could not allocate payment', 'error'),
  });

  return (
    <div className="card card-pad" style={{ background: 'var(--surface-2)' }}>
      <div className="flex items-center justify-between gap-2 mb-2">
        <div className="text-[12px] uppercase tracking-wider muted">Invoice allocation</div>
        <span className="mono text-[12px] font-semibold">Unallocated: {inr(unallocated)}</span>
      </div>

      {unallocated <= 0 ? (
        <div className="text-[12.5px] muted">This payment is fully allocated.</div>
      ) : !can('payments:write') ? (
        <div className="text-[12.5px] muted">You do not have permission to allocate payments.</div>
      ) : isLoading ? (
        <div className="text-[12.5px] muted">Loading open invoices…</div>
      ) : openInvoices.length === 0 ? (
        <div className="text-[12.5px] muted">No open issued invoices found for this customer account.</div>
      ) : (
        <div className="space-y-3 mt-2">
          <div>
            <label className="label">Target invoice</label>
            <select
              className="select"
              value={invoiceId}
              onChange={(e) => {
                const nextId = e.target.value;
                setInvoiceId(nextId);
                const target = openInvoices.find((i) => i.id === nextId);
                if (target) {
                  setAllocAmount(String(Math.min(unallocated, Number(target.balance))));
                }
              }}
            >
              {openInvoices.map((inv) => (
                <option key={inv.id} value={inv.id}>
                  {inv.code} · due {fmtDate(inv.due_date)} · balance {inr(inv.balance)}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">Allocation amount (₹)</label>
            <input
              className="input"
              type="number"
              min="0.01"
              step="0.01"
              value={allocAmount}
              onChange={(e) => setAllocAmount(e.target.value)}
            />
          </div>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={!invoiceId || !Number(allocAmount) || allocate.isPending}
            onClick={() => allocate.mutate()}
          >
            <IndianRupee size={13} /> {allocate.isPending ? 'Allocating…' : 'Allocate to invoice'}
          </button>
        </div>
      )}
    </div>
  );
}

export default function Payments() {
  return (
    <ResourcePage
      config={RESOURCES.payments}
      renderDrawerExtra={(record) => (record?.id ? <PaymentAllocationPanel record={record} /> : null)}
    />
  );
}

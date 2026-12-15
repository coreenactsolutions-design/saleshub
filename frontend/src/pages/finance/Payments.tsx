import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { AlertTriangle, IndianRupee, RotateCcw, Unlink } from 'lucide-react';
import { api, qs } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { RESOURCES } from '@/lib/resources';
import { ResourcePage } from '@/components/crud/ResourcePage';
import { Badge, Modal, useToast } from '@/components/ui/Primitives';
import { fmtDate, inr } from '@/lib/format';

function PaymentAllocationPanel({ record }: { record: any }) {
  const { can } = useAuth();
  const { push } = useToast();
  const qc = useQueryClient();
  const [invoiceId, setInvoiceId] = useState('');
  const [allocAmount, setAllocAmount] = useState('');
  const [reverseOpen, setReverseOpen] = useState(false);
  const [reverseReason, setReverseReason] = useState('');
  const [markBounced, setMarkBounced] = useState(record.mode === 'cheque');

  const { data: detailRes } = useQuery({
    queryKey: ['payment', record.id],
    enabled: Boolean(record.id),
    queryFn: () => api<{ data: any }>(`/payments/${record.id}`),
  });

  const detail = detailRes?.data ?? record;
  const allocations: any[] = Array.isArray(detail.allocations) ? detail.allocations : [];
  const unallocated = Number(detail.unallocated ?? 0);
  const status = String(detail.status ?? 'received');
  const isInactiveReceipt = ['reversed', 'bounced'].includes(status);

  const { data: invoicesRes, isLoading } = useQuery({
    queryKey: ['invoices', 'for-allocation', detail.account_id],
    enabled: Boolean(detail.account_id) && !isInactiveReceipt && unallocated > 0 && can('payments:write'),
    queryFn: () =>
      api<{ data: any[] }>(`/invoices${qs({ account_id: detail.account_id, pageSize: 100 })}`),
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
  }, [invoicesRes, record.id, unallocated]);

  const invalidateAll = () => {
    qc.invalidateQueries({ queryKey: ['payment', record.id] });
    qc.invalidateQueries({ queryKey: ['payments'] });
    qc.invalidateQueries({ queryKey: ['invoices'] });
    qc.invalidateQueries({ queryKey: ['dashboard'] });
  };

  const allocate = useMutation({
    mutationFn: () =>
      api(`/payments/${record.id}/allocate`, {
        method: 'POST',
        body: { invoiceId, amount: Number(allocAmount) },
      }),
    onSuccess: () => {
      invalidateAll();
      push('Payment allocated to invoice');
    },
    onError: (e: any) => push(e.message ?? 'Could not allocate payment', 'error'),
  });

  const unallocate = useMutation({
    mutationFn: (allocationId: string) =>
      api(`/payments/${record.id}/unallocate`, {
        method: 'POST',
        body: { allocationId, reason: 'Unallocated from receipt drawer' },
      }),
    onSuccess: () => {
      invalidateAll();
      push('Payment allocation released and invoice balance restored');
    },
    onError: (e: any) => push(e.message ?? 'Could not unallocate payment', 'error'),
  });

  const reverseReceipt = useMutation({
    mutationFn: () =>
      api(`/payments/${record.id}/reverse`, {
        method: 'POST',
        body: { reason: reverseReason.trim(), bounced: markBounced },
      }),
    onSuccess: () => {
      invalidateAll();
      setReverseOpen(false);
      setReverseReason('');
      push(markBounced ? 'Receipt marked bounced and allocations reversed' : 'Receipt reversed and allocations released');
    },
    onError: (e: any) => push(e.message ?? 'Could not reverse receipt', 'error'),
  });

  return (
    <div className="space-y-3">
      <div className="card card-pad" style={{ background: 'var(--surface-2)' }}>
        <div className="flex items-center justify-between gap-2 mb-2">
          <div className="text-[12px] uppercase tracking-wider muted">Receipt status &amp; allocations</div>
          <div className="flex items-center gap-2">
            <Badge value={status} />
            {!isInactiveReceipt ? (
              <span className="mono text-[12px] font-semibold">Unallocated: {inr(unallocated)}</span>
            ) : null}
          </div>
        </div>

        {isInactiveReceipt ? (
          <div
            className="rounded-[10px] px-3 py-2 text-[12.5px] flex items-start gap-2 mb-2"
            style={{ background: 'var(--danger-soft)', color: 'var(--danger)' }}
          >
            <AlertTriangle size={14} className="shrink-0 mt-0.5" />
            <div>
              This receipt has been <strong>{status}</strong> and cannot be allocated to invoices.
              {detail.notes ? <div className="mt-1 whitespace-pre-line">{detail.notes}</div> : null}
            </div>
          </div>
        ) : null}

        {allocations.length > 0 ? (
          <div className="space-y-1.5 mb-3">
            {allocations.map((a) => (
              <div
                key={a.id}
                className="flex items-center justify-between gap-2 text-[12.5px] py-1.5 px-2.5 rounded-lg"
                style={{ background: 'var(--surface)', border: '1px solid var(--line)' }}
              >
                <div className="min-w-0">
                  <Link to={`/invoices/${a.invoice_id}`} className="mono font-semibold underline">
                    {a.invoice_code}
                  </Link>
                  <div className="text-[11px] muted">
                    {fmtDate(a.invoice_date)} · Balance {inr(a.invoice_balance)}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="mono font-medium">{inr(a.amount)}</span>
                  {!isInactiveReceipt && can('payments:write') ? (
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={unallocate.isPending}
                      onClick={() => unallocate.mutate(a.id)}
                      title="Unallocate from invoice"
                    >
                      <Unlink size={12} /> Unallocate
                    </button>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="text-[12.5px] muted mb-3">No active invoice allocations on this receipt.</div>
        )}

        {!isInactiveReceipt ? (
          unallocated <= 0 ? (
            <div className="text-[12.5px] muted">This payment is fully allocated.</div>
          ) : !can('payments:write') ? (
            <div className="text-[12.5px] muted">You do not have permission to allocate payments.</div>
          ) : isLoading ? (
            <div className="text-[12.5px] muted">Loading open invoices…</div>
          ) : openInvoices.length === 0 ? (
            <div className="text-[12.5px] muted">No open issued invoices found for this customer account.</div>
          ) : (
            <div className="space-y-3 mt-2 pt-2" style={{ borderTop: '1px solid var(--line)' }}>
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
          )
        ) : null}

        {!isInactiveReceipt && can('payments:write') ? (
          <div className="mt-3 pt-3 flex items-center justify-between gap-2" style={{ borderTop: '1px solid var(--line)' }}>
            <span className="text-[11.5px] muted">Bounced cheque or erroneous receipt?</span>
            <button
              type="button"
              className="btn btn-sm"
              style={{ color: 'var(--danger)' }}
              onClick={() => {
                setMarkBounced(detail.mode === 'cheque');
                setReverseReason('');
                setReverseOpen(true);
              }}
            >
              <RotateCcw size={12} /> Reverse / Mark bounced
            </button>
          </div>
        ) : null}
      </div>

      <Modal
        open={reverseOpen}
        title={`Reverse receipt ${detail.code}`}
        onClose={() => !reverseReceipt.isPending && setReverseOpen(false)}
        width={440}
        footer={
          <>
            <button type="button" className="btn btn-sm" disabled={reverseReceipt.isPending} onClick={() => setReverseOpen(false)}>Cancel</button>
            <button
              type="button"
              className="btn btn-danger btn-sm"
              disabled={reverseReceipt.isPending || reverseReason.trim().length < 3}
              onClick={() => reverseReceipt.mutate()}
            >
              <RotateCcw size={13} /> {reverseReceipt.isPending ? 'Reversing…' : markBounced ? 'Mark bounced & reverse' : 'Reverse receipt'}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <p className="text-[12.5px] muted">
            All linked invoice allocations will be released and invoice balances/statuses restored automatically.
          </p>
          <label className="flex items-center gap-2 text-[12.5px] cursor-pointer">
            <input
              type="checkbox"
              checked={markBounced}
              onChange={(e) => setMarkBounced(e.target.checked)}
            />
            <span>Mark receipt status as <strong>bounced</strong> (e.g., dishonoured cheque / failed NACH)</span>
          </label>
          <div>
            <label className="label">Reason (mandatory, min 3 characters)</label>
            <textarea
              className="textarea"
              rows={3}
              value={reverseReason}
              onChange={(e) => setReverseReason(e.target.value)}
              placeholder="Cheque returned unpaid / insufficient funds / duplicate receipt…"
            />
          </div>
        </div>
      </Modal>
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

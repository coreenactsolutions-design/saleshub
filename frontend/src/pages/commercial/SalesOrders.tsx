import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { FileDown, FolderKanban, Users } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { RESOURCES } from '@/lib/resources';
import { ResourcePage } from '@/components/crud/ResourcePage';
import { MilestonePlanModal, type MilestonePlanSubmitPayload } from '@/components/delivery/MilestonePlanModal';
import { useToast } from '@/components/ui/Primitives';
import { inr } from '@/lib/format';

function SalesOrderActions({ record }: { record: any }) {
  const { can } = useAuth();
  const { push } = useToast();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [launchOpen, setLaunchOpen] = useState(false);

  const createInvoice = useMutation({
    mutationFn: () => api<{ data: any }>(`/sales-orders/${record.id}/create-invoice`, { method: 'POST', body: {} }),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['sales-orders'] });
      qc.invalidateQueries({ queryKey: ['invoices'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
      push(`Draft invoice ${res.data?.code ?? ''} created`);
      if (res.data?.id) navigate(`/invoices/${res.data.id}`);
    },
    onError: (e: any) => push(e.message ?? 'Could not create invoice', 'error'),
  });

  const createProject = useMutation({
    mutationFn: (payload: MilestonePlanSubmitPayload) =>
      api<{ data: any }>(`/sales-orders/${record.id}/create-project`, {
        method: 'POST',
        body: payload,
      }),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['sales-orders'] });
      qc.invalidateQueries({ queryKey: ['projects'] });
      qc.invalidateQueries({ queryKey: ['partners'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
      setLaunchOpen(false);
      push(`Delivery project ${res.data?.code ?? ''} created with milestone division`);
      if (res.data?.id) navigate(`/projects/${res.data.id}`);
    },
    onError: (e: any) => push(e.message ?? 'Could not create project', 'error'),
  });

  const cancelled = record.status === 'cancelled';
  const orderValue = Number(record.amount ?? 0);
  const partnerPct = record.partner_id ? Number(record.partner_share_pct ?? 0) : 0;
  const partnerEst = Math.round(((orderValue * partnerPct) / 100) * 100) / 100;
  const companyEst = Math.round(Math.max(0, orderValue - partnerEst) * 100) / 100;

  return (
    <>
      <div className="space-y-3">
        {record.partner_id ? (
          <div className="card card-pad space-y-2" style={{ background: 'var(--brand-soft)', borderColor: 'var(--line)' }}>
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[11.5px] uppercase tracking-wider font-semibold" style={{ color: 'var(--brand)' }}>
                <Users size={13} /> Implementation Partner Split
              </span>
              <span className="mono text-[12px] font-semibold">
                {partnerPct}% Partner / {Math.round((100 - partnerPct) * 100) / 100}% Company
              </span>
            </div>
            <div className="text-[13px] font-semibold">{record.partner_name ?? 'Assigned Partner'}</div>
            <div className="grid grid-cols-2 gap-2 text-[12px]">
              <div className="p-2 rounded-lg" style={{ background: 'var(--surface)' }}>
                <span className="muted block text-[11px]">Partner Share</span>
                <strong className="mono" style={{ color: 'var(--brand)' }}>{inr(partnerEst)}</strong>
              </div>
              <div className="p-2 rounded-lg" style={{ background: 'var(--surface)' }}>
                <span className="muted block text-[11px]">Company Retained</span>
                <strong className="mono" style={{ color: 'var(--success)' }}>{inr(companyEst)}</strong>
              </div>
            </div>
            {record.partner_share_notes ? (
              <div className="text-[11.5px] muted">Scope: {record.partner_share_notes}</div>
            ) : null}
          </div>
        ) : null}

        <div className="card card-pad" style={{ background: 'var(--surface-2)' }}>
          <div className="text-[12px] uppercase tracking-wider muted mb-2">Order fulfillment &amp; billing</div>
          <div className="text-[12.5px] muted mb-3">
            Linked invoices: <span className="mono font-medium">{record.invoice_count ?? 0}</span> · Delivery projects:{' '}
            <span className="mono font-medium">{record.project_count ?? 0}</span>
          </div>
          {cancelled ? (
            <div className="text-[12.5px] muted">Cancelled sales orders cannot raise invoices or delivery projects.</div>
          ) : (
            <div className="flex flex-wrap gap-2">
              {can('invoices:write') ? (
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={createInvoice.isPending}
                  onClick={() => createInvoice.mutate()}
                >
                  <FileDown size={14} /> {createInvoice.isPending ? 'Creating…' : 'Create invoice'}
                </button>
              ) : null}
              {can('projects:write') ? (
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={createProject.isPending}
                  onClick={() => setLaunchOpen(true)}
                >
                  <FolderKanban size={14} /> Launch project &amp; divide milestones
                </button>
              ) : null}
            </div>
          )}
        </div>
      </div>

      <MilestonePlanModal
        open={launchOpen}
        title={`Launch Implementation Project · ${record.code ?? ''}`}
        submitLabel="Create project & divide value"
        isPending={createProject.isPending}
        showProjectName
        initialProjectName={
          record.account_name
            ? `${record.account_name} — Implementation (${record.code})`
            : `Delivery for ${record.code}`
        }
        initialFinalValue={orderValue}
        initialPartnerId={record.partner_id}
        initialPartnerSharePct={record.partner_share_pct}
        initialPartnerNotes={record.partner_share_notes}
        onClose={() => setLaunchOpen(false)}
        onSubmit={(payload) => createProject.mutate(payload)}
      />
    </>
  );
}

export default function SalesOrders() {
  return (
    <ResourcePage
      config={RESOURCES['sales-orders']}
      renderDrawerExtra={(record) => (record?.id ? <SalesOrderActions record={record} /> : null)}
    />
  );
}

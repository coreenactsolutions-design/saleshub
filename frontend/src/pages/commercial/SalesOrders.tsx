import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { FileDown, FolderKanban } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { RESOURCES } from '@/lib/resources';
import { ResourcePage } from '@/components/crud/ResourcePage';
import { useToast } from '@/components/ui/Primitives';

function SalesOrderActions({ record }: { record: any }) {
  const { can } = useAuth();
  const { push } = useToast();
  const navigate = useNavigate();
  const qc = useQueryClient();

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
    mutationFn: () => api<{ data: any }>(`/sales-orders/${record.id}/create-project`, { method: 'POST', body: {} }),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['sales-orders'] });
      qc.invalidateQueries({ queryKey: ['projects'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
      push(`Delivery project ${res.data?.code ?? ''} created`);
      if (res.data?.id) navigate(`/projects/${res.data.id}`);
    },
    onError: (e: any) => push(e.message ?? 'Could not create project', 'error'),
  });

  const cancelled = record.status === 'cancelled';

  return (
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
              onClick={() => createProject.mutate()}
            >
              <FolderKanban size={14} /> {createProject.isPending ? 'Creating…' : 'Create delivery project'}
            </button>
          ) : null}
        </div>
      )}
    </div>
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

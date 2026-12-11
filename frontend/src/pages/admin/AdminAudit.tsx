import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { Badge, Spinner } from '@/components/ui/Primitives';
import { fmtDateTime } from '@/lib/format';

export default function AdminAudit() {
  const [q, setQ] = useState('');
  const audit = useQuery({
    queryKey: ['admin-audit', q],
    queryFn: () => api<{ data: any[] }>(`/admin/audit${q ? `?q=${encodeURIComponent(q)}` : ''}`),
  });

  if (audit.isLoading) return <Spinner />;
  const rows = audit.data?.data ?? [];

  return (
    <div>
      <div className="page-head">
        <div>
          <h1 className="page-title">Audit log</h1>
          <p className="page-sub">Append-only trail of every create, update, approval and deletion.</p>
        </div>
        <input className="input" style={{ width: 260 }} placeholder="Search action or person…" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>

      <div className="card">
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr><th>When</th><th>Who</th><th>Entity</th><th>Action</th><th>Summary</th><th>IP</th></tr>
            </thead>
            <tbody>
              {rows.map((a) => (
                <tr key={a.id} style={{ cursor: 'default' }}>
                  <td className="muted whitespace-nowrap">{fmtDateTime(a.created_at)}</td>
                  <td>{a.user_name ?? 'System'}</td>
                  <td><span className="badge">{a.entity}</span></td>
                  <td><Badge value={a.action} /></td>
                  <td>{a.summary ?? '—'}</td>
                  <td className="muted mono">{a.ip ?? '—'}</td>
                </tr>
              ))}
              {!rows.length ? <tr><td colSpan={6} className="text-center muted py-6">No audit entries.</td></tr> : null}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

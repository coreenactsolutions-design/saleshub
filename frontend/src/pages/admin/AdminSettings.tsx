import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { Spinner, useToast } from '@/components/ui/Primitives';
import { fmtDate, titleCase } from '@/lib/format';

export default function AdminSettings() {
  const { can, refresh, me } = useAuth();
  const { push } = useToast();
  const settings = useQuery({ queryKey: ['admin-settings'], queryFn: () => api<{ data: any }>('/admin/settings') });
  const [form, setForm] = useState<Record<string, any> | null>(null);

  const save = useMutation({
    mutationFn: () => api('/admin/settings', { method: 'PATCH', body: form }),
    onSuccess: () => { push('Workspace settings saved'); void refresh(); },
    onError: (e: any) => push(e.message, 'error'),
  });

  if (settings.isLoading) return <Spinner />;
  const tenant = settings.data?.data?.tenant ?? {};
  const values = form ?? tenant;
  const set = (k: string, v: any) => setForm({ ...values, [k]: v });

  return (
    <div>
      <div className="page-head">
        <div>
          <h1 className="page-title">Workspace settings</h1>
          <p className="page-sub">Legal identity, GST registration and branding used on invoices.</p>
        </div>
        {can('tenants:write') ? (
          <button className="btn btn-primary btn-sm" disabled={!form || save.isPending} onClick={() => save.mutate()}>
            {save.isPending ? 'Saving…' : 'Save changes'}
          </button>
        ) : null}
      </div>

      <div className="grid" style={{ gridTemplateColumns: 'minmax(0, 1.2fr) minmax(0, 1fr)' }}>
        <div className="card card-pad">
          <div className="text-[14px] font-semibold mb-4">Business identity</div>
          <div className="grid grid-cols-2 gap-3">
            <div className="col-span-2">
              <label className="label">Workspace name</label>
              <input className="input" value={values.name ?? ''} onChange={(e) => set('name', e.target.value)} />
            </div>
            <div className="col-span-2">
              <label className="label">Legal name</label>
              <input className="input" value={values.legal_name ?? ''} onChange={(e) => set('legal_name', e.target.value)} />
            </div>
            <div>
              <label className="label">GSTIN</label>
              <input className="input mono" value={values.gstin ?? ''} onChange={(e) => set('gstin', e.target.value)} />
            </div>
            <div>
              <label className="label">PAN</label>
              <input className="input mono" value={values.pan ?? ''} onChange={(e) => set('pan', e.target.value)} />
            </div>
            <div className="col-span-2">
              <label className="label">Registered address</label>
              <input className="input" value={values.address_line1 ?? ''} onChange={(e) => set('address_line1', e.target.value)} />
            </div>
            <div>
              <label className="label">City</label>
              <input className="input" value={values.city ?? ''} onChange={(e) => set('city', e.target.value)} />
            </div>
            <div>
              <label className="label">State</label>
              <input className="input" value={values.state ?? ''} onChange={(e) => set('state', e.target.value)} />
            </div>
            <div>
              <label className="label">GST state code</label>
              <input className="input" value={values.state_code ?? ''} onChange={(e) => set('state_code', e.target.value)} />
            </div>
            <div>
              <label className="label">PIN code</label>
              <input className="input" value={values.pincode ?? ''} onChange={(e) => set('pincode', e.target.value)} />
            </div>
          </div>
        </div>

        <div className="space-y-4">
          <div className="card card-pad">
            <div className="text-[14px] font-semibold mb-3">Branding</div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label">Brand colour</label>
                <input className="input" type="color" value={values.brand_color ?? '#4f46e5'} onChange={(e) => set('brand_color', e.target.value)} style={{ padding: 4 }} />
              </div>
              <div>
                <label className="label">Logo initials</label>
                <input className="input" value={values.logo_initials ?? ''} onChange={(e) => set('logo_initials', e.target.value.toUpperCase())} maxLength={3} />
              </div>
            </div>
          </div>

          <div className="card card-pad">
            <div className="text-[14px] font-semibold mb-3">Subscription</div>
            <dl className="kv" style={{ gridTemplateColumns: '110px 1fr' }}>
              <dt>Plan</dt><dd>{titleCase(me?.subscription?.plan ?? '—')}</dd>
              <dt>Seats</dt><dd>{me?.subscription?.seats_used}/{me?.subscription?.seats}</dd>
              <dt>Renews</dt><dd>{fmtDate(me?.subscription?.renews_on)}</dd>
              <dt>Mode</dt><dd>{me?.tenant?.mode === 'internal' ? 'Internal workspace' : 'SaaS tenant'}</dd>
            </dl>
            <div className="mt-3 flex flex-wrap gap-1">
              {(me?.entitlements ?? []).map((m) => <span key={m} className="badge badge-brand">{titleCase(m)}</span>)}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

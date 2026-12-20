import { useRef, useState, type ChangeEvent } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, ImagePlus, Palette, RotateCcw, Sparkles, Upload } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { Badge, Spinner, useToast } from '@/components/ui/Primitives';
import { COMPANY_DEFAULT_LOGO, CompanyLogoMark, resolveBrandColor, resolveCompanyLogoUrl } from '@/components/ui/CompanyBrand';
import { PALETTE_LIST, normalizePaletteId, type PaletteId } from '@/lib/themePalettes';
import { fmtDate, inr, titleCase } from '@/lib/format';
import { formatRupees } from '@/lib/pricing';

export default function AdminSettings() {
  const { can, refresh, me, palette, applyPalette } = useAuth();
  const { push } = useToast();
  const qc = useQueryClient();
  const settings = useQuery({ queryKey: ['admin-settings'], queryFn: () => api<{ data: any }>('/admin/settings') });
  const [form, setForm] = useState<Record<string, any> | null>(null);
  const logoInputRef = useRef<HTMLInputElement | null>(null);

  const save = useMutation({
    mutationFn: () => api('/admin/settings', { method: 'PATCH', body: form }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['admin-settings'] });
      await qc.invalidateQueries({ queryKey: ['invoice'] });
      await qc.invalidateQueries({ queryKey: ['quotation'] });
      setForm(null);
      push('Workspace settings saved');
      void refresh();
    },
    onError: (e: any) => push(e.message, 'error'),
  });

  const switchPlan = useMutation({
    mutationFn: (plan: string) => api<{ data: any }>('/admin/subscription', { method: 'POST', body: { plan } }),
    onSuccess: async (res) => {
      await qc.invalidateQueries({ queryKey: ['admin-settings'] });
      await qc.invalidateQueries({ queryKey: ['admin-plan-requests'] });
      await refresh();
      if (res?.data?.pendingApproval) {
        push('Plan change request sent to Super Admin for approval');
      } else {
        push('Subscription plan updated');
      }
    },
    onError: (e: any) => push(e.message ?? 'Could not update plan', 'error'),
  });

  if (settings.isLoading) return <Spinner />;
  const tenant = settings.data?.data?.tenant ?? {};
  const sub = settings.data?.data?.subscription ?? me?.subscription ?? {};
  const pendingPlanRequest = settings.data?.data?.pendingPlanRequest ?? null;
  const plans: any[] = settings.data?.data?.plans ?? [];
  const isSuperAdmin = Boolean(me?.user?.is_platform_admin);
  const values = form ?? tenant;
  const invSettings: Record<string, any> = (values.settings && typeof values.settings === 'object') ? values.settings : {};
  const set = (k: string, v: any) => setForm({ ...values, [k]: v });
  const setSetting = (k: string, v: any) => setForm({ ...values, settings: { ...invSettings, [k]: v } });
  const setSettingsPatch = (patch: Record<string, any>) => setForm({ ...values, settings: { ...invSettings, ...patch } });
  const previewColor = resolveBrandColor(values.brand_color);
  const previewLogoUrl = resolveCompanyLogoUrl(invSettings);
  const activePaletteId: PaletteId = normalizePaletteId(invSettings.color_palette ?? palette);

  const handleSelectPalette = (nextPalette: PaletteId, primaryHex: string, name: string) => {
    applyPalette(nextPalette);
    setForm({
      ...values,
      brand_color: primaryHex,
      settings: { ...invSettings, color_palette: nextPalette },
    });
    push(`Previewing "${name}" palette — click Save changes to apply for everyone in this workspace`);
  };

  const handleLogoUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      push('Please choose a PNG, JPG, SVG, or WebP image file.', 'error');
      return;
    }
    if (file.size > 300 * 1024) {
      push('Logo image must be under 300 KB. Resize or provide a hosted path instead.', 'error');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setSettingsPatch({ logo_url: reader.result, hide_company_logo: false });
        push('Logo preview updated — click Save changes to publish across invoices & reports');
      }
    };
    reader.readAsDataURL(file);
  };

  return (
    <div>
      <div className="page-head">
        <div>
          <h1 className="page-title">Workspace settings</h1>
          <p className="page-sub">Legal identity, GST registration, branding and SaaS subscription.</p>
        </div>
        {can('tenants:write') ? (
          <button className="btn btn-primary btn-sm" disabled={!form || save.isPending} onClick={() => save.mutate()}>
            {save.isPending ? 'Saving…' : 'Save changes'}
          </button>
        ) : null}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] gap-3.5 items-start">
        <div className="card card-pad">
          <div className="text-[14px] font-semibold mb-4">Business identity</div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">
              <label className="label">Workspace name</label>
              <input className="input" value={values.name ?? ''} onChange={(e) => set('name', e.target.value)} />
            </div>
            <div className="sm:col-span-2">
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
            <div className="sm:col-span-2">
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
            <div className="text-[14px] font-semibold mb-3">Branding & invoice identity</div>
            <div className="rounded-xl border p-3.5 mb-3" style={{ borderColor: 'var(--line)', background: '#ffffff', color: '#111827' }}>
              <div style={{ height: 4, background: previewColor, borderRadius: 4, marginBottom: 10 }} />
              <div className="flex flex-wrap items-center gap-3">
                <CompanyLogoMark
                  logoUrl={previewLogoUrl}
                  name={values.legal_name || values.name}
                  initials={values.logo_initials}
                  brandColor={previewColor}
                  height={34}
                  onWhiteSurface
                />
                <div className="min-w-0 flex-1">
                  <div className="text-[14px] font-bold truncate">{values.legal_name || values.name || 'Workspace Legal Name'}</div>
                  <div className="text-[11px] text-[#525866] truncate">
                    {invSettings.invoice_tagline || `GSTIN ${values.gstin || '—'} · Report & Invoice header preview`}
                  </div>
                </div>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <label className="label">Company logo (invoices, quotations & reports)</label>
                <div className="flex flex-wrap gap-2">
                  <input
                    className="input flex-1 min-w-[200px]"
                    value={invSettings.hide_company_logo ? '' : (invSettings.logo_url ?? COMPANY_DEFAULT_LOGO)}
                    onChange={(e) => setSettingsPatch({ logo_url: e.target.value, hide_company_logo: false })}
                    placeholder={COMPANY_DEFAULT_LOGO}
                  />
                  <input
                    ref={logoInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/svg+xml"
                    className="hidden"
                    onChange={handleLogoUpload}
                  />
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => logoInputRef.current?.click()}
                  >
                    <Upload size={13} /> Upload
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => setSettingsPatch({ logo_url: COMPANY_DEFAULT_LOGO, hide_company_logo: false })}
                    title="Apply Coreenact Solutions logo"
                  >
                    <ImagePlus size={13} /> Coreenact logo
                  </button>
                  {previewLogoUrl ? (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => setSettingsPatch({ logo_url: null, hide_company_logo: true })}
                      title="Use monogram initials instead of logo"
                    >
                      <RotateCcw size={13} /> Use initials
                    </button>
                  ) : null}
                </div>
                <div className="hint">Used on Tax Invoices, Proformas, Quotations, BI/GST/Productivity Reports & Customer Portal.</div>
              </div>
              <div className="sm:col-span-2 pt-2 mt-1" style={{ borderTop: '1px solid var(--line)' }}>
                <label className="label flex items-center gap-1.5">
                  <Palette size={13} style={{ color: 'var(--brand)' }} />
                  Application colour theme palette
                </label>
                <div className="grid grid-cols-1 gap-2.5">
                  {PALETTE_LIST.map((p) => {
                    const selected = activePaletteId === p.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => handleSelectPalette(p.id, p.primaryHex, p.name)}
                        className="text-left rounded-xl p-3 transition-all cursor-pointer"
                        style={{
                          background: selected ? 'var(--brand-soft)' : 'var(--surface-2)',
                          border: selected ? '1.5px solid var(--brand)' : '1px solid var(--line)',
                        }}
                      >
                        <div className="flex items-start justify-between gap-2.5">
                          <div className="flex items-center gap-3 min-w-0">
                            {/* Mini app layout swatch preview */}
                            <div
                              className="rounded-lg overflow-hidden shrink-0 border flex"
                              style={{ width: 48, height: 34, borderColor: 'rgba(15,23,42,0.12)', background: p.preview.canvas }}
                              aria-hidden="true"
                            >
                              <div style={{ width: 12, background: p.preview.sidebar, borderRight: '1px solid rgba(15,23,42,0.08)' }} />
                              <div className="flex-1 p-1 flex flex-col justify-between">
                                <div className="h-2.5 rounded-sm" style={{ background: p.preview.primary }} />
                                <div className="flex gap-1">
                                  <div className="h-2 flex-1 rounded-sm" style={{ background: p.preview.card }} />
                                  <div className="h-2 w-2.5 rounded-sm" style={{ background: p.preview.accent }} />
                                </div>
                              </div>
                            </div>
                            <div className="min-w-0">
                              <div className="text-[13px] font-bold flex items-center gap-1.5" style={{ color: 'var(--ink)' }}>
                                {p.name}
                                {selected ? <span className="badge badge-brand text-[10px] py-0 px-1.5">Active</span> : null}
                              </div>
                              <div className="text-[11.5px] muted leading-snug mt-0.5">{p.description}</div>
                            </div>
                          </div>
                          {selected ? (
                            <span
                              className="w-5 h-5 rounded-full grid place-items-center shrink-0 mt-0.5"
                              style={{ background: 'var(--brand)', color: 'var(--on-violet)' }}
                            >
                              <Check size={12} strokeWidth={2.8} />
                            </span>
                          ) : null}
                        </div>
                        <div className="flex flex-wrap gap-1.5 mt-2.5">
                          {p.swatches.map((sw) => (
                            <span
                              key={sw.hex}
                              className="inline-flex items-center gap-1.5 px-1.5 py-0.5 rounded-md text-[10.5px] mono font-medium"
                              style={{ background: 'var(--surface)', border: '1px solid var(--line)', color: 'var(--ink-soft)' }}
                              title={sw.name}
                            >
                              <span
                                className="w-3 h-3 rounded-sm shrink-0 border"
                                style={{ background: sw.hex, borderColor: 'rgba(15,23,42,0.12)' }}
                              />
                              {sw.name}
                              <span className="opacity-65">{sw.hex}</span>
                            </span>
                          ))}
                        </div>
                      </button>
                    );
                  })}
                </div>
                <div className="hint">
                  Applies instantaneously across all sections, sidebar, buttons, KPI cards, charts, and invoice branding. Click Save changes to persist for all users.
                </div>
              </div>
              <div>
                <label className="label">Brand colour (invoices & accent)</label>
                <input className="input" type="color" value={previewColor} onChange={(e) => set('brand_color', e.target.value)} style={{ padding: 4 }} />
              </div>
              <div>
                <label className="label">Logo initials (fallback)</label>
                <input className="input" value={values.logo_initials ?? ''} onChange={(e) => set('logo_initials', e.target.value.toUpperCase())} maxLength={3} />
              </div>
              <div className="sm:col-span-2">
                <label className="label">Invoice header tagline</label>
                <input
                  className="input"
                  value={invSettings.invoice_tagline ?? ''}
                  onChange={(e) => setSetting('invoice_tagline', e.target.value)}
                  placeholder="Enterprise Commercial & Technology Solutions"
                />
              </div>
              <div>
                <label className="label">Signatory name</label>
                <input
                  className="input"
                  value={invSettings.signatory_name ?? ''}
                  onChange={(e) => setSetting('signatory_name', e.target.value)}
                  placeholder="Authorised person"
                />
              </div>
              <div>
                <label className="label">Signatory title</label>
                <input
                  className="input"
                  value={invSettings.signatory_title ?? ''}
                  onChange={(e) => setSetting('signatory_title', e.target.value)}
                  placeholder="Director / Finance Head"
                />
              </div>
            </div>
          </div>

          <div className="card card-pad">
            <div className="text-[14px] font-semibold mb-3">Bank & invoice remittance</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <label className="label">Beneficiary account name</label>
                <input
                  className="input"
                  value={invSettings.bank_account_name ?? ''}
                  onChange={(e) => setSetting('bank_account_name', e.target.value)}
                  placeholder={values.legal_name || 'Same as legal name'}
                />
              </div>
              <div>
                <label className="label">Bank name</label>
                <input
                  className="input"
                  value={invSettings.bank_name ?? ''}
                  onChange={(e) => setSetting('bank_name', e.target.value)}
                  placeholder="HDFC Bank"
                />
              </div>
              <div>
                <label className="label">Branch</label>
                <input
                  className="input"
                  value={invSettings.bank_branch ?? ''}
                  onChange={(e) => setSetting('bank_branch', e.target.value)}
                  placeholder="MG Road, Bengaluru"
                />
              </div>
              <div>
                <label className="label">Account number</label>
                <input
                  className="input mono"
                  value={invSettings.bank_account_no ?? ''}
                  onChange={(e) => setSetting('bank_account_no', e.target.value)}
                  placeholder="50200012345678"
                />
              </div>
              <div>
                <label className="label">IFSC code</label>
                <input
                  className="input mono"
                  value={invSettings.bank_ifsc ?? ''}
                  onChange={(e) => setSetting('bank_ifsc', e.target.value.toUpperCase())}
                  placeholder="HDFC0000123"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="label">UPI ID (optional)</label>
                <input
                  className="input mono"
                  value={invSettings.upi_id ?? ''}
                  onChange={(e) => setSetting('upi_id', e.target.value)}
                  placeholder="billing@company"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="label">Default invoice terms</label>
                <textarea
                  className="textarea"
                  rows={2}
                  value={invSettings.invoice_terms ?? ''}
                  onChange={(e) => setSetting('invoice_terms', e.target.value)}
                  placeholder="Payment due within 30 days. Interest at 18% p.a. may apply after due date."
                />
              </div>
              <div className="sm:col-span-2">
                <label className="inline-flex items-center gap-2 text-[12.5px] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={invSettings.show_flo_badge !== false}
                    onChange={(e) => setSetting('show_flo_badge', e.target.checked)}
                  />
                  Show Flo360 branding colophon in printed invoice footer
                </label>
              </div>
            </div>
          </div>

          <div className="card card-pad">
            <div className="flex items-center justify-between mb-3">
              <div className="text-[14px] font-semibold">Subscription</div>
              <Badge value={tenant.status ?? sub.status ?? 'active'} />
            </div>
            <dl className="kv" style={{ gridTemplateColumns: '110px 1fr' }}>
              <dt>Plan</dt><dd>{titleCase(sub.plan ?? '—')}</dd>
              <dt>Seats</dt><dd>{sub.seats_used ?? 0}/{sub.seats ?? 0}</dd>
              <dt>MRR</dt><dd>{Number(sub.mrr ?? 0) > 0 ? `${inr(sub.mrr)}/mo` : 'Internal / Free'}</dd>
              <dt>Renews</dt><dd>{fmtDate(sub.renews_on ?? tenant.trial_ends_on)}</dd>
              <dt>Mode</dt><dd>{me?.tenant?.mode === 'internal' ? 'Internal workspace' : 'SaaS tenant'}</dd>
            </dl>
            <div className="mt-3 flex flex-wrap gap-1">
              {(me?.entitlements ?? []).map((m) => <span key={m} className="badge badge-brand">{titleCase(m)}</span>)}
            </div>
          </div>
        </div>
      </div>

      {(me?.tenant?.mode === 'saas' || isSuperAdmin) && plans.length > 0 ? (
        <div className="card card-pad mt-4">
          <div className="flex items-center justify-between gap-3 flex-wrap mb-1">
            <div className="flex items-center gap-2">
              <Sparkles size={15} style={{ color: 'var(--brand)' }} />
              <div className="text-[14px] font-semibold">Plans &amp; billing</div>
            </div>
            {isSuperAdmin ? (
              <Link to="/admin/pricing" className="btn btn-sm">
                Manage pricing, limits &amp; AI credits
              </Link>
            ) : null}
          </div>
          <p className="text-[12.5px] muted mb-4">
            {isSuperAdmin
              ? 'Switch workspace plans anytime or open Commercial Pricing to update prices, user limits, and AI credits across Flo360.'
              : 'Request a plan change anytime. Changes take effect once approved by the Super Admin. Prices exclude applicable GST.'}
          </p>
          {pendingPlanRequest ? (
            <div
              className="rounded-xl px-4 py-3 mb-4 flex items-center justify-between gap-3 flex-wrap"
              style={{ background: 'var(--warning-soft)', border: '1px solid color-mix(in srgb, var(--warning) 40%, var(--line))' }}
            >
              <div className="text-[12.5px]">
                <span className="font-semibold">Pending Super Admin approval:</span>{' '}
                switch from <strong>{titleCase(pendingPlanRequest.current_plan)}</strong> to{' '}
                <strong>{titleCase(pendingPlanRequest.requested_plan)}</strong> ({pendingPlanRequest.requested_seats} seats)
              </div>
              <span className="badge badge-warning">Pending</span>
            </div>
          ) : null}
          <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 230px), 1fr))' }}>
            {plans.map((p) => {
              const isCurrent = (sub.plan ?? tenant.plan) === p.code;
              const isRequested = pendingPlanRequest?.requested_plan === p.code;
              return (
                <div
                  key={p.code}
                  className="rounded-xl p-4 flex flex-col justify-between"
                  style={{
                    border: isCurrent ? '1.5px solid var(--brand)' : '1px solid var(--line)',
                    background: isCurrent ? 'var(--brand-soft)' : 'var(--surface-2)',
                  }}
                >
                  <div>
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-[14px] font-semibold">{p.name}</span>
                      {isCurrent ? <span className="badge badge-brand">Current</span> : null}
                      {!isCurrent && p.isPopular ? <span className="badge badge-success">Popular</span> : null}
                      {!isCurrent && isRequested ? <span className="badge badge-warning">Requested</span> : null}
                    </div>
                    <div className="text-[20px] font-bold mt-1 tabular-nums">
                      {p.isCustom ? (
                        'Custom pricing'
                      ) : (
                        <>
                          {formatRupees(p.annualPricePerUser)}
                          <span className="text-[12px] font-normal muted"> /user/mo</span>
                        </>
                      )}
                    </div>
                    <div className="text-[12px] muted mt-1">{p.tagline}</div>
                    <div className="mt-3 space-y-1 text-[12px]">
                      <div className="flex items-center gap-1.5"><Check size={12} /> Up to {p.maxUsers ?? p.seats} users</div>
                      <div className="flex items-center gap-1.5">
                        <Check size={12} />{' '}
                        {Number(p.aiMonthlyCredits ?? 0) > 0
                          ? `${Number(p.aiMonthlyCredits).toLocaleString('en-IN')} AI credits/mo`
                          : 'Core CRM suite'}
                      </div>
                      <div className="flex items-center gap-1.5"><Check size={12} /> {p.modules.length} modules included</div>
                    </div>
                  </div>
                  {can('tenants:write') && me?.tenant?.mode === 'saas' ? (
                    <button
                      className={`btn btn-sm mt-4 w-full ${isCurrent || pendingPlanRequest ? '' : 'btn-primary'}`}
                      disabled={isCurrent || Boolean(pendingPlanRequest) || switchPlan.isPending}
                      title={pendingPlanRequest && !isCurrent && !isRequested ? 'Another plan change request is currently pending' : undefined}
                      onClick={() => switchPlan.mutate(p.code)}
                    >
                      {isCurrent
                        ? 'Active plan'
                        : isRequested
                          ? 'Awaiting approval'
                          : switchPlan.isPending && switchPlan.variables === p.code
                            ? 'Submitting…'
                            : isSuperAdmin
                              ? `Switch to ${p.shortName ?? p.name}`
                              : `Request ${p.shortName ?? p.name}`}
                    </button>
                  ) : null}
                </div>
              );
            })}
          </div>
        </div>
      ) : null}
    </div>
  );
}

import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BadgeIndianRupee, Check, ExternalLink, Plus, Save, ShieldCheck, Sparkles, Star, Trash2, Users,
} from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { Spinner, useToast } from '@/components/ui/Primitives';
import { formatRupees, type PlanCode, type PlanFeatureFlags, type PricingAddon, type PricingPlan } from '@/lib/pricing';

interface AdminPricingPayload {
  plans: PricingPlan[];
  addons: PricingAddon[];
  gstNote: string;
  addonsNote: string;
  allModules: Array<{ key: string; label: string; description?: string }>;
}

const FEATURE_FLAG_META: Array<{ key: keyof PlanFeatureFlags; label: string; group: string }> = [
  { key: 'multi_pipeline', label: 'Multiple sales pipelines', group: 'Sales & CRM' },
  { key: 'advanced_lead_allocation', label: 'Advanced lead allocation', group: 'Sales & CRM' },
  { key: 'custom_workflows', label: 'Custom fields & workflows', group: 'Sales & CRM' },
  { key: 'custom_dashboards', label: 'Custom dashboards', group: 'Sales & CRM' },
  { key: 'multi_branch', label: 'Multi-branch & territories', group: 'Sales & CRM' },
  { key: 'google_sheets_sync', label: 'Google Sheets two-way sync', group: 'Integrations & Security' },
  { key: 'google_sheets_advanced', label: 'Advanced Google Sheets controls', group: 'Integrations & Security' },
  { key: 'api_access', label: 'Advanced API access', group: 'Integrations & Security' },
  { key: 'audit_logs', label: 'Audit logs', group: 'Integrations & Security' },
  { key: 'priority_support', label: 'Priority support', group: 'Integrations & Security' },
  { key: 'ai_recommendations', label: 'AI lead & task recommendations', group: 'AI Intelligence' },
  { key: 'opportunity_insights', label: 'Opportunity insights', group: 'AI Intelligence' },
  { key: 'ai_assistant', label: 'AI sales assistant & agents', group: 'AI Intelligence' },
  { key: 'predictive_lead_scoring', label: 'Predictive lead scoring', group: 'AI Intelligence' },
  { key: 'sales_forecasting', label: 'Sales forecasting', group: 'AI Intelligence' },
];

export default function AdminPricing() {
  const { me } = useAuth();
  const { push } = useToast();
  const qc = useQueryClient();

  const isSuperAdmin = Boolean(me?.user?.is_platform_admin);
  const pricingQuery = useQuery({
    queryKey: ['admin-pricing'],
    queryFn: () => api<{ data: AdminPricingPayload }>('/admin/pricing'),
    enabled: isSuperAdmin,
  });

  const plans = pricingQuery.data?.data?.plans ?? [];
  const addons = pricingQuery.data?.data?.addons ?? [];
  const allModules = pricingQuery.data?.data?.allModules ?? [];

  const [selectedCode, setSelectedCode] = useState<PlanCode>('growth');
  const [draft, setDraft] = useState<PricingPlan | null>(null);
  const [featuresText, setFeaturesText] = useState('');
  const [syncExistingTenants, setSyncExistingTenants] = useState(true);

  const [editingAddonId, setEditingAddonId] = useState<string | null>(null);
  const [addonForm, setAddonForm] = useState<{
    name: string;
    priceLabel: string;
    billingType: PricingAddon['billingType'];
    description: string;
  }>({ name: '', priceLabel: '', billingType: 'monthly', description: '' });

  const [newAddon, setNewAddon] = useState<{
    name: string;
    priceLabel: string;
    billingType: PricingAddon['billingType'];
    description: string;
  }>({ name: '', priceLabel: '', billingType: 'monthly', description: '' });

  useEffect(() => {
    const found = plans.find((p) => p.code === selectedCode) ?? plans[0];
    if (found) {
      setDraft({ ...found, featureFlags: { ...found.featureFlags }, modules: [...found.modules] });
      setFeaturesText(found.features.join('\n'));
    }
  }, [selectedCode, pricingQuery.data]);

  const savePlan = useMutation({
    mutationFn: async () => {
      if (!draft) return;
      const cleanedFeatures = featuresText
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean);
      return api<{ data: PricingPlan }>(`/admin/pricing/plans/${draft.code}`, {
        method: 'PATCH',
        body: {
          name: draft.name,
          shortName: draft.shortName,
          tagline: draft.tagline,
          badgeText: draft.isPopular ? (draft.badgeText || 'Most popular') : draft.badgeText,
          isPopular: draft.isPopular,
          isCustom: draft.isCustom,
          annualPricePerUser: Number(draft.annualPricePerUser || 0),
          monthlyPricePerUser: Number(draft.monthlyPricePerUser || 0),
          annualTotalPerUser: draft.isCustom ? 0 : Number(draft.annualPricePerUser || 0) * 12,
          seats: Number(draft.seats || 5),
          maxUsers: Number(draft.maxUsers || draft.seats || 5),
          trialDays: Number(draft.trialDays || 14),
          modules: draft.modules,
          features: cleanedFeatures,
          featureFlags: draft.featureFlags,
          aiTier: draft.aiTier,
          aiMonthlyCredits: Number(draft.aiMonthlyCredits || 0),
          aiMonthlyTokenLimit: Number(draft.aiMonthlyTokenLimit || 0),
          aiAgentsEnabled: Boolean(draft.aiAgentsEnabled),
          ctaLabel: draft.ctaLabel,
          isActive: draft.isActive,
          syncExistingTenants,
        },
      });
    },
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['admin-pricing'] }),
        qc.invalidateQueries({ queryKey: ['public-pricing'] }),
        qc.invalidateQueries({ queryKey: ['admin-settings'] }),
      ]);
      push(`Saved ${draft?.name ?? selectedCode} — live on Pricing page and backend enforcement`);
    },
    onError: (err: any) => push(err?.message ?? 'Could not save plan', 'error'),
  });

  const saveAddon = useMutation({
    mutationFn: (id: string) =>
      api(`/admin/pricing/addons/${id}`, { method: 'PATCH', body: addonForm }),
    onSuccess: async () => {
      setEditingAddonId(null);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['admin-pricing'] }),
        qc.invalidateQueries({ queryKey: ['public-pricing'] }),
      ]);
      push('Add-on service updated');
    },
    onError: (err: any) => push(err?.message ?? 'Could not update add-on', 'error'),
  });

  const createAddon = useMutation({
    mutationFn: () => api('/admin/pricing/addons', { method: 'POST', body: newAddon }),
    onSuccess: async () => {
      setNewAddon({ name: '', priceLabel: '', billingType: 'monthly', description: '' });
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['admin-pricing'] }),
        qc.invalidateQueries({ queryKey: ['public-pricing'] }),
      ]);
      push('Add-on service added');
    },
    onError: (err: any) => push(err?.message ?? 'Could not create add-on', 'error'),
  });

  const deleteAddon = useMutation({
    mutationFn: (id: string) => api(`/admin/pricing/addons/${id}`, { method: 'DELETE' }),
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['admin-pricing'] }),
        qc.invalidateQueries({ queryKey: ['public-pricing'] }),
      ]);
      push('Add-on service removed');
    },
    onError: (err: any) => push(err?.message ?? 'Could not remove add-on', 'error'),
  });

  if (!isSuperAdmin) {
    return (
      <div className="card empty">
        <div className="serif text-[22px]">Super Admin access required</div>
        <div className="text-[13px] mt-1 muted">
          Only platform administrators can edit commercial subscription pricing, user limits, and AI credit allowances.
        </div>
      </div>
    );
  }

  if (pricingQuery.isLoading || !draft) return <Spinner label="Loading commercial pricing catalog" />;

  const toggleFlag = (key: keyof PlanFeatureFlags) => {
    setDraft((prev) =>
      prev
        ? {
            ...prev,
            featureFlags: { ...prev.featureFlags, [key]: !prev.featureFlags[key] },
          }
        : prev,
    );
  };

  const toggleModule = (modKey: string) => {
    setDraft((prev) => {
      if (!prev) return prev;
      const exists = prev.modules.includes(modKey);
      return {
        ...prev,
        modules: exists ? prev.modules.filter((m) => m !== modKey) : [...prev.modules, modKey],
      };
    });
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="page-head">
        <div>
          <h1 className="page-title">Commercial pricing &amp; plan limits</h1>
          <p className="page-sub">
            Live-edit Flo360 pricing, feature entitlements, user limits, and monthly AI credits without code deployment.
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <Link to="/pricing" className="btn btn-sm">
            <ExternalLink size={13} /> View live Pricing page
          </Link>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={savePlan.isPending}
            onClick={() => savePlan.mutate()}
          >
            <Save size={13} /> {savePlan.isPending ? 'Publishing…' : `Publish ${draft.shortName}`}
          </button>
        </div>
      </div>

      {/* Plan Selector Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        {plans.map((p) => {
          const active = p.code === selectedCode;
          return (
            <button
              key={p.code}
              type="button"
              onClick={() => setSelectedCode(p.code)}
              className="text-left rounded-2xl p-4 transition-all cursor-pointer"
              style={{
                background: active ? 'var(--surface)' : 'var(--surface-2)',
                border: active ? '2px solid var(--brand)' : '1px solid var(--line)',
              }}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[14.5px] font-bold" style={{ fontFamily: 'var(--display)' }}>
                  {p.name}
                </span>
                {p.isPopular ? (
                  <span
                    className="text-[10px] font-bold uppercase px-2 py-0.5 rounded"
                    style={{ background: 'var(--brand-soft)', color: 'var(--brand-ink)', border: '1px solid var(--line-strong)' }}
                  >
                    Popular
                  </span>
                ) : null}
              </div>
              <div className="mt-2 text-[22px] font-bold tabular-nums" style={{ fontFamily: 'var(--display)' }}>
                {p.isCustom ? 'Custom' : `${formatRupees(p.annualPricePerUser)}`}
                {!p.isCustom ? <span className="text-[12px] font-normal muted"> /user/mo</span> : null}
              </div>
              <div className="mt-2 flex items-center justify-between text-[11.5px] muted tabular-nums">
                <span className="inline-flex items-center gap-1"><Users size={11} /> Max {p.maxUsers}</span>
                <span className="inline-flex items-center gap-1"><Sparkles size={11} /> {p.aiMonthlyCredits.toLocaleString('en-IN')} cr</span>
              </div>
            </button>
          );
        })}
      </div>

      {/* Main Editor Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] gap-4 items-start">
        {/* Left: Pricing, Limits, AI Credits & Features List */}
        <div className="space-y-4">
          <div className="card card-pad">
            <div className="flex items-center justify-between gap-2 mb-4">
              <div className="flex items-center gap-2 text-[14.5px] font-semibold">
                <BadgeIndianRupee size={16} style={{ color: 'var(--brand)' }} />
                Pricing &amp; Commercial Identity ({draft.code})
              </div>
              <label className="inline-flex items-center gap-2 text-[12.5px] font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.isPopular}
                  onChange={(e) => setDraft({ ...draft, isPopular: e.target.checked })}
                />
                <Star size={13} /> Highlight as Most Popular
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="label">Plan display name</label>
                <input
                  className="input"
                  value={draft.name}
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                />
              </div>
              <div>
                <label className="label">CTA button label</label>
                <input
                  className="input"
                  value={draft.ctaLabel}
                  onChange={(e) => setDraft({ ...draft, ctaLabel: e.target.value })}
                />
              </div>
              <div className="sm:col-span-2">
                <label className="label">Tagline</label>
                <input
                  className="input"
                  value={draft.tagline}
                  onChange={(e) => setDraft({ ...draft, tagline: e.target.value })}
                />
              </div>

              <div className="sm:col-span-2">
                <label className="inline-flex items-center gap-2 text-[12.5px] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draft.isCustom}
                    onChange={(e) => setDraft({ ...draft, isCustom: e.target.checked })}
                  />
                  Custom pricing tier (hides numeric price and routes CTA to Contact Sales)
                </label>
              </div>

              {!draft.isCustom ? (
                <>
                  <div>
                    <label className="label">Annual price (₹ / user / month)</label>
                    <input
                      type="number"
                      min={0}
                      className="input mono"
                      value={draft.annualPricePerUser}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          annualPricePerUser: Math.max(0, Number(e.target.value)),
                          annualTotalPerUser: Math.max(0, Number(e.target.value)) * 12,
                        })
                      }
                    />
                    <div className="hint tabular-nums">
                      Annual billed total: {formatRupees(Number(draft.annualPricePerUser || 0) * 12)} / user / year
                    </div>
                  </div>
                  <div>
                    <label className="label">Monthly price (₹ / user / month)</label>
                    <input
                      type="number"
                      min={0}
                      className="input mono"
                      value={draft.monthlyPricePerUser}
                      onChange={(e) =>
                        setDraft({ ...draft, monthlyPricePerUser: Math.max(0, Number(e.target.value)) })
                      }
                    />
                    <div className="hint">Shown when visitor selects Monthly billing</div>
                  </div>
                </>
              ) : null}
            </div>
          </div>

          {/* User Limits & AI Allowances */}
          <div className="card card-pad">
            <div className="flex items-center gap-2 text-[14.5px] font-semibold mb-4">
              <Sparkles size={16} style={{ color: 'var(--brand)' }} />
              Backend Subscription Limits &amp; AI Allowances
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="label">Max users (enforced)</label>
                <input
                  type="number"
                  min={1}
                  className="input mono"
                  value={draft.maxUsers}
                  onChange={(e) => setDraft({ ...draft, maxUsers: Math.max(1, Number(e.target.value)) })}
                />
              </div>
              <div>
                <label className="label">Default seats</label>
                <input
                  type="number"
                  min={1}
                  className="input mono"
                  value={draft.seats}
                  onChange={(e) => setDraft({ ...draft, seats: Math.max(1, Number(e.target.value)) })}
                />
              </div>
              <div>
                <label className="label">Free trial days</label>
                <input
                  type="number"
                  min={1}
                  max={90}
                  className="input mono"
                  value={draft.trialDays}
                  onChange={(e) => setDraft({ ...draft, trialDays: Math.max(1, Number(e.target.value)) })}
                />
              </div>
              <div>
                <label className="label">Monthly AI credits</label>
                <input
                  type="number"
                  min={0}
                  className="input mono"
                  value={draft.aiMonthlyCredits}
                  onChange={(e) => setDraft({ ...draft, aiMonthlyCredits: Math.max(0, Number(e.target.value)) })}
                />
              </div>
              <div>
                <label className="label">Monthly AI token limit</label>
                <input
                  type="number"
                  min={0}
                  step={50000}
                  className="input mono"
                  value={draft.aiMonthlyTokenLimit}
                  onChange={(e) =>
                    setDraft({ ...draft, aiMonthlyTokenLimit: Math.max(0, Number(e.target.value)) })
                  }
                />
              </div>
              <div>
                <label className="label">AI tier label</label>
                <input
                  className="input"
                  value={draft.aiTier}
                  onChange={(e) => setDraft({ ...draft, aiTier: e.target.value })}
                />
              </div>
            </div>

            <div className="mt-4 flex flex-col gap-2">
              <label className="inline-flex items-center gap-2 text-[12.5px] cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.aiAgentsEnabled}
                  onChange={(e) => setDraft({ ...draft, aiAgentsEnabled: e.target.checked })}
                />
                Enable autonomous flo AI business agents (approval-queued)
              </label>
              <label className="inline-flex items-center gap-2 text-[12.5px] cursor-pointer">
                <input
                  type="checkbox"
                  checked={syncExistingTenants}
                  onChange={(e) => setSyncExistingTenants(e.target.checked)}
                />
                Sync updated user limits &amp; enabled modules to existing SaaS workspaces on this plan
              </label>
            </div>
          </div>

          {/* Marketing Features Checklist */}
          <div className="card card-pad">
            <div className="text-[14.5px] font-semibold mb-1">Public pricing checklist (one feature per line)</div>
            <p className="text-[12px] muted mb-3">
              Displayed immediately under “What’s included” on the public Pricing page and Homepage.
            </p>
            <textarea
              className="textarea font-mono text-[12.5px]"
              rows={10}
              value={featuresText}
              onChange={(e) => setFeaturesText(e.target.value)}
            />
          </div>
        </div>

        {/* Right: Backend Feature Enforcement Flags & Module Entitlements */}
        <div className="space-y-4">
          <div className="card card-pad">
            <div className="flex items-center gap-2 text-[14.5px] font-semibold mb-1">
              <ShieldCheck size={16} style={{ color: 'var(--brand)' }} />
              Server-Side Feature Enforcement Flags
            </div>
            <p className="text-[12px] muted mb-4">
              Enforced directly on backend API endpoints (AI assistant, predictive scoring, Google Sheets two-way sync, etc.). Active 14-day trials automatically unlock Professional features.
            </p>

            {['Sales & CRM', 'Integrations & Security', 'AI Intelligence'].map((group) => (
              <div key={group} className="mb-4 last:mb-0">
                <div className="text-[11px] font-bold uppercase tracking-wider muted mb-2">{group}</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {FEATURE_FLAG_META.filter((f) => f.group === group).map((flag) => {
                    const enabled = Boolean(draft.featureFlags[flag.key]);
                    return (
                      <button
                        key={flag.key}
                        type="button"
                        onClick={() => toggleFlag(flag.key)}
                        className="flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-[12.5px] transition-colors cursor-pointer"
                        style={{
                          background: enabled ? 'var(--brand-soft)' : 'var(--surface-2)',
                          border: enabled ? '1px solid var(--brand)' : '1px solid var(--line)',
                        }}
                      >
                        <span className="font-medium truncate">{flag.label}</span>
                        <span
                          className="w-5 h-5 rounded-md grid place-items-center shrink-0"
                          style={{
                            background: enabled ? 'var(--brand)' : 'var(--surface-3)',
                            color: enabled ? '#ffffff' : 'var(--ink-muted)',
                          }}
                        >
                          {enabled ? <Check size={12} /> : null}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>

          <div className="card card-pad">
            <div className="text-[14.5px] font-semibold mb-1">Enabled CRM Modules</div>
            <p className="text-[12px] muted mb-3">
              Controls workspace navigation and route access for SaaS tenants on {draft.name}.
            </p>
            <div className="flex flex-wrap gap-2">
              {allModules.map((mod) => {
                const enabled = draft.modules.includes(mod.key);
                return (
                  <button
                    key={mod.key}
                    type="button"
                    onClick={() => toggleModule(mod.key)}
                    className="px-3 py-1.5 rounded-lg text-[12px] font-semibold transition-colors cursor-pointer"
                    style={{
                      background: enabled ? 'var(--brand)' : 'var(--surface-2)',
                      color: enabled ? '#ffffff' : 'var(--ink-soft)',
                      border: enabled ? '1px solid var(--brand)' : '1px solid var(--line)',
                    }}
                  >
                    {enabled ? '✓ ' : '+ '}
                    {mod.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Add-on Services Editor */}
      <div className="card card-pad">
        <div className="flex items-center justify-between gap-2 mb-4">
          <div>
            <div className="text-[15px] font-semibold">Add-on Services Catalog</div>
            <p className="text-[12.5px] muted">
              Manage optional add-on services displayed on the public Pricing page.
            </p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="table">
            <thead>
              <tr>
                <th>Add-on</th>
                <th>Price label</th>
                <th>Billing</th>
                <th>Description</th>
                <th className="text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {addons.map((addon) => {
                const isEditing = editingAddonId === addon.id;
                return (
                  <tr key={addon.id ?? addon.code}>
                    <td className="font-medium">
                      {isEditing ? (
                        <input
                          className="input"
                          value={addonForm.name}
                          onChange={(e) => setAddonForm({ ...addonForm, name: e.target.value })}
                        />
                      ) : (
                        addon.name
                      )}
                    </td>
                    <td className="mono font-semibold">
                      {isEditing ? (
                        <input
                          className="input mono"
                          value={addonForm.priceLabel}
                          onChange={(e) => setAddonForm({ ...addonForm, priceLabel: e.target.value })}
                        />
                      ) : (
                        addon.priceLabel
                      )}
                    </td>
                    <td>
                      {isEditing ? (
                        <select
                          className="select"
                          value={addonForm.billingType}
                          onChange={(e) =>
                            setAddonForm({ ...addonForm, billingType: e.target.value as PricingAddon['billingType'] })
                          }
                        >
                          <option value="monthly">Monthly</option>
                          <option value="one_time">One-time</option>
                          <option value="usage">Usage-based</option>
                          <option value="custom">Quotation</option>
                        </select>
                      ) : (
                        <span className="text-[12px] muted">{addon.billingType.replace('_', ' ')}</span>
                      )}
                    </td>
                    <td className="text-[12.5px] muted max-w-[360px]">
                      {isEditing ? (
                        <input
                          className="input"
                          value={addonForm.description}
                          onChange={(e) => setAddonForm({ ...addonForm, description: e.target.value })}
                        />
                      ) : (
                        addon.description
                      )}
                    </td>
                    <td className="text-right whitespace-nowrap">
                      {isEditing && addon.id ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            disabled={saveAddon.isPending}
                            onClick={() => saveAddon.mutate(addon.id!)}
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => setEditingAddonId(null)}
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => {
                              setEditingAddonId(addon.id ?? null);
                              setAddonForm({
                                name: addon.name,
                                priceLabel: addon.priceLabel,
                                billingType: addon.billingType,
                                description: addon.description,
                              });
                            }}
                          >
                            Edit
                          </button>
                          {addon.id ? (
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm btn-icon"
                              title="Remove add-on"
                              onClick={() => deleteAddon.mutate(addon.id!)}
                            >
                              <Trash2 size={13} />
                            </button>
                          ) : null}
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Quick Add New Add-on Row */}
        <div
          className="mt-4 pt-4 grid grid-cols-1 sm:grid-cols-[1.2fr_0.9fr_0.7fr_1.4fr_auto] gap-2.5 items-end"
          style={{ borderTop: '1px solid var(--line)' }}
        >
          <div>
            <label className="label">New add-on name</label>
            <input
              className="input"
              placeholder="e.g. Tally Prime Connector"
              value={newAddon.name}
              onChange={(e) => setNewAddon({ ...newAddon, name: e.target.value })}
            />
          </div>
          <div>
            <label className="label">Price label</label>
            <input
              className="input mono"
              placeholder="From ₹999/month"
              value={newAddon.priceLabel}
              onChange={(e) => setNewAddon({ ...newAddon, priceLabel: e.target.value })}
            />
          </div>
          <div>
            <label className="label">Billing type</label>
            <select
              className="select"
              value={newAddon.billingType}
              onChange={(e) =>
                setNewAddon({ ...newAddon, billingType: e.target.value as PricingAddon['billingType'] })
              }
            >
              <option value="monthly">Monthly</option>
              <option value="one_time">One-time</option>
              <option value="usage">Usage-based</option>
              <option value="custom">Quotation</option>
            </select>
          </div>
          <div>
            <label className="label">Short description</label>
            <input
              className="input"
              placeholder="Automated ledger sync and GST vouchers"
              value={newAddon.description}
              onChange={(e) => setNewAddon({ ...newAddon, description: e.target.value })}
            />
          </div>
          <button
            type="button"
            className="btn btn-primary h-10"
            disabled={!newAddon.name.trim() || !newAddon.priceLabel.trim() || createAddon.isPending}
            onClick={() => createAddon.mutate()}
          >
            <Plus size={14} /> Add
          </button>
        </div>
      </div>
    </div>
  );
}

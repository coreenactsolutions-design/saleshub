import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Database,
  Globe2,
  ListChecks,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Users,
} from 'lucide-react';
import { api } from '@/lib/api';
import { inrShort, relative, titleCase } from '@/lib/format';
import { Badge, Modal, Spinner, useToast } from '@/components/ui/Primitives';

type MasterTab = 'zones' | 'intermediaries' | 'lookups' | 'd365';

const MASTER_CATEGORIES = [
  { key: 'lead_source', label: 'Lead Sources' },
  { key: 'product_category', label: 'Product Categories' },
  { key: 'industry', label: 'Industries' },
  { key: 'enquiring_party', label: 'Enquiring Party Types' },
  { key: 'opportunity_stage', label: 'Opportunity Stages' },
  { key: 'win_reason', label: 'Win Reasons' },
  { key: 'loss_reason', label: 'Loss Reasons' },
  { key: 'payment_terms', label: 'Payment Terms' },
  { key: 'delivery_terms', label: 'Delivery Terms' },
  { key: 'warranty_terms', label: 'Warranty Terms' },
  { key: 'document_numbering', label: 'Document Numbering' },
] as const;

const INTERMEDIARY_CATEGORIES = [
  'direct_customer',
  'end_customer',
  'dealer',
  'distributor',
  'consultant',
  'contractor',
  'epc',
  'channel_partner',
  'oem',
  'government',
] as const;

const D365_ENTITIES = ['customer', 'vendor', 'item', 'inventory', 'payment_term', 'location'] as const;

const DIRECTION_LABEL: Record<string, string> = {
  bc_to_crm: 'BC → CRM',
  crm_to_bc: 'CRM → BC',
  bidirectional: 'BC ↔ CRM',
};

export default function ProjectFlowMastersHub() {
  const qc = useQueryClient();
  const { push } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();

  const initialTabParam = searchParams.get('tab');
  const resolvedInitial: MasterTab =
    initialTabParam === 'intermediaries' || initialTabParam === 'lookups' || initialTabParam === 'd365' || initialTabParam === 'zones'
      ? initialTabParam
      : 'zones';

  const [tab, setTab] = useState<MasterTab>(resolvedInitial);
  useEffect(() => {
    const t = searchParams.get('tab');
    if (t === 'zones' || t === 'intermediaries' || t === 'lookups' || t === 'd365') {
      setTab(t);
    }
  }, [searchParams]);

  const switchTab = (next: MasterTab) => {
    setTab(next);
    setSearchParams({ tab: next }, { replace: true });
  };

  /* -------------------- Zones & Territories -------------------- */
  const [zoneModalOpen, setZoneModalOpen] = useState(false);
  const [zForm, setZForm] = useState({
    code: '',
    name: '',
    regional_manager_name: '',
    branch_office: '',
    annual_target: 30000000,
    states: '',
  });
  const [territoryModalOpen, setTerritoryModalOpen] = useState(false);
  const [tForm, setTForm] = useState({
    zone_id: '',
    country: 'India',
    state: '',
    city: '',
    district: '',
    industrial_area: '',
    assigned_user_name: '',
  });

  const zonesQ = useQuery({
    queryKey: ['edgetech-zones'],
    queryFn: () => api<{ data: { zones: any[]; territories: any[] } }>('/edgetech/zones'),
  });

  const saveZoneMut = useMutation({
    mutationFn: () =>
      api('/edgetech/zones', {
        method: 'POST',
        body: {
          code: zForm.code,
          name: zForm.name,
          regional_manager_name: zForm.regional_manager_name || null,
          branch_office: zForm.branch_office || null,
          annual_target: Number(zForm.annual_target || 0),
          states_covered: zForm.states.split(',').map((s) => s.trim()).filter(Boolean),
        },
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['edgetech-zones'] });
      setZoneModalOpen(false);
      setZForm({ code: '', name: '', regional_manager_name: '', branch_office: '', annual_target: 30000000, states: '' });
      push('Sales zone saved.');
    },
    onError: (e: any) => push(e.message, 'error'),
  });

  const zones = zonesQ.data?.data?.zones ?? [];
  const territories = zonesQ.data?.data?.territories ?? [];
  const defaultZoneId = zones[0]?.id ?? '';

  const saveTerritoryMut = useMutation({
    mutationFn: () =>
      api('/edgetech/territories', {
        method: 'POST',
        body: {
          zone_id: tForm.zone_id || defaultZoneId,
          country: tForm.country || 'India',
          state: tForm.state,
          city: tForm.city,
          district: tForm.district || null,
          industrial_area: tForm.industrial_area || null,
          assigned_user_name: tForm.assigned_user_name || null,
        },
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['edgetech-zones'] });
      setTerritoryModalOpen(false);
      setTForm({ zone_id: '', country: 'India', state: '', city: '', district: '', industrial_area: '', assigned_user_name: '' });
      push('Territory added.');
    },
    onError: (e: any) => push(e.message, 'error'),
  });

  /* -------------------- Customers & Intermediaries -------------------- */
  const [intModalOpen, setIntModalOpen] = useState(false);
  const [intSearch, setIntSearch] = useState('');
  const [intCatFilter, setIntCatFilter] = useState('');
  const [iForm, setIForm] = useState({
    name: '',
    category: 'dealer',
    zone_code: 'NORTH',
    gstin: '',
    industry: '',
    city: '',
    state: '',
    contact_person: '',
    email: '',
    mobile: '',
    credit_terms: '30 days net',
    classification: 'B',
  });

  const intQ = useQuery({
    queryKey: ['edgetech-intermediaries'],
    queryFn: () => api<{ data: any[] }>('/edgetech/intermediaries'),
  });

  const saveIntMut = useMutation({
    mutationFn: () =>
      api('/edgetech/intermediaries', {
        method: 'POST',
        body: {
          ...iForm,
          gstin: iForm.gstin || null,
          industry: iForm.industry || null,
          city: iForm.city || null,
          state: iForm.state || null,
          contact_person: iForm.contact_person || null,
          email: iForm.email || '',
          mobile: iForm.mobile || null,
        },
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['edgetech-intermediaries'] });
      setIntModalOpen(false);
      setIForm({
        name: '',
        category: 'dealer',
        zone_code: 'NORTH',
        gstin: '',
        industry: '',
        city: '',
        state: '',
        contact_person: '',
        email: '',
        mobile: '',
        credit_terms: '30 days net',
        classification: 'B',
      });
      push('Customer / intermediary created.');
    },
    onError: (e: any) => push(e.message, 'error'),
  });

  const intermediaries = (intQ.data?.data ?? []).filter((i) => {
    if (intCatFilter && i.category !== intCatFilter) return false;
    if (!intSearch.trim()) return true;
    const q = intSearch.trim().toLowerCase();
    return (
      String(i.name ?? '').toLowerCase().includes(q) ||
      String(i.code ?? '').toLowerCase().includes(q) ||
      String(i.city ?? '').toLowerCase().includes(q) ||
      String(i.contact_person ?? '').toLowerCase().includes(q)
    );
  });

  /* -------------------- Lookup Lists (Section 24) -------------------- */
  const [activeCat, setActiveCat] = useState<string>('lead_source');
  const [label, setLabel] = useState('');
  const [stageProb, setStageProb] = useState(50);
  const [docPrefix, setDocPrefix] = useState('');
  const [docPadding, setDocPadding] = useState(6);

  const mastersQ = useQuery({
    queryKey: ['pf-masters'],
    queryFn: () => api<{ data: any[] }>('/project-flow/masters'),
  });

  const addMasterMut = useMutation({
    mutationFn: () => {
      const meta: Record<string, unknown> = {};
      if (activeCat === 'opportunity_stage') meta.probability = Number(stageProb || 0);
      if (activeCat === 'document_numbering') {
        meta.prefix = (docPrefix || `${label.slice(0, 3).toUpperCase()}-`).trim();
        meta.padding = Number(docPadding || 6);
      }
      return api('/project-flow/masters', {
        method: 'POST',
        body: { category: activeCat, label: label.trim(), meta },
      });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['pf-masters'] });
      setLabel('');
      setDocPrefix('');
      push('Master item saved.');
    },
    onError: (e: any) => push(e.message, 'error'),
  });

  const delMasterMut = useMutation({
    mutationFn: (id: string) => api(`/project-flow/masters/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['pf-masters'] });
      push('Master item removed.');
    },
    onError: (e: any) => push(e.message, 'error'),
  });

  const allMasterItems = mastersQ.data?.data ?? [];
  const activeItems = allMasterItems.filter((m) => m.category === activeCat);

  /* -------------------- D365 BC Synced Masters -------------------- */
  const [bcEntity, setBcEntity] = useState<string>('customer');
  const bcMastersQ = useQuery({
    queryKey: ['d365-bc-masters', bcEntity],
    queryFn: () => api<{ data: { mappings: any[]; records: any[] } }>(`/project-flow/d365-bc/masters?entity_type=${encodeURIComponent(bcEntity)}`),
    enabled: tab === 'd365',
  });

  const syncBcMut = useMutation({
    mutationFn: (entityType: string) => api<{ data: any }>(`/project-flow/d365-bc/masters/${entityType}/sync`, { method: 'POST', body: {} }),
    onSuccess: (res) => {
      push(`Synced ${res.data?.mapping?.display_name}: ${res.data?.mapping?.record_count ?? 0} records.`);
      qc.invalidateQueries({ queryKey: ['d365-bc-masters'] });
      qc.invalidateQueries({ queryKey: ['d365-bc-overview'] });
    },
    onError: (e: any) => push(e.message, 'error'),
  });

  const bcMappings = bcMastersQ.data?.data?.mappings ?? [];
  const bcRecords = bcMastersQ.data?.data?.records ?? [];

  if (zonesQ.isLoading || intQ.isLoading || mastersQ.isLoading) {
    return (
      <div className="p-10 flex justify-center">
        <Spinner label="Loading Masters…" />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-3">
        <div>
          <h1 className="page-title flex items-center gap-2">
            <Database size={20} /> Masters
          </h1>
          <p className="page-sub">
            Centralized hub for all Project Flow master records — Sales Zones &amp; Territories, Customers &amp; Intermediaries, Lookup Lists, and D365 Business Central synced masters.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {tab === 'zones' && (
            <>
              <button type="button" className="btn btn-sm" onClick={() => setTerritoryModalOpen(true)}>
                <Plus size={14} /> Add Territory
              </button>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => setZoneModalOpen(true)}>
                <Plus size={14} /> Add / Edit Zone
              </button>
            </>
          )}
          {tab === 'intermediaries' && (
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setIntModalOpen(true)}>
              <Plus size={14} /> Add Customer / Intermediary
            </button>
          )}
        </div>
      </div>

      {/* Unified Master KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 alt-kpi">
        <button type="button" className="card p-3.5 text-left" onClick={() => switchTab('zones')} style={{ borderColor: tab === 'zones' ? 'var(--brand)' : undefined }}>
          <div className="text-[11.5px] muted">Zones &amp; Territories</div>
          <div className="text-[22px] font-bold mt-0.5">{zones.length} <span className="text-[13px] font-normal muted">/ {territories.length} terr.</span></div>
        </button>
        <button type="button" className="card p-3.5 text-left" onClick={() => switchTab('intermediaries')} style={{ borderColor: tab === 'intermediaries' ? 'var(--brand)' : undefined }}>
          <div className="text-[11.5px] muted">Customers &amp; Intermediaries</div>
          <div className="text-[22px] font-bold mt-0.5">{(intQ.data?.data ?? []).length}</div>
        </button>
        <button type="button" className="card p-3.5 text-left" onClick={() => switchTab('lookups')} style={{ borderColor: tab === 'lookups' ? 'var(--brand)' : undefined }}>
          <div className="text-[11.5px] muted">Lookup Master Items</div>
          <div className="text-[22px] font-bold mt-0.5">{allMasterItems.length} <span className="text-[13px] font-normal muted">across {MASTER_CATEGORIES.length} lists</span></div>
        </button>
        <button type="button" className="card p-3.5 text-left" onClick={() => switchTab('d365')} style={{ borderColor: tab === 'd365' ? 'var(--brand)' : undefined }}>
          <div className="text-[11.5px] muted">D365 BC Masters</div>
          <div className="text-[22px] font-bold mt-0.5">{D365_ENTITIES.length} <span className="text-[13px] font-normal muted">synced entities</span></div>
        </button>
      </div>

      {/* Master Section Tabs */}
      <div className="flex flex-wrap gap-2 border-b pb-3" style={{ borderColor: 'var(--line)' }}>
        <button type="button" className={`btn btn-sm ${tab === 'zones' ? 'btn-primary' : ''}`} onClick={() => switchTab('zones')}>
          <Globe2 size={14} /> Zones &amp; Territories ({zones.length})
        </button>
        <button type="button" className={`btn btn-sm ${tab === 'intermediaries' ? 'btn-primary' : ''}`} onClick={() => switchTab('intermediaries')}>
          <Users size={14} /> Customers &amp; Intermediaries ({(intQ.data?.data ?? []).length})
        </button>
        <button type="button" className={`btn btn-sm ${tab === 'lookups' ? 'btn-primary' : ''}`} onClick={() => switchTab('lookups')}>
          <ListChecks size={14} /> Lookup Lists ({allMasterItems.length})
        </button>
        <button type="button" className={`btn btn-sm ${tab === 'd365' ? 'btn-primary' : ''}`} onClick={() => switchTab('d365')}>
          <RefreshCw size={14} /> D365 BC Synced Masters
        </button>
      </div>

      {/* TAB 1: ZONES & TERRITORIES */}
      {tab === 'zones' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 alt-cards">
            {zones.map((z: any) => (
              <div key={z.id} className="card p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-[15px]">{z.name}</span>
                  <span className="badge badge-info">{z.code}</span>
                </div>
                <div className="text-[12.5px] muted">
                  Branch: <strong>{z.branch_office || '—'}</strong> · RSM: <strong>{z.regional_manager_name || '—'}</strong>
                </div>
                <div className="text-[12px]">States: {(z.states_covered ?? []).join(', ') || '—'}</div>
                <div className="text-[12.5px] font-semibold pt-1">Annual Target: {inrShort(z.annual_target)}</div>
              </div>
            ))}
          </div>

          <div className="card overflow-hidden">
            <div className="px-4 py-3 flex items-center justify-between" style={{ borderBottom: '1px solid var(--line)' }}>
              <span className="font-semibold text-[14px]">Territory Master ({territories.length})</span>
              <button type="button" className="btn btn-sm" onClick={() => setTerritoryModalOpen(true)}>
                <Plus size={13} /> Add Territory
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="table w-full">
                <thead>
                  <tr>
                    <th>Zone</th>
                    <th>State</th>
                    <th>City / District</th>
                    <th>Industrial Area</th>
                    <th>Assigned Exec</th>
                  </tr>
                </thead>
                <tbody>
                  {territories.length === 0 ? (
                    <tr><td colSpan={5} className="text-center py-6 muted">No territories configured yet.</td></tr>
                  ) : territories.map((t: any) => (
                    <tr key={t.id}>
                      <td><span className="badge badge-neutral">{t.zone_code}</span></td>
                      <td>{t.state}</td>
                      <td>{t.city}{t.district ? ` (${t.district})` : ''}</td>
                      <td>{t.industrial_area || '—'}</td>
                      <td>{t.assigned_user_name || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: CUSTOMERS & INTERMEDIARIES */}
      {tab === 'intermediaries' && (
        <div className="space-y-3">
          <div className="card p-3.5 flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 min-w-[200px]">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 muted" />
              <input
                className="input pl-8"
                placeholder="Search by code, company, city, or contact…"
                value={intSearch}
                onChange={(e) => setIntSearch(e.target.value)}
              />
            </div>
            <select className="select w-auto min-w-[180px]" value={intCatFilter} onChange={(e) => setIntCatFilter(e.target.value)}>
              <option value="">All categories</option>
              {INTERMEDIARY_CATEGORIES.map((c) => (
                <option key={c} value={c}>{titleCase(c)}</option>
              ))}
            </select>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setIntModalOpen(true)}>
              <Plus size={14} /> Add Customer / Intermediary
            </button>
          </div>

          <div className="card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="table w-full">
                <thead>
                  <tr>
                    <th>Code</th>
                    <th>Company Name</th>
                    <th>Category</th>
                    <th>Zone / Location</th>
                    <th>Contact</th>
                    <th>Credit Terms</th>
                    <th>Class</th>
                    <th>Owner</th>
                  </tr>
                </thead>
                <tbody>
                  {intermediaries.length === 0 ? (
                    <tr><td colSpan={8} className="text-center py-6 muted">No matching customers or intermediaries found.</td></tr>
                  ) : intermediaries.map((i: any) => (
                    <tr key={i.id}>
                      <td className="mono text-[12px] font-semibold">{i.code}</td>
                      <td>
                        <div className="font-semibold">{i.name}</div>
                        {i.gstin ? <div className="text-[11px] mono muted">GST: {i.gstin}</div> : null}
                      </td>
                      <td><span className="badge badge-neutral uppercase text-[10px]">{String(i.category).replace(/_/g, ' ')}</span></td>
                      <td>{i.zone_code} · {[i.city, i.state].filter(Boolean).join(', ') || '—'}</td>
                      <td>{i.contact_person || '—'}{i.mobile ? <div className="text-[11px] muted mono">{i.mobile}</div> : null}</td>
                      <td className="text-[12px]">{i.credit_terms || '—'}</td>
                      <td><Badge value="info" label={i.classification || 'B'} /></td>
                      <td className="text-[12px]">{i.owner_name || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: LOOKUP LISTS (SECTION 24) */}
      {tab === 'lookups' && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-1.5">
            {MASTER_CATEGORIES.map((cat) => {
              const count = allMasterItems.filter((m) => m.category === cat.key).length;
              return (
                <button
                  key={cat.key}
                  type="button"
                  className={`btn btn-sm ${activeCat === cat.key ? 'btn-primary' : ''}`}
                  onClick={() => setActiveCat(cat.key)}
                >
                  {cat.label} ({count})
                </button>
              );
            })}
          </div>

          <div className="card p-4 space-y-3">
            <div className="flex flex-wrap gap-2 items-end">
              <div className="flex-1 min-w-[220px]">
                <label className="label">New {MASTER_CATEGORIES.find((c) => c.key === activeCat)?.label ?? titleCase(activeCat)} entry</label>
                <input
                  className="input"
                  placeholder={`Enter name…`}
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && label.trim() && !addMasterMut.isPending) addMasterMut.mutate();
                  }}
                />
              </div>
              {activeCat === 'opportunity_stage' && (
                <div className="w-[130px]">
                  <label className="label">Probability %</label>
                  <input type="number" min={0} max={100} className="input" value={stageProb} onChange={(e) => setStageProb(Number(e.target.value))} />
                </div>
              )}
              {activeCat === 'document_numbering' && (
                <>
                  <div className="w-[120px]">
                    <label className="label">Prefix</label>
                    <input className="input mono" placeholder="e.g. PO-" value={docPrefix} onChange={(e) => setDocPrefix(e.target.value)} />
                  </div>
                  <div className="w-[100px]">
                    <label className="label">Digits</label>
                    <input type="number" min={3} max={10} className="input" value={docPadding} onChange={(e) => setDocPadding(Number(e.target.value))} />
                  </div>
                </>
              )}
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={!label.trim() || addMasterMut.isPending}
                onClick={() => addMasterMut.mutate()}
              >
                <Plus size={14} /> Add Master
              </button>
            </div>

            <div className="divide-y" style={{ borderColor: 'var(--line)' }}>
              {activeItems.length === 0 ? (
                <div className="py-6 text-center muted text-[13px]">No entries in this list yet.</div>
              ) : activeItems.map((item: any) => (
                <div key={item.id} className="py-2.5 flex items-center justify-between gap-2 text-[13px]">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{item.label}</span>
                    <span className="mono muted text-[11px]">{item.code}</span>
                    {item.meta?.probability !== undefined ? <Badge value="info" label={`${item.meta.probability}%`} /> : null}
                    {item.meta?.prefix ? (
                      <span className="badge badge-brand mono text-[10px]">
                        {item.meta.prefix}{String(1).padStart(Number(item.meta.padding || 6), '0')}
                      </span>
                    ) : null}
                  </div>
                  <button
                    type="button"
                    className="btn btn-ghost btn-icon btn-sm"
                    onClick={() => delMasterMut.mutate(item.id)}
                    aria-label="Delete master item"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: D365 BC SYNCED MASTERS */}
      {tab === 'd365' && (
        <div className="space-y-4">
          {bcMastersQ.isLoading ? (
            <div className="p-8 flex justify-center"><Spinner label="Loading D365 BC masters…" /></div>
          ) : (
            <>
              <div className="card overflow-hidden">
                <div className="px-4 py-3 border-b" style={{ borderColor: 'var(--line)' }}>
                  <h2 className="text-[14.5px] font-semibold">D365 Business Central Master Synchronization</h2>
                  <p className="text-[12px] muted">System-of-record master entities synchronized from Microsoft Dynamics 365 Business Central.</p>
                </div>
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Master</th>
                        <th>System of Record</th>
                        <th>Sync Direction</th>
                        <th>Records</th>
                        <th>Last Sync</th>
                        <th>Status</th>
                        <th className="text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {bcMappings.map((m: any) => (
                        <tr key={m.id}>
                          <td>
                            <button type="button" className="font-medium hover:underline text-left" onClick={() => setBcEntity(m.entity_type)}>
                              {m.display_name}
                            </button>
                          </td>
                          <td>{m.system_of_record}</td>
                          <td><span className="badge badge-neutral">{DIRECTION_LABEL[m.sync_direction] || m.sync_direction}</span></td>
                          <td className="font-medium">{m.record_count}</td>
                          <td className="text-[12px] muted">{m.last_synced_at ? relative(m.last_synced_at) : '—'}</td>
                          <td><Badge value={m.last_sync_status === 'synced' ? 'success' : 'warning'} label={titleCase(m.last_sync_status || 'idle')} /></td>
                          <td className="text-right">
                            <button
                              type="button"
                              className="btn btn-sm"
                              disabled={syncBcMut.isPending}
                              onClick={() => syncBcMut.mutate(m.entity_type)}
                            >
                              <RefreshCw size={12} /> Sync
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="card overflow-hidden">
                <div className="px-4 py-3 border-b flex items-center justify-between flex-wrap gap-2" style={{ borderColor: 'var(--line)' }}>
                  <h3 className="text-[14px] font-semibold capitalize">Synced {bcEntity.replace(/_/g, ' ')} Records</h3>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {D365_ENTITIES.map((et) => (
                      <button
                        key={et}
                        type="button"
                        className={`btn btn-sm ${bcEntity === et ? 'btn-primary' : ''}`}
                        onClick={() => setBcEntity(et)}
                      >
                        {titleCase(et)}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>BC No.</th>
                        <th>Display Name</th>
                        <th>Category</th>
                        <th>Details</th>
                        <th>Last Synced</th>
                      </tr>
                    </thead>
                    <tbody>
                      {bcRecords.length === 0 ? (
                        <tr><td colSpan={5} className="text-center py-6 muted">No records cached yet. Click Sync above to pull from D365 BC.</td></tr>
                      ) : bcRecords.map((r: any) => (
                        <tr key={r.id}>
                          <td className="mono text-[12px] font-semibold">{r.bc_no}</td>
                          <td className="font-medium">{r.display_name}</td>
                          <td>{r.category || '—'}</td>
                          <td className="text-[12px] muted">
                            {Object.entries(r.metadata || {}).slice(0, 4).map(([k, v]) => `${k.replace(/_/g, ' ')}: ${v}`).join(' · ')}
                          </td>
                          <td className="text-[12px] muted">{relative(r.last_synced_at)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* Modal: Add / Edit Sales Zone */}
      <Modal
        open={zoneModalOpen}
        title="Add / Configure Sales Zone"
        onClose={() => setZoneModalOpen(false)}
        footer={
          <>
            <button type="button" className="btn btn-sm" onClick={() => setZoneModalOpen(false)}>Cancel</button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={saveZoneMut.isPending || zForm.code.trim().length < 2 || zForm.name.trim().length < 2}
              onClick={() => saveZoneMut.mutate()}
            >
              {saveZoneMut.isPending ? 'Saving…' : 'Save Zone'}
            </button>
          </>
        }
      >
        <div className="grid grid-cols-2 gap-3">
          <div><label className="label">Zone Code *</label><input className="input" value={zForm.code} onChange={(e) => setZForm({ ...zForm, code: e.target.value })} placeholder="e.g. NE" /></div>
          <div><label className="label">Zone Name *</label><input className="input" value={zForm.name} onChange={(e) => setZForm({ ...zForm, name: e.target.value })} placeholder="e.g. North East Zone" /></div>
          <div><label className="label">Regional Manager</label><input className="input" value={zForm.regional_manager_name} onChange={(e) => setZForm({ ...zForm, regional_manager_name: e.target.value })} /></div>
          <div><label className="label">Branch Office</label><input className="input" value={zForm.branch_office} onChange={(e) => setZForm({ ...zForm, branch_office: e.target.value })} /></div>
          <div className="col-span-2"><label className="label">States Covered (comma-separated)</label><input className="input" value={zForm.states} onChange={(e) => setZForm({ ...zForm, states: e.target.value })} placeholder="Assam, Meghalaya, Tripura" /></div>
          <div className="col-span-2"><label className="label">Annual Target (₹)</label><input className="input" type="number" value={zForm.annual_target} onChange={(e) => setZForm({ ...zForm, annual_target: Number(e.target.value) })} /></div>
        </div>
      </Modal>

      {/* Modal: Add Territory */}
      <Modal
        open={territoryModalOpen}
        title="Add Territory"
        onClose={() => setTerritoryModalOpen(false)}
        footer={
          <>
            <button type="button" className="btn btn-sm" onClick={() => setTerritoryModalOpen(false)}>Cancel</button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={saveTerritoryMut.isPending || !(tForm.zone_id || defaultZoneId) || tForm.state.trim().length < 2 || tForm.city.trim().length < 2}
              onClick={() => saveTerritoryMut.mutate()}
            >
              {saveTerritoryMut.isPending ? 'Saving…' : 'Save Territory'}
            </button>
          </>
        }
      >
        <div className="grid grid-cols-2 gap-3">
          <div className="col-span-2">
            <label className="label">Sales Zone *</label>
            <select className="select" value={tForm.zone_id || defaultZoneId} onChange={(e) => setTForm({ ...tForm, zone_id: e.target.value })}>
              {zones.map((z: any) => <option key={z.id} value={z.id}>{z.code} — {z.name}</option>)}
            </select>
          </div>
          <div><label className="label">State *</label><input className="input" value={tForm.state} onChange={(e) => setTForm({ ...tForm, state: e.target.value })} placeholder="e.g. Maharashtra" /></div>
          <div><label className="label">City *</label><input className="input" value={tForm.city} onChange={(e) => setTForm({ ...tForm, city: e.target.value })} placeholder="e.g. Pune" /></div>
          <div><label className="label">District</label><input className="input" value={tForm.district} onChange={(e) => setTForm({ ...tForm, district: e.target.value })} /></div>
          <div><label className="label">Industrial Area</label><input className="input" value={tForm.industrial_area} onChange={(e) => setTForm({ ...tForm, industrial_area: e.target.value })} placeholder="e.g. Chakan MIDC" /></div>
          <div className="col-span-2"><label className="label">Assigned Executive</label><input className="input" value={tForm.assigned_user_name} onChange={(e) => setTForm({ ...tForm, assigned_user_name: e.target.value })} /></div>
        </div>
      </Modal>

      {/* Modal: Add Customer / Intermediary */}
      <Modal
        open={intModalOpen}
        title="Add Customer / Intermediary"
        onClose={() => setIntModalOpen(false)}
        footer={
          <>
            <button type="button" className="btn btn-sm" onClick={() => setIntModalOpen(false)}>Cancel</button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={saveIntMut.isPending || iForm.name.trim().length < 2}
              onClick={() => saveIntMut.mutate()}
            >
              {saveIntMut.isPending ? 'Saving…' : 'Create Master'}
            </button>
          </>
        }
      >
        <div className="grid grid-cols-2 gap-3">
          <div className="col-span-2"><label className="label">Company Name *</label><input className="input" value={iForm.name} onChange={(e) => setIForm({ ...iForm, name: e.target.value })} /></div>
          <div>
            <label className="label">Category</label>
            <select className="select" value={iForm.category} onChange={(e) => setIForm({ ...iForm, category: e.target.value })}>
              {INTERMEDIARY_CATEGORIES.map((c) => <option key={c} value={c}>{titleCase(c)}</option>)}
            </select>
          </div>
          <div>
            <label className="label">Zone</label>
            <select className="select" value={iForm.zone_code} onChange={(e) => setIForm({ ...iForm, zone_code: e.target.value })}>
              {['NORTH', 'WEST', 'SOUTH', 'EAST', 'CENTRAL'].map((z) => <option key={z} value={z}>{z}</option>)}
            </select>
          </div>
          <div><label className="label">GSTIN</label><input className="input mono" value={iForm.gstin} onChange={(e) => setIForm({ ...iForm, gstin: e.target.value })} /></div>
          <div><label className="label">Industry</label><input className="input" value={iForm.industry} onChange={(e) => setIForm({ ...iForm, industry: e.target.value })} /></div>
          <div><label className="label">City</label><input className="input" value={iForm.city} onChange={(e) => setIForm({ ...iForm, city: e.target.value })} /></div>
          <div><label className="label">State</label><input className="input" value={iForm.state} onChange={(e) => setIForm({ ...iForm, state: e.target.value })} /></div>
          <div><label className="label">Contact Person</label><input className="input" value={iForm.contact_person} onChange={(e) => setIForm({ ...iForm, contact_person: e.target.value })} /></div>
          <div><label className="label">Mobile</label><input className="input" value={iForm.mobile} onChange={(e) => setIForm({ ...iForm, mobile: e.target.value })} /></div>
          <div><label className="label">Email</label><input className="input" value={iForm.email} onChange={(e) => setIForm({ ...iForm, email: e.target.value })} /></div>
          <div><label className="label">Credit Terms</label><input className="input" value={iForm.credit_terms} onChange={(e) => setIForm({ ...iForm, credit_terms: e.target.value })} /></div>
          <div className="col-span-2">
            <label className="label">Classification</label>
            <select className="select" value={iForm.classification} onChange={(e) => setIForm({ ...iForm, classification: e.target.value })}>
              <option value="A">A — Key Account</option>
              <option value="B">B — Standard</option>
              <option value="C">C — Emerging / Occasional</option>
            </select>
          </div>
        </div>
      </Modal>
    </div>
  );
}

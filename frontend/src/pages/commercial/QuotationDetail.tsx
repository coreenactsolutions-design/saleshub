import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Check,
  Clock,
  Eye,
  FileDown,
  FileText,
  Pencil,
  Plus,
  Printer,
  RotateCcw,
  Send,
  ShoppingCart,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { Badge, Modal, Spinner, useToast } from '@/components/ui/Primitives';
import { CompanyLogoMark, resolveBrandColor, resolveCompanyLogoUrl } from '@/components/ui/CompanyBrand';
import { QuotationPrintSheet } from '@/components/commercial/QuotationPrintSheet';
import { fmtDate, fmtDateTime, inr, titleCase } from '@/lib/format';

interface Item {
  product_id: string | null;
  description: string;
  hsn_sac: string;
  quantity: number;
  unit_price: number;
  discount_pct: number;
  gst_rate: number;
}

interface QuotationHeaderDraft {
  title: string;
  account_id: string;
  opportunity_id: string;
  valid_until: string;
  place_of_supply: string;
  advance_pct: number;
  terms: string;
  notes: string;
}

function toDateInput(val?: string | null) {
  if (!val) return '';
  return String(val).slice(0, 10);
}

function computePreviewTotals(items: Item[], placeOfSupply?: string | null, supplierState?: string | null) {
  const interstate = Boolean(placeOfSupply && supplierState && placeOfSupply !== supplierState);
  let subtotal = 0, discount = 0, taxable = 0, cgst = 0, sgst = 0, igst = 0;
  items.forEach((i) => {
    const gross = Number(i.quantity || 0) * Number(i.unit_price || 0);
    const disc = (gross * Number(i.discount_pct || 0)) / 100;
    const t = gross - disc;
    const tax = (t * Number(i.gst_rate ?? 18)) / 100;
    subtotal += gross;
    discount += disc;
    taxable += t;
    if (interstate) igst += tax;
    else {
      cgst += tax / 2;
      sgst += tax / 2;
    }
  });
  const total = Math.round(taxable + cgst + sgst + igst);
  return { subtotal, discount, taxable, cgst, sgst, igst, total, roundOff: total - (taxable + cgst + sgst + igst), interstate };
}

export default function QuotationDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { me, can } = useAuth();
  const { push } = useToast();
  const [items, setItems] = useState<Item[]>([]);
  const [dirty, setDirty] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState('');
  const [previewMode, setPreviewMode] = useState(false);

  // Edit / Request Edit modal state
  const [editModalMode, setEditModalMode] = useState<'direct' | 'request' | null>(null);
  const [editHeader, setEditHeader] = useState<QuotationHeaderDraft>({
    title: '',
    account_id: '',
    opportunity_id: '',
    valid_until: '',
    place_of_supply: '29',
    advance_pct: 100,
    terms: '',
    notes: '',
  });
  const [editItems, setEditItems] = useState<Item[]>([]);
  const [editReason, setEditReason] = useState('');

  // Reverse modal state
  const [reverseMode, setReverseMode] = useState<'direct' | 'request' | null>(null);
  const [reverseReason, setReverseReason] = useState('');

  // Delete modal state
  const [deleteMode, setDeleteMode] = useState<'direct' | 'request' | null>(null);
  const [deleteReason, setDeleteReason] = useState('');

  // Inline approval rejection modal
  const [apRejectTarget, setApRejectTarget] = useState<any | null>(null);
  const [apRejectReason, setApRejectReason] = useState('');

  const { data, isLoading, error } = useQuery({
    queryKey: ['quotation', id],
    queryFn: () => api<{ data: any }>(`/quotations/${id}`),
  });

  const { data: products } = useQuery({
    queryKey: ['ref', 'products'],
    queryFn: () => api<{ data: any[] }>('/products?pageSize=200'),
  });

  const { data: accounts } = useQuery({
    queryKey: ['ref', 'accounts'],
    queryFn: () => api<{ data: any[] }>('/accounts?pageSize=200'),
  });

  const { data: opportunities } = useQuery({
    queryKey: ['ref', 'opportunities'],
    queryFn: () => api<{ data: any[] }>('/opportunities?pageSize=200'),
  });

  useEffect(() => {
    if (data?.data?.items && !dirty) {
      setItems(
        data.data.items.map((i: any) => ({
          product_id: i.product_id,
          description: i.description,
          hsn_sac: i.hsn_sac ?? '',
          quantity: Number(i.quantity),
          unit_price: Number(i.unit_price),
          discount_pct: Number(i.discount_pct),
          gst_rate: Number(i.gst_rate),
        })),
      );
    }
  }, [data, dirty]);

  const invalidateAll = () => {
    qc.invalidateQueries({ queryKey: ['quotation', id] });
    qc.invalidateQueries({ queryKey: ['quotations'] });
    qc.invalidateQueries({ queryKey: ['accounts'] });
    qc.invalidateQueries({ queryKey: ['opportunities'] });
    qc.invalidateQueries({ queryKey: ['contacts'] });
    qc.invalidateQueries({ queryKey: ['leads'] });
    qc.invalidateQueries({ queryKey: ['approvals'] });
    qc.invalidateQueries({ queryKey: ['dashboard'] });
  };

  const save = useMutation({
    mutationFn: () => api(`/quotations/${id}`, { method: 'PATCH', body: { items } }),
    onSuccess: () => {
      setDirty(false);
      invalidateAll();
      push('Quotation lines saved');
    },
    onError: (e: any) => push(e.message, 'error'),
  });

  const saveEditModal = useMutation({
    mutationFn: () => {
      const payload = {
        title: editHeader.title,
        account_id: editHeader.account_id || null,
        opportunity_id: editHeader.opportunity_id || null,
        valid_until: editHeader.valid_until || null,
        place_of_supply: editHeader.place_of_supply || '29',
        advance_pct: Number(editHeader.advance_pct ?? 100),
        terms: editHeader.terms,
        notes: editHeader.notes,
        items: editItems,
      };
      if (editModalMode === 'request') {
        return api(`/quotations/${id}/request-action`, {
          method: 'POST',
          body: { actionType: 'edit', reason: editReason.trim(), payload },
        });
      }
      return api(`/quotations/${id}`, {
        method: 'PATCH',
        body: { ...payload, ...(editReason.trim() ? { reason: editReason.trim() } : {}) },
      });
    },
    onSuccess: () => {
      setDirty(false);
      invalidateAll();
      push(
        editModalMode === 'request'
          ? 'Edit approval request submitted'
          : 'Quotation updated',
      );
      setEditModalMode(null);
      setEditReason('');
    },
    onError: (e: any) => push(e.message ?? 'Could not save quotation changes', 'error'),
  });

  const submitReverse = useMutation({
    mutationFn: () => {
      if (reverseMode === 'request') {
        return api(`/quotations/${id}/request-action`, {
          method: 'POST',
          body: { actionType: 'reverse', reason: reverseReason.trim() },
        });
      }
      return api(`/quotations/${id}/reverse`, {
        method: 'POST',
        body: { reason: reverseReason.trim() },
      });
    },
    onSuccess: () => {
      invalidateAll();
      push(
        reverseMode === 'request'
          ? 'Reversal approval request submitted'
          : 'Quotation reversed',
      );
      setReverseMode(null);
      setReverseReason('');
    },
    onError: (e: any) => push(e.message ?? 'Could not reverse quotation', 'error'),
  });

  const submitDelete = useMutation({
    mutationFn: () => {
      if (deleteMode === 'request') {
        return api(`/quotations/${id}/request-action`, {
          method: 'POST',
          body: { actionType: 'delete', reason: deleteReason.trim() },
        });
      }
      return api(`/quotations/${id}`, {
        method: 'DELETE',
        body: deleteReason.trim() ? { reason: deleteReason.trim() } : {},
      });
    },
    onSuccess: () => {
      invalidateAll();
      if (deleteMode === 'request') {
        push('Deletion approval request submitted');
        setDeleteMode(null);
        setDeleteReason('');
      } else {
        push('Quotation deleted');
        navigate('/quotations');
      }
    },
    onError: (e: any) => push(e.message ?? 'Could not delete quotation', 'error'),
  });

  const decideApproval = useMutation({
    mutationFn: ({ approvalId, decision, comments }: { approvalId: string; decision: 'approved' | 'rejected'; comments?: string }) =>
      api<{ data: any; execution?: any }>(`/approvals/${approvalId}/decide`, {
        method: 'POST',
        body: { decision, comments },
      }),
    onSuccess: (_res, vars) => {
      invalidateAll();
      setApRejectTarget(null);
      setApRejectReason('');
      if (vars.decision === 'approved' && apRejectTarget?.action_type === 'delete') {
        push('Deletion approved and executed');
        navigate('/quotations');
        return;
      }
      push(vars.decision === 'approved' ? 'Request approved and applied' : 'Request rejected');
    },
    onError: (e: any) => push(e.message ?? 'Could not record approval decision', 'error'),
  });

  const action = (path: string, message: string, redirect?: string) =>
    api<{ data?: any }>(path, { method: 'POST', body: {} })
      .then((res) => {
        invalidateAll();
        if (res?.data?.awaiting_next_level || res?.data?.awaitingNextLevel) {
          const curLvl = Number(res.data.current_level ?? res.data.currentLevel ?? 2);
          const totLvl = Number(res.data.total_levels ?? res.data.totalLevels ?? curLvl);
          const nextApp = (res.data.next_approver ?? res.data.nextApprover) ? ` (${res.data.next_approver ?? res.data.nextApprover})` : '';
          push(`Level ${curLvl - 1} approved — routed to Level ${curLvl}/${totLvl}${nextApp} for final sign-off`);
        } else if (res?.data?.customerCreated && res?.data?.account?.legal_name) {
          push(`${message} — customer "${res.data.account.legal_name}" created`);
        } else {
          push(message);
        }
        if (redirect) navigate(redirect);
      })
      .catch((e) => push(e.message, 'error'));

  const reject = useMutation({
    mutationFn: () =>
      api(`/quotations/${id}/reject`, {
        method: 'POST',
        body: { comments: rejectReason.trim() || undefined },
      }),
    onSuccess: () => {
      invalidateAll();
      setRejectOpen(false);
      setRejectReason('');
      push('Quotation declined');
    },
    onError: (e: any) => push(e.message ?? 'Could not decline quotation', 'error'),
  });

  const totals = useMemo(
    () => computePreviewTotals(items, data?.data?.place_of_supply, data?.data?.supplier?.state_code),
    [items, data],
  );

  const editModalTotals = useMemo(
    () => computePreviewTotals(editItems, editHeader.place_of_supply, data?.data?.supplier?.state_code),
    [editItems, editHeader.place_of_supply, data],
  );

  if (isLoading) return <Spinner />;
  if (error || !data?.data) {
    return (
      <div className="card empty">
        <div className="serif text-[22px]">Quotation could not be loaded</div>
        <div className="text-[13px] muted mt-1">{(error as any)?.message ?? 'This quotation was not found in the active workspace.'}</div>
        <div className="mt-4"><Link to="/quotations" className="btn btn-sm"><ArrowLeft size={13} /> Back to quotations</Link></div>
      </div>
    );
  }
  const q = data.data;
  const isLocked = q.status === 'approved' || q.status === 'accepted';
  const isReversed = q.status === 'reversed';
  const linkedOrders: any[] = q.linkedOrders ?? [];
  const linkedInvoices: any[] = q.linkedInvoices ?? [];
  const pendingApprovals: any[] = q.pendingApprovals ?? [];
  const hasActiveDownstream =
    linkedOrders.some((o) => o.status !== 'cancelled') ||
    linkedInvoices.some((i) => !['void', 'cancelled'].includes(i.status));
  const hasAnyDownstream = linkedOrders.length > 0 || linkedInvoices.length > 0;

  const canDirectEdit = !isReversed && can('quotations:write') && (!isLocked || (can('quotations:approve') && !hasActiveDownstream));
  const canRequestEdit = !isReversed && can('quotations:write') && isLocked && !can('quotations:approve') && !hasActiveDownstream;
  const canDirectReverse = !isReversed && can('quotations:reverse') && !hasActiveDownstream;
  const canRequestReverse = !isReversed && can('quotations:write') && !can('quotations:reverse') && !hasActiveDownstream;
  const canDirectDelete = can('quotations:delete') && (!isLocked || can('quotations:approve')) && !hasAnyDownstream;
  const canRequestDelete = can('quotations:write') && !(can('quotations:delete') && (!isLocked || can('quotations:approve'))) && !hasAnyDownstream;

  const isSelfQuotation = Boolean(
    me?.user?.id &&
      (q.owner_id === me.user.id ||
        pendingApprovals.some((ap) => (ap.action_type || 'approve') === 'approve' && ap.requested_by === me.user.id)),
  );

  const canDecideApproval = (ap: any) => {
    if (!can('approvals:approve')) return false;
    if (me?.user?.id && (ap.requested_by === me.user.id || q.owner_id === me.user.id)) return false;
    const act = ap.action_type || 'approve';
    if (act === 'reverse') return can('quotations:reverse') || can('quotations:approve');
    if (act === 'delete') return can('quotations:delete') || can('quotations:approve');
    return can('quotations:approve');
  };

  const supplier = q.supplier ?? {};
  const supplierSettings = (supplier.settings && typeof supplier.settings === 'object' ? supplier.settings : {}) as Record<string, any>;
  const brandColor = resolveBrandColor(supplier.brand_color);

  const openEditModal = (mode: 'direct' | 'request') => {
    setEditHeader({
      title: q.title ?? '',
      account_id: q.account_id ?? '',
      opportunity_id: q.opportunity_id ?? '',
      valid_until: toDateInput(q.valid_until),
      place_of_supply: q.place_of_supply ?? supplier.state_code ?? '29',
      advance_pct: Number(q.advance_pct ?? 100),
      terms: q.terms ?? '',
      notes: q.notes ?? '',
    });
    setEditItems(items.map((it) => ({ ...it })));
    setEditReason('');
    setEditModalMode(mode);
  };

  const update = (idx: number, patch: Partial<Item>) => {
    setItems((prev) => prev.map((it, i) => (i === idx ? { ...it, ...patch } : it)));
    setDirty(true);
  };

  const addRow = () => {
    setItems((prev) => [...prev, { product_id: null, description: '', hsn_sac: '', quantity: 1, unit_price: 0, discount_pct: 0, gst_rate: 18 }]);
    setDirty(true);
  };

  const pickProduct = (idx: number, productId: string) => {
    const p = (products?.data ?? []).find((x) => x.id === productId);
    if (!p) return;
    update(idx, {
      product_id: p.id, description: p.name, hsn_sac: p.hsn_sac ?? '',
      unit_price: Number(p.list_price), gst_rate: Number(p.gst_rate),
    });
  };

  const updateEditItem = (idx: number, patch: Partial<Item>) => {
    setEditItems((prev) => prev.map((it, i) => (i === idx ? { ...it, ...patch } : it)));
  };

  const pickEditProduct = (idx: number, productId: string) => {
    const p = (products?.data ?? []).find((x) => x.id === productId);
    if (!p) return;
    updateEditItem(idx, {
      product_id: p.id,
      description: p.name,
      hsn_sac: p.hsn_sac ?? '',
      unit_price: Number(p.list_price),
      gst_rate: Number(p.gst_rate ?? 18),
    });
  };

  return (
    <div>
      <div className="no-print">
      <div className="page-head">
        <div>
          <Link to="/quotations" className="breadcrumb"><ArrowLeft size={12} /> Quotations</Link>
          <h1 className="page-title">{q.title}</h1>
          <p className="page-sub">
            {q.code} · {q.account_name ?? (q.opportunity_name ? `${q.opportunity_name} (customer auto-created on submission)` : 'Customer auto-created on submission')} · valid until {fmtDate(q.valid_until)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge value={q.status} />
          <div className="inline-flex items-center rounded-[10px] p-0.5" style={{ background: 'var(--surface-3)', border: '1px solid var(--line)' }}>
            <button
              type="button"
              className="px-2.5 py-1 text-[12px] font-medium rounded-[8px] transition-colors whitespace-nowrap"
              style={!previewMode ? { background: 'var(--surface)', color: 'var(--ink)', boxShadow: 'var(--shadow-sm)' } : { color: 'var(--ink-muted)' }}
              onClick={() => setPreviewMode(false)}
            >
              <span className="inline-flex items-center gap-1.5"><FileText size={12} /> {canDirectEdit ? 'Edit & terms' : 'Details'}</span>
            </button>
            <button
              type="button"
              className="px-2.5 py-1 text-[12px] font-medium rounded-[8px] transition-colors whitespace-nowrap"
              style={previewMode ? { background: 'var(--surface)', color: 'var(--ink)', boxShadow: 'var(--shadow-sm)' } : { color: 'var(--ink-muted)' }}
              onClick={() => setPreviewMode(true)}
            >
              <span className="inline-flex items-center gap-1.5"><Eye size={12} /> Print preview</span>
            </button>
          </div>
          <button type="button" className="btn btn-sm whitespace-nowrap" onClick={() => window.print()}>
            <Printer size={14} /> Print
          </button>
          {canDirectEdit ? (
            <button type="button" className="btn btn-sm whitespace-nowrap" onClick={() => openEditModal('direct')}>
              <Pencil size={13} /> {isLocked ? 'Edit (Authorised)' : 'Edit details'}
            </button>
          ) : canRequestEdit ? (
            <button type="button" className="btn btn-sm whitespace-nowrap" onClick={() => openEditModal('request')}>
              <Pencil size={13} /> Request edit
            </button>
          ) : null}
          {canDirectReverse ? (
            <button type="button" className="btn btn-sm whitespace-nowrap" style={{ color: 'var(--warning)' }} onClick={() => { setReverseReason(''); setReverseMode('direct'); }}>
              <RotateCcw size={13} /> Reverse
            </button>
          ) : canRequestReverse ? (
            <button type="button" className="btn btn-sm whitespace-nowrap" onClick={() => { setReverseReason(''); setReverseMode('request'); }}>
              <RotateCcw size={13} /> Request reverse
            </button>
          ) : null}
          {canDirectDelete ? (
            <button type="button" className="btn btn-sm whitespace-nowrap" style={{ color: 'var(--danger)' }} onClick={() => { setDeleteReason(''); setDeleteMode('direct'); }}>
              <Trash2 size={13} /> Delete
            </button>
          ) : canRequestDelete ? (
            <button type="button" className="btn btn-sm whitespace-nowrap" style={{ color: 'var(--danger)' }} onClick={() => { setDeleteReason(''); setDeleteMode('request'); }}>
              <Trash2 size={13} /> Request delete
            </button>
          ) : null}
          {q.status === 'draft' && can('quotations:write') ? (
            <button className="btn btn-primary btn-sm" onClick={() => action(`/quotations/${id}/send`, 'Quotation submitted')}>
              <Send size={14} /> Submit & send
            </button>
          ) : null}
          {['draft', 'sent'].includes(q.status) && can('quotations:approve') ? (
            <>
              <button
                className="btn btn-sm"
                disabled={isSelfQuotation}
                title={isSelfQuotation ? 'Self-approval is blocked — another peer approver must sign off' : undefined}
                onClick={() => action(`/quotations/${id}/approve`, 'Quotation approved')}
              >
                <Check size={14} /> Approve
              </button>
              <button
                className="btn btn-sm"
                style={{ color: 'var(--danger)' }}
                disabled={isSelfQuotation}
                title={isSelfQuotation ? 'Self-decision is blocked — another peer approver must decide' : undefined}
                onClick={() => setRejectOpen(true)}
              >
                <X size={14} /> Decline
              </button>
            </>
          ) : null}
          {q.status === 'approved' && can('orders:write') ? (
            <button className="btn btn-sm" onClick={() => action(`/quotations/${id}/convert-to-order`, 'Sales order created', '/sales-orders')}>
              <ShoppingCart size={14} /> To sales order
            </button>
          ) : null}
          {['approved', 'accepted'].includes(q.status) && can('invoices:write') ? (
            <button className="btn btn-primary btn-sm" onClick={() => action(`/invoices/from-quotation/${id}`, 'Invoice drafted', '/invoices')}>
              <FileDown size={14} /> Create invoice
            </button>
          ) : null}
        </div>
      </div>

      {pendingApprovals.length > 0 ? (
        <div className="mb-4 space-y-2">
          {pendingApprovals.map((ap) => {
            const payload = ap.payload && typeof ap.payload === 'object' ? ap.payload : {};
            const ruleSnapshot = ap.rule_snapshot && typeof ap.rule_snapshot === 'object' ? ap.rule_snapshot : {};
            const triggers: string[] = Array.isArray(ruleSnapshot.triggers) ? ruleSnapshot.triggers : [];
            const isSelfAp = Boolean(me?.user?.id && (ap.requested_by === me.user.id || q.owner_id === me.user.id));
            return (
              <div
                key={ap.id}
                className="card px-4 py-3 flex flex-wrap items-center justify-between gap-3"
                style={{ borderColor: 'var(--warning)', background: 'var(--warning-soft)' }}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <Clock size={14} color="var(--warning)" />
                    <span className="text-[13px] font-semibold">{ap.title}</span>
                    <span className="badge badge-warning">{titleCase(ap.action_type || 'approve')}</span>
                    <span className="badge badge-info">
                      Level {ap.level ?? 1}/{ap.total_levels ?? 1}
                    </span>
                    {ap.delegated_from_name ? (
                      <span className="badge badge-brand">Delegated from {ap.delegated_from_name}</span>
                    ) : null}
                    {ap.escalated_at ? (
                      <span className="badge badge-danger">Escalated</span>
                    ) : null}
                  </div>
                  <div className="text-[12px] muted mt-0.5">
                    Requested by {ap.requested_by_name ?? 'Team member'} · {fmtDateTime(ap.created_at)}
                    {ap.approver_name ? ` · Assigned to ${ap.approver_name}` : ''}
                    {payload.reason ? ` · Reason: “${payload.reason}”` : ''}
                    {ap.action_type === 'edit' && ap.amount ? ` · Proposed total ${inr(ap.amount)}` : ''}
                  </div>
                  {triggers.length > 0 ? (
                    <div className="text-[11.5px] muted mt-1">
                      Policy rule: {triggers.join(' · ')}
                    </div>
                  ) : null}
                </div>
                <div className="flex items-center gap-2">
                  {canDecideApproval(ap) ? (
                    <>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={decideApproval.isPending}
                        onClick={() => decideApproval.mutate({ approvalId: ap.id, decision: 'approved' })}
                      >
                        <Check size={13} /> Approve
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm"
                        style={{ color: 'var(--danger)' }}
                        disabled={decideApproval.isPending}
                        onClick={() => { setApRejectTarget(ap); setApRejectReason(''); }}
                      >
                        <X size={13} /> Reject
                      </button>
                    </>
                  ) : isSelfAp ? (
                    <span className="text-[11.5px] font-medium" style={{ color: 'var(--warning)' }}>
                      Peer approval required
                    </span>
                  ) : (
                    <Link to="/approvals" className="btn btn-sm">View in Approvals</Link>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : null}

      {previewMode ? (
        <div className="py-2">
          <QuotationPrintSheet
            quotation={q}
            itemsOverride={items}
            totalsOverride={totals}
          />
        </div>
      ) : (
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_340px] gap-3.5 items-start">
        <div className="card min-w-0 overflow-hidden">
          <div style={{ height: 4, background: brandColor }} />
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3" style={{ borderBottom: '1px solid var(--line)' }}>
            <div className="flex items-center gap-3 min-w-0">
              <CompanyLogoMark
                logoUrl={resolveCompanyLogoUrl(supplierSettings)}
                name={supplier.legal_name ?? supplier.name}
                initials={supplier.logo_initials}
                brandColor={brandColor}
                height={30}
              />
              <div className="min-w-0">
                <div className="text-[13.5px] font-semibold truncate">{supplier.legal_name ?? supplier.name ?? 'Line items'}</div>
                <div className="text-[11.5px] muted truncate">
                  {[supplier.gstin ? `GSTIN ${supplier.gstin}` : null, `${items.length} line item(s)`].filter(Boolean).join(' · ')}
                </div>
              </div>
            </div>
            {canDirectEdit ? (
              <div className="flex gap-2">
                <button className="btn btn-sm" onClick={addRow}><Plus size={13} /> Add line</button>
                <button className="btn btn-primary btn-sm" disabled={!dirty || save.isPending} onClick={() => save.mutate()}>
                  {save.isPending ? 'Saving…' : 'Save lines'}
                </button>
              </div>
            ) : null}
          </div>
          <div className="table-wrap">
            <table className="data compact">
              <thead>
                <tr>
                  <th style={{ minWidth: 176 }}>Item</th>
                  <th style={{ width: 86 }}>HSN/SAC</th>
                  <th style={{ width: 64, textAlign: 'right' }}>Qty</th>
                  <th style={{ width: 86, textAlign: 'right' }}>Rate</th>
                  <th style={{ width: 68, textAlign: 'right' }}>Disc %</th>
                  <th style={{ width: 68, textAlign: 'right' }}>GST %</th>
                  <th style={{ width: 96, textAlign: 'right' }}>Amount</th>
                  {canDirectEdit ? <th style={{ width: 40 }} /> : null}
                </tr>
              </thead>
              <tbody>
                {items.map((item, idx) => {
                  const gross = item.quantity * item.unit_price;
                  const net = gross * (1 - item.discount_pct / 100) * (1 + item.gst_rate / 100);
                  return (
                    <tr key={idx} style={{ cursor: 'default' }}>
                      <td>
                        <div className="flex flex-col gap-1">
                        <select
                          className="select"
                          style={{ height: 30, fontSize: 12 }}
                          value={item.product_id ?? ''}
                          disabled={!canDirectEdit}
                          onChange={(e) => pickProduct(idx, e.target.value)}
                        >
                          <option value="">Custom line…</option>
                          {(products?.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                        </select>
                        <input
                          className="input"
                          style={{ height: 30, fontSize: 12 }}
                          value={item.description}
                          placeholder="Description"
                          disabled={!canDirectEdit}
                          onChange={(e) => update(idx, { description: e.target.value })}
                        />
                        </div>
                      </td>
                      <td>
                        <input className="input" style={{ height: 30, width: 90, fontSize: 12 }} value={item.hsn_sac}
                               disabled={!canDirectEdit} onChange={(e) => update(idx, { hsn_sac: e.target.value })} />
                      </td>
                      <td>
                        <input className="input" type="number" style={{ height: 30, fontSize: 12, textAlign: 'right' }} value={item.quantity}
                               disabled={!canDirectEdit} onChange={(e) => update(idx, { quantity: Number(e.target.value) })} />
                      </td>
                      <td>
                        <input className="input" type="number" style={{ height: 30, fontSize: 12, textAlign: 'right' }} value={item.unit_price}
                               disabled={!canDirectEdit} onChange={(e) => update(idx, { unit_price: Number(e.target.value) })} />
                      </td>
                      <td>
                        <input className="input" type="number" style={{ height: 30, fontSize: 12, textAlign: 'right' }} value={item.discount_pct}
                               disabled={!canDirectEdit} onChange={(e) => update(idx, { discount_pct: Number(e.target.value) })} />
                      </td>
                      <td>
                        <input className="input" type="number" style={{ height: 30, fontSize: 12, textAlign: 'right' }} value={item.gst_rate}
                               disabled={!canDirectEdit} onChange={(e) => update(idx, { gst_rate: Number(e.target.value) })} />
                      </td>
                      <td className="num mono">{inr(net)}</td>
                      {canDirectEdit ? (
                        <td>
                          <button className="btn btn-ghost btn-sm btn-icon" onClick={() => { setItems((p) => p.filter((_, i) => i !== idx)); setDirty(true); }}>
                            <Trash2 size={13} />
                          </button>
                        </td>
                      ) : null}
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {!items.length ? <div className="empty text-[13px]">No line items yet — add your first line.</div> : null}
          </div>
        </div>

        <div className="space-y-4">
          <div className="card card-pad">
            <div className="text-[13px] font-semibold mb-3">Summary</div>
            <div className="space-y-2 text-[13px]">
              <Row label="Subtotal" value={inr(totals.subtotal)} />
              <Row label="Discount" value={`− ${inr(totals.discount)}`} />
              <Row label="Taxable value" value={inr(totals.taxable)} strong />
              {totals.interstate ? (
                <Row label="IGST" value={inr(totals.igst)} />
              ) : (
                <>
                  <Row label="CGST" value={inr(totals.cgst)} />
                  <Row label="SGST" value={inr(totals.sgst)} />
                </>
              )}
              <Row label="Round off" value={inr(totals.roundOff)} />
              <div style={{ borderTop: '1px solid var(--line)', marginTop: 8, paddingTop: 8 }}>
                <Row label="Total" value={inr(totals.total)} strong big />
              </div>
            </div>
            <div className="mt-3 text-[11.5px] muted">
              {totals.interstate ? 'Interstate supply — IGST applied.' : 'Intra-state supply — CGST + SGST applied.'}
              {' '}Place of supply {q.place_of_supply ?? '—'} vs supplier {q.supplier?.state_code ?? '—'}.
            </div>
          </div>

          <div className="card card-pad">
            <div className="text-[13px] font-semibold mb-2">Commercial terms</div>
            <dl className="kv" style={{ gridTemplateColumns: '120px 1fr' }}>
              <dt>Advance</dt><dd>{Number(q.advance_pct)}%</dd>
              <dt>Customer</dt>
              <dd>
                {q.account_id ? (
                  <Link to={`/accounts/${q.account_id}`} className="underline">
                    {q.account_name ?? 'View customer'}
                  </Link>
                ) : (
                  <span className="muted">Auto-created on submission</span>
                )}
              </dd>
              <dt>Opportunity</dt><dd>{q.opportunity_name ?? '—'}</dd>
              <dt>Owner</dt><dd>{q.owner_name ?? '—'}</dd>
              <dt>Approved</dt><dd>{q.approved_at ? fmtDate(q.approved_at) : 'Pending'}</dd>
            </dl>
            {q.terms ? <p className="text-[12px] muted mt-3 whitespace-pre-line">{q.terms}</p> : null}
            {q.notes ? <p className="text-[12px] muted mt-2 whitespace-pre-line">{q.notes}</p> : null}
            {hasAnyDownstream ? (
              <div className="mt-3 pt-3 text-[11.5px] muted space-y-1" style={{ borderTop: '1px solid var(--line)' }}>
                <div className="font-medium text-[12px]" style={{ color: 'var(--ink)' }}>Downstream links</div>
                {linkedOrders.map((o) => (
                  <div key={o.id}>Sales order <Link to="/sales-orders" className="mono underline">{o.code}</Link> ({o.status})</div>
                ))}
                {linkedInvoices.map((i) => (
                  <div key={i.id}>Invoice <Link to={`/invoices/${i.id}`} className="mono underline">{i.code}</Link> ({i.status})</div>
                ))}
              </div>
            ) : null}
          </div>
        </div>
      </div>
      )}
      </div>

      <div className="print-only">
        <QuotationPrintSheet
          quotation={q}
          itemsOverride={items}
          totalsOverride={totals}
        />
      </div>

      {/* Edit / Request Edit modal */}
      <Modal
        open={Boolean(editModalMode)}
        title={editModalMode === 'request' ? `Request edit approval for ${q.code}` : `Edit quotation ${q.code}`}
        onClose={() => !saveEditModal.isPending && setEditModalMode(null)}
        width={760}
        footer={
          <>
            <button type="button" className="btn btn-sm" disabled={saveEditModal.isPending} onClick={() => setEditModalMode(null)}>Cancel</button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={
                saveEditModal.isPending ||
                !editHeader.title.trim() ||
                (editModalMode === 'request' && !editReason.trim())
              }
              onClick={() => saveEditModal.mutate()}
            >
              {saveEditModal.isPending
                ? 'Submitting…'
                : editModalMode === 'request'
                  ? 'Submit edit request'
                  : 'Save changes'}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          {editModalMode === 'request' ? (
            <div className="rounded-[10px] px-3 py-2 text-[12.5px]" style={{ background: 'var(--warning-soft)', color: 'var(--ink)' }}>
              This quotation is locked ({q.status}). Your proposed changes will be sent to an approver and applied once approved.
            </div>
          ) : null}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">
              <label className="label">Quotation title</label>
              <input className="input" value={editHeader.title} onChange={(e) => setEditHeader({ ...editHeader, title: e.target.value })} />
            </div>
            <div>
              <label className="label">Opportunity (deal)</label>
              <select className="select" value={editHeader.opportunity_id} onChange={(e) => setEditHeader({ ...editHeader, opportunity_id: e.target.value })}>
                <option value="">No opportunity</option>
                {(opportunities?.data ?? []).map((o) => <option key={o.id} value={o.id}>{o.code ? `${o.code} · ` : ''}{o.name}</option>)}
              </select>
            </div>
            <div>
              <label className="label">Customer account</label>
              <select className="select" value={editHeader.account_id} onChange={(e) => setEditHeader({ ...editHeader, account_id: e.target.value })}>
                <option value="">Auto-created on submission</option>
                {(accounts?.data ?? []).map((a) => <option key={a.id} value={a.id}>{a.legal_name}</option>)}
              </select>
            </div>
            <div>
              <label className="label">Valid until</label>
              <input className="input" type="date" value={editHeader.valid_until} onChange={(e) => setEditHeader({ ...editHeader, valid_until: e.target.value })} />
            </div>
            <div>
              <label className="label">Place of supply (state code)</label>
              <input className="input" value={editHeader.place_of_supply} onChange={(e) => setEditHeader({ ...editHeader, place_of_supply: e.target.value })} />
            </div>
            <div>
              <label className="label">Advance %</label>
              <input className="input" type="number" value={editHeader.advance_pct} onChange={(e) => setEditHeader({ ...editHeader, advance_pct: Number(e.target.value) })} />
            </div>
            <div className="sm:col-span-2">
              <label className="label">Commercial terms</label>
              <textarea className="textarea" rows={2} value={editHeader.terms} onChange={(e) => setEditHeader({ ...editHeader, terms: e.target.value })} />
            </div>
            <div className="sm:col-span-2">
              <label className="label">Notes</label>
              <textarea className="textarea" rows={2} value={editHeader.notes} onChange={(e) => setEditHeader({ ...editHeader, notes: e.target.value })} />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="label mb-0">Line items · Proposed total <span className="mono">{inr(editModalTotals.total)}</span></label>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setEditItems((prev) => [...prev, { product_id: null, description: '', hsn_sac: '', quantity: 1, unit_price: 0, discount_pct: 0, gst_rate: 18 }])}
              >
                <Plus size={12} /> Add line
              </button>
            </div>
            <div className="space-y-2">
              {editItems.map((it, idx) => (
                <div key={idx} className="grid grid-cols-1 sm:grid-cols-[1.5fr_80px_70px_90px_70px_70px_32px] gap-1.5 items-center">
                  <div className="flex flex-col gap-1">
                    <select
                      className="select"
                      style={{ height: 28, fontSize: 12 }}
                      value={it.product_id ?? ''}
                      onChange={(e) => pickEditProduct(idx, e.target.value)}
                    >
                      <option value="">Custom line…</option>
                      {(products?.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                    </select>
                    <input
                      className="input"
                      style={{ height: 28, fontSize: 12 }}
                      value={it.description}
                      placeholder="Description"
                      onChange={(e) => updateEditItem(idx, { description: e.target.value })}
                    />
                  </div>
                  <input className="input" style={{ height: 28, fontSize: 12 }} placeholder="HSN" value={it.hsn_sac} onChange={(e) => updateEditItem(idx, { hsn_sac: e.target.value })} />
                  <input className="input" type="number" style={{ height: 28, fontSize: 12 }} title="Quantity" value={it.quantity} onChange={(e) => updateEditItem(idx, { quantity: Number(e.target.value) })} />
                  <input className="input" type="number" style={{ height: 28, fontSize: 12 }} title="Rate" value={it.unit_price} onChange={(e) => updateEditItem(idx, { unit_price: Number(e.target.value) })} />
                  <input className="input" type="number" style={{ height: 28, fontSize: 12 }} title="Disc %" value={it.discount_pct} onChange={(e) => updateEditItem(idx, { discount_pct: Number(e.target.value) })} />
                  <input className="input" type="number" style={{ height: 28, fontSize: 12 }} title="GST %" value={it.gst_rate} onChange={(e) => updateEditItem(idx, { gst_rate: Number(e.target.value) })} />
                  <button type="button" className="btn btn-ghost btn-sm btn-icon" onClick={() => setEditItems((prev) => prev.filter((_, i) => i !== idx))}>
                    <Trash2 size={12} />
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div>
            <label className="label">
              {editModalMode === 'request' ? 'Reason for edit request (required)' : 'Audit reason (optional)'}
            </label>
            <textarea
              className="textarea"
              rows={2}
              value={editReason}
              onChange={(e) => setEditReason(e.target.value)}
              placeholder="Explain the commercial adjustment…"
            />
          </div>
        </div>
      </Modal>

      {/* Reverse / Request Reverse modal */}
      <Modal
        open={Boolean(reverseMode)}
        title={reverseMode === 'request' ? `Request reversal of ${q.code}` : `Reverse quotation ${q.code}`}
        onClose={() => !submitReverse.isPending && setReverseMode(null)}
        width={440}
        footer={
          <>
            <button type="button" className="btn btn-sm" disabled={submitReverse.isPending} onClick={() => setReverseMode(null)}>Cancel</button>
            <button
              type="button"
              className="btn btn-danger btn-sm"
              disabled={submitReverse.isPending || !reverseReason.trim()}
              onClick={() => submitReverse.mutate()}
            >
              {submitReverse.isPending
                ? 'Processing…'
                : reverseMode === 'request'
                  ? 'Submit reversal request'
                  : 'Reverse quotation'}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <p className="text-[13px] muted">
            {reverseMode === 'request'
              ? `Submit an approval request to mark ${q.code} as Reversed. It will take effect once approved.`
              : `This marks ${q.code} as Reversed for auditability and cancels any pending approvals on it.`}
          </p>
          <div>
            <label className="label">Reason for reversal (required)</label>
            <textarea
              className="textarea"
              rows={3}
              value={reverseReason}
              onChange={(e) => setReverseReason(e.target.value)}
              placeholder="Customer cancelled scope, revised commercial terms…"
            />
          </div>
        </div>
      </Modal>

      {/* Delete / Request Delete modal */}
      <Modal
        open={Boolean(deleteMode)}
        title={deleteMode === 'request' ? `Request deletion of ${q.code}` : `Delete quotation ${q.code}?`}
        onClose={() => !submitDelete.isPending && setDeleteMode(null)}
        width={440}
        footer={
          <>
            <button type="button" className="btn btn-sm" disabled={submitDelete.isPending} onClick={() => setDeleteMode(null)}>Cancel</button>
            <button
              type="button"
              className="btn btn-danger btn-sm"
              disabled={submitDelete.isPending || (deleteMode === 'request' && !deleteReason.trim())}
              onClick={() => submitDelete.mutate()}
            >
              <Trash2 size={13} />{' '}
              {submitDelete.isPending
                ? 'Processing…'
                : deleteMode === 'request'
                  ? 'Submit delete request'
                  : 'Delete quotation'}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <p className="text-[13px] muted">
            {deleteMode === 'request'
              ? `You do not hold direct deletion rights for ${q.code}. Submit a deletion request for manager approval.`
              : `This permanently removes ${q.code} and its line items from the workspace.`}
          </p>
          <div>
            <label className="label">
              {deleteMode === 'request' ? 'Reason for deletion (required)' : 'Audit reason (optional)'}
            </label>
            <textarea
              className="textarea"
              rows={2}
              value={deleteReason}
              onChange={(e) => setDeleteReason(e.target.value)}
              placeholder="Duplicate draft, created in error…"
            />
          </div>
        </div>
      </Modal>

      {/* Reject approval request inline modal */}
      <Modal
        open={Boolean(apRejectTarget)}
        title={`Reject request: ${apRejectTarget?.title ?? ''}`}
        onClose={() => !decideApproval.isPending && setApRejectTarget(null)}
        width={420}
        footer={
          <>
            <button type="button" className="btn btn-sm" disabled={decideApproval.isPending} onClick={() => setApRejectTarget(null)}>Cancel</button>
            <button
              type="button"
              className="btn btn-danger btn-sm"
              disabled={decideApproval.isPending || !apRejectReason.trim()}
              onClick={() => decideApproval.mutate({ approvalId: apRejectTarget.id, decision: 'rejected', comments: apRejectReason.trim() })}
            >
              Reject request
            </button>
          </>
        }
      >
        <div>
          <label className="label">Reason for rejection</label>
          <textarea
            className="textarea"
            rows={3}
            value={apRejectReason}
            onChange={(e) => setApRejectReason(e.target.value)}
            placeholder="Share reason with requester…"
          />
        </div>
      </Modal>

      <Modal
        open={rejectOpen}
        title={`Decline quotation ${q.code}`}
        onClose={() => !reject.isPending && setRejectOpen(false)}
        width={420}
        footer={
          <>
            <button type="button" className="btn btn-sm" disabled={reject.isPending} onClick={() => setRejectOpen(false)}>Cancel</button>
            <button
              type="button"
              className="btn btn-danger btn-sm"
              disabled={reject.isPending}
              onClick={() => reject.mutate()}
            >
              {reject.isPending ? 'Declining…' : 'Decline quotation'}
            </button>
          </>
        }
      >
        <div>
          <label className="label">Reason / feedback (optional)</label>
          <textarea
            className="textarea"
            rows={3}
            value={rejectReason}
            onChange={(e) => setRejectReason(e.target.value)}
            placeholder="Margin too low, revise payment terms…"
          />
        </div>
      </Modal>
    </div>
  );
}

function Row({ label, value, strong, big }: { label: string; value: string; strong?: boolean; big?: boolean }) {
  return (
    <div className="flex items-center justify-between">
      <span className={strong ? 'font-medium' : 'muted'}>{label}</span>
      <span className={`mono ${strong ? 'font-semibold' : ''}`} style={big ? { fontSize: 17 } : undefined}>{value}</span>
    </div>
  );
}

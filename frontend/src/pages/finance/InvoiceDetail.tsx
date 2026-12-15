import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  BadgeCheck,
  Check,
  Clock,
  Eye,
  FileText,
  IndianRupee,
  Pencil,
  Plus,
  Printer,
  ReceiptText,
  RotateCcw,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { Badge, Modal, Spinner, useToast } from '@/components/ui/Primitives';
import { CompanyLogoMark, resolveBrandColor, resolveCompanyLogoUrl } from '@/components/ui/CompanyBrand';
import { InvoicePrintSheet } from '@/components/finance/InvoicePrintSheet';
import { fmtDate, fmtDateTime, gstStateLabel, inr, titleCase } from '@/lib/format';

interface InvoiceItemDraft {
  product_id: string | null;
  description: string;
  hsn_sac: string;
  quantity: number;
  unit_price: number;
  discount_pct: number;
  gst_rate: number;
}

interface InvoiceHeaderDraft {
  account_id: string;
  invoice_date: string;
  due_date: string;
  place_of_supply: string;
  notes: string;
}

function toDateInput(val?: string | null) {
  if (!val) return '';
  return String(val).slice(0, 10);
}

function computeInvoicePreview(items: InvoiceItemDraft[], placeOfSupply?: string | null, supplierState?: string | null) {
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

export default function InvoiceDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { can } = useAuth();
  const { push } = useToast();
  const [payOpen, setPayOpen] = useState(false);
  const [amount, setAmount] = useState('');
  const [mode, setMode] = useState('neft');
  const [reference, setReference] = useState('');
  const [items, setItems] = useState<InvoiceItemDraft[]>([]);
  const [dirty, setDirty] = useState(false);
  const [previewMode, setPreviewMode] = useState(false);

  // Edit / Request Edit modal
  const [editModalMode, setEditModalMode] = useState<'direct' | 'request' | null>(null);
  const [editHeader, setEditHeader] = useState<InvoiceHeaderDraft>({
    account_id: '',
    invoice_date: '',
    due_date: '',
    place_of_supply: '',
    notes: '',
  });
  const [editItems, setEditItems] = useState<InvoiceItemDraft[]>([]);
  const [editReason, setEditReason] = useState('');

  // Reverse / Request Reverse modal
  const [reverseMode, setReverseMode] = useState<'direct' | 'request' | null>(null);
  const [reverseReason, setReverseReason] = useState('');

  // Delete / Request Delete modal
  const [deleteMode, setDeleteMode] = useState<'direct' | 'request' | null>(null);
  const [deleteReason, setDeleteReason] = useState('');

  // Partial credit note modal
  const [cnModalOpen, setCnModalOpen] = useState(false);
  const [cnType, setCnType] = useState<'partial_return' | 'price_adjustment' | 'discount_adjustment'>('partial_return');
  const [cnReason, setCnReason] = useState('');
  const [cnItems, setCnItems] = useState<InvoiceItemDraft[]>([]);

  // Inline approval rejection modal
  const [apRejectTarget, setApRejectTarget] = useState<any | null>(null);
  const [apRejectReason, setApRejectReason] = useState('');

  const { data, isLoading, error } = useQuery({
    queryKey: ['invoice', id],
    queryFn: () => api<{ data: any }>(`/invoices/${id}`),
  });

  const { data: products } = useQuery({
    queryKey: ['ref', 'products'],
    queryFn: () => api<{ data: any[] }>('/products?pageSize=200'),
  });

  const { data: accounts } = useQuery({
    queryKey: ['ref', 'accounts'],
    queryFn: () => api<{ data: any[] }>('/accounts?pageSize=200'),
  });

  useEffect(() => {
    if (Array.isArray(data?.data?.items) && !dirty) {
      setItems(
        data.data.items.map((it: any) => ({
          product_id: it.product_id ?? null,
          description: it.description ?? '',
          hsn_sac: it.hsn_sac ?? '',
          quantity: Number(it.quantity),
          unit_price: Number(it.unit_price),
          discount_pct: Number(it.discount_pct ?? 0),
          gst_rate: Number(it.gst_rate ?? 18),
        })),
      );
    }
  }, [data, dirty]);

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['invoice', id] });
    qc.invalidateQueries({ queryKey: ['invoices'] });
    qc.invalidateQueries({ queryKey: ['payments'] });
    qc.invalidateQueries({ queryKey: ['approvals'] });
    qc.invalidateQueries({ queryKey: ['dashboard'] });
  };

  const issue = useMutation({
    mutationFn: () => api<{ data: any }>(`/invoices/${id}/issue`, { method: 'POST' }),
    onSuccess: (res) => {
      refresh();
      push(`Issued ${res?.data?.code ?? 'document'}`);
    },
    onError: (e: any) => push(e.message, 'error'),
  });

  const convert = useMutation({
    mutationFn: () => api<{ data: any }>(`/invoices/${id}/convert-to-tax-invoice`, { method: 'POST' }),
    onSuccess: (res) => {
      refresh();
      push('Tax invoice raised from proforma');
      if (res?.data?.id) navigate(`/invoices/${res.data.id}`);
    },
    onError: (e: any) => push(e.message, 'error'),
  });

  const pay = useMutation({
    mutationFn: () => api('/payments', {
      method: 'POST',
      body: {
        account_id: inv.account_id,
        amount: Number(amount),
        mode,
        reference,
        allocations: [{ invoiceId: id, amount: Number(amount) }],
      },
    }),
    onSuccess: () => { refresh(); setPayOpen(false); setAmount(''); push('Payment recorded and allocated'); },
    onError: (e: any) => push(e.message, 'error'),
  });

  const saveDraft = useMutation({
    mutationFn: () => api(`/invoices/${id}`, { method: 'PATCH', body: { items } }),
    onSuccess: () => {
      setDirty(false);
      refresh();
      push('Draft invoice updated');
    },
    onError: (e: any) => push(e.message ?? 'Could not save invoice lines', 'error'),
  });

  const saveEditModal = useMutation({
    mutationFn: () => {
      const payload = {
        account_id: editHeader.account_id || undefined,
        invoice_date: editHeader.invoice_date || undefined,
        due_date: editHeader.due_date || null,
        place_of_supply: editHeader.place_of_supply || undefined,
        notes: editHeader.notes,
        items: editItems,
      };
      if (editModalMode === 'request') {
        return api(`/invoices/${id}/request-action`, {
          method: 'POST',
          body: { actionType: 'edit', reason: editReason.trim(), payload },
        });
      }
      return api(`/invoices/${id}`, {
        method: 'PATCH',
        body: { ...payload, ...(editReason.trim() ? { reason: editReason.trim() } : {}) },
      });
    },
    onSuccess: () => {
      setDirty(false);
      refresh();
      push(
        editModalMode === 'request'
          ? 'Invoice edit approval request submitted'
          : 'Invoice updated',
      );
      setEditModalMode(null);
      setEditReason('');
    },
    onError: (e: any) => push(e.message ?? 'Could not update invoice', 'error'),
  });

  const submitReverse = useMutation({
    mutationFn: () => {
      if (reverseMode === 'request') {
        return api(`/invoices/${id}/request-action`, {
          method: 'POST',
          body: { actionType: 'reverse', reason: reverseReason.trim() },
        });
      }
      return api<{ data: { invoice: any; creditNote: any; releasedPayments: number } }>(`/invoices/${id}/reverse`, {
        method: 'POST',
        body: { reason: reverseReason.trim() },
      });
    },
    onSuccess: (res: any) => {
      refresh();
      if (reverseMode === 'request') {
        push('Invoice reversal request submitted for approval');
      } else if (res?.data?.creditNote?.code) {
        push(`Invoice cancelled & credit note ${res.data.creditNote.code} issued`);
      } else {
        push('Document voided');
      }
      setReverseMode(null);
      setReverseReason('');
    },
    onError: (e: any) => push(e.message ?? 'Could not reverse document', 'error'),
  });

  const issuePartialCredit = useMutation({
    mutationFn: () =>
      api<{ data: { creditNote: any; invoice: any; excessCredit: number } }>(`/invoices/${id}/credit-note`, {
        method: 'POST',
        body: {
          adjustment_type: cnType,
          reason: cnReason.trim(),
          items: cnItems,
        },
      }),
    onSuccess: (res) => {
      refresh();
      setCnModalOpen(false);
      setCnReason('');
      const cn = res?.data?.creditNote;
      const excess = Number(res?.data?.excessCredit ?? 0);
      push(
        excess > 0
          ? `Credit note ${cn?.code ?? ''} issued · ${inr(excess)} excess customer credit recorded`
          : `Credit note ${cn?.code ?? ''} issued`,
      );
      if (cn?.id) navigate(`/invoices/${cn.id}`);
    },
    onError: (e: any) => push(e.message ?? 'Could not issue partial credit note', 'error'),
  });

  const submitDelete = useMutation({
    mutationFn: () => {
      if (deleteMode === 'request') {
        return api(`/invoices/${id}/request-action`, {
          method: 'POST',
          body: { actionType: 'delete', reason: deleteReason.trim() },
        });
      }
      return api(`/invoices/${id}`, {
        method: 'DELETE',
        body: deleteReason.trim() ? { reason: deleteReason.trim() } : {},
      });
    },
    onSuccess: () => {
      refresh();
      if (deleteMode === 'request') {
        push('Deletion request submitted for approval');
        setDeleteMode(null);
        setDeleteReason('');
      } else {
        push('Document deleted');
        navigate('/invoices');
      }
    },
    onError: (e: any) => push(e.message ?? 'Could not delete document', 'error'),
  });

  const decideApproval = useMutation({
    mutationFn: ({ approvalId, decision, comments }: { approvalId: string; decision: 'approved' | 'rejected'; comments?: string }) =>
      api<{ data: any; execution?: any }>(`/approvals/${approvalId}/decide`, {
        method: 'POST',
        body: { decision, comments },
      }),
    onSuccess: (_res, vars) => {
      refresh();
      const targetWasDelete = apRejectTarget?.action_type === 'delete';
      setApRejectTarget(null);
      setApRejectReason('');
      if (vars.decision === 'approved' && targetWasDelete) {
        push('Deletion approved and executed');
        navigate('/invoices');
        return;
      }
      push(vars.decision === 'approved' ? 'Request approved and executed' : 'Request rejected');
    },
    onError: (e: any) => push(e.message ?? 'Could not record decision', 'error'),
  });

  const previewTotals = useMemo(() => {
    const interstate = Boolean(data?.data?.is_interstate);
    let subtotal = 0, discount = 0, taxable = 0, cgst = 0, sgst = 0, igst = 0;
    items.forEach((i) => {
      const gross = i.quantity * i.unit_price;
      const disc = (gross * i.discount_pct) / 100;
      const t = gross - disc;
      const tax = (t * i.gst_rate) / 100;
      subtotal += gross; discount += disc; taxable += t;
      if (interstate) igst += tax; else { cgst += tax / 2; sgst += tax / 2; }
    });
    const total = Math.round(taxable + cgst + sgst + igst);
    return { subtotal, discount, taxable, cgst, sgst, igst, total, roundOff: total - (taxable + cgst + sgst + igst) };
  }, [items, data?.data?.is_interstate]);

  const editModalTotals = useMemo(
    () => computeInvoicePreview(editItems, editHeader.place_of_supply, data?.data?.supplier?.state_code),
    [editItems, editHeader.place_of_supply, data?.data?.supplier?.state_code],
  );

  const cnTotals = useMemo(
    () => computeInvoicePreview(cnItems, data?.data?.place_of_supply, data?.data?.supplier?.state_code),
    [cnItems, data?.data?.place_of_supply, data?.data?.supplier?.state_code],
  );

  if (isLoading) return <Spinner />;
  if (error || !data?.data) {
    return (
      <div className="card empty">
        <div className="serif text-[22px]">Invoice could not be loaded</div>
        <div className="text-[13px] muted mt-1">{(error as any)?.message ?? 'This invoice was not found in the active workspace.'}</div>
        <div className="mt-4"><Link to="/invoices" className="btn btn-sm"><ArrowLeft size={13} /> Back to invoices</Link></div>
      </div>
    );
  }
  const inv = {
    ...data.data,
    items: Array.isArray(data.data.items) ? data.data.items : [],
    payments: Array.isArray(data.data.payments) ? data.data.payments : [],
    pendingApprovals: Array.isArray(data.data.pendingApprovals) ? data.data.pendingApprovals : [],
    creditNotes: Array.isArray(data.data.creditNotes) ? data.data.creditNotes : [],
  };
  const supplier = inv.supplier ?? {};
  const isDraft = inv.status === 'draft';
  const isTerminal = ['void', 'cancelled'].includes(inv.status);
  const hasPayments = inv.payments.length > 0 || Number(inv.amount_paid || 0) > 0;

  const isDraftEditable = isDraft && can('invoices:write');
  const canDirectEdit = !isTerminal && can('invoices:write') && (isDraft || can('invoices:approve'));
  const canRequestEdit = !isTerminal && can('invoices:write') && !isDraft && !can('invoices:approve');
  const canDirectReverse = !isTerminal && can('invoices:reverse');
  const canRequestReverse = !isTerminal && (can('invoices:write') || can('invoices:issue')) && !can('invoices:reverse');
  const canDirectDelete = !hasPayments && can('invoices:delete') && (isDraft || can('invoices:approve'));
  const canRequestDelete = !hasPayments && (can('invoices:write') || can('invoices:issue')) && !(can('invoices:delete') && (isDraft || can('invoices:approve')));

  const canDecideApproval = (ap: any) => {
    if (!can('approvals:approve')) return false;
    const act = ap.action_type || 'approve';
    if (act === 'reverse') return can('invoices:reverse') || can('invoices:approve');
    if (act === 'delete') return can('invoices:delete') || can('invoices:approve');
    return can('invoices:approve');
  };

  const openEditModal = (mode: 'direct' | 'request') => {
    setEditHeader({
      account_id: inv.account_id ?? '',
      invoice_date: toDateInput(inv.invoice_date),
      due_date: toDateInput(inv.due_date),
      place_of_supply: inv.place_of_supply ?? supplier.state_code ?? '29',
      notes: inv.notes ?? '',
    });
    setEditItems(items.map((it) => ({ ...it })));
    setEditReason('');
    setEditModalMode(mode);
  };

  const openPartialCreditModal = () => {
    setCnType('partial_return');
    setCnReason('');
    setCnItems(
      inv.items.map((it: any) => ({
        product_id: it.product_id ?? null,
        description: it.description ?? '',
        hsn_sac: it.hsn_sac ?? '',
        quantity: Number(it.quantity ?? 1),
        unit_price: Number(it.unit_price ?? 0),
        discount_pct: Number(it.discount_pct ?? 0),
        gst_rate: Number(it.gst_rate ?? 18),
      })),
    );
    setCnModalOpen(true);
  };

  const updateItem = (idx: number, patch: Partial<InvoiceItemDraft>) => {
    setItems((prev) => prev.map((it, i) => (i === idx ? { ...it, ...patch } : it)));
    setDirty(true);
  };
  const pickProduct = (idx: number, productId: string) => {
    const p = (products?.data ?? []).find((x) => x.id === productId);
    if (!p) return;
    updateItem(idx, {
      product_id: p.id,
      description: p.name,
      hsn_sac: p.hsn_sac ?? '',
      unit_price: Number(p.list_price),
      gst_rate: Number(p.gst_rate ?? 18),
    });
  };
  const addLine = () => {
    setItems((prev) => [...prev, { product_id: null, description: '', hsn_sac: '', quantity: 1, unit_price: 0, discount_pct: 0, gst_rate: 18 }]);
    setDirty(true);
  };

  const updateEditItem = (idx: number, patch: Partial<InvoiceItemDraft>) => {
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

  const shownSubtotal = isDraftEditable ? previewTotals.subtotal : inv.subtotal;
  const shownDiscount = isDraftEditable ? previewTotals.discount : inv.discount_total;
  const shownTaxable = isDraftEditable ? previewTotals.taxable : inv.taxable_value;
  const shownIgst = isDraftEditable ? previewTotals.igst : inv.igst;
  const shownCgst = isDraftEditable ? previewTotals.cgst : inv.cgst;
  const shownSgst = isDraftEditable ? previewTotals.sgst : inv.sgst;
  const shownRoundOff = isDraftEditable ? previewTotals.roundOff : inv.round_off;
  const shownTotal = isDraftEditable ? previewTotals.total : inv.total;

  const supplierSettings = (supplier.settings && typeof supplier.settings === 'object' ? supplier.settings : {}) as Record<string, any>;
  const brandColor = resolveBrandColor(supplier.brand_color);

  return (
    <div>
      {/* Screen workspace (hidden during window.print so printed output uses the clean A4 sheet) */}
      <div className="no-print">
      <div className="page-head">
        <div>
          <Link to="/invoices" className="breadcrumb"><ArrowLeft size={12} /> Invoices</Link>
          <h1 className="page-title">{inv.code}</h1>
          <p className="page-sub">
            {inv.doc_type === 'proforma' ? 'Proforma invoice' : inv.doc_type === 'credit_note' ? 'Credit note' : 'Tax invoice'} · {inv.account_name ?? 'No account'} · {fmtDate(inv.invoice_date)}
            {isDraft && inv.doc_type !== 'proforma' ? ' · Provisional draft code until issued' : ''}
            {inv.parent_invoice_id && inv.parent_invoice_code ? (
              <>
                {' · Adjustment for '}
                <Link to={`/invoices/${inv.parent_invoice_id}`} className="mono font-medium underline">
                  {inv.parent_invoice_code}
                </Link>
                {inv.adjustment_type ? ` (${titleCase(inv.adjustment_type)})` : ''}
              </>
            ) : null}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge value={inv.status} />
          <div className="inline-flex items-center rounded-[10px] p-0.5" style={{ background: 'var(--surface-3)', border: '1px solid var(--line)' }}>
            <button
              type="button"
              className="px-2.5 py-1 text-[12px] font-medium rounded-[8px] transition-colors whitespace-nowrap"
              style={!previewMode ? { background: 'var(--surface)', color: 'var(--ink)', boxShadow: 'var(--shadow-sm)' } : { color: 'var(--ink-muted)' }}
              onClick={() => setPreviewMode(false)}
            >
              <span className="inline-flex items-center gap-1.5"><FileText size={12} /> {isDraftEditable ? 'Edit & ledger' : 'Details'}</span>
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
          <Link to={`/invoices/${id}/print`} className="btn btn-sm whitespace-nowrap">
            Full print view
          </Link>
          <button className="btn btn-sm whitespace-nowrap" onClick={() => window.print()}><Printer size={14} /> Print</button>

          {canDirectEdit ? (
            <button type="button" className="btn btn-sm whitespace-nowrap" onClick={() => openEditModal('direct')}>
              <Pencil size={13} /> {isDraft ? 'Edit details' : 'Edit (Authorised)'}
            </button>
          ) : canRequestEdit ? (
            <button type="button" className="btn btn-sm whitespace-nowrap" onClick={() => openEditModal('request')}>
              <Pencil size={13} /> Request edit
            </button>
          ) : null}

          {canDirectReverse ? (
            <>
              {inv.doc_type === 'tax_invoice' && !isDraft ? (
                <button
                  type="button"
                  className="btn btn-sm whitespace-nowrap"
                  onClick={openPartialCreditModal}
                >
                  <FileText size={13} /> Partial credit note
                </button>
              ) : null}
              <button
                type="button"
                className="btn btn-sm whitespace-nowrap"
                style={{ color: 'var(--warning)' }}
                onClick={() => { setReverseReason(''); setReverseMode('direct'); }}
              >
                <RotateCcw size={13} /> Reverse
              </button>
            </>
          ) : canRequestReverse ? (
            <button
              type="button"
              className="btn btn-sm whitespace-nowrap"
              onClick={() => { setReverseReason(''); setReverseMode('request'); }}
            >
              <RotateCcw size={13} /> Request reverse
            </button>
          ) : null}

          {canDirectDelete ? (
            <button className="btn btn-sm whitespace-nowrap" style={{ color: 'var(--danger)' }} onClick={() => { setDeleteReason(''); setDeleteMode('direct'); }}>
              <Trash2 size={14} /> {isDraft ? 'Delete draft' : 'Delete'}
            </button>
          ) : canRequestDelete ? (
            <button className="btn btn-sm whitespace-nowrap" style={{ color: 'var(--danger)' }} onClick={() => { setDeleteReason(''); setDeleteMode('request'); }}>
              <Trash2 size={14} /> Request delete
            </button>
          ) : null}

          {inv.status === 'draft' && can('invoices:issue') ? (
            <button className="btn btn-primary btn-sm" disabled={issue.isPending || dirty} title={dirty ? 'Save line item changes before issuing' : undefined} onClick={() => issue.mutate()}>
              <BadgeCheck size={14} /> Issue document
            </button>
          ) : null}
          {inv.doc_type === 'proforma' && !['void', 'cancelled'].includes(inv.status) && can('invoices:issue') ? (
            <button className="btn btn-sm" onClick={() => convert.mutate()}>Convert to tax invoice</button>
          ) : null}
          {['issued', 'partially_paid', 'overdue'].includes(inv.status) && can('payments:write') ? (
            <button className="btn btn-sm" onClick={() => { setAmount(String(inv.balance)); setPayOpen(true); }}>
              <IndianRupee size={14} /> Record payment
            </button>
          ) : null}
        </div>
      </div>

      {inv.pendingApprovals.length > 0 ? (
        <div className="mb-4 space-y-2">
          {inv.pendingApprovals.map((ap: any) => {
            const payload = ap.payload && typeof ap.payload === 'object' ? ap.payload : {};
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
                  </div>
                  <div className="text-[12px] muted mt-0.5">
                    Requested by {ap.requested_by_name ?? 'Team member'} · {fmtDateTime(ap.created_at)}
                    {payload.reason ? ` · Reason: “${payload.reason}”` : ''}
                    {ap.action_type === 'edit' && ap.amount ? ` · Proposed total ${inr(ap.amount)}` : ''}
                  </div>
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
                  ) : (
                    <Link to="/approvals" className="btn btn-sm">View in Approvals</Link>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : null}

      {inv.creditNotes.length > 0 ? (
        <div
          className="card px-4 py-2.5 mb-4 flex flex-wrap items-center justify-between gap-2 text-[12.5px]"
          style={{ borderColor: 'var(--line-strong)', background: 'var(--surface-3)' }}
        >
          <div>
            <strong>Credit note(s) issued:</strong>{' '}
            {inv.creditNotes.map((cn: any, i: number) => (
              <span key={cn.id}>
                {i > 0 ? ', ' : ''}
                <Link to={`/invoices/${cn.id}`} className="mono font-semibold underline">{cn.code}</Link> ({inr(cn.total)}
                {cn.adjustment_type ? ` · ${titleCase(cn.adjustment_type)}` : ''})
              </span>
            ))}
          </div>
          <Badge value={inv.status} />
        </div>
      ) : null}

      {previewMode ? (
        <div className="py-2">
          <InvoicePrintSheet
            invoice={inv}
            itemsOverride={isDraftEditable ? items : undefined}
            totalsOverride={isDraftEditable ? previewTotals : undefined}
          />
        </div>
      ) : (
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_320px] gap-3.5 items-start">
        <div className="card overflow-hidden min-w-0">
          <div style={{ height: 4, background: brandColor }} />
          <div className="p-4 sm:p-7">
          <div className="flex justify-between gap-4 sm:gap-6 flex-wrap">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-3">
                <CompanyLogoMark
                  logoUrl={resolveCompanyLogoUrl(supplierSettings)}
                  name={supplier.legal_name ?? supplier.name}
                  initials={supplier.logo_initials}
                  brandColor={brandColor}
                  height={34}
                />
                <div className="min-w-0">
                  <div className="text-[11px] uppercase tracking-wider muted">Supplier</div>
                  <div className="text-[16px] font-semibold truncate">{supplier.legal_name ?? supplier.name}</div>
                </div>
              </div>
              <div className="text-[12px] muted mt-2 whitespace-pre-line">
                {supplier.address_line1 ?? ''}{supplier.address_line1 ? '\n' : ''}
                {[supplier.city, supplier.state, supplier.pincode].filter(Boolean).join(', ')}
              </div>
              <div className="text-[12px] mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5">
                <span className="mono">GSTIN {supplier.gstin ?? '—'}</span>
                {supplier.pan ? <span className="mono muted">PAN {supplier.pan}</span> : null}
              </div>
            </div>
            <div className="text-left sm:text-right">
              <div className="serif text-[26px]" style={{ color: 'var(--ink)' }}>
                {inv.doc_type === 'proforma' ? 'Proforma invoice' : inv.doc_type === 'credit_note' ? 'Credit note' : 'Tax invoice'}
              </div>
              <div className="text-[12px] muted mt-1 mono">{inv.code}</div>
              <div className="text-[12px] muted">Date {fmtDate(inv.invoice_date)}</div>
              <div className="text-[12px] muted">Due {fmtDate(inv.due_date)}</div>
              <div className="text-[12px] muted mt-1">Place of supply: {gstStateLabel(inv.place_of_supply, inv.account_state)}</div>
            </div>
          </div>

          <div className="mt-6 pt-5 grid grid-cols-1 sm:grid-cols-2 gap-4" style={{ borderTop: '1px solid var(--line)' }}>
            <div>
              <div className="text-[11px] uppercase tracking-wider muted">Billed to</div>
              <div className="text-[14px] font-semibold mt-1">{inv.account_name ?? '—'}</div>
              <div className="text-[12px] muted">{inv.billing_address ?? ''}</div>
              <div className="text-[12px] muted">{[inv.account_city, inv.account_state, inv.account_pincode].filter(Boolean).join(', ')}</div>
              <div className="text-[12px] mono mt-1">GSTIN {inv.account_gstin ?? 'Unregistered'}</div>
            </div>
            {(inv.sales_order_code || inv.quotation_code || inv.project_code) ? (
              <div className="sm:text-right">
                <div className="text-[11px] uppercase tracking-wider muted">Linked references</div>
                <div className="mt-1 space-y-0.5 text-[12px]">
                  {inv.sales_order_code ? <div>Sales order: <span className="mono font-medium">{inv.sales_order_code}</span></div> : null}
                  {inv.quotation_code ? <div>Quotation: <Link to={`/quotations/${inv.quotation_id}`} className="mono font-medium underline">{inv.quotation_code}</Link></div> : null}
                  {inv.project_code ? <div>Project: <span className="mono font-medium">{inv.project_code}</span></div> : null}
                </div>
              </div>
            ) : null}
          </div>

          {isDraftEditable ? (
            <div className="mt-6 flex items-center justify-between gap-2">
              <div className="text-[12.5px] font-semibold">Line items (Draft)</div>
              <div className="flex gap-2">
                <button type="button" className="btn btn-sm" onClick={addLine}><Plus size={13} /> Add line</button>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={!dirty || saveDraft.isPending}
                  onClick={() => saveDraft.mutate()}
                >
                  <Save size={13} /> {saveDraft.isPending ? 'Saving…' : 'Save lines'}
                </button>
              </div>
            </div>
          ) : null}

          <div className="table-wrap mt-3">
            <table className="data">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Description</th>
                  <th>HSN/SAC</th>
                  <th style={{ textAlign: 'right' }}>Qty</th>
                  <th style={{ textAlign: 'right' }}>Rate</th>
                  <th style={{ textAlign: 'right' }}>Disc %</th>
                  <th style={{ textAlign: 'right' }}>GST %</th>
                  <th style={{ textAlign: 'right' }}>Amount</th>
                  {isDraftEditable ? <th style={{ width: 40 }} /> : null}
                </tr>
              </thead>
              <tbody>
                {isDraftEditable ? (
                  items.map((it, i) => {
                    const gross = it.quantity * it.unit_price;
                    const lineTotal = gross * (1 - it.discount_pct / 100) * (1 + it.gst_rate / 100);
                    return (
                      <tr key={i} style={{ cursor: 'default' }}>
                        <td className="muted">{i + 1}</td>
                        <td>
                          <div className="flex flex-col gap-1">
                            <select
                              className="select"
                              style={{ height: 28, fontSize: 12 }}
                              value={it.product_id ?? ''}
                              onChange={(e) => pickProduct(i, e.target.value)}
                            >
                              <option value="">Custom line…</option>
                              {(products?.data ?? []).map((p) => (
                                <option key={p.id} value={p.id}>{p.name}</option>
                              ))}
                            </select>
                            <input
                              className="input"
                              style={{ height: 28, fontSize: 12 }}
                              value={it.description}
                              placeholder="Item description"
                              onChange={(e) => updateItem(i, { description: e.target.value })}
                            />
                          </div>
                        </td>
                        <td>
                          <input className="input mono" style={{ height: 28, width: 84, fontSize: 12 }} value={it.hsn_sac} onChange={(e) => updateItem(i, { hsn_sac: e.target.value })} />
                        </td>
                        <td>
                          <input className="input" type="number" style={{ height: 28, width: 64, fontSize: 12, textAlign: 'right' }} value={it.quantity} onChange={(e) => updateItem(i, { quantity: Number(e.target.value) })} />
                        </td>
                        <td>
                          <input className="input" type="number" style={{ height: 28, width: 86, fontSize: 12, textAlign: 'right' }} value={it.unit_price} onChange={(e) => updateItem(i, { unit_price: Number(e.target.value) })} />
                        </td>
                        <td>
                          <input className="input" type="number" style={{ height: 28, width: 64, fontSize: 12, textAlign: 'right' }} value={it.discount_pct} onChange={(e) => updateItem(i, { discount_pct: Number(e.target.value) })} />
                        </td>
                        <td>
                          <input className="input" type="number" style={{ height: 28, width: 64, fontSize: 12, textAlign: 'right' }} value={it.gst_rate} onChange={(e) => updateItem(i, { gst_rate: Number(e.target.value) })} />
                        </td>
                        <td className="num mono">{inr(lineTotal)}</td>
                        <td>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm btn-icon"
                            onClick={() => { setItems((p) => p.filter((_, idx) => idx !== i)); setDirty(true); }}
                            title="Remove line"
                          >
                            <Trash2 size={13} />
                          </button>
                        </td>
                      </tr>
                    );
                  })
                ) : (
                  inv.items.map((it: any, i: number) => (
                    <tr key={it.id} style={{ cursor: 'default' }}>
                      <td className="muted">{i + 1}</td>
                      <td>{it.description}</td>
                      <td className="mono muted">{it.hsn_sac ?? '—'}</td>
                      <td className="num">{Number(it.quantity)}</td>
                      <td className="num">{inr(it.unit_price)}</td>
                      <td className="num">{Number(it.discount_pct)}%</td>
                      <td className="num">{Number(it.gst_rate)}%</td>
                      <td className="num mono">{inr(it.line_total)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
            {isDraftEditable && !items.length ? (
              <div className="empty text-[13px]">No line items yet — add at least one line before issuing.</div>
            ) : null}
          </div>

          <div className="flex justify-end mt-6">
            <div className="w-full sm:w-[320px]">
              <div className="space-y-1.5 text-[13px]">
                <Line label="Subtotal" value={inr(shownSubtotal)} />
                <Line label="Discount" value={`− ${inr(shownDiscount)}`} />
                <Line label="Taxable value" value={inr(shownTaxable)} />
                {inv.is_interstate || Number(shownIgst) > 0 ? <Line label="IGST" value={inr(shownIgst)} /> : (
                  <>
                    <Line label="CGST" value={inr(shownCgst)} />
                    <Line label="SGST" value={inr(shownSgst)} />
                  </>
                )}
                <Line label="Round off" value={inr(shownRoundOff)} />
                <div style={{ borderTop: '1px solid var(--line)', paddingTop: 8, marginTop: 6 }}>
                  <Line label="Total" value={inr(shownTotal)} strong />
                  <Line label="Paid" value={inr(inv.amount_paid)} />
                  <Line label="Balance due" value={inr(isDraftEditable ? Math.max(0, shownTotal - Number(inv.amount_paid || 0)) : inv.balance)} strong />
                </div>
              </div>
              {inv.notes ? (
                <div className="text-[11.5px] muted mt-3 whitespace-pre-line">{inv.notes}</div>
              ) : null}
              <div className="text-[11.5px] muted mt-4 leading-relaxed">
                {inv.doc_type === 'proforma'
                  ? 'This is a proforma invoice. It is not a statutory tax document and cannot be used for input tax credit.'
                  : inv.doc_type === 'credit_note'
                    ? 'Statutory GST credit note issued against a reversed tax invoice.'
                    : 'Payment due within the agreed credit period. Interest may apply on delayed payments.'}
              </div>
            </div>
          </div>
          </div>
        </div>

        <div className="space-y-4">
          <div className="card card-pad">
            <div className="text-[13px] font-semibold mb-3">Payments received</div>
            {inv.payments?.length ? (
              <div className="space-y-2">
                {inv.payments.map((p: any, i: number) => (
                  <div key={i} className="flex items-center justify-between text-[12.5px] py-1.5" style={{ borderBottom: '1px solid var(--line)' }}>
                    <div>
                      <div className="mono">{p.code}</div>
                      <div className="text-[11px] muted">{p.mode} · {fmtDate(p.received_on)}</div>
                    </div>
                    <span className="mono font-medium">{inr(p.amount)}</span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-[12.5px] muted">No payment allocated yet.</div>
            )}
            <div className="mt-3 flex items-center justify-between text-[13px]">
              <span className="muted">Outstanding</span>
              <span className="mono font-semibold">{inr(inv.balance)}</span>
            </div>
            {hasPayments && !isTerminal ? (
              <div className="text-[11px] muted mt-2">
                Allocated payments block direct deletion; use <strong>Reverse</strong> to unallocate receipts and issue a credit note.
              </div>
            ) : null}
          </div>

          <div className="card card-pad">
            <div className="text-[13px] font-semibold mb-2">Document trail</div>
            <div className="timeline">
              <div className="timeline-item">
                <div className="text-[12.5px]">Created</div>
                <div className="text-[11px] muted">{fmtDate(inv.created_at)}</div>
              </div>
              {inv.issued_at ? (
                <div className="timeline-item">
                  <div className="text-[12.5px]">Issued</div>
                  <div className="text-[11px] muted">{fmtDate(inv.issued_at)}</div>
                </div>
              ) : null}
              <div className="timeline-item">
                <div className="text-[12.5px]">Status</div>
                <div className="text-[11px] muted"><Badge value={inv.status} /></div>
              </div>
            </div>
          </div>
        </div>
      </div>
      )}
      </div>

      {/* Print-only A4 branded invoice output */}
      <div className="print-only">
        <InvoicePrintSheet
          invoice={inv}
          itemsOverride={isDraftEditable ? items : undefined}
          totalsOverride={isDraftEditable ? previewTotals : undefined}
        />
      </div>

      <Modal
        open={payOpen}
        title={`Record payment against ${inv.code}`}
        onClose={() => setPayOpen(false)}
        footer={
          <>
            <button className="btn btn-sm" onClick={() => setPayOpen(false)}>Cancel</button>
            <button className="btn btn-primary btn-sm" disabled={!amount || pay.isPending} onClick={() => pay.mutate()}>
              <ReceiptText size={14} /> {pay.isPending ? 'Posting…' : 'Post payment'}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <div>
            <label className="label">Amount (₹)</label>
            <input className="input" type="number" value={amount} onChange={(e) => setAmount(e.target.value)} />
            <div className="hint">Outstanding balance {inr(inv.balance)}. Allocation is posted transactionally.</div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="label">Mode</label>
              <select className="select" value={mode} onChange={(e) => setMode(e.target.value)}>
                {['upi', 'neft', 'rtgs', 'cheque', 'cash', 'card', 'razorpay'].map((m) => (
                  <option key={m} value={m}>{m.toUpperCase()}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="label">Reference</label>
              <input className="input" value={reference} onChange={(e) => setReference(e.target.value)} placeholder="UTR / cheque no." />
            </div>
          </div>
        </div>
      </Modal>

      {/* Edit / Request Edit modal */}
      <Modal
        open={Boolean(editModalMode)}
        title={editModalMode === 'request' ? `Request edit approval for ${inv.code}` : `Edit ${inv.code}`}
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
                (!isDraft && editItems.length === 0) ||
                ((editModalMode === 'request' || !isDraft) && !editReason.trim()) ||
                Number(inv.amount_paid || 0) > editModalTotals.total + 0.01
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
              This document is {inv.status}. Your proposed changes will be sent to Finance approval before taking effect.
            </div>
          ) : null}
          {Number(inv.amount_paid || 0) > editModalTotals.total + 0.01 ? (
            <div className="rounded-[10px] px-3 py-2 text-[12.5px]" style={{ background: 'var(--danger-soft)', color: 'var(--danger)' }}>
              Proposed total ({inr(editModalTotals.total)}) cannot be less than allocated payments ({inr(inv.amount_paid)}). Reverse the invoice instead.
            </div>
          ) : null}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="label">Customer account</label>
              <select className="select" value={editHeader.account_id} onChange={(e) => setEditHeader({ ...editHeader, account_id: e.target.value })}>
                <option value="">Select account…</option>
                {(accounts?.data ?? []).map((a) => <option key={a.id} value={a.id}>{a.legal_name}</option>)}
              </select>
            </div>
            <div>
              <label className="label">Place of supply (state code)</label>
              <input className="input" value={editHeader.place_of_supply} onChange={(e) => setEditHeader({ ...editHeader, place_of_supply: e.target.value })} />
            </div>
            <div>
              <label className="label">Invoice date</label>
              <input className="input" type="date" value={editHeader.invoice_date} onChange={(e) => setEditHeader({ ...editHeader, invoice_date: e.target.value })} />
            </div>
            <div>
              <label className="label">Due date</label>
              <input className="input" type="date" value={editHeader.due_date} onChange={(e) => setEditHeader({ ...editHeader, due_date: e.target.value })} />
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
                  <input className="input" type="number" style={{ height: 28, fontSize: 12 }} value={it.quantity} onChange={(e) => updateEditItem(idx, { quantity: Number(e.target.value) })} />
                  <input className="input" type="number" style={{ height: 28, fontSize: 12 }} value={it.unit_price} onChange={(e) => updateEditItem(idx, { unit_price: Number(e.target.value) })} />
                  <input className="input" type="number" style={{ height: 28, fontSize: 12 }} value={it.discount_pct} onChange={(e) => updateEditItem(idx, { discount_pct: Number(e.target.value) })} />
                  <input className="input" type="number" style={{ height: 28, fontSize: 12 }} value={it.gst_rate} onChange={(e) => updateEditItem(idx, { gst_rate: Number(e.target.value) })} />
                  <button type="button" className="btn btn-ghost btn-sm btn-icon" onClick={() => setEditItems((prev) => prev.filter((_, i) => i !== idx))}>
                    <Trash2 size={12} />
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div>
            <label className="label">
              {editModalMode === 'request' || !isDraft ? 'Reason for invoice change (required)' : 'Audit reason (optional)'}
            </label>
            <textarea
              className="textarea"
              rows={2}
              value={editReason}
              onChange={(e) => setEditReason(e.target.value)}
              placeholder="GSTIN / HSN correction, agreed rate amendment…"
            />
          </div>
        </div>
      </Modal>

      {/* Reverse / Request Reverse modal */}
      <Modal
        open={Boolean(reverseMode)}
        title={reverseMode === 'request' ? `Request reversal for ${inv.code}` : `Reverse ${inv.code}`}
        onClose={() => !submitReverse.isPending && setReverseMode(null)}
        width={460}
        footer={
          <>
            <button type="button" className="btn btn-sm" disabled={submitReverse.isPending} onClick={() => setReverseMode(null)}>Cancel</button>
            <button
              type="button"
              className="btn btn-danger btn-sm"
              disabled={submitReverse.isPending || !reverseReason.trim()}
              onClick={() => submitReverse.mutate()}
            >
              <RotateCcw size={13} />{' '}
              {submitReverse.isPending
                ? 'Processing…'
                : reverseMode === 'request'
                  ? 'Submit reversal request'
                  : inv.doc_type === 'tax_invoice' && !isDraft
                    ? 'Reverse & issue credit note'
                    : 'Void document'}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <div className="rounded-[10px] px-3 py-2 text-[12.5px]" style={{ background: 'var(--warning-soft)', color: 'var(--ink)' }}>
            {inv.doc_type === 'tax_invoice' && !isDraft
              ? 'Reversing an issued tax invoice generates a statutory GST Credit Note, marks this invoice Cancelled, and returns any allocated payments to customer unallocated credit.'
              : 'Reversing marks this document Void and returns any allocated payments to customer unallocated credit.'}
          </div>
          <div>
            <label className="label">Reversal reason (required)</label>
            <textarea
              className="textarea"
              rows={3}
              value={reverseReason}
              onChange={(e) => setReverseReason(e.target.value)}
              placeholder="Billing error, order cancelled, credit adjustment…"
            />
          </div>
        </div>
      </Modal>

      {/* Delete / Request Delete modal */}
      <Modal
        open={Boolean(deleteMode)}
        title={deleteMode === 'request' ? `Request deletion of ${inv.code}` : `Delete ${inv.code}?`}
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
                  : 'Delete document'}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <p className="text-[13px] muted">
            {deleteMode === 'request'
              ? `Submit a deletion request for ${inv.code}. It will be deleted permanently only after finance approval.`
              : `This permanently deletes ${inv.doc_type === 'proforma' ? 'proforma' : inv.doc_type === 'credit_note' ? 'credit note' : 'invoice'} ${inv.code} and its line items.`}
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
              placeholder="Duplicate draft, raised against wrong customer…"
            />
          </div>
        </div>
      </Modal>

      {/* Inline approval rejection modal */}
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
      {/* Partial Credit Note modal */}
      <Modal
        open={cnModalOpen}
        title={`Issue partial credit note against ${inv.code}`}
        onClose={() => !issuePartialCredit.isPending && setCnModalOpen(false)}
        width={760}
        footer={
          <>
            <button type="button" className="btn btn-sm" disabled={issuePartialCredit.isPending} onClick={() => setCnModalOpen(false)}>Cancel</button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={
                issuePartialCredit.isPending ||
                cnReason.trim().length < 3 ||
                cnItems.length === 0 ||
                cnTotals.total <= 0
              }
              onClick={() => issuePartialCredit.mutate()}
            >
              {issuePartialCredit.isPending ? 'Issuing…' : `Issue credit note (${inr(cnTotals.total)})`}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="rounded-[10px] px-3 py-2 text-[12.5px]" style={{ background: 'var(--surface-2)', border: '1px solid var(--line)' }}>
            Enter only the credited quantities, price reductions, or discount amounts. A statutory FY credit note (<span className="mono">CN/*</span>) will be issued and the parent invoice balance recalculated.
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="label">Adjustment type</label>
              <select
                className="select"
                value={cnType}
                onChange={(e) => setCnType(e.target.value as any)}
              >
                <option value="partial_return">Partial goods / license return</option>
                <option value="price_adjustment">Post-sale price adjustment</option>
                <option value="discount_adjustment">Post-sale discount adjustment</option>
              </select>
            </div>
            <div>
              <label className="label">Reason (mandatory)</label>
              <input
                className="input"
                value={cnReason}
                onChange={(e) => setCnReason(e.target.value)}
                placeholder="Damaged units returned, rate credit agreed…"
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="label mb-0">
                Credit line items · Total credit <span className="mono">{inr(cnTotals.total)}</span>
              </label>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() =>
                  setCnItems((prev) => [
                    ...prev,
                    { product_id: null, description: '', hsn_sac: '', quantity: 1, unit_price: 0, discount_pct: 0, gst_rate: 18 },
                  ])
                }
              >
                <Plus size={12} /> Add line
              </button>
            </div>
            <div className="space-y-2">
              {cnItems.map((it, idx) => (
                <div key={idx} className="grid grid-cols-1 sm:grid-cols-[1.6fr_80px_70px_90px_70px_70px_32px] gap-1.5 items-center">
                  <input
                    className="input"
                    style={{ height: 30, fontSize: 12 }}
                    value={it.description}
                    placeholder="Credited item description"
                    onChange={(e) =>
                      setCnItems((prev) => prev.map((row, i) => (i === idx ? { ...row, description: e.target.value } : row)))
                    }
                  />
                  <input
                    className="input mono"
                    style={{ height: 30, fontSize: 12 }}
                    placeholder="HSN"
                    value={it.hsn_sac}
                    onChange={(e) =>
                      setCnItems((prev) => prev.map((row, i) => (i === idx ? { ...row, hsn_sac: e.target.value } : row)))
                    }
                  />
                  <input
                    className="input"
                    type="number"
                    min="0"
                    step="0.01"
                    style={{ height: 30, fontSize: 12 }}
                    title="Qty"
                    value={it.quantity}
                    onChange={(e) =>
                      setCnItems((prev) => prev.map((row, i) => (i === idx ? { ...row, quantity: Number(e.target.value) } : row)))
                    }
                  />
                  <input
                    className="input"
                    type="number"
                    min="0"
                    step="0.01"
                    style={{ height: 30, fontSize: 12 }}
                    title="Unit rate"
                    value={it.unit_price}
                    onChange={(e) =>
                      setCnItems((prev) => prev.map((row, i) => (i === idx ? { ...row, unit_price: Number(e.target.value) } : row)))
                    }
                  />
                  <input
                    className="input"
                    type="number"
                    min="0"
                    max="100"
                    step="0.01"
                    style={{ height: 30, fontSize: 12 }}
                    title="Disc %"
                    value={it.discount_pct}
                    onChange={(e) =>
                      setCnItems((prev) => prev.map((row, i) => (i === idx ? { ...row, discount_pct: Number(e.target.value) } : row)))
                    }
                  />
                  <input
                    className="input"
                    type="number"
                    min="0"
                    max="100"
                    step="0.01"
                    style={{ height: 30, fontSize: 12 }}
                    title="GST %"
                    value={it.gst_rate}
                    onChange={(e) =>
                      setCnItems((prev) => prev.map((row, i) => (i === idx ? { ...row, gst_rate: Number(e.target.value) } : row)))
                    }
                  />
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm btn-icon"
                    onClick={() => setCnItems((prev) => prev.filter((_, i) => i !== idx))}
                    title="Remove line"
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      </Modal>
    </div>
  );
}

function Line({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex items-center justify-between">
      <span className={strong ? 'font-medium' : 'muted'}>{label}</span>
      <span className={`mono ${strong ? 'font-semibold' : ''}`}>{value}</span>
    </div>
  );
}

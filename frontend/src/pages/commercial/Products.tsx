import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { RESOURCES, type ResourceConfig } from '@/lib/resources';
import { ResourcePage } from '@/components/crud/ResourcePage';
import { Modal, useToast } from '@/components/ui/Primitives';
import { inr } from '@/lib/format';

const priceListConfig: ResourceConfig = {
  key: 'price-lists',
  title: 'Price lists',
  subtitle: 'Dated price books with per-product overrides.',
  endpoint: '/price-lists',
  permission: 'products',
  singular: 'Price list',
  createLabel: 'New price list',
  columns: [
    { key: 'name', label: 'Price list', type: 'sub', subKey: 'currency' },
    { key: 'valid_from', label: 'Valid from', type: 'date' },
    { key: 'valid_to', label: 'Valid to', type: 'date' },
    { key: 'item_count', label: 'Items', type: 'num', align: 'right' },
    { key: 'is_default', label: 'Default', type: 'badge' },
    { key: 'status', label: 'Status', type: 'badge' },
  ],
  fields: [
    { name: 'name', label: 'Name', type: 'text', required: true, full: true },
    { name: 'currency', label: 'Currency', type: 'text' },
    { name: 'valid_from', label: 'Valid from', type: 'date' },
    { name: 'valid_to', label: 'Valid to', type: 'date' },
    { name: 'is_default', label: 'Default list', type: 'bool' },
    { name: 'status', label: 'Status', type: 'select', options: [{ value: 'active', label: 'Active' }, { value: 'inactive', label: 'Inactive' }] },
  ],
};

export default function Products() {
  const [tab, setTab] = useState<'products' | 'pricing'>('products');

  return (
    <div>
      <div className="tabs" style={{ marginBottom: 0 }}>
        <div className={`tab ${tab === 'products' ? 'active' : ''}`} onClick={() => setTab('products')}>Catalogue</div>
        <div className={`tab ${tab === 'pricing' ? 'active' : ''}`} onClick={() => setTab('pricing')}>Price lists</div>
      </div>
      {tab === 'products' ? <ResourcePage config={RESOURCES.products} /> : <PriceLists />}
    </div>
  );
}

function PriceLists() {
  const { data } = useQuery({ queryKey: ['price-lists'], queryFn: () => api<{ data: any[] }>('/price-lists') });
  const rows = data?.data ?? [];
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const active = rows.find((r) => r.id === selectedId) ?? rows[0] ?? null;

  return (
    <div className="mt-4">
      <ResourcePage config={priceListConfig} />
      {rows.length > 0 && active ? (
        <div className="mt-4 space-y-2">
          <div className="flex items-center justify-end gap-2">
            <label className="text-[12px] muted" htmlFor="active-price-list-select">Inspect overrides for:</label>
            <select
              id="active-price-list-select"
              className="select w-auto min-w-[220px]"
              value={active.id}
              onChange={(e) => setSelectedId(e.target.value)}
            >
              {rows.map((r) => (
                <option key={r.id} value={r.id}>{r.name} ({r.currency ?? 'INR'})</option>
              ))}
            </select>
          </div>
          <PriceListItems priceListId={active.id} name={active.name} />
        </div>
      ) : null}
    </div>
  );
}

function PriceListItems({ priceListId, name }: { priceListId: string; name: string }) {
  const { can } = useAuth();
  const { push } = useToast();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<any | null>(null);
  const [productId, setProductId] = useState('');
  const [price, setPrice] = useState('');
  const [discountPct, setDiscountPct] = useState('0');

  const { data, isLoading } = useQuery({
    queryKey: ['price-list-items', priceListId],
    queryFn: () => api<{ data: any[] }>(`/price-lists/${priceListId}/items`),
  });
  const { data: productsRes } = useQuery({
    queryKey: ['ref', 'products'],
    queryFn: () => api<{ data: any[] }>('/products?pageSize=200'),
  });

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['price-list-items', priceListId] });
    qc.invalidateQueries({ queryKey: ['price-lists'] });
  };

  const save = useMutation({
    mutationFn: () =>
      editing
        ? api(`/price-lists/${priceListId}/items/${editing.id}`, {
            method: 'PATCH',
            body: { price: Number(price), discountPct: Number(discountPct || 0) },
          })
        : api(`/price-lists/${priceListId}/items`, {
            method: 'POST',
            body: { productId, price: Number(price), discountPct: Number(discountPct || 0) },
          }),
    onSuccess: () => {
      refresh();
      setOpen(false);
      setEditing(null);
      push(editing ? 'Price override updated' : 'Price override added');
    },
    onError: (e: any) => push(e.message ?? 'Could not save override', 'error'),
  });

  const remove = useMutation({
    mutationFn: (itemId: string) => api(`/price-lists/${priceListId}/items/${itemId}`, { method: 'DELETE' }),
    onSuccess: () => {
      refresh();
      push('Price override removed');
    },
    onError: (e: any) => push(e.message ?? 'Could not remove override', 'error'),
  });

  if (isLoading) return null;
  const rows = data?.data ?? [];
  const products = productsRes?.data ?? [];

  const openNew = () => {
    setEditing(null);
    setProductId(products[0]?.id ?? '');
    setPrice(products[0]?.list_price ? String(products[0].list_price) : '');
    setDiscountPct('0');
    setOpen(true);
  };

  const openEdit = (r: any) => {
    setEditing(r);
    setProductId(r.product_id);
    setPrice(String(r.price));
    setDiscountPct(String(r.discount_pct ?? 0));
    setOpen(true);
  };

  return (
    <div className="card mt-4">
      <div className="flex items-center justify-between px-4 py-3" style={{ borderBottom: '1px solid var(--line)' }}>
        <div>
          <div className="text-[13.5px] font-semibold">{name} — item pricing</div>
          <div className="text-[12px] muted">{rows.length} products with an override on this list</div>
        </div>
        {can('products:write') ? (
          <button className="btn btn-sm btn-primary" onClick={openNew}>
            <Plus size={13} /> Add override
          </button>
        ) : null}
      </div>
      <div className="table-wrap">
        <table className="data">
          <thead>
            <tr>
              <th>Product</th>
              <th>Code</th>
              <th className="text-right">Override</th>
              <th className="text-right">Discount</th>
              <th className="text-right">GST</th>
              {can('products:write') || can('products:delete') ? <th /> : null}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} style={{ cursor: 'default' }}>
                <td className="cell-strong">{r.product_name}</td>
                <td className="mono muted">{r.product_code}</td>
                <td className="num">{inr(r.price)}</td>
                <td className="num">{Number(r.discount_pct)}%</td>
                <td className="num">{Number(r.gst_rate)}%</td>
                {can('products:write') || can('products:delete') ? (
                  <td className="num">
                    <div className="inline-flex items-center gap-1">
                      {can('products:write') ? (
                        <button className="btn btn-ghost btn-icon btn-sm" title="Edit override" onClick={() => openEdit(r)}>
                          <Pencil size={13} />
                        </button>
                      ) : null}
                      {can('products:delete') ? (
                        <button className="btn btn-ghost btn-icon btn-sm" title="Delete override" onClick={() => remove.mutate(r.id)}>
                          <Trash2 size={13} />
                        </button>
                      ) : null}
                    </div>
                  </td>
                ) : null}
              </tr>
            ))}
            {!rows.length ? <tr><td colSpan={6} className="text-center muted py-6">No overrides on this list.</td></tr> : null}
          </tbody>
        </table>
      </div>

      <Modal
        open={open}
        title={editing ? `Edit override · ${editing.product_name}` : `Add price override to ${name}`}
        onClose={() => setOpen(false)}
        footer={
          <>
            <button className="btn btn-sm" onClick={() => setOpen(false)}>Cancel</button>
            <button
              className="btn btn-primary btn-sm"
              disabled={(!editing && !productId) || !price || save.isPending}
              onClick={() => save.mutate()}
            >
              {save.isPending ? 'Saving…' : 'Save override'}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          {!editing ? (
            <div>
              <label className="label">Product</label>
              <select
                className="select"
                value={productId}
                onChange={(e) => {
                  const id = e.target.value;
                  setProductId(id);
                  const p = products.find((x) => x.id === id);
                  if (p) setPrice(String(p.list_price));
                }}
              >
                <option value="">Select a product…</option>
                {products.map((p) => (
                  <option key={p.id} value={p.id}>{p.name} ({p.code})</option>
                ))}
              </select>
            </div>
          ) : null}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="label">Override price (₹)</label>
              <input className="input" type="number" value={price} onChange={(e) => setPrice(e.target.value)} />
            </div>
            <div>
              <label className="label">Discount %</label>
              <input className="input" type="number" value={discountPct} onChange={(e) => setDiscountPct(e.target.value)} />
            </div>
          </div>
        </div>
      </Modal>
    </div>
  );
}

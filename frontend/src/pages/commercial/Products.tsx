import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { RESOURCES, type ResourceConfig } from '@/lib/resources';
import { ResourcePage } from '@/components/crud/ResourcePage';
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
  const first = data?.data?.[0];

  return (
    <div className="mt-4">
      <ResourcePage config={priceListConfig} />
      {first ? <PriceListItems priceListId={first.id} name={first.name} /> : null}
    </div>
  );
}

function PriceListItems({ priceListId, name }: { priceListId: string; name: string }) {
  const { data, isLoading } = useQuery({
    queryKey: ['price-list-items', priceListId],
    queryFn: () => api<{ data: any[] }>(`/price-lists/${priceListId}/items`),
  });
  if (isLoading) return null;
  const rows = data?.data ?? [];
  return (
    <div className="card mt-4">
      <div className="px-4 py-3" style={{ borderBottom: '1px solid var(--line)' }}>
        <div className="text-[13.5px] font-semibold">{name} — item pricing</div>
        <div className="text-[12px] muted">{rows.length} products with an override on this list</div>
      </div>
      <div className="table-wrap">
        <table className="data">
          <thead><tr><th>Product</th><th>Code</th><th className="text-right">List price</th><th className="text-right">Override</th><th className="text-right">Discount</th><th className="text-right">GST</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} style={{ cursor: 'default' }}>
                <td className="cell-strong">{r.product_name}</td>
                <td className="mono muted">{r.product_code}</td>
                <td className="num">{inr(r.price)}</td>
                <td className="num">{inr(r.price)}</td>
                <td className="num">{Number(r.discount_pct)}%</td>
                <td className="num">{Number(r.gst_rate)}%</td>
              </tr>
            ))}
            {!rows.length ? <tr><td colSpan={6} className="text-center muted py-6">No overrides on this list.</td></tr> : null}
          </tbody>
        </table>
      </div>
    </div>
  );
}

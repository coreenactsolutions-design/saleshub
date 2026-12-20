import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { refSources, type Field } from '@/lib/resources';

export function useRefOptions(ref?: string) {
  const source = ref ? refSources[ref] : undefined;
  return useQuery({
    queryKey: ['ref', ref],
    enabled: Boolean(source),
    staleTime: 5 * 60_000,
    queryFn: () => api<{ data: any[] }>(source!.endpoint),
    select: (res) => {
      const rows = Array.isArray(res) ? res : Array.isArray(res?.data) ? res.data : [];
      return rows.map((r) => ({ value: r.id, label: source!.label(r) }));
    },
  });
}

export function FieldInput({
  field, value, onChange,
}: {
  field: Field; value: any; onChange: (v: any) => void;
}) {
  const { data: refOptions, isLoading } = useRefOptions(field.type === 'ref' ? field.ref : undefined);
  const roStyle = field.readOnly
    ? { background: 'var(--surface-3)', color: 'var(--ink)', cursor: 'not-allowed', fontWeight: 600 }
    : undefined;

  switch (field.type) {
    case 'textarea':
      return (
        <textarea
          className="textarea"
          value={value ?? ''}
          placeholder={field.placeholder}
          readOnly={field.readOnly}
          style={roStyle}
          onChange={(e) => onChange(e.target.value)}
        />
      );
    case 'select':
      return (
        <select
          className="select"
          value={value ?? ''}
          disabled={field.readOnly}
          style={roStyle}
          onChange={(e) => onChange(e.target.value)}
        >
          <option value="">Select…</option>
          {field.options?.map((o) => (
            <option key={o.value} value={o.value}>{o.label}</option>
          ))}
        </select>
      );
    case 'ref':
      return (
        <select
          className="select"
          value={value ?? ''}
          onChange={(e) => onChange(e.target.value || null)}
          disabled={isLoading || field.readOnly}
          style={roStyle}
        >
          <option value="">{isLoading ? 'Loading…' : 'Select…'}</option>
          {refOptions?.map((o) => (
            <option key={o.value} value={o.value}>{o.label}</option>
          ))}
        </select>
      );
    case 'bool':
      return (
        <label className="flex items-center gap-2 h-9 text-[13px]">
          <input
            type="checkbox"
            checked={Boolean(value)}
            disabled={field.readOnly}
            onChange={(e) => onChange(e.target.checked)}
            style={{ width: 16, height: 16, accentColor: 'var(--brand)' }}
          />
          <span className="soft">{field.hint ?? 'Enabled'}</span>
        </label>
      );
    case 'tags':
      return (
        <input
          className="input"
          value={Array.isArray(value) ? value.join(', ') : value ?? ''}
          placeholder="Comma separated, e.g. ERP licence, AMC"
          readOnly={field.readOnly}
          style={roStyle}
          onChange={(e) => onChange(e.target.value.split(',').map((s) => s.trim()).filter(Boolean))}
        />
      );
    case 'date':
      return (
        <input
          className="input"
          type="date"
          value={value ? String(value).slice(0, 10) : ''}
          readOnly={field.readOnly}
          style={roStyle}
          onChange={(e) => onChange(e.target.value)}
        />
      );
    case 'number':
      return (
        <input
          className="input"
          type="number"
          value={value ?? ''}
          readOnly={field.readOnly}
          style={roStyle}
          onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))}
        />
      );
    case 'money':
      return (
        <input
          className="input mono tabular-nums"
          type="number"
          step="0.01"
          value={value ?? ''}
          readOnly={field.readOnly}
          style={roStyle}
          onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))}
        />
      );
    default:
      return (
        <input
          className="input"
          value={value ?? ''}
          placeholder={field.placeholder}
          readOnly={field.readOnly}
          style={roStyle}
          onChange={(e) => onChange(e.target.value)}
        />
      );
  }
}

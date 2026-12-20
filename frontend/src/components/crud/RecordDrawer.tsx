import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Save, Trash2, X } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import type { ResourceConfig } from '@/lib/resources';
import { FieldInput } from './FormFields';
import { useToast } from '@/components/ui/Primitives';

interface Props {
  config: ResourceConfig;
  record: any | null;
  open: boolean;
  onClose: () => void;
  extra?: React.ReactNode;
  onSaved?: (row: any) => void;
  readOnly?: boolean;
}

export function RecordDrawer({ config, record, open, onClose, extra, onSaved, readOnly }: Props) {
  const { can } = useAuth();
  const { push } = useToast();
  const qc = useQueryClient();
  const isEdit = Boolean(record?.id);
  const [values, setValues] = useState<Record<string, any>>({});
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (!open) return;
    const initial: Record<string, any> = {};
    config.fields.forEach((f) => {
      initial[f.name] = record?.[f.name] ?? (f.type === 'tags' ? [] : f.type === 'bool' ? false : '');
    });
    setValues(initial);
    setError(null);
    setConfirmDelete(false);
  }, [open, record, config]);

  const save = useMutation({
    mutationFn: async () => {
      const payload: Record<string, any> = {};
      config.fields.forEach((f) => {
        if (f.computed) {
          const computedVal = f.computed(values);
          if (computedVal !== '' && computedVal !== undefined) {
            // Preserve existing legacy amount when editing an opportunity whose license & implementation are both 0 and untouched
            const unchangedLegacyAmount =
              isEdit &&
              config.key === 'opportunities' &&
              f.name === 'amount' &&
              Number(values.license_value ?? 0) === 0 &&
              Number(values.implementation_value ?? 0) === 0 &&
              Number(record?.license_value ?? 0) === 0 &&
              Number(record?.implementation_value ?? 0) === 0 &&
              Number(record?.amount ?? 0) > 0;
            payload[f.name] = unchangedLegacyAmount ? Number(record.amount) : computedVal;
          }
          return;
        }
        const v = values[f.name];
        if (v === '' || v === undefined) return;
        payload[f.name] = v;
      });
      const res = isEdit
        ? await api<{ data: any }>(`${config.endpoint}/${record.id}`, { method: 'PATCH', body: payload })
        : await api<{ data: any }>(config.endpoint, { method: 'POST', body: payload });
      return res.data;
    },
    onSuccess: (row) => {
      if (row?.id) {
        qc.setQueriesData({ queryKey: [config.key] }, (old: any) => {
          if (!old || !Array.isArray(old.data)) return old;
          if (isEdit) {
            return {
              ...old,
              data: old.data.map((item: any) => (item?.id === row.id ? { ...item, ...row } : item)),
            };
          }
          const exists = old.data.some((item: any) => item?.id === row.id);
          if (exists) return old;
          return {
            ...old,
            data: [row, ...old.data],
            meta: old.meta ? { ...old.meta, total: Number(old.meta.total ?? 0) + 1 } : old.meta,
          };
        });
      }
      qc.invalidateQueries({ queryKey: [config.key], refetchType: 'active' });
      qc.invalidateQueries({ queryKey: ['dashboard'], refetchType: 'active' });
      push(isEdit ? `${config.singular} updated` : `${config.singular} created`);
      onSaved?.(row);
      onClose();
    },
    onError: (err: any) => setError(err.message ?? 'Could not save'),
  });

  const remove = useMutation({
    mutationFn: async () => api(`${config.endpoint}/${record.id}`, { method: 'DELETE' }),
    onSuccess: () => {
      if (record?.id) {
        qc.setQueriesData({ queryKey: [config.key] }, (old: any) => {
          if (!old || !Array.isArray(old.data)) return old;
          const next = old.data.filter((item: any) => item?.id !== record.id);
          return {
            ...old,
            data: next,
            meta: old.meta ? { ...old.meta, total: Math.max(0, Number(old.meta.total ?? 1) - 1) } : old.meta,
          };
        });
      }
      qc.invalidateQueries({ queryKey: [config.key], refetchType: 'active' });
      qc.invalidateQueries({ queryKey: ['dashboard'], refetchType: 'active' });
      push(`${config.singular} deleted`);
      onClose();
    },
    onError: (err: any) => setError(err.message ?? 'Could not delete'),
  });

  const canWrite = can(`${config.permission}:write`) && !readOnly;
  const canDelete = can(`${config.permission}:delete`) && isEdit;

  const title = useMemo(() => {
    if (!isEdit) return `New ${config.singular.toLowerCase()}`;
    return record?.name ?? record?.legal_name ?? record?.subject ?? record?.title ?? record?.code ?? config.singular;
  }, [isEdit, record, config]);

  if (!open) return null;

  return (
    <>
      <div className="overlay" onClick={onClose} />
      <aside className="drawer" role="dialog" aria-label={title}>
        <div className="drawer-head">
          <div className="min-w-0 flex-1">
            <div className="text-[11px] uppercase tracking-[0.08em] muted">{config.singular}</div>
            <div className="text-[17px] font-semibold truncate">{title}</div>
            {isEdit && record?.code ? <div className="text-[12px] muted mt-0.5">{record.code}</div> : null}
          </div>
          <button className="btn btn-ghost btn-icon btn-sm" onClick={onClose} aria-label="Close drawer">
            <X size={16} />
          </button>
        </div>

        <div className="drawer-body">
          {error ? (
            <div className="mb-4 rounded-lg px-3 py-2 text-[13px]"
                 style={{ background: 'var(--danger-soft)', color: 'var(--danger)' }}>
              {error}
            </div>
          ) : null}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-3.5">
            {config.fields.map((field) => {
              const displayValue = field.computed
                ? (() => {
                    const comp = field.computed(values);
                    const showLegacyAmount =
                      isEdit &&
                      config.key === 'opportunities' &&
                      field.name === 'amount' &&
                      Number(values.license_value ?? 0) === 0 &&
                      Number(values.implementation_value ?? 0) === 0 &&
                      Number(record?.license_value ?? 0) === 0 &&
                      Number(record?.implementation_value ?? 0) === 0 &&
                      Number(record?.amount ?? 0) > 0;
                    return showLegacyAmount ? Number(record.amount) : comp;
                  })()
                : values[field.name];
              return (
                <div key={field.name} className={field.full ? 'sm:col-span-2' : undefined}>
                  <label className="label" htmlFor={`f-${field.name}`}>
                    {field.label}
                    {field.required ? <span style={{ color: 'var(--danger)' }}> *</span> : null}
                  </label>
                  <FieldInput
                    field={field}
                    value={displayValue}
                    onChange={(v) => setValues((prev) => {
                      const next = { ...prev, [field.name]: v };
                      config.fields.forEach((cf) => {
                        if (cf.computed) {
                          next[cf.name] = cf.computed(next);
                        }
                      });
                      return next;
                    })}
                  />
                  {field.hint && field.type !== 'bool' ? <div className="hint">{field.hint}</div> : null}
                </div>
              );
            })}
          </div>

          {extra ? <div className="mt-6">{extra}</div> : null}
        </div>

        <div className="drawer-foot">
          {canDelete ? (
            confirmDelete ? (
              <div className="flex items-center gap-1.5 mr-auto">
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  disabled={remove.isPending}
                  onClick={() => remove.mutate()}
                >
                  <Trash2 size={14} /> {remove.isPending ? 'Deleting…' : 'Confirm delete'}
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={remove.isPending}
                  onClick={() => setConfirmDelete(false)}
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                className="btn btn-sm"
                style={{ color: 'var(--danger)', marginRight: 'auto' }}
                onClick={() => setConfirmDelete(true)}
              >
                <Trash2 size={14} /> Delete
              </button>
            )
          ) : null}
          <button className="btn btn-sm" onClick={onClose}>Cancel</button>
          {canWrite ? (
            <button className="btn btn-primary btn-sm" onClick={() => save.mutate()} disabled={save.isPending}>
              <Save size={14} /> {save.isPending ? 'Saving…' : isEdit ? 'Save changes' : `Create ${config.singular.toLowerCase()}`}
            </button>
          ) : null}
        </div>
      </aside>
    </>
  );
}

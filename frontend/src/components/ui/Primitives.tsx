import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { badgeClass, initials, titleCase } from '@/lib/format';

export function Badge({ value, label }: { value?: string | null; label?: string }) {
  const text = label ?? (value === 'true' ? 'Yes' : value === 'false' ? 'No' : titleCase(value));
  return (
    <span className={badgeClass(value)}>
      {text || '—'}
    </span>
  );
}

const AVATAR_TONES = [
  { bg: '#dceafe', fg: '#1d4ed8' },
  { bg: '#dcfce7', fg: '#166534' },
  { bg: '#fef3c7', fg: '#92400e' },
  { bg: '#e5e7eb', fg: '#1f2937' },
  { bg: '#fae8ff', fg: '#86198f' },
];

export function Avatar({ name, src, size = 32 }: { name?: string | null; src?: string | null; size?: number }) {
  const [imgError, setImgError] = useState(false);
  useEffect(() => { setImgError(false); }, [src]);

  const str = name ?? '?';
  let hash = 0;
  for (let i = 0; i < str.length; i++) hash = (hash * 31 + str.charCodeAt(i)) | 0;
  const tone = AVATAR_TONES[Math.abs(hash) % AVATAR_TONES.length];

  if (src && !imgError) {
    return (
      <img
        src={src}
        alt={str}
        onError={() => setImgError(true)}
        className="rounded-full object-cover shrink-0 border"
        style={{ width: size, height: size, borderColor: 'var(--line)' }}
      />
    );
  }

  return (
    <span
      className="inline-flex items-center justify-center rounded-full font-semibold shrink-0"
      style={{
        width: size,
        height: size,
        fontSize: Math.max(10, Math.round(size * 0.36)),
        background: tone.bg,
        color: tone.fg,
      }}
    >
      {initials(name)}
    </span>
  );
}

export function KpiCard({
  label, value, sub, delta, icon, tone = 'brand', onClick,
}: {
  label: string; value: React.ReactNode; sub?: React.ReactNode; delta?: string;
  icon?: React.ReactNode; tone?: 'brand' | 'success' | 'warning' | 'danger' | 'info'; onClick?: () => void;
}) {
  const toneMap: Record<string, { bg: string; fg: string }> = {
    brand: { bg: 'var(--surface-3)', fg: 'var(--ink)' },
    success: { bg: 'var(--success-soft)', fg: 'var(--success)' },
    warning: { bg: 'var(--warning-soft)', fg: 'var(--warning)' },
    danger: { bg: 'var(--danger-soft)', fg: 'var(--danger)' },
    info: { bg: 'var(--info-soft)', fg: 'var(--info)' },
  };
  const t = toneMap[tone];
  return (
    <div
      className="card card-pad card-hover"
      onClick={onClick}
      style={{ cursor: onClick ? 'pointer' : 'default' }}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="kpi-label">{label}</div>
          <div className="flex items-end justify-between gap-2 mt-3">
            <div className="kpi-value mono truncate">{value}</div>
            {delta ? <span className="delta-pill shrink-0">{delta}</span> : null}
          </div>
          {sub ? <div className="text-[12px] muted mt-2 truncate">{sub}</div> : null}
        </div>
        {icon && !delta ? (
          <div
            className="grid place-items-center rounded-xl shrink-0"
            style={{ width: 34, height: 34, background: t.bg, color: t.fg }}
          >
            {icon}
          </div>
        ) : null}
      </div>
    </div>
  );
}

export function Progress({ value, tone }: { value: number; tone?: 'green' | 'amber' | 'red' | string }) {
  const pct = Math.max(0, Math.min(100, Number(value) || 0));
  const color =
    tone === 'red' ? 'var(--danger)' : tone === 'amber' ? 'var(--accent-amber)' : tone === 'green' ? 'var(--accent-lime)' : 'var(--accent-sky-strong)';
  return (
    <div className="flex items-center gap-2 min-w-[110px]">
      <div style={{ height: 6, flex: 1, background: 'var(--surface-3)', borderRadius: 999, overflow: 'hidden' }}>
        <div style={{ width: `${pct}%`, height: '100%', background: color, borderRadius: 999 }} />
      </div>
      <span className="text-[11.5px] muted mono">{pct}%</span>
    </div>
  );
}

export function EmptyState({ title, body, action }: { title: string; body?: string; action?: React.ReactNode }) {
  return (
    <div className="empty">
      <div className="serif text-[20px]" style={{ color: 'var(--ink)' }}>{title}</div>
      {body ? <div className="mt-1 text-[13px]">{body}</div> : null}
      {action ? <div className="mt-4 flex justify-center">{action}</div> : null}
    </div>
  );
}

export function Spinner({ label }: { label?: string }) {
  return (
    <div className="flex items-center gap-2 muted text-[13px] py-10 justify-center">
      <span
        style={{
          width: 14, height: 14, borderRadius: 999, border: '2px solid var(--line-strong)',
          borderTopColor: 'var(--ink)', display: 'inline-block', animation: 'spin 0.7s linear infinite',
        }}
      />
      {label ?? 'Loading'}
      <style>{'@keyframes spin{to{transform:rotate(360deg)}}'}</style>
    </div>
  );
}

export function Modal({
  open, title, children, onClose, footer, width,
}: {
  open: boolean; title: string; children: React.ReactNode; onClose: () => void;
  footer?: React.ReactNode; width?: number;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    if (open) window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <>
      <div className="overlay" onClick={onClose} />
      <div className="modal" style={width ? { width: `min(${width}px, 94vw)` } : undefined}>
        <div className="flex items-center justify-between gap-2 px-4 sm:px-5 py-3.5 sm:py-4" style={{ borderBottom: '1px solid var(--line)' }}>
          <div className="font-semibold text-[15px] min-w-0 truncate">{title}</div>
          <button className="btn btn-ghost btn-icon btn-sm shrink-0" onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>
        <div className="p-4 sm:p-5 max-h-[70vh] overflow-auto">{children}</div>
        {footer ? (
          <div className="flex flex-wrap justify-end gap-2 px-4 sm:px-5 py-3" style={{ borderTop: '1px solid var(--line)', background: 'var(--surface-3)' }}>
            {footer}
          </div>
        ) : null}
      </div>
    </>
  );
}

/* ------------------------------- toasts -------------------------------- */
type Toast = { id: number; message: string; tone: 'success' | 'error' | 'info' };
const ToastCtx = createContext<{ push: (message: string, tone?: Toast['tone']) => void }>({ push: () => {} });

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const push = useCallback((message: string, tone: Toast['tone'] = 'success') => {
    const id = Date.now() + Math.random();
    setItems((prev) => [...prev, { id, message, tone }]);
    setTimeout(() => setItems((prev) => prev.filter((t) => t.id !== id)), 4200);
  }, []);
  const value = useMemo(() => ({ push }), [push]);
  return (
    <ToastCtx.Provider value={value}>
      {children}
      <div className="fixed bottom-3 right-3 left-3 sm:left-auto sm:bottom-5 sm:right-5 z-[90] flex flex-col gap-2 pointer-events-none">
        {items.map((t) => (
          <div
            key={t.id}
            className="card pointer-events-auto flex items-center gap-2.5 px-3.5 py-2.5 text-[13px] w-full sm:w-auto sm:min-w-[240px] max-w-full sm:max-w-[380px]"
            style={{ boxShadow: 'var(--shadow-lg)', animation: 'pop .18s ease' }}
          >
            {t.tone === 'success' ? <CheckCircle2 size={16} color="var(--success)" /> :
             t.tone === 'error' ? <AlertCircle size={16} color="var(--danger)" /> :
             <Info size={16} color="var(--info)" />}
            <span>{t.message}</span>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

export const useToast = () => useContext(ToastCtx);

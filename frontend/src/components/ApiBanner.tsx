import { useEffect, useState } from 'react';
import { PlugZap, RefreshCw } from 'lucide-react';
import { apiBase, checkApi, type ApiHealth } from '../lib/api';

/**
 * Shown when the web app cannot talk to the API. Without this the SPA looks empty
 * and the only clue is a JSON parse error in the console.
 */
export function ApiBanner({ compact }: { compact?: boolean }) {
  const [health, setHealth] = useState<ApiHealth | null>(null);
  const [checking, setChecking] = useState(false);

  const probe = () => {
    setChecking(true);
    checkApi()
      .then(setHealth)
      .finally(() => setChecking(false));
  };

  useEffect(() => {
    probe();
  }, []);

  if (!health || health.ok) return null;

  return (
    <div
      className="card mb-4"
      style={{
        borderColor: 'color-mix(in srgb, var(--danger) 45%, var(--line))',
        background: 'var(--danger-soft)',
        padding: compact ? '10px 14px' : '14px 16px',
      }}
      role="alert"
    >
      <div className="flex items-start gap-3">
        <PlugZap size={16} style={{ color: 'var(--danger)', marginTop: 2, flex: 'none' }} />
        <div className="min-w-0 flex-1">
          <div className="text-[13px] font-semibold" style={{ color: 'var(--danger)' }}>
            Cannot reach the Peoplehub API
          </div>
          <div className="text-[12.5px] mt-1" style={{ color: 'var(--ink)' }}>
            {health.message}
          </div>
          {health.hint ? (
            <div className="text-[12px] mt-1 muted">{health.hint}</div>
          ) : null}
          {health.response ? (
            <div className="text-[11.5px] mt-2 mono" style={{ color: 'var(--ink-muted)', wordBreak: 'break-all' }}>
              Response: {health.response}
            </div>
          ) : null}
          {!compact ? (
            <div className="text-[11.5px] mt-1 mono muted">
              API base: {apiBase} · health: {apiBase}/health
            </div>
          ) : null}
        </div>
        <button className="btn btn-sm" onClick={probe} disabled={checking} style={{ flex: 'none' }}>
          <RefreshCw size={13} /> {checking ? 'Checking…' : 'Retry'}
        </button>
      </div>
    </div>
  );
}

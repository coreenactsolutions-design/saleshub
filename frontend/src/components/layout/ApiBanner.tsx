import { useCallback, useEffect, useRef, useState } from 'react';
import { PlugZap, RefreshCw } from 'lucide-react';
import { apiBase, checkApi, type ApiHealth } from '@/lib/api';

const MAX_AUTO_RETRIES = 6;
const RETRY_DELAY_MS = 2000;

/**
 * Shown when the web app cannot talk to the API. Automatically retries a few
 * times during cold-start warmup so transient startup latency never leaves a
 * stale error banner on screen.
 */
export function ApiBanner({ compact }: { compact?: boolean }) {
  const [health, setHealth] = useState<ApiHealth | null>(null);
  const [checking, setChecking] = useState(false);
  const retriesRef = useRef(0);
  const timerRef = useRef<number | null>(null);
  const mountedRef = useRef(true);

  const probe = useCallback((isAutoRetry = false) => {
    if (timerRef.current) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (!isAutoRetry) retriesRef.current = 0;
    setChecking(true);
    checkApi()
      .then((res) => {
        if (!mountedRef.current) return;
        if (res.ok) {
          retriesRef.current = 0;
          setHealth(res);
          return;
        }
        if (retriesRef.current < MAX_AUTO_RETRIES) {
          retriesRef.current += 1;
          // Hold off showing the banner on the first couple of startup retries
          if (!res.transient || retriesRef.current >= 3) {
            setHealth(res);
          }
          timerRef.current = window.setTimeout(() => probe(true), RETRY_DELAY_MS);
        } else {
          setHealth(res);
        }
      })
      .finally(() => {
        if (mountedRef.current) setChecking(false);
      });
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    probe();
    return () => {
      mountedRef.current = false;
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, [probe]);

  if (!health || health.ok) return null;

  return (
    <div
      className="card mb-4 no-print"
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
            Cannot reach the Flo360 API
          </div>
          <div className="text-[12.5px] mt-1" style={{ color: 'var(--ink)' }}>
            {health.message}
          </div>
          {health.hint ? (
            <div className="text-[12px] mt-1 muted">{health.hint}</div>
          ) : null}
          {!compact ? (
            <div className="text-[11.5px] mt-2 mono muted">
              API base: {apiBase}
            </div>
          ) : null}
        </div>
        <button className="btn btn-sm" onClick={() => probe(false)} disabled={checking} style={{ flex: 'none' }}>
          <RefreshCw size={13} /> {checking ? 'Checking…' : 'Retry'}
        </button>
      </div>
    </div>
  );
}

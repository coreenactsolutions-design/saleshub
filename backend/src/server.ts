import app, { ensureFrontendBuilt, stopFrontendBuild } from './app';
import { config } from './config';
import { ensureDbReady } from './db';
import { reconcileTenantIntelligence } from './ai/recommendationEngine';
import { startGoogleSyncScheduler, stopGoogleSyncScheduler } from './integrations/googleSyncEngine';
import { processApprovalEscalations } from './core/approvalEngine';

if (!process.env.VERCEL) {
  let reconcileTimer: NodeJS.Timeout | null = null;
  let escalationTimer: NodeJS.Timeout | null = null;

  ensureDbReady()
    .then(() => {
      // Scheduled reconciliation every 15 minutes to catch missed events, expired snoozes, and overdue commitments
      reconcileTimer = setInterval(() => {
        reconcileTenantIntelligence().catch(() => undefined);
      }, 15 * 60 * 1000);
      reconcileTimer.unref?.();

      escalationTimer = setInterval(() => {
        processApprovalEscalations().catch(() => undefined);
      }, 5 * 60 * 1000);
      escalationTimer.unref?.();

      startGoogleSyncScheduler();
    })
    .catch((err) => {
      console.error('[flo360] database initialization failed:', err);
    });

  const server = app.listen(config.port, '0.0.0.0', () => {
    console.log(`[flo360] Server listening on http://0.0.0.0:${config.port} (${config.env})`);
    ensureFrontendBuilt();
  });

  const shutdown = (signal: string) => {
    console.log(`[flo360] ${signal} received, shutting down`);
    if (reconcileTimer) clearInterval(reconcileTimer);
    if (escalationTimer) clearInterval(escalationTimer);
    stopGoogleSyncScheduler();
    stopFrontendBuild();
    server.close(() => process.exit(0));
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

export { app };
export default app;

import app from './app';
import { config } from './config';
import { ensureDbReady } from './db';

if (!process.env.VERCEL) {
  ensureDbReady().catch((err) => {
    console.error('[peoplehub] database initialization failed:', err);
  });

  const server = app.listen(config.port, '0.0.0.0', () => {
    console.log(`[peoplehub] Server listening on http://0.0.0.0:${config.port} (${config.env})`);
  });

  const shutdown = (signal: string) => {
    console.log(`[peoplehub] ${signal} received, shutting down`);
    server.close(() => process.exit(0));
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

export { app };
export default app;

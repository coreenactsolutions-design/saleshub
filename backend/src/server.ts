import { createApp } from './app';
import { config } from './config';
import { ensureDbReady } from './db';

const app = createApp();
const server = app.listen(config.port, '0.0.0.0', () => {
  console.log(`[peoplehub] Server listening on http://0.0.0.0:${config.port} (${config.env})`);
  ensureDbReady().catch((err) => {
    console.error('[peoplehub] database initialization failed:', err);
  });
});

const shutdown = (signal: string) => {
  console.log(`[peoplehub] ${signal} received, shutting down`);
  server.close(() => process.exit(0));
};
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

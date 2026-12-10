import { createApp } from './app';
import { config } from './config';

const app = createApp();
const server = app.listen(config.port, () => {
  console.log(`[peoplehub] API listening on http://localhost:${config.port}/api/v1 (${config.env})`);
});

const shutdown = (signal: string) => {
  console.log(`[peoplehub] ${signal} received, shutting down`);
  server.close(() => process.exit(0));
};
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

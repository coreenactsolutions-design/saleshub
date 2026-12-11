import express, { NextFunction, Request, Response } from 'express';
import cors from 'cors';
import fs from 'fs';
import path from 'path';
import { config } from './config';
import { ApiError } from './core/http';
import authRoutes from './modules/auth';
import dashboardRoutes from './modules/dashboard';
import crmRoutes from './modules/crm';
import commercialRoutes from './modules/commercial';
import financeRoutes from './modules/finance';
import deliveryRoutes from './modules/delivery';
import supportRoutes from './modules/support';
import marketingRoutes from './modules/marketing';
import partnerRoutes from './modules/partners';
import automationRoutes from './modules/automation';
import adminRoutes from './modules/admin';
import reportRoutes from './modules/reports';
import portalRoutes from './modules/portal';
import { getDbMode, getDbStatus, pool } from './db';

export function createApp() {
  const app = express();
  app.set('trust proxy', true);
  // Allowed origins: WEB_ORIGIN, APP_URL, plus anything in CORS_ORIGINS.
  // Outside production any localhost or preview origin is accepted so the SPA works smoothly.
  const allowedOrigins = new Set(
    [config.webOrigin, process.env.APP_URL ?? '', ...(process.env.CORS_ORIGINS ?? '').split(',')]
      .map((o) => o.trim().replace(/\/$/, ''))
      .filter(Boolean),
  );
  app.use(
    cors({
      credentials: true,
      origin: (origin, callback) => {
        if (!origin) return callback(null, true);
        if (allowedOrigins.has(origin)) return callback(null, true);
        if (config.env !== 'production') return callback(null, true);
        if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) {
          return callback(null, true);
        }
        if (/^https:\/\/[a-z0-9-]+\.run\.app$/i.test(origin)) {
          return callback(null, true);
        }
        return callback(null, false);
      },
    }),
  );
  app.use(express.json({ limit: '2mb' }));

  app.get('/api/v1/health', async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    try {
      await pool.query('SELECT 1');
      res.json({
        status: 'ok',
        service: 'peoplehub-api',
        database: getDbMode(),
        time: new Date().toISOString(),
      });
    } catch (err: any) {
      const dbStatus = getDbStatus();
      console.error('[api] /health check failed:', err?.message ?? err);
      res.status(503).json({
        status: dbStatus.initializing ? 'starting' : 'degraded',
        service: 'peoplehub-api',
        error: err?.message ?? dbStatus.lastError ?? 'Database check failed',
      });
    }
  });

  app.use('/api/v1/auth', authRoutes);
  app.use('/api/v1/dashboard', dashboardRoutes);
  app.use('/api/v1', crmRoutes);
  app.use('/api/v1', commercialRoutes);
  app.use('/api/v1', financeRoutes);
  app.use('/api/v1', deliveryRoutes);
  app.use('/api/v1', supportRoutes);
  app.use('/api/v1', marketingRoutes);
  app.use('/api/v1', partnerRoutes);
  app.use('/api/v1', automationRoutes);
  app.use('/api/v1/admin', adminRoutes);
  app.use('/api/v1/reports', reportRoutes);
  app.use('/api/v1/portal', portalRoutes);

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: { code: 'not_found', message: 'Unknown API route' } });
  });

  // Serve built SPA static assets when frontend/dist exists
  const frontendDist = path.resolve(__dirname, '../../frontend/dist');
  if (fs.existsSync(frontendDist)) {
    app.use(express.static(frontendDist));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(frontendDist, 'index.html'));
    });
  }

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  app.use((err: any, req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof ApiError) {
      return res.status(err.status).json({
        error: { code: err.code, message: err.message, details: err.details },
      });
    }
    if (err?.code === '23505') {
      return res.status(409).json({
        error: { code: 'conflict', message: 'A record with these unique values already exists.' },
      });
    }
    if (err?.code === '23503') {
      return res.status(409).json({
        error: { code: 'conflict', message: 'Related record not found or still referenced.' },
      });
    }
    console.error('[api] unhandled', err);
    res.status(500).json({
      error: { code: 'internal_error', message: 'Something went wrong on our side. Please retry.' },
    });
  });

  return app;
}

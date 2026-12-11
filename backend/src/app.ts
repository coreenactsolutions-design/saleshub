import express, { NextFunction, Request, Response } from 'express';
import cors from 'cors';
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
import { pool } from './db';

export function createApp() {
  const app = express();
  app.set('trust proxy', true);
  // Allowed origins: WEB_ORIGIN plus anything in CORS_ORIGINS. Outside production
  // any localhost port is accepted so the SPA can be run from wherever you like.
  const allowedOrigins = new Set(
    [config.webOrigin, ...(process.env.CORS_ORIGINS ?? '').split(',')]
      .map((o) => o.trim().replace(/\/$/, ''))
      .filter(Boolean),
  );
  app.use(
    cors({
      credentials: true,
      origin: (origin, callback) => {
        if (!origin) return callback(null, true);
        if (allowedOrigins.has(origin)) return callback(null, true);
        if (config.env !== 'production' && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) {
          return callback(null, true);
        }
        return callback(null, false);
      },
    }),
  );
  app.use(express.json({ limit: '2mb' }));

  app.get('/api/v1/health', async (_req, res) => {
    const base = { service: 'peoplehub-api', env: config.env, time: new Date().toISOString() };
    try {
      await pool.query('SELECT 1');
      res.json({ status: 'ok', database: { connected: true }, ...base });
    } catch (err: any) {
      res.status(503).json({
        status: 'degraded',
        database: { connected: false },
        // Outside production the driver message is invaluable for setup debugging.
        detail: config.env === 'production' ? undefined : err?.message,
        ...base,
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

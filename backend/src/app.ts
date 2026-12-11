import express, { NextFunction, Request, Response } from 'express';
import cors from 'cors';
import fs from 'fs';
import path from 'path';
import { config } from './config';
import { ApiError } from './core/http';
import { apiRouter } from './modules';
import { getDbMode, getDbStatus, pool } from './db';
import { isAiConfigured } from './ai/gateway';

import { spawn, type ChildProcess } from 'child_process';

let frontendBuildProc: ChildProcess | null = null;
let frontendBuildError: string | null = null;

const frontendDir = path.resolve(__dirname, '../../frontend');
const frontendDist = path.resolve(frontendDir, 'dist');
const frontendIndexHtml = path.join(frontendDist, 'index.html');
const rootPublicDir = path.resolve(__dirname, '../../public');

export function ensureFrontendBuilt() {
  if (process.env.VERCEL) return;
  if (fs.existsSync(frontendIndexHtml)) return;
  if (frontendBuildProc) return;
  if (!fs.existsSync(path.join(frontendDir, 'package.json'))) return;

  frontendBuildError = null;
  const viteBin = path.resolve(frontendDir, 'node_modules/.bin/vite');
  const rootViteBin = path.resolve(__dirname, '../../node_modules/.bin/vite');
  const cmd = fs.existsSync(viteBin) ? viteBin : fs.existsSync(rootViteBin) ? rootViteBin : 'npx';
  const args = cmd === 'npx' ? ['vite', 'build'] : ['build'];

  console.log('[flo360] frontend/dist missing on cold start — building SPA bundle in background...');
  frontendBuildProc = spawn(cmd, args, {
    cwd: frontendDir,
    stdio: 'inherit',
    env: process.env,
  });
  frontendBuildProc.on('exit', (code) => {
    frontendBuildProc = null;
    if (code === 0) {
      console.log('[flo360] frontend SPA bundle ready');
    } else {
      frontendBuildError = `Frontend build exited with code ${code}`;
      console.error(`[flo360] ${frontendBuildError}`);
    }
  });
  frontendBuildProc.on('error', (err) => {
    frontendBuildProc = null;
    frontendBuildError = err.message;
    console.error('[flo360] frontend build failed to launch:', err);
  });
}

export function stopFrontendBuild() {
  if (frontendBuildProc && !frontendBuildProc.killed) {
    frontendBuildProc.kill('SIGTERM');
    frontendBuildProc = null;
  }
}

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
        if (/^https:\/\/[a-z0-9-]+\.(run|vercel)\.app$/i.test(origin)) {
          return callback(null, true);
        }
        return callback(null, false);
      },
    }),
  );
  app.use(express.json({ limit: '10mb' }));

  app.get('/health', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ status: 'ok', service: 'flo360-api' });
  });

  app.get('/api/v1/health', async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    try {
      await pool.query('SELECT 1');
      res.json({
        status: 'ok',
        service: 'flo360-api',
        database: getDbMode(),
        ai: {
          assistant: 'flo',
          provider: 'groq',
          model: config.ai.groqModel,
          configured: isAiConfigured(),
        },
        time: new Date().toISOString(),
      });
    } catch (err: any) {
      const dbStatus = getDbStatus();
      console.error('[api] /health check failed:', err?.message ?? err);
      res.status(503).json({
        status: dbStatus.initializing ? 'starting' : 'degraded',
        service: 'flo360-api',
        error: err?.message ?? dbStatus.lastError ?? 'Database check failed',
      });
    }
  });

  app.use('/api/v1', apiRouter);

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: { code: 'not_found', message: 'Unknown API route' } });
  });

  if (fs.existsSync(rootPublicDir)) {
    app.use(express.static(rootPublicDir));
  }

  // Always mount frontend/dist static middleware so it begins serving immediately once built
  app.use(express.static(frontendDist));

  app.get('*', (req, res) => {
    if (fs.existsSync(frontendIndexHtml)) {
      return res.sendFile(frontendIndexHtml);
    }
    if (!process.env.VERCEL && fs.existsSync(path.join(frontendDir, 'package.json'))) {
      ensureFrontendBuilt();
      if (req.accepts('html')) {
        res.setHeader('Cache-Control', 'no-store');
        return res
          .status(200)
          .type('html')
          .send(
            `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="refresh" content="2"><title>Starting flo360...</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;font-family:system-ui,-apple-system,sans-serif;background:#f7f8fa;color:#14171c}.box{text-align:center;padding:32px;background:#fff;border:1px solid #e5e7eb;border-radius:16px;max-width:360px}img{height:36px;margin-bottom:14px}p{margin:8px 0 0;font-size:13px;color:#64748b}</style></head><body><div class="box"><img src="/assets/aistudio/CRM_Logo_f0e2ef51.png" alt="flo360" onerror="this.style.display='none'"><div style="font-weight:600;font-size:15px">Starting flo360 workspace…</div><p>${frontendBuildError ? 'Retrying bundle build…' : 'Preparing interface assets. This page refreshes automatically.'}</p></div></body></html>`,
          );
      }
    }
    return res.json({ status: 'ok', service: 'flo360-api', health: '/api/v1/health' });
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

export const app = createApp();
export default app;

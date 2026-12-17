import express, { Express } from 'express';
import fs from 'fs';
import path from 'path';
import { spawn, type ChildProcess } from 'child_process';

let frontendBuildProc: ChildProcess | null = null;
let frontendBuildError: string | null = null;

const frontendDir = path.resolve(__dirname, '../../../frontend');
const frontendDist = path.resolve(frontendDir, 'dist');
const frontendIndexHtml = path.join(frontendDist, 'index.html');
const rootPublicDir = path.resolve(__dirname, '../../../public');

export function ensureFrontendBuilt() {
  if (process.env.VERCEL) return;
  if (fs.existsSync(frontendIndexHtml)) return;
  if (frontendBuildProc) return;
  if (!fs.existsSync(path.join(frontendDir, 'package.json'))) return;

  frontendBuildError = null;
  const viteBin = path.resolve(frontendDir, 'node_modules/.bin/vite');
  const rootViteBin = path.resolve(__dirname, '../../../node_modules/.bin/vite');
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

export function mountFrontendAssets(app: Express) {
  if (fs.existsSync(rootPublicDir)) {
    app.use(express.static(rootPublicDir, { maxAge: '7d', etag: true }));
  }

  // Content-hashed Vite JS/CSS chunks under /assets can be cached immutably for 1 year.
  app.use(
    '/assets',
    express.static(path.join(frontendDist, 'assets'), {
      maxAge: '1y',
      immutable: true,
      etag: true,
    }),
  );

  // Always mount frontend/dist static middleware so it begins serving immediately once built,
  // while ensuring index.html is always revalidated so new deployments take effect immediately.
  app.use(
    express.static(frontendDist, {
      etag: true,
      maxAge: '1h',
      setHeaders: (res, filePath) => {
        if (filePath.endsWith('index.html')) {
          res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        }
      },
    }),
  );

  app.get('*', (req, res) => {
    if (req.path.startsWith('/assets/')) {
      return res.status(404).end();
    }
    if (fs.existsSync(frontendIndexHtml)) {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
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
}

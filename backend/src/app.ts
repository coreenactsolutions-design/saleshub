import express, { NextFunction, Request, Response } from 'express';
import cors from 'cors';
import { config } from './config';
import { compressionMiddleware } from './core/compression';
import { ApiError } from './core/http';
import { apiRouter } from './modules';
import { ensureDbReady, getDbMode, getDbStatus, pool } from './db';
import { resolveActiveProvider } from './ai/gateway';
import { rateLimit } from './core/rateLimit';

type LocalFrontendModule = typeof import('./core/localFrontend');

function loadLocalFrontend(): LocalFrontendModule | null {
  if (process.env.VERCEL) return null;
  try {
    const modName = process.env.LOCAL_FRONTEND_MODULE ?? 'localFrontend';
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    return require(`./core/${modName}`) as LocalFrontendModule;
  } catch {
    return null;
  }
}

export function ensureFrontendBuilt() {
  loadLocalFrontend()?.ensureFrontendBuilt();
}

export function stopFrontendBuild() {
  loadLocalFrontend()?.stopFrontendBuild();
}

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', true);
  app.use(compressionMiddleware);
  // Baseline security headers for every response (API + served SPA).
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    if (config.env === 'production') {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  });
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
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: [
        'Content-Type',
        'Authorization',
        'X-Tenant-Id',
        'X-Requested-With',
        'X-Google-Access-Token',
        'X-Google-Account-Email',
      ],
      origin: (origin, callback) => {
        if (!origin) return callback(null, true);
        const normalized = origin.replace(/\/$/, '');
        if (allowedOrigins.has(normalized)) return callback(null, true);
        if (config.env !== 'production') return callback(null, true);
        if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(normalized)) {
          return callback(null, true);
        }
        if (/^https:\/\/[a-z0-9.-]+\.(run|vercel)\.app$/i.test(normalized)) {
          return callback(null, true);
        }
        return callback(null, false);
      },
    }),
  );
  app.use(
    express.json({
      limit: '10mb',
      // Keep the exact request bytes so HMAC webhook signatures are verified over what the sender signed.
      verify: (req, _res, buf) => {
        (req as any).rawBody = buf.toString('utf8');
      },
    }),
  );

  // Throttle unauthenticated auth endpoints (credential stuffing, OTP guessing, reset spam).
  const fifteenMinutes = 15 * 60 * 1000;
  const loginKey = (req: Request) => `${req.ip ?? 'unknown'}|${String((req.body as any)?.email ?? '').trim().toLowerCase()}`;
  app.use('/api/v1/auth/login', rateLimit({ name: 'auth-login', windowMs: fifteenMinutes, max: 30, keyFn: loginKey, message: 'Too many sign-in attempts. Please wait a few minutes and try again.' }));
  app.use('/api/v1/auth/login/mfa', rateLimit({ name: 'auth-mfa', windowMs: fifteenMinutes, max: 20, keyFn: loginKey, message: 'Too many verification attempts. Please wait a few minutes and try again.' }));
  app.use('/api/v1/auth/login/mfa/resend', rateLimit({ name: 'auth-mfa-resend', windowMs: fifteenMinutes, max: 10 }));
  app.use('/api/v1/auth/forgot-password', rateLimit({ name: 'auth-forgot', windowMs: fifteenMinutes, max: 10, keyFn: loginKey }));
  app.use('/api/v1/auth/reset-password', rateLimit({ name: 'auth-reset', windowMs: fifteenMinutes, max: 20 }));
  app.use('/api/v1/auth/signup', rateLimit({ name: 'auth-signup', windowMs: fifteenMinutes, max: 10 }));
  app.use('/api/v1/auth/register-demo', rateLimit({ name: 'auth-demo', windowMs: fifteenMinutes, max: 10 }));
  app.use('/api/v1/auth/activate', rateLimit({ name: 'auth-activate', windowMs: fifteenMinutes, max: 20 }));
  app.use('/api/v1/portal-auth/login', rateLimit({ name: 'portal-login', windowMs: fifteenMinutes, max: 20, keyFn: loginKey, message: 'Too many portal sign-in attempts. Please wait a few minutes and try again.' }));

  app.get('/health', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ status: 'ok', service: 'flo360-api' });
  });

  app.get('/api/v1/health', async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    if (getDbMode() === 'uninitialized') {
      let timer: NodeJS.Timeout | undefined;
      try {
        const ready = await Promise.race([
          ensureDbReady().then(() => true),
          new Promise<boolean>((resolve) => {
            timer = setTimeout(() => resolve(false), 6_000);
            timer.unref?.();
          }),
        ]);
        if (!ready) {
          const st = getDbStatus();
          return res.status(503).json({
            status: st.lastError ? 'degraded' : 'starting',
            service: 'flo360-api',
            error: st.lastError ?? 'Workspace database is starting up',
          });
        }
      } catch (err: any) {
        return res.status(503).json({
          status: 'degraded',
          service: 'flo360-api',
          error: err?.message ?? 'Workspace database startup failed',
        });
      } finally {
        if (timer) clearTimeout(timer);
      }
    }
    try {
      await pool.query('SELECT 1');
      const activeAi = resolveActiveProvider();
      res.json({
        status: 'ok',
        service: 'flo360-api',
        database: getDbMode(),
        ai: {
          assistant: 'flo',
          provider: activeAi.provider,
          model: activeAi.model,
          configured: activeAi.configured,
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

  app.use('/api/v1', async (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    if (getDbMode() === 'uninitialized') {
      let timer: NodeJS.Timeout | undefined;
      try {
        const ready = await Promise.race([
          ensureDbReady().then(() => true),
          new Promise<boolean>((resolve) => {
            timer = setTimeout(() => resolve(false), 15_000);
            timer.unref?.();
          }),
        ]);
        if (!ready) {
          return res.status(503).json({
            error: {
              code: 'service_unavailable',
              message: 'The workspace database is starting up. Please retry in a moment.',
            },
          });
        }
      } catch (err: any) {
        return res.status(503).json({
          error: {
            code: 'service_unavailable',
            message: err?.message ?? 'Workspace database unavailable. Please retry in a moment.',
          },
        });
      } finally {
        if (timer) clearTimeout(timer);
      }
    }
    next();
  }, apiRouter);

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: { code: 'not_found', message: 'Unknown API route' } });
  });

  const localFrontend = loadLocalFrontend();
  if (localFrontend) {
    localFrontend.mountFrontendAssets(app);
  } else {
    app.get('*', (_req, res) => {
      res.json({ status: 'ok', service: 'flo360-api', health: '/api/v1/health' });
    });
  }

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  app.use((err: any, req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof ApiError) {
      return res.status(err.status).json({
        error: { code: err.code, message: err.message, details: err.details },
      });
    }
    if (err?.name === 'ZodError' && Array.isArray(err?.issues)) {
      const details = err.issues.map((i: any) => {
        const path = Array.isArray(i.path) && i.path.length ? i.path.join('.') : 'input';
        return `${path}: ${i.message}`;
      });
      return res.status(400).json({
        error: {
          code: 'validation_error',
          message: `Please check the form values — ${details.slice(0, 3).join('; ')}.`,
          details: err.issues,
        },
      });
    }
    if (err?.code === '22P02') {
      return res.status(400).json({
        error: { code: 'invalid_input', message: 'Invalid record identifier or input format.' },
      });
    }
    if (err?.code === '23514') {
      return res.status(400).json({
        error: { code: 'constraint_violation', message: 'Invalid value or status transition.' },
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

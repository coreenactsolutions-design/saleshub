import crypto from 'crypto';
import dotenv from 'dotenv';
import path from 'path';

dotenv.config({ path: path.resolve(__dirname, '../../.env') });
dotenv.config();

const resolvedEnv = process.env.NODE_ENV ?? 'development';
const isProduction = resolvedEnv === 'production';

// Never rely on a hardcoded literal JWT secret; fall back to an ephemeral 256-bit secret when unset.
// In production an unset or placeholder secret is a configuration error, not something to paper over.
const envJwtSecret = process.env.JWT_SECRET?.trim() ?? '';
const WEAK_JWT_SECRETS = new Set(['change-me-in-production', 'change-me', 'secret', 'jwt-secret']);
if (isProduction && (!envJwtSecret || WEAK_JWT_SECRETS.has(envJwtSecret.toLowerCase()))) {
  throw new Error(
    'JWT_SECRET must be set to a strong random value in production (e.g. `openssl rand -hex 32`).',
  );
}
const resolvedJwtSecret = envJwtSecret || crypto.randomBytes(32).toString('hex');
const resolvedAccessExpiresIn =
  process.env.JWT_ACCESS_EXPIRES_IN?.trim() ||
  process.env.JWT_EXPIRES_IN?.trim() ||
  '15m';
const resolvedRefreshExpiresIn = process.env.JWT_REFRESH_EXPIRES_IN?.trim() || '7d';

// Demo mode (returns MFA/reset codes in API responses when SMTP is not configured, and accepts
// the shared demo password) is on for local development and tests, but never by default in production.
const resolvedDemoMode =
  process.env.DEMO_MODE !== undefined ? process.env.DEMO_MODE === 'true' : !isProduction;

export const config = {
  env: resolvedEnv,
  port: Number(process.env.PORT ?? 3000),
  databaseUrl: process.env.DATABASE_URL ?? '',
  // PostgreSQL connection is entirely environment-driven — no hardcoded hosts or project refs.
  pg: {
    host: process.env.PGHOST ?? '',
    port: Number(process.env.PGPORT ?? 5432),
    database: process.env.PGDATABASE ?? 'postgres',
    user: process.env.PGUSER ?? 'postgres',
    password: process.env.PGPASSWORD ?? process.env.SUPABASE_DB_PASSWORD ?? '',
    ssl: process.env.PGSSL ?? process.env.PGSSLMODE ?? '',
  },
  jwtSecret: resolvedJwtSecret,
  jwtAccessExpiresIn: resolvedAccessExpiresIn,
  jwtRefreshExpiresIn: resolvedRefreshExpiresIn,
  jwtExpiresIn: resolvedAccessExpiresIn,
  appUrl: process.env.APP_URL ?? '',
  webOrigin: process.env.WEB_ORIGIN ?? 'http://localhost:5173',
  demoMode: resolvedDemoMode,
  smtp: {
    host: process.env.SMTP_HOST ?? '',
    port: Number(process.env.SMTP_PORT ?? 587),
    secure: (process.env.SMTP_SECURE ?? 'false') === 'true',
    user: process.env.SMTP_USER ?? '',
    pass: process.env.SMTP_PASS ?? '',
    from: process.env.SMTP_FROM ?? '',
    adminNotifyEmail: process.env.ADMIN_NOTIFY_EMAIL ?? '',
  },
  ai: {
    provider: 'groq',
    groqApiKey: process.env.GROQ_API_KEY ?? '',
    groqModel: process.env.GROQ_MODEL ?? 'openai/gpt-oss-120b',
    model: process.env.GROQ_MODEL ?? 'openai/gpt-oss-120b',
  },
  google: {
    clientId: process.env.GOOGLE_CLIENT_ID ?? process.env.VITE_GOOGLE_CLIENT_ID ?? '',
    clientSecret: process.env.GOOGLE_CLIENT_SECRET ?? '',
  },
};

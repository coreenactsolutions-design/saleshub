import crypto from 'crypto';
import dotenv from 'dotenv';
import path from 'path';

dotenv.config({ path: path.resolve(__dirname, '../../.env') });
dotenv.config();

// Never rely on a hardcoded literal JWT secret; fall back to an ephemeral 256-bit secret when unset.
const resolvedJwtSecret = process.env.JWT_SECRET?.trim() || crypto.randomBytes(32).toString('hex');
const resolvedAccessExpiresIn =
  process.env.JWT_ACCESS_EXPIRES_IN?.trim() ||
  process.env.JWT_EXPIRES_IN?.trim() ||
  '15m';
const resolvedRefreshExpiresIn = process.env.JWT_REFRESH_EXPIRES_IN?.trim() || '7d';

export const config = {
  env: process.env.NODE_ENV ?? 'development',
  port: Number(process.env.PORT ?? 3000),
  databaseUrl: process.env.DATABASE_URL ?? '',
  pg: {
    host: process.env.PGHOST ?? 'aws-1-ap-northeast-1.pooler.supabase.com',
    port: Number(process.env.PGPORT ?? 6543),
    database: process.env.PGDATABASE ?? 'postgres',
    user: process.env.PGUSER ?? 'postgres.nqaqptzvbrjvugortgof',
    password: process.env.PGPASSWORD ?? process.env.SUPABASE_DB_PASSWORD ?? '',
    ssl: process.env.PGSSL ?? process.env.PGSSLMODE ?? '',
  },
  jwtSecret: resolvedJwtSecret,
  jwtAccessExpiresIn: resolvedAccessExpiresIn,
  jwtRefreshExpiresIn: resolvedRefreshExpiresIn,
  jwtExpiresIn: resolvedAccessExpiresIn,
  appUrl: process.env.APP_URL ?? '',
  webOrigin: process.env.WEB_ORIGIN ?? 'http://localhost:5173',
  demoMode: (process.env.DEMO_MODE ?? 'true') === 'true',
  requireEmailOtp: (process.env.REQUIRE_EMAIL_OTP ?? 'true') === 'true',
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

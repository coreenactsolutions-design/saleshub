import dotenv from 'dotenv';
import path from 'path';

dotenv.config({ path: path.resolve(__dirname, '../../.env') });
dotenv.config();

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
  jwtSecret: process.env.JWT_SECRET ?? 'flo360-dev-secret-change-me',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN ?? '12h',
  webOrigin: process.env.WEB_ORIGIN ?? 'http://localhost:3000',
  demoMode: (process.env.DEMO_MODE ?? 'true') === 'true',
  ai: {
    geminiApiKey: process.env.GEMINI_API_KEY ?? '',
    model: process.env.FLO_AI_MODEL ?? 'gemini-4-hydrogen',
  },
};

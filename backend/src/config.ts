import dotenv from 'dotenv';
import path from 'path';

dotenv.config({ path: path.resolve(__dirname, '../../.env') });
dotenv.config();

export const config = {
  env: process.env.NODE_ENV ?? 'development',
  port: Number(process.env.PORT ?? 4000),
  databaseUrl:
    process.env.DATABASE_URL ?? 'postgres://peoplehub:peoplehub@localhost:5432/peoplehub',
  jwtSecret: process.env.JWT_SECRET ?? 'peoplehub-dev-secret-change-me',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN ?? '12h',
  webOrigin: process.env.WEB_ORIGIN ?? 'http://localhost:5173',
  demoMode: (process.env.DEMO_MODE ?? 'true') === 'true',
};

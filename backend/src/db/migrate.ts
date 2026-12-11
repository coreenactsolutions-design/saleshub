import fs from 'fs';
import path from 'path';
import { config } from '../config';
import { applySchemaUpgrades, pool } from './index';

async function main() {
  const reset = process.argv.includes('--reset');
  if (reset) {
    console.log('[migrate] dropping schema public');
    await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  }
  const file = path.resolve(__dirname, '../../db/schema.sql');
  const sql = fs.readFileSync(file, 'utf8');
  console.log('[migrate] applying', file);
  await pool.query(sql);
  console.log('[migrate] applying idempotent schema & RBAC upgrades');
  await applySchemaUpgrades(pool);

  // Hosted Postgres exposes `public` over its REST API. Lock it down so only
  // this application (which connects as the owner) can read the tables.
  const hosted = /supabase\.(co|com)|neon\.tech|render\.com|amazonaws\.com/i.test(
    `${config.databaseUrl} ${config.pg.host}`,
  );
  if (hosted) {
    const hardening = path.resolve(__dirname, '../../db/supabase-hardening.sql');
    if (fs.existsSync(hardening)) {
      console.log('[migrate] hosted database detected — applying RLS hardening');
      await pool.query(fs.readFileSync(hardening, 'utf8'));
    }
  }
  console.log('[migrate] done');
  await pool.end();
}

main().catch((err) => {
  console.error('[migrate] failed', err);
  process.exit(1);
});

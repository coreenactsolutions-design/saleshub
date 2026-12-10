import fs from 'fs';
import path from 'path';
import { pool } from './index';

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
  console.log('[migrate] done');
  await pool.end();
}

main().catch((err) => {
  console.error('[migrate] failed', err);
  process.exit(1);
});

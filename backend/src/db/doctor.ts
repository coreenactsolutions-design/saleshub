/**
 * Connection doctor: tells you exactly why the API cannot talk to PostgreSQL.
 *
 *   npm run doctor -w backend
 */
import { config } from '../config';
import { dbUsesSsl, getDbMode, pool } from './index';
import { resolveActiveProvider } from '../ai/gateway';

const redact = (url: string) => url.replace(/:\/\/([^:]+):([^@]+)@/, '://$1:***@');

async function main() {
  const targetLabel = config.databaseUrl
    ? redact(config.databaseUrl)
    : config.pg.password
      ? `postgresql://${config.pg.user}:***@${config.pg.host}:${config.pg.port}/${config.pg.database}`
      : '(embedded PGlite fallback)';

  console.log('\nFlo360 — connection check');
  console.log('─'.repeat(60));
  console.log('mode        :', config.env);
  console.log('api port    :', config.port);
  console.log('database    :', targetLabel);
  console.log('web origin  :', config.webOrigin);
  console.log('demo mode   :', config.demoMode);
  console.log('tls         :', dbUsesSsl ? 'enabled' : 'disabled');
  const activeAi = resolveActiveProvider();
  console.log('flo AI      :', `${activeAi.provider}/${activeAi.model} (${activeAi.configured ? 'configured' : 'API key not set'})`);
  console.log('─'.repeat(60));

  let ok = true;

  try {
    const started = Date.now();
    const res = await pool.query<{ version: string }>('SELECT version()');
    console.log(`database    : connected (${getDbMode()}) in ${Date.now() - started}ms`);
    console.log('server      :', (res.rows[0]?.version ?? getDbMode()).split(' on ')[0]);
  } catch (err: any) {
    ok = false;
    console.log('database    : FAILED');
    console.log('reason      :', err?.message ?? err);
    console.log('\nWhat to do:');
    if (/ECONNREFUSED/.test(String(err?.message))) {
      console.log('  · Nothing is listening on that host:port. Start PostgreSQL:');
      console.log('      docker compose up -d db      (uses the bundled database)');
      console.log('    or start your local Postgres service, then re-run this check.');
    } else if (/does not exist/.test(String(err?.message))) {
      console.log('  · The database or role is missing. Create it:');
      console.log("      CREATE ROLE flo360 LOGIN PASSWORD 'flo360';");
      console.log('      CREATE DATABASE flo360 OWNER flo360;');
    } else if (/password|authentication/.test(String(err?.message))) {
      console.log('  · Credentials are wrong. Fix DATABASE_URL in .env.');
    } else if (/ENOTFOUND|getaddrinfo/.test(String(err?.message))) {
      console.log('  · The hostname in DATABASE_URL does not resolve. Inside docker compose');
      console.log('    the host is "db", not "localhost".');
    } else if (/does not support SSL/i.test(String(err?.message))) {
      console.log('  · TLS is switched on but this server does not offer it. Remove DB_SSL=true');
      console.log('    (or ?sslmode=require) from the environment for a local database.');
    } else if (/SSL|TLS|pg_hba|no encryption/i.test(String(err?.message))) {
      console.log('  · This server requires TLS. Set DB_SSL=true or add ?sslmode=require to DATABASE_URL.');
    } else {
      console.log('  · Check DATABASE_URL in .env (see .env.example).');
    }
  }

  if (ok) {
    try {
      const tables = await pool.query<{ count: string }>(
        `SELECT COUNT(*)::text AS count FROM information_schema.tables WHERE table_schema = 'public'`,
      );
      const count = Number(tables.rows[0].count);
      console.log('schema      :', count ? `${count} tables` : 'EMPTY — run npm run db:migrate -w backend');
      if (count) {
        const tenants = await pool.query<{ count: string }>('SELECT COUNT(*)::text AS count FROM tenants');
        const users = await pool.query<{ count: string }>('SELECT COUNT(*)::text AS count FROM users');
        console.log('tenants     :', tenants.rows[0].count);
        console.log('users       :', users.rows[0].count);
        if (Number(users.rows[0].count) === 0) {
          console.log('seed data   : MISSING — run npm run db:seed -w backend');
        }
      }
    } catch (err: any) {
      console.log('schema      : could not inspect —', err?.message);
    }
  }

  console.log('─'.repeat(60));
  console.log(ok ? 'Result: the API can reach its database.\n' : 'Result: the API cannot reach its database.\n');
  await pool.end();
  process.exit(ok ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

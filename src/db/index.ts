import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

function pickPostgresConnectionUrl(): string {
  const candidates = [
    { name: 'POSTGRES_URL', value: process.env.POSTGRES_URL },
    { name: 'POSTGRES_PRISMA_URL', value: process.env.POSTGRES_PRISMA_URL },
    { name: 'DATABASE_URL', value: process.env.DATABASE_URL },
    { name: 'POSTGRES_URL_NON_POOLING', value: process.env.POSTGRES_URL_NON_POOLING },
  ];
  for (const candidate of candidates) {
    const trimmed = (candidate.value || '').trim();
    if (!trimmed) continue;
    if (/^postgres(?:ql)?:\/\//i.test(trimmed)) {
      return trimmed;
    }
    console.warn(
      `Ignoring ${candidate.name}: expected a postgresql:// or postgres:// URI; falling back to next valid database config.`
    );
  }
  return '';
}

function buildPoolConfig(): ConstructorParameters<typeof Pool>[0] {
  const rawConn = pickPostgresConnectionUrl();

  if (rawConn) {
    let cleanConn = rawConn;
    let isLocal = false;
    try {
      const parsed = new URL(rawConn);
      const host = parsed.hostname.toLowerCase();
      isLocal = host === 'localhost' || host === '127.0.0.1';
      parsed.searchParams.delete('sslmode');
      parsed.searchParams.delete('pgbouncer');
      parsed.searchParams.delete('supa');
      cleanConn = parsed.toString();
    } catch {
      isLocal = rawConn.includes('localhost') || rawConn.includes('127.0.0.1');
    }

    return {
      connectionString: cleanConn,
      ssl: isLocal ? undefined : { rejectUnauthorized: false },
      max: process.env.VERCEL ? 2 : 5,
      connectionTimeoutMillis: 15000,
      idleTimeoutMillis: 15000,
      keepAlive: true,
      keepAliveInitialDelayMillis: 10000,
    };
  }

  const rawHost = process.env.DB_HOST || process.env.SQL_HOST || process.env.PGHOST;
  const rawPort = process.env.DB_PORT || process.env.PGPORT;
  const port = rawPort ? Number(rawPort) : undefined;
  const isCloudSqlSocket = Boolean(rawHost && rawHost.startsWith('/'));
  const sslEnabled =
    !isCloudSqlSocket &&
    (process.env.DB_SSL === 'true' || process.env.SQL_SSL === 'true');
  return {
    host: rawHost,
    port: Number.isFinite(port) ? port : undefined,
    user: process.env.DB_USER || process.env.SQL_USER || process.env.PGUSER,
    password: process.env.DB_PASSWORD || process.env.SQL_PASSWORD || process.env.PGPASSWORD,
    database: process.env.DB_NAME || process.env.SQL_DB_NAME || process.env.PGDATABASE,
    ssl: sslEnabled ? { rejectUnauthorized: false } : undefined,
    max: process.env.VERCEL ? 3 : 10,
    connectionTimeoutMillis: 15000,
    idleTimeoutMillis: 30000,
    keepAlive: true,
    keepAliveInitialDelayMillis: 10000,
  };
}

export const createPool = () => {
  if (!global._postgresPool) {
    global._postgresPool = new Pool(buildPoolConfig());

    global._postgresPool.on('error', (err) => {
      console.error('Unexpected error on idle SQL pool client:', err);
    });
  }
  return global._postgresPool;
};

const pool = createPool();
export const db = drizzle(pool, { schema });
export { pool };

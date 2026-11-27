import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

function buildPoolConfig(): ConstructorParameters<typeof Pool>[0] {
  const rawConn = (
    process.env.DATABASE_URL ||
    process.env.POSTGRES_URL ||
    process.env.SUPABASE_DB_URL ||
    ''
  ).trim();

  if (rawConn) {
    let cleanConn = rawConn;
    let isLocal = false;
    try {
      const parsed = new URL(rawConn);
      const host = parsed.hostname.toLowerCase();
      isLocal = host === 'localhost' || host === '127.0.0.1';
      parsed.searchParams.delete('sslmode');
      parsed.searchParams.delete('pgbouncer');
      cleanConn = parsed.toString();
    } catch {
      isLocal = rawConn.includes('localhost') || rawConn.includes('127.0.0.1');
    }

    return {
      connectionString: cleanConn,
      ssl: isLocal ? undefined : { rejectUnauthorized: false },
      max: process.env.VERCEL ? 3 : 10,
      connectionTimeoutMillis: 15000,
      idleTimeoutMillis: 30000,
      keepAlive: true,
      keepAliveInitialDelayMillis: 10000,
    };
  }

  const isCloudSqlSocket = Boolean(process.env.SQL_HOST && process.env.SQL_HOST.startsWith('/'));
  return {
    host: process.env.SQL_HOST,
    user: process.env.SQL_USER,
    password: process.env.SQL_PASSWORD,
    database: process.env.SQL_DB_NAME,
    ssl:
      !isCloudSqlSocket && process.env.SQL_SSL === 'true'
        ? { rejectUnauthorized: false }
        : undefined,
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

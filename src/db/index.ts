import { drizzle } from 'drizzle-orm/mysql2';
import { and, eq, sql } from 'drizzle-orm';
import mysql from 'mysql2/promise';
import * as schema from './schema.ts';

/**
 * MySQL (GoDaddy / MariaDB) connection.
 * Config: DATABASE_URL/MYSQL_URL as mysql:// URI, else
 * DB_HOST + DB_PORT (3306) + DB_USER + DB_PASSWORD + DB_DATABASE/DB_NAME.
 * DB_HOST must be GoDaddy's remote MySQL host; "localhost" does not
 * work from GoDaddy Node.js hosting to cPanel MySQL.
 */
function pickMysqlConnectionUrl(): string {
  const candidates = [
    { name: 'DATABASE_URL', value: process.env.DATABASE_URL },
    { name: 'MYSQL_URL', value: process.env.MYSQL_URL },
  ];
  for (const candidate of candidates) {
    const trimmed = (candidate.value || '').trim();
    if (!trimmed) continue;
    if (/^mysql:\/\//i.test(trimmed)) return trimmed;
    console.warn(
      `Ignoring ${candidate.name}: expected a mysql:// URI; falling back to DB_HOST/DB_USER/DB_DATABASE config.`
    );
  }
  return '';
}

function buildPool(): mysql.Pool {
  const url = pickMysqlConnectionUrl();
  const common: mysql.PoolOptions = {
    // GoDaddy Hosted MySQL 8 uses caching_sha2_password over non-TLS;
    // without this mysql2 cannot retrieve the server RSA public key and
    // fresh connections fail fatally with
    // PUBLIC_KEY_RETRIEVAL_NOT_ALLOWED ("Server requested authentication
    // using caching_sha2_password..."). Applies to both the mysql:// URI
    // and DB_* config paths via this shared options object.
    allowPublicKeyRetrieval: true,
    waitForConnections: true,
    // Env-configurable (DB_POOL_LIMIT / DB_POOL_QUEUE_LIMIT). 25 default
    // (was 10): authenticated requests + search share this pool, and 10
    // connections queued badly under even modest concurrency. Bounded
    // queue so overload fails fast instead of hanging unboundedly.
    connectionLimit: (() => {
      const n = Number(process.env.DB_POOL_LIMIT);
      if (Number.isFinite(n) && n > 0) return Math.min(100, Math.floor(n));
      return process.env.VERCEL ? 3 : 25;
    })(),
    queueLimit: (() => {
      const n = Number(process.env.DB_POOL_QUEUE_LIMIT);
      return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 100;
    })(),
    connectTimeout: 10000,
    enableKeepAlive: true,
    keepAliveInitialDelay: 10000,
    timezone: 'Z',
  };
  if (url) return mysql.createPool({ uri: url, ...common });
  const port = Number(process.env.DB_PORT || 3306);
  return mysql.createPool({
    host: process.env.DB_HOST || process.env.SQL_HOST,
    port: Number.isFinite(port) ? port : 3306,
    user: process.env.DB_USER || process.env.SQL_USER,
    password: process.env.DB_PASSWORD || process.env.SQL_PASSWORD,
    database: process.env.DB_DATABASE || process.env.DB_NAME || process.env.SQL_DB_NAME,
    ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : undefined,
    ...common,
  });
}

declare global {
  var _mysqlPool: mysql.Pool | undefined;
}

export const createPool = (): mysql.Pool => {
  if (!global._mysqlPool) global._mysqlPool = buildPool();
  return global._mysqlPool;
};

const pool = createPool();
const rawDb = drizzle(pool, { schema, mode: 'default' });

/* PostgreSQL-compatibility wrapper: codebase uses .returning(),
 * .onConflictDoNothing(), .onConflictDoUpdate({target,set}) (~100 sites).
 * MySQL has no RETURNING, so: insert->select back, update->select by
 * WHERE, delete->select first; onConflictDoNothing -> ON DUPLICATE KEY
 * UPDATE id=id (affectedRows 0 = conflict, returning() yields []).
 */
type AnyRecord = Record<string, any>;

function headerOf(result: any): AnyRecord {
  if (Array.isArray(result)) return result[0] || {};
  return result || {};
}

async function selectBack(executor: any, table: any, values: any, fields?: AnyRecord): Promise<any[]> {
  const rows = Array.isArray(values) ? values : [values];
  const out: any[] = [];
  for (const row of rows) {
    let condition: any;
    if (row && row.id != null && table.id) {
      condition = eq(table.id, row.id);
    } else if (row && typeof row === 'object') {
      const conds = Object.entries(row)
        .filter(([k, v]) => table[k] && v != null && ['string', 'number', 'boolean'].includes(typeof v))
        .map(([k, v]) => eq(table[k], v as any));
      if (conds.length) condition = conds.length === 1 ? conds[0] : and(...conds);
    }
    if (!condition) continue;
    let found = fields
      ? await executor.select(fields).from(table).where(condition).limit(1)
      : await executor.select().from(table).where(condition).limit(1);
    if (!found[0] && row && typeof row === 'object') {
      // Upsert hit an existing row with a different id (unique-key
      // conflict): fall back to matching the other scalar fields.
      const conds = Object.entries(row)
        .filter(([k, v]) => k !== 'id' && table[k] && v != null && ['string', 'number', 'boolean'].includes(typeof v))
        .map(([k, v]) => eq(table[k], v as any));
      if (conds.length) {
        const alt = conds.length === 1 ? conds[0] : and(...conds);
        found = fields
          ? await executor.select(fields).from(table).where(alt).limit(1)
          : await executor.select().from(table).where(alt).limit(1);
      }
    }
    if (found[0]) out.push(found[0]);
  }
  return out;
}

function wrapInsert(executor: any, table: any): any {
  const state: AnyRecord = { values: undefined, conflict: null };
  let builder: any;
  const proxy: any = new Proxy({}, {
    get(_t, prop) {
      if (prop === 'values') return (v: any) => {
        // Ensure every row has an id so returning() can select it back
        // exactly (MySQL has no RETURNING / gen_random_uuid()).
        const withId = (row: any) =>
          row && typeof row === 'object' && table.id && row.id == null
            ? { ...row, id: crypto.randomUUID() }
            : row;
        state.values = Array.isArray(v) ? v.map(withId) : withId(v);
        builder = executor.insert(table).values(state.values);
        return proxy;
      };
      if (prop === 'onConflictDoNothing') return () => { state.conflict = 'nothing'; builder = builder.onDuplicateKeyUpdate({ set: { id: sql`id` } }); return proxy; };
      if (prop === 'onConflictDoUpdate') return (cfg: AnyRecord) => { state.conflict = 'update'; builder = builder.onDuplicateKeyUpdate({ set: cfg.set }); return proxy; };
      if (prop === 'onDuplicateKeyUpdate') return (cfg: AnyRecord) => { builder = builder.onDuplicateKeyUpdate(cfg); return proxy; };
      if (prop === 'returning') return async (fields?: AnyRecord) => {
        const result = await builder;
        if (state.conflict === 'nothing' && headerOf(result).affectedRows === 0) return [];
        return selectBack(executor, table, state.values, fields);
      };
      if (prop === 'then') return builder.then.bind(builder);
      const val = builder?.[prop];
      return typeof val === 'function' ? val.bind(builder) : val;
    },
  });
  return proxy;
}

function wrapUpdate(executor: any, table: any): any {
  const state: AnyRecord = { where: undefined };
  let builder: any = executor.update(table);
  const proxy: any = new Proxy({}, {
    get(_t, prop) {
      if (prop === 'set') return (v: any) => { builder = builder.set(v); return proxy; };
      if (prop === 'where') return (c: any) => { state.where = c; builder = builder.where(c); return proxy; };
      if (prop === 'returning') return async (fields?: AnyRecord) => {
        await builder;
        if (!state.where) return [];
        return fields ? executor.select(fields).from(table).where(state.where)
                      : executor.select().from(table).where(state.where);
      };
      if (prop === 'then') return builder.then.bind(builder);
      const val = builder?.[prop];
      return typeof val === 'function' ? val.bind(builder) : val;
    },
  });
  return proxy;
}

function wrapDelete(executor: any, table: any): any {
  const state: AnyRecord = { where: undefined };
  let builder: any = executor.delete(table);
  const proxy: any = new Proxy({}, {
    get(_t, prop) {
      if (prop === 'where') return (c: any) => { state.where = c; builder = builder.where(c); return proxy; };
      if (prop === 'returning') return async (fields?: AnyRecord) => {
        const rows = state.where
          ? (fields ? await executor.select(fields).from(table).where(state.where)
                    : await executor.select().from(table).where(state.where))
          : [];
        await builder;
        return rows;
      };
      if (prop === 'then') return builder.then.bind(builder);
      const val = builder?.[prop];
      return typeof val === 'function' ? val.bind(builder) : val;
    },
  });
  return proxy;
}

function wrapExecutor(executor: any): any {
  return new Proxy(executor, {
    get(target, prop, receiver) {
      if (prop === 'insert') return (t: any) => wrapInsert(target, t);
      if (prop === 'update') return (t: any) => wrapUpdate(target, t);
      if (prop === 'delete') return (t: any) => wrapDelete(target, t);
      if (prop === 'transaction') return (fn: (tx: any) => Promise<any>, cfg?: any) =>
        target.transaction((tx: any) => fn(wrapExecutor(tx)), cfg);
      if (prop === 'execute') return async (query: any) => {
        const result = await target.execute(query);
        const rows = Array.isArray(result) ? result[0] : result;
        const arr = Array.isArray(rows) ? rows : [];
        return Object.assign(arr, { rows: arr });
      };
      const val = Reflect.get(target, prop, receiver);
      return typeof val === 'function' ? val.bind(target) : val;
    },
  });
}

/** Loosely typed: call sites use PG-style .returning()/.onConflict*()
 *  provided at runtime by the wrapper above. */
export type CompatDb = Omit<
  typeof rawDb,
  'insert' | 'update' | 'delete' | 'transaction' | 'execute'
> & {
  insert: (table: any) => any;
  update: (table: any) => any;
  delete: (table: any) => any;
  transaction: <T>(fn: (tx: CompatDb) => Promise<T>) => Promise<T>;
  execute: (query: any) => Promise<any>;
};
export const db = wrapExecutor(rawDb) as CompatDb;
export { pool };

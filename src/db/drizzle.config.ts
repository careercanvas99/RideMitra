import { defineConfig } from 'drizzle-kit';
import * as dotenv from 'dotenv';

dotenv.config();

const databaseUrl = [process.env.DATABASE_URL, process.env.MYSQL_URL]
  .map((v) => (v || '').trim())
  .find((v) => /^mysql:\/\//i.test(v)) || '';

const host = process.env.DB_HOST || process.env.SQL_HOST;
const database = process.env.DB_DATABASE || process.env.DB_NAME || process.env.SQL_DB_NAME;
const user = process.env.DB_USER || process.env.SQL_USER;
const password = process.env.DB_PASSWORD || process.env.SQL_PASSWORD;

if (!databaseUrl && (!host || !database || !user || !password)) {
  throw new Error(
    'Set DATABASE_URL (mysql://...) or DB_HOST/DB_USER/DB_PASSWORD/DB_DATABASE in environment variables.'
  );
}

export default defineConfig({
  schema: './src/db/schema.ts',
  out: './drizzle',
  dialect: 'mysql',
  dbCredentials: databaseUrl
    ? { url: databaseUrl }
    : {
        host: host!,
        port: Number(process.env.DB_PORT || 3306),
        user: user!,
        password: password!,
        database: database!,
        ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : undefined,
      },
  verbose: true,
});

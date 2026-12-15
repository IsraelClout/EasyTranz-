import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool, PoolConfig } from 'pg';
import fs from 'fs';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

export function isDatabaseConfigured(): boolean {
  return Boolean(
    process.env.DATABASE_URL?.trim() ||
      (process.env.SQL_HOST?.trim() && process.env.SQL_DB_NAME?.trim() && process.env.SQL_USER?.trim())
  );
}

export function redactConnectionString(input: string): string {
  return String(input || '').replace(
    /([a-zA-Z0-9+.-]+:\/\/)([^:@/\s]+):([^@/\s]+)@/g,
    '$1[REDACTED]:[REDACTED]@'
  );
}

function resolveSslConfig(): PoolConfig['ssl'] {
  const sslMode = (process.env.PGSSLMODE || '').toLowerCase();
  const host = (process.env.SQL_HOST || '').toLowerCase();
  const dbUrl = (process.env.DATABASE_URL || '').toLowerCase();
  const isProd = process.env.NODE_ENV === 'production';

  const isLocalOrProxy =
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host.startsWith('/') ||
    dbUrl.includes('@localhost') ||
    dbUrl.includes('@127.0.0.1') ||
    dbUrl.includes('host=/');

  if (sslMode === 'disable' && (!isProd || isLocalOrProxy)) {
    return false;
  }

  const requireSsl =
    sslMode === 'require' ||
    sslMode === 'verify-ca' ||
    sslMode === 'verify-full' ||
    dbUrl.includes('sslmode=require') ||
    dbUrl.includes('sslmode=verify-full') ||
    (!isLocalOrProxy && Boolean(host || dbUrl));

  if (!requireSsl) {
    return false;
  }

  let ca: string | undefined;
  if (process.env.DB_SSL_CA?.trim()) {
    ca = process.env.DB_SSL_CA.replace(/\\n/g, '\n');
  } else if (process.env.DB_SSL_CA_PATH?.trim() && fs.existsSync(process.env.DB_SSL_CA_PATH.trim())) {
    ca = fs.readFileSync(process.env.DB_SSL_CA_PATH.trim(), 'utf8');
  }

  return {
    rejectUnauthorized: true,
    ...(ca ? { ca } : {}),
  };
}

function buildPoolConfig(): PoolConfig {
  const maxPool = Math.min(100, Math.max(2, Number(process.env.DB_POOL_MAX || 10)));
  const statementTimeoutMs = Math.min(60000, Math.max(1000, Number(process.env.DB_STATEMENT_TIMEOUT_MS || 10000)));
  const ssl = resolveSslConfig();

  const baseConfig: PoolConfig = {
    max: maxPool,
    idleTimeoutMillis: 10000,
    connectionTimeoutMillis: 15000,
    statement_timeout: statementTimeoutMs,
    idle_in_transaction_session_timeout: 15000,
    allowExitOnIdle: true,
    ssl,
  };

  if (process.env.DATABASE_URL?.trim()) {
    return {
      ...baseConfig,
      connectionString: process.env.DATABASE_URL.trim(),
    };
  }

  return {
    ...baseConfig,
    host: process.env.SQL_HOST,
    port: process.env.SQL_PORT ? Number(process.env.SQL_PORT) : 5432,
    user: process.env.SQL_USER,
    password: process.env.SQL_PASSWORD,
    database: process.env.SQL_DB_NAME,
  };
}

export const createPool = () => {
  if (!global._postgresPool) {
    const config = buildPoolConfig();
    global._postgresPool = new Pool(config);

    global._postgresPool.on('error', (err) => {
      console.error('Unexpected error on idle SQL pool client:', redactConnectionString(err?.message || String(err)));
    });
  }
  return global._postgresPool;
};

export const pool = createPool();
export const db = drizzle(pool, { schema });

export async function checkDatabaseHealth(): Promise<{ ok: boolean; error?: string }> {
  if (!isDatabaseConfigured()) {
    return { ok: false, error: 'Database configuration missing' };
  }
  try {
    await pool.query('SELECT 1');
    return { ok: true };
  } catch (err: any) {
    return {
      ok: false,
      error: redactConnectionString(err?.message || 'Database connectivity check failed'),
    };
  }
}

export async function closeDatabasePool(): Promise<void> {
  if (global._postgresPool) {
    await global._postgresPool.end().catch(() => {});
    global._postgresPool = undefined;
  }
}

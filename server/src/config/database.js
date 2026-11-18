import pg from 'pg';
import { env } from './env.js';

const { Pool } = pg;

// `pg` handles TLS directly. Removing URL-level SSL options avoids conflicting
// compatibility modes while preserving the provider's encrypted connection.
const databaseUrl = new URL(env.DATABASE_URL);
databaseUrl.searchParams.delete('sslmode');
databaseUrl.searchParams.delete('channel_binding');

export const pool = new Pool({
  connectionString: databaseUrl.toString(),
  ssl: env.NODE_ENV === 'test' ? false : { rejectUnauthorized: true },
  max: 10,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 10_000,
});

pool.on('error', (error) => {
  console.error('Unexpected PostgreSQL pool error:', error);
});

export function query(text, params) {
  return pool.query(text, params);
}


import pg from 'pg';

const { Pool } = pg;
const configured = Boolean(process.env.DATABASE_URL);

export const pool = configured
  ? new Pool({
      connectionString: process.env.DATABASE_URL,
      max: 10,
      idleTimeoutMillis: 240_000,
      connectionTimeoutMillis: 8_000,
      ssl: process.env.DATABASE_SSL === 'false'
        ? false
        : { rejectUnauthorized: process.env.DATABASE_SSL_REJECT_UNAUTHORIZED !== 'false' },
      application_name: 'time-control',
    })
  : null;

if (pool) {
  pool.on('error', (error) => {
    console.error('PostgreSQL pool error:', error.code || 'connection_error');
  });
}

export function requireDatabase(_req, res, next) {
  if (!pool) {
    return res.status(503).json({ error: 'database_not_configured', message: 'Configure DATABASE_URL do PostgreSQL/Neon no ambiente do servidor.' });
  }
  next();
}

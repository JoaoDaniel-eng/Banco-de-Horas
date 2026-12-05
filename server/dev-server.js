import 'dotenv/config';
import express from 'express';
import session from 'express-session';
import bcrypt from 'bcryptjs';
import rateLimit from 'express-rate-limit';
import crypto from 'node:crypto';
import { pool, requireDatabase } from './db/pool.js';
import { api } from './routes.js';
import { ValidationError } from './services/errors.js';

const app = express();
const secure = process.env.COOKIE_SECURE !== 'false';
app.set('trust proxy', 1);
app.use(express.json({ limit: '64kb' }));
if (pool) {
  const PgStore = (await import('connect-pg-simple')).default(session);
  app.use(session({ store: new PgStore({ pool, tableName: 'admin_sessions', createTableIfMissing: true }), name: 'tc_admin_session', secret: process.env.SESSION_SECRET || 'local-only-not-for-production-0000000000000000', resave: false, saveUninitialized: false, rolling: true, cookie: { httpOnly: true, secure, sameSite: 'none', maxAge: 365 * 86400000, path: '/' } }));
} else {
  app.use(session({ name: 'tc_admin_session', secret: process.env.SESSION_SECRET || 'preview-only-not-for-production-0000000000000000', resave: false, saveUninitialized: false, cookie: { httpOnly: true, secure, sameSite: 'none', maxAge: 365 * 86400000, path: '/' } }));
}
app.get('/api/health', async (_req, res) => {
  if (!pool) return res.status(503).json({ status: 'database_not_configured' });
  try { await pool.query('SELECT 1'); res.json({ status: 'ok' }); } catch { res.status(503).json({ status: 'database_unavailable' }); }
});
app.get('/api/auth/csrf', (req, res) => { req.session.csrf = crypto.randomBytes(32).toString('hex'); res.json({ token: req.session.csrf }); });
const limiter = rateLimit({ windowMs: 900000, limit: 5, message: { error: 'rate_limited', message: 'Muitas tentativas. Aguarde 15 minutos.' } });
const csrf = (req, res, next) => req.get('X-CSRF-Token') && req.session.csrf && crypto.timingSafeEqual(Buffer.from(req.get('X-CSRF-Token')), Buffer.from(req.session.csrf)) ? next() : res.status(403).json({ error: 'csrf_failed', message: 'Atualize a página e tente novamente.' });
app.post('/api/auth/login', limiter, csrf, requireDatabase, async (req, res) => {
  const { username, password } = req.body || {};
  if (typeof username !== 'string' || typeof password !== 'string') return res.status(400).json({ error: 'validation_error', message: 'Informe usuário e senha.' });
  let valid = false; try { valid = await bcrypt.compare(password, process.env.ADMIN_PASSWORD_HASH || ''); } catch { /* credencial inválida */ }
  const expected = process.env.ADMIN_USERNAME || '';
  const actualBuf = Buffer.from(username.slice(0, 120).padEnd(120, '\0'));
  const expectedBuf = Buffer.from(expected.slice(0, 120).padEnd(120, '\0'));
  if (!expected || !process.env.ADMIN_PASSWORD_HASH || !valid || !crypto.timingSafeEqual(actualBuf, expectedBuf)) return res.status(401).json({ error: 'invalid_credentials', message: 'Usuário ou senha incorretos.' });
  req.session.regenerate((error) => {
    if (error) return res.status(500).json({ error: 'session_error', message: 'Não foi possível iniciar sessão.' });
    req.session.admin = { username: expected }; req.session.csrf = crypto.randomBytes(32).toString('hex');
    req.session.save((saveError) => saveError ? res.status(500).json({ error: 'session_error', message: 'Não foi possível iniciar sessão.' }) : res.json({ authenticated: true, username: expected, csrfToken: req.session.csrf }));
  });
});
app.post('/api/auth/logout', csrf, (req, res) => req.session.destroy(() => { res.clearCookie('tc_admin_session', { httpOnly: true, secure, sameSite: 'none', path: '/' }); res.status(204).end(); }));
app.use('/api', requireDatabase, api);
app.use((error, _req, res, _next) => { console.error('API error:', error?.code || error?.name || 'unknown'); if (res.headersSent) return; if (error instanceof ValidationError) return res.status(422).json({ error: error.code, message: error.message }); res.status(500).json({ error: 'internal_error', message: 'Não foi possível concluir a operação.' }); });
const server = app.listen(3001, '0.0.0.0', () => console.log('API dev disponível na porta 3001'));
process.on('SIGTERM', () => server.close(async () => { await pool?.end(); process.exit(0); }));
process.on('SIGINT', () => server.close(async () => { await pool?.end(); process.exit(0); }));

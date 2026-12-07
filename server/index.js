import 'dotenv/config';
import express from 'express';
import session from 'express-session';
import connectPgSimple from 'connect-pg-simple';
import bcrypt from 'bcryptjs';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pool, requireDatabase } from './db/pool.js';
import { api } from './routes.js';
import { ValidationError } from './services/errors.js';

const app = express();
const port = Number(process.env.PORT || 3000);
const here = path.dirname(fileURLToPath(import.meta.url));
const production = process.env.NODE_ENV === 'production';
const cookieSecure = process.env.COOKIE_SECURE !== 'false';
if (production && (!pool || !process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 32 || !process.env.ADMIN_USERNAME || !process.env.ADMIN_PASSWORD_HASH || !cookieSecure)) {
  console.error('Configuração incompleta: DATABASE_URL, SESSION_SECRET (32+), ADMIN_USERNAME, ADMIN_PASSWORD_HASH e COOKIE_SECURE=true são obrigatórios em produção.');
  process.exit(1);
}

app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(helmet({ contentSecurityPolicy: { directives: { defaultSrc: ["'self'"], scriptSrc: ["'self'"], styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'], fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'], imgSrc: ["'self'", 'data:'], connectSrc: ["'self'"], objectSrc: ["'none'"], frameAncestors: ["'self'", 'https://manus.im', 'https://*.manus.computer'] } }, crossOriginEmbedderPolicy: false }));
app.use(express.json({ limit: '64kb', type: 'application/json' }));
if (pool) {
  const PgStore = connectPgSimple(session);
  app.use(session({
    store: new PgStore({ pool, tableName: 'admin_sessions', createTableIfMissing: true }),
    name: 'tc_admin_session',
    secret: process.env.SESSION_SECRET || 'preview-session-secret-must-be-replaced-000000',
    resave: false,
    saveUninitialized: false,
    rolling: true,
    cookie: { httpOnly: true, secure: cookieSecure, sameSite: 'none', maxAge: 365 * 24 * 60 * 60 * 1000, path: '/' },
  }));
} else {
  app.use(session({ name: 'tc_admin_session', secret: process.env.SESSION_SECRET || 'preview-session-secret-must-be-replaced-000000', resave: false, saveUninitialized: false, cookie: { httpOnly: true, secure: cookieSecure, sameSite: 'none', maxAge: 365 * 24 * 60 * 60 * 1000, path: '/' } }));
}

app.get('/api/health', async (_req, res) => {
  if (!pool) return res.status(503).json({ status: 'database_not_configured' });
  try { await pool.query('SELECT 1'); res.json({ status: 'ok' }); }
  catch { res.status(503).json({ status: 'database_unavailable' }); }
});
app.get('/api/auth/csrf', (req, res) => {
  req.session.csrf = crypto.randomBytes(32).toString('hex');
  res.json({ token: req.session.csrf });
});
const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 5, standardHeaders: 'draft-8', legacyHeaders: false, message: { error: 'rate_limited', message: 'Muitas tentativas. Aguarde 15 minutos antes de tentar novamente.' } });
const csrfCheck = (req, res, next) => {
  const token = req.get('X-CSRF-Token');
  if (!token || !req.session.csrf || token.length !== req.session.csrf.length || !crypto.timingSafeEqual(Buffer.from(token), Buffer.from(req.session.csrf))) return res.status(403).json({ error: 'csrf_failed', message: 'Atualize a página e tente novamente.' });
  next();
};
const apiCsrfCheck = (req, res, next) => ['GET', 'HEAD', 'OPTIONS'].includes(req.method) ? next() : csrfCheck(req, res, next);
app.post('/api/auth/login', loginLimiter, csrfCheck, requireDatabase, async (req, res, next) => {
  try {
    const { username, password } = req.body || {};
    if (typeof username !== 'string' || typeof password !== 'string' || username.length > 120 || password.length > 1024) return res.status(400).json({ error: 'validation_error', message: 'Informe usuário e senha.' });
    const hash = process.env.ADMIN_PASSWORD_HASH || '';
    let validHash = false;
    try { validHash = await bcrypt.compare(password, hash); } catch { /* configuração de hash inválida; responder como credencial inválida */ }
    const sameUser = crypto.timingSafeEqual(Buffer.from(username.padEnd(120, '\0')), Buffer.from((process.env.ADMIN_USERNAME || '').slice(0, 120).padEnd(120, '\0')));
    if (!sameUser || !validHash || !process.env.ADMIN_USERNAME || !hash) return res.status(401).json({ error: 'invalid_credentials', message: 'Usuário ou senha incorretos.' });
    await new Promise((resolve, reject) => req.session.regenerate((error) => error ? reject(error) : resolve()));
    req.session.admin = { username: process.env.ADMIN_USERNAME };
    req.session.csrf = crypto.randomBytes(32).toString('hex');
    await new Promise((resolve, reject) => req.session.save((error) => error ? reject(error) : resolve()));
    res.json({ authenticated: true, username: process.env.ADMIN_USERNAME, csrfToken: req.session.csrf });
  } catch (error) { next(error); }
});
app.post('/api/auth/logout', csrfCheck, (req, res, next) => {
  req.session.destroy((error) => {
    if (error) return next(error);
    res.clearCookie('tc_admin_session', { httpOnly: true, secure: cookieSecure, sameSite: 'none', path: '/' });
    res.status(204).end();
  });
});
app.use('/api', requireDatabase, apiCsrfCheck, api);

const staticRoot = path.join(here, '../dist');
app.use(express.static(staticRoot, { index: false, maxAge: production ? '1h' : 0 }));
app.get('/{*splat}', (_req, res, next) => {
  if (_req.path.startsWith('/api/')) return res.status(404).json({ error: 'not_found', message: 'Rota não encontrada.' });
  res.sendFile(path.join(staticRoot, 'index.html'), (error) => error && next(error));
});
app.use((error, _req, res, _next) => {
  console.error('Request failed:', error?.code || error?.name || 'unknown_error');
  if (res.headersSent) return;
  if (error instanceof ValidationError) return res.status(422).json({ error: error.code, message: error.message });
  res.status(error?.status || 500).json({ error: 'internal_error', message: 'Não foi possível concluir a operação. Verifique os dados e tente novamente.' });
});

const server = app.listen(port, '0.0.0.0', () => console.log(`Time Control disponível na porta ${port}`));
for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => server.close(async () => { await pool?.end(); process.exit(0); }));

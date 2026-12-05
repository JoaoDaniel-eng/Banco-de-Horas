import 'dotenv/config';
import { spawn } from 'node:child_process';
import { createReadStream, createWriteStream } from 'node:fs';
import { chmod, mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import pg from 'pg';
import { S3Client, ListObjectsV2Command, DeleteObjectsCommand } from '@aws-sdk/client-s3';
import { Upload } from '@aws-sdk/lib-storage';
import { processExpiredObjectBatches } from './backup-retention.js';

if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL é obrigatória; sem acesso ao PostgreSQL não é possível registrar a execução do backup.');
const url = new URL(process.env.DATABASE_URL);
if (!['postgres:', 'postgresql:'].includes(url.protocol)) throw new Error('DATABASE_URL não é um DSN PostgreSQL válido.');
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 1, idleTimeoutMillis: 10_000, ssl: process.env.DATABASE_SSL === 'false' ? false : { rejectUnauthorized: process.env.DATABASE_SSL_REJECT_UNAUTHORIZED !== 'false' } });
const runId = crypto.randomUUID();
const temp = await mkdtemp(path.join(tmpdir(), 'time-control-backup-'));
const started = Date.now();
let runRecorded = false;
let s3;
const pgpassEscape = (value) => String(value).replaceAll('\\', '\\\\').replaceAll(':', '\\:').replaceAll('\n', '');
async function runCommand(command, args, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = ''; let stderr = '';
    child.stdout.on('data', (chunk) => { stdout = (stdout + chunk.toString()).slice(-2000); });
    child.stderr.on('data', (chunk) => { stderr = (stderr + chunk.toString()).slice(-3000); });
    child.on('error', reject);
    child.on('close', (code) => code === 0 ? resolve({ stdout, stderr }) : reject(new Error(`${command} falhou (${code}): ${stderr.replace(/password=[^\s]+/gi, 'password=[redacted]')}`)));
  });
}
async function checkPgDumpVersion(serverMajor) {
  const { stdout } = await runCommand('pg_dump', ['--version'], process.env);
  const dumpMajor = Number(stdout.match(/\(PostgreSQL\)\s+(\d+)/)?.[1]);
  if (!dumpMajor || dumpMajor < serverMajor) throw new Error(`pg_dump ${dumpMajor || 'desconhecido'} não pode exportar PostgreSQL ${serverMajor}; atualize a imagem do Cron.`);
}
async function createDump(dumpPath) {
  const passfile = path.join(temp, '.pgpass');
  const servicefile = path.join(temp, 'pg_service.conf');
  const database = decodeURIComponent(url.pathname.slice(1));
  await writeFile(passfile, `${pgpassEscape(url.hostname)}:${url.port || 5432}:${pgpassEscape(database)}:${pgpassEscape(decodeURIComponent(url.username))}:${pgpassEscape(decodeURIComponent(url.password))}\n`, { mode: 0o600 });
  await chmod(passfile, 0o600);
  await writeFile(servicefile, `[time_control]\nhost=${url.hostname}\nport=${url.port || 5432}\ndbname=${database}\nuser=${decodeURIComponent(url.username)}\nsslmode=${process.env.DATABASE_SSL === 'false' ? 'disable' : 'verify-full'}\npassfile=${passfile}\n`, { mode: 0o600 });
  await chmod(servicefile, 0o600);
  await runCommand('pg_dump', ['--service=time_control','--format=custom','--no-owner','--no-privileges','--file',dumpPath], { ...process.env, PGSERVICEFILE: servicefile, PGPASSFILE: passfile });
}
async function encryptDump(dumpPath, encryptedPath, iv) {
  const cipher = crypto.createCipheriv('aes-256-gcm', Buffer.from(process.env.BACKUP_ENCRYPTION_KEY, 'base64'), iv);
  await pipeline(createReadStream(dumpPath), cipher, createWriteStream(encryptedPath, { mode: 0o600 }));
  return cipher.getAuthTag();
}
async function pruneOldObjects(bucket) {
  const days = Math.max(1, Math.min(3650, Number(process.env.BACKUP_RETENTION_DAYS || 30)));
  const cutoff = Date.now() - days * 86_400_000;
  let token;
  do {
    const listed = await s3.send(new ListObjectsV2Command({ Bucket: bucket, Prefix: 'time-control/', ContinuationToken: token }));
    const expired = (listed.Contents || []).filter((item) => item.Key && item.LastModified && item.LastModified.getTime() < cutoff).map((item) => ({ Key: item.Key }));
    await processExpiredObjectBatches(expired.map((item) => item.Key), {
      deleteBatch: (keys) => s3.send(new DeleteObjectsCommand({ Bucket: bucket, Delete: { Objects: keys.map((Key) => ({ Key })), Quiet: true } })),
      markExpired: (keys) => pool.query("UPDATE backup_runs SET status='expired',message='Arquivo removido conforme política de retenção.' WHERE object_key=ANY($1::text[])", [keys]),
      warn: (message) => console.warn(message),
    });
    token = listed.IsTruncated ? listed.NextContinuationToken : undefined;
  } while (token);
}

try {
  await pool.query("INSERT INTO backup_runs(id,status) VALUES($1,'running')", [runId]); runRecorded = true;
  const missing = ['BACKUP_S3_BUCKET','BACKUP_S3_ACCESS_KEY_ID','BACKUP_S3_SECRET_ACCESS_KEY','BACKUP_ENCRYPTION_KEY','BACKUP_S3_ENDPOINT'].filter((keyName) => !process.env[keyName]);
  if (missing.length) throw new Error(`Configuração de armazenamento incompleta: ${missing.join(', ')}.`);
  const encryptionKey = Buffer.from(process.env.BACKUP_ENCRYPTION_KEY, 'base64');
  if (encryptionKey.length !== 32) throw new Error('BACKUP_ENCRYPTION_KEY deve conter 32 bytes em base64.');
  const endpoint = new URL(process.env.BACKUP_S3_ENDPOINT);
  if (endpoint.protocol !== 'https:') throw new Error('BACKUP_S3_ENDPOINT deve usar HTTPS para proteger o transporte.');
  const bucket = process.env.BACKUP_S3_BUCKET;
  s3 = new S3Client({ region: process.env.BACKUP_S3_REGION || 'us-east-1', endpoint: endpoint.href, forcePathStyle: process.env.BACKUP_S3_FORCE_PATH_STYLE !== 'false', credentials: { accessKeyId: process.env.BACKUP_S3_ACCESS_KEY_ID, secretAccessKey: process.env.BACKUP_S3_SECRET_ACCESS_KEY } });
  const serverInfo = await pool.query("SELECT current_setting('server_version_num')::int AS version_num");
  const serverMajor = Math.floor(serverInfo.rows[0].version_num / 10000);
  await checkPgDumpVersion(serverMajor);
  const dumpPath = path.join(temp, `${runId}.dump`);
  const encryptedPath = `${dumpPath}.aesgcm`;
  await createDump(dumpPath);
  const iv = crypto.randomBytes(12);
  const authTag = await encryptDump(dumpPath, encryptedPath, iv);
  const fileStat = await stat(encryptedPath);
  const checksum = crypto.createHash('sha256');
  for await (const chunk of createReadStream(encryptedPath)) checksum.update(chunk);
  const sha256 = checksum.digest('hex');
  const day = new Date().toISOString().slice(0, 10);
  const objectKey = `time-control/${day}/${runId}.dump.aesgcm`;
  await new Upload({ client: s3, params: { Bucket: bucket, Key: objectKey, Body: createReadStream(encryptedPath), ContentLength: fileStat.size, ContentType: 'application/octet-stream', ServerSideEncryption: 'AES256', Metadata: { encryption: 'AES-256-GCM', iv: iv.toString('base64'), 'auth-tag': authTag.toString('base64'), sha256, 'run-id': runId } }, leavePartsOnError: false }).done();
  await pool.query("UPDATE backup_runs SET finished_at=now(),status='succeeded',object_key=$2,checksum_sha256=$3,size_bytes=$4,message=$5 WHERE id=$1", [runId, objectKey, sha256, fileStat.size, 'Dump lógico criptografado enviado ao bucket privado.']);
  try { await pruneOldObjects(bucket); } catch (error) { console.error(`Aviso de retenção (${runId}): ${String(error.message).slice(0,500)}`); }
  console.log(`Backup concluído: ${runId}; bytes=${fileStat.size}; sha256=${sha256}; elapsed_ms=${Date.now()-started}`);
} catch (error) {
  const message = String(error?.message || 'Falha desconhecida').replace(/postgres(?:ql)?:\/\/[^\s]+/gi, '[DSN ocultada]').slice(0, 1000);
  if (runRecorded) await pool.query("UPDATE backup_runs SET finished_at=now(),status='failed',message=$2 WHERE id=$1", [runId, message]).catch(() => {});
  console.error(`Backup falhou: ${runId}; ${message}`);
  process.exitCode = 1;
} finally {
  await rm(temp, { recursive: true, force: true });
  await pool.end();
  s3?.destroy();
}

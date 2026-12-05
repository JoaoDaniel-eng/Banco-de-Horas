import 'dotenv/config';
import { createReadStream, createWriteStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import crypto from 'node:crypto';
import { pipeline } from 'node:stream/promises';

const [inputPath, outputPath, ivBase64, tagBase64] = process.argv.slice(2);
if (!inputPath || !outputPath || !ivBase64 || !tagBase64 || !process.env.BACKUP_ENCRYPTION_KEY) throw new Error('Uso: node scripts/decrypt-backup.js <backup.aesgcm> <dump> <iv-base64> <tag-base64>; defina BACKUP_ENCRYPTION_KEY.');
const key = Buffer.from(process.env.BACKUP_ENCRYPTION_KEY, 'base64');
if (key.length !== 32) throw new Error('BACKUP_ENCRYPTION_KEY deve ser uma chave base64 de 32 bytes.');
await stat(inputPath);
const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivBase64, 'base64'));
decipher.setAuthTag(Buffer.from(tagBase64, 'base64'));
await pipeline(createReadStream(inputPath), decipher, createWriteStream(outputPath, { mode: 0o600 }));
console.log('Arquivo autenticado e descriptografado. Verifique com pg_restore --list antes de restaurar.');

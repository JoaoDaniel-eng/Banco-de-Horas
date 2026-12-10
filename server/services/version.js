import crypto from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Versão da implantação atual, para o aviso de atualização do gerente.
//
// Prefere o commit do Render (RENDER_GIT_COMMIT), quando disponível. Sem ele,
// usa um resumo dos arquivos que mudam a cada build: o HTML gerado do frontend
// (que carrega o nome dos arquivos com hash novo a cada build) e os arquivos
// do backend. Assim qualquer deploy — só frontend, só backend ou os dois —
// muda a versão, sem depender de variável de ambiente. Em desenvolvimento,
// sem build e sem commit, retorna 'dev' e o aviso nunca aparece.
let cached = null;

export function appVersion() {
  if (cached) return cached;
  const fromEnv = (process.env.RENDER_GIT_COMMIT || process.env.APP_VERSION || '').trim();
  if (fromEnv) {
    cached = fromEnv.slice(0, 12);
    return cached;
  }
  try {
    const here = path.dirname(fileURLToPath(import.meta.url));
    const root = path.join(here, '..', '..');
    const candidates = [path.join(root, 'dist', 'index.html')];
    const servicesDir = path.join(here);
    for (const file of readdirSync(servicesDir).sort()) {
      if (file.endsWith('.js')) candidates.push(path.join(servicesDir, file));
    }
    candidates.push(path.join(root, 'server', 'routes.js'), path.join(root, 'server', 'index.js'));
    const hash = crypto.createHash('sha1');
    let hashed = 0;
    for (const file of candidates) {
      if (!existsSync(file)) continue;
      hash.update(readFileSync(file));
      hashed += 1;
    }
    cached = hashed > 0 ? hash.digest('hex').slice(0, 12) : 'dev';
  } catch {
    cached = 'dev';
  }
  return cached;
}
